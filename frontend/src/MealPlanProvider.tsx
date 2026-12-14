import { useRef, useState } from 'react'
import type { Dispatch, ReactNode, SetStateAction } from 'react'
import { MealPlanContext } from './MealPlanContext'
import type {
  MealPlanPreferences,
  MealPreferences,
  MealRecipe,
  MealSuggestionsResponse,
  PlanningMode,
} from './api/mealSuggestions'
import type { GroceryItem, SelectedProduct } from './groceries'
import { clearStoredVisitorPlan, emptyVisitorPlan, readVisitorPlan, writeVisitorPlan } from './visitorPlanStorage'
import type { StoredMealPlan, VisitorPlan } from './visitorPlanStorage'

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
  const setSelectedRecipe: Dispatch<SetStateAction<MealRecipe | null>> = (value) => updatePlan('selectedRecipe', value)
  const setServings: Dispatch<SetStateAction<number | null>> = (value) => updatePlan('servings', value)
  const setGroceries: Dispatch<SetStateAction<GroceryItem[]>> = (value) => updatePlan('groceries', value)
  const setSelectedProduct = (key: string, product: SelectedProduct | null) => setGroceries((items) => items.map((item) => {
    if (item.key !== key) return item
    const { selectedProduct: _selectedProduct, ...rest } = item
    return product ? { ...rest, selectedProduct: product } : rest
  }))
  const setPreferences: Dispatch<SetStateAction<MealPreferences | null>> = (value) => updatePlan('preferences', value)
  const setPlanningMode: Dispatch<SetStateAction<PlanningMode>> = (value) => updatePlan('planningMode', value)
  const setMealPlanPreferences: Dispatch<SetStateAction<MealPlanPreferences>> = (value) => updatePlan('mealPlanPreferences', value)
  const setMealPlan: Dispatch<SetStateAction<StoredMealPlan | null>> = (value) => updatePlan('mealPlan', value)
  const swapMealPlanSlot = (slotId: string) => {
    updatePlan('mealPlan', (current) => {
      if (!current || current.alternatives.length === 0) return current
      const targetIndex = current.slots.findIndex((slot) => slot.id === slotId)
      if (targetIndex < 0) return current
      const currentSlot = current.slots[targetIndex]
      const [replacement, ...restAlternatives] = current.alternatives
      const nextSlots = current.slots.map((slot, idx) =>
        idx === targetIndex ? { ...slot, recipe: replacement } : slot,
      )
      return {
        ...current,
        slots: nextSlots,
        alternatives: [...restAlternatives, currentSlot.recipe],
      }
    })
  }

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
    preferences: plan.preferences, setPreferences,
    planningMode: plan.planningMode, setPlanningMode,
    mealPlanPreferences: plan.mealPlanPreferences, setMealPlanPreferences,
    mealPlan: plan.mealPlan, setMealPlan, swapMealPlanSlot,
    storageNotice, clearRevision, clearData,
    beginRequest, isCurrentRequest,
  }}>{children}</MealPlanContext.Provider>
}
