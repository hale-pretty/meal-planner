import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router'
import { MealPlanProvider } from './MealPlanProvider'
import PreferencesPage from './components/PreferencesPage'
import RecipeDetailsPage from './components/RecipeDetailsPage'
import GroceriesPage from './components/GroceriesPage'
import { useMealPlan } from './useMealPlan'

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
  return <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center px-6 py-16 sm:px-12">
    <header className="mb-10 max-w-2xl">
      <p className="mb-4 text-sm font-semibold uppercase tracking-widest text-emerald-800">Meal Planner</p>
      <h1 className="text-4xl font-semibold tracking-tight text-slate-950 sm:text-5xl">A little planning.<br />A better mealtime.</h1>
      <p className="mt-6 leading-relaxed text-slate-600">Choose what works for you, and we’ll use it to find meal ideas.</p>
      <nav className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        {!isHome && <><Link to="/" className="font-semibold text-emerald-800 underline">Meal ideas</Link><Link to="/groceries" className="font-semibold text-emerald-800 underline">Groceries</Link></>}
        <button type="button" onClick={clearData} className="font-semibold text-emerald-800 underline">Clear my data</button>
      </nav>
      <p className="mt-2 text-sm text-slate-500">Your plan is saved in this browser and doesn’t sync across devices.</p>
      {storageNotice && <p role="status" className="mt-2 text-sm text-amber-900">{storageNotice === 'invalid'
        ? 'We couldn’t use the saved plan because its data was invalid or outdated. Starting fresh.'
        : 'Browser storage is unavailable. Your plan will only be kept for this session.'}</p>}
    </header>
    <div hidden={!isHome}>
      <PreferencesPage />
    </div>
    <Routes>
      <Route path="/" element={null} />
      <Route path="/recipes/:recipeCode" element={<RecipeDetailsPage />} />
      <Route path="/groceries" element={<GroceriesPage />} />
      <Route path="*" element={<p>Page not found. <Link to="/">Return to meal ideas</Link>.</p>} />
    </Routes>
  </main>
}
