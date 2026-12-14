import type { MealIngredient, MealRecipe } from './api/mealSuggestions'

export type GroceryStatus = 'needed' | 'have-it'
export type SelectedProduct = { retailerCode: string; productUrl: string; confirmedPacks?: number }
export type GroceryItem = MealIngredient & { status: GroceryStatus; key: string; selectedProduct?: SelectedProduct }

function normalizeUnit(unit: string): { dimension: string; unit: string } {
  switch (unit.trim().toUpperCase()) {
    case 'G': return { dimension: 'mass', unit: 'g' }
    case 'ML': return { dimension: 'volume', unit: 'ml' }
    case 'EACH': return { dimension: 'count', unit: 'each' }
    default: return { dimension: `unit:${unit.trim().toLowerCase()}`, unit: unit.trim().toLowerCase() }
  }
}

export function buildGroceryItems(
  ingredients: MealIngredient[],
  servings: number,
  originalServings: number,
  previous: GroceryItem[] = [],
  clearConfirmations = false,
): GroceryItem[] {
  const result: GroceryItem[] = []
  const indexes = new Map<string, number>()

  for (const ingredient of ingredients) {
    const info = normalizeUnit(ingredient.unit)
    const key = `${ingredient.code}\u0000${ingredient.form ?? ''}\u0000${info.dimension}`
    const scaled = Number((ingredient.quantity * servings / originalServings).toFixed(3))
    const index = indexes.get(key)
    if (index === undefined) {
      indexes.set(key, result.length)
      const old = previous.find((item) => item.key === key)
      result.push({
        ...ingredient,
        quantity: scaled,
        unit: info.unit,
        key,
        status: old?.status ?? 'needed',
        ...(old?.selectedProduct ? { selectedProduct: old.selectedProduct } : {}),
      })
    } else {
      result[index].quantity = Number((result[index].quantity + scaled).toFixed(3))
    }
  }

  return result.map((item) => {
    const old = previous.find((p) => p.key === item.key)
    if (!item.selectedProduct || (!clearConfirmations && old?.quantity === item.quantity && old?.unit === item.unit)) {
      return item
    }
    return { ...item, selectedProduct: { retailerCode: item.selectedProduct.retailerCode, productUrl: item.selectedProduct.productUrl } }
  })
}

export function buildMultiMealGroceryItems(
  slots: { recipe: MealRecipe; servings: number }[],
  previous: GroceryItem[] = [],
  clearConfirmations = false,
): GroceryItem[] {
  const scaledIngredients: MealIngredient[] = slots.flatMap((slot) =>
    slot.recipe.ingredients.map((ingredient) => ({
      ...ingredient,
      quantity: Number((ingredient.quantity * slot.servings / slot.recipe.servings).toFixed(3)),
    })),
  )
  return buildGroceryItems(scaledIngredients, 1, 1, previous, clearConfirmations)
}
