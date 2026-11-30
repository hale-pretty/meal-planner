/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { MealRecipe } from '../api/mealSuggestions'

const resourcesRoot = resolve(process.cwd(), '../backend/src/main/resources')

type RawIngredient = { code: string; name: string; form: string | null; unit: string; vegetarian: boolean; vegan: boolean }
type RawSeedRecipe = {
  code: string
  name: string
  nativeName: string | null
  description: string
  cuisine: string
  mealTypes: string[]
  servings: number
  cookingTimeMinutes: number
  sourceAuthor: string | null
  sourceUrl: string | null
  imageUrl?: string | null
  ingredients: { code: string; quantity: number; unit: string; note: string | null }[]
  steps: { number: number; instruction: string }[]
}

const policies = new Map(
  ((JSON.parse(readFileSync(resolve(resourcesRoot, 'catalog/ingredients.json'), 'utf8')) as { ingredients: RawIngredient[] }).ingredients)
    .map(i => [i.code, i]),
)

const rawRecipes = (JSON.parse(
  readFileSync(resolve(resourcesRoot, 'recipes/recipes.json'), 'utf8'),
) as { recipes: RawSeedRecipe[] }).recipes

export const unifiedRecipes: MealRecipe[] = rawRecipes.map(r => {
  const vegetarian = r.ingredients.every(i => policies.get(i.code)?.vegetarian)
  const vegan = r.ingredients.every(i => policies.get(i.code)?.vegan)
  const dietLabels = [...(vegetarian ? ['vegetarian'] : []), ...(vegan ? ['vegan'] : [])]
  return {
    code: r.code,
    name: r.name,
    nativeName: r.nativeName,
    description: r.description,
    cuisine: r.cuisine,
    mealType: r.mealTypes[0],
    servings: r.servings,
    cookingTimeMinutes: r.cookingTimeMinutes,
    dietLabels,
    sourceAuthor: r.sourceAuthor,
    sourceUrl: r.sourceUrl,
    imageUrl: r.imageUrl ?? null,
    ingredients: r.ingredients.map(i => {
      const p = policies.get(i.code)!
      return { code: i.code, name: p.name, form: p.form, quantity: i.quantity, unit: i.unit, note: i.note }
    }),
    steps: r.steps,
  }
})
