import { Match, Switch } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

const states = ['loading', 'ready', 'failed'] as const

/**
 * `<Switch>` shows the first `<Match>` whose condition is true.
 * Press Next: one panel leaves the page and the next one takes its place.
 */
export default function CoreSwitchMatch() {
  const index = signal(0)
  const state = () => states[index() % states.length]

  return (
    <div class="col">
      <div class="row">
        <button onClick={() => index.update((n) => n + 1)}>Next</button>
        <span class="badge">{state()}</span>
      </div>
      <Switch>
        <Match when={() => state() === 'loading'}>
          <div class="card muted">Loading the report…</div>
        </Match>
        <Match when={() => state() === 'ready'}>
          <div class="card">The report is ready.</div>
        </Match>
        <Match when={() => state() === 'failed'}>
          <div class="card">The report could not be loaded.</div>
        </Match>
      </Switch>
    </div>
  )
}
