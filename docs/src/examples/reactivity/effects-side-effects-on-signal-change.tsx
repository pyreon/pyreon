import { effect, signal } from '@pyreon/reactivity'

/**
 * The effect runs once at the start and again after each change of `count`.
 * It reads `count`, so it follows it. It stops when the component goes away.
 */
export default function EffectsSideEffectsOnSignalChange() {
  const count = signal(0)
  const log = signal<string[]>([])

  effect(() => {
    const line = `count is ${count()}`
    log.update((lines) => [...lines, line].slice(-6))
  })

  return (
    <div class="col">
      <div class="row">
        <button onClick={() => count.update((n) => n + 1)}>Increment</button>
        <button onClick={() => count.set(0)}>Reset</button>
      </div>
      <div class="card">
        <div class="muted">The last 6 runs of the effect</div>
        <pre class="example-log">{log().join('\n')}</pre>
      </div>
    </div>
  )
}
