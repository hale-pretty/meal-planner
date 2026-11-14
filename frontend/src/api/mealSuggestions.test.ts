import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchMealSuggestions, SuggestionsError } from './mealSuggestions'

const preferences = { cuisine: 'any', mealType: 'dinner', servings: 2, maxCookingTimeMinutes: 30, diet: 'none', excludedIngredientCodes: [] }
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('suggestion requests', () => {
  it('aborts after 35 seconds and returns a recoverable timeout', async () => {
    vi.useFakeTimers()
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((milliseconds) => {
      const controller = new AbortController()
      setTimeout(() => controller.abort(new DOMException('Timeout', 'TimeoutError')), milliseconds)
      return controller.signal
    })
    vi.stubGlobal('fetch', vi.fn((_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(init.signal.reason))
    })))
    const request = fetchMealSuggestions(preferences, 'live', new AbortController().signal)
    const failure = expect(request).rejects.toThrow('took too long')
    await vi.advanceTimersByTimeAsync(35_000)
    await failure
    expect(AbortSignal.timeout).toHaveBeenCalledWith(35_000)
  })

  it('rejects a mismatched generation mode and malformed recipe fields', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ generationMode: 'sample', message: 'Wrong mode', recipes: [] })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ generationMode: 'live', message: 'Bad recipe', recipes: [{ code: 'only-one-field' }] })))
    vi.stubGlobal('fetch', fetch)
    await expect(fetchMealSuggestions(preferences, 'live', new AbortController().signal)).rejects.toBeInstanceOf(SuggestionsError)
    await expect(fetchMealSuggestions(preferences, 'live', new AbortController().signal)).rejects.toBeInstanceOf(SuggestionsError)
  })
})
