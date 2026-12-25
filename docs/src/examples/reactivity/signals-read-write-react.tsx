import { signal } from '@pyreon/reactivity'

/**
 * `count()` reads the signal, `.set()` and `.update()` write it.
 * A click changes the number in the badge and nothing else on the page.
 */
export default function SignalsReadWriteReact() {
  const count = signal(0)

  return (
    <div class="col">
      <div class="row">
        <button onClick={() => count.update((n) => n + 1)}>Increment</button>
        <button onClick={() => count.update((n) => n - 1)}>Decrement</button>
        <button onClick={() => count.set(0)}>Reset</button>
      </div>
      <div class="card">
        Count: <span class="badge">{count()}</span>
      </div>
    </div>
  )
}
