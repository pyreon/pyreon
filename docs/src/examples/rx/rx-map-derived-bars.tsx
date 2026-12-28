import { signal } from '@pyreon/reactivity'
import { rx } from '@pyreon/rx'

function Bars(props: { label: string; values: number[] }) {
  return (
    <div class="card" style={{ flex: '1' }}>
      <div>
        {props.label}: {props.values.join(', ')}
      </div>
      <div class="row" style={{ alignItems: 'flex-end', height: '110px', flexWrap: 'nowrap' }}>
        {props.values.map((value) => (
          <div
            style={{
              width: '22px',
              height: `${value * 9}px`,
              borderRadius: '4px',
              background: 'var(--accent)',
            }}
          />
        ))}
      </div>
    </div>
  )
}

/**
 * `rx.map` returns a new live list: every value of `source`, times two.
 * Change the source, and the bars on the right follow.
 */
export default function RxMapDerivedBars() {
  const source = signal([2, 4, 3, 5])
  const doubled = rx.map(source, (value) => value * 2)
  const shift = () => source.update((list) => list.map((value) => (value % 6) + 1))

  return (
    <div class="col">
      <div>
        <button onClick={shift}>Change the source</button>
      </div>
      <div class="row">
        <Bars label="source" values={source()} />
        <Bars label="doubled" values={doubled()} />
      </div>
    </div>
  )
}
