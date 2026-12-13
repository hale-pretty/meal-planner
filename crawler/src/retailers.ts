import { REQUEST_DELAY_MS, USER_AGENT } from './gousto.js';
import type { CatalogDb, CatalogDbInput } from './catalog-db.js';
import type { RetailerCode } from './schema.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Infers retailer code and canonicalizes browser/API product URLs
 * (stripping Dunnes /sm/delivery/rsid/258 prefixes and tracking query params).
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
