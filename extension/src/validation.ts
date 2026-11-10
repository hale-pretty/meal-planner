import type { CartItem } from './types';

export const DUNNES_ORIGIN = 'https://www.dunnesstoresgrocery.com';

export function getItemRejection(item: unknown): string | null {
  if (!item || typeof item !== 'object') return 'An item was missing or malformed.';
  const candidate = item as Partial<CartItem>;
  if (typeof candidate.ingredientName !== 'string' || candidate.ingredientName.length > 120) return 'An item has an invalid ingredient name.';
  if (typeof candidate.productName !== 'string' || candidate.productName.length > 200) return 'An item has an invalid product name.';
  if (!Number.isInteger(candidate.packs) || (candidate.packs ?? 0) < 1 || (candidate.packs ?? 51) > 50) {
    return `The pack count “${candidate.packs}” is invalid; expected a whole number from 1 to 50.`;
  }
  try {
    const url = new URL(candidate.productUrl ?? '');
    if (url.origin !== DUNNES_ORIGIN || !/(?:^|\/)product\/[^/]+\/?$/.test(url.pathname)) {
      return 'A selected product URL is not a Dunnes product page.';
    }
  } catch {
    return 'A selected product URL is invalid.';
  }
  return null;
}

export function isLocalAppUrl(value: string | undefined): boolean {
  try {
    const url = new URL(value ?? '');
    return url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
  } catch {
    return false;
  }
}

export function getProductSku(productUrl: string): string | null {
  try {
    const match = new URL(productUrl).pathname.match(/(?:-id-(\d+)|-(\d{9}))\/?$/);
    return match?.[1] ?? match?.[2] ?? null;
  } catch {
    return null;
  }
}

export function isSameProductPage(currentUrl: string | undefined, productUrl: string): boolean {
  try {
    if (!currentUrl) return false;
    const current = new URL(currentUrl);
    const target = new URL(productUrl);
    if (current.origin !== DUNNES_ORIGIN || target.origin !== DUNNES_ORIGIN) return false;
    const currentSku = getProductSku(currentUrl);
    const targetSku = getProductSku(productUrl);
    if (currentSku && targetSku) return currentSku === targetSku;
    return current.pathname === target.pathname;
  } catch {
    return false;
  }
}

export function normalizeProductTitle(value: string): string {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}
