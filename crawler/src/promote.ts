import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import {
  CuisineSchema,
  MealTypeSchema,
  type CatalogIngredient,
  type UnifiedRecipe,
} from './schema.js';

export interface PromoteReport {
  addedIngredients: string[];
  promotedRecipes: string[];
  skippedRecipes: { code: string; reason: string }[];
}

/**
 * Promotes normalized Gousto recipes and any newly discovered canonical ingredients
 * into backend/src/main/resources/ for RAG product matching.
 */
export function promoteRecipes(paths: {
  crawledRecipesPath: string;
  unmappedIngredientsPath?: string;
  backendIngredientsPath: string;
  backendRecipesPath: string;
}): PromoteReport {
  if (!existsSync(paths.crawledRecipesPath)) {
    throw new Error(`Nothing to promote: ${paths.crawledRecipesPath} does not exist.`);
  }

  const ingDoc = JSON.parse(readFileSync(paths.backendIngredientsPath, 'utf8')) as {
    ingredients: CatalogIngredient[];
  };
  const ingredientsByCode = new Map(ingDoc.ingredients.map((i) => [i.code, i]));
  const addedIngredients: string[] = [];

  if (paths.unmappedIngredientsPath && existsSync(paths.unmappedIngredientsPath)) {
    const unmappedDoc = JSON.parse(readFileSync(paths.unmappedIngredientsPath, 'utf8')) as {
      ingredients: CatalogIngredient[];
    };
    for (const raw of unmappedDoc.ingredients) {
      const code = raw.code?.trim();
      const name = raw.name?.trim();
      const form = raw.form ? raw.form.trim() : null;
      if (
        !code ||
        !/^[a-z0-9-]+$/.test(code) ||
        code.length > 100 ||
        ingredientsByCode.has(code) ||
        !name ||
        name.length > 120 ||
        (form !== null && (form.length === 0 || form.length > 100 || form.toLowerCase() === 'as sold')) ||
        !['G', 'ML', 'EACH'].includes(raw.unit)
      ) {
        continue;
      }
      const vegan = Boolean(raw.vegan);
      const vegetarian = vegan ? true : Boolean(raw.vegetarian);
      const canonical: CatalogIngredient = {
        code,
        name,
        form,
        unit: raw.unit,
        vegetarian,
        vegan,
      };
      ingredientsByCode.set(code, canonical);
      addedIngredients.push(code);
    }
  }

  const crawled = (JSON.parse(readFileSync(paths.crawledRecipesPath, 'utf8')) as { recipes: UnifiedRecipe[] }).recipes;
  const backendRecipesDoc = JSON.parse(readFileSync(paths.backendRecipesPath, 'utf8')) as {
    recipes: UnifiedRecipe[];
  };
  const existingByCode = new Map(backendRecipesDoc.recipes.map((r) => [r.code, r]));

  const promotedRecipes: string[] = [];
  const skippedRecipes: { code: string; reason: string }[] = [];

  for (const recipe of crawled) {
    if (!/^[a-z0-9-]+$/.test(recipe.code)) {
      skippedRecipes.push({ code: recipe.code, reason: 'invalid code' });
      continue;
    }
    if (!CuisineSchema.safeParse(recipe.cuisine).success) {
      skippedRecipes.push({ code: recipe.code, reason: `unsupported cuisine ${recipe.cuisine}` });
      continue;
    }
    if (!recipe.mealTypes.length || !recipe.mealTypes.every((m) => MealTypeSchema.safeParse(m).success)) {
      skippedRecipes.push({ code: recipe.code, reason: 'invalid mealTypes' });
      continue;
    }
    if (recipe.servings < 1 || recipe.servings > 8 || recipe.cookingTimeMinutes < 1) {
      skippedRecipes.push({ code: recipe.code, reason: 'invalid servings or cookingTimeMinutes' });
      continue;
    }
    if (
      (recipe.sourceUrl && !recipe.sourceUrl.startsWith('https://')) ||
      (recipe.imageUrl && !recipe.imageUrl.startsWith('https://'))
    ) {
      skippedRecipes.push({ code: recipe.code, reason: 'non-https url' });
      continue;
    }

    const seenIngs = new Set<string>();
    let invalidReason: string | null = null;
    for (const item of recipe.ingredients) {
      if (!seenIngs.add(item.code)) {
        invalidReason = `duplicate ingredient ${item.code}`;
        break;
      }
      const catIng = ingredientsByCode.get(item.code);
      if (!catIng) {
        invalidReason = `unknown ingredient ${item.code}`;
        break;
      }
      if (catIng.unit !== item.unit || item.quantity <= 0 || (item.unit === 'EACH' && !Number.isInteger(item.quantity))) {
        invalidReason = `unit/quantity mismatch on ${item.code} (expected ${catIng.unit}, got ${item.quantity} ${item.unit})`;
        break;
      }
    }
    if (!recipe.ingredients.length || invalidReason) {
      skippedRecipes.push({ code: recipe.code, reason: invalidReason ?? 'no ingredients' });
      continue;
    }
    if (
      !recipe.steps.length ||
      recipe.steps.some((s, idx) => s.number !== idx + 1 || !s.instruction.trim())
    ) {
      skippedRecipes.push({ code: recipe.code, reason: 'invalid steps' });
      continue;
    }

    if (!existingByCode.has(recipe.code)) {
      existingByCode.set(recipe.code, recipe);
      promotedRecipes.push(recipe.code);
    }
  }

  if (addedIngredients.length > 0) {
    const mergedIngredients = [...ingredientsByCode.values()].sort((a, b) => a.code.localeCompare(b.code));
    writeFileSync(
      paths.backendIngredientsPath,
      JSON.stringify({ ingredients: mergedIngredients }, null, 2) + '\n',
      'utf8',
    );
  }

  if (promotedRecipes.length > 0) {
    const mergedRecipes = [...existingByCode.values()].sort((a, b) => a.code.localeCompare(b.code));
    writeFileSync(paths.backendRecipesPath, JSON.stringify({ recipes: mergedRecipes }, null, 2) + '\n', 'utf8');
  }

  return { addedIngredients, promotedRecipes, skippedRecipes };
}
