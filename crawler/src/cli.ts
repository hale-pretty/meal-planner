import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crawlGousto, readCachedGoustoEntries } from './gousto.js';
import { CatalogDb } from './catalog-db.js';
import { loadAliases, loadCatalogIngredients, normalizeGoustoBatch } from './normalize.js';
import { loadProductQueryRules } from './product-matcher.js';
import { promoteCoveredRecipes } from './promote.js';
import {
  buildManualCatalogProduct,
  crawlAsiaMarketCatalog,
  crawlAsiaMarketProducts,
  ingredientRetailerKey,
  matchCopiedCandidates,
  parseCopiedPayload,
  retailerUrlKey,
} from './retailers.js';
import {
  CatalogIngredientSchema,
  RetailerCodeSchema,
  type CatalogIngredient,
  type CatalogProduct,
  type RetailerCode,
} from './schema.js';
import { startCatalogSyncServer, type BrowserSyncStore } from './sync-server.js';

const MODULE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = resolve(MODULE_ROOT, '..');
const CACHE_DIR = resolve(MODULE_ROOT, '.cache');
const DATA_DIR = resolve(MODULE_ROOT, 'data');
const CATALOG_DB_PATH = resolve(DATA_DIR, 'retailer-catalog.sqlite');
const OUTPUT_DIR = resolve(MODULE_ROOT, 'output');
const ALIASES_PATH = resolve(MODULE_ROOT, 'config/ingredient-aliases.json');
const PRODUCT_QUERIES_PATH = resolve(MODULE_ROOT, 'config/product-queries.json');
const CATALOG_INGREDIENTS_PATH = resolve(REPO_ROOT, 'backend/src/main/resources/catalog/ingredients.json');
const CATALOG_PRODUCTS_PATH = resolve(REPO_ROOT, 'backend/src/main/resources/catalog/products.json');
const BACKEND_RECIPES_PATH = resolve(REPO_ROOT, 'backend/src/main/resources/recipes/recipes.json');

function argValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 && idx + 1 < args.length ? args[idx + 1] : undefined;
}

async function runNormalize(): Promise<void> {
  const cached = await readCachedGoustoEntries(CACHE_DIR);
  const catalog = loadCatalogIngredients(CATALOG_INGREDIENTS_PATH);
  const aliases = loadAliases(ALIASES_PATH);
  const result = normalizeGoustoBatch(cached, catalog, aliases);

  await mkdir(OUTPUT_DIR, { recursive: true });
  await writeFile(
    resolve(OUTPUT_DIR, 'recipes.json'),
    JSON.stringify({ recipes: result.recipes }, null, 2) + '\n',
    'utf8',
  );
  await writeFile(
    resolve(OUTPUT_DIR, 'unmapped-ingredients.json'),
    JSON.stringify({ ingredients: result.unmappedIngredients }, null, 2) + '\n',
    'utf8',
  );

  console.log(
    `Normalized ${cached.length} cached Gousto pages -> ${result.recipes.length} accepted metric recipes, ` +
      `${result.unmappedIngredients.length} unmapped ingredients (${result.skipped} skipped).`,
  );
}

function loadAllKnownIngredients(): Map<string, CatalogIngredient> {
  const all = new Map<string, CatalogIngredient>(loadCatalogIngredients(CATALOG_INGREDIENTS_PATH));
  const unmappedPath = resolve(OUTPUT_DIR, 'unmapped-ingredients.json');
  if (existsSync(unmappedPath)) {
    const rawUnmapped = (
      JSON.parse(readFileSync(unmappedPath, 'utf8')) as { ingredients: Record<string, unknown>[] }
    ).ingredients;
    for (const entry of rawUnmapped) {
      const clean = CatalogIngredientSchema.parse({
        code: entry.code,
        name: entry.name,
        form: entry.form ?? null,
        unit: entry.unit,
        vegetarian: entry.vegetarian,
        vegan: entry.vegan,
      });
      if (!all.has(clean.code)) {
        all.set(clean.code, clean);
      }
    }
  }
  return all;
}

function loadStagedProducts(): CatalogProduct[] {
  const outputProductsPath = resolve(OUTPUT_DIR, 'products.json');
  return existsSync(outputProductsPath)
    ? (JSON.parse(readFileSync(outputProductsPath, 'utf8')) as { products: CatalogProduct[] }).products
    : [];
}

async function saveStagedProducts(products: CatalogProduct[]): Promise<string> {
  const sorted = [...products].sort(
    (a, b) =>
      a.ingredientCode.localeCompare(b.ingredientCode) ||
      a.retailerCode.localeCompare(b.retailerCode) ||
      a.productUrl.localeCompare(b.productUrl),
  );
  const outputProductsPath = resolve(OUTPUT_DIR, 'products.json');
  await mkdir(OUTPUT_DIR, { recursive: true });
  await writeFile(outputProductsPath, JSON.stringify({ products: sorted }, null, 2) + '\n', 'utf8');
  return outputProductsPath;
}

async function runCrawlProducts(args: string[]): Promise<void> {
  const refresh = args.includes('--refresh');
  const allIngredients = args.includes('--all-ingredients');

  const allKnown = loadAllKnownIngredients();
  const backendProducts = (
    JSON.parse(readFileSync(CATALOG_PRODUCTS_PATH, 'utf8')) as { products: CatalogProduct[] }
  ).products;
  const coveredInBackend = new Set(backendProducts.map((p) => p.ingredientCode));

  const ingredients = [...allKnown.values()]
    .filter((ing) => allIngredients || !coveredInBackend.has(ing.code))
    .sort((a, b) => a.code.localeCompare(b.code));

  const rules = loadProductQueryRules(PRODUCT_QUERIES_PATH);
  const existingOutputProducts = loadStagedProducts();
  const retainedOutputProducts = existingOutputProducts.filter((p) => p.retailerCode !== 'asia-market');

  const usedProductUrls = new Set<string>([
    ...backendProducts.map((p) => retailerUrlKey(p.retailerCode, p.productUrl)),
    ...retainedOutputProducts.map((p) => retailerUrlKey(p.retailerCode, p.productUrl)),
  ]);

  const matches = await crawlAsiaMarketProducts({
    cacheDir: CACHE_DIR,
    ingredients,
    rules,
    usedProductUrls,
    refresh,
  });
  console.log(`[asia-market] Matched ${matches.length}/${ingredients.length} target ingredients.`);

  const mergedByUrl = new Map<string, CatalogProduct>();
  for (const p of [...retainedOutputProducts, ...matches]) {
    const key = retailerUrlKey(p.retailerCode, p.productUrl);
    if (!mergedByUrl.has(key)) {
      mergedByUrl.set(key, p);
    }
  }

  const outputPath = await saveStagedProducts([...mergedByUrl.values()]);
  console.log(`Saved ${mergedByUrl.size} staged store products to ${outputPath}.`);
}

function runListMissing(): void {
  const allKnown = loadAllKnownIngredients();
  const backendProducts = (
    JSON.parse(readFileSync(CATALOG_PRODUCTS_PATH, 'utf8')) as { products: CatalogProduct[] }
  ).products;
  const stagedProducts = loadStagedProducts();
  const covered = new Set<string>([
    ...backendProducts.map((p) => p.ingredientCode),
    ...stagedProducts.map((p) => p.ingredientCode),
  ]);

  const missing = [...allKnown.values()]
    .filter((ing) => !covered.has(ing.code))
    .sort((a, b) => a.code.localeCompare(b.code));

  console.log(`Ingredients still missing a retail product (${missing.length}):`);
  for (const ing of missing) {
    console.log(`  - ${ing.code.padEnd(32)} [${ing.unit.padEnd(4)}] ${ing.name}${ing.form ? ` (${ing.form})` : ''}`);
  }
}

async function runAddProduct(args: string[]): Promise<void> {
  const [ingredientCode, rawUrl, ...titleParts] = args;
  const rawTitle = titleParts.join(' ').trim();
  if (!ingredientCode || !rawUrl || !rawTitle) {
    throw new Error(`Usage: npm --prefix crawler run add-product -- <ingredientCode> "<productUrl>" "<productTitle>"`);
  }

  const allKnown = loadAllKnownIngredients();
  const ingredient = allKnown.get(ingredientCode);
  if (!ingredient) {
    throw new Error(`Unknown ingredientCode "${ingredientCode}". Run list-missing to see valid codes.`);
  }

  const product = buildManualCatalogProduct({ ingredient, rawUrl, rawTitle });
  const backendProducts = (
    JSON.parse(readFileSync(CATALOG_PRODUCTS_PATH, 'utf8')) as { products: CatalogProduct[] }
  ).products;
  const urlKey = retailerUrlKey(product.retailerCode, product.productUrl);

  if (backendProducts.some((p) => retailerUrlKey(p.retailerCode, p.productUrl) === urlKey)) {
    throw new Error(`Product URL is already registered in catalog/products.json: ${product.productUrl}`);
  }

  const staged = loadStagedProducts().filter(
    (p) => retailerUrlKey(p.retailerCode, p.productUrl) !== urlKey,
  );
  staged.push(product);
  const outputPath = await saveStagedProducts(staged);
  console.log(
    `Added [${product.retailerCode}] ${product.ingredientCode} -> "${product.name}" (${product.packLabel}) in ${outputPath}`,
  );
}

function readCopiedInputText(filePath?: string): string {
  if (filePath) {
    return readFileSync(filePath, 'utf8');
  }
  if (!process.stdin.isTTY) {
    const piped = readFileSync(0, 'utf8').trim();
    if (piped) return piped;
  }
  if (process.platform === 'darwin') {
    return execFileSync('pbpaste', { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  }
  throw new Error('Pipe JSON via stdin or pass --file <path>.');
}

async function runMatchCopied(args: string[]): Promise<void> {
  const fileArg = argValue(args, '--file');
  const allIngredients = args.includes('--all-ingredients');
  const positional = args.filter(
    (a, idx) => a !== '--file' && a !== '--all-ingredients' && (idx === 0 || args[idx - 1] !== '--file'),
  );
  const targetCode = positional[0];

  const rawText = readCopiedInputText(fileArg);
  const candidates = parseCopiedPayload(rawText);
  const allKnown = loadAllKnownIngredients();
  const backendProducts = (
    JSON.parse(readFileSync(CATALOG_PRODUCTS_PATH, 'utf8')) as { products: CatalogProduct[] }
  ).products;
  const staged = loadStagedProducts();

  let targetIngredients: CatalogIngredient[];
  if (targetCode) {
    const ing = allKnown.get(targetCode);
    if (!ing) {
      throw new Error(`Unknown ingredientCode "${targetCode}". Run list-missing to see valid codes.`);
    }
    targetIngredients = [ing];
  } else {
    // Allow each store (tesco, dunnes, asia-market) to contribute 1 best match for all target ingredients,
    // even if another store already staged a match (e.g. honey on asia-market + honey on dunnes/tesco).
    const coveredInBackend = new Set<string>(backendProducts.map((p) => p.ingredientCode));
    targetIngredients = [...allKnown.values()]
      .filter((ing) => allIngredients || !coveredInBackend.has(ing.code))
      .sort((a, b) => a.code.localeCompare(b.code));
  }

  const usedProductUrls = new Set<string>([
    ...backendProducts.map((p) => retailerUrlKey(p.retailerCode, p.productUrl)),
    ...staged.map((p) => retailerUrlKey(p.retailerCode, p.productUrl)),
  ]);
  const coveredIngredientRetailers = new Set<string>([
    ...backendProducts.map((p) => ingredientRetailerKey(p.ingredientCode, p.retailerCode)),
    ...staged.map((p) => ingredientRetailerKey(p.ingredientCode, p.retailerCode)),
  ]);

  const rules = loadProductQueryRules(PRODUCT_QUERIES_PATH);
  const { matched } = matchCopiedCandidates({
    candidates,
    ingredients: targetIngredients,
    rules,
    usedProductUrls,
    coveredIngredientRetailers,
  });

  const merged = [...staged, ...matched];
  const coveredAnyStore = new Set<string>([
    ...backendProducts.map((p) => p.ingredientCode),
    ...merged.map((p) => p.ingredientCode),
  ]);
  const stillUncoveredCount = [...allKnown.values()].filter((i) => !coveredAnyStore.has(i.code)).length;

  if (matched.length === 0) {
    console.log(
      `Scanned ${candidates.length} copied item(s): 0 new store matches found (${stillUncoveredCount} ingredient(s) still have 0 products).`,
    );
    return;
  }

  const outputPath = await saveStagedProducts(merged);
  for (const p of matched) {
    console.log(`  + [${p.retailerCode}] ${p.ingredientCode} -> "${p.name}" (${p.packLabel})`);
  }
  console.log(
    `Matched ${matched.length} new store product(s) from ${candidates.length} copied item(s) into ${outputPath} ` +
      `(${stillUncoveredCount} ingredient(s) still have 0 products).`,
  );
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);
  if (command === 'crawl') {
    const limit = Number(argValue(rest, '--limit') ?? '24');
    const categoryArg = argValue(rest, '--category');
    const refresh = rest.includes('--refresh');
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
      throw new Error('--limit must be an integer between 1 and 500');
    }
    const categories = categoryArg ? categoryArg.split(',').map((s) => s.trim()).filter(Boolean) : undefined;
    const saved = await crawlGousto({ cacheDir: CACHE_DIR, categories, limit, refresh });
    console.log(`Cached ${saved.length} Gousto recipe payloads in ${CACHE_DIR}/gousto.`);
    await runNormalize();
  } else if (command === 'normalize') {
    await runNormalize();
  } else if (command === 'crawl-products') {
    await runCrawlProducts(rest);
  } else if (command === 'list-missing') {
    runListMissing();
  } else if (command === 'add-product') {
    await runAddProduct(rest);
  } else if (command === 'match-copied') {
    await runMatchCopied(rest);
  } else if (command === 'sync-catalog') {
    await runSyncCatalog(rest);
  } else if (command === 'promote') {
    const report = promoteCoveredRecipes({
      crawledRecipesPath: resolve(OUTPUT_DIR, 'recipes.json'),
      crawledProductsPath: resolve(OUTPUT_DIR, 'products.json'),
      unmappedIngredientsPath: resolve(OUTPUT_DIR, 'unmapped-ingredients.json'),
      backendIngredientsPath: CATALOG_INGREDIENTS_PATH,
      backendRecipesPath: BACKEND_RECIPES_PATH,
      backendProductsPath: CATALOG_PRODUCTS_PATH,
    });
    console.log(
      `Promoted ${report.promotedIngredients.length} new ingredients, ${report.promotedProducts} store products, ` +
        `and ${report.promotedRecipes.length} fully product-covered recipes; ` +
        `${report.skippedUncoveredRecipes.length} recipes remain staged awaiting store product links.`,
    );
  } else {
    throw new Error(
      `Usage: tsx src/cli.ts <crawl|normalize|sync-catalog|crawl-products|list-missing|add-product|match-copied|promote>`,
    );
  }
}

async function runSyncCatalog(args: string[]): Promise<void> {
  const storesArg = argValue(args, '--stores') ?? 'asia-market,tesco,dunnes';
  const port = Number(argValue(args, '--port') ?? '4319');
  const noOpen = args.includes('--no-open');
  const requested = storesArg
    .split(',')
    .map((s) => RetailerCodeSchema.parse(s.trim()))
    .filter((v, i, a): v is RetailerCode => a.indexOf(v) === i);

  const db = new CatalogDb(CATALOG_DB_PATH);
  try {
    if (requested.includes('asia-market')) {
      console.log('[asia-market] Crawling Shopify /products.json catalog...');
      const res = await crawlAsiaMarketCatalog({
        db,
        onPage: ({ page, fetched, upserted }) =>
          console.log(`  [asia-market] page ${page}: ${fetched} products fetched (${upserted} available upserted)`),
      });
      console.log(`[asia-market] Done (${res.pagesCrawled} page(s), ${db.countByRetailer()['asia-market']} stored).`);
    }

    const browserStores = requested.filter((s): s is BrowserSyncStore => s === 'tesco' || s === 'dunnes');
    if (browserStores.length > 0) {
      const srv = await startCatalogSyncServer({
        db,
        stores: browserStores,
        port,
        refresh: args.includes('--refresh'),
        onIngest: ({ retailerCode, upserted, pageUrl }) => {
          const total = db.countByRetailer()[retailerCode];
          console.log(`  [${retailerCode}] +${upserted} items (${total} unique in DB) <- ${pageUrl ?? ''}`);
        },
        onPause: (reason) => console.warn(`  [sync paused] ${reason}`),
      });
      console.log(`Waiting for Chrome Extension catalog sync at ${srv.syncUrl} ...`);
      if (!noOpen && process.platform === 'darwin') {
        try {
          execFileSync('open', [srv.syncUrl]);
        } catch {
          console.log(`Open ${srv.syncUrl} in Chrome to start sync.`);
        }
      }
      await srv.waitForCompletion();
    }

    const counts = db.countByRetailer();
    console.log(
      `Catalog DB (${CATALOG_DB_PATH}): Asia Market=${counts['asia-market']}, Tesco=${counts.tesco}, Dunnes=${counts.dunnes}`,
    );
  } finally {
    db.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
