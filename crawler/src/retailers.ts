import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CatalogDb, CatalogDbInput } from './catalog-db.js';
import { REQUEST_DELAY_MS, USER_AGENT } from './gousto.js';
import {
  buildDefaultQueryRule,
  matchRetailerProduct,
  parseProductPack,
  type ProductQueryRule,
  type RawRetailerCandidate,
} from './product-matcher.js';
import {
  CatalogProductSchema,
  type CatalogIngredient,
  type CatalogProduct,
  type RetailerCode,
} from './schema.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface CachedProductLookup {
  ingredientCode: string;
  retailerCode: RetailerCode;
  checkedOn: string;
  product: CatalogProduct | null;
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function retailerUrlKey(retailerCode: RetailerCode, productUrl: string): string {
  return `${retailerCode}\u0000${productUrl}`;
}

export function ingredientRetailerKey(ingredientCode: string, retailerCode: RetailerCode): string {
  return `${ingredientCode}\u0000${retailerCode}`;
}

function ownBrandRank(retailerCode: RetailerCode, title: string): number {
  const t = title.trim();
  if (retailerCode === 'tesco') {
    if (/^tesco(?!\s+finest\b)\b/i.test(t)) return 2;
    if (/^tesco\b/i.test(t)) return 1;
    return 0;
  }
  if (retailerCode === 'dunnes') {
    if (/^dunnes(?:\s+stores)?(?!\s+simply\s+better\b)\b/i.test(t)) return 2;
    if (/^dunnes\b/i.test(t)) return 1;
    return 0;
  }
  return 0;
}

/**
 * Ranks passing product candidates:
 *   1. Fixed pack size beats Loose
 *   2. Smallest packQuantity wins (ideal for spices, herbs, piece counts & single items)
 *   3. Equal packQuantity tie-break: everyday store own-brand > premium own-brand > 3rd-party
 *   4. Original search-page order breaks remaining ties
 */
export function compareProductCandidates(retailerCode: RetailerCode, a: CatalogProduct, b: CatalogProduct): number {
  const aFixed = a.packQuantity !== null;
  const bFixed = b.packQuantity !== null;
  if (aFixed !== bFixed) return Number(bFixed) - Number(aFixed);
  if (a.packQuantity !== null && b.packQuantity !== null && a.packQuantity !== b.packQuantity) {
    return a.packQuantity - b.packQuantity;
  }
  return ownBrandRank(retailerCode, b.name) - ownBrandRank(retailerCode, a.name);
}

/**
 * Infers retailer code and canonicalizes copied browser product URLs
 * (e.g. stripping Dunnes /sm/delivery/rsid/258 prefixes or tracking query params).
 */
export function canonicalizeRetailerProductUrl(rawUrl: string): {
  retailerCode: RetailerCode;
  productUrl: string;
} {
  const u = new URL(rawUrl.trim());
  if (u.hostname === 'www.tesco.ie') {
    const m = u.pathname.match(/^\/(shop|groceries)\/en-IE\/products\/(\d+)\/?$/);
    if (!m) {
      throw new Error(`Invalid Tesco product URL path: ${rawUrl}`);
    }
    return { retailerCode: 'tesco', productUrl: `https://www.tesco.ie/${m[1]}/en-IE/products/${m[2]}` };
  }
  if (u.hostname === 'www.dunnesstoresgrocery.com') {
    const m = u.pathname.match(/\/product\/([^/?#]+)\/?$/);
    if (!m) {
      throw new Error(`Invalid Dunnes product URL path: ${rawUrl}`);
    }
    return { retailerCode: 'dunnes', productUrl: `https://www.dunnesstoresgrocery.com/product/${m[1]}` };
  }
  if (u.hostname === 'www.asiamarket.ie' || u.hostname === 'asiamarket.ie') {
    const m = u.pathname.match(/^\/(?:[a-z]{2}\/)?products\/([a-z0-9][a-z0-9-]*)\/?$/);
    if (!m) {
      throw new Error(`Invalid Asia Market product URL path: ${rawUrl}`);
    }
    const variant = u.searchParams.get('variant');
    const query = variant && /^\d+$/.test(variant) ? `?variant=${variant}` : '';
    return {
      retailerCode: 'asia-market',
      productUrl: `https://www.asiamarket.ie/products/${m[1]}${query}`,
    };
  }
  throw new Error(`Unsupported retailer hostname "${u.hostname}" in ${rawUrl}`);
}

/**
 * Formats and validates a manually copied store product URL + heading into a CatalogProduct.
 */
export function buildManualCatalogProduct(options: {
  ingredient: CatalogIngredient;
  rawUrl: string;
  rawTitle: string;
  verifiedOn?: string;
}): CatalogProduct {
  const { retailerCode, productUrl } = canonicalizeRetailerProductUrl(options.rawUrl);
  const cleanName = options.rawTitle
    .replace(/\u00a0/g, ' ')
    .replace(/\s+-\s+Dunnes Stores$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleanName || cleanName.length > 200) {
    throw new Error(`Product title must be 1..200 chars (got ${cleanName.length})`);
  }
  const pack = parseProductPack(cleanName, options.ingredient.unit);
  if (!pack) {
    throw new Error(
      `Could not parse a ${options.ingredient.unit}-compatible pack size from "${cleanName}". ` +
        `Include the weight/volume/count (e.g. "225G", "500ml", "Loose") matching unit ${options.ingredient.unit}.`,
    );
  }
  return CatalogProductSchema.parse({
    ingredientCode: options.ingredient.code,
    retailerCode,
    name: cleanName,
    productUrl,
    packQuantity: pack.packQuantity,
    packUnit: pack.packUnit,
    packLabel: pack.packLabel,
    verifiedOn: options.verifiedOn ?? todayIso(),
  });
}

export interface CopiedProductCandidate {
  url: string;
  title: string;
}

/**
 * Parses clipboard or file text from capture-store-page.js into clean { url, title } candidates.
 * Tolerates double-encoded/single-quoted Console string copies and skips malformed legacy entries
 * instead of failing an entire multi-hundred-item sessionStorage batch.
 */
export function parseCopiedPayload(rawText: string): CopiedProductCandidate[] {
  let text = rawText.trim();
  if (!text) {
    throw new Error('Clipboard/input is empty. Run crawler/devtools/capture-store-page.js in Chrome DevTools first.');
  }

  // Unwrap single-quoted DevTools Console string output if the user right-clicked "Copy" on a string result
  if (text.startsWith("'") && text.endsWith("'") && text.length > 2) {
    text = text.slice(1, -1).replace(/\\'/g, "'");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
    if (typeof parsed === 'string') {
      parsed = JSON.parse(parsed);
    }
  } catch {
    const preview = text.replace(/\s+/g, ' ').slice(0, 48);
    throw new Error(
      `Clipboard does not contain captured store JSON (found ${text.length} chars starting with ${JSON.stringify(preview)}).\n` +
        `If DevTools blocked clipboard access while unfocused, run this in the Chrome DevTools Console and retry:\n` +
        `  copy(sessionStorage.getItem('mp_captured_products'))`,
    );
  }

  const rawItems: unknown[] | null = Array.isArray(parsed)
    ? parsed
    : parsed !== null &&
        typeof parsed === 'object' &&
        Array.isArray((parsed as { items?: unknown }).items)
      ? ((parsed as { items: unknown[] }).items)
      : null;

  if (!rawItems) {
    throw new Error(
      `JSON payload must be an array or { "items": [...] }.\n` +
        `In the Chrome DevTools Console, run: copy(sessionStorage.getItem('mp_captured_products'))`,
    );
  }

  const candidates: CopiedProductCandidate[] = [];
  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const rawUrl = typeof rec.url === 'string' ? rec.url : typeof rec.productUrl === 'string' ? rec.productUrl : '';
    const rawTitle = typeof rec.title === 'string' ? rec.title : typeof rec.name === 'string' ? rec.name : '';
    const url = rawUrl.trim();
    const title = rawTitle.trim();
    if (url && title) {
      candidates.push({ url, title });
    }
  }
  return candidates;
}

/**
 * Deterministically matches a batch of DevTools-copied { url, title } candidates,
 * selecting at most one best match per (ingredientCode, retailerCode) pair:
 *   1. Fixed pack size beats Loose
 *   2. Everyday store own-brand ("Tesco ...", "Dunnes Stores ...") > premium own-brand > 3rd-party
 *   3. Original search-page order breaks remaining ties
 */
export function matchCopiedCandidates(options: {
  candidates: CopiedProductCandidate[];
  ingredients: CatalogIngredient[];
  rules: Map<string, ProductQueryRule>;
  usedProductUrls?: Set<string>;
  coveredIngredientRetailers?: Set<string>;
  verifiedOn?: string;
}): {
  matched: CatalogProduct[];
  unmatchedCodes: string[];
} {
  const verifiedOn = options.verifiedOn ?? todayIso();
  const usedUrls = options.usedProductUrls ?? new Set<string>();
  const coveredPairs = options.coveredIngredientRetailers ?? new Set<string>();

  const normalized: RawRetailerCandidate[] = [];
  const seenBatchUrls = new Set<string>();
  for (const item of options.candidates) {
    try {
      const { retailerCode, productUrl } = canonicalizeRetailerProductUrl(item.url);
      const key = retailerUrlKey(retailerCode, productUrl);
      if (seenBatchUrls.has(key)) continue;
      const cleanTitle = item.title
        .replace(/\u00a0/g, ' ')
        .replace(/\s+-\s+Dunnes Stores$/i, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!cleanTitle) continue;
      seenBatchUrls.add(key);
      normalized.push({ retailerCode, productUrl, title: cleanTitle });
    } catch {
      // Ignore non-product URLs
    }
  }

  const retailersInBatch = [...new Set(normalized.map((c) => c.retailerCode))];
  const matched: CatalogProduct[] = [];
  const unmatchedCodes: string[] = [];

  for (const ingredient of options.ingredients) {
    const rule = options.rules.get(ingredient.code) ?? buildDefaultQueryRule(ingredient);
    let matchedAnyRetailer = false;

    for (const retailer of retailersInBatch) {
      const pairKey = ingredientRetailerKey(ingredient.code, retailer);
      if (coveredPairs.has(pairKey)) {
        matchedAnyRetailer = true;
        continue;
      }

      const validForStore: CatalogProduct[] = [];
      for (const candidate of normalized) {
        if (candidate.retailerCode !== retailer) continue;
        if (usedUrls.has(retailerUrlKey(candidate.retailerCode, candidate.productUrl))) continue;
        const product = matchRetailerProduct(ingredient, rule, candidate, verifiedOn);
        if (product) {
          validForStore.push(product);
        }
      }

      validForStore.sort((a, b) => compareProductCandidates(retailer, a, b));

      if (validForStore.length > 0) {
        const best = validForStore[0];
        usedUrls.add(retailerUrlKey(best.retailerCode, best.productUrl));
        coveredPairs.add(pairKey);
        matched.push(best);
        matchedAnyRetailer = true;
      }
    }

    if (!matchedAnyRetailer && options.ingredients.length === 1 && normalized.length === 1) {
      // Explicit single-ingredient + single-PDP capture fallback (still enforces URL & packUnit parity)
      const only = normalized[0];
      const urlKey = retailerUrlKey(only.retailerCode, only.productUrl);
      const pairKey = ingredientRetailerKey(ingredient.code, only.retailerCode);
      if (!usedUrls.has(urlKey)) {
        const direct = buildManualCatalogProduct({
          ingredient,
          rawUrl: only.productUrl,
          rawTitle: only.title,
          verifiedOn,
        });
        usedUrls.add(urlKey);
        coveredPairs.add(pairKey);
        matched.push(direct);
        matchedAnyRetailer = true;
      }
    }

    if (!matchedAnyRetailer) {
      unmatchedCodes.push(ingredient.code);
    }
  }

  return { matched, unmatchedCodes };
}

interface ShopifySuggestProduct {
  available?: boolean;
  handle?: string;
  title?: string;
  url?: string;
}

interface ShopifyProductJs {
  handle?: string;
  title?: string;
  variants?: { id?: number; available?: boolean }[];
}

export async function crawlAsiaMarketProducts(options: {
  cacheDir: string;
  ingredients: CatalogIngredient[];
  rules: Map<string, ProductQueryRule>;
  usedProductUrls?: Set<string>;
  refresh?: boolean;
  verifiedOn?: string;
}): Promise<CatalogProduct[]> {
  const dir = resolve(options.cacheDir, 'products', 'asia-market');
  await mkdir(dir, { recursive: true });
  const verifiedOn = options.verifiedOn ?? todayIso();
  const usedUrls = options.usedProductUrls ?? new Set<string>();

  let lastRequestAt = 0;
  async function politeFetchJson<T>(url: string): Promise<T> {
    const elapsed = Date.now() - lastRequestAt;
    if (lastRequestAt > 0 && elapsed < REQUEST_DELAY_MS) {
      await sleep(REQUEST_DELAY_MS - elapsed);
    }
    lastRequestAt = Date.now();
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    });
    if (res.status === 403 || res.status === 429) {
      throw new Error(`HTTP ${res.status} on ${url}. Stopping.`);
    }
    if (!res.ok) {
      throw new Error(`Unexpected HTTP ${res.status} on ${url}`);
    }
    return (await res.json()) as T;
  }

  const matched: CatalogProduct[] = [];

  for (const ingredient of options.ingredients) {
    const cachePath = resolve(dir, `${ingredient.code}.json`);
    if (!options.refresh && existsSync(cachePath)) {
      const cached = JSON.parse(await readFile(cachePath, 'utf8')) as CachedProductLookup;
      if (cached.product && !usedUrls.has(retailerUrlKey('asia-market', cached.product.productUrl))) {
        usedUrls.add(retailerUrlKey('asia-market', cached.product.productUrl));
        matched.push(cached.product);
      }
      continue;
    }

    const rule = options.rules.get(ingredient.code) ?? buildDefaultQueryRule(ingredient);
    let found: CatalogProduct | null = null;

    for (const term of rule.searchTerms) {
      const suggestUrl =
        `https://www.asiamarket.ie/search/suggest.json?q=${encodeURIComponent(term)}` +
        `&resources[type]=product&resources[limit]=10`;
      const payload = await politeFetchJson<{
        resources?: { results?: { products?: ShopifySuggestProduct[] } };
      }>(suggestUrl);

      const candidates = payload.resources?.results?.products ?? [];
      const rankedMatches: { handle: string; product: CatalogProduct }[] = [];

      for (const item of candidates) {
        if (item.available === false || !item.handle || !item.title) continue;
        if (!/^[a-z0-9][a-z0-9-]*$/.test(item.handle)) continue;
        const candidate: RawRetailerCandidate = {
          retailerCode: 'asia-market',
          title: item.title,
          productUrl: `https://www.asiamarket.ie/products/${item.handle}`,
        };
        const product = matchRetailerProduct(ingredient, rule, candidate, verifiedOn);
        if (product) {
          rankedMatches.push({ handle: item.handle, product });
        }
      }

      rankedMatches.sort((a, b) => compareProductCandidates('asia-market', a.product, b.product));

      for (const candidate of rankedMatches) {
        const detail = await politeFetchJson<ShopifyProductJs>(
          `https://www.asiamarket.ie/products/${candidate.handle}.js`,
        );
        const variants = detail.variants ?? [];
        const availableVariant = variants.find((v) => v.available === true && Number.isSafeInteger(v.id));
        if (!availableVariant) continue;
        const finalUrl =
          variants.length > 1
            ? `https://www.asiamarket.ie/products/${candidate.handle}?variant=${availableVariant.id}`
            : `https://www.asiamarket.ie/products/${candidate.handle}`;
        const urlKey = retailerUrlKey('asia-market', finalUrl);
        if (usedUrls.has(urlKey)) continue;
        usedUrls.add(urlKey);
        found = {
          ...candidate.product,
          name: (detail.title ?? candidate.product.name).replace(/\s+/g, ' ').trim().slice(0, 200),
          productUrl: finalUrl,
        };
        break;
      }

      if (found) break;
    }

    const record: CachedProductLookup = {
      ingredientCode: ingredient.code,
      retailerCode: 'asia-market',
      checkedOn: verifiedOn,
      product: found,
    };
    await writeFile(cachePath, JSON.stringify(record, null, 2) + '\n', 'utf8');
    if (found) matched.push(found);
  }

  return matched;
}

interface ShopifyCatalogVariant {
  id?: number;
  title?: string;
  available?: boolean;
}

interface ShopifyCatalogProduct {
  handle?: string;
  title?: string;
  product_type?: string;
  variants?: ShopifyCatalogVariant[];
}

const ASIA_MARKET_NON_EDIBLE_TYPES = new Set([
  'bamboo mat',
  'bamboo steamer',
  'bathroom accessories',
  'bed décor',
  'bento box',
  'board',
  'bowl',
  'candle',
  'case containers',
  'chopping knives',
  'chopsticks',
  'cookbook',
  'cup',
  'cutlery',
  'decor',
  'diffuser',
  'gift card',
  'glass',
  'incense',
  'jar',
  'lamp',
  'lucky cat',
  'matcha set',
  'pans & pots',
  'physical voucher',
  'plate',
  'pots & pans',
  'rice cooker',
  'sake cup set',
  'skewers',
  'steamer',
  'sushi plates',
  'teapot',
  'tray',
  'utensils',
  'vase',
  'woks',
]);

/**
 * Crawls 100% of Asia Market's public Shopify /products.json edible catalog into CatalogDb.
 */
export async function crawlAsiaMarketCatalog(options: {
  db: CatalogDb;
  fetchImpl?: typeof fetch;
  delayMs?: number;
  maxPages?: number;
  onPage?: (info: { page: number; fetched: number; upserted: number }) => void;
}): Promise<{ pagesCrawled: number; totalUpserted: number }> {
  const fetchFn = options.fetchImpl ?? fetch;
  const delayMs = options.delayMs ?? REQUEST_DELAY_MS;
  const maxPages = options.maxPages ?? 200;
  let pagesCrawled = 0;
  let totalUpserted = 0;

  for (let page = 1; page <= maxPages; page += 1) {
    if (page > 1 && delayMs > 0) {
      await sleep(delayMs);
    }
    const url = `https://www.asiamarket.ie/products.json?limit=250&page=${page}`;
    const res = await fetchFn(url, {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    });
    if (res.status === 403 || res.status === 429) {
      throw new Error(`HTTP ${res.status} on ${url}. Stopping politely.`);
    }
    if (!res.ok) {
      throw new Error(`Unexpected HTTP ${res.status} on ${url}`);
    }
    const payload = (await res.json()) as { products?: ShopifyCatalogProduct[] };
    const products = Array.isArray(payload.products) ? payload.products : [];
    if (products.length === 0) break;

    const batch: CatalogDbInput[] = [];
    for (const p of products) {
      const handle = typeof p.handle === 'string' ? p.handle.trim() : '';
      const baseTitle = typeof p.title === 'string' ? p.title.replace(/\s+/g, ' ').trim() : '';
      if (!/^[a-z0-9][a-z0-9-]*$/.test(handle) || !baseTitle) continue;
      const category = typeof p.product_type === 'string' && p.product_type.trim() ? p.product_type.trim() : null;
      if (category && ASIA_MARKET_NON_EDIBLE_TYPES.has(category.toLowerCase())) continue;
      const variants = Array.isArray(p.variants) ? p.variants : [];

      if (variants.length <= 1) {
        if (variants[0]?.available === false) continue;
        batch.push({
          retailerCode: 'asia-market',
          url: `https://www.asiamarket.ie/products/${handle}`,
          title: baseTitle,
          category,
        });
      } else {
        for (const v of variants) {
          if (v.available !== true || !Number.isSafeInteger(v.id)) continue;
          const vTitle = typeof v.title === 'string' ? v.title.trim() : '';
          const includeVariantLabel =
            vTitle.length > 0 &&
            !/^default\s+title$/i.test(vTitle) &&
            !baseTitle.toLowerCase().includes(vTitle.toLowerCase());
          batch.push({
            retailerCode: 'asia-market',
            url: `https://www.asiamarket.ie/products/${handle}?variant=${v.id}`,
            title: includeVariantLabel ? `${baseTitle} (${vTitle})` : baseTitle,
            category,
          });
        }
      }
    }

    const upserted = options.db.upsertProducts(batch);
    pagesCrawled += 1;
    totalUpserted += upserted;
    options.onPage?.({ page, fetched: products.length, upserted });

    if (products.length < 250) break;
  }

  return { pagesCrawled, totalUpserted };
}
