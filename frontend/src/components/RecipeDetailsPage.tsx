import { isSampleShoppingRecipe } from '../shoppingRecipe'
import { Link, useNavigate, useParams } from 'react-router'
import { useState } from 'react'
import { useMealPlan } from '../useMealPlan'
import { formatQuantity, scaleIngredients } from '../recipeQuantities'
import { buildGroceryItems } from '../groceries'
import { Badge, Icon, KitchenPhoto } from './Design'
import Modal from './Modal'

export default function RecipeDetailsPage() {
  const { recipeCode } = useParams()
  const { suggestions, selectedRecipe, setSelectedRecipe, servings, setServings, groceries, setGroceries } = useMealPlan()
  const navigate = useNavigate()
  const recipe = suggestions?.recipes.find((item) => item.code === recipeCode)
    ?? (selectedRecipe?.code === recipeCode && !isSampleShoppingRecipe(selectedRecipe) ? selectedRecipe : undefined)
  const [servingsByRecipe, setServingsByRecipe] = useState<Record<string, string>>({})
  const [showReplaceDialog, setShowReplaceDialog] = useState(false)

  if (!recipe) return <section className="panel empty-state"><span className="empty-icon"><Icon name="ideas" /></span>
    <h2 className="text-2xl font-semibold">Recipe unavailable</h2>
    <p className="mt-3 text-muted">This recipe is no longer in your meal ideas. Go back to find another dish.</p>
    <Link to="/" className="mt-5 inline-block font-semibold text-primary underline">Back to meal ideas</Link>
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
    <div className="recipe-detail-header panel"><div className="recipe-intro"><Badge>{recipe.cuisine}</Badge>
    <h1 className="recipe-title">{recipe.name}</h1>
    <p className="mt-3 leading-relaxed text-muted">{recipe.description}</p>
    <div className="detail-metadata"><span><Icon name="clock" />{recipe.cookingTimeMinutes} minutes</span><span><Icon name="ideas" />{recipe.mealType}</span>{recipe.dietLabels.map((label) => <Badge key={label} sage>{label}</Badge>)}</div>
    <label className="mt-6 inline-flex items-center gap-3 font-medium text-ink">Servings
      <input aria-label="Servings" type="number" min="1" max="8" step="1" value={currentServings}
        onChange={(event) => {
          setServingsByRecipe((current) => ({ ...current, [recipe.code]: event.target.value }))
          const value = Number(event.target.value)
          if (selectedRecipe?.code === recipe.code && Number.isInteger(value) && value >= 1 && value <= 8) {
            setServings(value)
            setGroceries(buildGroceryItems(recipe.ingredients, value, recipe.servings, groceries, true))
          }
        }}
        className="w-20 rounded-lg border border-line-strong px-3 py-2" />
    </label>
    <div className="mt-6"><button type="button" onClick={() => createChecklist()} className="button-primary"><Icon name="bag" />Create shopping list</button></div>
    </div><KitchenPhoto /></div>
    {showReplaceDialog && <Modal onClose={() => setShowReplaceDialog(false)} labelledBy="replace-checklist-title" describedBy="replace-checklist-description">
        <h3 id="replace-checklist-title" className="text-xl font-semibold text-ink">Replace shopping list?</h3>
        <p id="replace-checklist-description" className="mt-3 leading-relaxed text-muted">This replaces your current list. Your product choices and “Have it” marks will be cleared.</p>
        <div className="mt-6 flex justify-end gap-3">
          <button type="button" onClick={() => setShowReplaceDialog(false)} className="rounded-lg border border-line-strong px-4 py-2 font-semibold text-ink hover:bg-cream">Cancel</button>
          <button type="button" onClick={() => createChecklist(true)} className="rounded-lg bg-primary px-4 py-2 font-semibold text-white hover:bg-primary-hover">Replace list</button>
        </div>
    </Modal>}
    <div className="recipe-content-grid"><section className="panel ingredient-panel" aria-labelledby="ingredients-heading">
      <p className="eyebrow">WHAT YOU’LL NEED</p>
      <h2 id="ingredients-heading" className="text-xl font-semibold">Ingredients</h2>
      <ul className="ingredient-list">{ingredients.map((item) => <li key={item.code}>{formatQuantity(item.quantity)} {item.unit} {item.name}{item.form ? `, ${item.form}` : ''}</li>)}</ul>
    </section>
    <section className="panel instructions-panel" aria-labelledby="steps-heading">
      <p className="eyebrow">LET’S GET COOKING</p>
      <h2 id="steps-heading" className="text-xl font-semibold">Instructions</h2>
      <ol className="instruction-list">{recipe.steps.map((step) => <li key={step.number}>{step.instruction}</li>)}</ol>
    </section></div>
  </article>
}
