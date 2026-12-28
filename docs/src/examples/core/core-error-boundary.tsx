import { ErrorBoundary, Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

function BrokenReport(): never {
  throw new Error('The report has no data.')
}

/**
 * Press Break: the report throws, and the boundary shows its fallback instead.
 * The rest of the page keeps working. `reset` builds the content again.
 */
export default function CoreErrorBoundary() {
  const broken = signal(false)

  const fallback = (error: unknown, reset: () => void) => {
    const recover = () => {
      broken.set(false)
      reset()
    }

    return (
      <div class="card row" role="alert">
        <span>{error instanceof Error ? error.message : 'Something went wrong.'}</span>
        <button onClick={recover}>Reset</button>
      </div>
    )
  }

  return (
    <div class="col">
      <div>
        <button onClick={() => broken.set(true)}>Break</button>
      </div>
      <ErrorBoundary fallback={fallback}>
        <Show when={() => broken()} fallback={<div class="card">The report is fine.</div>}>
          <BrokenReport />
        </Show>
      </ErrorBoundary>
    </div>
  )
}
