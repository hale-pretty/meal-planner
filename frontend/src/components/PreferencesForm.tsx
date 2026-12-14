import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { OptionsResponse } from '../api/options'
import {
  fetchMealPlan,
  fetchMealSuggestions,
  SuggestionsError,
  type GenerationMode,
  type MealPreferences,
  type PlanningMode,
} from '../api/mealSuggestions'
import { Link, useNavigate } from 'react-router'
import { buildMultiMealGroceryItems } from '../groceries'
import { useMealPlan } from '../useMealPlan'
import { Badge, Icon } from './Design'

type PreferencesFormProps = { options: OptionsResponse }

const RECIPES_PER_PAGE = 6
const MEAL_TYPE_LABELS: Record<string, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
}

export default function PreferencesForm({ options }: PreferencesFormProps) {
  const navigate = useNavigate()
  const {
    suggestions,
    setSuggestions,
    preferences,
    setPreferences,
    planningMode,
    setPlanningMode,
    mealPlanPreferences,
    setMealPlanPreferences,
    mealPlan,
    setMealPlan,
    swapMealPlanSlot,
    groceries,
    setGroceries,
    setSelectedRecipe,
    setServings,
    beginRequest,
    isCurrentRequest,
  } = useMealPlan()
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
  const activeMode: PlanningMode = planningMode ?? 'single'
  const safePlanPreferences = mealPlanPreferences ?? { days: 3, mealsPerDay: 2, cuisines: [] }
  const selectedPlanCuisines = (safePlanPreferences.cuisines ?? []).filter((code) => options.cuisines.some((c) => c.code === code && c.code !== 'any'))
  const [servingsDraft, setServingsDraft] = useState({ basedOn: reconciledPreferences.servings, value: String(reconciledPreferences.servings) })
  const [daysDraft, setDaysDraft] = useState({ basedOn: safePlanPreferences.days, value: String(safePlanPreferences.days) })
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
  const daysInput = daysDraft.basedOn === safePlanPreferences.days
    ? daysDraft.value : String(safePlanPreferences.days)
  function updatePreferences(patch: Partial<MealPreferences>) {
    setPreferences({ ...reconciledPreferences, ...patch })
  }
  function switchPlanningMode(mode: PlanningMode) {
    if (mode === activeMode) return
    setRequestError(null)
    setPlanningMode(mode)
  }
  function togglePlanCuisine(code: string) {
    const next = selectedPlanCuisines.includes(code)
      ? selectedPlanCuisines.filter((item) => item !== code)
      : [...selectedPlanCuisines, code]
    setMealPlanPreferences({ ...safePlanPreferences, cuisines: next })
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
    if (planningMode === 'multi') {
      await generatePlan()
      return
    }
    await generate('sample')
  }

  async function generatePlan() {
    if (!form.current?.reportValidity()) return
    if (requestInFlight.current) return
    requestInFlight.current = true
    const controller = new AbortController()
    abortRequest.current = controller
    setRequestMode('sample')
    const submittedPreferences: MealPreferences = reconciledPreferences
    const submittedPlanPrefs = { ...safePlanPreferences, cuisines: selectedPlanCuisines }
    const requestGeneration = beginRequest()
    setLoading(true); setRequestError(null)
    try {
      const response = await fetchMealPlan({ ...submittedPreferences, ...submittedPlanPrefs }, controller.signal)
      if (controller.signal.aborted || !isCurrentRequest(requestGeneration)) return
      setMealPlan({
        days: response.days,
        mealsPerDay: response.mealsPerDay,
        message: response.message,
        slots: response.slots.map((slot) => ({
          id: `day-${slot.day}-${slot.mealType}`,
          day: slot.day,
          mealType: slot.mealType,
          recipe: slot.recipe,
          servings: submittedPreferences.servings,
        })),
        alternatives: response.alternatives,
      })
    } catch (error) {
      if (!controller.signal.aborted && isCurrentRequest(requestGeneration)) {
        setRequestError(error instanceof SuggestionsError ? error : new SuggestionsError('We couldn’t build your meal plan. Please try again.'))
      }
    } finally {
      requestInFlight.current = false
      if (!controller.signal.aborted && isCurrentRequest(requestGeneration)) setLoading(false)
    }
  }

  function createMultiMealShoppingList() {
    if (!mealPlan || mealPlan.slots.length === 0) return
    setSelectedRecipe(null)
    setServings(null)
    setGroceries(buildMultiMealGroceryItems(mealPlan.slots, groceries))
    navigate('/groceries')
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

        <div role="tablist" aria-label="Planning mode" className="mode-switcher mt-3">
          <button
            type="button"
            role="tab"
            aria-selected={planningMode === 'single'}
            onClick={() => switchPlanningMode('single')}
            className={`mode-switcher-tab ${planningMode === 'single' ? 'is-active' : ''}`}
          >
            Single meal
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={planningMode === 'multi'}
            onClick={() => switchPlanningMode('multi')}
            className={`mode-switcher-tab ${planningMode === 'multi' ? 'is-active' : ''}`}
          >
            Multi-day plan
          </button>
        </div>

        <form ref={form} onSubmit={submit} className="preferences-form">
          <div className="preference-fields">
            {planningMode === 'multi' && (
              <>
                <label className="block font-medium text-ink">
                  Days
                  <input type="number" min={1} max={7} step={1} required inputMode="numeric"
                    value={daysInput} onChange={(event) => {
                      const value = event.target.value
                      setDaysDraft({ basedOn: mealPlanPreferences.days, value })
                      const parsed = Number(value)
                      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 7) {
                        setMealPlanPreferences({ ...mealPlanPreferences, days: parsed })
                      }
                    }}
                    className="mt-1.5 block w-full" />
                  <span className="mt-1 block font-normal text-muted">1–7 days</span>
                </label>

                    <label className="block font-medium text-ink">
                  Meals per day
                  <select value={safePlanPreferences.mealsPerDay}
                    onChange={(event) => setMealPlanPreferences({ ...safePlanPreferences, mealsPerDay: Number(event.target.value) })}
                    className="mt-1.5 block w-full">
                    <option value={1}>1 meal (Dinner)</option>
                    <option value={2}>2 meals (Lunch &amp; Dinner)</option>
                    <option value={3}>3 meals (Breakfast, Lunch &amp; Dinner)</option>
                  </select>
                </label>
              </>
            )}

            {activeMode === 'single' ? (
              <>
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
              </>
            ) : (
              <fieldset className="cuisine-picker-fieldset">
                <legend className="font-medium text-ink">Cuisines (optional)</legend>
                <p className="mt-0.5 text-xs text-muted">
                  {selectedPlanCuisines.length === 0
                    ? 'Any cuisine included — pick one or more to narrow your plan.'
                    : `${selectedPlanCuisines.length} selected`}
                </p>
                <div className="cuisine-picker mt-2">
                  {options.cuisines
                    .filter((choice) => choice.code !== 'any')
                    .map((choice) => {
                      const checked = selectedPlanCuisines.includes(choice.code)
                      return (
                        <label key={choice.code} className={`cuisine-chip ${checked ? 'is-selected' : ''}`}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => togglePlanCuisine(choice.code)}
                            className="sr-only"
                          />
                          <span>{choice.label}</span>
                        </label>
                      )
                    })}
                </div>
              </fieldset>
            )}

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
              <Icon name="ideas" />
              {planningMode === 'multi'
                ? (loading ? 'Building meal plan…' : 'Build meal plan')
                : (loading && requestMode === 'sample' ? 'Finding recipes…' : 'Explore recipes')}
            </button>
            {planningMode === 'single' && options.generationMode === 'live' && (
              <button type="button" disabled={loading} onClick={() => void generate('live')} className="sample-button inline-flex items-center justify-center gap-2">
                <Icon name="spark" />{loading && requestMode === 'live' ? 'Creating AI ideas…' : 'Create AI meal ideas'}
              </button>
            )}
          </div>

          {loading && <p role="status" className="text-xs text-muted loading-label">
            {planningMode === 'multi'
              ? 'Planning meals with shared ingredients…'
              : (requestMode === 'live' ? 'Creating recipes to match your choices…' : 'Finding recipes for your kitchen…')}
          </p>}
          {requestError && <div role="alert" className="notice notice-error space-y-1.5">
            <p>{requestError.message} {(activeMode === 'multi' ? mealPlan : suggestions) ? (activeMode === 'multi' ? 'Your preferences and previous meal plan are unchanged.' : 'Your preferences and previous meal ideas are unchanged.') : 'Your preferences are unchanged.'}</p>
            {requestError.retryAfterSeconds && <p>Wait {requestError.retryAfterSeconds} seconds before trying AI recipes again, or explore curated recipes now.</p>}
            {requestError.requestId && <p className="text-xs">Request ID: {requestError.requestId}</p>}
            <button type="button" disabled={loading} className="font-semibold underline"
              onClick={() => void (planningMode === 'multi' ? generatePlan() : generate(requestMode))}>
              {planningMode === 'multi' ? 'Retry meal plan' : 'Retry meal ideas'}
            </button>
          </div>}
        </form>
      </section>

      <div className="discovery-results" aria-busy={loading}>
        {planningMode === 'multi' ? (
          mealPlan ? (
            <section aria-labelledby="meal-plan-heading">
              <div className="results-header flex-wrap gap-3">
                <div>
                  <h2 id="meal-plan-heading" className="section-heading">Your meal plan</h2>
                  <p className="mt-1 text-xs text-muted">{mealPlan.message}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge sage>{mealPlan.slots.length} {mealPlan.slots.length === 1 ? 'meal' : 'meals'} · {mealPlan.days} {mealPlan.days === 1 ? 'day' : 'days'}</Badge>
                  {mealPlan.slots.length > 0 && (
                    <button type="button" onClick={createMultiMealShoppingList} className="button-primary">
                      <Icon name="bag" />Create shopping list ({mealPlan.slots.length} {mealPlan.slots.length === 1 ? 'meal' : 'meals'})
                    </button>
                  )}
                </div>
              </div>
              {mealPlan.slots.length === 0 ? (
                <p role="status" className="mt-4 rounded-xl border border-line bg-white p-4 text-sm text-ink">
                  No curated recipes match these choices. Try another cuisine or allow more cooking time.
                </p>
              ) : (
                <div className="meal-plan-days">
                  {Array.from({ length: mealPlan.days }, (_, idx) => idx + 1).map((day) => {
                    const daySlots = mealPlan.slots.filter((slot) => slot.day === day)
                    return (
                      <section key={day} aria-label={`Day ${day}`} className="panel meal-plan-day-card">
                        <h3 className="meal-plan-day-title">Day {day}</h3>
                        <ul className="meal-plan-slot-list">
                          {daySlots.map((slot) => (
                            <li key={slot.id} className="meal-plan-slot">
                              <Link to={`/recipes/${encodeURIComponent(slot.recipe.code)}`} className="meal-plan-slot-link">
                                <img
                                  src={slot.recipe.imageUrl ?? '/images/bowl-inspiration.jpg'}
                                  alt={slot.recipe.imageUrl ? slot.recipe.name : ''}
                                  width="96"
                                  height="72"
                                  loading="lazy"
                                  className="meal-plan-slot-thumb"
                                />
                                <div className="min-w-0 flex-1">
                                  <span className="meal-plan-slot-kicker">{MEAL_TYPE_LABELS[slot.mealType] ?? slot.mealType} · {slot.recipe.cuisine}</span>
                                  <p className="meal-plan-slot-name">{slot.recipe.name}</p>
                                  <p className="meal-plan-slot-meta">
                                    <span>{slot.recipe.cookingTimeMinutes} min</span>
                                    <span>·</span>
                                    <span>{slot.servings} {slot.servings === 1 ? 'serving' : 'servings'}</span>
                                  </p>
                                </div>
                              </Link>
                              {mealPlan.alternatives.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => swapMealPlanSlot(slot.id)}
                                  className="sample-button meal-plan-swap-btn"
                                  aria-label={`Swap ${MEAL_TYPE_LABELS[slot.mealType] ?? slot.mealType} on Day ${day}`}
                                >
                                  Swap
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      </section>
                    )
                  })}
                </div>
              )}
            </section>
          ) : loading ? (
            <div className="pending-results" aria-hidden="true">
              <h2 id="section-loading" className="section-heading">Building your meal plan…</h2>
              <div className="recipe-grid">
                {[0, 1].map((index) => <div className="panel recipe-skeleton" key={index}><div /><span /><span /><span /></div>)}
              </div>
            </div>
          ) : (
            <section className="ideas-empty" aria-labelledby="ideas-empty-heading">
              <span className="empty-icon"><Icon name="ideas" /></span>
              <p className="empty-kicker">Plan your week.</p>
              <h2 id="ideas-empty-heading">One smart shopping list.</h2>
              <p>Choose your days and meals per day on the left to build a multi-day schedule with shared ingredients.</p>
              <div className="how-it-works">
                <span><b>01</b> Pick days &amp; meals</span>
                <span><b>02</b> Swap any dish</span>
                <span><b>03</b> Shop once</span>
              </div>
            </section>
          )
        ) : suggestions ? <section aria-labelledby="suggestions-heading">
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
