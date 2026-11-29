import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearStoredVisitorPlan, emptyVisitorPlan, readVisitorPlan, VISITOR_PLAN_STORAGE_KEY, VISITOR_PLAN_VERSION, writeVisitorPlan } from './visitorPlanStorage'

beforeEach(() => {
  window.localStorage.clear()
  vi.restoreAllMocks()
})

describe('visitor plan storage', () => {
  it('round trips a versioned plan', () => {
    const plan = { ...emptyVisitorPlan, preferences: { cuisine: 'irish', mealType: 'dinner', servings: 4, maxCookingTimeMinutes: 30, diet: 'none', excludedIngredientCodes: ['tomato'] }, selectedRecipe: { code: 'rice-bowl', name: 'Rice bowl', description: 'Simple meal.', cuisine: 'irish', mealType: 'dinner', servings: 2, cookingTimeMinutes: 20, dietLabels: [], ingredients: [], steps: [] }, servings: 4, groceries: [{ code: 'rice', name: 'Rice', form: 'Dry', quantity: 500, unit: 'g', key: 'rice-key', status: 'needed' as const, selectedProduct: { retailerCode: 'tesco', productUrl: 'https://www.tesco.ie/rice' } }] }
    expect(writeVisitorPlan(plan)).toBe(true)
    const stored = JSON.parse(window.localStorage.getItem(VISITOR_PLAN_STORAGE_KEY) ?? '{}')
    expect(stored.version).toBe(VISITOR_PLAN_VERSION)
    expect(readVisitorPlan()).toEqual({ plan, notice: null })
  })

  it.each(['{bad json', JSON.stringify({ version: 0, plan: emptyVisitorPlan }), JSON.stringify({ version: 1, plan: { groceries: 'not a list' } })])(
    'rejects malformed or obsolete saved data', (value) => {
      window.localStorage.setItem(VISITOR_PLAN_STORAGE_KEY, value)
      expect(readVisitorPlan()).toEqual({ plan: emptyVisitorPlan, notice: 'invalid' })
      expect(window.localStorage.getItem(VISITOR_PLAN_STORAGE_KEY)).toBeNull()
    },
  )

  it('keeps the app usable when storage reads or writes are blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    expect(readVisitorPlan()).toEqual({ plan: emptyVisitorPlan, notice: 'unavailable' })
    vi.restoreAllMocks()
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    expect(writeVisitorPlan(emptyVisitorPlan)).toBe(false)
    vi.restoreAllMocks()
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('blocked') })
    expect(clearStoredVisitorPlan()).toBe(false)
  })
})
