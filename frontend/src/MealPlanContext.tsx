import type { SelectedRecipe } from './shoppingRecipe'
import { createContext } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import type { MealSuggestionsResponse } from './api/mealSuggestions'
import type { GroceryItem, SelectedProduct } from './groceries'
import type { MealPreferences } from './api/mealSuggestions'

export type MealPlanContextValue = {
  suggestions: MealSuggestionsResponse | null
  setSuggestions: Dispatch<SetStateAction<MealSuggestionsResponse | null>>
  selectedRecipe: SelectedRecipe | null
  setSelectedRecipe: Dispatch<SetStateAction<SelectedRecipe | null>>
  servings: number | null
  setServings: Dispatch<SetStateAction<number | null>>
  groceries: GroceryItem[]
  setGroceries: Dispatch<SetStateAction<GroceryItem[]>>
  setSelectedProduct: (key: string, product: SelectedProduct | null) => void
  preferences: MealPreferences | null
  setPreferences: Dispatch<SetStateAction<MealPreferences | null>>
  storageNotice: 'unavailable' | 'invalid' | null
  clearRevision: number
  clearData: () => void
  beginRequest: () => number
  isCurrentRequest: (generation: number) => boolean
}

export const MealPlanContext = createContext<MealPlanContextValue | null>(null)

