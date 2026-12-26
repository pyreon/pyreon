import { computed, signal, type Signal } from '@pyreon/reactivity'

/**
 * This example has no button of its own. It reads the signal that it shares with the example above,
 * and the two computed values follow it too.
 */
export default function BridgeCounterReadout(props: {
  shared?: Signal<number>
}) {
  const count = props.shared ?? signal(0)
  const doubled = computed(() => count() * 2)
  const parity = computed(() => (count() % 2 === 0 ? 'even' : 'odd'))

  return (
    <div class="example-col">
      <div class="example-muted">
        This is another component. It does not know the button above: it only
        reads the signal that both of them get.
      </div>
      <div class="example-card">
        <div>
          shared value: <strong>{String(count())}</strong>
        </div>
        <div>
          doubled (computed): <strong>{String(doubled())}</strong>
        </div>
        <div>
          parity (computed): <strong>{parity()}</strong>
        </div>
      </div>
    </div>
  )
}
