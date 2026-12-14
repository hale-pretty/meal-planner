import { Link } from 'react-router'
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useMealPlan } from '../useMealPlan'
import type { GroceryStatus, SelectedProduct } from '../groceries'
import { formatQuantity } from '../recipeQuantities'
import { fetchOptions } from '../api/options'
import { fetchProductMatches, type ProductMatch } from '../api/productMatches'
import { cartRetailers, isCartRetailer, stageMultiRetailerCart, stageRetailerCart, type CartRetailerCode } from '../retailerCartBridge'
import { Badge, Icon } from './Design'

const packDraftKey = (key: string, product: { retailerCode: string; productUrl: string }) => JSON.stringify([key, product.retailerCode, product.productUrl])
const validPacks = (packs: number) => Number.isSafeInteger(packs) && packs >= 1 && packs <= 50
function purchasePacks(product: ProductMatch | undefined, selected: SelectedProduct | undefined, draft?: string): number | null {
  if (!product) return null
  const packs = product.packsNeeded ?? (draft !== undefined && draft.trim() !== '' ? Number(draft) : selected?.confirmedPacks ?? 1)
  return validPacks(packs) ? packs : null
}

export default function GroceriesPage() {
  const { selectedRecipe, servings, preferences, groceries, setGroceries, setSelectedProduct } = useMealPlan()
  const [retailerFilter, setRetailerFilter] = useState('')
  const [cartStatus, setCartStatus] = useState<string | null>(null)
  const [cartStatusWarning, setCartStatusWarning] = useState(false)
  const [cartBusy, setCartBusy] = useState(false)
  const [packDrafts, setPackDrafts] = useState<Record<string, string>>({})
  const [showUnselectedByKey, setShowUnselectedByKey] = useState<Record<string, boolean>>({})
  const [deselectedByKey, setDeselectedByKey] = useState<Record<string, boolean>>({})
  const autoSelectedRef = useRef<Set<string>>(new Set())
  const retailerCode = retailerFilter || null
  const displayServings = selectedRecipe ? (servings ?? selectedRecipe.servings) : null
  const recipeDiet = preferences?.diet && preferences.diet !== 'none'
    ? preferences.diet
    : selectedRecipe?.dietLabels[0] ?? null
  const recipeContext = selectedRecipe && displayServings !== null
    ? {
        code: selectedRecipe.code,
        name: selectedRecipe.name,
        cuisine: selectedRecipe.cuisine,
        servings: displayServings,
        ...(recipeDiet ? { diet: recipeDiet } : {}),
      }
    : null
  const options = useQuery({ queryKey: ['options'], queryFn: ({ signal }) => fetchOptions(signal), retry: false, staleTime: 5 * 60 * 1000 })
  const items = groceries.filter((item) => item.status === 'needed').map((item) => {
    const note = item.note
      ?? selectedRecipe?.ingredients.find((ing) => ing.code === item.code && (ing.form ?? null) === (item.form ?? null))?.note
      ?? null
    return {
      key: item.key,
      ingredientCode: item.code,
      quantity: item.quantity,
      unit: item.unit,
      ...(note ? { note } : {}),
    }
  })
  const matches = useQuery({
    queryKey: ['product-matches', items, recipeContext],
    queryFn: ({ signal }) => fetchProductMatches({
      items,
      retailerCode: null,
      ...(recipeContext ? { recipe: recipeContext } : {}),
    }, signal),
    enabled: items.length > 0,
    retry: false,
  })

  useEffect(() => {
    if (!matches.data) return
    const byKey = new Map(matches.data.items.map((entry) => [entry.key, entry.products]))
    for (const grocery of groceries) {
      const autoKey = `${selectedRecipe?.code ?? ''}\u0000${grocery.key}`
      if (grocery.status !== 'needed') continue
      if (grocery.selectedProduct) {
        autoSelectedRef.current.add(autoKey)
        continue
      }
      if (autoSelectedRef.current.has(autoKey)) continue
      const candidates = byKey.get(grocery.key) ?? []
      const recommended = candidates.find((p) => p.recommended === true && (p.packsNeeded === null || validPacks(p.packsNeeded)))
      if (recommended) {
        autoSelectedRef.current.add(autoKey)
        setSelectedProduct(grocery.key, { retailerCode: recommended.retailerCode, productUrl: recommended.productUrl })
      }
    }
  }, [matches.data, groceries, selectedRecipe?.code, setSelectedProduct])

  const matchesByKey = new Map((matches.data?.items ?? []).map((item) => [item.key, item.products]))
  const reasonsByKey = new Map((matches.data?.items ?? []).map((item) => [item.key, item.assistantReason ?? null]))
  const purchases = groceries.filter(g => g.status === 'needed').map(grocery => {
    const product = (matchesByKey.get(grocery.key) ?? []).find(p => p.productUrl === grocery.selectedProduct?.productUrl && p.retailerCode === grocery.selectedProduct?.retailerCode)
    const packs = purchasePacks(product, grocery.selectedProduct, product ? packDrafts[packDraftKey(grocery.key, product)] : undefined)
    return { grocery, product, packs }
  })
  const complete = !matches.isFetching && !matches.isError && purchases.length > 0 && purchases.every(p => p.product && Number.isInteger(p.packs) && p.packs! >= 1 && p.packs! <= 50)
  const grouped = new Map<string, { name: string; products: Map<string, { name: string; url: string; packs: number }> }>()
  for (const { product, packs } of purchases) {
    if (!product || !packs) continue
    const store = grouped.get(product.retailerCode) ?? { name: product.retailerName, products: new Map() }
    const previous = store.products.get(product.productUrl)
    store.products.set(product.productUrl, { name: product.name, url: product.productUrl, packs: (previous?.packs ?? 0) + packs })
    grouped.set(product.retailerCode, store)
  }
  const cartStores = retailerCode && isCartRetailer(retailerCode) ? [retailerCode] : [...new Set(purchases.map(p => p.grocery.selectedProduct?.retailerCode).filter((code): code is string => Boolean(code)))].filter(isCartRetailer)
  const payloadFor = (code: CartRetailerCode) => [...(grouped.get(code)?.products.values() ?? [])].map(p => ({ ingredientName: p.name.slice(0, 120), productName: p.name, productUrl: p.url, packs: p.packs }))
  const canTransfer = (code: CartRetailerCode) => {
    const selected = purchases.filter(p => p.grocery.selectedProduct?.retailerCode === code)
    const payload = payloadFor(code)
    return matches.isSuccess && !matches.isFetching && payload.length > 0 && payload.length <= 50
      && selected.every(p => p.product?.retailerCode === code && p.packs !== null && validPacks(p.packs)) && payload.every(p => validPacks(p.packs))
  }
  const canTransferAll = cartStores.length > 1 && cartStores.every(canTransfer)
  const totalMultiProducts = cartStores.reduce((sum, code) => sum + payloadFor(code).length, 0)
  const bulkSelectable = (code: CartRetailerCode) => matches.data
    ? groceries.flatMap((grocery) => {
      if (grocery.status !== 'needed') return []
      const candidates = (matchesByKey.get(grocery.key) ?? []).filter(p => p.retailerCode === code)
      const selected = candidates.find((candidate) => candidate.productUrl === grocery.selectedProduct?.productUrl)
      const eligible = (candidate: ProductMatch) => candidate.packsNeeded === null || validPacks(candidate.packsNeeded)
      const product = selected && eligible(selected) ? selected : candidates.find(eligible)
      return product ? [{ key: grocery.key, product }] : []
    }) : []
  const chooseProduct = (key: string, product: SelectedProduct | null) => {
    setPackDrafts(drafts => Object.fromEntries(Object.entries(drafts).filter(([draftKey]) => JSON.parse(draftKey)[0] !== key)))
    setDeselectedByKey(prev => ({ ...prev, [key]: product === null }))
    if (product) setShowUnselectedByKey(prev => ({ ...prev, [key]: false }))
    setSelectedProduct(key, product)
    setCartStatus(null)
  }
  const toggleShowUnselected = (key: string) => {
    setShowUnselectedByKey(prev => ({ ...prev, [key]: !prev[key] }))
  }
  const selectAllEligible = (code: CartRetailerCode) => {
    bulkSelectable(code).forEach(({ key, product }) => {
      const current = groceries.find(g => g.key === key)?.selectedProduct
      if (current?.retailerCode !== product.retailerCode || current.productUrl !== product.productUrl) chooseProduct(key, { retailerCode: product.retailerCode, productUrl: product.productUrl })
    })
    setCartStatus(null)
  }
  const sendAllStores = async () => {
    if (cartBusy || !canTransferAll) return
    const batches = cartStores.map((code) => ({ retailerCode: code, items: payloadFor(code) }))
    const names = cartStores.map((code) => cartRetailers[code])
    setCartBusy(true)
    setCartStatusWarning(false)
    setCartStatus(`Sending your selected products to ${names.join(' → ')}…`)
    try {
      const result = await stageMultiRetailerCart(batches)
      setCartStatusWarning(result.status !== 'started')
      setCartStatus(result.status === 'started'
        ? `${names[0]} is open first (${names.join(' → ')}). Keep each store tab open while the helper adds your products one store at a time, then check your baskets before checkout.`
        : result.status === 'not-connected'
          ? `Cart Helper didn’t respond. In chrome://extensions click Reload on “Meal Planner Cart Helper”, then refresh this page (Cmd+R) and click Add all again.`
          : result.reason ?? `These products couldn’t be sent to your stores. Check your selections and try again.`)
    } finally {
      setCartBusy(false)
    }
  }
  const sendToStore = async (code: CartRetailerCode) => {
    if (cartBusy || !canTransfer(code)) return
    const name = cartRetailers[code]
    setCartBusy(true)
    setCartStatusWarning(false)
    setCartStatus(`Sending your selected products to ${name}…`)
    try {
      const result = await stageRetailerCart(code, payloadFor(code))
      setCartStatusWarning(result.status !== 'started')
      setCartStatus(result.status === 'started'
        ? `${name} is open. Keep that tab open while the helper adds your products. When it says “Finished”, check your basket before checkout.`
        : result.status === 'not-connected'
          ? `Cart Helper isn’t connected for ${name}. Enable or reload the updated extension and allow access to this store, then refresh this page and try again.`
          : result.reason ?? `These products couldn’t be sent to ${name}. Check your selections and try again.`)
    } finally {
      setCartBusy(false)
    }
  }
  const updateStatus = (key: string, status: GroceryStatus) => setGroceries((items) => items.map((item) => item.key === key ? { ...item, status: item.status === status ? 'needed' : status } : item))
  const isLoadingMatches = (matches.isPending || matches.isFetching) && items.length > 0
  return <section className="grocery-page">
    <Link to={selectedRecipe ? `/recipes/${selectedRecipe.code}` : '/'} className="back-link">← {selectedRecipe ? 'Back to recipe' : 'Back to meal ideas'}</Link>
    <div className="grocery-heading"><div><p className="eyebrow">BUY WHAT YOU NEED</p><h1 className="page-title">Shopping list</h1>
    {selectedRecipe ? <p className="mt-2 text-muted">{selectedRecipe.name} · {displayServings} {displayServings === 1 ? 'serving' : 'servings'}</p> : <p className="mt-3 text-muted">Ingredients from your chosen recipe will appear here.</p>}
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
      {isLoadingMatches && <p role="status" aria-live="polite" className="mt-4 rounded-xl border border-line bg-orange-wash px-4 py-3 text-sm font-medium text-ink loading-label">Looking for products for your ingredients…</p>}
      {!isLoadingMatches && matches.data?.assistantNote && <p className="mt-4 rounded-xl bg-orange-wash px-4 py-3 text-sm text-ink">{matches.data.assistantNote}</p>}
      {matches.data && cartStores.length > 1 && (
        <section aria-label="Multi-store cart actions" className="mt-5 rounded-xl border border-primary/30 bg-orange-wash p-4">
          <h3 className="font-semibold text-ink">Shop {cartStores.length} stores in one click</h3>
          <p className="mt-1 text-sm text-ink">
            Adds your selected products one store at a time ({cartStores.map((code) => `${cartRetailers[code]} (${payloadFor(code).length})`).join(' → ')}), opening the next store automatically when the previous one finishes.
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void sendAllStores()}
              disabled={!canTransferAll || cartBusy}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {cartBusy ? 'Adding products…' : `Add all ${totalMultiProducts} products (${cartStores.length} stores)`}
            </button>
          </div>
          {!canTransferAll && !matches.isFetching && (
            <p className="mt-2 text-sm text-amber-900">Check your selected products and pack quantities across each store below before starting multi-store shopping.</p>
          )}
        </section>
      )}
      {cartStatus && cartStores.length > 1 && (
        <p role="status" className={`mt-3 rounded-xl px-4 py-3 text-sm ${cartStatusWarning ? 'notice notice-warning mb-0' : 'border border-line bg-[#f4f7f0] text-ink'}`}>
          {cartStatus}
        </p>
      )}
      {matches.data && cartStores.map(code => {
        const name = cartRetailers[code]
        const payload = payloadFor(code)
        const eligible = bulkSelectable(code)
        return <section key={code} aria-label={`${name} cart actions`} className="mt-5 rounded-xl bg-orange-wash p-4">
          <h3 className="font-semibold text-ink">{name} cart</h3>
          <p className="mt-1 text-sm text-ink">Choose products below, then add them to your {name} cart. Keep the {name} tab open while the helper adds the packs you need. Sign in at the store if needed. If it pauses, check the extension popup. Review your basket before checkout.</p>
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="button" onClick={() => selectAllEligible(code)} disabled={eligible.length === 0 || cartBusy} className="rounded-lg border border-primary px-3 py-2 text-sm font-semibold text-primary-hover disabled:cursor-not-allowed disabled:opacity-50">Choose products for me ({eligible.length})</button>
            <button type="button" onClick={() => void sendToStore(code)} disabled={!canTransfer(code) || cartBusy} className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{cartBusy ? 'Adding products…' : `Add ${payload.length} ${payload.length === 1 ? 'product' : 'products'} to ${name} cart`}</button>
          </div>
          <p className="mt-3 text-sm">Add your selected {name} products now; the rest of your list can be shopped separately. Items sold loose without a fixed pack size default to 1 pack; adjust below if needed.</p>
          {!canTransfer(code) && purchases.some(p => p.grocery.selectedProduct?.retailerCode === code) && !matches.isFetching && <p className="mt-2 text-sm text-amber-900">Check your selected {name} products and quantities. The helper accepts up to 50 products and 1–50 packs per product.</p>}
        </section>
      })}
      {cartStatus && cartStores.length <= 1 && (
        <p role="status" className={`mt-3 rounded-xl px-4 py-3 text-sm ${cartStatusWarning ? 'notice notice-warning mb-0' : 'border border-line bg-[#f4f7f0] text-ink'}`}>
          {cartStatus}
        </p>
      )}
      {grouped.size > 0 && <section aria-label="Purchases by retailer" className="mt-5">
        <h2 className="section-heading">Your purchases by store</h2>
        <p className="mt-2 text-muted">{complete ? 'Every needed ingredient has a product and pack count.' : 'Choose the remaining products when you’re ready. Each store can be shopped separately.'}</p>
        {[...grouped.entries()].map(([code, store]) => <div key={code} className="mt-4"><h3 className="font-semibold">{store.name}</h3>
          <ul>{[...store.products.values()].map(p => <li key={p.url}><a className="source-link" href={p.url} target="_blank" rel="noreferrer">{p.name}</a> · {p.packs} {p.packs === 1 ? 'pack' : 'packs'}</li>)}</ul>
        </div>)}
      </section>}
      <div className="list-section-heading"><h2>On your list</h2><Badge sage>{groceries.length} {groceries.length === 1 ? 'ingredient' : 'ingredients'}</Badge></div>
      {matches.isError && <div className="mt-4" role="alert"><p className="text-amber-900">We couldn’t load store products. Your shopping list is unchanged.</p><button type="button" onClick={() => void matches.refetch()} disabled={matches.isFetching} className="mt-2 font-semibold text-primary underline">{matches.isFetching ? 'Retrying…' : 'Retry products'}</button></div>}
      <ul aria-label="Grocery items" className="grocery-items">{groceries.map((item) => {
        const filteredProducts = (matchesByKey.get(item.key) ?? []).filter(p => !retailerCode || p.retailerCode === retailerCode)
        const isSelectedProduct = (product: ProductMatch) =>
          item.selectedProduct?.productUrl === product.productUrl && item.selectedProduct.retailerCode === product.retailerCode
        const pendingAutoPick = !item.selectedProduct && !deselectedByKey[item.key]
          ? filteredProducts.find((p) => p.recommended === true && (p.packsNeeded === null || validPacks(p.packsNeeded)))
          : undefined
        const activeSelected = filteredProducts.find(isSelectedProduct) ?? pendingAutoPick
        const unselectedCount = activeSelected
          ? filteredProducts.filter((p) => !(p.productUrl === activeSelected.productUrl && p.retailerCode === activeSelected.retailerCode)).length
          : 0
        const showUnselected = Boolean(showUnselectedByKey[item.key])
        const visibleProducts = activeSelected && !showUnselected
          ? [activeSelected]
          : filteredProducts

        return <li key={item.key} className={`grocery-item${item.status !== 'needed' ? ' is-handled' : ''}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className={item.status !== 'needed' ? 'text-muted line-through' : 'text-ink'}>{formatQuantity(item.quantity)} {item.unit} {item.name}{item.form ? `, ${item.form}` : ''}</span>
            <button type="button" aria-pressed={item.status === 'have-it'} onClick={() => updateStatus(item.key, 'have-it')} className="have-it-button">{item.status === 'have-it' ? 'Have it ✓' : 'Have it'}</button>
          </div>
          {item.status === 'needed' && isLoadingMatches && !matchesByKey.has(item.key) && (
            <div className="mt-3 rounded-xl border border-line bg-[#fffcf8] p-4" aria-hidden="true">
              <p className="text-xs font-medium text-muted loading-label">Matching store products…</p>
              <div className="mt-2 h-3 w-48 animate-pulse rounded bg-[#eee5d9]" />
            </div>
          )}
          {item.status === 'needed' && matches.data && (!isLoadingMatches || matchesByKey.has(item.key)) && <div className="mt-3 space-y-3">
            {reasonsByKey.get(item.key) && <p className="text-xs text-muted">{reasonsByKey.get(item.key)}</p>}
            {filteredProducts.length === 0
              ? <p className="text-sm text-muted">No reviewed product matches this store filter. Try all supported retailers; if a product is unavailable, check another store before shopping.</p>
              : <>
                {visibleProducts.map((product) => {
                  const selected = isSelectedProduct(product)
                  const draftKey = packDraftKey(item.key, product)
                  const draft = packDrafts[draftKey]
                  const effectivePacks = purchasePacks(product, item.selectedProduct, draft)
                  const invalidDraft = draft !== undefined && draft.trim() !== '' && !validPacks(Number(draft))
                  return <article key={product.productUrl} className={`product-card${selected ? ' is-selected' : ''}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-ink">{product.retailerName}: {product.name}</p>
                      {product.recommended && <Badge sage>Recommended</Badge>}
                    </div>
                    <p className="mt-1 text-sm text-muted">{product.packLabel}{product.packsNeeded !== null ? ` · ${product.packsNeeded} pack${product.packsNeeded === 1 ? '' : 's'} needed` : selected && effectivePacks === null ? ' · Check pack count' : ` · ${selected ? effectivePacks : 1} ${selected && effectivePacks !== 1 ? 'packs' : 'pack'}${!selected || item.selectedProduct?.confirmedPacks === undefined ? ' by default' : ''}`}</p>
                    <p className="mt-1 text-xs text-muted">Product link checked {product.verifiedOn}</p>
                    {product.manualCheckRequired && <p className="mt-2 text-sm text-amber-900">This item is sold loose without a fixed pack weight. We start with 1 pack; adjust it if needed.</p>}
                    {selected && (product.manualCheckRequired || product.packsNeeded === null) && <label className="mt-3 block font-medium">How many packs?
                      <input aria-label={`How many packs of ${product.name}?`} type="number" min="1" max="50" step="1" aria-invalid={invalidDraft || undefined} value={draft ?? String(item.selectedProduct?.confirmedPacks ?? 1)}
                        onChange={e => { const value = e.target.value; const n = Number(value); setPackDrafts(drafts => ({ ...drafts, [draftKey]: value })); setSelectedProduct(item.key, { retailerCode: product.retailerCode, productUrl: product.productUrl, ...(value.trim() !== '' && validPacks(n) ? { confirmedPacks: n } : {}) }); setCartStatus(null) }}
                        onBlur={() => { if (draft?.trim() === '') setPackDrafts(drafts => ({ ...drafts, [draftKey]: '1' })) }}
                        className="ml-3 w-24 rounded-lg border border-line-strong px-3 py-2" />
                      <span className="mt-1 block text-sm font-normal text-muted">Recipe amount: {formatQuantity(item.quantity)} {item.unit}. Product pack: {product.packLabel}. Defaults to 1 pack if you leave it blank. You can choose 1–50 packs.</span>
                      {invalidDraft && <span className="mt-1 block text-sm font-normal text-amber-900">Enter a whole number from 1 to 50, or leave blank to use 1 pack.</span>}
                    </label>}
                    <div className="mt-3 flex flex-wrap items-center gap-4">
                      <a href={product.productUrl} target="_blank" rel="noreferrer" className="font-semibold text-primary underline">View at {product.retailerName}</a>
                      <button type="button" aria-pressed={selected} onClick={() => chooseProduct(item.key, selected ? null : { retailerCode: product.retailerCode, productUrl: product.productUrl })} className="product-select">{selected ? 'Selected ✓' : 'Choose product'}</button>
                    </div>
                  </article>
                })}
                {activeSelected && unselectedCount > 0 && (
                  <button
                    type="button"
                    aria-expanded={showUnselected}
                    onClick={() => toggleShowUnselected(item.key)}
                    className="rounded-lg border border-line-strong bg-white px-3 py-2 text-xs font-semibold text-ink hover:bg-orange-wash"
                  >
                    {showUnselected ? 'Hide unselected' : `Show unselected (${unselectedCount})`}
                  </button>
                )}
              </>}
          </div>}
        </li>
      })}</ul>
      </div>
    </>}
  </section>
}
