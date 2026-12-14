import {
  isMealRecipe,
  type MealPlanPreferences,
  type MealPlanSlot,
  type MealPreferences,
  type MealRecipe,
  type PlanningMode,
} from './api/mealSuggestions'
import type { GroceryItem, GroceryStatus } from './groceries'

export const VISITOR_PLAN_STORAGE_KEY = 'meal-planner.visitor-plan'
export const VISITOR_PLAN_VERSION = 7

export type StoredMealPlan = {
  days: number
  mealsPerDay: number
  message: string
  slots: MealPlanSlot[]
  alternatives: MealRecipe[]
}

export type VisitorPlan = {
  preferences: MealPreferences | null
  selectedRecipe: MealRecipe | null
  servings: number | null
  groceries: GroceryItem[]
  planningMode: PlanningMode
  mealPlanPreferences: MealPlanPreferences
  mealPlan: StoredMealPlan | null
}

export type StorageReadResult = { plan: VisitorPlan; notice: 'unavailable' | 'invalid' | null }

export const defaultMealPlanPreferences: MealPlanPreferences = { days: 3, mealsPerDay: 2, cuisines: [] }

export const emptyVisitorPlan: VisitorPlan = {
  preferences: null,
  selectedRecipe: null,
  servings: null,
  groceries: [],
  planningMode: 'single',
  mealPlanPreferences: defaultMealPlanPreferences,
  mealPlan: null,
}

const VALID_GROCERY_UNITS = new Set(['g', 'ml', 'each'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPreferences(value: unknown): value is MealPreferences {
  return isRecord(value) && (value.dishName === undefined || (typeof value.dishName === 'string' && value.dishName.length <= 120))
    && typeof value.cuisine === 'string' && typeof value.mealType === 'string'
    && Number.isInteger(value.servings) && typeof value.servings === 'number'
    && Number.isInteger(value.maxCookingTimeMinutes) && typeof value.maxCookingTimeMinutes === 'number'
    && typeof value.diet === 'string' && Array.isArray(value.excludedIngredientCodes)
    && value.excludedIngredientCodes.every((code) => typeof code === 'string')
}

function isStatus(value: unknown): value is GroceryStatus {
  return value === 'needed' || value === 'have-it'
}

function isGroceries(value: unknown): value is GroceryItem[] {
  return Array.isArray(value) && value.every((item) => isRecord(item)
    && typeof item.code === 'string' && typeof item.name === 'string' && (item.form === null || typeof item.form === 'string')
    && typeof item.quantity === 'number' && Number.isFinite(item.quantity) && item.quantity > 0
    && typeof item.unit === 'string' && VALID_GROCERY_UNITS.has(item.unit.toLowerCase())
    && typeof item.key === 'string' && isStatus(item.status)
    && (item.selectedProduct === undefined || (isRecord(item.selectedProduct)
      && typeof item.selectedProduct.retailerCode === 'string'
      && (item.selectedProduct.confirmedPacks === undefined || (Number.isInteger(item.selectedProduct.confirmedPacks) && Number(item.selectedProduct.confirmedPacks) >= 1 && Number(item.selectedProduct.confirmedPacks) <= 50))
      && typeof item.selectedProduct.productUrl === 'string' && item.selectedProduct.productUrl.startsWith('https://'))))
}

function isMealPlanPreferences(value: unknown): value is MealPlanPreferences {
  return isRecord(value)
    && Number.isInteger(value.days) && typeof value.days === 'number' && value.days >= 1 && value.days <= 7
    && Number.isInteger(value.mealsPerDay) && typeof value.mealsPerDay === 'number' && value.mealsPerDay >= 1 && value.mealsPerDay <= 3
    && (value.cuisines === undefined || (Array.isArray(value.cuisines) && value.cuisines.every((c) => typeof c === 'string')))
}

function isMealPlanSlot(value: unknown): value is MealPlanSlot {
  return isRecord(value)
    && typeof value.id === 'string' && value.id.length > 0
    && Number.isInteger(value.day) && typeof value.day === 'number' && value.day >= 1 && value.day <= 7
    && (value.mealType === 'breakfast' || value.mealType === 'lunch' || value.mealType === 'dinner')
    && isMealRecipe(value.recipe)
    && Number.isInteger(value.servings) && typeof value.servings === 'number' && value.servings >= 1 && value.servings <= 8
}

function isStoredMealPlan(value: unknown): value is StoredMealPlan {
  return isRecord(value)
    && Number.isInteger(value.days) && typeof value.days === 'number' && value.days >= 1 && value.days <= 7
    && Number.isInteger(value.mealsPerDay) && typeof value.mealsPerDay === 'number' && value.mealsPerDay >= 1 && value.mealsPerDay <= 3
    && typeof value.message === 'string'
    && Array.isArray(value.slots) && value.slots.every(isMealPlanSlot)
    && Array.isArray(value.alternatives) && value.alternatives.every(isMealRecipe)
}

export function isVisitorPlan(value: unknown): value is VisitorPlan {
  if (!isRecord(value)) return false
  const hasValidMode = value.planningMode === undefined || value.planningMode === 'single' || value.planningMode === 'multi'
  const hasValidPlanPrefs = value.mealPlanPreferences === undefined || isMealPlanPreferences(value.mealPlanPreferences)
  const hasValidMealPlan = value.mealPlan === undefined || value.mealPlan === null || isStoredMealPlan(value.mealPlan)
  return (value.preferences === null || isPreferences(value.preferences))
    && (value.selectedRecipe === null || isMealRecipe(value.selectedRecipe))
    && (value.servings === null || (Number.isInteger(value.servings) && typeof value.servings === 'number' && value.servings >= 1 && value.servings <= 8))
    && isGroceries(value.groceries)
    && hasValidMode
    && hasValidPlanPrefs
    && hasValidMealPlan
    && (value.selectedRecipe !== null || value.mealPlan !== undefined && value.mealPlan !== null || (value.servings === null && value.groceries.length === 0))
}

export function readVisitorPlan(): StorageReadResult {
  let serialized: string | null
  try {
    serialized = window.localStorage.getItem(VISITOR_PLAN_STORAGE_KEY)
  } catch {
    return { plan: emptyVisitorPlan, notice: 'unavailable' }
  }
  if (serialized === null) return { plan: emptyVisitorPlan, notice: null }
  let parsed: unknown
  try { parsed = JSON.parse(serialized) } catch { parsed = null }
  if (!isRecord(parsed) || parsed.version !== VISITOR_PLAN_VERSION || !isVisitorPlan(parsed.plan)) {
    try { window.localStorage.removeItem(VISITOR_PLAN_STORAGE_KEY) } catch { /* Keep the app usable if cleanup is blocked. */ }
    return { plan: emptyVisitorPlan, notice: 'invalid' }
  }
  return {
    plan: {
      ...emptyVisitorPlan,
      ...parsed.plan,
      mealPlanPreferences: {
        ...defaultMealPlanPreferences,
        ...parsed.plan.mealPlanPreferences,
      },
    },
    notice: null,
  }
}

export function writeVisitorPlan(plan: VisitorPlan): boolean {
  try {
    window.localStorage.setItem(VISITOR_PLAN_STORAGE_KEY, JSON.stringify({ version: VISITOR_PLAN_VERSION, plan }))
    return true
  } catch {
    return false
  }
}

export function clearStoredVisitorPlan(): boolean {
  try {
    window.localStorage.removeItem(VISITOR_PLAN_STORAGE_KEY)
    return true
  } catch {
    return false
  }
}
