import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import type { UnifiedRecipe } from './schema.js';

export interface PromoteReport {
  promotedRecipes: string[];
  skippedUncoveredRecipes: { code: string; missingProductIngredients: string[] }[];
}

/**
 * Promotes crawled recipes whose ingredients all have verified retail products in catalog/products.json,
 * preserving ShoppingCoverageTest invariants until store products are crawled for unmapped ingredients.
 */
export function promoteCoveredRecipes(paths: {
  crawledRecipesPath: string;
  backendRecipesPath: string;
  backendProductsPath: string;
}): PromoteReport {
  if (!existsSync(paths.crawledRecipesPath)) {
    throw new Error(`No crawled recipes found at ${paths.crawledRecipesPath}. Run crawl/normalize first.`);
  }
  const crawled = (JSON.parse(readFileSync(paths.crawledRecipesPath, 'utf8')) as { recipes: UnifiedRecipe[] }).recipes;
  const backendRecipesDoc = JSON.parse(readFileSync(paths.backendRecipesPath, 'utf8')) as { recipes: UnifiedRecipe[] };
  const productsDoc = JSON.parse(readFileSync(paths.backendProductsPath, 'utf8')) as {
    products: { ingredientCode: string }[];
  };

  const coveredCodes = new Set(productsDoc.products.map((p) => p.ingredientCode));
  const existingByCode = new Map(backendRecipesDoc.recipes.map((r) => [r.code, r]));

  const promotedRecipes: string[] = [];
  const skippedUncoveredRecipes: { code: string; missingProductIngredients: string[] }[] = [];

  for (const recipe of crawled) {
    const missing = recipe.ingredients.map((i) => i.code).filter((c) => !coveredCodes.has(c));
    if (missing.length > 0) {
      skippedUncoveredRecipes.push({ code: recipe.code, missingProductIngredients: missing });
      continue;
    }
    if (!existingByCode.has(recipe.code)) {
      existingByCode.set(recipe.code, recipe);
      promotedRecipes.push(recipe.code);
    }
  }

  if (promotedRecipes.length > 0) {
    const merged = [...existingByCode.values()].sort((a, b) => a.code.localeCompare(b.code));
    writeFileSync(paths.backendRecipesPath, JSON.stringify({ recipes: merged }, null, 2) + '\n', 'utf8');
  }

  return { promotedRecipes, skippedUncoveredRecipes };
}
