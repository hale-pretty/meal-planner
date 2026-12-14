import { describe, expect, it } from 'vitest';
import { getItemRejection, isLocalAppUrl, isSameProductPage, normalizeProductTitle, validateStoreBatches } from '../src/validation';

const validItem = {
  ingredientName: 'Milk', productName: 'Fresh Milk 2L',
  productUrl: 'https://www.dunnesstoresgrocery.com/product/fresh-milk', packs: 2,
};

describe('cart item validation', () => {
  it('accepts a valid Dunnes product', () => expect(getItemRejection(validItem)).toBeNull());
  it('accepts Dunnes product pages under the delivery route', () => {
    expect(getItemRejection({
      ...validItem,
      productUrl: 'https://www.dunnesstoresgrocery.com/sm/delivery/rsid/258/product/fresh-milk-id-100806905',
    })).toBeNull();
  });
  it('rejects URLs outside Dunnes product pages', () => {
    expect(getItemRejection({ ...validItem, productUrl: 'https://example.com/product/fresh-milk' })).toContain('not a Dunnes product page');
    expect(getItemRejection({ ...validItem, productUrl: 'https://www.dunnesstoresgrocery.com/search' })).toContain('not a Dunnes product page');
  });
  it('rejects invalid pack counts', () => {
    for (const packs of [0, 1.5, 51]) expect(getItemRejection({ ...validItem, packs })).toContain('pack count');
  });
  it('rejects malformed and overlong names', () => {
    expect(getItemRejection(null)).toContain('malformed');
    expect(getItemRejection({ ...validItem, ingredientName: 'x'.repeat(121) })).toContain('ingredient name');
  });
});

describe('origin and title helpers', () => {
  it('recognizes the legacy carrot URL after Dunnes adds its delivery route', () => {
    const target = 'https://www.dunnesstoresgrocery.com/product/dunnes-stores-organic-carrots-1kg-100704661';
    expect(isSameProductPage('https://www.dunnesstoresgrocery.com/sm/delivery/rsid/258/product/dunnes-stores-organic-carrots-1kg-100704661', target)).toBe(true);
    expect(isSameProductPage('https://www.dunnesstoresgrocery.com/product/carrots-id-100704661', target)).toBe(true);
    expect(isSameProductPage('https://www.dunnesstoresgrocery.com/product/onions-id-100290685', target)).toBe(false);
  });
  it('allows only HTTP localhost app origins', () => {
    expect(isLocalAppUrl('http://localhost:5173/groceries')).toBe(true);
    expect(isLocalAppUrl('http://127.0.0.1:5173')).toBe(true);
    expect(isLocalAppUrl('https://localhost')).toBe(false);
    expect(isLocalAppUrl('http://localhost.example.com')).toBe(false);
  });
  it('normalizes product titles consistently', () => {
    expect(normalizeProductTitle('Fresh Milk (2L)!')).toBe('fresh milk 2l');
  });
  it('compares product page paths while ignoring query parameters', () => {
    const target = 'https://www.dunnesstoresgrocery.com/sm/delivery/rsid/258/product/carrots-id-123';
    expect(isSameProductPage(`${target}?campaign=home`, target)).toBe(true);
    expect(isSameProductPage('https://www.dunnesstoresgrocery.com/sm/delivery/rsid/258/product/onions-id-456', target)).toBe(false);
    expect(isSameProductPage(undefined, target)).toBe(false);
  });
  it('matches the same product SKU when Dunnes changes the delivery route', () => {
    const target = 'https://www.dunnesstoresgrocery.com/sm/delivery/rsid/257/product/dunnes-easy-cook-rice-1kg-id-100742265';
    const current = 'https://www.dunnesstoresgrocery.com/sm/delivery/rsid/258/product/dunnes-easy-cook-rice-1kg-id-100742265';
    expect(isSameProductPage(current, target)).toBe(true);
  });
});

describe('retailer isolation', () => {
  const tesco = 'https://www.tesco.ie/shop/en-IE/products/260300783';
  const asia = 'https://www.asiamarket.ie/products/hs-soya-oil-1l';
  it('accepts only URLs belonging to the selected retailer', () => {
    expect(getItemRejection({ ...validItem, productUrl: tesco }, 'tesco')).toBeNull();
    expect(getItemRejection({ ...validItem, productUrl: asia }, 'asia-market')).toBeNull();
    expect(getItemRejection({ ...validItem, productUrl: tesco }, 'asia-market')).not.toBeNull();
    for (const productUrl of ['https://www.tesco.ie.evil.test/shop/en-IE/products/260300783', 'https://user@www.tesco.ie/shop/en-IE/products/260300783', 'http://www.tesco.ie/shop/en-IE/products/260300783', 'https://www.tesco.ie/shop/en-IE/login']) expect(getItemRejection({ ...validItem, productUrl }, 'tesco')).not.toBeNull();
  });
  it('handles canonical store routes and rejects variant/SKU mismatches', () => {
    expect(isSameProductPage(tesco.replace('/shop/', '/groceries/'), tesco)).toBe(true);
    expect(isSameProductPage(tesco.replace('260300783', '123'), tesco)).toBe(false);
    expect(isSameProductPage(asia.replace('www.', ''), asia)).toBe(true);
    expect(isSameProductPage(`${asia}?variant=2`, `${asia}?variant=1`)).toBe(false);
    expect(isSameProductPage(tesco, asia)).toBe(false);
  });

  it('validates sequential multi-store batches and rejects duplicates or cross-store URLs', () => {
    const valid = validateStoreBatches([
      { retailerCode: 'dunnes', items: [validItem] },
      { retailerCode: 'asia-market', items: [{ ...validItem, productUrl: asia }] },
      { retailerCode: 'tesco', items: [{ ...validItem, productUrl: tesco }] },
    ]);
    expect(valid.error).toBeUndefined();
    expect(valid.batches).toHaveLength(3);

    expect(validateStoreBatches([]).error).toContain('at least one');
    expect(validateStoreBatches([
      { retailerCode: 'dunnes', items: [validItem] },
      { retailerCode: 'dunnes', items: [validItem] },
    ]).error).toContain('Duplicate store');
    expect(validateStoreBatches([
      { retailerCode: 'dunnes', items: [{ ...validItem, productUrl: tesco }] },
    ]).error).toContain('Dunnes product 1');
  });
});
