import { useQuery } from '@tanstack/react-query'
import { fetchOptions } from '../api/options'
import PreferencesForm from './PreferencesForm'
import { useMealPlan } from '../useMealPlan'

export default function PreferencesPage() {
  const { clearRevision } = useMealPlan()
  const options = useQuery({
    queryKey: ['options'],
    queryFn: ({ signal }) => fetchOptions(signal),
    retry: false,
    staleTime: 5 * 60 * 1000,
  })

  if (options.isPending) {
    return (
      <section aria-labelledby="preferences-heading" className="panel options-state">
        <h2 id="preferences-heading" className="text-2xl font-semibold text-ink">Your meal preferences</h2>
        <p role="status" className="mt-4 text-muted loading-label">Loading meal preferences…</p><div className="skeleton-fields" aria-hidden="true"><span /><span /><span /><span /></div>
      </section>
    )
  }

  if (options.isError) {
    return (
      <section aria-labelledby="preferences-heading" className="panel options-state">
        <h2 id="preferences-heading" className="text-2xl font-semibold text-ink">Your meal preferences</h2>
        <p role="alert" className="mt-4 text-muted">
          We couldn’t load meal preferences. Try again to choose what you’d like to cook.
        </p>
        <button type="button" onClick={() => void options.refetch()} disabled={options.isFetching}
          className="mt-6 rounded-lg bg-primary px-5 py-3 font-semibold text-white hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary">
          {options.isFetching ? 'Retrying…' : 'Try again'}
        </button>
      </section>
    )
  }

  return <PreferencesForm key={clearRevision} options={options.data} />
}
