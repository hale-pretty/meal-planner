import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CatalogDb } from './catalog-db.js';
import { LocalBgeEmbedder, indexUnembeddedProducts } from './embeddings.js';
import { crawlGousto, readCachedGoustoEntries } from './gousto.js';
import { loadAliases, loadCatalogIngredients, normalizeGoustoBatch } from './normalize.js';
import { promoteRecipes } from './promote.js';
import { crawlAsiaMarketCatalog } from './retailers.js';
import { RetailerCodeSchema, type RetailerCode } from './schema.js';
import { startCatalogSyncServer, type BrowserSyncStore } from './sync-server.js';

const MODULE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = resolve(MODULE_ROOT, '..');
const CACHE_DIR = resolve(MODULE_ROOT, '.cache');
const DATA_DIR = resolve(MODULE_ROOT, 'data');
const CATALOG_DB_PATH = resolve(DATA_DIR, 'retailer-catalog.sqlite');
const OUTPUT_DIR = resolve(MODULE_ROOT, 'output');
const ALIASES_PATH = resolve(MODULE_ROOT, 'config/ingredient-aliases.json');
const CATALOG_INGREDIENTS_PATH = resolve(REPO_ROOT, 'backend/src/main/resources/catalog/ingredients.json');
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

async function ensureCatalogEmbedded(db: CatalogDb): Promise<void> {
  const pending = db.listUnembeddedProducts().length;
  if (pending === 0) return;
  const embedder = new LocalBgeEmbedder(CACHE_DIR);
  console.log(`Embedding ${pending} unindexed product(s) locally with bge-small-en-v1.5...`);
  await indexUnembeddedProducts({
    db,
    embedder,
    batchSize: 64,
    onProgress: (done, total) => {
      if (done === total || done % 512 === 0) {
        console.log(`  [embed] ${done}/${total}`);
      }
    },
  });
}

async function runSyncCatalog(args: string[]): Promise<void> {
  const storesArg = argValue(args, '--stores') ?? 'asia-market,tesco,dunnes';
  const port = Number(argValue(args, '--port') ?? '4319');
  const noOpen = args.includes('--no-open');
  const skipIndex = args.includes('--no-index');
  const clean = args.includes('--clean');
  const requested = storesArg
    .split(',')
    .map((s) => RetailerCodeSchema.parse(s.trim()))
    .filter((v, i, a): v is RetailerCode => a.indexOf(v) === i);

  const db = new CatalogDb(CATALOG_DB_PATH);
  try {
    if (clean) {
      const deleted = db.deleteByRetailer(requested);
      console.log(`Cleared ${deleted} existing product(s) for: ${requested.join(', ')}.`);
    }
    if (requested.includes('asia-market')) {
      console.log('[asia-market] Crawling Shopify /products.json catalog...');
      const res = await crawlAsiaMarketCatalog({
        db,
        onPage: ({ page, fetched, upserted }) =>
          console.log(`  [asia-market] page ${page}: ${fetched} products fetched (${upserted} edible upserted)`),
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

    if (!skipIndex) {
      await ensureCatalogEmbedded(db);
    }

    const counts = db.countByRetailer();
    console.log(
      `Catalog DB (${CATALOG_DB_PATH}): Asia Market=${counts['asia-market']}, Tesco=${counts.tesco}, Dunnes=${counts.dunnes}`,
    );
  } finally {
    db.close();
  }
}

async function runIndexCatalog(): Promise<void> {
  const db = new CatalogDb(CATALOG_DB_PATH);
  try {
    await ensureCatalogEmbedded(db);
    const counts = db.countByRetailer();
    console.log(
      `Indexed catalog ready (Asia Market=${counts['asia-market']}, Tesco=${counts.tesco}, Dunnes=${counts.dunnes}).`,
    );
  } finally {
    db.close();
  }
}

async function runDeleteCatalog(args: string[]): Promise<void> {
  const deleteAll = args.includes('--all');
  const storesArg = argValue(args, '--stores');
  if (!deleteAll && !storesArg) {
    throw new Error('Specify --stores <dunnes|tesco|asia-market> (comma-separated) or --all');
  }
  const targets = deleteAll
    ? undefined
    : storesArg!
        .split(',')
        .map((s) => RetailerCodeSchema.parse(s.trim()))
        .filter((v, i, a): v is RetailerCode => a.indexOf(v) === i);

  const db = new CatalogDb(CATALOG_DB_PATH);
  try {
    const deleted = db.deleteByRetailer(targets);
    const counts = db.countByRetailer();
    console.log(
      `Deleted ${deleted} product(s). Remaining: Asia Market=${counts['asia-market']}, Tesco=${counts.tesco}, Dunnes=${counts.dunnes}`,
    );
  } finally {
    db.close();
  }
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
  } else if (command === 'sync-catalog') {
    await runSyncCatalog(rest);
  } else if (command === 'index-catalog') {
    await runIndexCatalog();
  } else if (command === 'delete-catalog') {
    await runDeleteCatalog(rest);
  } else if (command === 'promote') {
    const report = promoteRecipes({
      crawledRecipesPath: resolve(OUTPUT_DIR, 'recipes.json'),
      unmappedIngredientsPath: resolve(OUTPUT_DIR, 'unmapped-ingredients.json'),
      backendIngredientsPath: CATALOG_INGREDIENTS_PATH,
      backendRecipesPath: BACKEND_RECIPES_PATH,
    });
    console.log(
      `Added ${report.addedIngredients.length} ingredient(s); promoted ${report.promotedRecipes.length} recipe(s)` +
        (report.skippedRecipes.length ? ` (${report.skippedRecipes.length} skipped).` : '.'),
    );
  } else {
    throw new Error(`Usage: tsx src/cli.ts <crawl|normalize|sync-catalog|index-catalog|delete-catalog|promote>`);
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
