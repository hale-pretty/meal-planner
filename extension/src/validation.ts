import { retailerForUrl, RETAILER_NAMES, type RetailerCode } from './retailers';
import type { CartItem } from './types';

export const DUNNES_ORIGIN = 'https://www.dunnesstoresgrocery.com';

export function getItemRejection(item: unknown, retailer: RetailerCode = 'dunnes'): string | null {
  if (!item || typeof item !== 'object') return 'An item was missing or malformed.';
  const candidate = item as Partial<CartItem>;
  if (typeof candidate.ingredientName !== 'string' || candidate.ingredientName.length > 120) return 'An item has an invalid ingredient name.';
  if (typeof candidate.productName !== 'string' || candidate.productName.length > 200) return 'An item has an invalid product name.';
  if (!Number.isInteger(candidate.packs) || (candidate.packs ?? 0) < 1 || (candidate.packs ?? 51) > 50) {
    return `The pack count “${candidate.packs}” is invalid; expected a whole number from 1 to 50.`;
  }
  try {
    const url = new URL(candidate.productUrl ?? '');
    if (retailerForUrl(url.href) !== retailer) {
      return `A selected product URL is not a ${RETAILER_NAMES[retailer] ?? 'supported retailer'} product page.`;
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
    const url = new URL(productUrl);
    const retailer = retailerForUrl(productUrl);
    if (retailer === 'tesco') return url.pathname.match(/\/products\/(\d+)/)?.[1] ?? null;
    if (retailer === 'asia-market') return url.pathname.match(/\/products\/([^/]+)/)?.[1] ?? null;
    if (retailer !== 'dunnes') return null;
    const match = url.pathname.match(/(?:-id-(\d+)|-(\d{9}))\/?$/);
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
    const retailer = retailerForUrl(productUrl);
    if (!retailer || retailerForUrl(currentUrl) !== retailer) return false;
    if (retailer === 'asia-market' && target.searchParams.has('variant') && current.searchParams.has('variant') && target.searchParams.get('variant') !== current.searchParams.get('variant')) return false;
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
