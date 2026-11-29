import type { MealIngredient, MealRecipe } from './api/mealSuggestions'

export type ShoppingIngredient = Omit<MealIngredient, 'quantity' | 'unit'> & {
  quantity: number | null; unit: string | null; sourceText?: string; sourceRef?: string; quantityNote?: string
}
export type SampleShoppingRecipe = {
  kind: 'sample'; code: string; name: string; servings: number | null; originalYield: string
  ingredients: ShoppingIngredient[]; notes: string[]
}
export type SelectedRecipe = MealRecipe | SampleShoppingRecipe
export function isSampleShoppingRecipe(value: unknown): value is SampleShoppingRecipe {
  if (typeof value !== 'object' || value === null) return false
  const r = value as Record<string, unknown>
  return r.kind === 'sample' && typeof r.code === 'string' && typeof r.name === 'string'
    && typeof r.originalYield === 'string' && (r.servings === null || (Number.isInteger(r.servings) && Number(r.servings) >= 1 && Number(r.servings) <= 8))
    && Array.isArray(r.notes) && r.notes.every(n => typeof n === 'string')
    && Array.isArray(r.ingredients) && r.ingredients.length > 0 && r.ingredients.every(i => typeof i === 'object' && i !== null
      && typeof i.code === 'string' && typeof i.name === 'string' && typeof i.form === 'string'
      && typeof i.sourceText === 'string' && typeof i.sourceRef === 'string' && typeof i.quantityNote === 'string'
      && ((i.quantity === null && i.unit === null) || (typeof i.quantity === 'number' && Number.isFinite(i.quantity) && i.quantity > 0 && ['G','ML','EACH'].includes(i.unit))))
}
