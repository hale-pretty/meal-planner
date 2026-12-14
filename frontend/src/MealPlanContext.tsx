import { createContext } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import type {
  MealPlanPreferences,
  MealPreferences,
  MealRecipe,
  MealSuggestionsResponse,
  PlanningMode,
} from './api/mealSuggestions'
import type { GroceryItem, SelectedProduct } from './groceries'
import type { StoredMealPlan } from './visitorPlanStorage'

export type MealPlanContextValue = {
  suggestions: MealSuggestionsResponse | null
  setSuggestions: Dispatch<SetStateAction<MealSuggestionsResponse | null>>
  selectedRecipe: MealRecipe | null
  setSelectedRecipe: Dispatch<SetStateAction<MealRecipe | null>>
  servings: number | null
  setServings: Dispatch<SetStateAction<number | null>>
  groceries: GroceryItem[]
  setGroceries: Dispatch<SetStateAction<GroceryItem[]>>
  setSelectedProduct: (key: string, product: SelectedProduct | null) => void
  preferences: MealPreferences | null
  setPreferences: Dispatch<SetStateAction<MealPreferences | null>>
  planningMode: PlanningMode
  setPlanningMode: Dispatch<SetStateAction<PlanningMode>>
  mealPlanPreferences: MealPlanPreferences
  setMealPlanPreferences: Dispatch<SetStateAction<MealPlanPreferences>>
  mealPlan: StoredMealPlan | null
  setMealPlan: Dispatch<SetStateAction<StoredMealPlan | null>>
  swapMealPlanSlot: (slotId: string) => void
  storageNotice: 'unavailable' | 'invalid' | null
  clearRevision: number
  clearData: () => void
  beginRequest: () => number
  isCurrentRequest: (generation: number) => boolean
}

export const MealPlanContext = createContext<MealPlanContextValue | null>(null)
