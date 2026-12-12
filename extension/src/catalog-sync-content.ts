import {
  extractFoodDepartments,
  extractListingProducts,
  findCategoryMenuToggleButtons,
  findNextPageButton,
  findNextPageUrl,
  type CatalogSyncStore,
  type DiscoveredDepartment,
  type ScrapedCatalogProduct,
} from './catalog-scraper';
import type { ExtensionMessage } from './types';

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const MAX_BUTTON_PAGES_PER_AISLE = 60;

function sendSyncMessage<T>(message: ExtensionMessage): Promise<T | undefined> {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(message, (response: T | undefined) => {
        if (chrome.runtime.lastError) resolve(undefined);
        else resolve(response);
      });
    } catch {
      resolve(undefined);
    }
  });
}

async function waitForPageProductsToSettle(
  store: CatalogSyncStore,
  knownAisleUrls?: Set<string>,
  timeoutMs = 9000,
): Promise<ScrapedCatalogProduct[]> {
  const deadline = Date.now() + timeoutMs;
  let lastSignature = '';
  let stableSince = Date.now();
  let scrolledMid = false;
  let scrolledBottom = false;

  while (Date.now() < deadline) {
    const elapsed = timeoutMs - (deadline - Date.now());
    if (elapsed >= 800 && !scrolledMid) {
      scrolledMid = true;
      window.scrollTo({ top: Math.floor(document.body.scrollHeight * 0.5), behavior: 'instant' as ScrollBehavior });
    } else if (elapsed >= 1600 && !scrolledBottom) {
      scrolledBottom = true;
      window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' as ScrollBehavior });
    }

    const items = extractListingProducts(document, location.href);
    const hasNewItems = knownAisleUrls ? items.some((i) => !knownAisleUrls.has(i.url)) : items.length > 0;
    const depts = store === 'dunnes' && !knownAisleUrls ? extractFoodDepartments(document, location.href, store) : [];
    const signature = `${items.length}:${items[0]?.url ?? ''}:${depts.length}`;

    if (signature !== lastSignature) {
      lastSignature = signature;
      stableSince = Date.now();
    }
    if ((hasNewItems || (!knownAisleUrls && depts.length > 0)) && Date.now() - stableSince >= 1000) {
      break;
    }
    await wait(350);
  }

  window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  return extractListingProducts(document, location.href);
}

async function discoverDepartmentsWithMenuExpansion(store: CatalogSyncStore): Promise<DiscoveredDepartment[]> {
  const initial = extractFoodDepartments(document, location.href, store);
  // Expand the store's top Categories/Groceries menu button if collapsed so all top-menu tabs mount in DOM
  const toggles = findCategoryMenuToggleButtons(document);
  if (toggles.length > 0 && (store === 'dunnes' ? initial.length < 6 : true)) {
    try {
      toggles[0].click();
      await wait(900);
    } catch {
      // Ignore if menu toggle cannot be clicked
    }
  }
  const expanded = extractFoodDepartments(document, location.href, store);
  const merged = new Map<string, DiscoveredDepartment>();
  for (const d of [...initial, ...expanded]) {
    if (!merged.has(d.url)) merged.set(d.url, d);
  }
  // Close menu overlay gently with Escape so product cards & pagination buttons remain unobstructed
  if (toggles.length > 0) {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  }
  return [...merged.values()];
}

export async function processCatalogSyncPage(store: CatalogSyncStore): Promise<boolean> {
  const claimed = await sendSyncMessage<{ active?: boolean; store?: CatalogSyncStore; isDiscovery?: boolean }>({
    type: 'claim-catalog-sync-page',
  });
  if (!claimed?.active || claimed.store !== store) return false;

  let items = await waitForPageProductsToSettle(store);
  const discoveredDepartments = claimed.isDiscovery
    ? await discoverDepartmentsWithMenuExpansion(store)
    : extractFoodDepartments(document, location.href, store, { isTopLevelDiscovery: false });

  // If the store uses anchor-based Next URLs (Tesco), hand back immediately for tab navigation.
  const anchorNextUrl = findNextPageUrl(document, location.href);
  if (anchorNextUrl || store !== 'dunnes') {
    await sendSyncMessage({
      type: 'report-catalog-sync-page',
      pageUrl: location.href,
      items,
      nextPageUrl: anchorNextUrl,
      discoveredDepartments,
    });
    return true;
  }

  // For SPA button-based pagination (Dunnes), click through all pages 1..N in-page so React state advances cleanly!
  const seenInAisle = new Set<string>(items.map((i) => i.url));
  let buttonPages = 1;

  while (items.length > 0 && buttonPages < MAX_BUTTON_PAGES_PER_AISLE) {
    const nextBtn = findNextPageButton(document);
    if (!nextBtn) break;

    const ack = await sendSyncMessage<{ active?: boolean }>({
      type: 'ingest-catalog-sync-batch',
      pageUrl: `${location.href}${location.href.includes('?') ? '&' : '?'}spaPage=${buttonPages}`,
      items,
    });
    if (!ack?.active) return true;

    await wait(2000);
    nextBtn.click();
    buttonPages += 1;

    const nextItems = await waitForPageProductsToSettle(store, seenInAisle, 8000);
    const freshItems = nextItems.filter((i) => !seenInAisle.has(i.url));
    if (freshItems.length === 0) {
      // No new products loaded after clicking Next -> reached final page of this aisle
      items = [];
      break;
    }
    for (const i of freshItems) seenInAisle.add(i.url);
    items = nextItems;
  }

  await sendSyncMessage({
    type: 'report-catalog-sync-page',
    pageUrl: buttonPages > 1 ? `${location.href}${location.href.includes('?') ? '&' : '?'}spaPage=${buttonPages}` : location.href,
    items,
    nextPageUrl: null,
    discoveredDepartments,
  });
  return true;
}
