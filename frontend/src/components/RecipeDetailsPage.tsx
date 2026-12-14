import { Link, useNavigate, useParams } from 'react-router'
import { useEffect, useState } from 'react'
import { useMealPlan } from '../useMealPlan'
import { fetchRecipe, type MealRecipe } from '../api/mealSuggestions'
import { formatQuantity, scaleIngredients } from '../recipeQuantities'
import { buildGroceryItems } from '../groceries'
import { Badge, Icon, KitchenPhoto } from './Design'
import Modal from './Modal'

export default function RecipeDetailsPage() {
  const { recipeCode } = useParams()
  const { suggestions, selectedRecipe, setSelectedRecipe, servings, setServings, groceries, setGroceries } = useMealPlan()
  const navigate = useNavigate()
  const inMemoryRecipe = suggestions?.recipes.find((item) => item.code === recipeCode)
    ?? (selectedRecipe?.code === recipeCode ? selectedRecipe : undefined)
  const canFetchDirect = Boolean(!inMemoryRecipe && recipeCode && !recipeCode.startsWith('live-') && typeof globalThis.fetch === 'function')
  const [fetched, setFetched] = useState<{ code: string; recipe: MealRecipe | null } | null>(null)
  const [servingsByRecipe, setServingsByRecipe] = useState<Record<string, string>>({})
  const [showReplaceDialog, setShowReplaceDialog] = useState(false)

  useEffect(() => {
    if (!canFetchDirect || !recipeCode) return
    const controller = new AbortController()
    fetchRecipe(recipeCode, controller.signal)
      .then((loaded) => { if (!controller.signal.aborted) setFetched({ code: recipeCode, recipe: loaded }) })
      .catch(() => { if (!controller.signal.aborted) setFetched({ code: recipeCode, recipe: null }) })
    return () => controller.abort()
  }, [canFetchDirect, recipeCode])

  const recipe = inMemoryRecipe ?? (fetched !== null && fetched.code === recipeCode ? fetched.recipe ?? undefined : undefined)
  const loadingDirect = canFetchDirect && fetched?.code !== recipeCode

  if (loadingDirect) {
    return <section className="panel"><p role="status" className="text-sm text-muted loading-label">Loading recipe…</p></section>
  }

  if (!recipe) return <section className="panel empty-state">
    <span className="empty-icon"><Icon name="ideas" /></span>
    <h2>Recipe unavailable</h2>
    <p>This recipe is no longer in your meal ideas. Go back to find another dish.</p>
    <Link to="/" className="button-primary">Back to meal ideas</Link>
  </section>

  const servingsInput = servingsByRecipe[recipe.code] ?? String(selectedRecipe?.code === recipe.code && servings ? servings : recipe.servings)
  const parsedServings = Number(servingsInput)
  const currentServings = Number.isInteger(parsedServings) && parsedServings >= 1 && parsedServings <= 8
    ? parsedServings : recipe.servings
  const ingredients = scaleIngredients(recipe.ingredients, recipe.servings, currentServings)

  const createChecklist = (replace = false) => {
    const replacing = selectedRecipe?.code !== recipe.code
    const hasProgress = groceries.some((item) => item.status !== 'needed' || item.selectedProduct)
    if (!replace && replacing && groceries.length > 0 && hasProgress) {
      setShowReplaceDialog(true)
      return
    }
    const previous = replacing ? [] : groceries
    setShowReplaceDialog(false)
    setSelectedRecipe(recipe)
    setServings(currentServings)
    setGroceries(buildGroceryItems(recipe.ingredients, currentServings, recipe.servings, previous, currentServings !== servings))
    navigate('/groceries')
  }

  return <article className="recipe-detail">
    <Link to="/" className="back-link">← Back to meal ideas</Link>
    <div className="recipe-detail-header panel">
      <div className="recipe-intro">
        <div className="flex flex-wrap items-center gap-2">
          <Badge><span className="capitalize">{recipe.cuisine}</span></Badge>
          {recipe.dietLabels.map((label) => <Badge key={label} sage><span className="capitalize">{label}</span></Badge>)}
        </div>
        <h1 className="recipe-title">{recipe.name}</h1>
        {recipe.nativeName && <p className="mt-1 text-sm text-muted">{recipe.nativeName}</p>}
        <p className="mt-2.5 text-sm leading-relaxed text-muted">{recipe.description}</p>
        <div className="detail-metadata">
          <span><Icon name="clock" />{recipe.cookingTimeMinutes} minutes</span>
          <span className="capitalize"><Icon name="ideas" />{recipe.mealType}</span>
          {recipe.sourceUrl && (
            <span>
              Adapted from {recipe.sourceAuthor ? `${recipe.sourceAuthor} · ` : ''}
              <a href={recipe.sourceUrl} target="_blank" rel="noreferrer" className="font-semibold text-primary underline">view original recipe</a>
            </span>
          )}
        </div>
        <div className="recipe-actions-bar">
          <label className="inline-flex items-center gap-2.5 text-sm font-medium text-ink">
            Servings
            <input aria-label="Servings" type="number" min="1" max="8" step="1" value={currentServings}
              onChange={(event) => {
                setServingsByRecipe((current) => ({ ...current, [recipe.code]: event.target.value }))
                const value = Number(event.target.value)
                if (selectedRecipe?.code === recipe.code && Number.isInteger(value) && value >= 1 && value <= 8) {
                  setServings(value)
                  setGroceries(buildGroceryItems(recipe.ingredients, value, recipe.servings, groceries, true))
                }
              }}
              className="w-18" />
          </label>
          <button type="button" onClick={() => createChecklist()} className="button-primary">
            <Icon name="bag" />Create shopping list
          </button>
        </div>
      </div>
      <KitchenPhoto
        imageUrl={recipe.imageUrl}
        alt={recipe.name}
        caption={recipe.imageUrl ? (recipe.sourceAuthor ? `Photo · ${recipe.sourceAuthor}` : 'Dish photo') : 'Illustrative food photo'}
      />
    </div>
    {showReplaceDialog && <Modal onClose={() => setShowReplaceDialog(false)} labelledBy="replace-checklist-title" describedBy="replace-checklist-description">
      <h3 id="replace-checklist-title" className="text-lg font-semibold text-ink">Replace shopping list?</h3>
      <p id="replace-checklist-description" className="mt-2 text-sm leading-relaxed text-muted">This replaces your current list. Your product choices and “Have it” marks will be cleared.</p>
      <div className="mt-5 flex justify-end gap-2.5">
        <button type="button" onClick={() => setShowReplaceDialog(false)} className="sample-button">Cancel</button>
        <button type="button" onClick={() => createChecklist(true)} className="button-primary">Replace list</button>
      </div>
    </Modal>}
    <div className="recipe-content-grid">
      <section className="panel ingredient-panel" aria-labelledby="ingredients-heading">
        <h2 id="ingredients-heading" className="section-heading">Ingredients</h2>
        <ul className="ingredient-list">
          {ingredients.map((item) => (
            <li key={item.code}>
              {formatQuantity(item.quantity)} {item.unit.toLowerCase()} {item.name}{item.form ? `, ${item.form}` : ''}{item.note ? ` (${item.note})` : ''}
            </li>
          ))}
        </ul>
      </section>
      <section className="panel instructions-panel" aria-labelledby="steps-heading">
        <h2 id="steps-heading" className="section-heading">Instructions</h2>
        <ol className="instruction-list">
          {recipe.steps.map((step) => <li key={step.number}>{step.instruction}</li>)}
        </ol>
      </section>
    </div>
  </article>
}
