import { test, expect, chromium, type BrowserContext, type Page } from '@playwright/test';
import path from 'node:path';

type TestItem = { ingredientName: string; productName: string; productUrl: string; packs: number };
type MockProduct = { sku: string; name: string; initialQuantity?: number; hydrateQuantityAfterMs?: number; saveDelayMs?: number; delayedControlMs?: number; noControl?: boolean; canonicalRoute?: string; replacePath?: string; wrongSkuOnFirstLoad?: string };

const productUrl = (sku: string, routeId = '258') =>
  `https://www.dunnesstoresgrocery.com/sm/delivery/rsid/${routeId}/product/test-${sku}-id-${sku}`;

async function launchExtension() {
  const extensionPath = path.resolve('.output/chrome-mv3');
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: false, ignoreDefaultArgs: ['--disable-extensions'],
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
  });
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  return { context, extensionId: new URL(worker.url()).host };
}

function productHtml(product: MockProduct): string {
  const initial = product.initialQuantity;
  const initialQuantityControls = initial === undefined ? '' : `<div data-testid="QuantityStepperContainer-pdp"><input data-testid="QuantityStepperInputField-pdp" id="${product.name}-${product.sku}" aria-label="${product.name} in your cart" type="number" value="${initial}"><button data-testid="QuantityStepperIncrementButton-pdp" aria-label="Increase quantity">+</button></div>`;
  const controls = initial === undefined
    ? `<button data-testid="addToCart_${product.sku}-button-testId" aria-label="Add to Cart ${product.name}">ADD TO CART</button>`
    : initialQuantityControls;
  const addControl = `<button data-testid="addToCart_${product.sku}-button-testId" aria-label="Add to Cart ${product.name}">ADD TO CART</button>`;
  const initialControls = product.noControl ? '' : product.delayedControlMs
    ? `<script>setTimeout(() => { document.querySelector('#controls').innerHTML = ${JSON.stringify(addControl)}; bindAdd(); }, ${product.delayedControlMs});</script>`
    : product.hydrateQuantityAfterMs ? addControl : controls;
  const script = `
    function stepper(product, quantity) {
      return '<input data-testid="QuantityStepperInputField-pdp" id="' + product.name + '-' + product.sku + '" aria-label="' + product.name + ' in your cart" type="number" value="' + quantity + '">' +
        '<button data-testid="QuantityStepperIncrementButton-pdp" aria-label="Increase quantity">+</button>';
    }
    function recordAdd(sku) {
      fetch('/__mock-cart', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: sku });
    }
    function bindAdd() {
      const add = document.querySelector('[data-testid="addToCart_${product.sku}-button-testId"]');
      if (!add) return;
      add.addEventListener('click', () => {
        recordAdd('${product.sku}');
        document.querySelector('#controls').innerHTML = '<div data-testid="QuantityStepperContainer-pdp">' + stepper({name: ${JSON.stringify(product.name)}, sku: '${product.sku}'}, 1) + '</div>';
        bindIncrement();
      }, { once: true });
    }
    function bindIncrement() {
      const button = document.querySelector('[data-testid="QuantityStepperIncrementButton-pdp"]');
      if (!button) return;
      button.addEventListener('click', () => {
        const input = document.querySelector('[data-testid="QuantityStepperInputField-pdp"]');
        input.value = String(Number(input.value) + 1);
        recordAdd('${product.sku}');
      });
    }
    bindAdd(); bindIncrement();
    ${product.hydrateQuantityAfterMs ? `setTimeout(() => {
      document.querySelector('#controls').innerHTML = ${JSON.stringify(initialQuantityControls)};
      bindIncrement();
    }, ${product.hydrateQuantityAfterMs});` : ''}
  `;
  const routeScript = product.replacePath
    ? `<script>history.replaceState({}, '', ${JSON.stringify(product.replacePath)});</script>`
    : product.canonicalRoute
      ? `<script>history.replaceState({}, '', location.pathname.replace('/rsid/257/', '/rsid/${product.canonicalRoute}/'));</script>`
      : '';
  return `<!doctype html><html><head><title>${product.name} - Dunnes Stores</title></head><body>${routeScript}
    <h1>${product.name} - Dunnes Stores</h1><main><section id="controls">${initialControls}</section>
    <aside><button data-testid="addToCart_999999999-button-testId" aria-label="Add to Cart recommendation">Recommendation</button></aside></main>
    <script>${script}</script></body></html>`;
}

async function installMockStore(context: BrowserContext, products: MockProduct[]) {
  const adds = new Map<string, number>();
  const bySku = new Map(products.map((product) => [product.sku, product]));
  const pageLoads = new Map<string, number>();
  await context.route('https://www.dunnesstoresgrocery.com/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/__mock-cart') {
      const sku = route.request().postData() ?? '';
      const delay = bySku.get(sku)?.saveDelayMs ?? 0;
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      if (route.request().failure()) return;
      adds.set(sku, (adds.get(sku) ?? 0) + 1);
      await route.fulfill({ status: 200, body: 'ok' });
      return;
    }
    const sku = url.pathname.match(/-(?:id-)?(\d+)$/)?.[1];
    const product = sku ? bySku.get(sku) : undefined;
    const visit = sku ? (pageLoads.get(sku) ?? 0) + 1 : 0;
    if (sku) pageLoads.set(sku, visit);
    const wrongSku = product?.wrongSkuOnFirstLoad && visit === 1 ? bySku.get(product.wrongSkuOnFirstLoad) : undefined;
    const responseProduct = wrongSku
      ? { ...wrongSku, replacePath: productUrl(wrongSku.sku).replace('https://www.dunnesstoresgrocery.com', '') }
      : product;
    await route.fulfill({ status: responseProduct ? 200 : 404, contentType: 'text/html', body: responseProduct ? productHtml(responseProduct) : 'Not found' });
  });
  await context.route('http://localhost:5173/**', (route) => route.fulfill({
    status: 200, contentType: 'text/html', body: '<!doctype html><html><head><title>Meal Planner test</title></head><body>Meal Planner test</body></html>',
  }));
  return adds;
}

async function stage(context: BrowserContext, items: TestItem[]): Promise<{ app: Page; productPage: Page }> {
  const app = await context.newPage();
  await app.goto('http://localhost:5173/');
  const productPagePromise = context.waitForEvent('page');
  const staged = await app.evaluate((cartItems) => new Promise<{ ok: boolean; reason?: string }>((resolve, reject) => {
    const requestId = crypto.randomUUID();
    const timeout = window.setTimeout(() => reject(new Error('Extension did not answer the stage request')), 10_000);
    const onMessage = (event: MessageEvent<{ source?: string; type?: string; requestId?: string; retailerCode?: string; ok?: boolean; reason?: string }>) => {
      if (event.source !== window || event.data?.source !== 'meal-planner-cart-helper' || event.data.type !== 'stage-result' || event.data.requestId !== requestId || event.data.retailerCode !== 'dunnes') return;
      window.clearTimeout(timeout);
      window.removeEventListener('message', onMessage);
      resolve({ ok: event.data.ok === true, reason: event.data.reason });
    };
    window.addEventListener('message', onMessage);
    window.postMessage({ source: 'meal-planner', type: 'stage-retailer-cart', retailerCode: 'dunnes', requestId, items: cartItems }, window.location.origin);
  }), items);
  expect(staged.ok, staged.reason).toBe(true);
  const productPage = await productPagePromise;
  return { app, productPage };
}

async function openPopup(context: BrowserContext, extensionId: string) {
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  return popup;
}

test('shows a plain-language empty state', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const popup = await openPopup(context, extensionId);
    await expect(popup.getByRole('heading', { name: 'Meal Planner Cart Helper' })).toBeVisible();
    await expect(popup.getByRole('status')).toContainText('No products are in progress');
    await expect(popup.getByRole('button', { name: 'Clear staged list' })).toBeDisabled();
  } finally { await context.close(); }
});

test('adds a single product after a Dunnes delivery-route redirect', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const adds = await installMockStore(context, [{ sku: '100806904', name: 'Dunnes Stores Irish Whole Milk 3L', canonicalRoute: '258', delayedControlMs: 700 }]);
    const item: TestItem = { ingredientName: 'Milk', productName: 'Dunnes Stores Irish Whole Milk 3L', productUrl: productUrl('100806904', '257'), packs: 1 };
    const { app, productPage } = await stage(context, [item]);
    await productPage.waitForURL(/rsid\/258\/product\/test-100806904-id-100806904/);
    await expect(productPage.locator('[data-testid="QuantityStepperInputField-pdp"]')).toHaveValue('1', { timeout: 20_000 });
    await expect.poll(() => adds.get('100806904')).toBe(1);
    const popup = await openPopup(context, extensionId);
    await expect(popup.getByRole('status')).toContainText('Finished sending the selected products');
    await expect(popup.getByRole('listitem')).toContainText('added; moving on');
    if (!popup.isClosed()) await popup.close(); await productPage.close(); await app.close();
  } finally { await context.close(); }
});

test('processes two products in order and adds multiple packs using the quantity stepper', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const products = [
      { sku: '100806904', name: 'Dunnes Stores Irish Whole Milk 3L', canonicalRoute: '258', saveDelayMs: 1200 },
      { sku: '100704661', name: 'Dunnes Stores Organic Carrots 1kg', initialQuantity: 2, hydrateQuantityAfterMs: 1200, canonicalRoute: '258' },
    ];
    const adds = await installMockStore(context, products);
    const items: TestItem[] = [
      { ingredientName: 'Milk', productName: products[0].name, productUrl: productUrl(products[0].sku, '257'), packs: 1 },
      { ingredientName: 'Carrots', productName: products[1].name, productUrl: productUrl(products[1].sku, '257').replace('-id-', '-'), packs: 2 },
    ];
    const { app, productPage } = await stage(context, items);
    await expect.poll(() => adds.get('100806904')).toBe(1);
    await productPage.waitForURL(/rsid\/258\/product\/test-100704661-100704661/, { timeout: 20_000 });
    await expect(productPage.locator('[data-testid="QuantityStepperInputField-pdp"]')).toHaveValue('4', { timeout: 20_000 });
    await expect.poll(() => adds.get('100704661')).toBe(2);
    const popup = await openPopup(context, extensionId);
    await expect(popup.getByRole('status')).toContainText('Finished sending the selected products');
    await expect(popup.getByRole('list')).toContainText('Milk');
    await expect(popup.getByRole('list')).toContainText('Carrots');
    await popup.close(); await productPage.close(); await app.close();
  } finally { await context.close(); }
});

test('does not add the wrong SKU and can recover by opening the queued product', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const products = [
      { sku: '100704661', name: 'Dunnes Stores Organic Carrots 1kg', wrongSkuOnFirstLoad: '100290685' },
      { sku: '100290685', name: 'Dunnes Stores Irish Onions 1kg' },
    ];
    const adds = await installMockStore(context, products);
    const item: TestItem = { ingredientName: 'Carrots', productName: products[0].name, productUrl: productUrl('100704661'), packs: 1 };
    const { app, productPage } = await stage(context, [item]);
    await productPage.waitForURL(/100290685/);
    await expect.poll(() => adds.get('100704661') ?? 0).toBe(0);
    const popup = await openPopup(context, extensionId);
    await expect(popup.getByRole('status')).toContainText('is ready');
    await popup.getByRole('button', { name: 'Open Carrots in Dunnes' }).click();
    await productPage.waitForURL(/100704661/);
    await expect(productPage.locator('[data-testid="QuantityStepperInputField-pdp"]')).toHaveValue('1', { timeout: 20_000 });
    await expect.poll(() => adds.get('100704661')).toBe(1);
    await expect.poll(() => adds.get('100290685') ?? 0).toBe(0);
    await popup.close(); await productPage.close(); await app.close();
  } finally { await context.close(); }
});

test('pauses for manual review when no add control appears', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    await installMockStore(context, [{ sku: '100000001', name: 'Test product', noControl: true }]);
    const item: TestItem = { ingredientName: 'Test', productName: 'Test product', productUrl: productUrl('100000001'), packs: 1 };
    const { app, productPage } = await stage(context, [item]);
    const popup = await openPopup(context, extensionId);
    await expect(popup.getByRole('status')).toContainText('Adding product 1 of 1');
    await expect(popup.getByRole('status')).toContainText('needs your check', { timeout: 20_000 });
    await expect(popup.getByRole('button', { name: 'I checked and added it manually — continue' })).toBeEnabled();
    await expect(popup.getByRole('button', { name: 'Clear staged list' })).toBeEnabled();
    await popup.close(); await productPage.close(); await app.close();
  } finally { await context.close(); }
});
