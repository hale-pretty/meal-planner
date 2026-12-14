import { retailerForUrl, RETAILER_NAMES } from '../src/retailers';
import { defineBackground } from 'wxt/utils/define-background';
import { handleCatalogSyncMessage } from '../src/catalog-sync-worker';
import { EMPTY_QUEUE, type CartQueue, type ExtensionMessage } from '../src/types';
import { getItemRejection, isLocalAppUrl, isSameProductPage, validateStoreBatches } from '../src/validation';

const STORAGE_KEY = 'mealPlannerDunnesQueue';

async function getQueue(): Promise<CartQueue> {
  const stored = await chrome.storage.session.get(STORAGE_KEY);
  const queue = (stored[STORAGE_KEY] as CartQueue | undefined) ?? structuredClone(EMPTY_QUEUE);
  return {
    ...queue,
    retailerCode: queue.retailerCode ?? (queue.items[0] ? retailerForUrl(queue.items[0].productUrl) : null),
    pendingStores: queue.pendingStores ?? [],
  };
}

async function saveQueue(queue: CartQueue): Promise<void> {
  await chrome.storage.session.set({ [STORAGE_KEY]: queue });
}

async function hasActiveQueueTab(queue: CartQueue): Promise<boolean> {
  if (!queue.started || queue.tabId === null) return false;
  const tab = await chrome.tabs.get(queue.tabId).catch(() => null);
  return tab?.id !== undefined;
}

function matchesCurrentPage(queue: CartQueue, sender: chrome.runtime.MessageSender): boolean {
  const item = queue.items[queue.index];
  if (!queue.started || !item || sender.tab?.id !== queue.tabId || !sender.tab.url) return false;
  return isSameProductPage(sender.tab.url, item.productUrl);
}

async function advanceAfterAttempt(queue: CartQueue, tabId: number) {
  queue.index += 1;
  if (queue.index >= queue.items.length) {
    const remaining = queue.pendingStores ?? [];
    if (remaining.length > 0) {
      const [nextStore, ...rest] = remaining;
      try {
        const nextTab = await chrome.tabs.create({ url: 'about:blank', active: true });
        const nextQueue: CartQueue = {
          retailerCode: nextStore.retailerCode,
          items: nextStore.items,
          states: nextStore.items.map(() => 'pending'),
          index: 0,
          tabId: nextTab.id ?? null,
          started: true,
          pendingStores: rest,
        };
        await saveQueue(nextQueue);
        if (nextTab.id !== undefined) {
          await chrome.tabs.update(nextTab.id, { url: nextStore.items[0].productUrl, active: true });
        }
        return { ok: true, done: true, nextStore: nextStore.retailerCode };
      } catch {
        queue.started = false;
        queue.pendingStores = [];
        await saveQueue(queue);
        return { ok: true, done: true };
      }
    }
    queue.started = false;
    queue.pendingStores = [];
    await saveQueue(queue);
    return { ok: true, done: true };
  }
  await saveQueue(queue);
  await chrome.tabs.update(tabId, { url: queue.items[queue.index].productUrl, active: true });
  return { ok: true, done: false };
}

export default defineBackground(() => {
  let staging = false;
  chrome.runtime.onMessage.addListener((rawMessage: unknown, sender, sendResponse) => {
    const message = rawMessage as ExtensionMessage;
    if (!message || typeof message.type !== 'string') return;

    if (message.type === 'stage-multi-retailer-cart') {
      if (!isLocalAppUrl(sender.tab?.url)) {
        sendResponse({ ok: false, reason: 'The request did not come from a local Meal Planner tab.' });
        return;
      }
      const checked = validateStoreBatches(message.batches);
      if (!checked.batches) {
        sendResponse({ ok: false, reason: checked.error ?? 'Check your selected products.' });
        return;
      }
      if (staging) { sendResponse({ ok: false, reason: 'A shopping list is being started. Please wait.' }); return; }
      staging = true;
      const [firstStore, ...restStores] = checked.batches;
      void (async () => {
        try {
          if (await hasActiveQueueTab(await getQueue())) {
            sendResponse({ ok: false, reason: 'A shopping list is already in progress in another open tab. Finish it or clear it in the Cart Helper popup first.' });
            return;
          }
          const tab = await chrome.tabs.create({ url: 'about:blank', active: true });
          const queue: CartQueue = {
            retailerCode: firstStore.retailerCode,
            items: firstStore.items,
            states: firstStore.items.map(() => 'pending'),
            index: 0,
            tabId: tab.id ?? null,
            started: true,
            pendingStores: restStores,
          };
          await saveQueue(queue);
          if (tab.id !== undefined) await chrome.tabs.update(tab.id, { url: firstStore.items[0].productUrl });
          sendResponse({ ok: true });
        } catch {
          sendResponse({ ok: false, reason: `Chrome could not open a ${RETAILER_NAMES[firstStore.retailerCode]} product tab.` });
        } finally { staging = false; }
      })();
      return true;
    }

    if (message.type === 'stage-retailer-cart') {
      const retailer = message.retailerCode;
      if (!Object.hasOwn(RETAILER_NAMES, retailer)) { sendResponse({ ok: false, reason: 'Choose a supported store.' }); return; }
      const items = message.items;
      if (!isLocalAppUrl(sender.tab?.url)) {
        sendResponse({ ok: false, reason: 'The request did not come from a local Meal Planner tab.' });
        return;
      }
      if (!Array.isArray(items) || items.length < 1 || items.length > 50) {
        sendResponse({ ok: false, reason: 'The selected product list is empty or too large.' });
        return;
      }
      const invalidIndex = items.findIndex((item) => getItemRejection(item, retailer) !== null);
      if (invalidIndex !== -1) {
        sendResponse({ ok: false, reason: `Product ${invalidIndex + 1}: ${getItemRejection(items[invalidIndex], retailer)}` });
        return;
      }
      if (staging) { sendResponse({ ok: false, reason: 'A shopping list is being started. Please wait.' }); return; }
      staging = true;
      void (async () => {
        try {
          if (await hasActiveQueueTab(await getQueue())) { sendResponse({ ok: false, reason: 'A shopping list is already in progress. Finish it or clear it in the helper before starting another store.' }); return; }
          const safeItems = items as CartQueue['items'];
          const tab = await chrome.tabs.create({ url: 'about:blank', active: true });
          const queue: CartQueue = { retailerCode: retailer, items: safeItems, states: safeItems.map(() => 'pending'), index: 0, tabId: tab.id ?? null, started: true };
          await saveQueue(queue);
          if (tab.id !== undefined) await chrome.tabs.update(tab.id, { url: safeItems[0].productUrl });
          sendResponse({ ok: true });
        } catch {
          sendResponse({ ok: false, reason: `Chrome could not open a ${RETAILER_NAMES[retailer]} product tab.` });
        } finally { staging = false; }
      })();
      return true;
    }

    if (message.type === 'get-queue') {
      void (async () => {
        const queue = await getQueue();
        const item = queue.items[queue.index];
        const tab = queue.tabId === null ? null : await chrome.tabs.get(queue.tabId).catch(() => null);
        const tabOpen = tab?.id !== undefined;
        const pageMatches = Boolean(item && isSameProductPage(tab?.url, item.productUrl));
        sendResponse({ queue, tabOpen, pageMatches });
      })();
      return true;
    }
    if (message.type === 'focus-queue') {
      void (async () => {
        const queue = await getQueue();
        if (sender.id !== chrome.runtime.id || queue.tabId === null) return sendResponse({ ok: false });
        const tab = await chrome.tabs.get(queue.tabId).catch(() => null);
        if (tab?.id === undefined) return sendResponse({ ok: false });
        const currentItem = queue.items[queue.index];
        const update: { active: boolean; url?: string } = { active: true };
        if (queue.started && currentItem && queue.states[queue.index] === 'pending') {
          if (!isSameProductPage(tab.url, currentItem.productUrl)) update.url = currentItem.productUrl;
          else await chrome.tabs.reload(tab.id);
        } else if (queue.started && currentItem && queue.states[queue.index] === 'adding' && !isSameProductPage(tab.url, currentItem.productUrl)) {
          update.url = currentItem.productUrl;
        }
        await chrome.tabs.update(tab.id, update);
        sendResponse({ ok: true });
      })();
      return true;
    }
    if (message.type === 'claim-current-item') {
      void (async () => {
        const queue = await getQueue();
        if (!matchesCurrentPage(queue, sender)) return sendResponse({ item: null });
        const state = queue.states[queue.index];
        if (state === 'adding') {
          queue.states[queue.index] = 'manual';
          await saveQueue(queue);
          return sendResponse({ item: queue.items[queue.index], index: queue.index, total: queue.items.length, state: 'manual' });
        }
        if (state === 'manual') return sendResponse({ item: queue.items[queue.index], index: queue.index, total: queue.items.length, state });
        if (state !== 'pending') return sendResponse({ item: null, state });
        queue.states[queue.index] = 'adding';
        await saveQueue(queue);
        sendResponse({ item: queue.items[queue.index], index: queue.index, total: queue.items.length });
      })();
      return true;
    }
    if (message.type === 'check-current-item') {
      void getQueue().then((queue) => sendResponse({ valid: matchesCurrentPage(queue, sender) && queue.states[queue.index] === 'adding' }));
      return true;
    }
    if (message.type === 'finish-current-item') {
      if (!['manual', 'attempted'].includes(message.result)) { sendResponse({ ok: false }); return; }
      void (async () => {
        const queue = await getQueue();
        if (!matchesCurrentPage(queue, sender) || queue.states[queue.index] !== 'adding') return sendResponse({ ok: false });
        if (message.result === 'manual') {
          queue.states[queue.index] = 'manual';
          await saveQueue(queue);
          return sendResponse({ ok: true, manual: true });
        }
        queue.states[queue.index] = 'attempted';
        sendResponse(await advanceAfterAttempt(queue, sender.tab!.id!));
      })();
      return true;
    }
    if (message.type === 'continue-after-manual') {
      void (async () => {
        const queue = await getQueue();
        const fromHelperPage = sender.id === chrome.runtime.id && sender.url?.startsWith(chrome.runtime.getURL(''));
        const fromQueueTab = sender.id === chrome.runtime.id && sender.tab?.id === queue.tabId;
        if ((!fromHelperPage && !fromQueueTab) || !queue.started || queue.states[queue.index] !== 'manual' || queue.tabId === null) return sendResponse({ ok: false });
        const tab = await chrome.tabs.get(queue.tabId).catch(() => null);
        if (tab?.id === undefined || !isSameProductPage(tab.url, queue.items[queue.index].productUrl)) return sendResponse({ ok: false });
        queue.states[queue.index] = 'manually-reviewed';
        sendResponse(await advanceAfterAttempt(queue, tab.id));
      })();
      return true;
    }
    if (message.type === 'clear-queue') {
      void saveQueue(structuredClone(EMPTY_QUEUE)).then(() => sendResponse({ ok: true }));
      return true;
    }
    if (handleCatalogSyncMessage(message, sender, sendResponse)) {
      return true;
    }
  });
});
