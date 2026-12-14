import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MealPlanContext } from '../MealPlanContext'
import type { MealSuggestionsResponse } from '../api/mealSuggestions'
import { unifiedRecipes } from '../test/sampleFixtures'
import RecipeDetailsPage from './RecipeDetailsPage'

afterEach(() => vi.unstubAllGlobals())

const suggestions: MealSuggestionsResponse = {
  generationMode: 'sample', message: 'Sample ideas.', recipes: [{
    code: 'soup', name: 'Potato soup', description: 'A warming soup.', cuisine: 'irish', mealType: 'dinner',
    servings: 2, cookingTimeMinutes: 30, dietLabels: ['vegetarian'],
    ingredients: [{ code: 'potato', name: 'Potato', form: 'Fresh', quantity: 500, unit: 'G', note: 'peeled and diced' }],
    imageUrl: 'https://production-media.gousto.co.uk/cms/mood-image/potato-soup.jpg',
    sourceAuthor: 'Gousto',
    steps: [{ number: 1, instruction: 'Chop the potatoes.' }, { number: 2, instruction: 'Simmer until soft.' }],
  }],
}

function renderDetails(code: string, value: MealSuggestionsResponse | null = suggestions) {
  return render(<MealPlanContext.Provider value={{ suggestions: value, setSuggestions: () => undefined, selectedRecipe: null, setSelectedRecipe: () => undefined, servings: null, setServings: () => undefined, groceries: [], setGroceries: () => undefined, setSelectedProduct: () => undefined, preferences: null, setPreferences: () => undefined, planningMode: 'single', setPlanningMode: () => undefined, mealPlanPreferences: { days: 3, mealsPerDay: 2, cuisines: [] }, setMealPlanPreferences: () => undefined, mealPlan: null, setMealPlan: () => undefined, swapMealPlanSlot: () => undefined, storageNotice: null, clearRevision: 0, clearData: () => undefined, beginRequest: () => 0, isCurrentRequest: () => true }}>
    <MemoryRouter initialEntries={[`/recipes/${code}`]}>
      <Routes><Route path="/recipes/:recipeCode" element={<RecipeDetailsPage />} /><Route path="/" element={<p>Meal ideas</p>} /></Routes>
    </MemoryRouter>
  </MealPlanContext.Provider>)
}

describe('recipe details', () => {
  it('shows recipe content, preparation notes, and adjusts servings without fetching', async () => {
    const user = userEvent.setup()
    renderDetails('soup')
    expect(screen.getByRole('heading', { name: 'Potato soup' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Potato soup' })).toHaveAttribute('src', 'https://production-media.gousto.co.uk/cms/mood-image/potato-soup.jpg')
    expect(screen.getByText('Photo · Gousto')).toBeInTheDocument()
    expect(screen.getByText('A warming soup.')).toBeInTheDocument()
    expect(screen.getByText('500 g Potato, Fresh (peeled and diced)')).toBeInTheDocument()
    expect(screen.getByText('Chop the potatoes.')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Servings' }), { target: { value: '4' } })
    const ingredients = within(screen.getByRole('region', { name: 'Ingredients' }))
    expect(ingredients.getByText('1000 g Potato, Fresh (peeled and diced)')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Servings' }), { target: { value: '1' } })
    expect(ingredients.getByText('250 g Potato, Fresh (peeled and diced)')).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: '← Back to meal ideas' }))
    expect(screen.getByText('Meal ideas')).toBeInTheDocument()
  })

  it('loads a curated recipe directly by URL with native name and source attribution', async () => {
    const pho = unifiedRecipes.find(r => r.code === 'vn-chicken-pho')!
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(pho))))
    renderDetails('vn-chicken-pho', null)
    expect(await screen.findByRole('heading', { level: 1, name: 'Chicken pho' })).toBeInTheDocument()
    expect(screen.getByText('Phở gà')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'view original recipe' })).toHaveAttribute('href', pho.sourceUrl!)
    expect(screen.getByText(/454 g Pho rice noodles, dry/)).toBeInTheDocument()
  })

  it('explains when a requested recipe cannot be found', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 404 })))
    renderDetails('missing', null)
    expect(await screen.findByRole('heading', { name: 'Recipe unavailable' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to meal ideas' })).toHaveAttribute('href', '/')
  })
})
