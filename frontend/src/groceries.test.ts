import { describe, expect, it } from 'vitest'
import { buildGroceryItems, buildMultiMealGroceryItems } from './groceries'
import type { MealIngredient, MealRecipe } from './api/mealSuggestions'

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

  it('merges and scales shared ingredients across multiple meal slots', () => {
    const baseRecipe: Omit<MealRecipe, 'code' | 'name' | 'ingredients'> = {
      description: 'Test',
      cuisine: 'italian',
      mealType: 'dinner',
      servings: 2,
      cookingTimeMinutes: 20,
      dietLabels: [],
      steps: [{ number: 1, instruction: 'Cook' }],
    }
    const r1: MealRecipe = {
      ...baseRecipe,
      code: 'r1',
      name: 'R1',
      ingredients: [
        { code: 'garlic', name: 'Garlic', form: 'fresh', quantity: 10, unit: 'G' },
        { code: 'tomato', name: 'Tomato', form: 'fresh', quantity: 200, unit: 'G' },
      ],
    }
    const r2: MealRecipe = {
      ...baseRecipe,
      code: 'r2',
      name: 'R2',
      servings: 4,
      ingredients: [
        { code: 'garlic', name: 'Garlic', form: 'fresh', quantity: 20, unit: 'G' },
      ],
    }
    const result = buildMultiMealGroceryItems([
      { recipe: r1, servings: 4 }, // garlic: 20g, tomato: 400g
      { recipe: r2, servings: 2 }, // garlic: 10g
    ])
    expect(result.map(({ code, unit, quantity }) => [code, unit, quantity])).toEqual([
      ['garlic', 'g', 30],
      ['tomato', 'g', 400],
    ])
  })
})
