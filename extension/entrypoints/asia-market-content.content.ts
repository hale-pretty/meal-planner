import { defineContentScript } from 'wxt/utils/define-content-script';
import { addAsiaMarketItem } from '../src/asia-market-cart';
import { send, showStatus } from '../src/cart-session';
export default defineContentScript({
  matches: ['https://www.asiamarket.ie/*', 'https://asiamarket.ie/*'], runAt: 'document_idle',
  async main() {
    const claimed = await send({ type: 'claim-current-item' });
    if (!claimed?.item) return;
    const { item, index = 0, total = 1 } = claimed;
    const status = (title: string, detail: string, manual = false) => showStatus(item, index, total, { title, detail, warning: manual }, manual, 'Asia Market');
    if (claimed.state === 'manual') { status('Manual check needed', 'An earlier attempt was interrupted. Check the Asia Market basket and add any missing packs before continuing.', true); return; }
    status('Adding selected product', `Adding ${item.packs} packs to Asia Market and checking the basket quantity.`);
    try {
      await addAsiaMarketItem(item, async () => Boolean((await send({ type: 'check-current-item' }))?.valid));
      if (!(await send({ type: 'check-current-item' }))?.valid) return;
      const result = await send({ type: 'finish-current-item', result: 'attempted' });
      if (result?.done) {
        status('Cart quantity confirmed', 'Asia Market confirmed the requested quantities. Opening your basket for review.');
        const root = location.pathname.match(/^\/[a-z]{2}\//)?.[0] ?? '/';
        location.assign(`${root}cart`);
      }
    } catch (error) {
      const result = await send({ type: 'finish-current-item', result: 'manual' });
      if (result?.ok) status('Manual check needed', `${error instanceof Error ? error.message : 'The cart could not be confirmed.'} Check the Asia Market basket before adding anything again.`, true);
    }
  },
});
