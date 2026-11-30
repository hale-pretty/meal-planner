import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { OptionsResponse } from '../api/options'
import { fetchMealSuggestions, SuggestionsError, type GenerationMode, type MealPreferences } from '../api/mealSuggestions'
import { Link } from 'react-router'
import { useMealPlan } from '../useMealPlan'
import { Badge, Icon } from './Design'

type PreferencesFormProps = { options: OptionsResponse }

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
  const [loading, setLoading] = useState(false)
  const [requestError, setRequestError] = useState<SuggestionsError | null>(null)
  const [requestMode, setRequestMode] = useState<GenerationMode>(options.generationMode)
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
    await generate(options.generationMode)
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
      setSuggestions(response); setSuggestionsPreferences(submittedPreferences)
    } catch (error) {
      if (!controller.signal.aborted && isCurrentRequest(requestGeneration)) {
        setRequestError(error instanceof SuggestionsError ? error : new SuggestionsError('We couldn’t load meal ideas. Please try again.'))
      }
    } finally {
      requestInFlight.current = false
      if (!controller.signal.aborted && isCurrentRequest(requestGeneration)) setLoading(false)
    }
  }

  return (
    <div className="discovery-layout">
    <section aria-labelledby="preferences-heading" className="panel preferences-panel">
      <p className="eyebrow"><Icon name="spark" /> MAKE IT YOURS</p>
      <h2 id="preferences-heading" className="section-heading">Your meal preferences</h2>
      <p className="mt-2 leading-relaxed text-muted">Tell us what you like and how long you have to cook.</p>

      <form ref={form} onSubmit={submit} className="preferences-form">
        <div className="preference-fields">
          <label className="block font-medium text-ink">
            Cuisine
            <select value={cuisine} onChange={(event) => updatePreferences({ cuisine: event.target.value })}
              className="mt-2 block w-full rounded-lg border border-line-strong bg-white px-3 py-3 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              {options.cuisines.map((choice) => <option key={choice.code} value={choice.code}>{choice.label}</option>)}
            </select>
          </label>

          <label className="block font-medium text-ink">
            Dish name (optional)
            <input type="search" maxLength={120} value={reconciledPreferences.dishName ?? ''}
              onChange={(event) => updatePreferences({ dishName: event.target.value })}
              placeholder="For example, pho or pasta"
              className="mt-2 block w-full rounded-lg border border-line-strong bg-white px-3 py-3 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" />
          </label>

          <label className="block font-medium text-ink">
            Meal type
            <select value={mealType} onChange={(event) => updatePreferences({ mealType: event.target.value })}
              className="mt-2 block w-full rounded-lg border border-line-strong bg-white px-3 py-3 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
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
              className="mt-2 block w-full rounded-lg border border-line-strong bg-white px-3 py-3 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" />
            <span className="mt-1 block text-sm font-normal text-muted">Choose {options.servings.min}–{options.servings.max} servings.</span>
          </label>

          <label className="block font-medium text-ink">
            Maximum cooking time
            <select value={cookingTime} onChange={(event) => updatePreferences({ maxCookingTimeMinutes: Number(event.target.value) })}
              className="mt-2 block w-full rounded-lg border border-line-strong bg-white px-3 py-3 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              {options.maxCookingTimeMinutes.map((minutes) => <option key={minutes} value={minutes}>{minutes === 0 ? 'Any time' : `${minutes} minutes`}</option>)}
            </select>
          </label>

          <label className="block font-medium text-ink">
            Diet
            <select value={diet} onChange={(event) => updatePreferences({ diet: event.target.value })}
              className="mt-2 block w-full rounded-lg border border-line-strong bg-white px-3 py-3 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              {options.diets.map((choice) => <option key={choice.code} value={choice.code}>{choice.label}</option>)}
            </select>
          </label>
        </div>

        <div>
          <label htmlFor="ingredient-search" className="block font-medium text-ink">Ingredients to exclude</label>
          <p id="ingredient-help" className="mt-1 text-sm leading-relaxed text-muted">
            Choose ingredients to leave out of your meal ideas. Search by name or type, such as canned.
          </p>
          <input id="ingredient-search" type="search" autoComplete="off" value={ingredientSearch}
            onChange={(event) => setIngredientSearch(event.target.value)} aria-describedby="ingredient-help"
            placeholder="For example, tomato or canned"
            className="mt-3 block w-full rounded-lg border border-line-strong bg-white px-3 py-3 text-ink placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" />

          {search && (
            matchingIngredients.length > 0 ? (
              <ul aria-label="Matching ingredients" className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-line bg-white p-1">
                {matchingIngredients.map((ingredient) => (
                  <li key={ingredient.code}>
                    <button type="button" onClick={() => addIngredient(ingredient.code)}
                      aria-label={ingredient.form ? `Add ${ingredient.name} (${ingredient.form}) to exclusions` : `Add ${ingredient.name} to exclusions`}
                      className="w-full rounded-md px-3 py-2 text-left text-ink hover:bg-orange-wash focus-visible:outline-2 focus-visible:outline-primary">
                      <span className="font-medium">{ingredient.name}</span>
                      {ingredient.form && <span className="ml-2 text-sm text-muted">{ingredient.form}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            ) : <p role="status" className="mt-2 text-sm text-muted">No ingredients found. Try another name or type.</p>
          )}

          {selectedIngredients.length > 0 && (
            <ul aria-label="Excluded ingredients" className="mt-4 flex flex-wrap gap-2">
              {selectedIngredients.map((ingredient) => (
                <li key={ingredient.code}>
                  <span className="inline-flex items-center gap-2 rounded-full bg-orange-wash py-1 pl-3 pr-1 text-sm text-primary-hover">
                    {ingredient.name}{ingredient.form && <> <span className="text-primary">{ingredient.form}</span></>}
                    <button type="button" onClick={() => removeIngredient(ingredient.code)}
                      aria-label={ingredient.form ? `Remove ${ingredient.name} ${ingredient.form} from exclusions` : `Remove ${ingredient.name} from exclusions`}
                      className="rounded-full p-1 font-bold hover:bg-peach focus-visible:outline-2 focus-visible:outline-primary">×</button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="text-sm text-muted">Recipes use standardized metric and count units mapped to verified store products. Open a dish to adjust servings and create your shopping list.</p>
        <button type="submit" disabled={loading}
          className="button-primary generate-button">
          <Icon name="spark" />{loading ? 'Finding meal ideas…' : options.generationMode === 'live' ? 'Create AI meal ideas' : 'Browse sample recipes'}
        </button>
        {options.generationMode === 'live' && <button type="button" disabled={loading} onClick={() => void generate('sample')}
          className="sample-button">
          Browse sample recipes
        </button>}
        {loading && <p role="status" className="text-muted loading-label">{requestMode === 'live' ? 'Creating recipes to match your choices…' : 'Loading sample recipes…'}</p>}
        {requestError && <div role="alert" className="notice notice-error space-y-2">
          <p>{requestError.message} {suggestions ? 'Your preferences and previous meal ideas are unchanged.' : 'Your preferences are unchanged.'}</p>
          {requestError.retryAfterSeconds && <p>Wait {requestError.retryAfterSeconds} seconds before trying AI recipes again, or browse sample recipes now.</p>}
          {requestError.requestId && <p className="text-sm">Request ID: {requestError.requestId}</p>}
          <button type="button" disabled={loading} className="font-semibold underline" onClick={() => void generate(requestMode)}>Retry meal ideas</button>
        </div>}
      </form>
    </section>
    <div className="discovery-results" aria-busy={loading}>
        {suggestions ? <section aria-labelledby="suggestions-heading">
          <div className="results-heading"><p className="eyebrow">PICK WHAT YOU’LL COOK</p><Badge sage>{suggestions.recipes.length} to choose from</Badge></div>
          <h2 id="suggestions-heading" className="section-heading">{suggestions.generationMode === 'live' ? 'Your meal ideas' : 'Sample meal ideas'}</h2>
          {suggestionsPreferences && JSON.stringify(reconciledPreferences) !== JSON.stringify(suggestionsPreferences)
            && <p className="mt-2 text-sm text-amber-800">These recipes use your previous choices. Find meal ideas again to apply your changes.</p>}
          <p className="mt-2 text-muted">{suggestions.message}</p>
          {suggestions.recipes.length === 0 ? <p role="status" className="mt-4 rounded-lg bg-cream p-4 text-ink">No recipes match these choices. Try another cuisine or allow more cooking time.</p>
            : <ul className="recipe-grid">{suggestions.recipes.map((recipe, index) => <li key={recipe.code} className="recipe-card">
              <div className="recipe-card-photo"><img src={recipe.imageUrl ?? `/images/${index % 3 === 0 ? 'kitchen' : index % 3 === 1 ? 'pasta' : 'bowl'}-inspiration.jpg`} alt={recipe.imageUrl ? recipe.name : ''} width="800" height="500" loading="lazy" /><span>{recipe.imageUrl ? (recipe.sourceAuthor ? `Photo · ${recipe.sourceAuthor}` : 'Dish photo') : 'Illustrative photo · not this recipe'}</span></div>
              <div className="recipe-card-body">
              <span className="text-xs font-semibold uppercase tracking-wide text-primary">{suggestions.generationMode === 'live' ? 'AI-generated recipe' : 'Sample recipe'}</span>
              <h3 className="mt-2 text-lg font-semibold text-ink">{recipe.name}</h3>
              {recipe.nativeName && <p className="mt-1 text-sm text-muted">{recipe.nativeName}</p>}
              <p className="mt-2 text-sm text-muted">{recipe.description}</p>
              <div className="recipe-meta"><span><Icon name="clock" />{recipe.cookingTimeMinutes} min</span><span><Icon name="people" />{recipe.servings} {recipe.servings === 1 ? 'serving' : 'servings'}</span></div>
              <p className="recipe-category">{recipe.cuisine} · {recipe.mealType}</p>
              {recipe.dietLabels.length > 0 && <p className="mt-1 text-sm text-muted">{recipe.dietLabels.join(', ')}</p>}
              <Link to={`/recipes/${encodeURIComponent(recipe.code)}`} className="recipe-link" aria-label={`View recipe: ${recipe.name}`}>View recipe <Icon name="arrow" /></Link></div>
            </li>)}</ul>}
        </section> : loading ? <div className="pending-results" aria-hidden="true"><p className="eyebrow">MATCHING YOUR PREFERENCES</p><h2 id="section-loading" className="section-heading">Finding your next meal…</h2><div className="recipe-grid">{[0, 1].map((index) => <div className="panel recipe-skeleton" key={index}><div /><span /><span /><span /></div>)}</div></div> : <section className="ideas-empty" aria-labelledby="ideas-empty-heading">
          <span className="empty-icon"><Icon name="ideas" /></span><p className="eyebrow uppercase">Pick a dish.</p><h2 id="ideas-empty-heading">We’ll help you shop.</h2><p>Choose your cuisine, cooking time, and diet to see recipes that fit.</p>
          <div className="how-it-works"><span><b>01</b> Set preferences</span><span><b>02</b> Pick a recipe</span><span><b>03</b> Make your list</span></div>
        </section>}
    </div>
    </div>
  )
}
