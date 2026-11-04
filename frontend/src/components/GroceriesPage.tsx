import { Link } from 'react-router'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useMealPlan } from '../useMealPlan'
import type { GroceryStatus } from '../groceries'
import { formatQuantity } from '../recipeQuantities'
import { fetchOptions } from '../api/options'
import { fetchProductMatches } from '../api/productMatches'

export default function GroceriesPage() {
  const { selectedRecipe, servings, groceries, setGroceries, setSelectedProduct } = useMealPlan()
  const [retailerFilter, setRetailerFilter] = useState('')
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
  const updateStatus = (key: string, status: GroceryStatus) => setGroceries((items) => items.map((item) => item.key === key ? { ...item, status: item.status === status ? 'needed' : status } : item))
  return <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
    <Link to={selectedRecipe ? `/recipes/${selectedRecipe.code}` : '/'} className="font-semibold text-emerald-800 underline">← {selectedRecipe ? 'Back to recipe' : 'Back to meal ideas'}</Link>
    <h2 className="mt-6 text-3xl font-semibold">Grocery checklist</h2>
    {selectedRecipe ? <p className="mt-2 text-slate-600">{selectedRecipe.name} · {servings ?? selectedRecipe.servings} servings</p> : <p className="mt-3 text-slate-600">Create a checklist from a recipe to see ingredients here.</p>}
    {groceries.length > 0 && <>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <label className="font-medium text-slate-700" htmlFor="retailer-filter">Shop at</label>
        <select id="retailer-filter" value={retailerFilter} onChange={(event) => setRetailerFilter(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2">
          <option value="">All supported retailers</option>
          {(options.data?.retailers ?? []).map((retailer) => <option key={retailer.code} value={retailer.code}>{retailer.name}</option>)}
        </select>
      </div>
      {matches.isPending && items.length > 0 && <p role="status" className="mt-4 text-slate-600">Finding products in the reviewed catalog…</p>}
      {matches.isError && <div className="mt-4" role="alert"><p className="text-amber-900">Product matches are unavailable right now. Your grocery checklist is still here.</p><button type="button" onClick={() => void matches.refetch()} disabled={matches.isFetching} className="mt-2 font-semibold text-emerald-800 underline">{matches.isFetching ? 'Retrying…' : 'Retry product matching'}</button></div>}
      <ul aria-label="Grocery items" className="mt-4 divide-y divide-slate-200">{groceries.map((item) => <li key={item.key} className="py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className={item.status !== 'needed' ? 'text-slate-500 line-through' : 'text-slate-800'}>{formatQuantity(item.quantity)} {item.unit} {item.name}{item.form ? `, ${item.form}` : ''}</span>
          <button type="button" aria-pressed={item.status === 'have-it'} onClick={() => updateStatus(item.key, 'have-it')} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">{item.status === 'have-it' ? 'Have it ✓' : 'Have it'}</button>
        </div>
        {item.status === 'needed' && matches.data && <div className="mt-3 space-y-3">
          {(matchesByKey.get(item.key) ?? []).length === 0
            ? <p className="text-sm text-slate-600">No reviewed product match yet. Keep this ingredient on your list and choose a product manually.</p>
            : (matchesByKey.get(item.key) ?? []).map((product) => {
              const selected = item.selectedProduct?.productUrl === product.productUrl
              return <article key={product.productUrl} className="rounded-xl border border-slate-200 p-4">
                <p className="font-semibold text-slate-900">{product.retailerName}: {product.name}</p>
                <p className="mt-1 text-sm text-slate-600">{product.packLabel}{product.packsNeeded !== null ? ` · ${product.packsNeeded} pack${product.packsNeeded === 1 ? '' : 's'} needed` : ' · Check quantity manually'}</p>
                <p className="mt-1 text-xs text-slate-500">Product link checked {product.verifiedOn}</p>
                {product.manualCheckRequired && <p className="mt-2 text-sm text-amber-900">Pack size or units need a manual check before shopping.</p>}
                <div className="mt-3 flex flex-wrap items-center gap-4">
                  <a href={product.productUrl} target="_blank" rel="noreferrer" className="font-semibold text-emerald-800 underline">View at {product.retailerName}</a>
                  <button type="button" aria-pressed={selected} onClick={() => setSelectedProduct(item.key, selected ? null : { retailerCode: product.retailerCode, productUrl: product.productUrl })} className="rounded-lg border border-emerald-800 px-3 py-2 text-sm font-semibold text-emerald-900">{selected ? 'Selected ✓' : 'Choose product'}</button>
                </div>
              </article>
            })}
        </div>}
      </li>)}</ul>
    </>}
  </section>
}
