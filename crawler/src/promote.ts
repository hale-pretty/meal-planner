import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import {
  CatalogIngredientSchema,
  CatalogProductSchema,
  type CatalogIngredient,
  type CatalogProduct,
  type UnifiedRecipe,
} from './schema.js';
import { retailerUrlKey } from './retailers.js';

export interface PromoteReport {
  promotedIngredients: string[];
  promotedProducts: number;
  promotedRecipes: string[];
  skippedUncoveredRecipes: { code: string; missingProductIngredients: string[] }[];
}

/**
 * Promotes verified crawled store products, newly product-covered unmapped ingredients,
 * and 100% product-covered recipes into backend/src/main/resources, preserving all
 * CatalogLibrary and ShoppingCoverageTest invariants.
 */
export function promoteCoveredRecipes(paths: {
  crawledRecipesPath: string;
  crawledProductsPath?: string;
  unmappedIngredientsPath?: string;
  backendIngredientsPath?: string;
  backendRecipesPath: string;
  backendProductsPath: string;
}): PromoteReport {
  const hasCrawledRecipes = existsSync(paths.crawledRecipesPath);
  const hasCrawledProducts = Boolean(paths.crawledProductsPath && existsSync(paths.crawledProductsPath));
  if (!hasCrawledRecipes && !hasCrawledProducts) {
    throw new Error(
      `Nothing to promote: neither ${paths.crawledRecipesPath} nor ${paths.crawledProductsPath ?? 'products.json'} exists.`,
    );
  }

  const productsDoc = JSON.parse(readFileSync(paths.backendProductsPath, 'utf8')) as {
    retailers: { code: string; name: string; websiteUrl: string }[];
    products: CatalogProduct[];
  };

  const promotedIngredients: string[] = [];
  let promotedProducts = 0;

  let ingredientsByCode: Map<string, CatalogIngredient> | null = null;
  let existingIngredientsOrder: CatalogIngredient[] = [];

  if (paths.backendIngredientsPath && existsSync(paths.backendIngredientsPath)) {
    const ingDoc = JSON.parse(readFileSync(paths.backendIngredientsPath, 'utf8')) as {
      ingredients: CatalogIngredient[];
    };
    existingIngredientsOrder = [...ingDoc.ingredients];
    ingredientsByCode = new Map(ingDoc.ingredients.map((i) => [i.code, i]));
  }

  const unmappedByCode = new Map<string, CatalogIngredient>();
  if (paths.unmappedIngredientsPath && existsSync(paths.unmappedIngredientsPath)) {
    const rawUnmapped = (
      JSON.parse(readFileSync(paths.unmappedIngredientsPath, 'utf8')) as {
        ingredients: Record<string, unknown>[];
      }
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
      unmappedByCode.set(clean.code, clean);
    }
  }

  if (hasCrawledProducts && paths.crawledProductsPath && ingredientsByCode) {
    const crawledProducts = (
      JSON.parse(readFileSync(paths.crawledProductsPath, 'utf8')) as { products: unknown[] }
    ).products;
    const seenUrls = new Set(
      productsDoc.products.map((p) => retailerUrlKey(p.retailerCode, p.productUrl)),
    );

    for (const rawProd of crawledProducts) {
      const product = CatalogProductSchema.parse(rawProd);
      const urlKey = retailerUrlKey(product.retailerCode, product.productUrl);
      if (seenUrls.has(urlKey)) continue;

      const targetIngredient =
        ingredientsByCode.get(product.ingredientCode) ?? unmappedByCode.get(product.ingredientCode);
      if (!targetIngredient) continue;
      if (product.packUnit !== null && product.packUnit !== targetIngredient.unit) continue;

      if (!ingredientsByCode.has(targetIngredient.code)) {
        ingredientsByCode.set(targetIngredient.code, targetIngredient);
        existingIngredientsOrder.push(targetIngredient);
        promotedIngredients.push(targetIngredient.code);
      }

      seenUrls.add(urlKey);
      productsDoc.products.push(product);
      promotedProducts += 1;
    }

    if (promotedIngredients.length > 0 && paths.backendIngredientsPath) {
      writeFileSync(
        paths.backendIngredientsPath,
        JSON.stringify({ ingredients: existingIngredientsOrder }, null, 2) + '\n',
        'utf8',
      );
    }

    if (promotedProducts > 0) {
      writeFileSync(paths.backendProductsPath, JSON.stringify(productsDoc, null, 2) + '\n', 'utf8');
    }
  }

  const coveredCodes = new Set(productsDoc.products.map((p) => p.ingredientCode));
  const promotedRecipes: string[] = [];
  const skippedUncoveredRecipes: { code: string; missingProductIngredients: string[] }[] = [];

  if (hasCrawledRecipes) {
    const crawled = (JSON.parse(readFileSync(paths.crawledRecipesPath, 'utf8')) as { recipes: UnifiedRecipe[] })
      .recipes;
    const backendRecipesDoc = JSON.parse(readFileSync(paths.backendRecipesPath, 'utf8')) as {
      recipes: UnifiedRecipe[];
    };
    const existingByCode = new Map(backendRecipesDoc.recipes.map((r) => [r.code, r]));

    for (const recipe of crawled) {
      const missing = recipe.ingredients
        .filter((i) => {
          if (!coveredCodes.has(i.code)) return true;
          if (ingredientsByCode) {
            const catIng = ingredientsByCode.get(i.code);
            if (!catIng || catIng.unit !== i.unit) return true;
          }
          return false;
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
  }

  return {
    promotedIngredients,
    promotedProducts,
    promotedRecipes,
    skippedUncoveredRecipes,
  };
}
