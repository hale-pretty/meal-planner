import { describe, expect, it } from 'vitest';
import { getItemRejection, isLocalAppUrl, isSameProductPage, normalizeProductTitle } from '../src/validation';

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
