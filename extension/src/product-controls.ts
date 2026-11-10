import type { CartItem } from './types';
import { getProductSku, normalizeProductTitle } from './validation';
export { getProductSku } from './validation';

export interface ProductControl {
  heading: HTMLHeadingElement;
  quantityInput?: HTMLInputElement;
  incrementButton?: HTMLButtonElement;
  addButton?: HTMLButtonElement;
}

export function isProductHeadingMatch(headingText: string, productName: string): boolean {
  const heading = normalizeProductTitle(headingText);
  const product = normalizeProductTitle(productName);
  return heading === product || heading.startsWith(`${product} dunnes stores`);
}

function isVisible(element: HTMLElement): boolean {
  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight &&
    style.display !== 'none' && style.visibility !== 'hidden';
}

function matchesProductLabel(label: string | null, productName: string): boolean {
  return normalizeProductTitle(label ?? '').startsWith(`add to cart ${normalizeProductTitle(productName)}`);
}

export function findProductControl(
  item: CartItem,
  page: Document = document,
): ProductControl | null {
  const sku = getProductSku(item.productUrl);
  const headings = [...page.querySelectorAll<HTMLHeadingElement>('h1')];
  const heading = headings.find((candidate) => isProductHeadingMatch(candidate.textContent ?? '', item.productName))
    // Dunnes sometimes gives its product page a retail display name that differs
    // from the catalog name Meal Planner staged. A URL SKU is the stronger key.
    ?? (sku ? headings[0] : undefined);
  if (!heading) return null;

  const quantityInputs = [...page.querySelectorAll<HTMLInputElement>(
    'input[data-testid="QuantityStepperInputField-pdp"], input[data-testid="QuantityStepperInputField"]',
  )].filter((input) => {
    const hasSku = sku ? input.id.endsWith(`-${sku}`) : false;
    const hasName = normalizeProductTitle(input.getAttribute('aria-label') ?? '').startsWith(
      `${normalizeProductTitle(item.productName)} in your cart`,
    );
    return isVisible(input) && (sku ? hasSku : hasName);
  });

  if (quantityInputs.length === 1) {
    const quantityInput = quantityInputs[0];
    const container = quantityInput.closest<HTMLElement>(
      '[data-testid="QuantityStepperContainer-pdp"], [data-testid="QuantityStepperContainer"]',
    );
    const increment = container?.querySelector<HTMLButtonElement>(
      'button[data-testid^="QuantityStepperIncrementButton"]',
    );
    return {
      heading,
      quantityInput,
      ...(increment && isVisible(increment) ? { incrementButton: increment } : {}),
    };
  }
  if (quantityInputs.length > 1) return null;

  const addButtons = [...page.querySelectorAll<HTMLButtonElement>('button[data-testid^="addToCart_"]')]
    .filter((button) => {
      const testId = button.getAttribute('data-testid') ?? '';
      const hasSku = sku ? testId === `addToCart_${sku}-button-testId` : false;
      return isVisible(button) && !button.disabled &&
        (sku ? hasSku : matchesProductLabel(button.getAttribute('aria-label'), item.productName));
    });
  if (addButtons.length !== 1) return null;
  return { heading, addButton: addButtons[0] };
}

export function readProductQuantity(control: ProductControl): number | null {
  if (!control.quantityInput) return null;
  const quantity = control.quantityInput.valueAsNumber;
  return Number.isInteger(quantity) && quantity >= 0 ? quantity : null;
}
