import { createMachine } from '@pyreon/machine'
import { signal } from '@pyreon/reactivity'

const events = ['FETCH', 'SUCCESS', 'ERROR', 'RETRY', 'RESET'] as const
type Event = (typeof events)[number]

/**
 * Press any event. The machine moves only if its current state lists that event.
 * In `idle`, only FETCH does something; the other events are ignored.
 */
export default function StateMachineOnlyValidTransitionsFire() {
  const machine = createMachine({
    initial: 'idle',
    states: {
      idle: { on: { FETCH: 'loading' } },
      loading: { on: { SUCCESS: 'done', ERROR: 'error' } },
      done: { on: { RESET: 'idle' } },
      error: { on: { RETRY: 'loading', RESET: 'idle' } },
    },
  })
  const result = signal('Press an event.')

  const send = (event: Event) => {
    const before = machine()
    const after = machine.send(event)
    result.set(
      after === before ? `${event} is ignored in "${before}".` : `${event}: ${before} → ${after}`,
    )
  }

  return (
    <div class="col">
      <div class="card">
        State: <span class="badge">{machine()}</span>
      </div>
      <div class="row">
        {events.map((event) => (
          <button onClick={() => send(event)}>{event}</button>
        ))}
      </div>
      <output>{result()}</output>
      <div class="muted">Allowed now: {machine.nextEvents().join(', ')}</div>
    </div>
  )
}
