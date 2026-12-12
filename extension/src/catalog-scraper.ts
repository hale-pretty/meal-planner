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
  { category: 'Fresh Food', url: 'https://www.tesco.ie/shop/en-IE/browse/fresh-food/all?count=48&page=1' },
  { category: 'Bakery', url: 'https://www.tesco.ie/shop/en-IE/browse/bakery/all?count=48&page=1' },
  { category: 'Frozen Food', url: 'https://www.tesco.ie/shop/en-IE/browse/frozen-food/all?count=48&page=1' },
  { category: 'Treats & Snacks', url: 'https://www.tesco.ie/shop/en-IE/browse/treats-and-snacks/all?count=48&page=1' },
  { category: 'Food Cupboard', url: 'https://www.tesco.ie/shop/en-IE/browse/food-cupboard/all?count=48&page=1' },
  { category: 'Drinks', url: 'https://www.tesco.ie/shop/en-IE/browse/drinks/all?count=48&page=1' },
];

const NON_EDIBLE_CATEGORY_RE =
  /\b(?:baby|toddler|napp(?:y|ies)|months|years|pet|pets|dog|cat|litter|household|cleaning|christmas[- ]?clean|laundry|dishwashing|toilet[- ]?roll|kitchen[- ]?roll|bin[- ]?liners?|bleach|disinfectant|air[- ]?(?:freshener|care)|foil|cling|glove|mop|vileda|wipes?|tissue|health|beauty|personal[- ]?care|toiletries|cosmetics|skincare|hair|conditioner|root[- ]?touch|oral[- ]?care|dental|deodorant|shampoo|shower|soap|lotion|sun[- ]?cream|feminine|incontinence|pharmacy|medicines?|antiseptic|vitamin|supplement|nourish|first[- ]?aid|optical|tobacco|vape|vaping|cigarettes?|homeware|home|bathroom|bath[- ]?mat|towel|bedroom|bed[- ]?sheet|bedspread|pillow|duvet|mattress|throw|living|kitchen[- ]?(?:dining|accessories)|kit[- ]?out|carolyn[- ]?donnelly|helen[- ]?james|neven[- ]?maguire|garden|flowers|candles?|fragrance|reeds?|tumblers?|table[- ]?top|tableware|cookware|utensils|cutlery|glassware|mugs?|plates?|food[- ]?storage|water[- ]?(?:bottles?|filters?)|toasters?|microwaves?|printers?|appliances?|decorations?|gifting|gift[- ]?(?:bags?|wraps?|sets?|cards?)|greeting[- ]?cards?|christmas[- ]?cards?|stocking[- ]?fillers?|magazines?|newspapers?|stationery|tapes?|toys|electrical|fire[- ]?heating|batteries|lightbulbs?|clothing|footwear|shoe[- ]?polish|ladies|mens|kids[- ]?(?:bedroom|essentials?)|essentials|accessories|organizers?)\b/i;

const EDIBLE_TOP_DEPARTMENT_ALLOWLIST_RE =
  /\b(?:fresh|fruit|veg(?:etable)?s?|salad|herb|meat|poultry|butcher|whelan|beef|chicken|pork|lamb|turkey|bacon|ham|fish|seafood|fishmonger|chilled|dairy|milk|cream|cheese|sheridans|eggs?|butter|yogurt|yoghurt|bakery|bread|pastry|cakes?|food[- ]?cupboard|pantry|cooking|grocer(?:y|ies)|pasta|rice|noodles?|sauces?|condiments?|spices?|baking|cereals?|tinned|canned|snacks?|crisps?|nuts?|chocolate|sweets?|biscuits?|crackers?|treats?|frozen|ice[- ]?cream|pizza|drinks?|juices?|water|tea|coffee|soda|free[- ]?from|vegan|vegetarian|plant[- ]?based|organic|world[- ]?foods?|food[- ]?of[- ]?the[- ]?world|deli|baxter[- ]?greene)\b/i;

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

function formatDepartmentSlug(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((w) => (w === 'and' ? '&' : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

export function findCategoryMenuToggleButtons(doc: Document): HTMLElement[] {
  const candidates = Array.from(
    doc.querySelectorAll<HTMLElement>(
      'header button, nav button, [role="navigation"] button, button[data-testid*="categor" i], button[data-testid*="menu" i], button[aria-label*="categor" i]',
    ),
  );
  return candidates.filter((btn) => {
    if (btn.getAttribute('aria-expanded') === 'true') return false;
    const label = `${btn.getAttribute('aria-label') ?? ''} ${btn.getAttribute('data-testid') ?? ''} ${btn.textContent ?? ''}`
      .replace(/\s+/g, ' ')
      .trim();
    return /\b(?:categories|groceries|shop\s+by|all\s+departments|browse)\b/i.test(label) && !/\b(?:cart|basket|trolley|account|sign\s*in|search|close)\b/i.test(label);
  });
}

export function extractFoodDepartments(
  doc: Document,
  locationUrl: string,
  store: CatalogSyncStore,
  options?: { isTopLevelDiscovery?: boolean },
): DiscoveredDepartment[] {
  const base = new URL(locationUrl);
  const isTopLevel = options?.isTopLevelDiscovery ?? true;

  if (store === 'tesco') {
    const bySlug = new Map<string, DiscoveredDepartment>();
    for (const seed of TESCO_FOOD_DEPARTMENTS) {
      const m = seed.url.match(/\/browse\/([a-z0-9-]+)\/all/i);
      if (m) bySlug.set(m[1].toLowerCase(), seed);
    }

    for (const a of Array.from(doc.querySelectorAll('a[href*="/en-IE/"]'))) {
      const href = a.getAttribute('href');
      if (!href) continue;
      let resolved: URL;
      try {
        resolved = new URL(href, base.origin);
      } catch {
        continue;
      }
      if (resolved.hostname !== 'www.tesco.ie') continue;
      const m = resolved.pathname.match(/^\/(?:shop|groceries)\/en-IE\/(?:browse|shop)\/([a-z0-9-]+)(?:\/all)?\/?$/i);
      if (!m) continue;
      const slug = m[1].toLowerCase();
      if (['all', 'offers', 'special-offers', 'marketplace', 'discover'].includes(slug)) continue;
      const rawLabel = (a.textContent ?? '').replace(/\s+/g, ' ').trim();
      const checkText = `${slug.replace(/-/g, ' ')} ${rawLabel}`;
      if (NON_EDIBLE_CATEGORY_RE.test(checkText) || !EDIBLE_TOP_DEPARTMENT_ALLOWLIST_RE.test(checkText)) continue;
      if (!bySlug.has(slug)) {
        bySlug.set(slug, {
          category: rawLabel && rawLabel.length <= 50 ? rawLabel : formatDepartmentSlug(slug),
          url: `https://www.tesco.ie/shop/en-IE/browse/${slug}/all?count=48&page=1`,
        });
      }
    }
    return [...bySlug.values()];
  }

  // On Dunnes sub-pages, only inspect <main> so global header/footer links don't re-inject top-level menus
  const scopeRoot: ParentNode = !isTopLevel && doc.querySelector('main') ? doc.querySelector('main')! : doc;
  const seen = new Map<string, string>();
  for (const a of Array.from(scopeRoot.querySelectorAll('a[href*="/categories/"]'))) {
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
    if (NON_EDIBLE_CATEGORY_RE.test(checkText)) continue;
    if (isTopLevel && !EDIBLE_TOP_DEPARTMENT_ALLOWLIST_RE.test(checkText)) continue;

    const cleanUrl = resolved.toString();
    if (!seen.has(cleanUrl)) {
      const cleanLabel =
        label && !/^view\s+all\b/i.test(label)
          ? label
          : formatDepartmentSlug((resolved.pathname.split('/').pop() ?? 'Food').replace(/-id-\d+$/i, ''));
      seen.set(cleanUrl, cleanLabel);
    }
  }

  return [...seen].map(([url, category]) => ({ url, category }));
}

function isDisabledElement(el: Element): boolean {
  if (el.hasAttribute('disabled')) return true;
  if (el.getAttribute('aria-disabled') === 'true') return true;
  if (el.closest('[aria-disabled="true"], [disabled], .disabled, [class*="disabled" i]')) return true;
  const cls = el.getAttribute('class') ?? '';
  return /\bdisabled\b/i.test(cls);
}

export function findNextPageUrl(doc: Document, locationUrl: string): string | null {
  const current = new URL(locationUrl);
  current.hash = '';
  const currentPage = Number(current.searchParams.get('page') ?? '1');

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
        next.hash = '';
        if (next.hostname !== current.hostname || next.toString() === current.toString()) continue;
        if (next.searchParams.has('page')) {
          const nextPage = Number(next.searchParams.get('page'));
          if (!Number.isInteger(nextPage) || nextPage <= currentPage) continue;
        }
        return next.toString();
      } catch {
        continue;
      }
    }
  }

  return null;
}

export function findNextPageButton(doc: Document): HTMLButtonElement | null {
  const nextButtons = Array.from(
    doc.querySelectorAll<HTMLButtonElement>(
      'button[aria-label*="next page" i], button[data-testid*="nextPage" i], button[data-testid*="pagination-next" i], nav[aria-label*="pagination" i] button',
    ),
  );
  for (const btn of nextButtons) {
    if (isDisabledElement(btn)) continue;
    const text = `${btn.getAttribute('aria-label') ?? ''} ${btn.getAttribute('data-testid') ?? ''} ${btn.textContent ?? ''}`;
    if (/\bnext\b/i.test(text)) return btn;
  }
  return null;
}
