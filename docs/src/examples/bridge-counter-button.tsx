import { signal, type Signal } from '@pyreon/reactivity'

/**
 * Press "bump": the number changes here and in the example below.
 * Both examples have the same `share` key, so the page gives them the same signal as `shared`.
 */
export default function BridgeCounterButton(props: {
  shared?: Signal<number>
}) {
  const count = props.shared ?? signal(0)
  return (
    <div class="example-col">
      <div class="example-muted">
        Click the button. The readout below (a separate
        <code>{' <Example> '}</code>) reacts via the shared signal.
      </div>
      <div class="example-row">
        <button
          type="button"
          class="example-btn"
          onClick={() => count.update((n) => n + 1)}
        >
          + bump
        </button>
        <button
          type="button"
          class="example-btn"
          onClick={() => count.set(0)}
        >
          reset
        </button>
      </div>
      <div class="example-card">
        local view: <strong>{String(count())}</strong>
      </div>
    </div>
  )
}
