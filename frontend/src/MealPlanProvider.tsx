import type { SelectedRecipe } from './shoppingRecipe'
import { useRef, useState } from 'react'
import type { Dispatch, ReactNode, SetStateAction } from 'react'
import { MealPlanContext } from './MealPlanContext'
import type { MealSuggestionsResponse, MealPreferences } from './api/mealSuggestions'
import type { GroceryItem, SelectedProduct } from './groceries'
import { clearStoredVisitorPlan, emptyVisitorPlan, readVisitorPlan, writeVisitorPlan } from './visitorPlanStorage'
import type { VisitorPlan } from './visitorPlanStorage'

export function MealPlanProvider({ children }: { children: ReactNode }) {
  const [initial] = useState(readVisitorPlan)
  const [suggestions, setSuggestions] = useState<MealSuggestionsResponse | null>(null)
  const [plan, setPlan] = useState<VisitorPlan>(initial.plan)
  const planRef = useRef(plan)
  const [storageNotice, setStorageNotice] = useState(initial.notice)
  const [clearRevision, setClearRevision] = useState(0)
  const requestGenerationRef = useRef(0)

  const updatePlan = <K extends keyof VisitorPlan>(key: K, value: SetStateAction<VisitorPlan[K]>) => {
    const previous = planRef.current
    const nextValue = typeof value === 'function'
      ? (value as (current: VisitorPlan[K]) => VisitorPlan[K])(previous[key])
      : value
    const next = { ...previous, [key]: nextValue }
    planRef.current = next
    setPlan(next)
    if (!writeVisitorPlan(next)) setStorageNotice('unavailable')
    else setStorageNotice((current) => current === 'unavailable' ? null : current)
  }
  const setSelectedRecipe: Dispatch<SetStateAction<SelectedRecipe | null>> = (value) => updatePlan('selectedRecipe', value)
  const setServings: Dispatch<SetStateAction<number | null>> = (value) => updatePlan('servings', value)
  const setGroceries: Dispatch<SetStateAction<GroceryItem[]>> = (value) => updatePlan('groceries', value)
  const setSelectedProduct = (key: string, product: SelectedProduct | null) => setGroceries((items) => items.map((item) => {
    if (item.key !== key) return item
    const { selectedProduct: _selectedProduct, ...rest } = item
    return product ? { ...rest, selectedProduct: product } : rest
  }))
  const setPreferences: Dispatch<SetStateAction<MealPreferences | null>> = (value) => updatePlan('preferences', value)

  const beginRequest = () => requestGenerationRef.current
  const isCurrentRequest = (generation: number) => requestGenerationRef.current === generation
  const clearData = () => {
    requestGenerationRef.current += 1
    const cleared = clearStoredVisitorPlan()
    planRef.current = emptyVisitorPlan
    setPlan(emptyVisitorPlan)
    setStorageNotice(cleared ? null : 'unavailable')
    setSuggestions(null)
    setClearRevision((revision) => revision + 1)
  }

  return <MealPlanContext.Provider value={{
    suggestions, setSuggestions, selectedRecipe: plan.selectedRecipe, setSelectedRecipe,
    servings: plan.servings, setServings, groceries: plan.groceries, setGroceries, setSelectedProduct,
    preferences: plan.preferences, setPreferences, storageNotice, clearRevision, clearData,
    beginRequest, isCurrentRequest,
  }}>{children}</MealPlanContext.Provider>
}
