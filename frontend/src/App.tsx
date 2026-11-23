import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router'
import { MealPlanProvider } from './MealPlanProvider'
import PreferencesPage from './components/PreferencesPage'
import RecipeDetailsPage from './components/RecipeDetailsPage'
import GroceriesPage from './components/GroceriesPage'
import SampleRecipeDetailsPage from './components/SampleRecipeDetailsPage'
import { useMealPlan } from './useMealPlan'
import { Icon, KitchenPhoto } from './components/Design'

export default function App() {
  return (
    <BrowserRouter>
      <MealPlanProvider>
        <AppLayout />
      </MealPlanProvider>
    </BrowserRouter>
  )
}

function AppLayout() {
  const location = useLocation()
  const { storageNotice, clearData } = useMealPlan()
  const isHome = location.pathname === '/'
  return <div className="app-shell">
    <a href="#main-content" className="skip-link">Skip to content</a>
    <aside className="sidebar">
      <Link to="/" className="brand" aria-label="Meal Planner home"><span className="brand-mark"><Icon name="leaf" /></span><span>meal<span className="brand-light">planner</span><small>Make mealtimes yours.</small></span></Link>
      <p className="nav-label">YOUR KITCHEN</p>
      <nav aria-label="Main navigation" className="main-nav">
        <Link to="/" aria-current={isHome || location.pathname.startsWith('/recipes/') || location.pathname.startsWith('/sample-recipes/') ? 'page' : undefined}><Icon name="ideas" /> Meal ideas <span className="nav-arrow" aria-hidden="true">↗</span></Link>
        <Link to="/groceries" aria-current={location.pathname === '/groceries' ? 'page' : undefined}><Icon name="bag" /> Groceries</Link>
      </nav>
      <div className="sidebar-footer"><button type="button" onClick={clearData}>Clear my data</button></div>
    </aside>
    <div className="workspace">
      <main id="main-content" className="page-content" tabIndex={-1}>
        {storageNotice && <p role="status" className="notice notice-warning">{storageNotice === 'invalid'
          ? 'Your saved plan couldn’t be restored. Choose your preferences to start a new one.'
          : 'This browser can’t save your plan. You can keep using it, but your choices may be lost when you leave.'}</p>}
        <div hidden={!isHome}>
          <section className="welcome-hero" aria-labelledby="welcome-heading">
            <div className="hero-copy"><p className="eyebrow"><Icon name="spark" /> WHAT’S ON YOUR MENU?</p><h1 id="welcome-heading">Good food,<br /><em>less fuss.</em></h1><p>Recipes for your appetite. Ingredients for your basket.</p><div className="hero-footnote"><span><Icon name="check" /> Your taste</span><span><Icon name="check" /> Your time</span><span><Icon name="check" /> Your diet</span></div></div>
            <KitchenPhoto showCaption={false} />
          </section>
          <PreferencesPage />
        </div>
        <Routes>
          <Route path="/" element={null} />
          <Route path="/recipes/:recipeCode" element={<RecipeDetailsPage />} />
          <Route path="/sample-recipes" element={<Navigate to="/" replace />} />
          <Route path="/sample-recipes/:recipeCode" element={<SampleRecipeDetailsPage />} />
          <Route path="/groceries" element={<GroceriesPage />} />
          <Route path="*" element={<section className="panel empty-state"><Icon name="ideas" /><h1>Page not found</h1><p>This page isn’t here. Head to meal ideas to choose what to cook.</p><Link className="button-primary" to="/">Return to meal ideas</Link></section>} />
        </Routes>
        <footer className="page-footer"><span>Enjoy the cooking. And the eating.</span><span>Meal Planner · Make mealtimes yours.</span></footer>
      </main>
    </div>
  </div>
}
