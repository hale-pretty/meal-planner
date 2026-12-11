import { TESCO_FOOD_DEPARTMENTS, type CatalogSyncStore } from './catalog-scraper';
import type { ExtensionMessage } from './types';
import { isLocalAppUrl } from './validation';

const SYNC_STORAGE_KEY = 'mealPlannerCatalogSync';
const PAGE_DELAY_MS = 2500;

interface SyncQueueTask {
  store: CatalogSyncStore;
  url: string;
  category: string;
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

function buildInitialQueue(stores: CatalogSyncStore[]): SyncQueueTask[] {
  const queue: SyncQueueTask[] = [];
  for (const store of stores) {
    if (store === 'tesco') {
      for (const dept of TESCO_FOOD_DEPARTMENTS) {
        queue.push({ store: 'tesco', url: dept.url, category: dept.category });
      }
    } else if (store === 'dunnes') {
      queue.push({
        store: 'dunnes',
        url: 'https://www.dunnesstoresgrocery.com/',
        category: 'Discovery',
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

      const queue = buildInitialQueue(stores);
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
      sendResponse({ active: true, store: state.queue[0].store });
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

      if (task.store === 'dunnes' && message.discoveredDepartments.length > 0) {
        const queuedUrls = new Set(state.queue.map((q) => q.url));
        let insertIdx = 1;
        for (const dept of message.discoveredDepartments) {
          if (!visited.has(dept.url) && !queuedUrls.has(dept.url)) {
            state.queue.splice(insertIdx, 0, { store: 'dunnes', url: dept.url, category: dept.category });
            queuedUrls.add(dept.url);
            insertIdx += 1;
          }
        }
      }

      if (message.items.length === 0 && (!task.isDiscovery || message.discoveredDepartments.length === 0)) {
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
      if (message.nextPageUrl && !visited.has(message.nextPageUrl) && newUniqueOnPage > 0) {
        state.queue.unshift({
          store: task.store,
          url: message.nextPageUrl,
          category: task.category,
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
