import { model } from '@pyreon/state-tree'

const steps = ['Cart', 'Address', 'Payment', 'Review']

const Checkout = model({ state: { completed: 0 } })
  .views((self) => ({ done: () => self.completed() === steps.length }))
  .actions((self) => ({
    next: () => self.completed.update((n) => Math.min(steps.length, n + 1)),
    back: () => self.completed.update((n) => Math.max(0, n - 1)),
  }))

/**
 * The actions `next` and `back` change the state; the tiles follow it.
 * The view `done` becomes true when every tile is lit.
 */
export default function StModelProgressTiles() {
  const checkout = Checkout.create()

  return (
    <div class="col">
      <div class="row">
        {steps.map((step, index) => (
          <span
            class="card"
            style={{
              background: index < checkout.completed() ? 'var(--accent)' : 'var(--bg)',
              color: index < checkout.completed() ? 'var(--bg)' : 'var(--text)',
              transition: 'background 0.2s',
            }}
          >
            {step}
          </span>
        ))}
      </div>
      <div class="row">
        <button disabled={checkout.completed() === 0} onClick={checkout.back}>
          Back
        </button>
        <button disabled={checkout.done()} onClick={checkout.next}>
          Next
        </button>
        <output style={{ color: checkout.done() ? 'var(--accent)' : 'var(--muted)' }}>
          {checkout.done()
            ? 'All steps are complete.'
            : `${checkout.completed()} of ${steps.length} complete`}
        </output>
      </div>
    </div>
  )
}
