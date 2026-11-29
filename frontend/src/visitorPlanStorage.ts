import { isSampleShoppingRecipe, type SelectedRecipe } from './shoppingRecipe'
import { isMealRecipe, type MealPreferences } from './api/mealSuggestions'
import type { GroceryItem, GroceryStatus } from './groceries'

export const VISITOR_PLAN_STORAGE_KEY = 'meal-planner.visitor-plan'
export const VISITOR_PLAN_VERSION = 4

export type VisitorPlan = {
  preferences: MealPreferences | null
  selectedRecipe: SelectedRecipe | null
  servings: number | null
  groceries: GroceryItem[]
}

export type StorageReadResult = { plan: VisitorPlan; notice: 'unavailable' | 'invalid' | null }

export const emptyVisitorPlan: VisitorPlan = {
  preferences: null, selectedRecipe: null, servings: null, groceries: [],
}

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
    && typeof item.code === 'string' && typeof item.name === 'string' && typeof item.form === 'string'
    && ((item.quantity === null && item.unit === null && typeof item.sourceText === 'string' && typeof item.sourceRef === 'string')
      || (typeof item.quantity === 'number' && Number.isFinite(item.quantity) && item.quantity >= 0 && typeof item.unit === 'string'))
    && typeof item.key === 'string' && isStatus(item.status)
    && (item.selectedProduct === undefined || (isRecord(item.selectedProduct)
      && typeof item.selectedProduct.retailerCode === 'string'
      && (item.selectedProduct.confirmedPacks === undefined || (Number.isInteger(item.selectedProduct.confirmedPacks) && Number(item.selectedProduct.confirmedPacks) >= 1 && Number(item.selectedProduct.confirmedPacks) <= 50))
      && typeof item.selectedProduct.productUrl === 'string' && item.selectedProduct.productUrl.startsWith('https://'))))
}

export function isVisitorPlan(value: unknown): value is VisitorPlan {
  return isRecord(value) && (value.preferences === null || isPreferences(value.preferences))
    && (value.selectedRecipe === null || (isMealRecipe(value.selectedRecipe) || isSampleShoppingRecipe(value.selectedRecipe)))
    && (value.servings === null || (Number.isInteger(value.servings) && typeof value.servings === 'number' && value.servings >= 1 && value.servings <= 8))
    && isGroceries(value.groceries)
    && (value.selectedRecipe !== null || (value.servings === null && value.groceries.length === 0))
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
  return { plan: parsed.plan, notice: null }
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
