import { useEffect } from 'react'
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router'
import { MealPlanProvider } from './MealPlanProvider'
import PreferencesPage from './components/PreferencesPage'
import RecipeDetailsPage from './components/RecipeDetailsPage'
import GroceriesPage from './components/GroceriesPage'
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
  const { storageNotice, clearData, groceries } = useMealPlan()
  const isHome = location.pathname === '/'
  const neededCount = groceries.filter((item) => item.status === 'needed').length

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [location.pathname])

  return <div className="app-shell">
    <a href="#main-content" className="skip-link">Skip to content</a>
    <aside className="sidebar">
      <Link to="/" className="brand" aria-label="Meal Planner home">
        <span className="brand-mark"><Icon name="leaf" /></span>
        <span className="min-w-0">
          meal<span className="brand-light">planner</span>
          <small>Make mealtimes yours.</small>
        </span>
      </Link>
      <nav aria-label="Main navigation" className="main-nav">
        <Link to="/" aria-current={isHome || location.pathname.startsWith('/recipes/') ? 'page' : undefined}>
          <Icon name="ideas" /> Meal ideas
        </Link>
        <Link to="/groceries" aria-current={location.pathname === '/groceries' ? 'page' : undefined}>
          <Icon name="bag" />
          <span className="flex-1">Groceries</span>
          {neededCount > 0 && <span className="rounded-full bg-peach/70 px-2 py-0.5 text-xs font-semibold text-ink tabular-nums">{neededCount}</span>}
        </Link>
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
            <div className="hero-copy">
              <p className="hero-kicker"><Icon name="spark" /> WHAT’S ON YOUR MENU?</p>
              <h1 id="welcome-heading">Good food,<br /><em>less fuss.</em></h1>
            </div>
            <KitchenPhoto showCaption={false} />
          </section>
          <PreferencesPage />
        </div>
        <Routes>
          <Route path="/" element={null} />
          <Route path="/recipes/:recipeCode" element={<RecipeDetailsPage />} />
          <Route path="/groceries" element={<GroceriesPage />} />
          <Route path="*" element={<section className="panel empty-state"><Icon name="ideas" /><h1>Page not found</h1><p>This page isn’t here. Head to meal ideas to choose what to cook.</p><Link className="button-primary" to="/">Return to meal ideas</Link></section>} />
        </Routes>
        <footer className="page-footer"><span>Meal Planner · Make mealtimes yours.</span><span>Dunnes Stores · Tesco Ireland · Asia Market</span></footer>
      </main>
    </div>
  </div>
}
