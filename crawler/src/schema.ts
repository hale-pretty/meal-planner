import { z } from 'zod';

export const BaseUnitSchema = z.enum(['G', 'ML', 'EACH']);
export type BaseUnit = z.infer<typeof BaseUnitSchema>;

export const CuisineSchema = z.enum([
  'american',
  'chinese',
  'french',
  'german',
  'greek',
  'indian',
  'irish',
  'italian',
  'japanese',
  'korean',
  'spanish',
  'thai',
  'vietnamese',
]);
export type Cuisine = z.infer<typeof CuisineSchema>;

export const MealTypeSchema = z.enum(['breakfast', 'lunch', 'dinner']);
export type MealType = z.infer<typeof MealTypeSchema>;

export const CatalogIngredientSchema = z
  .object({
    code: z.string().regex(/^[a-z0-9-]+$/).max(100),
    name: z.string().min(1).max(120),
    form: z.string().min(1).max(100).nullable(),
    unit: BaseUnitSchema,
    vegetarian: z.boolean(),
    vegan: z.boolean(),
  })
  .refine((i) => !i.vegan || i.vegetarian, 'vegan ingredient must also be vegetarian')
  .refine((i) => i.form?.toLowerCase() !== 'as sold', 'As sold sentinel form is disallowed');

export type CatalogIngredient = z.infer<typeof CatalogIngredientSchema>;

export const RecipeIngredientSchema = z
  .object({
    code: z.string().regex(/^[a-z0-9-]+$/),
    quantity: z.number().positive(),
    unit: BaseUnitSchema,
    note: z.string().min(1).nullable(),
  })
  .refine(
    (i) => i.unit !== 'EACH' || Number.isInteger(i.quantity),
    'EACH quantity must be a whole integer',
  );

export type RecipeIngredient = z.infer<typeof RecipeIngredientSchema>;

export const RecipeStepSchema = z.object({
  number: z.number().int().positive(),
  instruction: z.string().min(1),
});

export const UnifiedRecipeSchema = z
  .object({
    code: z.string().regex(/^[a-z0-9-]+$/),
    name: z.string().min(1).max(200),
    nativeName: z.string().min(1).nullable(),
    description: z.string().min(1).max(1000),
    cuisine: CuisineSchema,
    mealTypes: z.array(MealTypeSchema).min(1),
    servings: z.number().int().min(1).max(8),
    cookingTimeMinutes: z.number().int().min(1).max(720),
    sourceAuthor: z.string().min(1).nullable(),
    sourceUrl: z.string().url().startsWith('https://'),
    imageUrl: z.string().url().startsWith('https://').nullable(),
    ingredients: z.array(RecipeIngredientSchema).min(1),
    steps: z.array(RecipeStepSchema).min(1),
  })
  .refine(
    (r) => new Set(r.ingredients.map((i) => i.code)).size === r.ingredients.length,
    'Duplicate ingredient code in recipe',
  )
  .refine(
    (r) => r.steps.every((s, idx) => s.number === idx + 1),
    'Steps must be numbered sequentially starting at 1',
  );

export type UnifiedRecipe = z.infer<typeof UnifiedRecipeSchema>;

export const RetailerCodeSchema = z.enum(['tesco', 'dunnes', 'asia-market']);
export type RetailerCode = z.infer<typeof RetailerCodeSchema>;

export interface UnmappedIngredientCandidate extends CatalogIngredient {
  seenInRecipes: string[];
  rawLabels: string[];
}
