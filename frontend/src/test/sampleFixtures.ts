/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { SampleRecipe, SampleRecipeSummary } from '../api/sampleRecipes'
import { originalYield } from '../api/sampleRecipes'

const root = resolve(process.cwd(), '../data/recipes')
const manifest = JSON.parse(readFileSync(resolve(root, 'manifest.json'), 'utf8')) as { recipes: { path: string }[] }
export const sampleRecords = manifest.recipes.map(entry => JSON.parse(readFileSync(resolve(root, entry.path), 'utf8')) as SampleRecipe & { country_code: string; collection: string })
export const sampleSummaries: SampleRecipeSummary[] = sampleRecords.map(r => ({
  code: r.id, name: r.name, nativeName: r.native_name, cuisine: r.cuisine, countryCode: r.country_code,
  collection: r.collection, region: r.region, mealTypes: r.meal_types,
  totalTimeMinutes: r.times.total.minutes, originalYield: originalYield(r.original_yield.source_value),
  sourceAuthor: r.source.author, sourceUrl: r.source.url,
})).sort((a, b) => a.name.localeCompare(b.name))

export const shoppingRecipes = JSON.parse(readFileSync(resolve(root, '../shopping/recipes.json'), 'utf8')).recipes
  .filter((r: { status: string }) => r.status === 'active').map((r: { shopping: unknown }) => r.shopping) as import('../shoppingRecipe').SampleShoppingRecipe[]
