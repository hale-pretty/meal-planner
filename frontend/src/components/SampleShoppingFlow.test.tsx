import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MealPlanProvider } from '../MealPlanProvider'
import RecipeDetailsPage from './RecipeDetailsPage'
import GroceriesPage from './GroceriesPage'
import { unifiedRecipes } from '../test/sampleFixtures'
import { stageMultiRetailerCart, stageRetailerCart } from '../retailerCartBridge'
import { VISITOR_PLAN_VERSION } from '../visitorPlanStorage'

vi.mock('../retailerCartBridge', async importOriginal => ({
  ...await importOriginal<typeof import('../retailerCartBridge')>(),
  stageRetailerCart: vi.fn().mockResolvedValue({ status: 'started' }),
  stageMultiRetailerCart: vi.fn().mockResolvedValue({ status: 'started' }),
}))

const code = 'us-scrambled-eggs'
const recipe = unifiedRecipes.find(r => r.code === code)!

function setup(mixed: boolean | 'tesco' = false, path = `/recipes/${code}`) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url === `/api/v1/recipes/${code}`) return new Response(JSON.stringify(recipe))
    if (url === '/api/v1/options') return new Response(JSON.stringify({ cuisines: [], mealTypes: [], diets: [], servings: { min: 1, max: 8 }, maxCookingTimeMinutes: [], ingredients: [], retailers: [{ code: 'dunnes', name: 'Dunnes' }, { code: 'asia-market', name: 'Asia Market' }, { code: 'tesco', name: 'Tesco' }], generationMode: 'sample', defaults: { cuisine: 'any', mealType: 'dinner', servings: 2, maxCookingTimeMinutes: 30, diet: 'none', excludedIngredientCodes: [], retailerCode: null } }))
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
    await user.selectOptions(screen.getByRole('combobox', { name: 'Shop at' }), 'dunnes')
    expect(screen.getByRole('button', { name: /Add .* to Dunnes cart/ })).toBeEnabled()
    const input = screen.getByRole('spinbutton', { name: 'How many packs of Fixture milk-whole?' })
    expect(input).toHaveValue(1)
    await user.clear(input); await user.type(input, '2')
    await user.click(screen.getByRole('button', { name: 'Choose products for me (5)' }))
    expect(input).toHaveValue(2)
    await user.click(screen.getByRole('button', { name: /Add .* to Dunnes cart/ }))
    expect(stageRetailerCart).toHaveBeenCalledWith('dunnes', expect.any(Array))
    const persisted = JSON.parse(window.localStorage.getItem('meal-planner.visitor-plan')!)
    expect(persisted.version).toBe(VISITOR_PLAN_VERSION)
    expect(persisted.plan.selectedRecipe.code).toBe(code)
    expect(persisted.plan.groceries.some((i: { selectedProduct?: { confirmedPacks?: number } }) => i.selectedProduct?.confirmedPacks === 2)).toBe(true)
    view.unmount(); setup(false, '/groceries')
    expect(await screen.findByRole('heading', { name: 'Shopping list' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('spinbutton', { name: 'How many packs of Fixture milk-whole?' })).toHaveValue(2))
    expect(screen.getByRole('link', { name: '← Back to recipe' })).toHaveAttribute('href', `/recipes/${code}`)
  })

  it('groups purchases by store and stages only the Asia Market selection', async () => {
    const user = userEvent.setup(); setup(true)
    await user.click(await screen.findByRole('button', { name: 'Create shopping list' }))
    for (const button of await screen.findAllByRole('button', { name: 'Choose product' })) await user.click(button)
    const input = screen.getByRole('spinbutton', { name: 'How many packs of Fixture milk-whole?' })
    await user.clear(input); await user.type(input, '2')
    expect(screen.getByRole('region', { name: 'Purchases by retailer' })).toHaveTextContent('Asia Market')
    expect(screen.getByText('Every needed ingredient has a product and pack count.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Add .* to Asia Market cart/ }))
    expect(stageRetailerCart).toHaveBeenCalledTimes(1)
    expect(stageRetailerCart).toHaveBeenCalledWith('asia-market', expect.arrayContaining([expect.objectContaining({ packs: 2 })]))
    expect(vi.mocked(stageRetailerCart).mock.calls[0][1].every(item => item.productUrl.startsWith('https://www.asiamarket.ie/'))).toBe(true)
  })

  it('transfers one selected product while other ingredients remain unselected, including entered loose pack count', async () => {
    const user = userEvent.setup(); setup()
    await user.click(await screen.findByRole('button', { name: 'Create shopping list' }))
    const card = (await screen.findByText('Dunnes: Fixture milk-whole')).closest('article')!
    await user.click(within(card).getByRole('button', { name: 'Choose product' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Shop at' }), 'dunnes')
    const input = screen.getByRole('spinbutton', { name: 'How many packs of Fixture milk-whole?' })
    expect(input).toHaveValue(1)
    const transfer = screen.getByRole('button', { name: 'Add 1 product to Dunnes cart' })
    expect(transfer).toBeEnabled()
    expect(screen.getAllByRole('button', { name: 'Choose product' })).toHaveLength(4)
    await user.clear(input); await user.type(input, '2')
    expect(transfer).toBeEnabled()
    await user.click(transfer)
    expect(stageRetailerCart).toHaveBeenCalledWith('dunnes', [expect.objectContaining({ productName: 'Fixture milk-whole', packs: 2 })])
    expect(screen.getByRole('list', { name: 'Grocery items' }).children).toHaveLength(5)
  })

  it('bulk-selects only products from Dunnes, leaving other-store choices for later', async () => {
    const user = userEvent.setup(); setup(true)
    await user.click(await screen.findByRole('button', { name: 'Create shopping list' }))
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Shop at' }), 'dunnes')
    await user.click(await screen.findByRole('button', { name: 'Choose products for me (1)' }))
    expect(screen.getByRole('button', { name: 'Add 1 product to Dunnes cart' })).toBeEnabled()
    const plan = JSON.parse(window.localStorage.getItem('meal-planner.visitor-plan')!).plan
    const selected = plan.groceries.filter((i: { selectedProduct?: unknown }) => i.selectedProduct)
    expect(selected).toHaveLength(1)
    expect(selected[0].selectedProduct.productUrl).toContain('www.dunnesstoresgrocery.com')
    await user.click(screen.getByRole('button', { name: 'Add 1 product to Dunnes cart' }))
    expect(stageRetailerCart).toHaveBeenCalledWith('dunnes', [expect.objectContaining({ productName: 'Fixture egg-whole', packs: 1 })])
  })

  it('blocks invalid counts for a loose product and uses one pack when left blank', async () => {
    const user = userEvent.setup(); setup()
    await user.click(await screen.findByRole('button', { name: 'Create shopping list' }))
    const card = (await screen.findByText('Dunnes: Fixture milk-whole')).closest('article')!
    await user.click(within(card).getByRole('button', { name: 'Choose product' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Shop at' }), 'dunnes')
    const input = screen.getByRole('spinbutton', { name: 'How many packs of Fixture milk-whole?' })
    const transfer = screen.getByRole('button', { name: 'Add 1 product to Dunnes cart' })
    for (const value of ['0', '1.5', '51']) {
      await user.clear(input); await user.type(input, value)
      expect(input).toHaveAttribute('aria-invalid', 'true')
      expect(screen.getByRole('button', { name: /Add .* to Dunnes cart/ })).toBeDisabled()
    }
    await user.clear(input)
    expect(transfer).toBeEnabled()
    await user.tab()
    expect(input).toHaveValue(1)
    await user.click(transfer)
    expect(stageRetailerCart).toHaveBeenCalledWith('dunnes', [expect.objectContaining({ packs: 1 })])
  })

  it('stages Tesco independently with calculated quantities and reports helper failures', async () => {
    const user = userEvent.setup(); setup('tesco')
    await user.click(await screen.findByRole('button', { name: 'Create shopping list' }))
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Shop at' }), 'tesco')
    await user.click(await screen.findByRole('button', { name: 'Choose products for me (5)' }))
    vi.mocked(stageRetailerCart).mockResolvedValueOnce({ status: 'not-connected' })
    await user.click(screen.getByRole('button', { name: 'Add 5 products to Tesco cart' }))
    expect(stageRetailerCart).toHaveBeenCalledTimes(1)
    expect(stageRetailerCart).toHaveBeenCalledWith('tesco', expect.arrayContaining([expect.objectContaining({ packs: 1 })]))
    expect(screen.getByRole('status')).toHaveTextContent('reload the updated extension')
  })

  it('does not let an invalid Asia Market count block a valid Dunnes transfer', async () => {
    const user = userEvent.setup(); setup(true)
    await user.click(await screen.findByRole('button', { name: 'Create shopping list' }))
    for (const button of await screen.findAllByRole('button', { name: 'Choose product' })) await user.click(button)
    const input = screen.getByRole('spinbutton', { name: 'How many packs of Fixture milk-whole?' })
    await user.clear(input); await user.type(input, '0')
    expect(screen.getByRole('button', { name: /Add all .* products \(2 stores\)/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Add .* to Asia Market cart/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Add 1 product to Dunnes cart' })).toBeEnabled()
  })

  it('shops multiple stores sequentially in a single click when selections span Dunnes and Asia Market', async () => {
    const user = userEvent.setup(); setup(true)
    await user.click(await screen.findByRole('button', { name: 'Create shopping list' }))
    for (const button of await screen.findAllByRole('button', { name: 'Choose product' })) await user.click(button)
    const multiSection = screen.getByRole('region', { name: 'Multi-store cart actions' })
    expect(multiSection).toHaveTextContent('Dunnes (1) → Asia Market (4)')
    await user.click(within(multiSection).getByRole('button', { name: 'Add all 5 products (2 stores)' }))
    expect(stageMultiRetailerCart).toHaveBeenCalledTimes(1)
    expect(stageMultiRetailerCart).toHaveBeenCalledWith([
      { retailerCode: 'dunnes', items: [expect.objectContaining({ productName: 'Fixture egg-whole', packs: 1 })] },
      { retailerCode: 'asia-market', items: expect.arrayContaining([expect.objectContaining({ productName: 'Fixture milk-whole', packs: 1 })]) },
    ])
    expect(screen.getByRole('status')).toHaveTextContent('Dunnes is open first (Dunnes → Asia Market)')
  })
})
