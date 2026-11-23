import { useState } from 'react'
import { Link } from 'react-router'
import type { SampleRecipeSummary } from '../api/sampleRecipes'
import { Badge, Icon } from './Design'

const PAGE_SIZE = 12
export default function SampleRecipeBrowser({ recipes, message, stale = false }: {
  recipes: SampleRecipeSummary[]; message?: string; stale?: boolean
}) {
  const [page, setPage] = useState(0)
  const pages = Math.max(1, Math.ceil(recipes.length / PAGE_SIZE))
  const currentPage = Math.min(page, pages - 1)
  return <section className="sample-browser" aria-labelledby="sample-recipes-heading">
    <p className="eyebrow">FROM THE RECIPE LIBRARY</p>
    <h2 id="sample-recipes-heading" className="section-heading">Sample recipes</h2>
    {stale && <p className="mt-2 text-sm text-amber-800">These recipes use your previous choices. Browse sample recipes again to apply your changes.</p>}
    <p className="mt-2 text-muted">{message ?? 'Quantities follow each original recipe.'}</p>
    <p role="status" className="sample-result-count">{recipes.length} matching recipes{recipes.length > PAGE_SIZE ? ` · Page ${currentPage + 1} of ${pages}` : ''}</p>
    {recipes.length === 0 ? <div className="panel empty-state"><h3>No sample recipes match</h3><p>Update your meal preferences and browse sample recipes again.</p></div>
      : <ul className="recipe-grid">{recipes.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE).map(r => <li key={r.code} className="recipe-card sample-recipe-card">
        <div className="recipe-card-body"><Badge>{r.cuisine}</Badge>
          <h3 className="mt-3 text-lg font-semibold">{r.name}</h3>
          {r.nativeName && <p className="mt-1 text-muted">{r.nativeName}</p>}
          <div className="recipe-meta"><span><Icon name="clock" />{r.totalTimeMinutes === null ? 'Time not stated' : `Source total: ${r.totalTimeMinutes} min`}</span></div>
          <p className="text-sm text-muted">Original yield: {r.originalYield}</p>
          <p className="mt-2 text-sm text-muted">{r.region ? `${r.region} · ` : ''}{r.mealTypes.join(' / ')}</p>
          <p className="mt-2 text-sm text-muted">From {r.sourceAuthor}</p>
          <Link className="recipe-link" to={`/sample-recipes/${encodeURIComponent(r.code)}`} aria-label={`View sample recipe: ${r.name}`}>View recipe <Icon name="arrow" /></Link>
        </div>
      </li>)}</ul>}
    {pages > 1 && <nav className="sample-pagination" aria-label="Sample recipe pages">
      <button type="button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous recipes</button>
      <span>Page {currentPage + 1} of {pages}</span>
      <button type="button" disabled={currentPage === pages - 1} onClick={() => setPage(currentPage + 1)}>Next recipes</button>
    </nav>}
    <p className="mt-4 text-sm text-muted">Published times may exclude marinating, resting or accompaniments. See the recipe for details.</p>
  </section>
}
