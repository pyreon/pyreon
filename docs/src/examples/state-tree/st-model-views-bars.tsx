import { model } from '@pyreon/state-tree'

const Counter = model({ state: { count: 2 } })
  .views((self) => ({ doubled: () => self.count() * 2 }))
  .actions((self) => ({
    increment: () => self.count.update((n) => Math.min(6, n + 1)),
    decrement: () => self.count.update((n) => Math.max(0, n - 1)),
  }))

function Bar(props: { label: string; value: number }) {
  return (
    <div class="col" style={{ gap: '4px' }}>
      <span>
        {props.label}: {props.value}
      </span>
      <div
        style={{
          width: `${props.value * 8 + 2}%`,
          height: '20px',
          borderRadius: '4px',
          background: 'var(--accent)',
          transition: 'width 0.25s',
        }}
      />
    </div>
  )
}

/**
 * The buttons change `count` through the actions of the model.
 * `doubled` is a view: it is worked out from `count`, and its bar is always twice as long.
 */
export default function StModelViewsBars() {
  const counter = Counter.create()

  return (
    <div class="col">
      <Bar label="count" value={counter.count()} />
      <Bar label="doubled" value={counter.doubled()} />
      <div class="row">
        <button onClick={counter.increment}>Increment</button>
        <button onClick={counter.decrement}>Decrement</button>
      </div>
    </div>
  )
}
