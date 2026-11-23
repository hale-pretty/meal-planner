import { isSampleRecipeSummary, type SampleRecipeSummary } from './sampleRecipes'

export type MealIngredient = { code: string; name: string; form: string; quantity: number; unit: string }
export type MealRecipe = {
  code: string; name: string; description: string; cuisine: string; mealType: string
  servings: number; cookingTimeMinutes: number; dietLabels: string[]
  ingredients: MealIngredient[]; steps: { number: number; instruction: string }[]
}
export type GenerationMode = 'sample' | 'live'
export type MealSuggestionsResponse = { generationMode: GenerationMode; message: string; recipes: MealRecipe[]; sampleRecipes?: SampleRecipeSummary[] }
export type MealPreferences = {
  dishName?: string
  cuisine: string; mealType: string; servings: number; maxCookingTimeMinutes: number
  diet: string; excludedIngredientCodes: string[]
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

export function isMealRecipe(value: unknown): value is MealRecipe {
  if (typeof value !== 'object' || value === null) return false
  const recipe = value as Record<string, unknown>
  return typeof recipe.code === 'string' && typeof recipe.name === 'string' && typeof recipe.description === 'string'
    && typeof recipe.cuisine === 'string' && typeof recipe.mealType === 'string'
    && Number.isInteger(recipe.servings) && Number.isInteger(recipe.cookingTimeMinutes)
    && Array.isArray(recipe.dietLabels) && recipe.dietLabels.every((label) => typeof label === 'string')
    && Array.isArray(recipe.ingredients) && recipe.ingredients.every((ingredient) =>
      typeof ingredient === 'object' && ingredient !== null && typeof ingredient.code === 'string'
      && typeof ingredient.name === 'string' && typeof ingredient.form === 'string'
      && typeof ingredient.quantity === 'number' && Number.isFinite(ingredient.quantity) && ingredient.quantity > 0
      && typeof ingredient.unit === 'string')
    && Array.isArray(recipe.steps) && recipe.steps.every((step) =>
      typeof step === 'object' && step !== null && Number.isInteger(step.number) && typeof step.instruction === 'string')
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
      || !('recipes' in data) || !Array.isArray(data.recipes) || !data.recipes.every(isMealRecipe)
      || ('sampleRecipes' in data && (mode !== 'sample' || !Array.isArray(data.sampleRecipes) || !data.sampleRecipes.every(isSampleRecipeSummary)))) {
      throw new SuggestionsError('We couldn’t read these recipes. Please try again.')
    }
    return data as MealSuggestionsResponse
  } catch (error) {
    if (timeout.aborted && !signal.aborted) throw new SuggestionsError('Creating your recipes took too long. Try again or browse sample recipes.')
    throw error
  }
}
