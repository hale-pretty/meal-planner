import { defineContentScript } from 'wxt/utils/define-content-script';
import { send, showStatus } from '../src/cart-session';
import { processCatalogSyncPage } from '../src/catalog-sync-content';
import { findTescoControl, isTescoSignedOut, readTescoBasket, setTescoQuantity } from '../src/tesco-controls';
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
export default defineContentScript({
  matches: ['https://www.tesco.ie/*'], runAt: 'document_idle',
  async main() {
    if (await processCatalogSyncPage('tesco')) return;
    const claimed = await send({ type: 'claim-current-item' });
    if (!claimed?.item) return;
    const { item, index = 0, total = 1 } = claimed;
    const status = (title: string, detail: string, manual = false) => showStatus(item, index, total, { title, detail, warning: manual }, manual, 'Tesco');
    const current = async () => Boolean((await send({ type: 'check-current-item' }))?.valid);
    const manual = async (detail: string) => { if ((await send({ type: 'finish-current-item', result: 'manual' }))?.ok) status('Manual check needed', detail, true); };
    if (claimed.state === 'manual') { status('Manual check needed', 'An earlier attempt was interrupted. Check your Tesco basket and add missing packs before continuing.', true); return; }
    status('Adding selected product', `Adding ${item.packs} packs to Tesco and checking the basket quantity. Sign in on Tesco if needed.`);
    try {
      let control = null;
      let baseline: number | null = null;
      let stableSince = Date.now();
      let previous = '';
      const deadline = Date.now() + 15_000;
      while (Date.now() < deadline) {
        if (!(await current())) return;
        control = findTescoControl(item);
        baseline = readTescoBasket(item);
        const state = control && baseline !== null ? `${baseline}:${control.input.value}` : '';
        if (!state || state !== previous) { stableSince = Date.now(); previous = state; }
        if (state && Date.now() - stableSince >= 2500) break;
        await wait(500);
      }
      if (!control || baseline === null || Date.now() - stableSince < 2500) {
        await manual(isTescoSignedOut() ? 'Sign in to Tesco in this Chrome profile, then check the basket and add the missing packs before continuing.' : 'The helper could not safely read this product’s controls and saved basket quantity. Check the basket and add the missing packs manually, then continue.');
        return;
      }
      const expected = baseline + item.packs;
      // Tesco submits a new total, including when a resting stepper changes to Update.
      const value = expected;
      const maximum = control.input.max ? Number(control.input.max) : Infinity;
      if (value > maximum || value < Number(control.input.min || 0) || (control.input.step && control.input.step !== 'any' && value % Number(control.input.step) !== 0)) { await manual('This quantity exceeds Tesco’s product limits. Check your basket and add the available amount manually.'); return; }
      setTescoQuantity(control.input, value);
      let ready = null;
      const actionDeadline = Date.now() + 4000;
      while (Date.now() < actionDeadline) {
        if (!(await current())) return;
        ready = findTescoControl(item);
        if (readTescoBasket(item) !== baseline) break;
        if (ready?.button && Number(ready.input.value) === value) break;
        await wait(200);
      }
      if (!(await current())) return;
      if (!ready?.button || Number(ready.input.value) !== value || readTescoBasket(item) !== baseline) { await manual('Tesco did not show an available Add or Update action for the requested total. Check your Tesco basket before continuing.'); return; }
      ready.button.click(); // Never retry a write with an uncertain result.
      let confirmedSince: number | null = null;
      const verifyDeadline = Date.now() + 15_000;
      while (Date.now() < verifyDeadline) {
        if (!(await current())) return;
        const quantity = readTescoBasket(item);
        if (quantity === expected) {
          confirmedSince ??= Date.now();
          if (Date.now() - confirmedSince >= 2500) {
            const result = await send({ type: 'finish-current-item', result: 'attempted' });
            if (result?.done) status('Cart quantity confirmed', 'Tesco showed the requested quantities in your basket. Review it before checkout.');
            return;
          }
        } else { confirmedSince = null; if (quantity !== null && quantity > expected) break; }
        await wait(400);
      }
      await manual(`Tesco did not confirm ${expected} packs in the basket. Check what was added before adding anything again, then continue.`);
    } catch { await manual('The Tesco cart action was interrupted. Check your basket and add any missing packs manually before continuing.'); }
  },
});
