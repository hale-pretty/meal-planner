import {
  extractFoodDepartments,
  extractListingProducts,
  findNextPageUrl,
  type CatalogSyncStore,
} from './catalog-scraper';
import type { ExtensionMessage } from './types';

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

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

export async function processCatalogSyncPage(store: CatalogSyncStore): Promise<boolean> {
  const claimed = await sendSyncMessage<{ active?: boolean; store?: CatalogSyncStore }>({
    type: 'claim-catalog-sync-page',
  });
  if (!claimed?.active || claimed.store !== store) return false;

  const deadline = Date.now() + 10_000;
  let lastSignature = '';
  let stableSince = Date.now();
  let scrolledMid = false;
  let scrolledBottom = false;

  while (Date.now() < deadline) {
    const elapsed = 10_000 - (deadline - Date.now());
    if (elapsed >= 1000 && !scrolledMid) {
      scrolledMid = true;
      window.scrollTo({ top: Math.floor(document.body.scrollHeight * 0.5), behavior: 'instant' as ScrollBehavior });
    } else if (elapsed >= 2000 && !scrolledBottom) {
      scrolledBottom = true;
      window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' as ScrollBehavior });
    }

    const items = extractListingProducts(document, location.href);
    const depts = store === 'dunnes' ? extractFoodDepartments(document, location.href, store) : [];
    const signature = `${items.length}:${depts.length}`;
    if (signature !== lastSignature) {
      lastSignature = signature;
      stableSince = Date.now();
    }
    if ((items.length > 0 || depts.length > 0) && Date.now() - stableSince >= 1200) {
      break;
    }
    await wait(400);
  }

  window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });

  const items = extractListingProducts(document, location.href);
  const discoveredDepartments = extractFoodDepartments(document, location.href, store);
  const nextPageUrl = findNextPageUrl(document, location.href);

  await sendSyncMessage({
    type: 'report-catalog-sync-page',
    pageUrl: location.href,
    items,
    nextPageUrl,
    discoveredDepartments,
  });
  return true;
}
