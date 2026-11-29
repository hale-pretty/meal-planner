import type { CartItem } from './types';
import { getProductSku, isSameProductPage } from './validation';

type JsonRequest = (path: string, init?: RequestInit) => Promise<unknown>;
export async function storeJson(path: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(path, { ...init, credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error('The store did not accept the cart request.');
  return response.json();
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object') throw new Error('The store returned an unreadable response.');
  return value as Record<string, unknown>;
}
export function variantQuantity(cart: unknown, variantId: number): number {
  const items = record(cart).items;
  if (!Array.isArray(items)) throw new Error('The basket quantity could not be read.');
  let quantity = 0;
  for (const value of items) {
    const item = record(value);
    if (item.variant_id !== variantId && item.id !== variantId) continue;
    if (!Number.isSafeInteger(item.quantity) || Number(item.quantity) < 0) throw new Error('The basket quantity could not be read.');
    quantity += Number(item.quantity);
  }
  return quantity;
}
/** One write only. If its result is uncertain, leave the queue for manual review. */
export async function addAsiaMarketItem(item: CartItem, isCurrent: () => Promise<boolean>, request: JsonRequest = storeJson, pageUrl = location.href): Promise<void> {
  if (!isSameProductPage(pageUrl, item.productUrl) || !(await isCurrent())) throw new Error('The selected product is no longer open.');
  const url = new URL(pageUrl);
  const root = url.pathname.match(/^\/[a-z]{2}\//)?.[0] ?? '/';
  const handle = getProductSku(item.productUrl);
  const product = record(await request(`${root}products/${handle}.js`));
  if (product.handle !== handle || !Array.isArray(product.variants)) throw new Error('The selected product could not be confirmed.');
  const requestedVariant = new URL(item.productUrl).searchParams.get('variant');
  const variants = product.variants.map(record);
  const variant = requestedVariant ? variants.find(v => String(v.id) === requestedVariant) : variants.length === 1 ? variants[0] : undefined;
  if (!variant || !Number.isSafeInteger(variant.id) || variant.available !== true) throw new Error('Choose an available product variant on Asia Market, add it manually, then continue.');
  const id = Number(variant.id);
  const baseline = variantQuantity(await request(`${root}cart.js`), id);
  const expected = baseline + item.packs;
  const rules = variant.quantity_rule ? record(variant.quantity_rule) : undefined;
  if (rules && (expected < Number(rules.min ?? 1) || (rules.max != null && expected > Number(rules.max)) || expected % Number(rules.increment ?? 1) !== 0)) throw new Error('The selected quantity does not meet the store’s purchase limits.');
  if (!(await isCurrent())) throw new Error('The shopping list was stopped.');
  await request(`${root}cart/add.js`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: [{ id, quantity: item.packs }] }) });
  // Read back the session basket rather than trusting an optimistic page counter.
  const quantity = variantQuantity(await request(`${root}cart.js`), id);
  if (quantity !== expected) throw new Error(`Asia Market did not confirm ${expected} packs in the basket. Check what was added before continuing.`);
}
