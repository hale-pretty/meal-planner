export type BaseUnit = 'G' | 'ML' | 'EACH'

export type MealIngredient = {
  code: string
  name: string
  form: string | null
  quantity: number
  unit: string
  note?: string | null
}

export type MealRecipe = {
  code: string
  name: string
  nativeName?: string | null
  description: string
  cuisine: string
  mealType: string
  servings: number
  cookingTimeMinutes: number
  dietLabels: string[]
  sourceAuthor?: string | null
  sourceUrl?: string | null
  imageUrl?: string | null
  ingredients: MealIngredient[]
  steps: { number: number; instruction: string }[]
}

export type GenerationMode = 'sample' | 'live'
export type PlanningMode = 'single' | 'multi'
export type MealPlanSlotType = 'breakfast' | 'lunch' | 'dinner'
export type MealPlanPreferences = { days: number; mealsPerDay: number; cuisines: string[] }
export type MealPlanSlot = {
  id: string
  day: number
  mealType: MealPlanSlotType
  recipe: MealRecipe
  servings: number
}
export type MealPlanResponse = {
  generationMode: 'sample'
  message: string
  days: number
  mealsPerDay: number
  slots: { day: number; mealType: MealPlanSlotType; recipe: MealRecipe }[]
  alternatives: MealRecipe[]
}
export type MealSuggestionsResponse = {
  generationMode: GenerationMode
  message: string
  recipes: MealRecipe[]
}

export type MealPreferences = {
  dishName?: string
  cuisine: string
  mealType: string
  servings: number
  maxCookingTimeMinutes: number
  diet: string
  excludedIngredientCodes: string[]
}

export class SuggestionsError extends Error {
  readonly retryAfterSeconds: number | null
  readonly requestId?: string

  constructor(message: string, retryAfterSeconds: number | null = null, requestId?: string) {
    super(message)
    this.retryAfterSeconds = retryAfterSeconds
    this.requestId = requestId
  }
}

const VALID_UNITS = new Set(['G', 'ML', 'EACH'])
const nullableString = (value: unknown) => value === undefined || value === null || typeof value === 'string'

export function isMealRecipe(value: unknown): value is MealRecipe {
  if (typeof value !== 'object' || value === null) return false
  const recipe = value as Record<string, unknown>
  return typeof recipe.code === 'string' && typeof recipe.name === 'string'
    && nullableString(recipe.nativeName) && typeof recipe.description === 'string'
    && typeof recipe.cuisine === 'string' && typeof recipe.mealType === 'string'
    && Number.isInteger(recipe.servings) && Number.isInteger(recipe.cookingTimeMinutes)
    && Array.isArray(recipe.dietLabels) && recipe.dietLabels.every((label) => typeof label === 'string')
    && nullableString(recipe.sourceAuthor)
    && (recipe.sourceUrl === undefined || recipe.sourceUrl === null || (typeof recipe.sourceUrl === 'string' && recipe.sourceUrl.startsWith('https://')))
    && (recipe.imageUrl === undefined || recipe.imageUrl === null || (typeof recipe.imageUrl === 'string' && recipe.imageUrl.startsWith('https://')))
    && Array.isArray(recipe.ingredients) && recipe.ingredients.every((ingredient) =>
      typeof ingredient === 'object' && ingredient !== null && typeof ingredient.code === 'string'
      && typeof ingredient.name === 'string' && (ingredient.form === null || typeof ingredient.form === 'string')
      && typeof ingredient.quantity === 'number' && Number.isFinite(ingredient.quantity) && ingredient.quantity > 0
      && typeof ingredient.unit === 'string' && VALID_UNITS.has(ingredient.unit.toUpperCase())
      && nullableString(ingredient.note))
    && Array.isArray(recipe.steps) && recipe.steps.every((step) =>
      typeof step === 'object' && step !== null && Number.isInteger(step.number) && typeof step.instruction === 'string')
}

export async function fetchRecipe(code: string, signal: AbortSignal): Promise<MealRecipe | null> {
  const response = await fetch(`/api/v1/recipes/${encodeURIComponent(code)}`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
  })
  if (response.status === 404) return null
  if (!response.ok) throw new Error('Could not load recipe')
  const data: unknown = await response.json()
  if (!isMealRecipe(data) || data.code !== code) throw new Error('Unexpected recipe response')
  return data
}

export async function fetchMealSuggestions(preferences: MealPreferences, mode: GenerationMode, signal: AbortSignal): Promise<MealSuggestionsResponse> {
  const timeout = AbortSignal.timeout(35_000)
  try {
    const response = await fetch('/api/v1/meal-suggestions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...preferences, generationMode: mode }),
      signal: AbortSignal.any([signal, timeout]),
    })
    if (!response.ok) {
      const retry = Number(response.headers.get('Retry-After'))
      const messages: Record<number, string> = {
        422: 'We couldn’t create recipes that match your choices. Adjust your preferences or try again.',
        429: 'AI recipes aren’t available right now. Try again later or browse sample recipes.',
        503: 'We can’t create recipes right now. Try again or browse sample recipes.',
        504: 'Creating your recipes took too long. Try again or browse sample recipes.',
      }
      throw new SuggestionsError(messages[response.status] ?? 'We couldn’t load meal ideas. Please try again.',
        retry > 0 && Number.isFinite(retry) ? retry : null, response.headers.get('X-Request-ID') ?? undefined)
    }
    const data: unknown = await response.json()
    if (typeof data !== 'object' || data === null || !('generationMode' in data)
      || data.generationMode !== mode || !('message' in data) || typeof data.message !== 'string'
      || !('recipes' in data) || !Array.isArray(data.recipes) || !data.recipes.every(isMealRecipe)) {
      throw new SuggestionsError('We couldn’t read these recipes. Please try again.')
    }
    return data as MealSuggestionsResponse
  } catch (error) {
    if (timeout.aborted && !signal.aborted) throw new SuggestionsError('Creating your recipes took too long. Try again or browse sample recipes.')
    throw error
  }
}

export async function fetchMealPlan(
  preferences: MealPreferences & MealPlanPreferences,
  signal: AbortSignal,
): Promise<MealPlanResponse> {
  const timeout = AbortSignal.timeout(20_000)
  try {
    const response = await fetch('/api/v1/meal-plan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cuisine: preferences.cuisines.length > 0 ? 'any' : preferences.cuisine,
        cuisines: preferences.cuisines,
        servings: preferences.servings,
        maxCookingTimeMinutes: preferences.maxCookingTimeMinutes,
        diet: preferences.diet,
        excludedIngredientCodes: preferences.excludedIngredientCodes,
        days: preferences.days,
        mealsPerDay: preferences.mealsPerDay,
      }),
      signal: AbortSignal.any([signal, timeout]),
    })
    if (!response.ok) {
      throw new SuggestionsError('We couldn’t build your meal plan. Please try again.')
    }
    const data: unknown = await response.json()
    if (
      typeof data !== 'object' || data === null
      || !('message' in data) || typeof data.message !== 'string'
      || !('days' in data) || !Number.isInteger(data.days)
      || !('mealsPerDay' in data) || !Number.isInteger(data.mealsPerDay)
      || !('slots' in data) || !Array.isArray(data.slots)
      || !data.slots.every((s) =>
        typeof s === 'object' && s !== null && Number.isInteger(s.day)
        && (s.mealType === 'breakfast' || s.mealType === 'lunch' || s.mealType === 'dinner')
        && isMealRecipe(s.recipe))
      || !('alternatives' in data) || !Array.isArray(data.alternatives)
      || !data.alternatives.every(isMealRecipe)
    ) {
      throw new SuggestionsError('We couldn’t read this meal plan. Please try again.')
    }
    return data as MealPlanResponse
  } catch (error) {
    if (timeout.aborted && !signal.aborted) throw new SuggestionsError('Building your meal plan took too long. Please try again.')
    throw error
  }
}
