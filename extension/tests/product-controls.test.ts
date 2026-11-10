import { afterEach, describe, expect, it, vi } from 'vitest';
import { findProductControl, getProductSku, isProductHeadingMatch, readProductQuantity } from '../src/product-controls';
import type { CartItem } from '../src/types';

const item: CartItem = {
  ingredientName: 'Milk',
  productName: 'Dunnes Stores Irish Whole Milk 3L',
  productUrl: 'https://www.dunnesstoresgrocery.com/sm/delivery/rsid/258/product/dunnes-stores-irish-whole-milk-3l-id-100806904',
  packs: 2,
};

function makeVisible(element: HTMLElement, top = 100): void {
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({
    x: 0, y: top, width: 200, height: 32, top, right: 200, bottom: top + 32, left: 0,
    toJSON: () => ({}),
  });
}

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });

describe('Dunnes product controls', () => {
  it('extracts Dunnes SKU IDs from product URLs', () => {
    expect(getProductSku(item.productUrl)).toBe('100806904');
    expect(getProductSku('https://www.dunnesstoresgrocery.com/product/dunnes-stores-organic-carrots-1kg-100704661')).toBe('100704661');
    expect(getProductSku('not a URL')).toBeNull();
  });

  it('accepts the retailer suffix on the detail page heading', () => {
    expect(isProductHeadingMatch('Dunnes Stores Irish Whole Milk 3L - Dunnes Stores', item.productName)).toBe(true);
    expect(isProductHeadingMatch('Dunnes Stores Irish Whole Milk 2L - Dunnes Stores', item.productName)).toBe(false);
  });

  it('selects the SKU-specific detail-page CTA despite recommendation CTAs', () => {
    document.body.innerHTML = `
      <div id="root">
        <h1>Dunnes Stores Irish Whole Milk 3L - Dunnes Stores</h1>
        <button data-testid="addToCart_100806904-button-testId" aria-label="Add to Cart Dunnes Stores Irish Whole Milk 3L €3.25">Add to Cart</button>
        <button data-testid="addToCart_100806945-button-testId" aria-label="Add to Cart Dunnes Stores Fruit Fromage Frais €1.29">Add to Cart</button>
      </div>`;
    document.querySelectorAll<HTMLElement>('button').forEach((button) => makeVisible(button));

    const control = findProductControl(item);
    expect(control?.addButton?.getAttribute('data-testid')).toBe('addToCart_100806904-button-testId');
    expect(control?.quantityInput).toBeUndefined();
  });

  it('finds the selected product quantity control and its increment action', () => {
    document.body.innerHTML = `
      <h1>Dunnes Stores Irish Whole Milk 3L - Dunnes Stores</h1>
      <div data-testid="QuantityStepperContainer-pdp">
        <button data-testid="QuantityStepperDecrementButton-pdp" aria-label="Decrease quantity"></button>
        <input data-testid="QuantityStepperInputField-pdp" id="Dunnes Stores Irish Whole Milk 3L-100806904" aria-label="Dunnes Stores Irish Whole Milk 3L in your cart" type="number" value="1">
        <button data-testid="QuantityStepperIncrementButton-pdp" aria-label="Increase quantity"></button>
      </div>`;
    const input = document.querySelector<HTMLInputElement>('input')!;
    const increment = document.querySelector<HTMLButtonElement>('[data-testid="QuantityStepperIncrementButton-pdp"]')!;
    makeVisible(input);
    makeVisible(increment);

    const control = findProductControl(item);
    expect(control?.quantityInput).toBe(input);
    expect(control?.incrementButton).toBe(increment);
    expect(readProductQuantity(control!)).toBe(1);
  });

  it('uses the URL SKU when Dunnes displays a different catalog heading', () => {
    document.body.innerHTML = `
      <h1>Dunnes Stores Irish Onions 1kg - Dunnes Stores</h1>
      <button data-testid="addToCart_100806904-button-testId" aria-label="Add to Cart unrelated product">Add to Cart</button>
      <button data-testid="addToCart_100806945-button-testId" aria-label="Add to Cart Dunnes Stores My Family Favourites Onions 1kg €1.19">Add to Cart</button>`;
    const buttons = document.querySelectorAll<HTMLElement>('button');
    makeVisible(buttons[0]);
    makeVisible(buttons[1]);

    const mismatchItem: CartItem = {
      ...item,
      productName: 'Dunnes Stores My Family Favourites Onions 1kg',
      productUrl: 'https://www.dunnesstoresgrocery.com/sm/delivery/rsid/258/product/dunnes-stores-my-family-favourites-onions-1kg-id-100806904',
    };
    expect(findProductControl(mismatchItem)?.addButton).toBe(buttons[0]);
  });

  it('still requires a matching heading when no SKU is present', () => {
    document.body.innerHTML = '<h1>Dunnes Stores Irish Whole Milk 2L - Dunnes Stores</h1>';
    const noSkuItem = { ...item, productUrl: 'https://www.dunnesstoresgrocery.com/product/onions' };
    expect(findProductControl(noSkuItem)).toBeNull();
  });
});
