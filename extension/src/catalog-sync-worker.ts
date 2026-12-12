import { TESCO_FOOD_DEPARTMENTS, type CatalogSyncStore } from './catalog-scraper';
import type { ExtensionMessage } from './types';
import { isLocalAppUrl } from './validation';

const SYNC_STORAGE_KEY = 'mealPlannerCatalogSync';
const PAGE_DELAY_MS = 2500;

interface SyncQueueTask {
  store: CatalogSyncStore;
  url: string;
  category: string;
  pageNumber?: number;
  isDiscovery?: boolean;
}

interface CatalogSyncState {
  active: boolean;
  paused: boolean;
  endpoint: string;
  tabId: number | null;
  queue: SyncQueueTask[];
  visitedPageUrls: string[];
  seenProductUrls: string[];
}

const EMPTY_SYNC_STATE: CatalogSyncState = {
  active: false,
  paused: false,
  endpoint: '',
  tabId: null,
  queue: [],
  visitedPageUrls: [],
  seenProductUrls: [],
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function loadSyncState(): Promise<CatalogSyncState> {
  const raw = await chrome.storage.session.get(SYNC_STORAGE_KEY);
  return (raw[SYNC_STORAGE_KEY] as CatalogSyncState | undefined) ?? structuredClone(EMPTY_SYNC_STATE);
}

async function saveSyncState(state: CatalogSyncState): Promise<void> {
  await chrome.storage.session.set({ [SYNC_STORAGE_KEY]: state });
}

function buildInitialQueue(stores: CatalogSyncStore[], skipTescoCategories: string[] = []): SyncQueueTask[] {
  const skipSet = new Set(skipTescoCategories);
  const queue: SyncQueueTask[] = [];
  for (const store of stores) {
    if (store === 'tesco') {
      for (const dept of TESCO_FOOD_DEPARTMENTS) {
        if (skipSet.has(dept.category)) continue;
        queue.push({ store: 'tesco', url: dept.url, category: dept.category, pageNumber: 1 });
      }
    } else if (store === 'dunnes') {
      queue.push({
        store: 'dunnes',
        url: 'https://www.dunnesstoresgrocery.com/',
        category: 'Discovery',
        pageNumber: 1,
        isDiscovery: true,
      });
    }
  }
  return queue;
}

async function postSyncJson(endpoint: string, path: string, body: unknown): Promise<void> {
  if (!isLocalAppUrl(endpoint)) return;
  await fetch(`${endpoint.replace(/\/+$/, '')}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => undefined);
}

function categoryDedupKey(url: string): string {
  const tescoMatch = url.match(/\/browse\/([a-z0-9-]+)\/all/i);
  if (tescoMatch) return `tesco-dept:${tescoMatch[1].toLowerCase()}`;
  const idMatch = url.match(/-id-(\d+)\/?(?:\?|$)/);
  return idMatch ? `dunnes-cat:${idMatch[1]}` : url;
}

export function handleCatalogSyncMessage(
  message: ExtensionMessage,
  sender: chrome.runtime.MessageSender,
  sendResponse: (response: unknown) => void,
): boolean {
  if (message.type === 'start-catalog-sync' || message.type === 'resume-catalog-sync') {
    if (!isLocalAppUrl(sender.tab?.url)) {
      sendResponse({ ok: false, reason: 'Catalog sync must start from localhost.' });
      return false;
    }
    void (async () => {
      const existing = await loadSyncState();
      if (message.type === 'resume-catalog-sync' && existing.active && existing.queue.length > 0) {
        existing.paused = false;
        const targetUrl = existing.queue[0].url;
        let tabId = existing.tabId;
        const openTab = tabId !== null ? await chrome.tabs.get(tabId).catch(() => null) : null;
        if (!openTab?.id) {
          const created = await chrome.tabs.create({ url: targetUrl, active: true });
          tabId = created.id ?? null;
          existing.tabId = tabId;
        } else {
          await chrome.tabs.update(openTab.id, { url: targetUrl, active: true });
        }
        await saveSyncState(existing);
        sendResponse({ ok: true });
        return;
      }

      const endpoint = message.endpoint ?? existing.endpoint;
      const rawStores = message.stores ?? ['tesco', 'dunnes'];
      const stores = rawStores.filter((s): s is CatalogSyncStore => s === 'tesco' || s === 'dunnes');
      if (!isLocalAppUrl(endpoint) || stores.length === 0) {
        sendResponse({ ok: false, reason: 'Invalid sync endpoint or store list.' });
        return;
      }

      const skipTescoCategories = Array.isArray(message.skipTescoCategories) ? message.skipTescoCategories : [];
      const queue = buildInitialQueue(stores, skipTescoCategories);
      if (queue.length === 0) {
        await postSyncJson(endpoint, '/api/complete', {});
        sendResponse({ ok: true });
        return;
      }
      const tab = await chrome.tabs.create({ url: queue[0].url, active: true });
      const nextState: CatalogSyncState = {
        active: true,
        paused: false,
        endpoint,
        tabId: tab.id ?? null,
        queue,
        visitedPageUrls: [],
        seenProductUrls: [],
      };
      await saveSyncState(nextState);
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (message.type === 'skip-catalog-sync-aisle') {
    if (!isLocalAppUrl(sender.tab?.url)) {
      sendResponse({ ok: false });
      return false;
    }
    void (async () => {
      const state = await loadSyncState();
      if (!state.active || state.queue.length === 0) {
        sendResponse({ ok: false, reason: 'No active sync aisle to skip.' });
        return;
      }
      const currentCategory = state.queue[0].category;
      const currentStore = state.queue[0].store;
      while (
        state.queue.length > 0 &&
        state.queue[0].store === currentStore &&
        state.queue[0].category === currentCategory
      ) {
        state.queue.shift();
      }
      state.paused = false;
      if (state.queue.length === 0) {
        const finishedTabId = state.tabId;
        const endpoint = state.endpoint;
        await saveSyncState(structuredClone(EMPTY_SYNC_STATE));
        if (finishedTabId !== null) await chrome.tabs.remove(finishedTabId).catch(() => undefined);
        await postSyncJson(endpoint, '/api/complete', {});
        sendResponse({ ok: true, done: true });
        return;
      }
      await saveSyncState(state);
      if (state.tabId !== null) {
        await chrome.tabs.update(state.tabId, { url: state.queue[0].url }).catch(() => undefined);
      }
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (message.type === 'stop-catalog-sync') {
    if (!isLocalAppUrl(sender.tab?.url)) {
      sendResponse({ ok: false });
      return false;
    }
    void saveSyncState(structuredClone(EMPTY_SYNC_STATE)).then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message.type === 'claim-catalog-sync-page') {
    void (async () => {
      const state = await loadSyncState();
      if (!state.active || state.paused || sender.tab?.id !== state.tabId || state.queue.length === 0) {
        sendResponse({ active: false });
        return;
      }
      sendResponse({ active: true, store: state.queue[0].store, isDiscovery: Boolean(state.queue[0].isDiscovery) });
    })();
    return true;
  }

  if (message.type === 'ingest-catalog-sync-batch') {
    void (async () => {
      const state = await loadSyncState();
      if (!state.active || state.paused || sender.tab?.id !== state.tabId || state.queue.length === 0) {
        sendResponse({ active: false });
        return;
      }
      const task = state.queue[0];
      const seenProducts = new Set(state.seenProductUrls);
      for (const item of message.items) seenProducts.add(item.url);
      state.seenProductUrls = [...seenProducts];
      await saveSyncState(state);

      if (message.items.length > 0) {
        await postSyncJson(state.endpoint, '/api/ingest', {
          retailerCode: task.store,
          category: task.isDiscovery ? null : task.category,
          pageUrl: message.pageUrl,
          items: message.items,
        });
      }
      sendResponse({ active: true });
    })();
    return true;
  }

  if (message.type === 'report-catalog-sync-page') {
    void (async () => {
      const state = await loadSyncState();
      if (!state.active || state.paused || sender.tab?.id !== state.tabId || state.queue.length === 0) {
        sendResponse({ ok: false });
        return;
      }

      const task = state.queue[0];
      const visited = new Set(state.visitedPageUrls);
      visited.add(task.url);
      visited.add(message.pageUrl);

      if (message.discoveredDepartments.length > 0 && (task.store === 'dunnes' || (task.pageNumber ?? 1) === 1)) {
        const knownKeys = new Set([
          ...state.visitedPageUrls.map(categoryDedupKey),
          ...state.queue.map((q) => categoryDedupKey(q.url)),
        ]);
        let insertIdx = task.store === 'dunnes' ? 1 : state.queue.findIndex((q) => q.store !== 'tesco');
        if (insertIdx === -1) insertIdx = state.queue.length;
        for (const dept of message.discoveredDepartments) {
          const key = categoryDedupKey(dept.url);
          if (!visited.has(dept.url) && !knownKeys.has(key)) {
            state.queue.splice(insertIdx, 0, {
              store: task.store,
              url: dept.url,
              category: dept.category,
              pageNumber: 1,
            });
            knownKeys.add(key);
            insertIdx += 1;
          }
        }
      }

      if (
        message.items.length === 0 &&
        !message.pageUrl.includes('spaPage=') &&
        (!task.isDiscovery || message.discoveredDepartments.length === 0)
      ) {
        // Only auto-skip 0-item pages when past page 1, or on Dunnes sold-out sub-aisles (never on Tesco page 1!)
        if ((task.pageNumber ?? 1) > 1 || (task.store === 'dunnes' && state.seenProductUrls.length > 0)) {
          state.queue.shift();
          state.visitedPageUrls = [...visited];
          if (state.queue.length === 0) {
            const finishedTabId = state.tabId;
            const endpoint = state.endpoint;
            await saveSyncState(structuredClone(EMPTY_SYNC_STATE));
            if (finishedTabId !== null) await chrome.tabs.remove(finishedTabId).catch(() => undefined);
            await postSyncJson(endpoint, '/api/complete', {});
            sendResponse({ ok: true, done: true });
            return;
          }
          const nextUrl = state.queue[0].url;
          const syncTabId = state.tabId;
          await saveSyncState(state);
          sendResponse({ ok: true });
          await wait(PAGE_DELAY_MS);
          const latest = await loadSyncState();
          if (!latest.active || latest.paused || latest.tabId !== syncTabId || syncTabId === null) return;
          await chrome.tabs.update(syncTabId, { url: nextUrl }).catch(() => undefined);
          return;
        }

        state.paused = true;
        state.visitedPageUrls = [...visited];
        await saveSyncState(state);
        await postSyncJson(state.endpoint, '/api/pause', {
          retailerCode: task.store,
          pageUrl: message.pageUrl,
          reason: `No product tiles rendered on ${task.store} (${task.category}). Sign in or accept cookies in the open tab if prompted.`,
        });
        sendResponse({ ok: true, paused: true });
        return;
      }

      const seenProducts = new Set(state.seenProductUrls);
      let newUniqueOnPage = 0;
      for (const item of message.items) {
        if (!seenProducts.has(item.url)) {
          seenProducts.add(item.url);
          newUniqueOnPage += 1;
        }
      }

      if (message.items.length > 0) {
        await postSyncJson(state.endpoint, '/api/ingest', {
          retailerCode: task.store,
          category: task.isDiscovery ? null : task.category,
          pageUrl: message.pageUrl,
          items: message.items,
        });
      }

      state.queue.shift();
      // Only paginate further if this page had at least 20 items (partial final pages like 14/48 have no next page)
      if (
        message.nextPageUrl &&
        !visited.has(message.nextPageUrl) &&
        newUniqueOnPage > 0 &&
        (task.store !== 'tesco' || message.items.length >= 24)
      ) {
        state.queue.unshift({
          store: task.store,
          url: message.nextPageUrl,
          category: task.category,
          pageNumber: (task.pageNumber ?? 1) + 1,
        });
      }

      state.visitedPageUrls = [...visited];
      state.seenProductUrls = [...seenProducts];

      if (state.queue.length === 0) {
        const finishedTabId = state.tabId;
        const endpoint = state.endpoint;
        await saveSyncState(structuredClone(EMPTY_SYNC_STATE));
        if (finishedTabId !== null) {
          await chrome.tabs.remove(finishedTabId).catch(() => undefined);
        }
        await postSyncJson(endpoint, '/api/complete', {});
        sendResponse({ ok: true, done: true });
        return;
      }

      const nextUrl = state.queue[0].url;
      const syncTabId = state.tabId;
      await saveSyncState(state);
      sendResponse({ ok: true });

      await wait(PAGE_DELAY_MS);
      const latest = await loadSyncState();
      if (!latest.active || latest.paused || latest.tabId !== syncTabId || syncTabId === null) return;
      await chrome.tabs.update(syncTabId, { url: nextUrl }).catch(() => undefined);
    })();
    return true;
  }

  return false;
}
