export type CatalogSyncStore = 'tesco' | 'dunnes';

export interface ScrapedCatalogProduct {
  url: string;
  title: string;
}

export interface DiscoveredDepartment {
  url: string;
  category: string;
}

export const TESCO_FOOD_DEPARTMENTS: DiscoveredDepartment[] = [
  { category: 'Fresh Food', url: 'https://www.tesco.ie/groceries/en-IE/shop/fresh-food/all?count=48&page=1' },
  { category: 'Bakery', url: 'https://www.tesco.ie/groceries/en-IE/shop/bakery/all?count=48&page=1' },
  { category: 'Food Cupboard', url: 'https://www.tesco.ie/groceries/en-IE/shop/food-cupboard/all?count=48&page=1' },
  { category: 'Frozen Food', url: 'https://www.tesco.ie/groceries/en-IE/shop/frozen-food/all?count=48&page=1' },
  { category: 'Drinks', url: 'https://www.tesco.ie/groceries/en-IE/shop/drinks/all?count=48&page=1' },
];

const NON_FOOD_CATEGORY_RE =
  /\b(?:baby|toddler|napp(?:y|ies)|pet|pets|dog|cat|household|cleaning|laundry|toilet[- ]?roll|kitchen[- ]?roll|health|beauty|toiletries|cosmetics|pharmacy|medicines?|alcohol|wine|beer|spirits|champagne|prosecco|whiskey|vodka|gin|tobacco|vape|home|garden|flowers|magazines?|newspapers?|party|stationery|toys|electrical|clothing)\b/i;

function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function cleanProductTitle(raw: string | null | undefined): string {
  return (raw ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/^(?:open product description|add(?:\s+\d+)?\s+to\s+(?:cart|basket|trolley))\s+/i, '')
    .replace(/\s+(?:in\s+your\s+cart|-\s+Dunnes Stores)$/i, '')
    .replace(/\s*(?:€|EUR\s*)\d+(?:[.,]\d+)?(?:\s*(?:each|per\b.*|\/.*))?$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function canonicalizeScrapedProductUrl(raw: string, baseOrigin: string): string | null {
  try {
    const u = new URL(raw, baseOrigin);
    if (u.hostname === 'www.tesco.ie') {
      const m = u.pathname.match(/^\/(shop|groceries)\/en-IE\/products\/(\d+)\/?$/);
      return m ? `https://www.tesco.ie/${m[1]}/en-IE/products/${m[2]}` : null;
    }
    if (u.hostname === 'www.dunnesstoresgrocery.com') {
      const m = u.pathname.match(/\/product\/([^/?#]+)\/?$/);
      return m ? `https://www.dunnesstoresgrocery.com/product/${m[1]}` : null;
    }
  } catch {
    return null;
  }
  return null;
}

export function extractListingProducts(doc: Document, locationUrl: string): ScrapedCatalogProduct[] {
  const origin = new URL(locationUrl).origin;
  const hostname = new URL(locationUrl).hostname;
  const byUrl = new Map<string, string>();

  const record = (url: string | null, rawTitle: string | null | undefined) => {
    const title = cleanProductTitle(rawTitle);
    if (!url || title.length <= 2) return;
    if ((byUrl.get(url) ?? '').length < title.length) {
      byUrl.set(url, title);
    }
  };

  for (const a of Array.from(doc.querySelectorAll('a[href*="/product"]'))) {
    const href = a.getAttribute('href');
    if (!href) continue;
    const url = canonicalizeScrapedProductUrl(href, origin);
    if (!url) continue;
    const card = a.closest('article, li, [data-testid*="Product"], [data-testid*="product-tile"], [class*="Product"]');
    const heading = cleanProductTitle(
      card?.querySelector('[data-testid*="ProductName"], [data-auto*="title"], h2, h3')?.textContent,
    );
    const direct = cleanProductTitle(a.textContent);
    const nonActionDirect = /^(?:add|view|offer|sponsored|save)$/i.test(direct) ? '' : direct;
    const imgAlt = a.querySelector('img')?.getAttribute('alt');
    record(url, heading || nonActionDirect || a.getAttribute('aria-label') || imgAlt);
  }

  if (hostname === 'www.dunnesstoresgrocery.com') {
    for (const btn of Array.from(doc.querySelectorAll('button[data-testid^="addToCart_"]'))) {
      const sku = (btn.getAttribute('data-testid') ?? '').match(/^addToCart_(\d+)-button-testId$/i)?.[1];
      const cardTitle = cleanProductTitle(
        btn.closest('article, li, [class*="Product"]')?.querySelector('[data-testid*="ProductName"], h2, h3')?.textContent,
      );
      const title = cardTitle || cleanProductTitle(btn.getAttribute('aria-label'));
      const slug = slugify(title);
      if (sku && slug) {
        record(`https://www.dunnesstoresgrocery.com/product/${slug}-id-${sku}`, title);
      }
    }
    for (const inp of Array.from(doc.querySelectorAll('input[data-testid^="QuantityStepperInputField"]'))) {
      const m = (inp.getAttribute('id') ?? '').match(/^(.+)-(\d{6,})$/);
      const title = cleanProductTitle(inp.getAttribute('aria-label') || m?.[1]);
      const slug = slugify(title);
      if (m && slug) {
        record(`https://www.dunnesstoresgrocery.com/product/${slug}-id-${m[2]}`, title);
      }
    }
  }

  return [...byUrl].map(([url, title]) => ({ url, title }));
}

export function extractFoodDepartments(
  doc: Document,
  locationUrl: string,
  store: CatalogSyncStore,
): DiscoveredDepartment[] {
  if (store === 'tesco') {
    return [...TESCO_FOOD_DEPARTMENTS];
  }

  const base = new URL(locationUrl);
  const seen = new Map<string, string>();
  for (const a of Array.from(doc.querySelectorAll('a[href*="/categories/"]'))) {
    const href = a.getAttribute('href');
    if (!href) continue;
    let resolved: URL;
    try {
      resolved = new URL(href, base.origin);
    } catch {
      continue;
    }
    if (resolved.hostname !== 'www.dunnesstoresgrocery.com') continue;
    if (!/\/categories\/[^/?#]+/.test(resolved.pathname)) continue;
    resolved.search = '';
    resolved.hash = '';

    const label = (a.textContent ?? '').replace(/\s+/g, ' ').trim();
    const checkText = `${resolved.pathname.replace(/[-/]/g, ' ')} ${label}`;
    if (NON_FOOD_CATEGORY_RE.test(checkText)) continue;

    const cleanUrl = resolved.toString();
    if (!seen.has(cleanUrl)) {
      seen.set(cleanUrl, label || resolved.pathname.split('/').pop() || 'Food');
    }
  }

  return [...seen].map(([url, category]) => ({ url, category }));
}

function isDisabledElement(el: Element): boolean {
  if (el.hasAttribute('disabled')) return true;
  if (el.getAttribute('aria-disabled') === 'true') return true;
  const cls = el.getAttribute('class') ?? '';
  return /\bdisabled\b/i.test(cls);
}

export function findNextPageUrl(doc: Document, locationUrl: string): string | null {
  const current = new URL(locationUrl);

  const anchorSelectors = [
    'a[data-auto="pagination-next"]',
    'a[rel="next"]',
    'a[aria-label*="next page" i]',
    'a[aria-label="Go to next page" i]',
    'nav[aria-label*="pagination" i] a',
  ];

  for (const sel of anchorSelectors) {
    for (const a of Array.from(doc.querySelectorAll(sel))) {
      if (isDisabledElement(a)) continue;
      if (sel === 'nav[aria-label*="pagination" i] a') {
        const text = `${a.getAttribute('aria-label') ?? ''} ${a.textContent ?? ''}`.trim();
        if (!/\bnext\b/i.test(text)) continue;
      }
      const href = a.getAttribute('href');
      if (!href || href.startsWith('#') || href.startsWith('javascript:')) continue;
      try {
        const next = new URL(href, current.origin);
        if (next.hostname === current.hostname && next.toString() !== current.toString()) {
          return next.toString();
        }
      } catch {
        continue;
      }
    }
  }

  const nextButtons = Array.from(
    doc.querySelectorAll(
      'button[aria-label*="next page" i], button[data-testid*="nextPage" i], nav[aria-label*="pagination" i] button',
    ),
  );
  for (const btn of nextButtons) {
    if (isDisabledElement(btn)) continue;
    const text = `${btn.getAttribute('aria-label') ?? ''} ${btn.getAttribute('data-testid') ?? ''} ${btn.textContent ?? ''}`;
    if (!/\bnext\b/i.test(text)) continue;
    const next = new URL(current.toString());
    const pageNum = Number(next.searchParams.get('page') ?? '1');
    if (Number.isInteger(pageNum) && pageNum >= 1) {
      next.searchParams.set('page', String(pageNum + 1));
      return next.toString();
    }
  }

  return null;
}
