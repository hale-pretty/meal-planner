import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { fetchSampleRecipe, originalYield, type SampleIngredientGroup, type SampleStep } from '../api/sampleRecipes'
import { Badge, Icon } from './Design'

function IngredientGroups({ groups }: { groups: SampleIngredientGroup[] }) {
  return <>{groups.map(group => <section key={group.id} className="sample-ingredient-group" aria-label={group.name}>
    <h3 className="font-semibold">{group.name}</h3>
    {group.choice_set && <p className="mt-1 text-sm text-muted">{group.choice_set === 'pandan-extract'
      ? 'Pandan extract option — use only one extract group.' : 'Optional alternatives — select the variation you want to use.'}</p>}
    <ul className="ingredient-list">{group.ingredients.map(item => <li key={item.id}>
      <span>{item.source_text}</span>{item.optional && <span className="sample-optional"> optional</span>}
      {item.preparation && <p className="text-sm text-muted">{item.preparation}</p>}
      {item.produced_by && <p className="text-sm text-muted">{item.produced_by.startsWith('parent:') ? 'Prepared from ingredients already listed in this recipe.' : 'Prepare using the accompaniment below; use only the amount listed here.'}</p>}
    </li>)}</ul>
  </section>)}</>
}
function Instructions({ steps }: { steps: SampleStep[] }) {
  return <ol className="instruction-list">{steps.map(step => <li key={step.number}>{step.text}</li>)}</ol>
}

export default function SampleRecipeDetailsPage() {
  const { recipeCode = '' } = useParams()
  const query = useQuery({ queryKey: ['sample-recipe', recipeCode], queryFn: ({ signal }) => fetchSampleRecipe(recipeCode, signal), retry: false, staleTime: 5 * 60_000 })
  const back = <Link to="/" className="back-link">← Back to meal ideas</Link>
  if (query.isPending) return <>{back}<p role="status" className="panel">Loading sample recipe…</p></>
  if (query.isError) return <>{back}<section className="panel"><h1 className="section-heading">Sample recipe unavailable</h1>
    <p role="alert" className="mt-3">{query.error.message}</p>
    <button className="button-primary mt-4" disabled={query.isFetching} onClick={() => void query.refetch()}>Retry sample recipe</button></section></>
  const recipe = query.data
  return <article className="recipe-detail sample-detail">{back}
    <header className="panel"><p className="eyebrow">SOURCE-BASED SAMPLE RECIPE</p><Badge>{recipe.cuisine}</Badge>
      <h1 className="recipe-title">{recipe.name}</h1>
      {recipe.native_name && <p className="mt-2 text-lg text-muted">{recipe.native_name}</p>}
      <div className="detail-metadata"><span><Icon name="clock" />{recipe.times.total.minutes === null ? 'Total time not stated' : `Source total: ${recipe.times.total.minutes} minutes`}</span>
        <span><Icon name="people" />Original yield: {originalYield(recipe.original_yield.source_value)}</span>
        {recipe.region && <span>{recipe.region}</span>}</div>
      <p className="mt-4 text-muted">From <a className="source-link" href={recipe.source.url} target="_blank" rel="noopener noreferrer">{recipe.source.author} — view original recipe ↗</a></p>
      <p className="mt-3 text-sm text-muted">Original source quantities. This recipe hasn’t been kitchen-tested by us; check the notes and ingredients before cooking.</p>
      <dl className="sample-timings">
        <div><dt>Preparation</dt><dd>{recipe.times.preparation.minutes === null ? 'Not stated' : `${recipe.times.preparation.minutes} min`}</dd></div>
        <div><dt>Cooking</dt><dd>{recipe.times.cooking.minutes === null ? 'Not stated' : `${recipe.times.cooking.minutes} min`}</dd></div>
      </dl>
      <p className="mt-3 text-sm text-muted">{recipe.times.resting_marinating.source_note}</p>
    </header>
    <div className="recipe-content-grid"><section className="panel ingredient-panel" aria-labelledby="sample-ingredients-heading">
      <p className="eyebrow">WHAT YOU’LL NEED</p><h2 id="sample-ingredients-heading" className="section-heading">Ingredients</h2>
      <IngredientGroups groups={recipe.ingredient_groups} />
      {recipe.equipment.length > 0 && <div className="mt-6"><h3 className="font-semibold">Equipment and wrappers</h3><ul className="mt-2 list-disc pl-5">{recipe.equipment.map(item => <li key={item}>{item}</li>)}</ul></div>}
    </section><section className="panel instructions-panel" aria-labelledby="sample-method-heading">
      <p className="eyebrow">LET’S GET COOKING</p><h2 id="sample-method-heading" className="section-heading">Instructions</h2><Instructions steps={recipe.instructions} />
    </section></div>
    {recipe.components.length > 0 && <section aria-labelledby="sample-components-heading" className="mt-6">
      <h2 id="sample-components-heading" className="section-heading">Sauces and accompaniments</h2>
      <p className="mt-2 text-muted">These make separate source batches. Prepare them ahead and use the quantity needed above; you may have leftovers.</p>
      {recipe.components.map(c => <section key={c.id} className="panel mt-4"><h3 className="text-xl font-semibold">{c.name}</h3>
        <p className="mt-2 text-sm text-muted">Batch yield: {originalYield(c.original_yield)} · <a className="source-link" href={c.source_url} target="_blank" rel="noopener noreferrer">Original accompaniment recipe ↗</a></p>
        <div className="sample-component-grid"><div><IngredientGroups groups={c.ingredient_groups} /></div><Instructions steps={c.instructions} /></div>
        {c.notes.map(note => <p key={note} className="mt-2 text-sm text-muted">{note}</p>)}
      </section>)}
    </section>}
    {recipe.review.unresolved_questions.length > 0 && <section className="panel mt-6" aria-labelledby="sample-notes-heading"><h2 id="sample-notes-heading" className="section-heading">Recipe notes</h2>
      <ul className="sample-notes">{recipe.review.unresolved_questions.map(note => <li key={note}>{note}</li>)}</ul></section>}
    <footer className="mt-6 text-sm text-muted"><p>{recipe.source.attribution}</p>
      {recipe.source.license_url && <a className="source-link" href={recipe.source.license_url} target="_blank" rel="noopener noreferrer">Recipe adaptation license ↗</a>}</footer>
  </article>
}
