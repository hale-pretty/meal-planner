import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchSampleRecipe, isSampleRecipe, isSampleRecipeSummary } from './sampleRecipes'
import { fetchMealSuggestions } from './mealSuggestions'
import { sampleRecords, sampleSummaries } from '../test/sampleFixtures'

afterEach(() => vi.unstubAllGlobals())

describe('sample library response validation', () => {
  it('accepts every checked-in active source record and nullable original facts', () => {
    expect(sampleRecords).toHaveLength(7)
    expect(sampleRecords.every(isSampleRecipe)).toBe(true)
    expect(sampleSummaries.every(isSampleRecipeSummary)).toBe(true)
    expect(isSampleRecipeSummary({ ...sampleSummaries[0], totalTimeMinutes: null, originalYield: 'Yield not stated' })).toBe(true)
  })

  it('rejects unsafe attribution links, malformed steps and mismatched detail identities', async () => {
    expect(isSampleRecipeSummary({ ...sampleSummaries[0], sourceUrl: 'javascript:alert(1)' })).toBe(false)
    expect(isSampleRecipe({ ...sampleRecords[0], instructions: [{ number: 8, text: 'wrong order' }] })).toBe(false)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(sampleRecords[0]))))
    await expect(fetchSampleRecipe('wrong-id', new AbortController().signal)).rejects.toThrow('couldn’t read')
  })

  it('reads curated samples from the existing sample-mode action and rejects them in live mode', async () => {
    const body = { generationMode: 'sample', recipes: [], sampleRecipes: sampleSummaries, message: 'Browse samples.' }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(JSON.stringify(body)))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...body, generationMode: 'live' }))))
    const preferences = { cuisine: 'any', mealType: 'dinner', servings: 2, maxCookingTimeMinutes: 30, diet: 'none', excludedIngredientCodes: [] }
    expect((await fetchMealSuggestions(preferences, 'sample', new AbortController().signal)).sampleRecipes).toHaveLength(7)
    await expect(fetchMealSuggestions(preferences, 'live', new AbortController().signal)).rejects.toThrow('couldn’t read')
  })
})
