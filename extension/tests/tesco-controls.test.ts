// @vitest-environment-options {"url":"https://www.tesco.ie/shop/en-IE/products/260300783"}
import { afterEach, describe, expect, it, vi } from 'vitest';
import { findTescoControl, isTescoSignedOut, readTescoBasket, setTescoQuantity } from '../src/tesco-controls';
const item = { ingredientName: 'Eggs', productName: 'Tesco Eggs 12 Pack', productUrl: 'https://www.tesco.ie/shop/en-IE/products/260300783', packs: 2 };
function page(basket = '<p>Grocery basket empty</p>', recommendations = true) {
  const doc = document;
  doc.body.innerHTML = `<main><section><h1>Tesco Eggs 12 Pack</h1><form><input type="number" aria-label="Quantity" value="1"><button>Add</button></form></section>${recommendations ? '<aside><input type="number" value="1"><button>Add</button></aside>' : ''}</main><aside aria-label="Basket">${basket}</aside>`;
  doc.querySelectorAll<HTMLElement>('input, button').forEach(el => vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ width: 100, height: 30 } as DOMRect));
  return doc;
}
afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });
describe('Tesco product and basket controls', () => {
  it('isolates the primary product and reads an empty basket separately from the pre-submit amount', () => {
    const doc = page();
    const control = findTescoControl(item, doc)!;
    expect(control.input.value).toBe('1');
    expect(readTescoBasket(item, control, doc)).toBe(0);
    expect(control.scope.querySelector('h1')).not.toBeNull();
  });
  it('reads the existing product basket quantity by SKU', () => {
    const doc = page(`<div><a href="${item.productUrl}">Eggs</a><input type="number" aria-label="Quantity" value="3"></div>`);
    expect(readTescoBasket(item, findTescoControl(item, doc)!, doc)).toBe(3);
  });
  it('does not treat an unloaded basket as empty', () => {
    const doc = page('Loading…');
    expect(readTescoBasket(item, findTescoControl(item, doc)!, doc)).toBeNull();
  });
  it('rejects a different product URL or heading', () => {
    const doc = page();
    expect(findTescoControl({ ...item, productUrl: item.productUrl.replace('260300783', '123') }, doc)).toBeNull();
    doc.querySelector('h1')!.textContent = 'Recommended eggs';
    expect(findTescoControl(item, doc)).toBeNull();
  });
  it('rejects multiple primary add buttons instead of choosing a recommendation', () => {
    const doc = page();
    const button = doc.querySelector('form button')!;
    button.parentElement!.append(button.cloneNode(true));
    vi.spyOn(button.parentElement!.lastElementChild!, 'getBoundingClientRect').mockReturnValue({ width: 100, height: 30 } as DOMRect);
    expect(findTescoControl(item, doc)).toBeNull();
  });
  it('ignores nested basket rows for other products when reading this SKU', () => {
    const doc = page(`<div data-testid="basket-item"><a href="${item.productUrl}">Eggs</a><input type="number" value="3"></div><div data-testid="basket-item"><a href="${item.productUrl.replace('260300783', '123')}">Rice</a><input type="number" value="8"></div>`);
    expect(readTescoBasket(item, findTescoControl(item, doc)!, doc)).toBe(3);
  });
  it('does not borrow another SKU’s input if this product quantity is missing', () => {
    const doc = page(`<div><a href="${item.productUrl}">Eggs</a></div><div><a href="${item.productUrl.replace('260300783', '123')}">Rice</a><input type="number" value="8"></div>`);
    expect(readTescoBasket(item, findTescoControl(item, doc)!, doc)).toBeNull();
  });
  it('pauses weight-based quantity controls', () => {
    const doc = page();
    doc.querySelector('main input')!.setAttribute('aria-label', 'Quantity in kg');
    expect(findTescoControl(item, doc)).toBeNull();
  });

  it('recognizes the live Tesco Add button whose accessible name includes quantity and product', () => {
    const doc = page();
    const input = doc.querySelector<HTMLInputElement>('main input')!;
    input.type = 'text'; input.inputMode = 'numeric'; input.maxLength = 2;
    const button = doc.querySelector('main button')!;
    button.setAttribute('data-auto', 'quantity-controls-add-button');
    button.setAttribute('aria-label', 'add 1 Tesco Eggs 12 Pack');
    button.innerHTML = '<span>Add</span>';
    const control = findTescoControl(item, doc);
    expect(control?.button).toBe(button);
    expect(control?.input).toBe(input);
    expect(readTescoBasket(item, control!, doc)).toBe(0);
  });

  it('finds an existing product at rest without an Add or Update button', () => {
    const doc = page('');
    const scope = doc.querySelector('section')!;
    scope.className = 'pdp-tile';
    const input = scope.querySelector<HTMLInputElement>('input')!;
    input.value = '3';
    const button = scope.querySelector('button')!;
    button.textContent = '+';
    button.className = 'online-components-product-tile-buybox-increment-button__button';
    scope.insertAdjacentHTML('beforeend', '<div class="online-components-product-tile-product-in-basket-message__success-message"><p>3 in basket</p></div>');
    const control = findTescoControl(item, doc)!;
    expect(control.input).toBe(input);
    expect(control.button).toBeUndefined();
    expect(readTescoBasket(item, undefined, doc)).toBe(3);
    setTescoQuantity(input, 5);
    expect(readTescoBasket(item, undefined, doc)).toBe(3);
    button.disabled = true; input.disabled = true;
    scope.querySelector('p')!.textContent = '5 in basket';
    expect(findTescoControl(item, doc)).toBeNull();
    expect(readTescoBasket(item, undefined, doc)).toBe(5);
  });

  it('reads the persisted mini-basket quantity label without an editable basket input', () => {
    const doc = page(`<div><a href="${item.productUrl}">Eggs</a><span class="online-components-product-tile-buybox-quantity__label" aria-label="Quantity of Tesco Eggs 12 Pack">3</span></div>`);
    expect(readTescoBasket(item, undefined, doc)).toBe(3);
  });

  it('does not report a saved count when the primary and mini-basket disagree', () => {
    const doc = page(`<div><a href="${item.productUrl}">Eggs</a><span class="online-components-product-tile-buybox-quantity__label">3</span></div>`);
    doc.querySelector('section')!.insertAdjacentHTML('beforeend', '<div class="online-components-product-tile-product-in-basket-message__success-message">5 in basket</div>');
    expect(readTescoBasket(item, undefined, doc)).toBeNull();
  });

  it('waits for sign-in instead of attempting an anonymous add', () => {
    const doc = page();
    doc.body.insertAdjacentHTML('afterbegin', '<header><a href="https://www.tesco.ie/account/login/en-IE">Sign in</a></header>');
    vi.spyOn(doc.querySelector('header a')!, 'getBoundingClientRect').mockReturnValue({ width: 100, height: 30 } as DOMRect);
    expect(isTescoSignedOut(doc)).toBe(true);
    expect(findTescoControl(item, doc)).toBeNull();
    expect(readTescoBasket(item, undefined, doc)).toBeNull();
  });

  it('reads the signed-in mini-trolley output by product ID', () => {
    const doc = page(`<li data-auto="mini-trolley-content-item" data-product-id="260300783"><a href="${item.productUrl}">Eggs</a><output aria-label="Quantity" data-auto="trolley-product-quantity" data-testid="quantity-260300783"><h5>3<br></h5></output></li>`);
    expect(readTescoBasket(item, undefined, doc)).toBe(3);
  });

  it('can start a new product when the signed-in basket already has another item', () => {
    const doc = page('<li data-auto="mini-trolley-content-item" data-product-id="123"><a href="https://www.tesco.ie/shop/en-IE/products/123">Other product</a><output aria-label="Quantity" data-auto="trolley-product-quantity"><h5>1<br></h5></output></li>');
    expect(readTescoBasket(item, undefined, doc)).toBe(0);
  });

  it('does not infer absence from an incompletely loaded mini-trolley row', () => {
    const doc = page('<li data-auto="mini-trolley-content-item" data-product-id="123"><a href="https://www.tesco.ie/shop/en-IE/products/123">Other product</a><input type="number" value="1"></li>');
    expect(readTescoBasket(item, undefined, doc)).toBeNull();
  });

  it('does not confirm an optimistic primary quantity while the mini-basket is saving', () => {
    const doc = page(`<li data-auto="mini-trolley-content-item" data-product-id="260300783"><a href="${item.productUrl}">Eggs</a><output data-auto="trolley-product-quantity">5</output><div aria-busy="true"></div></li>`);
    doc.querySelector('section')!.insertAdjacentHTML('beforeend', '<div class="online-components-product-tile-product-in-basket-message__success-message">5 in basket</div>');
    expect(readTescoBasket(item, undefined, doc)).toBeNull();
    doc.querySelector('[aria-busy]')!.setAttribute('aria-busy', 'false');
    expect(readTescoBasket(item, undefined, doc)).toBe(5);
  });

});
