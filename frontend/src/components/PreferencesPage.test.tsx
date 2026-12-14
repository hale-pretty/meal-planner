import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OptionsResponse } from '../api/options'
import PreferencesPage from './PreferencesPage'
import { MealPlanProvider } from '../MealPlanProvider'
import { MealPlanContext } from '../MealPlanContext'
import type { MealPlanContextValue } from '../MealPlanContext'
import { useState } from 'react'
import PreferencesForm from './PreferencesForm'
import { unifiedRecipes } from '../test/sampleFixtures'
import { VISITOR_PLAN_VERSION } from '../visitorPlanStorage'

const fetchMock = vi.fn<typeof fetch>()

const options: OptionsResponse = {
  cuisines: [
    { code: 'any', label: 'Any cuisine' },
    { code: 'american', label: 'American' },
    { code: 'irish', label: 'Irish' },
    { code: 'japanese', label: 'Japanese' },
    { code: 'vietnamese', label: 'Vietnamese' },
  ],
  mealTypes: [
    { code: 'breakfast', label: 'Breakfast' },
    { code: 'lunch', label: 'Lunch' },
    { code: 'dinner', label: 'Dinner' },
  ],
  diets: [
    { code: 'none', label: 'None' },
    { code: 'vegetarian', label: 'Vegetarian' },
    { code: 'vegan', label: 'Vegan' },
  ],
  servings: { min: 1, max: 8 },
  maxCookingTimeMinutes: [0, 15, 30, 45, 60, 120, 240, 720],
  ingredients: [
    { code: 'tomato-canned', name: 'Tomatoes', form: 'canned' },
    { code: 'tomato-cherry', name: 'Cherry tomatoes', form: 'fresh' },
    { code: 'rice-white', name: 'Rice', form: 'white' },
    { code: 'salt', name: 'Salt', form: null },
  ],
  retailers: [
    { code: 'dunnes', name: 'Dunnes Stores' },
    { code: 'tesco', name: 'Tesco Ireland' },
  ],
  generationMode: 'sample',
  defaults: {
    cuisine: 'any',
    mealType: 'dinner',
    servings: 2,
    maxCookingTimeMinutes: 30,
    diet: 'none',
    excludedIngredientCodes: [],
    retailerCode: null,
  },
}

function optionsResponse(value: unknown = options) {
  return new Response(JSON.stringify(value), { status: 200 })
}

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter><MealPlanProvider><PreferencesPage /></MealPlanProvider></MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  window.localStorage.clear()
})

describe('preference options and form', () => {
  it('generates live recipes, preserves them on a limit error, and explicitly recovers with samples', async () => {
    const user = userEvent.setup()
    const recipe = { code: 'live-1', name: 'Generated soup', description: 'A meal.', cuisine: 'irish', mealType: 'dinner',
      servings: 2, cookingTimeMinutes: 20, dietLabels: ['vegan'], ingredients: [], steps: [] }
    fetchMock.mockResolvedValueOnce(optionsResponse({ ...options, generationMode: 'live' }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ generationMode: 'live', message: 'Generated meals.', recipes: [recipe] })))
      .mockResolvedValueOnce(new Response('{}', { status: 429, headers: { 'Retry-After': '120', 'X-Request-ID': 'test-request' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ generationMode: 'sample', message: 'Browse samples.', recipes: unifiedRecipes })))
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Create AI meal ideas' }))
    expect(await screen.findByRole('heading', { name: 'Your AI meal ideas' })).toBeInTheDocument()
    expect(screen.getByText('AI-generated')).toBeInTheDocument()
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).generationMode).toBe('live')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Cuisine' }), 'irish')
    await user.click(screen.getByRole('button', { name: 'Create AI meal ideas' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('120 seconds')
    expect(screen.getByRole('alert')).toHaveTextContent('test-request')
    expect(screen.getByText('Generated soup')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Cuisine' })).toHaveValue('irish')
    await user.click(screen.getByRole('button', { name: 'Explore recipes' }))
    expect(await screen.findByRole('heading', { name: 'Curated recipes' })).toBeInTheDocument()
    expect(screen.getByText(`${unifiedRecipes.length} to choose from`)).toBeInTheDocument()
    expect(JSON.parse(String(fetchMock.mock.calls[3][1]?.body)).generationMode).toBe('sample')
    expect(screen.queryByText('Generated soup')).not.toBeInTheDocument()
  })

  it('uses cuisine and dish name from the main form for sample results and preserves the dish name', async () => {
    const user = userEvent.setup()
    const irish = unifiedRecipes.filter(r => r.cuisine === 'irish')
    fetchMock.mockResolvedValueOnce(optionsResponse())
      .mockResolvedValueOnce(new Response(JSON.stringify({ generationMode: 'sample', message: 'Matching samples.', recipes: irish })))
    renderPage()
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Cuisine' }), 'irish')
    await user.type(screen.getByRole('searchbox', { name: 'Dish name (optional)' }), 'potato')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Maximum cooking time' }), '0')
    await user.click(screen.getByRole('button', { name: 'Explore recipes' }))
    expect(await screen.findByRole('heading', { name: 'Curated recipes' })).toBeInTheDocument()
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toMatchObject({ cuisine: 'irish', dishName: 'potato', maxCookingTimeMinutes: 0, generationMode: 'sample' })
    expect(screen.getByText('2 to choose from')).toBeInTheDocument()
    expect(screen.getAllByRole('combobox', { name: 'Cuisine' })).toHaveLength(1)
    expect(JSON.parse(window.localStorage.getItem('meal-planner.visitor-plan')!).plan.preferences.dishName).toBe('potato')
    await user.clear(screen.getByRole('searchbox', { name: 'Dish name (optional)' }))
    expect(screen.getByText(/previous choices/)).toBeInTheDocument()
    expect(screen.getByText('2 to choose from')).toBeInTheDocument()
  })

  it('sends expanded preferences to AI generation and persists the dish name', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValueOnce(optionsResponse({ ...options, generationMode: 'live' }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ generationMode: 'live', message: 'Matching ideas.', recipes: [] })))
    renderPage()
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Cuisine' }), 'japanese')
    await user.type(screen.getByRole('searchbox', { name: 'Dish name (optional)' }), 'rice')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Maximum cooking time' }), '0')
    await user.click(screen.getByRole('button', { name: 'Create AI meal ideas' }))
    expect(await screen.findByText('Matching ideas.')).toBeInTheDocument()
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toMatchObject({ cuisine: 'japanese', dishName: 'rice', maxCookingTimeMinutes: 0, generationMode: 'live' })
    expect(JSON.parse(window.localStorage.getItem('meal-planner.visitor-plan')!).plan.preferences.dishName).toBe('rice')
  })

  it('disables both actions during live work and aborts on unmount', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValueOnce(optionsResponse({ ...options, generationMode: 'live' }))
      .mockReturnValueOnce(new Promise(() => {}))
    const view = renderPage()
    await user.click(await screen.findByRole('button', { name: 'Create AI meal ideas' }))
    expect(screen.getByRole('status')).toHaveTextContent('Creating recipes to match your choices')
    expect(screen.getByRole('button', { name: 'Creating AI ideas…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Explore recipes' })).toBeDisabled()
    const signal = fetchMock.mock.calls[1][1]?.signal
    view.unmount()
    expect(signal?.aborted).toBe(true)
  })

  it('retries a failed live request only after the visitor clicks retry', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValueOnce(optionsResponse({ ...options, generationMode: 'live' }))
      .mockResolvedValueOnce(new Response('{}', { status: 504 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ generationMode: 'live', message: 'Recovered', recipes: [] })))
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Create AI meal ideas' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('took too long')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await user.click(screen.getByRole('button', { name: 'Retry meal ideas' }))
    expect(await screen.findByText('Recovered')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('shows a loading state while options are being fetched', () => {
    fetchMock.mockReturnValue(new Promise(() => {}))
    renderPage()
    expect(screen.getByRole('status')).toHaveTextContent('Loading meal preferences')
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/options', { signal: expect.any(AbortSignal) })
  })

  it('shows backend choices and applies the returned defaults and bounds', async () => {
    fetchMock.mockResolvedValue(optionsResponse())
    renderPage()

    const cuisine = await screen.findByRole('combobox', { name: 'Cuisine' })
    expect(cuisine).toHaveValue('any')
    expect(within(cuisine).getByRole('option', { name: 'American' })).toHaveValue('american')
    expect(within(cuisine).getByRole('option', { name: 'Irish' })).toHaveValue('irish')
    expect(within(cuisine).getByRole('option', { name: 'Vietnamese' })).toHaveValue('vietnamese')
    expect(screen.getByRole('combobox', { name: 'Meal type' })).toHaveValue('dinner')
    expect(screen.getByRole('spinbutton', { name: /Servings/ })).toHaveValue(2)
    expect(screen.getByRole('spinbutton', { name: /Servings/ })).toHaveAttribute('min', '1')
    expect(screen.getByRole('spinbutton', { name: /Servings/ })).toHaveAttribute('max', '8')
    expect(screen.getByRole('combobox', { name: 'Maximum cooking time' })).toHaveValue('30')
    expect(screen.getByRole('combobox', { name: 'Diet' })).toHaveValue('none')
  })

  it('saves edited preferences and restores them after the provider remounts', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue(optionsResponse())
    const first = renderPage()
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Cuisine' }), 'vietnamese')
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem('meal-planner.visitor-plan') ?? '{}').plan.preferences.cuisine).toBe('vietnamese'))
    first.unmount()

    fetchMock.mockResolvedValue(optionsResponse())
    renderPage()
    expect(await screen.findByRole('combobox', { name: 'Cuisine' })).toHaveValue('vietnamese')
  })

  it('falls back from unsupported saved choices and removes exclusions absent from the current catalog', async () => {
    window.localStorage.setItem('meal-planner.visitor-plan', JSON.stringify({
      version: VISITOR_PLAN_VERSION,
      plan: { preferences: { cuisine: 'retired-cuisine', mealType: 'dinner', servings: 99, maxCookingTimeMinutes: 30, diet: 'retired-diet', excludedIngredientCodes: ['removed-ingredient'] }, selectedRecipe: null, servings: null, groceries: [] },
    }))
    fetchMock.mockResolvedValue(optionsResponse())
    renderPage()
    expect(await screen.findByRole('combobox', { name: 'Cuisine' })).toHaveValue('any')
    expect(screen.getByRole('spinbutton', { name: /Servings/ })).toHaveValue(2)
    expect(screen.getByRole('combobox', { name: 'Diet' })).toHaveValue('none')
    expect(screen.queryByRole('list', { name: 'Excluded ingredients' })).not.toBeInTheDocument()
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem('meal-planner.visitor-plan') ?? '{}').plan.preferences).toMatchObject({ cuisine: 'any', servings: 2, diet: 'none', excludedIngredientCodes: [] }))
  })

  it('updates the servings input when restored preferences arrive after the form mounts', async () => {
    function PreferenceHarness() {
      const [savedPreferences, setSavedPreferences] = useState<MealPlanContextValue['preferences']>(null)
      const context: MealPlanContextValue = {
        suggestions: null, setSuggestions: () => undefined, selectedRecipe: null, setSelectedRecipe: () => undefined,
        servings: null, setServings: () => undefined, groceries: [], setGroceries: () => undefined, setSelectedProduct: () => undefined,
        preferences: savedPreferences, setPreferences: setSavedPreferences,
        planningMode: 'single', setPlanningMode: () => undefined,
        mealPlanPreferences: { days: 3, mealsPerDay: 2, cuisines: [] }, setMealPlanPreferences: () => undefined,
        mealPlan: null, setMealPlan: () => undefined, swapMealPlanSlot: () => undefined,
        storageNotice: null, clearRevision: 0,
        clearData: () => undefined, beginRequest: () => 0, isCurrentRequest: () => true,
      }
      return <MealPlanContext.Provider value={context}><MemoryRouter>
        <button type="button" onClick={() => setSavedPreferences({ cuisine: 'any', mealType: 'dinner', servings: 4, maxCookingTimeMinutes: 30, diet: 'none', excludedIngredientCodes: [] })}>Restore saved values</button>
        <PreferencesForm options={options} />
      </MemoryRouter></MealPlanContext.Provider>
    }
    const user = userEvent.setup()
    render(<PreferenceHarness />)
    const servingsInput = screen.getByRole('spinbutton', { name: /Servings/ })
    expect(servingsInput).toHaveValue(2)
    await user.click(screen.getByRole('button', { name: 'Restore saved values' }))
    await waitFor(() => expect(servingsInput).toHaveValue(4))
  })

  it('blocks finding meals while the servings field is empty', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue(optionsResponse())
    renderPage()
    const servingsInput = await screen.findByRole('spinbutton', { name: /Servings/ })
    await user.clear(servingsInput)
    expect(servingsInput).toBeRequired()
    expect(servingsInput).toBeInvalid()
    await user.click(screen.getByRole('button', { name: 'Explore recipes' }))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('sends only one suggestions request when the form is submitted twice while loading', async () => {
    fetchMock.mockResolvedValueOnce(optionsResponse())
    let releaseRequest: ((response: Response) => void) | undefined
    fetchMock.mockReturnValueOnce(new Promise((resolve) => { releaseRequest = resolve }))
    renderPage()
    const submitButton = await screen.findByRole('button', { name: 'Explore recipes' })
    const form = submitButton.closest('form')
    if (!form) throw new Error('Preferences form was not rendered')

    fireEvent.submit(form)
    fireEvent.submit(form)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/v1/meal-suggestions')).toHaveLength(1)

    releaseRequest?.(new Response(JSON.stringify({ generationMode: 'sample', message: 'Ideas loaded.', recipes: [] }), { status: 200 }))
    expect(await screen.findByRole('heading', { name: 'Curated recipes' })).toBeInTheDocument()
  })

  it('lets visitors select cuisine, meal, cooking time, and diet options', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue(optionsResponse())
    renderPage()

    await user.selectOptions(await screen.findByRole('combobox', { name: 'Cuisine' }), 'vietnamese')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Meal type' }), 'lunch')
    await user.clear(screen.getByRole('spinbutton', { name: /Servings/ }))
    await user.type(screen.getByRole('spinbutton', { name: /Servings/ }), '8')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Maximum cooking time' }), '45')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Diet' }), 'vegan')

    expect(screen.getByRole('combobox', { name: 'Cuisine' })).toHaveValue('vietnamese')
    expect(screen.getByRole('combobox', { name: 'Meal type' })).toHaveValue('lunch')
    expect(screen.getByRole('spinbutton', { name: /Servings/ })).toHaveValue(8)
    expect(screen.getByRole('combobox', { name: 'Maximum cooking time' })).toHaveValue('45')
    expect(screen.getByRole('combobox', { name: 'Diet' })).toHaveValue('vegan')
  })

  it('searches ingredient name and form, adds selected codes once, and removes tags', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue(optionsResponse())
    renderPage()
    const search = await screen.findByRole('searchbox', { name: 'Ingredients to exclude' })

    await user.type(search, 'cAnNeD')
    const matches = screen.getByRole('list', { name: 'Matching ingredients' })
    const addTomatoes = within(matches).getByRole('button', { name: 'Add Tomatoes (canned) to exclusions' })
    expect(within(matches).queryByRole('button', { name: /Cherry tomatoes/ })).not.toBeInTheDocument()
    await user.click(addTomatoes)

    expect(search).toHaveValue('')
    expect(screen.getByRole('list', { name: 'Excluded ingredients' })).toHaveTextContent('Tomatoes')
    await user.type(search, 'tomato')
    expect(screen.getByRole('list', { name: 'Matching ingredients' })).toHaveTextContent('Cherry tomatoes')
    expect(screen.getByRole('list', { name: 'Matching ingredients' })).not.toHaveTextContent('canned')
    await user.click(screen.getByRole('button', { name: 'Remove Tomatoes canned from exclusions' }))
    expect(screen.queryByRole('list', { name: 'Excluded ingredients' })).not.toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Add Tomatoes (canned) to exclusions' })).toBeInTheDocument()

    await user.clear(search)
    await user.type(search, 'salt')
    await user.click(screen.getByRole('button', { name: 'Add Salt to exclusions' }))
    expect(screen.getByRole('button', { name: 'Remove Salt from exclusions' })).toBeInTheDocument()
  })

  it('allows clearing the search when there are no matching ingredients', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue(optionsResponse())
    renderPage()
    const search = await screen.findByRole('searchbox', { name: 'Ingredients to exclude' })
    await user.type(search, 'not-in-catalog')
    expect(screen.getByRole('status')).toHaveTextContent('No ingredients found')
  })

  it('offers a manual retry after options cannot be loaded', async () => {
    const user = userEvent.setup()
    fetchMock.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce(optionsResponse())
    renderPage()

    expect(await screen.findByRole('alert')).toHaveTextContent('couldn’t load meal preferences')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('combobox', { name: 'Cuisine' })).toHaveValue('any')
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  })

  it('reports a malformed options response as a retryable loading error', async () => {
    fetchMock.mockResolvedValue(optionsResponse({ cuisines: [] }))
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent('couldn’t load meal preferences')
  })

  it('submits preferences and renders sample suggestions', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValueOnce(optionsResponse()).mockResolvedValueOnce(new Response(JSON.stringify({
      generationMode: 'sample', message: 'Here are sample meal ideas.', recipes: [{
        code: 'irish-potato-soup', name: 'Irish potato soup', description: 'A warming soup.', cuisine: 'irish', mealType: 'dinner',
        servings: 2, cookingTimeMinutes: 45, dietLabels: ['vegetarian'], ingredients: [], steps: [],
      }],
    }), { status: 200 }))
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Explore recipes' }))
    expect(await screen.findByText('Irish potato soup')).toBeInTheDocument()
    expect(screen.getByText('Curated')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View recipe: Irish potato soup' })).toHaveAttribute('href', '/recipes/irish-potato-soup')
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/v1/meal-suggestions', expect.objectContaining({ method: 'POST' }))
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toMatchObject({ cuisine: 'any', mealType: 'dinner', servings: 2 })
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).not.toHaveProperty('retailerCode')
  })

  it('paginates recipe cards across pages', async () => {
    const user = userEvent.setup()
    const many = Array.from({ length: 8 }, (_, idx) => ({
      code: `dish-${idx + 1}`, name: `Dish ${idx + 1}`, description: 'Tasty dish.', cuisine: 'irish', mealType: 'dinner',
      servings: 2, cookingTimeMinutes: 20, dietLabels: [], ingredients: [], steps: [],
    }))
    fetchMock.mockResolvedValueOnce(optionsResponse()).mockResolvedValueOnce(new Response(JSON.stringify({
      generationMode: 'sample', message: 'Loaded.', recipes: many,
    }), { status: 200 }))
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Explore recipes' }))
    expect(await screen.findByText('Dish 1')).toBeInTheDocument()
    expect(screen.getByText('Dish 6')).toBeInTheDocument()
    expect(screen.queryByText('Dish 7')).not.toBeInTheDocument()
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByText('Dish 7')).toBeInTheDocument()
    expect(screen.getByText('Dish 8')).toBeInTheDocument()
    expect(screen.queryByText('Dish 1')).not.toBeInTheDocument()
    expect(screen.getByText('Page 2 of 2')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Previous' }))
    expect(screen.getByText('Dish 1')).toBeInTheDocument()
  })

  it('keeps successful suggestions and form values after a later request fails', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValueOnce(optionsResponse()).mockResolvedValueOnce(new Response(JSON.stringify({
      generationMode: 'sample', message: 'Sample ideas.', recipes: [{ code: 'x', name: 'First idea', description: 'A meal.', cuisine: 'irish', mealType: 'dinner', servings: 2, cookingTimeMinutes: 20, dietLabels: [], ingredients: [], steps: [] }],
    }), { status: 200 })).mockRejectedValueOnce(new TypeError('offline'))
    renderPage()
    const cuisine = await screen.findByRole('combobox', { name: 'Cuisine' })
    await user.selectOptions(cuisine, 'irish')
    await user.click(screen.getByRole('button', { name: 'Explore recipes' }))
    expect(await screen.findByText('First idea')).toBeInTheDocument()
    await user.selectOptions(cuisine, 'vietnamese')
    await user.click(screen.getByRole('button', { name: 'Explore recipes' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('previous meal ideas are unchanged')
    expect(cuisine).toHaveValue('vietnamese')
    expect(screen.getByText('First idea')).toBeInTheDocument()
    expect(screen.getByText(/previous choices/)).toBeInTheDocument()
  })

  it('shows loading and empty result states, then replaces them on regeneration', async () => {
    const user = userEvent.setup()
    let release: ((response: Response) => void) | undefined
    fetchMock.mockResolvedValueOnce(optionsResponse()).mockReturnValueOnce(new Promise((resolve) => { release = resolve }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ generationMode: 'sample', message: 'Fresh ideas.', recipes: [{ code: 'next', name: 'New idea', description: 'Another meal.', cuisine: 'american', mealType: 'dinner', servings: 2, cookingTimeMinutes: 20, dietLabels: [], ingredients: [], steps: [] }] }), { status: 200 }))
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Explore recipes' }))
    expect(screen.getByRole('status')).toHaveTextContent('Finding recipes for your kitchen')
    release?.(new Response(JSON.stringify({ generationMode: 'sample', message: 'No sample meals match.', recipes: [] }), { status: 200 }))
    expect(await screen.findByText('No recipes match these choices. Try another cuisine or allow more cooking time.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Explore recipes' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
    expect(await screen.findByText('New idea')).toBeInTheDocument()
  })
})
