import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MealPlanProvider } from '../MealPlanProvider'
import RecipeDetailsPage from './RecipeDetailsPage'
import GroceriesPage from './GroceriesPage'
import { unifiedRecipes } from '../test/sampleFixtures'
import { stageMultiRetailerCart } from '../retailerCartBridge'
import { VISITOR_PLAN_VERSION } from '../visitorPlanStorage'

vi.mock('../retailerCartBridge', async importOriginal => ({
  ...await importOriginal<typeof import('../retailerCartBridge')>(),
  stageMultiRetailerCart: vi.fn().mockResolvedValue({ status: 'started' }),
}))

const code = 'us-scrambled-eggs'
const recipe = unifiedRecipes.find(r => r.code === code)!

function setup(mixed: boolean | 'tesco' = false, path = `/recipes/${code}`) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url === `/api/v1/recipes/${code}`) return new Response(JSON.stringify(recipe))
    const request = JSON.parse(String(init?.body)) as { items: { key: string; ingredientCode: string; quantity: number; unit: string }[] }
    // Simulate a loose item on milk-whole (packsNeeded: null) alongside fixed-pack items (packsNeeded: 1)
    return new Response(JSON.stringify({ items: request.items.map((i, index) => {
      const loose = i.ingredientCode === 'milk-whole'
      return {
        key: i.key,
        ingredientCode: i.ingredientCode,
        products: [{
          retailerCode: mixed === 'tesco' ? 'tesco' : mixed && i.ingredientCode !== 'egg-whole' ? 'asia-market' : 'dunnes',
          retailerName: mixed === 'tesco' ? 'Tesco' : mixed && i.ingredientCode !== 'egg-whole' ? 'Asia Market' : 'Dunnes',
          name: `Fixture ${i.ingredientCode}`,
          productUrl: mixed === 'tesco' ? `https://www.tesco.ie/shop/en-IE/products/${100000000 + index}` : mixed && i.ingredientCode !== 'egg-whole' ? `https://www.asiamarket.ie/products/fixture-${index}` : `https://www.dunnesstoresgrocery.com/product/fixture-id-${100000000 + index}`,
          packLabel: loose ? 'Loose; sold by weight' : 'Reviewed fixture pack',
          packsNeeded: loose ? null : 1,
          manualCheckRequired: loose,
          verifiedOn: '2026-11-24',
        }],
      }
    }) }))
  }))
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><MealPlanProvider><Routes>
    <Route path="/recipes/:recipeCode" element={<RecipeDetailsPage />} />
    <Route path="/groceries" element={<GroceriesPage />} />
  </Routes></MealPlanProvider></MemoryRouter></QueryClientProvider>)
}

beforeEach(() => { window.localStorage.clear(); vi.clearAllMocks(); vi.unstubAllGlobals() })

describe('unified recipe shopping and loose-pack confirmations', () => {
  it('calculates pack counts for base units, defaults loose items to one pack, and restores the shopping list', async () => {
    const user = userEvent.setup()
    const view = setup()
    await user.click(await screen.findByRole('button', { name: 'Create shopping list' }))
    expect(await screen.findByRole('heading', { name: 'Shopping list' })).toBeInTheDocument()
    expect(screen.getByText('Scrambled eggs · 2 servings')).toBeInTheDocument()
    for (const button of await screen.findAllByRole('button', { name: 'Choose product' })) await user.click(button)
    const shopAll = screen.getByRole('button', { name: 'Shop all (5 products)' })
    expect(shopAll).toBeEnabled()
    const input = screen.getByRole('spinbutton', { name: 'How many packs of Fixture milk-whole?' })
    expect(input).toHaveValue(1)
    await user.clear(input); await user.type(input, '2')
    await user.click(shopAll)
    expect(stageMultiRetailerCart).toHaveBeenCalledWith([{ retailerCode: 'dunnes', items: expect.any(Array) }])
    const persisted = JSON.parse(window.localStorage.getItem('meal-planner.visitor-plan')!)
    expect(persisted.version).toBe(VISITOR_PLAN_VERSION)
    expect(persisted.plan.selectedRecipe.code).toBe(code)
    expect(persisted.plan.groceries.some((i: { selectedProduct?: { confirmedPacks?: number } }) => i.selectedProduct?.confirmedPacks === 2)).toBe(true)
    view.unmount(); setup(false, '/groceries')
    expect(await screen.findByRole('heading', { name: 'Shopping list' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('spinbutton', { name: 'How many packs of Fixture milk-whole?' })).toHaveValue(2))
    expect(screen.getByRole('link', { name: '← Back to recipe' })).toHaveAttribute('href', `/recipes/${code}`)
  })

  it('shops multiple stores sequentially in one click and passes all selected items per store', async () => {
    const user = userEvent.setup(); setup(true)
    await user.click(await screen.findByRole('button', { name: 'Create shopping list' }))
    for (const button of await screen.findAllByRole('button', { name: 'Choose product' })) await user.click(button)
    const input = screen.getByRole('spinbutton', { name: 'How many packs of Fixture milk-whole?' })
    await user.clear(input); await user.type(input, '2')
    const cartSection = screen.getByRole('region', { name: 'Shopping cart action' })
    expect(cartSection).toHaveTextContent('5 products across Dunnes (1) → Asia Market (4)')
    await user.click(within(cartSection).getByRole('button', { name: 'Shop all (5 products)' }))
    expect(stageMultiRetailerCart).toHaveBeenCalledTimes(1)
    expect(stageMultiRetailerCart).toHaveBeenCalledWith([
      { retailerCode: 'dunnes', items: [expect.objectContaining({ productName: 'Fixture egg-whole', packs: 1 })] },
      { retailerCode: 'asia-market', items: expect.arrayContaining([expect.objectContaining({ productName: 'Fixture milk-whole', packs: 2 })]) },
    ])
    expect(screen.getByRole('status')).toHaveTextContent('Dunnes is open first (Dunnes → Asia Market)')
  })

  it('transfers one selected product while other ingredients remain unselected, including entered loose pack count', async () => {
    const user = userEvent.setup(); setup()
    await user.click(await screen.findByRole('button', { name: 'Create shopping list' }))
    const card = (await screen.findByText('Dunnes: Fixture milk-whole')).closest('article')!
    await user.click(within(card).getByRole('button', { name: 'Choose product' }))
    const input = screen.getByRole('spinbutton', { name: 'How many packs of Fixture milk-whole?' })
    expect(input).toHaveValue(1)
    const transfer = screen.getByRole('button', { name: 'Shop all (1 product)' })
    expect(transfer).toBeEnabled()
    expect(screen.getAllByRole('button', { name: 'Choose product' })).toHaveLength(4)
    await user.clear(input); await user.type(input, '2')
    expect(transfer).toBeEnabled()
    await user.click(transfer)
    expect(stageMultiRetailerCart).toHaveBeenCalledWith([
      { retailerCode: 'dunnes', items: [expect.objectContaining({ productName: 'Fixture milk-whole', packs: 2 })] },
    ])
    expect(screen.getByRole('list', { name: 'Grocery items' }).children).toHaveLength(5)
  })

  it('blocks invalid counts for a loose product and uses one pack when left blank', async () => {
    const user = userEvent.setup(); setup()
    await user.click(await screen.findByRole('button', { name: 'Create shopping list' }))
    const card = (await screen.findByText('Dunnes: Fixture milk-whole')).closest('article')!
    await user.click(within(card).getByRole('button', { name: 'Choose product' }))
    const input = screen.getByRole('spinbutton', { name: 'How many packs of Fixture milk-whole?' })
    const transfer = screen.getByRole('button', { name: 'Shop all (1 product)' })
    for (const value of ['0', '1.5', '51']) {
      await user.clear(input); await user.type(input, value)
      expect(input).toHaveAttribute('aria-invalid', 'true')
      expect(transfer).toBeDisabled()
    }
    await user.clear(input)
    expect(transfer).toBeEnabled()
    await user.tab()
    expect(input).toHaveValue(1)
    await user.click(transfer)
    expect(stageMultiRetailerCart).toHaveBeenCalledWith([
      { retailerCode: 'dunnes', items: [expect.objectContaining({ packs: 1 })] },
    ])
  })

  it('stages Tesco with calculated quantities and reports helper failures', async () => {
    const user = userEvent.setup(); setup('tesco')
    await user.click(await screen.findByRole('button', { name: 'Create shopping list' }))
    for (const button of await screen.findAllByRole('button', { name: 'Choose product' })) await user.click(button)
    vi.mocked(stageMultiRetailerCart).mockResolvedValueOnce({ status: 'not-connected' })
    await user.click(screen.getByRole('button', { name: 'Shop all (5 products)' }))
    expect(stageMultiRetailerCart).toHaveBeenCalledTimes(1)
    expect(stageMultiRetailerCart).toHaveBeenCalledWith([
      { retailerCode: 'tesco', items: expect.arrayContaining([expect.objectContaining({ packs: 1 })]) },
    ])
    expect(screen.getByRole('status')).toHaveTextContent('Cart Helper didn’t respond')
  })
})
