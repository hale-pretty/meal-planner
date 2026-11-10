import { defineContentScript } from 'wxt/utils/define-content-script';
import type { CartItem } from '../src/types';
import { findProductControl, readProductQuantity } from '../src/product-controls';

const PANEL_ID = 'meal-planner-dunnes-cart-helper';
type QueueResponse = { valid?: boolean; ok?: boolean; done?: boolean; item?: CartItem; index?: number; total?: number; state?: string } | null;
type StatusMessage = { title: string; detail: string; warning?: boolean; progress?: boolean };

function send(message: object): Promise<QueueResponse> {
  return new Promise((resolve) => chrome.runtime.sendMessage(message, (response: QueueResponse) => {
    if (chrome.runtime.lastError) resolve(null);
    else resolve(response);
  }));
}
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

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

function showStatus(item: CartItem | undefined, index: number, total: number, message: StatusMessage, manualAction = false): void {
  document.getElementById(PANEL_ID)?.remove();
  const host = document.createElement('div');
  host.id = PANEL_ID;
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = `:host{all:initial;position:fixed;z-index:2147483647;right:18px;bottom:18px;width:min(370px,calc(100vw - 36px));color:#17231d;font:14px/1.45 system-ui,sans-serif}*{box-sizing:border-box}section{padding:16px;border:1px solid #bbd5c4;border-radius:13px;background:#fff;box-shadow:0 8px 34px #0f172a38}h2{margin:0 0 7px;color:#14532d;font-size:17px}p{margin:6px 0}.muted{color:#475569;font-size:12px}.warning{color:#854d0e}button{margin-top:10px;border:0;border-radius:7px;padding:9px 11px;background:#166534;color:white;font:inherit;font-weight:650;cursor:pointer}button:disabled{opacity:.5;cursor:wait}`;
  const section = document.createElement('section');
  const title = document.createElement('h2'); title.textContent = message.title;
  const ingredient = document.createElement('p'); ingredient.textContent = item?.ingredientName ? `${item.ingredientName}: ${item.productName}` : '';
  const detail = document.createElement('p'); detail.className = message.warning ? 'warning' : 'muted'; detail.textContent = message.detail;
  section.append(title, ingredient, detail);
  if (manualAction) {
    const next = document.createElement('button'); next.type = 'button'; next.textContent = 'I added it manually — continue';
    next.addEventListener('click', async () => {
      next.disabled = true;
      const response = await send({ type: 'continue-after-manual' });
      if (!response?.ok) { next.disabled = false; detail.textContent = 'Could not continue. Reopen the extension popup and check the current item.'; }
      else if (response.done) showStatus(item, total, total, { title: 'Cart action complete', detail: 'Check your Dunnes basket before checkout.' });
    });
    section.append(next);
  }
  if (message.progress) { const progress = document.createElement('p'); progress.className = 'muted'; progress.textContent = `Product ${index + 1} of ${total}`; section.append(progress); }
  shadow.append(style, section); document.documentElement.append(host);
}

async function processCurrentItem(): Promise<void> {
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

export default defineContentScript({
  matches: ['https://www.dunnesstoresgrocery.com/*'],
  runAt: 'document_idle',
  main() { void processCurrentItem(); },
});
