import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MealPlanProvider } from '../MealPlanProvider'
import GroceriesPage from './GroceriesPage'
import PreferencesPage from './PreferencesPage'
import { unifiedRecipes } from '../test/sampleFixtures'

const optionsPayload = {
  generationMode: 'sample',
  cuisines: [{ code: 'any', label: 'Any cuisine' }, { code: 'italian', label: 'Italian' }, { code: 'chinese', label: 'Chinese' }],
  mealTypes: [{ code: 'dinner', label: 'Dinner' }],
  servings: { min: 1, max: 8 },
  maxCookingTimeMinutes: [0, 30, 45],
  diets: [{ code: 'none', label: 'None' }],
  ingredients: [{ code: 'garlic', name: 'Garlic', form: 'fresh', unit: 'G', vegetarian: true, vegan: true }],
  retailers: [{ code: 'dunnes', name: 'Dunnes Stores', shoppingListMode: 'cart' }],
  defaults: {
    dishName: '',
    cuisine: 'any',
    mealType: 'dinner',
    servings: 2,
    maxCookingTimeMinutes: 30,
    diet: 'none',
    excludedIngredientCodes: [],
    retailerCode: 'dunnes',
  },
}

const firstRecipe = unifiedRecipes[0]
const secondRecipe = {
  ...firstRecipe,
  code: 'pasta-primavera',
  name: 'Pasta Primavera',
  cuisine: 'italian',
  servings: 2,
  ingredients: [
    { code: 'garlic', name: 'Garlic', form: 'fresh', quantity: 10, unit: 'G', note: null },
  ],
}
const thirdRecipe = {
  ...firstRecipe,
  code: 'garlic-greens',
  name: 'Garlic Greens',
  cuisine: 'vietnamese',
  servings: 2,
  ingredients: [
    { code: 'garlic', name: 'Garlic', form: 'fresh', quantity: 15, unit: 'G', note: null },
  ],
}

describe('multi-meal planning and merged groceries', () => {
  afterEach(() => {
    window.localStorage.clear()
    vi.restoreAllMocks()
  })

  it('builds a multi-day plan, swaps a slot, and merges shared ingredients into groceries', async () => {
    const user = userEvent.setup()
    let capturedPlanBody: { cuisines?: string[] } | null = null
    const capturedPayloads: { recipe?: { code?: string; mealCount?: number; planDays?: number; cuisine?: string } }[] = []

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/v1/options') {
        return new Response(JSON.stringify(optionsPayload), { status: 200 })
      }
      if (url === '/api/v1/meal-plan') {
        capturedPlanBody = JSON.parse(String(init?.body ?? '{}')) as { cuisines?: string[] }
        return new Response(JSON.stringify({
          generationMode: 'sample',
          message: 'Planned 2 meals across 1 day, prioritizing shared ingredients to minimize waste.',
          days: 1,
          mealsPerDay: 2,
          slots: [
            { day: 1, mealType: 'lunch', recipe: firstRecipe },
            { day: 1, mealType: 'dinner', recipe: secondRecipe },
          ],
          alternatives: [thirdRecipe],
        }), { status: 200 })
      }
      if (url === '/api/v1/product-matches') {
        capturedPayloads.push(JSON.parse(String(init?.body ?? '{}')) as {
          recipe?: { code?: string; mealCount?: number; planDays?: number }
        })
        return new Response(JSON.stringify({ items: [] }), { status: 200 })
      }
      return new Response('not found', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <MealPlanProvider>
          <MemoryRouter initialEntries={['/']}>
            <Routes>
              <Route path="/" element={<PreferencesPage />} />
              <Route path="/groceries" element={<GroceriesPage />} />
            </Routes>
          </MemoryRouter>
        </MealPlanProvider>
      </QueryClientProvider>,
    )

    await screen.findByRole('tab', { name: 'Multi-day plan' })
    await user.click(screen.getByRole('tab', { name: 'Multi-day plan' }))

    const daysInput = screen.getByRole('spinbutton', { name: /Days/ })
    await user.clear(daysInput)
    await user.type(daysInput, '1')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Meals per day' }), '2')
    await user.click(screen.getByRole('checkbox', { name: 'Italian' }))
    await user.click(screen.getByRole('checkbox', { name: 'Chinese' }))

    await user.click(screen.getByRole('button', { name: 'Build meal plan' }))

    expect(await screen.findByRole('heading', { name: 'Your meal plan' })).toBeInTheDocument()
    expect(capturedPlanBody).toMatchObject({ cuisines: ['italian', 'chinese'] })
    expect(screen.getByText('Pasta Primavera')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Swap Dinner on Day 1' }))
    expect(screen.getByText('Garlic Greens')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Create shopping list \(2 meals\)/ }))

    expect(await screen.findByRole('heading', { name: 'Shopping list' })).toBeInTheDocument()
    expect(screen.getByText(/1-day meal plan · 2 meals/)).toBeInTheDocument()

    await waitFor(() => expect(capturedPayloads).toHaveLength(1))
    expect(capturedPayloads[0].recipe).toMatchObject({
      code: 'multi-meal-plan',
      mealCount: 2,
      planDays: 1,
    })
  })
})
