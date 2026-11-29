import { test, expect, type BrowserContext } from '@playwright/test';
import { launchExtension, openPopup, requestStage, stageCart } from './helpers';
import type { CartItem } from '../src/types';
const asia = (handle = 'oil'): CartItem => ({ ingredientName: handle, productName: handle, productUrl: `https://www.asiamarket.ie/products/${handle}`, packs: 2 });
async function mockAsia(context: BrowserContext, options: { multiple?: boolean; failAfterWrite?: boolean; delayRead?: boolean } = {}) {
  const quantities = new Map([['oil', 3], ['rice', 0]]);
  const writes: { id: number; quantity: number }[] = [];
  await context.route('https://www.asiamarket.ie/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/cart/add.js')) {
      const item = JSON.parse(route.request().postData()!).items[0]; writes.push(item);
      const handle = item.id === 123 ? 'oil' : 'rice'; quantities.set(handle, quantities.get(handle)! + item.quantity);
      if (options.failAfterWrite) { await route.abort(); return; }
      await route.fulfill({ json: { items: [item] } }); return;
    }
    if (url.pathname.endsWith('/cart.js')) {
      if (options.delayRead) await new Promise(resolve => setTimeout(resolve, 1000));
      await route.fulfill({ json: { items: [...quantities].map(([key, quantity]) => ({ id: key === 'oil' ? 123 : 456, quantity })) } }); return;
    }
    if (url.pathname.endsWith('.js')) {
      const handle = url.pathname.includes('rice') ? 'rice' : 'oil';
      await route.fulfill({ json: { handle, variants: [{ id: handle === 'oil' ? 123 : 456, available: true }, ...(options.multiple ? [{ id: 789, available: true }] : [])] } }); return;
    }
    await route.fulfill({ contentType: 'text/html', body: '<html><body><h1>Asia Market product</h1></body></html>' });
  });
  return { quantities, writes };
}
test('Asia Market adds two products to existing quantities and completes the queue', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const { quantities, writes } = await mockAsia(context);
    const { productPage } = await stageCart(context, 'asia-market', [asia(), asia('rice')]);
    await expect.poll(() => writes.length).toBe(2);
    expect(quantities.get('oil')).toBe(5); expect(quantities.get('rice')).toBe(2);
    await expect(productPage).toHaveURL('https://www.asiamarket.ie/cart');
    const popup = await openPopup(context, extensionId);
    await expect(popup.getByRole('status')).toContainText('Finished sending');
  } finally { await context.close(); }
});
test('Asia Market pauses ambiguous variants and supports manual continuation', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const { writes } = await mockAsia(context, { multiple: true });
    const { productPage } = await stageCart(context, 'asia-market', [asia()]);
    const popup = await openPopup(context, extensionId);
    await expect(popup.getByRole('status')).toContainText('needs your check');
    expect(writes).toHaveLength(0);
    await expect(productPage.getByText('Choose an available product variant', { exact: false })).toBeVisible();
    await popup.getByRole('button', { name: 'I checked and added it manually — continue' }).click();
    await expect(popup.getByRole('status')).toContainText('Finished sending');
  } finally { await context.close(); }
});
test('Asia Market never retries an uncertain add, including after a reload', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const { writes } = await mockAsia(context, { failAfterWrite: true });
    const { productPage } = await stageCart(context, 'asia-market', [asia()]);
    const popup = await openPopup(context, extensionId);
    await expect(popup.getByRole('status')).toContainText('needs your check');
    await productPage.reload();
    await expect(productPage.getByText('An earlier attempt was interrupted.', { exact: false })).toBeVisible();
    expect(writes).toHaveLength(1);
  } finally { await context.close(); }
});
test('an active queue cannot be replaced by another store, and clearing stops the write', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const { writes } = await mockAsia(context, { delayRead: true });
    const { app } = await stageCart(context, 'asia-market', [asia()]);
    const response = await requestStage(app, 'tesco', [{ ...asia(), productUrl: 'https://www.tesco.ie/shop/en-IE/products/123' }]);
    expect(response.ok).toBe(false); expect(response.reason).toContain('already in progress');
    const popup = await openPopup(context, extensionId);
    await popup.getByRole('button', { name: 'Clear staged list' }).click();
    await expect(popup.getByRole('status')).toContainText('No products');
    await app.waitForTimeout(1500);
    expect(writes).toHaveLength(0);
  } finally { await context.close(); }
});
const tescoItem: CartItem = { ingredientName: 'Eggs', productName: 'Tesco Eggs 12 Pack', productUrl: 'https://www.tesco.ie/shop/en-IE/products/260300783', packs: 2 };
async function mockTesco(context: BrowserContext, baseline: number, options: { login?: boolean; fail?: boolean; optimistic?: boolean; saveDelayMs?: number; onConfirmed?: () => void } = {}) {
  const writes: number[] = [];
  await context.route('https://www.tesco.ie/**', async route => {
    if (route.request().url().endsWith('/__cart')) {
      const value = Number(route.request().postData()); writes.push(value);
      if (options.saveDelayMs) await new Promise(resolve => setTimeout(resolve, options.saveDelayMs));
      options.onConfirmed?.();
      await route.fulfill({ status: options.fail ? 500 : 200, json: { quantity: value } }); return;
    }
    await route.fulfill({ contentType: 'text/html', body: options.login
      ? '<html><body><header><a href="/account/login/en-IE">Sign in</a></header><h1>Sign in to Tesco</h1></body></html>'
      : `<!doctype html><html><body><header><a href="/account/dashboard/en-IE">My account</a></header>
      <main><section class="pdp-tile"><h1 data-auto="pdp-product-title">Tesco Eggs 12 Pack</h1>
      <div data-auto="pdp-buy-box"><input type="text" inputmode="numeric" aria-label="Quantity" maxlength="2" value="${baseline || 1}"><div id="actions"></div><div id="saved"></div></div></section>
      <aside><input type="number" value="1"><button>Add</button></aside></main>
      <aside aria-label="Basket items" data-testid="basket-items-container" id="basket"></aside><script>
      let saved = ${baseline}; let pending = false;
      const input = document.querySelector('.pdp-tile input');
      function render() {
        const changed = Number(input.value) !== saved;
        document.querySelector('#actions').innerHTML = !saved || changed
          ? '<button data-auto="quantity-controls-add-button" aria-label="' + (saved ? 'update' : 'add') + ' ' + input.value + ' Tesco Eggs 12 Pack"><span>' + (saved ? 'Update' : 'Add') + '</span></button>'
          : '<button class="online-components-product-tile-buybox-increment-button__button" aria-label="Increase quantity of Tesco Eggs 12 Pack">+</button>';
        document.querySelector('#saved').innerHTML = saved ? '<div class="online-components-product-tile-product-in-basket-message__success-message"><p>' + saved + ' in basket</p></div>' : '';
        document.querySelector('#basket').innerHTML = saved
          ? '<li data-auto="mini-trolley-content-item" data-product-id="260300783"><a href="${tescoItem.productUrl}">Tesco Eggs 12 Pack</a><output data-auto="trolley-product-quantity" aria-label="Quantity"><h5>' + saved + '<br></h5></output><div aria-busy="' + pending + '"></div></li>'
          : '<li data-auto="mini-trolley-content-item" data-product-id="123"><a href="https://www.tesco.ie/shop/en-IE/products/123">Existing product</a><output data-auto="trolley-product-quantity" aria-label="Quantity"><h5>1<br></h5></output></li>';
        const button = document.querySelector('#actions button');
        button.onclick = async () => {
          const value = Number(input.value); const previous = saved;
          pending = true; if (${Boolean(options.optimistic)}) saved = value; render();
          input.disabled = true; document.querySelector('#actions').replaceChildren();
          const response = await fetch('/__cart', { method: 'POST', body: String(value) });
          if (!response.ok) { saved = previous; pending = false; input.disabled = false; render(); return; }
          saved = (await response.json()).quantity; pending = false;
          input.value = String(saved); input.disabled = false; render();
        };
      }
      input.addEventListener('input', render); render();
      </script></body></html>` });
  });
  return writes;
}
for (const baseline of [0, 3]) {
  test(`Tesco submits the combined total and verifies saved quantity after Add/Update disappears: baseline ${baseline}`, async () => {
    const { context, extensionId } = await launchExtension();
    try {
      const writes = await mockTesco(context, baseline);
      const { productPage } = await stageCart(context, 'tesco', [tescoItem]);
      const popup = await openPopup(context, extensionId);
      await expect(popup.getByRole('status')).toContainText('Finished sending', { timeout: 20_000 });
      expect(writes).toEqual([baseline + 2]);
      await expect(productPage.locator('#basket output[data-auto="trolley-product-quantity"]')).toHaveText(String(baseline + 2));
      await expect(productPage.locator('#actions')).not.toContainText('Update');
    } finally { await context.close(); }
  });
}
test('Tesco login pages pause without clicking any add action', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const writes = await mockTesco(context, 0, { login: true });
    await stageCart(context, 'tesco', [tescoItem]);
    const popup = await openPopup(context, extensionId);
    await expect(popup.getByRole('status')).toContainText('needs your check', { timeout: 20_000 });
    expect(writes).toHaveLength(0);
  } finally { await context.close(); }
});
test('Tesco does not retry a failed update or treat the edited input as a saved count', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const writes = await mockTesco(context, 3, { fail: true });
    const { productPage } = await stageCart(context, 'tesco', [tescoItem]);
    const popup = await openPopup(context, extensionId);
    await expect(popup.getByRole('status')).toContainText('needs your check', { timeout: 25_000 });
    expect(writes).toEqual([5]);
    await expect(productPage.locator('#basket output[data-auto="trolley-product-quantity"]')).toHaveText('3');
    await productPage.reload();
    await expect(productPage.getByText('An earlier attempt was interrupted.', { exact: false })).toBeVisible();
    expect(writes).toEqual([5]);
  } finally { await context.close(); }
});

test('Tesco waits for the saved response when both visible counts update optimistically', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    let confirmed = false;
    const writes = await mockTesco(context, 3, { optimistic: true, saveDelayMs: 6000, onConfirmed: () => { confirmed = true; } });
    await stageCart(context, 'tesco', [tescoItem]);
    const popup = await openPopup(context, extensionId);
    await expect(popup.getByRole('status')).toContainText('Finished sending', { timeout: 20_000 });
    expect(confirmed).toBe(true);
    expect(writes).toEqual([5]);
  } finally { await context.close(); }
});
