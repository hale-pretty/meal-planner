import { describe, expect, it } from 'vitest'
import { buildGroceryItems } from './groceries'
import type { MealIngredient } from './api/mealSuggestions'

const ingredients: MealIngredient[] = [
  { code: 'flour', name: 'Flour', form: '', quantity: 500, unit: 'G' },
  { code: 'flour', name: 'Flour', form: '', quantity: 500, unit: 'g' },
  { code: 'milk', name: 'Milk', form: '', quantity: 250, unit: 'ML' },
  { code: 'milk', name: 'Milk', form: '', quantity: 250, unit: 'ml' },
  { code: 'egg', name: 'Egg', form: '', quantity: 2, unit: 'EACH' },
  { code: 'milk', name: 'Milk', form: '', quantity: 10, unit: 'G' },
]

describe('buildGroceryItems', () => {
  it('combines matching base units and preserves first-seen order', () => {
    const result = buildGroceryItems(ingredients, 2, 2)
    expect(result.map(({ code, unit, quantity }) => [code, unit, quantity])).toEqual([
      ['flour', 'g', 1000], ['milk', 'ml', 500], ['egg', 'each', 2], ['milk', 'g', 10],
    ])
  })

  it('scales for servings and keeps statuses for matching entries', () => {
    const prior = buildGroceryItems(ingredients, 2, 2)
    prior[0].status = 'have-it'
    const result = buildGroceryItems(ingredients, 4, 2, prior)
    expect(result[0].quantity).toBe(2000)
    expect(result[0].status).toBe('have-it')
    expect(result[1].quantity).toBe(1000)
  })

  it('invalidates manual loose-pack confirmations when scaled quantities change', () => {
    const items = buildGroceryItems([{ code: 'onion-fresh', name: 'Onion', form: 'Brown', quantity: 200, unit: 'G' }], 2, 2)
    items[0].selectedProduct = { retailerCode: 'tesco', productUrl: 'https://www.tesco.ie/onion', confirmedPacks: 2 }
    expect(buildGroceryItems(items, 2, 2, items)[0].selectedProduct?.confirmedPacks).toBe(2)
    expect(buildGroceryItems(items, 4, 2, items, true)[0].selectedProduct?.confirmedPacks).toBeUndefined()
  })
})
