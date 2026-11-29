import type { CartItem } from './types';
import { getProductSku, isSameProductPage, normalizeProductTitle } from './validation';

const visible = (el: HTMLElement) => {
  const rect = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
};
const label = (el: HTMLElement) => (el.getAttribute('aria-label') ?? el.textContent ?? '').trim();
const wholeNumber = (value: string): number | null => {
  const text = value.trim();
  const number = Number(text);
  return /^\d+$/.test(text) && Number.isSafeInteger(number) ? number : null;
};
const isAction = (button: HTMLButtonElement) => /^(?:add|add to (?:basket|trolley)|update)$/i.test(button.textContent?.trim() ?? '');
const quantityInput = (input: HTMLInputElement) => input.type === 'number' || /quantity/i.test(`${input.name} ${input.id} ${input.getAttribute('aria-label')}`);
const isIncrement = (button: HTMLButtonElement) => button.classList.contains('online-components-product-tile-buybox-increment-button__button') || /^(?:increase|increment)\b/i.test(label(button));

export type TescoControl = { input: HTMLInputElement; button?: HTMLButtonElement; scope: HTMLElement };

function productScope(item: CartItem, page: Document): HTMLElement | null {
  if (!isSameProductPage(page.location.href, item.productUrl)) return null;
  const headings = [...page.querySelectorAll<HTMLHeadingElement>('h1')].filter(h => normalizeProductTitle(h.textContent ?? '') === normalizeProductTitle(item.productName));
  if (headings.length !== 1) return null;
  // The primary tile stays in the DOM when Add is replaced by the resting
  // quantity controls. It excludes the sticky tile, basket and recommendations.
  const tile = headings[0].closest<HTMLElement>('.pdp-tile');
  if (tile) return tile;
  let scope = headings[0].parentElement;
  while (scope && !['BODY', 'HTML'].includes(scope.tagName)) {
    const inputs = [...scope.querySelectorAll<HTMLInputElement>('input')].filter(quantityInput);
    const actions = [...scope.querySelectorAll<HTMLButtonElement>('button')].filter(b => isAction(b) || isIncrement(b));
    if (inputs.length && actions.length) return scope;
    if (scope.tagName === 'MAIN') break;
    scope = scope.parentElement;
  }
  return null;
}

export function isTescoSignedOut(page: Document = document): boolean {
  return /\/account\/(?:login|signin)(?:\/|$)/i.test(page.location.pathname)
    || [...page.querySelectorAll<HTMLAnchorElement>('a[href]')].some(a => {
      try { return /\/account\/(?:login|signin)(?:\/|$)/i.test(new URL(a.href).pathname) && /^sign in$|^log in$/i.test(a.textContent?.trim() ?? '') && visible(a); }
      catch { return false; }
    });
}

/** An existing product has an input and +/- controls, with no Add or Update. */
export function findTescoControl(item: CartItem, page: Document = document): TescoControl | null {
  const scope = productScope(item, page);
  if (!scope || isTescoSignedOut(page)) return null;
  const inputs = [...scope.querySelectorAll<HTMLInputElement>('input')].filter(i => visible(i) && !i.disabled && quantityInput(i));
  if (inputs.length !== 1 || wholeNumber(inputs[0].value) === null) return null;
  if (/\b(?:kg|kilograms?|grams?)\b/i.test(`${label(inputs[0])} ${inputs[0].name}`)
    || [...scope.querySelectorAll('select, input[type="radio"]:checked')].some(el => /^(?:kg|weight)$/i.test((el as HTMLInputElement).value))) return null;
  const buttons = [...scope.querySelectorAll<HTMLButtonElement>('button')].filter(b => visible(b) && !b.disabled && b.getAttribute('aria-disabled') !== 'true');
  const actions = buttons.filter(isAction);
  if (actions.length > 1 || (!actions.length && !buttons.some(isIncrement))) return null;
  return { input: inputs[0], button: actions[0], scope };
}

function displayedQuantity(scope: HTMLElement): number | null {
  const values = new Set<number>();
  // These components are driven by Tesco's basket state. The editable input
  // reflects the pending total and must not stand in for a saved basket count.
  for (const el of scope.querySelectorAll<HTMLElement>('.online-components-product-tile-buybox-quantity__label, output[data-auto="trolley-product-quantity"]')) {
    const n = wholeNumber(el.textContent ?? '');
    if (n !== null) values.add(n);
  }
  const messages = [...scope.querySelectorAll<HTMLElement>('.online-components-product-tile-product-in-basket-message__success-message')];
  const text = messages.length ? messages.map(el => el.textContent ?? '').join(' ') : scope.textContent ?? '';
  for (const match of text.matchAll(/\b(\d+)\s+in (?:your )?(?:basket|trolley)\b|\bquantity\s*:\s*(\d+)\b/gi)) values.add(Number(match[1] ?? match[2]));
  return values.size === 1 ? [...values][0] : null;
}

/** Read persisted quantity even while the primary action is replaced/disabled. */
export function readTescoBasket(item: CartItem, _control?: TescoControl | null, page: Document = document): number | null {
  const primary = productScope(item, page);
  if (!primary || isTescoSignedOut(page)) return null;
  const quantities = new Set<number>();
  const productQuantity = displayedQuantity(primary);
  if (productQuantity !== null) quantities.add(productQuantity);
  const roots = [...page.querySelectorAll<HTMLElement>('[data-testid*="basket"], [data-testid*="trolley"], #basket, #mini-trolley, .mini-trolley, [aria-label*="basket" i], [aria-label*="trolley" i]')];
  for (const heading of page.querySelectorAll<HTMLElement>('h2, h3, [role="heading"]')) {
    if (/^(basket|trolley)$/i.test(heading.textContent?.trim() ?? '') && heading.parentElement) roots.push(heading.parentElement);
  }
  const baskets = [...new Set(roots)].filter(root => !root.contains(primary) && !primary.contains(root));
  for (const root of baskets.filter(root => !baskets.some(other => other !== root && other.contains(root)))) {
    // The primary count updates optimistically too. A loading mini-basket
    // must block confirmation even if that primary message already changed.
    if (root.matches('[aria-busy="true"]') || root.querySelector('[aria-busy="true"]')) return null;
    const rows = [...root.querySelectorAll<HTMLElement>('[data-auto="mini-trolley-content-item"][data-product-id]')];
    const sku = getProductSku(item.productUrl);
    const matchingRows = rows.filter(row => row.dataset.productId === sku);
    if (matchingRows.length > 1) return null;
    if (matchingRows.length === 1) {
      const n = displayedQuantity(matchingRows[0]);
      if (n !== null) quantities.add(n);
      else return null;
      continue;
    }
    const links = [...root.querySelectorAll<HTMLAnchorElement>('a[href]')].filter(a => isSameProductPage(a.href, item.productUrl));
    for (const link of links) {
      let line = link.parentElement;
      while (line && root.contains(line)) {
        if ([...line.querySelectorAll<HTMLAnchorElement>('a[href*="/products/"]')].some(a => !isSameProductPage(a.href, item.productUrl))) break;
        const n = displayedQuantity(line);
        if (n !== null) { quantities.add(n); break; }
        // Retain support for basket layouts that expose only their own quantity
        // field. The primary product's pending input is never read here.
        const inputs = [...line.querySelectorAll<HTMLInputElement>('input')].filter(quantityInput);
        if (inputs.length === 1) {
          const value = wholeNumber(inputs[0].value);
          if (value !== null) quantities.add(value);
          break;
        }
        if (line === root) break;
        line = line.parentElement;
      }
    }
    if (!links.length && /(?:grocery )?(?:basket|trolley) (?:is )?empty|your (?:basket|trolley) is empty/i.test(root.textContent ?? '')) quantities.add(0);
    // Require the actual basket-items container, not an unrelated basket row,
    // before treating a SKU absent from a populated basket as zero.
    if (!links.length && root.matches('[data-testid="basket-items-container"], #basket, #mini-trolley, .mini-trolley, [aria-label="Basket"], [aria-label="Basket items"]')
      && root.querySelector('a[href*="/products/"]')
      && root.querySelector('.online-components-product-tile-buybox-quantity__label, output[data-auto="trolley-product-quantity"], input[type="number"], input[aria-label*="quantity" i]')
      && (!rows.length || rows.every(row => /^\d+$/.test(row.dataset.productId ?? '') && row.querySelector('output[data-auto="trolley-product-quantity"]')?.textContent?.trim()))) quantities.add(0);
  }
  return quantities.size === 1 ? [...quantities][0] : null;
}

export function setTescoQuantity(input: HTMLInputElement, value: number): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, String(value));
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  input.blur();
}
