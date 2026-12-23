import { signal } from '@pyreon/reactivity'

/**
 * Press Increment. The component does not run again, so `atStart` keeps its first value.
 * The JSX that calls `count()` stays up to date.
 */
export default function ComponentBodyRunsOnceOnlyThunksReRun() {
  const count = signal(0)
  const atStart = count()

  return (
    <div class="col">
      <div class="card">
        <div>
          Read once in the body: <strong>{atStart}</strong>
        </div>
        <div>
          Read in the JSX: <strong>{count()}</strong>
        </div>
      </div>
      <div>
        <button onClick={() => count.update((n) => n + 1)}>Increment</button>
      </div>
    </div>
  )
}
