import { describe, expect, it, vi } from 'vitest';
import { addAsiaMarketItem } from '../src/asia-market-cart';
const item = { ingredientName: 'Oil', productName: 'Oil', productUrl: 'https://www.asiamarket.ie/products/oil', packs: 2 };
function store(options: { multiple?: boolean; soldOut?: boolean; ambiguous?: boolean; fail?: boolean } = {}) {
  let quantity = 3;
  const request = vi.fn(async (path: string, init?: RequestInit) => {
    if (path.endsWith('products/oil.js')) return { handle: 'oil', variants: [{ id: 123, available: !options.soldOut }, ...(options.multiple ? [{ id: 456, available: true }] : [])] };
    if (path.endsWith('cart/add.js')) { quantity += JSON.parse(String(init?.body)).items[0].quantity; if (options.fail) throw new Error('Connection lost'); return { items: [] }; }
    return { items: [{ id: 123, quantity: options.ambiguous ? 3 : quantity }] };
  });
  return request;
}
describe('Asia Market session cart', () => {
  it('adds to the existing quantity with exactly one write and confirms the basket', async () => {
    const request = store();
    await addAsiaMarketItem(item, async () => true, request, item.productUrl);
    expect(request.mock.calls.map(c => c[0])).toEqual(['/products/oil.js', '/cart.js', '/cart/add.js', '/cart.js']);
    expect(JSON.parse(String(request.mock.calls[2][1]?.body))).toEqual({ items: [{ id: 123, quantity: 2 }] });
  });
  it('requires an explicit variant for products with multiple variants', async () => {
    const request = store({ multiple: true });
    await expect(addAsiaMarketItem(item, async () => true, request, item.productUrl)).rejects.toThrow('variant');
    expect(request).toHaveBeenCalledTimes(1);
    await addAsiaMarketItem({ ...item, productUrl: `${item.productUrl}?variant=123` }, async () => true, request, item.productUrl);
  });
  it('does not write unavailable products or a changed product page', async () => {
    const request = store({ soldOut: true });
    await expect(addAsiaMarketItem(item, async () => true, request, item.productUrl)).rejects.toThrow('available');
    await expect(addAsiaMarketItem(item, async () => true, request, item.productUrl.replace('oil', 'rice'))).rejects.toThrow('no longer open');
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('stops before the write when the queue is cleared during reads', async () => {
    const request = store();
    const current = vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false);
    await expect(addAsiaMarketItem(item, current, request, item.productUrl)).rejects.toThrow('stopped');
    expect(request.mock.calls.some(c => c[1]?.method === 'POST')).toBe(false);
  });
  it.each([{ fail: true }, { ambiguous: true }])('never retries an uncertain write: %o', async options => {
    const request = store(options);
    await expect(addAsiaMarketItem(item, async () => true, request, item.productUrl)).rejects.toThrow();
    expect(request.mock.calls.filter(c => c[1]?.method === 'POST')).toHaveLength(1);
  });
  it('preserves locale prefixes for product and cart endpoints', async () => {
    const request = store();
    await addAsiaMarketItem(item, async () => true, request, 'https://www.asiamarket.ie/en/products/oil');
    expect(request.mock.calls.every(c => c[0].startsWith('/en/'))).toBe(true);
  });
});
