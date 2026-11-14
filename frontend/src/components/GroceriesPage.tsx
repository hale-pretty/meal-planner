import { Link } from 'react-router'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useMealPlan } from '../useMealPlan'
import type { GroceryStatus } from '../groceries'
import { formatQuantity } from '../recipeQuantities'
import { fetchOptions } from '../api/options'
import { fetchProductMatches } from '../api/productMatches'
import { stageDunnesCart } from '../dunnesCartBridge'
import { Badge, Icon } from './Design'

export default function GroceriesPage() {
  const { selectedRecipe, servings, groceries, setGroceries, setSelectedProduct } = useMealPlan()
  const [retailerFilter, setRetailerFilter] = useState('')
  const [cartStatus, setCartStatus] = useState<string | null>(null)
  const [cartBusy, setCartBusy] = useState(false)
  const retailerCode = retailerFilter || null
  const options = useQuery({ queryKey: ['options'], queryFn: ({ signal }) => fetchOptions(signal), retry: false, staleTime: 5 * 60 * 1000 })
  const items = groceries.filter((item) => item.status === 'needed').map(({ key, code, quantity, unit }) => ({ key, ingredientCode: code, quantity, unit }))
  const matches = useQuery({
    queryKey: ['product-matches', retailerCode, items],
    queryFn: ({ signal }) => fetchProductMatches({ items, retailerCode }, signal),
    enabled: items.length > 0,
    retry: false,
  })
  const matchesByKey = new Map((matches.data?.items ?? []).map((item) => [item.key, item.products]))
  const selectedDunnesItems = groceries.flatMap((grocery) => {
    if (grocery.status !== 'needed' || grocery.selectedProduct?.retailerCode !== 'dunnes') return []
    const product = (matchesByKey.get(grocery.key) ?? []).find((candidate) => candidate.productUrl === grocery.selectedProduct?.productUrl)
    if (!product || product.packsNeeded === null || product.manualCheckRequired) return []
    return [{ key: grocery.key, product, payload: { ingredientName: grocery.name, productName: product.name, productUrl: product.productUrl, packs: product.packsNeeded } }]
  })
  const bulkSelectable = retailerCode === 'dunnes' && matches.data
    ? groceries.flatMap((grocery) => {
      if (grocery.status !== 'needed') return []
      const candidates = matchesByKey.get(grocery.key) ?? []
      const selected = candidates.find((candidate) => candidate.productUrl === grocery.selectedProduct?.productUrl)
      const product = selected && selected.packsNeeded !== null && !selected.manualCheckRequired
        ? selected
        : candidates.find((candidate) => candidate.packsNeeded !== null && !candidate.manualCheckRequired)
      return product ? [{ key: grocery.key, product }] : []
    }) : []
  const selectAllEligible = () => {
    bulkSelectable.forEach(({ key, product }) => setSelectedProduct(key, { retailerCode: 'dunnes', productUrl: product.productUrl }))
    setCartStatus(null)
  }
  const sendToDunnes = async () => {
    if (cartBusy) return
    setCartBusy(true)
    setCartStatus('Sending your selected products to Dunnes…')
    try {
      const result = await stageDunnesCart(selectedDunnesItems.map(({ payload }) => payload))
      setCartStatus(result.status === 'started'
        ? 'Dunnes is open. Keep that tab open while the helper adds your products. When it says “Finished”, check your basket before checkout.'
        : result.status === 'not-connected'
          ? 'Dunnes Cart Helper isn’t connected. Enable or reload the extension, then refresh this page and try again.'
          : result.reason ?? 'These products couldn’t be sent to Dunnes. Check your selections and try again.')
    } finally {
      setCartBusy(false)
    }
  }
  const updateStatus = (key: string, status: GroceryStatus) => setGroceries((items) => items.map((item) => item.key === key ? { ...item, status: item.status === status ? 'needed' : status } : item))
  return <section className="grocery-page">
    <Link to={selectedRecipe ? `/recipes/${selectedRecipe.code}` : '/'} className="back-link">← {selectedRecipe ? 'Back to recipe' : 'Back to meal ideas'}</Link>
    <div className="grocery-heading"><div><p className="eyebrow">BUY WHAT YOU NEED</p><h1 className="page-title">Shopping list</h1>
    {selectedRecipe ? <p className="mt-2 text-muted">{selectedRecipe.name} · {servings ?? selectedRecipe.servings} {(servings ?? selectedRecipe.servings) === 1 ? 'serving' : 'servings'}</p> : <p className="mt-3 text-muted">Ingredients from your chosen recipe will appear here.</p>}
    </div><span className="grocery-heading-icon"><Icon name="bag" /></span></div>
    {groceries.length === 0 && <div className="panel empty-state"><span className="empty-icon"><Icon name="bag" /></span><h2>Your list starts with a recipe.</h2><p>Pick something you’d like to cook. Open the recipe and choose “Create shopping list”.</p><Link to="/" className="button-primary">Explore meal ideas <Icon name="arrow" /></Link></div>}
    {groceries.length > 0 && <>
      <div className="grocery-overview panel"><div><p className="eyebrow">CHECK BEFORE YOU SHOP</p><h2>Shop for what’s missing.</h2><p>Mark ingredients you have, then choose products for the ones you need.</p></div><div className="grocery-counts"><span><b>{items.length}</b> to buy</span><span><b>{groceries.length - items.length}</b> on hand</span></div></div>
      <div className="panel grocery-list-panel">
      <div className="shopping-toolbar">
        <label className="font-medium text-ink" htmlFor="retailer-filter">Shop at</label>
        <select id="retailer-filter" value={retailerFilter} onChange={(event) => setRetailerFilter(event.target.value)} className="rounded-lg border border-line-strong px-3 py-2">
          <option value="">All supported retailers</option>
          {(options.data?.retailers ?? []).map((retailer) => <option key={retailer.code} value={retailer.code}>{retailer.name}</option>)}
        </select>
      </div>
      {retailerCode === 'dunnes' && matches.data && <section aria-label="Dunnes cart actions" className="mt-5 rounded-xl bg-orange-wash p-4">
        <h3 className="font-semibold text-ink">Dunnes cart</h3>
        <p className="mt-1 text-sm text-ink">Choose products below, then add them to your Dunnes cart. Keep the Dunnes tab open while the helper adds the packs you need. If it pauses, check the extension popup. Review your basket before checkout.</p>
        <div className="mt-3 flex flex-wrap gap-3">
          <button type="button" onClick={selectAllEligible} disabled={bulkSelectable.length === 0} className="rounded-lg border border-primary px-3 py-2 text-sm font-semibold text-primary-hover disabled:cursor-not-allowed disabled:opacity-50">Choose products for me ({bulkSelectable.length})</button>
          <button type="button" onClick={() => void sendToDunnes()} disabled={selectedDunnesItems.length === 0 || cartBusy} className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{cartBusy ? 'Adding products…' : `Add ${selectedDunnesItems.length} ${selectedDunnesItems.length === 1 ? 'product' : 'products'} to Dunnes cart`}</button>
        </div>
        {cartStatus && <p role="status" className="mt-3 text-sm text-ink">{cartStatus}</p>}
        {selectedDunnesItems.length < groceries.filter((item) => item.status === 'needed' && item.selectedProduct?.retailerCode === 'dunnes').length && <p className="mt-2 text-sm text-amber-900">Some selected products need a quantity check and won’t be added automatically. Open their store links to check pack sizes and add them yourself.</p>}
      </section>}
      <div className="list-section-heading"><h2>On your list</h2><Badge sage>{groceries.length} {groceries.length === 1 ? 'ingredient' : 'ingredients'}</Badge></div>
      {matches.isPending && items.length > 0 && <p role="status" className="mt-4 text-muted">Looking for products for your ingredients…</p>}
      {matches.isError && <div className="mt-4" role="alert"><p className="text-amber-900">We couldn’t load store products. Your shopping list is unchanged.</p><button type="button" onClick={() => void matches.refetch()} disabled={matches.isFetching} className="mt-2 font-semibold text-primary underline">{matches.isFetching ? 'Retrying…' : 'Retry products'}</button></div>}
      <ul aria-label="Grocery items" className="grocery-items">{groceries.map((item) => <li key={item.key} className={`grocery-item${item.status !== 'needed' ? ' is-handled' : ''}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className={item.status !== 'needed' ? 'text-muted line-through' : 'text-ink'}>{formatQuantity(item.quantity)} {item.unit} {item.name}{item.form ? `, ${item.form}` : ''}</span>
          <button type="button" aria-pressed={item.status === 'have-it'} onClick={() => updateStatus(item.key, 'have-it')} className="have-it-button">{item.status === 'have-it' ? 'Have it ✓' : 'Have it'}</button>
        </div>
        {item.status === 'needed' && matches.data && <div className="mt-3 space-y-3">
          {(matchesByKey.get(item.key) ?? []).length === 0
            ? <p className="text-sm text-muted">No store product listed for this ingredient. Keep it on your list to find when you shop.</p>
            : (matchesByKey.get(item.key) ?? []).map((product) => {
              const selected = item.selectedProduct?.productUrl === product.productUrl
              return <article key={product.productUrl} className={`product-card${selected ? ' is-selected' : ''}`}>
                <p className="font-semibold text-ink">{product.retailerName}: {product.name}</p>
                <p className="mt-1 text-sm text-muted">{product.packLabel}{product.packsNeeded !== null ? ` · ${product.packsNeeded} pack${product.packsNeeded === 1 ? '' : 's'} needed` : ' · Check how much you need'}</p>
                <p className="mt-1 text-xs text-muted">Product link checked {product.verifiedOn}</p>
                {product.manualCheckRequired && <p className="mt-2 text-sm text-amber-900">Check the pack size against your recipe quantity before buying.</p>}
                <div className="mt-3 flex flex-wrap items-center gap-4">
                  <a href={product.productUrl} target="_blank" rel="noreferrer" className="font-semibold text-primary underline">View at {product.retailerName}</a>
                  <button type="button" aria-pressed={selected} onClick={() => setSelectedProduct(item.key, selected ? null : { retailerCode: product.retailerCode, productUrl: product.productUrl })} className="product-select">{selected ? 'Selected ✓' : 'Choose product'}</button>
                </div>
              </article>
            })}
        </div>}
      </li>)}</ul>
      </div>
    </>}
  </section>
}
