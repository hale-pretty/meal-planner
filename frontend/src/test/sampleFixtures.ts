/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { SampleRecipe, SampleRecipeSummary } from '../api/sampleRecipes'
import { originalYield } from '../api/sampleRecipes'
import type { SampleShoppingRecipe } from '../shoppingRecipe'

const resourcesRoot = resolve(process.cwd(), '../backend/src/main/resources')

export const shoppingRecipes = (JSON.parse(
  readFileSync(resolve(resourcesRoot, 'shopping/recipes.json'), 'utf8'),
) as { recipes: SampleShoppingRecipe[] }).recipes

export const sampleRecords = shoppingRecipes.map(recipe =>
  JSON.parse(
    readFileSync(resolve(resourcesRoot, `recipes/records/${recipe.code}.json`), 'utf8'),
  ) as SampleRecipe & { country_code: string; collection: string },
)

export const sampleSummaries: SampleRecipeSummary[] = sampleRecords.map(r => ({
  code: r.id, name: r.name, nativeName: r.native_name, cuisine: r.cuisine, countryCode: r.country_code,
  collection: r.collection, region: r.region, mealTypes: r.meal_types,
  totalTimeMinutes: r.times.total.minutes, originalYield: originalYield(r.original_yield.source_value),
  sourceAuthor: r.source.author, sourceUrl: r.source.url,
})).sort((a, b) => a.name.localeCompare(b.name))
