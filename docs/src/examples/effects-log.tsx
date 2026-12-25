import { effect, signal } from '@pyreon/reactivity'

/**
 * Press Increment: the effect reads `count`, so it runs once at the start and after each change.
 * The log shows its last six runs.
 */
export default function EffectsLog() {
  const count = signal(0)
  const log = signal<string[]>([])

  effect(() => {
    const c = count()
    log.update((arr) => [...arr, `count = ${c}`].slice(-6))
  })

  return (
    <div class="example-col">
      <div class="example-row">
        <button
          type="button"
          class="example-btn"
          onClick={() => count.update((n) => n + 1)}
        >
          + Increment
        </button>
        <button
          type="button"
          class="example-btn"
          onClick={() => count.set(0)}
        >
          Reset
        </button>
      </div>
      <div class="example-card">
        <div class="example-muted">effect log (last 6):</div>
        <pre class="example-log">{log().join('\n')}</pre>
      </div>
    </div>
  )
}
