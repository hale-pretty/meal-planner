import { chromium, expect, type BrowserContext, type Page } from '@playwright/test';
import path from 'node:path';
import type { CartItem } from '../src/types';
import type { RetailerCode } from '../src/retailers';
export async function launchExtension() {
  const extensionPath = path.resolve('.output/chrome-mv3');
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: false, ignoreDefaultArgs: ['--disable-extensions'],
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
  });
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  await context.route('http://localhost:5173/**', route => route.fulfill({ contentType: 'text/html', body: '<html><body>Meal Planner test</body></html>' }));
  return { context, extensionId: new URL(worker.url()).host };
}
export async function requestStage(app: Page, retailerCode: RetailerCode, items: CartItem[]) {
  return app.evaluate(({ retailerCode, items }) => new Promise<{ ok: boolean; reason?: string }>((resolve, reject) => {
    const requestId = crypto.randomUUID();
    const timeout = setTimeout(() => reject(new Error('No extension response')), 10_000);
    const listener = (event: MessageEvent) => {
      if (event.source !== window || event.data?.source !== 'meal-planner-cart-helper' || event.data.requestId !== requestId) return;
      clearTimeout(timeout); window.removeEventListener('message', listener); resolve(event.data);
    };
    window.addEventListener('message', listener);
    window.postMessage({ source: 'meal-planner', type: 'stage-retailer-cart', requestId, retailerCode, items }, location.origin);
  }), { retailerCode, items });
}
export async function stageCart(context: BrowserContext, retailerCode: RetailerCode, items: CartItem[]) {
  const app = await context.newPage(); await app.goto('http://localhost:5173/');
  const tab = context.waitForEvent('page');
  const response = await requestStage(app, retailerCode, items);
  expect(response.ok, response.reason).toBe(true);
  return { app, productPage: await tab };
}
export async function openPopup(context: BrowserContext, extensionId: string) {
  const popup = await context.newPage(); await popup.goto(`chrome-extension://${extensionId}/popup.html`); return popup;
}
