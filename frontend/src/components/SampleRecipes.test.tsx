import { MealPlanProvider } from '../MealPlanProvider'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import SampleRecipeBrowser from './SampleRecipeBrowser'
import SampleRecipeDetailsPage from './SampleRecipeDetailsPage'
import { sampleRecords, sampleSummaries, shoppingRecipes } from '../test/sampleFixtures'

beforeEach(() => { vi.unstubAllGlobals(); window.localStorage.clear() })
function route(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><MealPlanProvider><Routes>
    <Route path="/sample-recipes/:recipeCode" element={<SampleRecipeDetailsPage />} />
  </Routes></MealPlanProvider></MemoryRouter></QueryClientProvider>)
}

describe('source recipe browsing', () => {
  it('makes all results reachable through pagination without adding a second preferences form', () => {
    render(<MemoryRouter><SampleRecipeBrowser recipes={sampleSummaries} /></MemoryRouter>)
    const found = new Set<string>()
    while (true) {
      for (const link of screen.getAllByRole('link', { name: /^View sample recipe:/ })) found.add(link.getAttribute('href') ?? '')
      const next = screen.getByRole('button', { name: 'Next recipes' })
      if (next.hasAttribute('disabled')) break
      fireEvent.click(next)
    }
    expect(found.size).toBe(90)
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
  })

  it('explains an empty match using the main preferences', () => {
    render(<MemoryRouter><SampleRecipeBrowser recipes={[]} message="No sample recipes match these choices." /></MemoryRouter>)
    expect(screen.getByRole('heading', { name: 'No sample recipes match' })).toBeInTheDocument()
    expect(screen.getByText('Update your meal preferences and browse sample recipes again.')).toBeInTheDocument()
  })

  it('loads a direct recipe URL with original quantities, source attribution and instructions', async () => {
    const pho = sampleRecords.find(r => r.id === 'vn-chicken-pho')!
    const fetch = vi.fn().mockImplementation(async (input) => new Response(JSON.stringify(String(input).endsWith('/shopping') ? shoppingRecipes.find(r => r.code === pho.id) : pho)))
    vi.stubGlobal('fetch', fetch)
    route('/sample-recipes/vn-chicken-pho')
    expect(await screen.findByRole('heading', { level: 1, name: 'Chicken pho' })).toBeInTheDocument()
    expect(screen.getByText('2 medium white or yellow onions')).toBeInTheDocument()
    expect(screen.getByText('16 oz dried phở noodles')).toBeInTheDocument()
    expect(screen.getByText(/Original yield: 6 Bowls/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /view original recipe/ })).toHaveAttribute('href', pho.source.url)
    expect(screen.getByRole('heading', { name: 'Instructions' }).parentElement).toHaveTextContent('165°F')
    expect(screen.getByRole('heading', { name: 'Shop for this recipe' })).toBeInTheDocument()
    expect(fetch.mock.calls.some(call => call[0] === '/api/v1/sample-recipes/vn-chicken-pho')).toBe(true)
  })

  it('renders embedded sauce batches, original missing yield and source notes', async () => {
    const rolls = sampleRecords.find(r => r.id === 'vn-egg-roll-rice-noodle-bowls')!
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify(rolls))))
    route(`/sample-recipes/${rolls.id}`)
    const heading = await screen.findByRole('heading', { name: 'Sauces and accompaniments' })
    expect(heading.parentElement).toHaveTextContent('25 rolls')
    expect(heading.parentElement).toHaveTextContent('325°F')
    expect(within(heading.parentElement!).getAllByRole('link', { name: /Original accompaniment recipe/ })).toHaveLength(rolls.components.length)
  })

  it('shows a recoverable not-found state for a missing recipe', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 404 })))
    route('/sample-recipes/missing')
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be found')
    expect(screen.getByRole('link', { name: /Back to meal ideas/ })).toHaveAttribute('href', '/')
  })
})
