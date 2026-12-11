import { defineContentScript } from 'wxt/utils/define-content-script';
import { processCatalogSyncPage } from '../src/catalog-sync-content';
import { processDunnesCart } from '../src/dunnes-cart';
export default defineContentScript({
  matches: ['https://www.dunnesstoresgrocery.com/*'], runAt: 'document_idle',
  async main() {
    if (await processCatalogSyncPage('dunnes')) return;
    await processDunnesCart();
  },
});
