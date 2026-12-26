import { useCounter } from '@pyreon/hooks'

const min = 0
const max = 5

/**
 * The counter stays between `min` and `max`: "Add 2" at 4 stops at 5.
 * `reset` goes back to the first value, which is 1 here.
 */
export default function UseCounterClamped() {
  const { count, inc, dec, reset } = useCounter(1, { min, max })

  return (
    <div class="col">
      <div class="card">
        Guests: <strong>{count()}</strong> <span class="muted">(at most {max})</span>
      </div>
      <div class="row">
        <button disabled={count() === min} onClick={() => dec()}>
          Remove 1
        </button>
        <button disabled={count() === max} onClick={() => inc()}>
          Add 1
        </button>
        <button disabled={count() === max} onClick={() => inc(2)}>
          Add 2
        </button>
        <button onClick={reset}>Reset</button>
      </div>
    </div>
  )
}
