import { defineContentScript } from 'wxt/utils/define-content-script';
import { processDunnesCart } from '../src/dunnes-cart';
export default defineContentScript({
  matches: ['https://www.dunnesstoresgrocery.com/*'], runAt: 'document_idle',
  main() { void processDunnesCart(); },
});
