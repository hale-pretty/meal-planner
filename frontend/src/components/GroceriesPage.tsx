import { Link } from 'react-router'
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useMealPlan } from '../useMealPlan'
import type { GroceryStatus, SelectedProduct } from '../groceries'
import { formatQuantity } from '../recipeQuantities'
import { fetchProductMatches, type ProductMatch } from '../api/productMatches'
import { cartRetailers, isCartRetailer, stageMultiRetailerCart, type CartRetailerCode } from '../retailerCartBridge'
import { Badge, Icon } from './Design'

const packDraftKey = (key: string, product: { retailerCode: string; productUrl: string }) => JSON.stringify([key, product.retailerCode, product.productUrl])
const validPacks = (packs: number) => Number.isSafeInteger(packs) && packs >= 1 && packs <= 50
function purchasePacks(product: ProductMatch | undefined, selected: SelectedProduct | undefined, draft?: string): number | null {
  if (!product) return null
  const packs = product.packsNeeded ?? (draft !== undefined && draft.trim() !== '' ? Number(draft) : selected?.confirmedPacks ?? 1)
  return validPacks(packs) ? packs : null
}

export default function GroceriesPage() {
  const { selectedRecipe, servings, mealPlan, mealPlanPreferences, preferences, groceries, setGroceries, setSelectedProduct } = useMealPlan()
  const [cartStatus, setCartStatus] = useState<string | null>(null)
  const [cartStatusWarning, setCartStatusWarning] = useState(false)
  const [cartBusy, setCartBusy] = useState(false)
  const [packDrafts, setPackDrafts] = useState<Record<string, string>>({})
  const [showUnselectedByKey, setShowUnselectedByKey] = useState<Record<string, boolean>>({})
  const [deselectedByKey, setDeselectedByKey] = useState<Record<string, boolean>>({})
  const autoSelectedRef = useRef<Set<string>>(new Set())
  const displayServings = selectedRecipe ? (servings ?? selectedRecipe.servings) : null
  const recipeDiet = preferences?.diet && preferences.diet !== 'none'
    ? preferences.diet
    : selectedRecipe?.dietLabels[0] ?? null
  const planCuisine = (mealPlanPreferences?.cuisines?.length ?? 0) > 0
    ? mealPlanPreferences.cuisines.join(', ')
    : (preferences?.cuisine && preferences.cuisine !== 'any' ? preferences.cuisine : 'mixed')
  const recipeContext = selectedRecipe && displayServings !== null
    ? {
        code: selectedRecipe.code,
        name: selectedRecipe.name,
        cuisine: selectedRecipe.cuisine,
        servings: displayServings,
        ...(recipeDiet ? { diet: recipeDiet } : {}),
      }
    : mealPlan && mealPlan.slots.length > 0
      ? {
          code: 'multi-meal-plan',
          name: `${mealPlan.days}-day meal plan (${mealPlan.slots.length} meals)`,
          cuisine: planCuisine,
          servings: mealPlan.slots[0].servings,
          ...(recipeDiet ? { diet: recipeDiet } : {}),
          mealCount: mealPlan.slots.length,
          planDays: mealPlan.days,
        }
      : null
  const neededItems = groceries.filter((item) => item.status === 'needed')
  const planIngredients = mealPlan?.slots.flatMap((slot) => slot.recipe.ingredients) ?? []
  const allRequestItems = groceries.map((item) => {
    const note = item.note
      ?? selectedRecipe?.ingredients.find((ing) => ing.code === item.code && (ing.form ?? null) === (item.form ?? null))?.note
      ?? planIngredients.find((ing) => ing.code === item.code && (ing.form ?? null) === (item.form ?? null))?.note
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
    queryKey: ['product-matches', allRequestItems, recipeContext],
    queryFn: ({ signal }) => fetchProductMatches({
      items: allRequestItems,
      retailerCode: null,
      ...(recipeContext ? { recipe: recipeContext } : {}),
    }, signal),
    enabled: neededItems.length > 0,
    staleTime: Infinity,
    retry: false,
  })

  useEffect(() => {
    if (!matches.data) return
    const byKey = new Map(matches.data.items.map((entry) => [entry.key, entry.products]))
    const planScope = selectedRecipe?.code ?? (mealPlan ? `plan-${mealPlan.days}x${mealPlan.mealsPerDay}` : '')
    for (const grocery of groceries) {
      const autoKey = `${planScope}\u0000${grocery.key}`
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
  }, [matches.data, groceries, selectedRecipe?.code, mealPlan, setSelectedProduct])

  const matchesByKey = new Map((matches.data?.items ?? []).map((item) => [item.key, item.products]))
  const reasonsByKey = new Map((matches.data?.items ?? []).map((item) => [item.key, item.assistantReason ?? null]))
  const purchases = groceries.filter(g => g.status === 'needed').map(grocery => {
    const product = (matchesByKey.get(grocery.key) ?? []).find(p => p.productUrl === grocery.selectedProduct?.productUrl && p.retailerCode === grocery.selectedProduct?.retailerCode)
    const packs = purchasePacks(product, grocery.selectedProduct, product ? packDrafts[packDraftKey(grocery.key, product)] : undefined)
    return { grocery, product, packs }
  })

  const grouped = new Map<string, { name: string; products: Map<string, { name: string; url: string; packs: number }> }>()
  for (const { product, packs } of purchases) {
    if (!product || !packs) continue
    const store = grouped.get(product.retailerCode) ?? { name: product.retailerName, products: new Map() }
    const previous = store.products.get(product.productUrl)
    store.products.set(product.productUrl, { name: product.name, url: product.productUrl, packs: (previous?.packs ?? 0) + packs })
    grouped.set(product.retailerCode, store)
  }

  const cartStores = [...new Set(purchases.map(p => p.grocery.selectedProduct?.retailerCode).filter((code): code is string => Boolean(code)))].filter(isCartRetailer)
  const payloadFor = (code: CartRetailerCode) => [...(grouped.get(code)?.products.values() ?? [])].map(p => ({ ingredientName: p.name.slice(0, 120), productName: p.name, productUrl: p.url, packs: p.packs }))
  const canTransferStore = (code: CartRetailerCode) => {
    const selected = purchases.filter(p => p.grocery.selectedProduct?.retailerCode === code)
    const payload = payloadFor(code)
    return matches.isSuccess && !matches.isFetching && payload.length > 0 && payload.length <= 50
      && selected.every(p => p.product?.retailerCode === code && p.packs !== null && validPacks(p.packs)) && payload.every(p => validPacks(p.packs))
  }
  const canShopAll = cartStores.length > 0 && cartStores.every(canTransferStore)
  const totalCartProducts = cartStores.reduce((sum, code) => sum + payloadFor(code).length, 0)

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

  const shopAllStores = async () => {
    if (cartBusy || !canShopAll) return
    const batches = cartStores.map((code) => ({ retailerCode: code, items: payloadFor(code) }))
    const names = cartStores.map((code) => cartRetailers[code])
    setCartBusy(true)
    setCartStatusWarning(false)
    setCartStatus(`Sending your selected products to ${names.join(' → ')}…`)
    try {
      const result = await stageMultiRetailerCart(batches)
      setCartStatusWarning(result.status !== 'started')
      setCartStatus(result.status === 'started'
        ? batches.length > 1
          ? `${names[0]} is open first (${names.join(' → ')}). Keep each store tab open while the helper adds your products one store at a time.`
          : `${names[0]} is open. Keep that tab open while the helper adds your products, then check your basket before checkout.`
        : result.status === 'not-connected'
          ? `Cart Helper didn’t respond. In chrome://extensions click Reload on “Meal Planner Cart Helper”, then refresh this page (Cmd+R) and try again.`
          : result.reason ?? `These products couldn’t be sent to your store cart. Check your selections and try again.`)
    } finally {
      setCartBusy(false)
    }
  }

  const updateStatus = (key: string, status: GroceryStatus) => setGroceries((items) => items.map((item) => item.key === key ? { ...item, status: item.status === status ? 'needed' : status } : item))
  const isLoadingMatches = (matches.isPending || matches.isFetching) && neededItems.length > 0

  return <section className="grocery-page">
    <Link to={selectedRecipe ? `/recipes/${selectedRecipe.code}` : '/'} className="back-link">← {selectedRecipe ? 'Back to recipe' : mealPlan ? 'Back to meal plan' : 'Back to meal ideas'}</Link>
    <div className="grocery-header">
      <div>
        <h1 className="page-title">Shopping list</h1>
        {selectedRecipe
          ? <p className="mt-1 text-sm text-muted tabular-nums">{selectedRecipe.name} · {displayServings} {displayServings === 1 ? 'serving' : 'servings'}</p>
          : mealPlan && mealPlan.slots.length > 0
            ? <p className="mt-1 text-sm text-muted tabular-nums">{mealPlan.days}-day meal plan · {mealPlan.slots.length} {mealPlan.slots.length === 1 ? 'meal' : 'meals'}</p>
            : <p className="mt-1 text-sm text-muted">Ingredients from your chosen recipe will appear here.</p>}
      </div>
      {groceries.length > 0 && (
        <div className="grocery-summary-pills">
          <span className="grocery-pill"><b>{neededItems.length}</b> to buy</span>
          <span className="grocery-pill"><b>{groceries.length - neededItems.length}</b> on hand</span>
        </div>
      )}
    </div>

    {groceries.length === 0 && (
      <div className="panel empty-state">
        <span className="empty-icon"><Icon name="bag" /></span>
        <h2>Your list starts with a recipe</h2>
        <p>Open any recipe to scale servings and build a store-matched shopping list.</p>
        <Link to="/" className="button-primary">Explore meal ideas <Icon name="arrow" /></Link>
      </div>
    )}

    {groceries.length > 0 && <div className="panel grocery-list-panel">
      {isLoadingMatches && (
        <p role="status" aria-live="polite" className="mb-4 rounded-lg border border-line bg-orange-wash px-3.5 py-2.5 text-xs font-medium text-ink loading-label">
          Looking for products for your ingredients…
        </p>
      )}

      {matches.data && cartStores.length > 0 && (
        <section aria-label="Shopping cart action" className="cart-action-card cart-action-card--primary mb-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-ink">Ready to shop</h2>
            <p className="mt-0.5 text-xs text-ink/80 tabular-nums">
              {cartStores.length > 1
                ? `${totalCartProducts} products across ${cartStores.map((code) => `${cartRetailers[code]} (${payloadFor(code).length})`).join(' → ')}`
                : `${totalCartProducts} ${totalCartProducts === 1 ? 'product' : 'products'} at ${cartRetailers[cartStores[0]]}`}
            </p>
            {!canShopAll && !matches.isFetching && (
              <p className="mt-1 text-xs text-amber-900">Check selected products and pack counts (1–50) below before shopping.</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => void shopAllStores()}
            disabled={!canShopAll || cartBusy}
            className="button-primary"
          >
            <Icon name="bag" />
            {cartBusy ? 'Adding products…' : `Shop all (${totalCartProducts} ${totalCartProducts === 1 ? 'product' : 'products'})`}
          </button>
        </section>
      )}

      {cartStatus && (
        <p role="status" className={`mb-4 rounded-lg px-3.5 py-2.5 text-xs ${cartStatusWarning ? 'notice notice-warning mb-4' : 'border border-line bg-[#F4F8F2] text-ink'}`}>
          {cartStatus}
        </p>
      )}

      <div className="list-section-heading mt-0">
        <h2>Ingredients</h2>
        <Badge sage>{groceries.length} {groceries.length === 1 ? 'ingredient' : 'ingredients'}</Badge>
      </div>
      {matches.isError && (
        <div className="mt-3 notice notice-error" role="alert">
          <p>We couldn’t load store products. Your shopping list is unchanged.</p>
          <button type="button" onClick={() => void matches.refetch()} disabled={matches.isFetching} className="mt-1.5 font-semibold underline">
            {matches.isFetching ? 'Retrying…' : 'Retry products'}
          </button>
        </div>
      )}

      <ul aria-label="Grocery items" className="grocery-items">
        {groceries.map((item) => {
          const allProducts = matchesByKey.get(item.key) ?? []
          const isSelectedProduct = (product: ProductMatch) =>
            item.selectedProduct?.productUrl === product.productUrl && item.selectedProduct.retailerCode === product.retailerCode
          const pendingAutoPick = !item.selectedProduct && !deselectedByKey[item.key]
            ? allProducts.find((p) => p.recommended === true && (p.packsNeeded === null || validPacks(p.packsNeeded)))
            : undefined
          const activeSelected = allProducts.find(isSelectedProduct) ?? pendingAutoPick
          const alternatives = activeSelected
            ? allProducts.filter((p) => !(p.productUrl === activeSelected.productUrl && p.retailerCode === activeSelected.retailerCode))
            : []
          const showUnselected = Boolean(showUnselectedByKey[item.key])

          return <li key={item.key} className={`grocery-item${item.status !== 'needed' ? ' is-handled' : ''}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className={`grocery-item-title ${item.status !== 'needed' ? 'text-muted line-through' : 'text-ink'}`}>
                {formatQuantity(item.quantity)} {item.unit} {item.name}{item.form ? `, ${item.form}` : ''}
              </span>
              <button type="button" aria-pressed={item.status === 'have-it'} onClick={() => updateStatus(item.key, 'have-it')} className="have-it-button">
                {item.status === 'have-it' ? 'Have it ✓' : 'Have it'}
              </button>
            </div>
            {item.status === 'needed' && isLoadingMatches && !matchesByKey.has(item.key) && (
              <div className="mt-2.5 rounded-lg border border-line bg-[#FFFDFA] px-3.5 py-3" aria-hidden="true">
                <p className="text-xs font-medium text-muted loading-label">Matching store products…</p>
                <div className="mt-1.5 h-2.5 w-44 animate-pulse rounded bg-[#EDE4D8]" />
              </div>
            )}
            {item.status === 'needed' && matches.data && (!isLoadingMatches || matchesByKey.has(item.key)) && (
              <div className="mt-2.5 space-y-2">
                {reasonsByKey.get(item.key) && <p className="text-xs text-muted">{reasonsByKey.get(item.key)}</p>}
                {allProducts.length === 0
                  ? <p className="text-xs text-muted">No matching store products found for this ingredient.</p>
                  : activeSelected ? (
                    <>
                      <article className="product-card is-selected">
                        <div className="product-card-row">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-semibold text-ink">{activeSelected.retailerName}: {activeSelected.name}</p>
                              {activeSelected.recommended && <Badge sage>Recommended</Badge>}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted tabular-nums">
                              <span>
                                {activeSelected.packLabel}
                                {activeSelected.packsNeeded !== null
                                  ? ` · ${activeSelected.packsNeeded} pack${activeSelected.packsNeeded === 1 ? '' : 's'} needed`
                                  : (() => {
                                    const draft = packDrafts[packDraftKey(item.key, activeSelected)]
                                    const effective = purchasePacks(activeSelected, item.selectedProduct, draft)
                                    return effective === null
                                      ? ' · Check pack count'
                                      : ` · ${effective} ${effective !== 1 ? 'packs' : 'pack'}${item.selectedProduct?.confirmedPacks === undefined ? ' by default' : ''}`
                                  })()}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>Checked {activeSelected.verifiedOn}</span>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2.5">
                            <a href={activeSelected.productUrl} target="_blank" rel="noreferrer" className="text-xs font-semibold text-primary underline">
                              View at {activeSelected.retailerName}
                            </a>
                            {alternatives.length > 0 && (
                              <button
                                type="button"
                                aria-expanded={showUnselected}
                                onClick={() => toggleShowUnselected(item.key)}
                                className="alternatives-trigger"
                              >
                                {showUnselected ? 'Hide options ▴' : `Switch (${alternatives.length}) ▾`}
                              </button>
                            )}
                            <button
                              type="button"
                              aria-pressed={true}
                              onClick={() => chooseProduct(item.key, null)}
                              className="product-select"
                            >
                              Selected ✓
                            </button>
                          </div>
                        </div>
                        {activeSelected.manualCheckRequired && (
                          <p className="mt-1.5 text-xs text-amber-900">Sold loose without a fixed pack weight (starts at 1 pack; adjust if needed).</p>
                        )}
                        {(activeSelected.manualCheckRequired || activeSelected.packsNeeded === null) && (() => {
                          const draftKey = packDraftKey(item.key, activeSelected)
                          const draft = packDrafts[draftKey]
                          const invalidDraft = draft !== undefined && draft.trim() !== '' && !validPacks(Number(draft))
                          return (
                            <label className="mt-2.5 block border-t border-line pt-2.5 text-xs font-medium text-ink">
                              How many packs?
                              <input aria-label={`How many packs of ${activeSelected.name}?`} type="number" min="1" max="50" step="1" aria-invalid={invalidDraft || undefined} value={draft ?? String(item.selectedProduct?.confirmedPacks ?? 1)}
                                onChange={e => { const value = e.target.value; const n = Number(value); setPackDrafts(drafts => ({ ...drafts, [draftKey]: value })); setSelectedProduct(item.key, { retailerCode: activeSelected.retailerCode, productUrl: activeSelected.productUrl, ...(value.trim() !== '' && validPacks(n) ? { confirmedPacks: n } : {}) }); setCartStatus(null) }}
                                onBlur={() => { if (draft?.trim() === '') setPackDrafts(drafts => ({ ...drafts, [draftKey]: '1' })) }}
                                className="ml-2.5 w-20" />
                              <span className="ml-3 font-normal text-muted tabular-nums">
                                Recipe: {formatQuantity(item.quantity)} {item.unit} · Pack: {activeSelected.packLabel} (1–50)
                              </span>
                              {invalidDraft && <span className="mt-1 block font-normal text-amber-900">Enter a whole number from 1 to 50, or leave blank to use 1 pack.</span>}
                            </label>
                          )
                        })()}
                      </article>

                      {showUnselected && alternatives.length > 0 && (
                        <div className="alternatives-tray" role="region" aria-label={`Other options for ${item.name}`}>
                          {alternatives.map((alt) => (
                            <div key={alt.productUrl} className="alternatives-option">
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-semibold text-ink">{alt.retailerName}: {alt.name}</p>
                                <p className="mt-0.5 text-xs text-muted tabular-nums">
                                  {alt.packLabel}
                                  {alt.packsNeeded !== null ? ` · ${alt.packsNeeded} pack${alt.packsNeeded === 1 ? '' : 's'} needed` : ' · 1 pack by default'}
                                  {` · Checked ${alt.verifiedOn}`}
                                </p>
                              </div>
                              <div className="flex items-center gap-3">
                                <a href={alt.productUrl} target="_blank" rel="noreferrer" className="text-xs font-medium text-primary underline">
                                  View
                                </a>
                                <button
                                  type="button"
                                  onClick={() => chooseProduct(item.key, { retailerCode: alt.retailerCode, productUrl: alt.productUrl })}
                                  className="product-select"
                                >
                                  Select
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    allProducts.map((product) => (
                      <article key={product.productUrl} className="product-card">
                        <div className="product-card-row">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-semibold text-ink">{product.retailerName}: {product.name}</p>
                              {product.recommended && <Badge sage>Recommended</Badge>}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted tabular-nums">
                              <span>
                                {product.packLabel}
                                {product.packsNeeded !== null
                                  ? ` · ${product.packsNeeded} pack${product.packsNeeded === 1 ? '' : 's'} needed`
                                  : ' · 1 pack by default'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>Checked {product.verifiedOn}</span>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-3">
                            <a href={product.productUrl} target="_blank" rel="noreferrer" className="text-xs font-semibold text-primary underline">
                              View at {product.retailerName}
                            </a>
                            <button
                              type="button"
                              aria-pressed={false}
                              onClick={() => chooseProduct(item.key, { retailerCode: product.retailerCode, productUrl: product.productUrl })}
                              className="product-select"
                            >
                              Choose product
                            </button>
                          </div>
                        </div>
                      </article>
                    ))
                  )}
              </div>
            )}
          </li>
        })}
      </ul>
    </div>}
  </section>
}
