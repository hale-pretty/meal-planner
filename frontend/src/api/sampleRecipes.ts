import { isSampleShoppingRecipe, type SampleShoppingRecipe } from '../shoppingRecipe'
export type SampleRecipeSummary = {
  code: string; name: string; nativeName: string | null; cuisine: string
  countryCode: string; collection: string; region: string | null; mealTypes: string[]
  totalTimeMinutes: number | null; originalYield: string; sourceAuthor: string; sourceUrl: string
}
export type SampleIngredient = {
  id: string; source_text: string; preparation: string | null; optional: boolean; produced_by: string | null
}
export type SampleIngredientGroup = { id: string; name: string; choice_set: string | null; ingredients: SampleIngredient[] }
export type SampleStep = { number: number; text: string }
export type SampleRecipe = {
  id: string; name: string; native_name: string | null; cuisine: string; region: string | null
  meal_types: string[]; original_yield: { source_value: string[] | string | number | null }
  times: {
    preparation: { minutes: number | null }; cooking: { minutes: number | null }; total: { minutes: number | null }
    resting_marinating: { source_note: string }
  }
  source: { url: string; author: string; title: string; license_url: string | null; attribution: string }
  ingredient_groups: SampleIngredientGroup[]; instructions: SampleStep[]; equipment: string[]
  components: {
    id: string; name: string; original_yield: string[] | string | number | null
    source_url: string; ingredient_groups: SampleIngredientGroup[]; instructions: SampleStep[]; notes: string[]
  }[]
  review: { human_status: string; cooking_tested: boolean; unresolved_questions: string[] }
}

const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const nullableText = (v: unknown) => v === null || typeof v === 'string'
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(s => typeof s === 'string')
const time = (v: unknown) => v === null || (typeof v === 'number' && Number.isInteger(v) && v >= 0)
const https = (v: unknown): v is string => typeof v === 'string' && /^https:\/\/[^\s]+$/.test(v)
const yieldValue = (v: unknown) => v === null || typeof v === 'string' || typeof v === 'number' || strings(v)

export function originalYield(value: string[] | string | number | null): string {
  return value === null ? 'Yield not stated' : Array.isArray(value) ? value.at(-1) ?? 'Yield not stated' : String(value)
}

export function isSampleRecipeSummary(value: unknown): value is SampleRecipeSummary {
  return record(value) && typeof value.code === 'string' && typeof value.name === 'string'
    && nullableText(value.nativeName) && typeof value.cuisine === 'string' && typeof value.countryCode === 'string'
    && typeof value.collection === 'string' && nullableText(value.region) && strings(value.mealTypes)
    && time(value.totalTimeMinutes) && typeof value.originalYield === 'string'
    && typeof value.sourceAuthor === 'string' && https(value.sourceUrl)
}

function groups(v: unknown): boolean {
  return Array.isArray(v) && v.every(g => record(g) && typeof g.id === 'string' && typeof g.name === 'string'
    && nullableText(g.choice_set) && Array.isArray(g.ingredients) && g.ingredients.every(i => record(i)
      && typeof i.id === 'string' && typeof i.source_text === 'string' && nullableText(i.preparation)
      && typeof i.optional === 'boolean' && nullableText(i.produced_by)))
}
function steps(v: unknown): boolean {
  return Array.isArray(v) && v.length > 0 && v.every((s, i) => record(s) && s.number === i + 1 && typeof s.text === 'string')
}
export function isSampleRecipe(v: unknown): v is SampleRecipe {
  return record(v) && typeof v.id === 'string' && typeof v.name === 'string' && nullableText(v.native_name)
    && typeof v.cuisine === 'string' && nullableText(v.region) && strings(v.meal_types)
    && record(v.original_yield) && yieldValue(v.original_yield.source_value)
    && record(v.times) && ['preparation', 'cooking', 'total'].every(k => record(v.times) && record(v.times[k]) && time(v.times[k].minutes))
    && record(v.times.resting_marinating) && typeof v.times.resting_marinating.source_note === 'string'
    && record(v.source) && https(v.source.url) && typeof v.source.author === 'string' && typeof v.source.title === 'string'
    && (v.source.license_url === null || https(v.source.license_url)) && typeof v.source.attribution === 'string'
    && groups(v.ingredient_groups) && steps(v.instructions) && strings(v.equipment)
    && Array.isArray(v.components) && v.components.every(c => record(c) && typeof c.id === 'string' && typeof c.name === 'string'
      && yieldValue(c.original_yield) && https(c.source_url) && groups(c.ingredient_groups) && steps(c.instructions) && strings(c.notes))
    && record(v.review) && typeof v.review.human_status === 'string' && typeof v.review.cooking_tested === 'boolean'
    && strings(v.review.unresolved_questions)
}

async function request(path: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(path, { signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]) })
  if (response.status === 404) throw new Error('This sample recipe could not be found.')
  if (!response.ok) throw new Error('We couldn’t load sample recipes. Please try again.')
  return response.json()
}
export async function fetchSampleRecipes(signal: AbortSignal): Promise<SampleRecipeSummary[]> {
  const data = await request('/api/v1/sample-recipes', signal)
  if (!Array.isArray(data) || !data.every(isSampleRecipeSummary)) throw new Error('We couldn’t read these sample recipes. Please try again.')
  return data
}
export async function fetchSampleRecipe(code: string, signal: AbortSignal): Promise<SampleRecipe> {
  const data = await request(`/api/v1/sample-recipes/${encodeURIComponent(code)}`, signal)
  if (!isSampleRecipe(data) || data.id !== code) throw new Error('We couldn’t read this sample recipe. Please try again.')
  return data
}

export async function fetchSampleShoppingRecipe(code: string, signal: AbortSignal): Promise<SampleShoppingRecipe> {
  const data = await request(`/api/v1/sample-recipes/${encodeURIComponent(code)}/shopping`, signal)
  if (!isSampleShoppingRecipe(data) || data.code !== code) throw new Error('We couldn’t read the shopping quantities. Please try again.')
  return data
}
