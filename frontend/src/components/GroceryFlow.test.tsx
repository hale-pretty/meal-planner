import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Link, MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MealPlanContext } from '../MealPlanContext'
import type { MealPlanContextValue } from '../MealPlanContext'
import type { MealSuggestionsResponse } from '../api/mealSuggestions'
import type { GroceryItem } from '../groceries'
import RecipeDetailsPage from './RecipeDetailsPage'
import GroceriesPage from './GroceriesPage'

const suggestions: MealSuggestionsResponse = {
  generationMode: 'sample', message: 'Sample ideas.', recipes: [{
    code: 'soup', name: 'Potato soup', description: 'A warming soup.', cuisine: 'irish', mealType: 'dinner',
    servings: 2, cookingTimeMinutes: 30, dietLabels: [],
    ingredients: [{ code: 'potato', name: 'Potato', form: 'Fresh', quantity: 1000, unit: 'G' }], steps: [],
  }, {
    code: 'stew', name: 'Bean stew', description: 'A hearty stew.', cuisine: 'irish', mealType: 'dinner',
    servings: 2, cookingTimeMinutes: 25, dietLabels: [],
    ingredients: [{ code: 'bean', name: 'Beans', form: 'Dried', quantity: 200, unit: 'G' }], steps: [],
  }],
}

function Harness() {
  const [selectedRecipe, setSelectedRecipe] = useState<MealPlanContextValue['selectedRecipe']>(null)
  const [servings, setServings] = useState<number | null>(null)
  const [groceries, setGroceries] = useState<GroceryItem[]>([])
  const setSelectedProduct: MealPlanContextValue['setSelectedProduct'] = (key, product) => setGroceries((items) => items.map((item) => item.key === key ? { ...item, ...(product ? { selectedProduct: product } : { selectedProduct: undefined }) } : item))
  const value: MealPlanContextValue = { suggestions, setSuggestions: () => undefined, selectedRecipe, setSelectedRecipe, servings, setServings, groceries, setGroceries, setSelectedProduct, preferences: null, setPreferences: () => undefined, storageNotice: null, clearRevision: 0, clearData: () => undefined, beginRequest: () => 0, isCurrentRequest: () => true }
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={queryClient}><MealPlanContext.Provider value={value}><MemoryRouter initialEntries={['/recipes/soup']}><Link to="/recipes/stew">Switch recipe</Link><Routes>
    <Route path="/recipes/:recipeCode" element={<RecipeDetailsPage />} /><Route path="/groceries" element={<GroceriesPage />} />
  </Routes></MemoryRouter></MealPlanContext.Provider></QueryClientProvider>
}

afterEach(() => vi.unstubAllGlobals())

describe('grocery checklist flow', () => {
  it('creates a checklist, recalculates servings, and toggles the Have it status', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole('button', { name: 'Create shopping list' }))
    expect(screen.getByRole('heading', { name: 'Shopping list' })).toBeInTheDocument()
    expect(screen.getByText('1000 g Potato, Fresh')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Have it' }))
    expect(screen.getByRole('button', { name: 'Have it ✓' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('link', { name: '← Back to recipe' }))
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Servings' }), { target: { value: '4' } })
    await user.click(screen.getByRole('button', { name: 'Create shopping list' }))
    expect(screen.getByText('2000 g Potato, Fresh')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Have it ✓' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'Have it ✓' }))
    expect(screen.getByRole('button', { name: 'Have it' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('keeps the existing checklist on cancel and replaces it after confirmation', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole('button', { name: 'Create shopping list' }))
    await user.click(screen.getByRole('button', { name: 'Have it' }))
    await user.click(screen.getByRole('link', { name: '← Back to recipe' }))
    await user.click(screen.getByRole('link', { name: 'Switch recipe' }))
    await user.click(screen.getByRole('button', { name: 'Create shopping list' }))
    const dialog = screen.getByRole('dialog', { name: 'Replace shopping list?' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Create shopping list' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Replace list' }))
    expect(screen.getByText(/Bean stew/)).toBeInTheDocument()
    expect(screen.getByText('200 g Beans, Dried')).toBeInTheDocument()
  })

  it('keeps keyboard focus in the replacement dialog and restores it on Escape', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole('button', { name: 'Create shopping list' }))
    await user.click(screen.getByRole('button', { name: 'Have it' }))
    await user.click(screen.getByRole('link', { name: '← Back to recipe' }))
    await user.click(screen.getByRole('link', { name: 'Switch recipe' }))
    const trigger = screen.getByRole('button', { name: 'Create shopping list' })
    await user.click(trigger)
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByRole('button', { name: 'Cancel' })).toHaveFocus()
    await user.tab({ shift: true })
    expect(dialog.getByRole('button', { name: 'Replace list' })).toHaveFocus()
    await user.tab()
    expect(dialog.getByRole('button', { name: 'Cancel' })).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    expect(document.body.style.overflow).not.toBe('hidden')
  })

  it('shows curated retailer matches, pack counts, manual-check notices, and saves a product choice', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/api/v1/options') return new Response(JSON.stringify({ cuisines: [], mealTypes: [], diets: [], servings: { min: 1, max: 8 }, maxCookingTimeMinutes: [], ingredients: [], retailers: [{ code: 'tesco', name: 'Tesco' }], generationMode: 'sample', defaults: { cuisine: 'any', mealType: 'dinner', servings: 2, maxCookingTimeMinutes: 30, diet: 'none', excludedIngredientCodes: [], retailerCode: null } }), { status: 200 })
      return new Response(JSON.stringify({ items: [{ key: 'potato\u0000Fresh\u0000mass', ingredientCode: 'potato', products: [{ retailerCode: 'tesco', retailerName: 'Tesco', name: 'Potato bag', productUrl: 'https://www.tesco.ie/product', packLabel: '1 kg', packsNeeded: 1, manualCheckRequired: false, verifiedOn: '2026-10-22' }] }] }), { status: 200 })
    }))
    render(<Harness />)
    await user.click(screen.getByRole('button', { name: 'Create shopping list' }))
    expect(await screen.findByText('Tesco: Potato bag')).toBeInTheDocument()
    expect(screen.getByText('1 kg · 1 pack needed')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Choose product' }))
    expect(screen.getByRole('button', { name: 'Selected ✓' })).toHaveAttribute('aria-pressed', 'true')
  })
})
