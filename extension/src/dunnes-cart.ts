import type { CartItem } from './types';
import { findProductControl, readProductQuantity } from './product-controls';
import { send, showStatus } from './cart-session';
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
async function waitForProductControl(item: CartItem, settleMs = 0) {
  const deadline = Date.now() + 15_000;
  let stableSince = Date.now();
  let previousState = '';
  while (Date.now() < deadline) {
    const current = await send({ type: 'check-current-item' });
    if (!current?.valid) return { cancelled: true as const };
    const found = findProductControl(item);
    // Dunnes can render Add to Cart before restoring the existing basket's
    // quantity stepper. Let the initial quantity settle before taking a baseline.
    const state = found ? `${found.quantityInput ? 'quantity' : 'add'}:${readProductQuantity(found)}` : '';
    if (state !== previousState || !found) {
      previousState = state;
      stableSince = Date.now();
    }
    if (found && Date.now() - stableSince >= settleMs) return { found, cancelled: false as const };
    await wait(500);
  }
  return { found: null, cancelled: false as const };
}

async function waitForQuantity(item: CartItem, expected: number): Promise<number | null | 'cancelled'> {
  const deadline = Date.now() + 15_000;
  let stableSince: number | null = null;
  while (Date.now() < deadline) {
    const current = await send({ type: 'check-current-item' });
    if (!current?.valid) return 'cancelled';
    const control = findProductControl(item);
    const quantity = control ? readProductQuantity(control) : null;
    // The stepper changes optimistically, before Dunnes saves the basket.
    // Navigating immediately can cancel that save. Allow it to settle and
    // catch a rollback before moving the tab to the next product.
    if (quantity === expected) {
      stableSince ??= Date.now();
      if (Date.now() - stableSince >= 2500) return quantity;
    } else {
      stableSince = null;
      if (quantity !== null && quantity > expected) return null;
    }
    await wait(400);
  }
  return null;
}


export async function processDunnesCart(): Promise<void> {
  const claimed = await send({ type: 'claim-current-item' });
  if (!claimed?.item) return;
  const { item, index = 0, total = 1 } = claimed;
  if (claimed.state === 'manual') {
    showStatus(item, index, total, { title: 'Manual check needed', detail: 'An earlier add attempt was interrupted. Check the Dunnes basket and add anything missing before continuing.', warning: true }, true);
    return;
  }
  showStatus(item, index, total, { title: 'Adding selected product', detail: `The extension is adding ${item.packs} pack${item.packs === 1 ? '' : 's'} and will confirm the page quantity before continuing.`, progress: true });
  const initial = await waitForProductControl(item, 2500);
  if (initial.cancelled) return;
  if (!initial.found) {
    const result = await send({ type: 'finish-current-item', result: 'manual' });
    if (result?.ok) showStatus(item, index, total, { title: 'Manual check needed', detail: 'The extension could not identify this product and its Add to Cart or quantity control unambiguously. Check the basket, add the item on Dunnes if needed, then confirm below.', warning: true }, true);
    return;
  }
  const initialQuantity = readProductQuantity(initial.found);
  if (initial.found.quantityInput && initialQuantity === null) {
    const result = await send({ type: 'finish-current-item', result: 'manual' });
    if (result?.ok) showStatus(item, index, total, { title: 'Manual check needed', detail: 'The current basket quantity could not be read safely. Check the Dunnes basket before continuing.', warning: true }, true);
    return;
  }
  const startingQuantity = initialQuantity ?? 0;
  for (let pack = 0; pack < item.packs; pack += 1) {
    const current = await waitForProductControl(item);
    if (current.cancelled) return;
    if (!current.found) {
      const result = await send({ type: 'finish-current-item', result: 'manual' });
      if (result?.ok) showStatus(item, index, total, { title: 'Manual check needed', detail: `The product control disappeared after ${pack} of ${item.packs} pack actions. Check the basket and quantity before continuing.`, warning: true }, true);
      return;
    }
    const currentQuantity = readProductQuantity(current.found);
    if (current.found.quantityInput && currentQuantity === null) {
      const result = await send({ type: 'finish-current-item', result: 'manual' });
      if (result?.ok) showStatus(item, index, total, { title: 'Manual check needed', detail: 'The current basket quantity could not be read safely. Check the Dunnes basket before continuing.', warning: true }, true);
      return;
    }
    const before = currentQuantity ?? 0;
    const expected = startingQuantity + pack + 1;
    const action = current.found.quantityInput ? current.found.incrementButton : current.found.addButton;
    if (!action || before !== expected - 1) {
      const result = await send({ type: 'finish-current-item', result: 'manual' });
      if (result?.ok) showStatus(item, index, total, { title: 'Manual check needed', detail: 'The product quantity is not where the extension expected it to be. Check the Dunnes basket before continuing.', warning: true }, true);
      return;
    }
    action.click();
    const confirmedQuantity = await waitForQuantity(item, expected);
    if (confirmedQuantity === 'cancelled') return;
    if (confirmedQuantity === null) {
      const result = await send({ type: 'finish-current-item', result: 'manual' });
      if (result?.ok) showStatus(item, index, total, { title: 'Manual check needed', detail: `Dunnes did not confirm quantity ${expected} for this product. Check the basket before continuing.`, warning: true }, true);
      return;
    }
  }
  if (!(await send({ type: 'check-current-item' }))?.valid) return;
  const result = await send({ type: 'finish-current-item', result: 'attempted' });
  if (result?.done) showStatus(item, total - 1, total, { title: 'Cart quantity confirmed', detail: 'Dunnes showed the requested quantity for each selected product. Check your basket before checkout.' });
}

