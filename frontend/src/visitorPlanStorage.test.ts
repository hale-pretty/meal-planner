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

  it.each([2, 3])('migrates version %i plans while preserving checklist items', (version) => {
    const legacyPlan = {
      ...emptyVisitorPlan,
      selectedRecipe: { code: 'soup', name: 'Soup', description: 'Warm soup.', cuisine: 'irish', mealType: 'dinner', servings: 2, cookingTimeMinutes: 20, dietLabels: [], ingredients: [], steps: [] },
      servings: 2,
      groceries: [{ code: 'potato', name: 'Potato', form: 'Fresh', quantity: 1000, unit: 'g', key: 'potato-key', status: 'have-it' }],
    }
    window.localStorage.setItem(VISITOR_PLAN_STORAGE_KEY, JSON.stringify({ version, plan: legacyPlan }))
    expect(readVisitorPlan().plan.groceries).toEqual(legacyPlan.groceries)
    expect(JSON.parse(window.localStorage.getItem(VISITOR_PLAN_STORAGE_KEY) ?? '{}').version).toBe(VISITOR_PLAN_VERSION)
  })

  it.each(['{bad json', JSON.stringify({ version: 0, plan: emptyVisitorPlan }), JSON.stringify({ version: 1, plan: { groceries: 'not a list' } })])(
    'rejects malformed or obsolete saved data', (value) => {
      window.localStorage.setItem(VISITOR_PLAN_STORAGE_KEY, value)
      expect(readVisitorPlan()).toEqual({ plan: emptyVisitorPlan, notice: 'invalid' })
      expect(window.localStorage.getItem(VISITOR_PLAN_STORAGE_KEY)).toBeNull()
    },
  )

  it('migrates old owned and purchased statuses to Have it without losing checklist progress', () => {
    const legacyPlan = {
      ...emptyVisitorPlan,
      selectedRecipe: { code: 'soup', name: 'Soup', description: 'Warm soup.', cuisine: 'irish', mealType: 'dinner', servings: 2, cookingTimeMinutes: 20, dietLabels: [], ingredients: [], steps: [] },
      servings: 2,
      groceries: [
        { code: 'potato', name: 'Potato', form: 'Fresh', quantity: 1000, unit: 'g', key: 'potato', status: 'owned' },
        { code: 'salt', name: 'Salt', form: '', quantity: 1, unit: 'each', key: 'salt', status: 'purchased' },
      ],
    }
    window.localStorage.setItem(VISITOR_PLAN_STORAGE_KEY, JSON.stringify({ version: 1, plan: legacyPlan }))
    expect(readVisitorPlan().plan.groceries.map((item) => item.status)).toEqual(['have-it', 'have-it'])
    expect(JSON.parse(window.localStorage.getItem(VISITOR_PLAN_STORAGE_KEY) ?? '{}').version).toBe(VISITOR_PLAN_VERSION)
  })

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
