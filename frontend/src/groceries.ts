import type { ShoppingIngredient } from './shoppingRecipe'

export type GroceryStatus = 'needed' | 'have-it'
export type SelectedProduct = { retailerCode: string; productUrl: string; confirmedPacks?: number }
export type GroceryItem = ShoppingIngredient & { status: GroceryStatus; key: string; selectedProduct?: SelectedProduct }

function unitInfo(unit: string | null): { dimension: string; unit: string | null; factor: number } {
  switch ((unit ?? '').trim().toUpperCase()) {
    case 'G': case 'GRAM': case 'GRAMS': return { dimension: 'mass', unit: 'g', factor: 1 }
    case 'KG': case 'KILOGRAM': case 'KILOGRAMS': return { dimension: 'mass', unit: 'g', factor: 1000 }
    case 'ML': case 'MILLILITER': case 'MILLILITRE': return { dimension: 'volume', unit: 'ml', factor: 1 }
    case 'L': case 'LITER': case 'LITRE': return { dimension: 'volume', unit: 'ml', factor: 1000 }
    case 'EACH': case 'EA': case 'COUNT': return { dimension: 'count', unit: 'each', factor: 1 }
    default: return { dimension: `unit:${unit ?? 'unresolved'}`, unit, factor: 1 }
  }
}

export function buildGroceryItems(ingredients: ShoppingIngredient[], servings: number, originalServings: number, previous: GroceryItem[] = [], clearConfirmations = false): GroceryItem[] {
  const result: GroceryItem[] = []
  const indexes = new Map<string, number>()
  // Household measures cannot be summed into grams. Show all source amounts together
  // and confirm a single purchase per identity rather than buying each line twice.
  const groups = new Map<string, ShoppingIngredient[]>()
  for (const ingredient of ingredients) {
    const key = `${ingredient.code}\u0000${ingredient.form}`
    groups.set(key, [...(groups.get(key) ?? []), ingredient])
  }
  const inputs = [...groups.values()].flatMap(group => {
    if (group.length < 2 || group.every(i => i.quantity !== null)) return group
    return [{ ...group[0], quantity: null, unit: null, sourceRef: `combined:${group[0].code}`, sourceText: group.map(i => i.sourceText ?? `${i.quantity} ${i.unit} ${i.name}`).join(' + ') }]
  })
  const position = (item: ShoppingIngredient) => {
    const index = ingredients.indexOf(item)
    return index >= 0 ? index : ingredients.findIndex(i => i.code === item.code && i.form === item.form)
  }
  inputs.sort((a, b) => position(a) - position(b))
  for (const ingredient of inputs) {
    const info = unitInfo(ingredient.unit)
    const identity = `${ingredient.code}\u0000${ingredient.form}\u0000${info.dimension}${ingredient.quantity === null ? `:${ingredient.sourceRef}` : ''}`
    const key = identity
    const scaled = ingredient.quantity === null ? null : Number((ingredient.quantity * servings / originalServings * info.factor).toFixed(3))
    const index = indexes.get(identity)
    if (index === undefined) {
      indexes.set(identity, result.length)
      const old = previous.find((item) => item.key === key)
      result.push({ ...ingredient, quantity: scaled, unit: info.unit, key, status: old?.status ?? 'needed', ...(old?.selectedProduct ? { selectedProduct: old.selectedProduct } : {}) })
    } else {
      result[index].quantity = Number(((result[index].quantity ?? 0) + (scaled ?? 0)).toFixed(3))
    }
  }
  return result.map(item => {
    const old = previous.find(p => p.key === item.key)
    if (!item.selectedProduct || (!clearConfirmations && old?.quantity === item.quantity && old?.unit === item.unit && old?.sourceText === item.sourceText)) return item
    return { ...item, selectedProduct: { retailerCode: item.selectedProduct.retailerCode, productUrl: item.selectedProduct.productUrl } }
  })
}
