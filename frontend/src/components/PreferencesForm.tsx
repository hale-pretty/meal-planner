import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { OptionsResponse } from '../api/options'
import { fetchMealSuggestions, SuggestionsError, type GenerationMode, type MealPreferences } from '../api/mealSuggestions'
import { Link } from 'react-router'
import { useMealPlan } from '../useMealPlan'
import { Badge, Icon } from './Design'

type PreferencesFormProps = { options: OptionsResponse }

const RECIPES_PER_PAGE = 6

export default function PreferencesForm({ options }: PreferencesFormProps) {
  const { suggestions, setSuggestions, preferences, setPreferences, beginRequest, isCurrentRequest } = useMealPlan()
  const reconciledPreferences = useMemo<MealPreferences>(() => {
    const validCodes = (choices: { code: string }[], value: string, fallback: string) => choices.some((choice) => choice.code === value) ? value : fallback
    return {
      dishName: preferences?.dishName ?? options.defaults.dishName ?? '',
      cuisine: validCodes(options.cuisines, preferences?.cuisine ?? options.defaults.cuisine, options.defaults.cuisine),
      mealType: validCodes(options.mealTypes, preferences?.mealType ?? options.defaults.mealType, options.defaults.mealType),
      servings: typeof preferences?.servings === 'number' && Number.isInteger(preferences.servings) && preferences.servings >= options.servings.min && preferences.servings <= options.servings.max ? preferences.servings : options.defaults.servings,
      maxCookingTimeMinutes: options.maxCookingTimeMinutes.includes(preferences?.maxCookingTimeMinutes ?? options.defaults.maxCookingTimeMinutes) ? preferences?.maxCookingTimeMinutes ?? options.defaults.maxCookingTimeMinutes : options.defaults.maxCookingTimeMinutes,
      diet: validCodes(options.diets, preferences?.diet ?? options.defaults.diet, options.defaults.diet),
      excludedIngredientCodes: (preferences?.excludedIngredientCodes ?? options.defaults.excludedIngredientCodes).filter((code) => options.ingredients.some((ingredient) => ingredient.code === code)),
    }
  }, [options, preferences])
  const [servingsDraft, setServingsDraft] = useState({ basedOn: reconciledPreferences.servings, value: String(reconciledPreferences.servings) })
  const [ingredientSearch, setIngredientSearch] = useState('')
  const [suggestionsPreferences, setSuggestionsPreferences] = useState<MealPreferences | null>(null)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [requestError, setRequestError] = useState<SuggestionsError | null>(null)
  const [requestMode, setRequestMode] = useState<GenerationMode>('sample')
  const abortRequest = useRef<AbortController | null>(null)
  const requestInFlight = useRef(false)
  const form = useRef<HTMLFormElement | null>(null)

  useEffect(() => () => abortRequest.current?.abort(), [])

  useEffect(() => {
    if (preferences && JSON.stringify(preferences) !== JSON.stringify(reconciledPreferences)) setPreferences(reconciledPreferences)
  }, [preferences, reconciledPreferences, setPreferences])

  const { cuisine, mealType, maxCookingTimeMinutes: cookingTime, diet, excludedIngredientCodes: excludedCodes } = reconciledPreferences
  const servingsInput = servingsDraft.basedOn === reconciledPreferences.servings
    ? servingsDraft.value : String(reconciledPreferences.servings)
  function updatePreferences(patch: Partial<MealPreferences>) {
    setPreferences({ ...reconciledPreferences, ...patch })
  }

  const selectedIngredients = options.ingredients.filter((ingredient) => excludedCodes.includes(ingredient.code))
  const search = ingredientSearch.trim().toLocaleLowerCase()
  const matchingIngredients = search
    ? options.ingredients.filter((ingredient) =>
      !excludedCodes.includes(ingredient.code)
      && `${ingredient.name} ${ingredient.form ?? ''}`.toLocaleLowerCase().includes(search))
    : []

  function removeIngredient(code: string) {
    updatePreferences({ excludedIngredientCodes: excludedCodes.filter((selected) => selected !== code) })
  }

  function addIngredient(code: string) {
    updatePreferences({ excludedIngredientCodes: excludedCodes.includes(code) ? excludedCodes : [...excludedCodes, code] })
    setIngredientSearch('')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    await generate('sample')
  }

  async function generate(mode: GenerationMode) {
    if (!form.current?.reportValidity()) return
    if (requestInFlight.current) return
    requestInFlight.current = true
    const controller = new AbortController()
    abortRequest.current = controller
    setRequestMode(mode)
    const submittedPreferences: MealPreferences = reconciledPreferences
    const requestGeneration = beginRequest()
    setLoading(true); setRequestError(null)
    try {
      const response = await fetchMealSuggestions(submittedPreferences, mode, controller.signal)
      if (controller.signal.aborted || !isCurrentRequest(requestGeneration)) return
      setSuggestions(response); setSuggestionsPreferences(submittedPreferences); setPage(1)
    } catch (error) {
      if (!controller.signal.aborted && isCurrentRequest(requestGeneration)) {
        setRequestError(error instanceof SuggestionsError ? error : new SuggestionsError('We couldn’t load meal ideas. Please try again.'))
      }
    } finally {
      requestInFlight.current = false
      if (!controller.signal.aborted && isCurrentRequest(requestGeneration)) setLoading(false)
    }
  }

  const totalRecipes = suggestions?.recipes.length ?? 0
  const totalPages = Math.max(1, Math.ceil(totalRecipes / RECIPES_PER_PAGE))
  const safePage = Math.min(page, totalPages)
  const pagedRecipes = suggestions
    ? suggestions.recipes.slice((safePage - 1) * RECIPES_PER_PAGE, safePage * RECIPES_PER_PAGE)
    : []

  return (
    <div className="discovery-layout">
      <section aria-labelledby="preferences-heading" className="panel preferences-panel">
        <h2 id="preferences-heading" className="section-heading">Your meal preferences</h2>

        <form ref={form} onSubmit={submit} className="preferences-form">
          <div className="preference-fields">
            <label className="block font-medium text-ink">
              Cuisine
              <select value={cuisine} onChange={(event) => updatePreferences({ cuisine: event.target.value })}
                className="mt-1.5 block w-full">
                {options.cuisines.map((choice) => <option key={choice.code} value={choice.code}>{choice.label}</option>)}
              </select>
            </label>

            <label className="block font-medium text-ink">
              Dish name (optional)
              <input type="search" maxLength={120} value={reconciledPreferences.dishName ?? ''}
                onChange={(event) => updatePreferences({ dishName: event.target.value })}
                placeholder="e.g. pho, pasta"
                className="mt-1.5 block w-full" />
            </label>

            <label className="block font-medium text-ink">
              Meal type
              <select value={mealType} onChange={(event) => updatePreferences({ mealType: event.target.value })}
                className="mt-1.5 block w-full">
                {options.mealTypes.map((choice) => <option key={choice.code} value={choice.code}>{choice.label}</option>)}
              </select>
            </label>

            <label className="block font-medium text-ink">
              Servings
              <input type="number" min={options.servings.min} max={options.servings.max} step={1} required inputMode="numeric"
                value={servingsInput} onChange={(event) => {
                  const value = event.target.value
                  setServingsDraft({ basedOn: reconciledPreferences.servings, value })
                  const parsed = Number(value)
                  if (Number.isInteger(parsed) && parsed >= options.servings.min && parsed <= options.servings.max) updatePreferences({ servings: parsed })
                }}
                className="mt-1.5 block w-full" />
              <span className="mt-1 block font-normal text-muted">{options.servings.min}–{options.servings.max} servings</span>
            </label>

            <label className="block font-medium text-ink">
              Maximum cooking time
              <select value={cookingTime} onChange={(event) => updatePreferences({ maxCookingTimeMinutes: Number(event.target.value) })}
                className="mt-1.5 block w-full">
                {options.maxCookingTimeMinutes.map((minutes) => <option key={minutes} value={minutes}>{minutes === 0 ? 'Any time' : `${minutes} minutes`}</option>)}
              </select>
            </label>

            <label className="block font-medium text-ink">
              Diet
              <select value={diet} onChange={(event) => updatePreferences({ diet: event.target.value })}
                className="mt-1.5 block w-full">
                {options.diets.map((choice) => <option key={choice.code} value={choice.code}>{choice.label}</option>)}
              </select>
            </label>
          </div>

          <div>
            <label htmlFor="ingredient-search" className="block font-medium text-ink">Ingredients to exclude</label>
            <p id="ingredient-help" className="mt-1 text-muted">
              Search by ingredient name or form (e.g. tomato, canned).
            </p>
            <input id="ingredient-search" type="search" autoComplete="off" value={ingredientSearch}
              onChange={(event) => setIngredientSearch(event.target.value)} aria-describedby="ingredient-help"
              placeholder="Exclude an ingredient…"
              className="mt-1.5 block w-full" />

            {search && (
              matchingIngredients.length > 0 ? (
                <ul aria-label="Matching ingredients" className="mt-1.5 max-h-52 overflow-y-auto rounded-lg border border-line bg-white p-1">
                  {matchingIngredients.map((ingredient) => (
                    <li key={ingredient.code}>
                      <button type="button" onClick={() => addIngredient(ingredient.code)}
                        aria-label={ingredient.form ? `Add ${ingredient.name} (${ingredient.form}) to exclusions` : `Add ${ingredient.name} to exclusions`}
                        className="w-full rounded-md px-2.5 py-1.5 text-left text-ink hover:bg-orange-wash">
                        <span className="font-medium">{ingredient.name}</span>
                        {ingredient.form && <span className="ml-1.5 text-xs text-muted">{ingredient.form}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : <p role="status" className="mt-1.5 text-xs text-muted">No ingredients found. Try another name or type.</p>
            )}

            {selectedIngredients.length > 0 && (
              <ul aria-label="Excluded ingredients" className="mt-2.5 flex flex-wrap gap-1.5">
                {selectedIngredients.map((ingredient) => (
                  <li key={ingredient.code}>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-wash py-0.5 pl-2.5 pr-1 text-xs font-medium text-primary-hover">
                      {ingredient.name}{ingredient.form && <> <span className="text-primary">{ingredient.form}</span></>}
                      <button type="button" onClick={() => removeIngredient(ingredient.code)}
                        aria-label={ingredient.form ? `Remove ${ingredient.name} ${ingredient.form} from exclusions` : `Remove ${ingredient.name} from exclusions`}
                        className="rounded-full px-1.5 py-0.5 font-bold hover:bg-peach">×</button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="grid gap-2 pt-1">
            <button type="submit" disabled={loading} className="button-primary generate-button">
              <Icon name="ideas" />{loading && requestMode === 'sample' ? 'Finding recipes…' : 'Explore recipes'}
            </button>
            {options.generationMode === 'live' && (
              <button type="button" disabled={loading} onClick={() => void generate('live')} className="sample-button inline-flex items-center justify-center gap-2">
                <Icon name="spark" />{loading && requestMode === 'live' ? 'Creating AI ideas…' : 'Create AI meal ideas'}
              </button>
            )}
          </div>

          {loading && <p role="status" className="text-xs text-muted loading-label">{requestMode === 'live' ? 'Creating recipes to match your choices…' : 'Finding recipes for your kitchen…'}</p>}
          {requestError && <div role="alert" className="notice notice-error space-y-1.5">
            <p>{requestError.message} {suggestions ? 'Your preferences and previous meal ideas are unchanged.' : 'Your preferences are unchanged.'}</p>
            {requestError.retryAfterSeconds && <p>Wait {requestError.retryAfterSeconds} seconds before trying AI recipes again, or explore curated recipes now.</p>}
            {requestError.requestId && <p className="text-xs">Request ID: {requestError.requestId}</p>}
            <button type="button" disabled={loading} className="font-semibold underline" onClick={() => void generate(requestMode)}>Retry meal ideas</button>
          </div>}
        </form>
      </section>

      <div className="discovery-results" aria-busy={loading}>
        {suggestions ? <section aria-labelledby="suggestions-heading">
          <div className="results-header">
            <h2 id="suggestions-heading" className="section-heading">{suggestions.generationMode === 'live' ? 'Your AI meal ideas' : 'Curated recipes'}</h2>
            <Badge sage>{suggestions.recipes.length} to choose from</Badge>
          </div>
          {suggestionsPreferences && JSON.stringify(reconciledPreferences) !== JSON.stringify(suggestionsPreferences)
            && <p className="mt-1.5 text-xs text-amber-800">These recipes use your previous choices. Explore recipes again to apply your changes.</p>}
          {suggestions.generationMode === 'live' && suggestions.message && <p className="mt-1 text-xs text-muted">{suggestions.message}</p>}
          {suggestions.recipes.length === 0 ? (
            <p role="status" className="mt-4 rounded-xl border border-line bg-white p-4 text-sm text-ink">
              No recipes match these choices. Try another cuisine or allow more cooking time.
            </p>
          ) : (
            <>
              <ul className="recipe-grid">
                {pagedRecipes.map((recipe, index) => (
                  <li key={recipe.code} className="recipe-card">
                    <Link
                      to={`/recipes/${encodeURIComponent(recipe.code)}`}
                      className="recipe-card-link"
                      aria-label={`View recipe: ${recipe.name}`}
                    >
                      <div className="recipe-card-photo">
                        <img
                          src={recipe.imageUrl ?? `/images/${index % 3 === 0 ? 'kitchen' : index % 3 === 1 ? 'pasta' : 'bowl'}-inspiration.jpg`}
                          alt={recipe.imageUrl ? recipe.name : ''}
                          width="800"
                          height="450"
                          loading="lazy"
                        />
                        <span>{recipe.imageUrl ? (recipe.sourceAuthor ? `Photo · ${recipe.sourceAuthor}` : 'Dish photo') : 'Illustrative photo'}</span>
                      </div>
                      <div className="recipe-card-body">
                        <div className="recipe-card-top">
                          <span className="font-semibold text-primary">{suggestions.generationMode === 'live' ? 'AI-generated' : 'Curated'}</span>
                          <span className="capitalize text-muted">{recipe.cuisine} · {recipe.mealType}</span>
                        </div>
                        <h3 className="text-ink">{recipe.name}</h3>
                        {recipe.nativeName && <p className="mt-0.5 text-xs text-muted">{recipe.nativeName}</p>}
                        <p className="recipe-description">{recipe.description}</p>
                        <div className="recipe-meta">
                          <span><Icon name="clock" />{recipe.cookingTimeMinutes} min</span>
                          <span><Icon name="people" />{recipe.servings} {recipe.servings === 1 ? 'serving' : 'servings'}</span>
                          {recipe.dietLabels.length > 0 && <span className="capitalize text-sage font-medium">{recipe.dietLabels.join(', ')}</span>}
                        </div>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
              {totalPages > 1 && (
                <nav aria-label="Recipe pages" className="recipe-pagination">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="sample-button"
                  >
                    Previous
                  </button>
                  <span className="text-muted">Page {safePage} of {totalPages}</span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="sample-button"
                  >
                    Next
                  </button>
                </nav>
              )}
            </>
          )}
        </section> : loading ? (
          <div className="pending-results" aria-hidden="true">
            <h2 id="section-loading" className="section-heading">Finding your next meal…</h2>
            <div className="recipe-grid">
              {[0, 1].map((index) => <div className="panel recipe-skeleton" key={index}><div /><span /><span /><span /></div>)}
            </div>
          </div>
        ) : (
          <section className="ideas-empty" aria-labelledby="ideas-empty-heading">
            <span className="empty-icon"><Icon name="ideas" /></span>
            <p className="empty-kicker">Pick a dish.</p>
            <h2 id="ideas-empty-heading">We’ll help you shop.</h2>
            <p>Tailor your cuisine, cooking time, and diet on the left to discover recipes built for your table and basket.</p>
            <div className="how-it-works">
              <span><b>01</b> Set preferences</span>
              <span><b>02</b> Pick a recipe</span>
              <span><b>03</b> Build your list</span>
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
