import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router'
import { MealPlanProvider } from './MealPlanProvider'
import { useMealPlan } from './useMealPlan'
import { VISITOR_PLAN_STORAGE_KEY, VISITOR_PLAN_VERSION } from './visitorPlanStorage'
import RecipeDetailsPage from './components/RecipeDetailsPage'

const recipe = {
  code: 'soup', name: 'Soup', description: 'Warm soup.', cuisine: 'irish', mealType: 'dinner', servings: 2,
  cookingTimeMinutes: 20, dietLabels: [], ingredients: [{ code: 'potato', name: 'Potato', form: 'Fresh', quantity: 1000, unit: 'G' }], steps: [],
}
const preferences = { cuisine: 'irish', mealType: 'dinner', servings: 4, maxCookingTimeMinutes: 30, diet: 'none', excludedIngredientCodes: [] }

function Probe() {
  const plan = useMealPlan()
  return <div>
    <output aria-label="saved preferences">{plan.preferences?.cuisine ?? 'defaults'}</output>
    <output aria-label="selected recipe">{plan.selectedRecipe?.name ?? 'none'}</output>
    <output aria-label="checklist status">{plan.groceries[0]?.status ?? 'empty'}</output>
    <output aria-label="selected product">{plan.groceries[0]?.selectedProduct?.productUrl ?? 'none'}</output>
    {plan.storageNotice && <p role="status">storage unavailable</p>}
    <button onClick={() => {
      plan.setPreferences(preferences)
      plan.setSelectedRecipe(recipe)
      plan.setServings(4)
      plan.setGroceries([{ ...recipe.ingredients[0], quantity: 2000, unit: 'g', key: 'potato\u0000Fresh\u0000mass', status: 'have-it' }])
      plan.setSelectedProduct('potato\u0000Fresh\u0000mass', { retailerCode: 'tesco', productUrl: 'https://www.tesco.ie/potatoes' })
    }}>Save sample plan</button>
    <button onClick={plan.clearData}>Clear my data</button>
  </div>
}

describe('MealPlanProvider persistence', () => {
  it('restores preferences, selected recipe, servings, and checklist progress after remount', async () => {
    const first = render(<MealPlanProvider><Probe /></MealPlanProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'Save sample plan' }))
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem(VISITOR_PLAN_STORAGE_KEY) ?? '{}').plan.preferences.cuisine).toBe('irish'))
    first.unmount()

    render(<MealPlanProvider><Probe /></MealPlanProvider>)
    expect(screen.getByLabelText('saved preferences')).toHaveTextContent('irish')
    expect(screen.getByLabelText('selected recipe')).toHaveTextContent('Soup')
    expect(screen.getByLabelText('checklist status')).toHaveTextContent('have-it')
    expect(screen.getByLabelText('selected product')).toHaveTextContent('https://www.tesco.ie/potatoes')
    expect(JSON.parse(window.localStorage.getItem(VISITOR_PLAN_STORAGE_KEY) ?? '{}').plan.servings).toBe(4)
  })

  it('clears persisted plan data and ignores requests started before the clear', async () => {
    let release: (() => void) | undefined
    const result = new Promise<void>((resolve) => { release = resolve })
    function LateRequestProbe() {
      const plan = useMealPlan()
      return <>
        <button onClick={() => {
          const generation = plan.beginRequest()
          void result.then(() => { if (plan.isCurrentRequest(generation)) plan.setSelectedRecipe(recipe) })
        }}>Start request</button>
        <button onClick={plan.clearData}>Clear my data</button>
        <output aria-label="selected recipe">{plan.selectedRecipe?.name ?? 'none'}</output>
      </>
    }
    render(<MealPlanProvider><LateRequestProbe /></MealPlanProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'Start request' }))
    fireEvent.click(screen.getByRole('button', { name: 'Clear my data' }))
    release?.()
    await waitFor(() => expect(screen.getByLabelText('selected recipe')).toHaveTextContent('none'))
    expect(window.localStorage.getItem(VISITOR_PLAN_STORAGE_KEY)).toBeNull()
  })

  it('opens the saved recipe directly after refresh without restoring suggestion cards', () => {
    const grocery = { ...recipe.ingredients[0], quantity: 1000, unit: 'g', key: 'potato\u0000Fresh\u0000mass', status: 'needed' }
    window.localStorage.setItem(VISITOR_PLAN_STORAGE_KEY, JSON.stringify({
      version: VISITOR_PLAN_VERSION,
      plan: { preferences, selectedRecipe: recipe, servings: 2, groceries: [grocery] },
    }))
    render(<MealPlanProvider><MemoryRouter initialEntries={['/recipes/soup']}><Routes>
      <Route path="/recipes/:recipeCode" element={<RecipeDetailsPage />} />
    </Routes></MemoryRouter></MealPlanProvider>)
    expect(screen.getByRole('heading', { name: 'Soup' })).toBeInTheDocument()
    expect(screen.getByText('Warm soup.')).toBeInTheDocument()
  })

  it('retains in-memory updates when browser storage writes are denied', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    render(<MealPlanProvider><Probe /></MealPlanProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'Save sample plan' }))
    expect(await screen.findByText('storage unavailable')).toBeInTheDocument()
    expect(screen.getByLabelText('selected recipe')).toHaveTextContent('Soup')
    vi.restoreAllMocks()
  })
})
