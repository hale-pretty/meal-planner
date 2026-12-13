import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { type CatalogIngredient, type UnifiedRecipe } from './schema.js';

export interface PromoteReport {
  promotedRecipes: string[];
  skippedUncoveredRecipes: { code: string; missingProductIngredients: string[] }[];
}

/**
 * Promotes crawled recipes whose ingredients are covered by backend catalog products,
 * preserving CatalogLibrary and ShoppingCoverageTest invariants.
 */
export function promoteCoveredRecipes(paths: {
  crawledRecipesPath: string;
  backendIngredientsPath: string;
  backendRecipesPath: string;
  backendProductsPath: string;
}): PromoteReport {
  if (!existsSync(paths.crawledRecipesPath)) {
    throw new Error(`Nothing to promote: ${paths.crawledRecipesPath} does not exist.`);
  }

  const ingDoc = JSON.parse(readFileSync(paths.backendIngredientsPath, 'utf8')) as {
    ingredients: CatalogIngredient[];
  };
  const ingredientsByCode = new Map(ingDoc.ingredients.map((i) => [i.code, i]));

  const productsDoc = JSON.parse(readFileSync(paths.backendProductsPath, 'utf8')) as {
    products: { ingredientCode: string }[];
  };
  const coveredCodes = new Set(productsDoc.products.map((p) => p.ingredientCode));

  const crawled = (JSON.parse(readFileSync(paths.crawledRecipesPath, 'utf8')) as { recipes: UnifiedRecipe[] }).recipes;
  const backendRecipesDoc = JSON.parse(readFileSync(paths.backendRecipesPath, 'utf8')) as {
    recipes: UnifiedRecipe[];
  };
  const existingByCode = new Map(backendRecipesDoc.recipes.map((r) => [r.code, r]));

  const promotedRecipes: string[] = [];
  const skippedUncoveredRecipes: { code: string; missingProductIngredients: string[] }[] = [];

  for (const recipe of crawled) {
    const missing = recipe.ingredients
      .filter((i) => {
        const catIng = ingredientsByCode.get(i.code);
        return !coveredCodes.has(i.code) || !catIng || catIng.unit !== i.unit;
      })
      .map((i) => i.code);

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
