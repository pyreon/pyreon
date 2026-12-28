import { Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

/**
 * `<Show>` puts its children on the page while `when` is true, and the fallback otherwise.
 * Only one of the two exists at a time.
 */
export default function CoreShowToggle() {
  const signedIn = signal(true)

  return (
    <div class="col">
      <div>
        <button onClick={() => signedIn.update((value) => !value)}>Toggle</button>
      </div>
      <Show when={() => signedIn()} fallback={<div class="card muted">Please sign in.</div>}>
        <div class="card">Welcome back!</div>
      </Show>
    </div>
  )
}
