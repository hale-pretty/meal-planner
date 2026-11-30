import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crawlGousto, readCachedGoustoEntries } from './gousto.js';
import { loadAliases, loadCatalogIngredients, normalizeGoustoBatch } from './normalize.js';
import { promoteCoveredRecipes } from './promote.js';

const MODULE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = resolve(MODULE_ROOT, '..');
const CACHE_DIR = resolve(MODULE_ROOT, '.cache');
const OUTPUT_DIR = resolve(MODULE_ROOT, 'output');
const ALIASES_PATH = resolve(MODULE_ROOT, 'config/ingredient-aliases.json');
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
  } else if (command === 'promote') {
    const report = promoteCoveredRecipes({
      crawledRecipesPath: resolve(OUTPUT_DIR, 'recipes.json'),
      backendRecipesPath: BACKEND_RECIPES_PATH,
      backendProductsPath: CATALOG_PRODUCTS_PATH,
    });
    console.log(
      `Promoted ${report.promotedRecipes.length} fully product-covered recipes; ` +
        `${report.skippedUncoveredRecipes.length} remain staged awaiting store product links.`,
    );
  } else {
    throw new Error(`Usage: tsx src/cli.ts <crawl|normalize|promote> [--limit N] [--category slug] [--refresh]`);
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
