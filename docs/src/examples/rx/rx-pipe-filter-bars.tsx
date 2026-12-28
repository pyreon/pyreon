import { signal } from '@pyreon/reactivity'
import { rx } from '@pyreon/rx'

function Bars(props: { label: string; values: number[]; color: string }) {
  return (
    <div class="card" style={{ flex: '1' }}>
      <div>
        {props.label}: {props.values.join(', ') || 'nothing'}
      </div>
      <div class="row" style={{ alignItems: 'flex-end', height: '110px', flexWrap: 'nowrap' }}>
        {props.values.map((value) => (
          <div
            style={{
              width: '22px',
              height: `${value * 9}px`,
              borderRadius: '4px',
              background: props.color,
            }}
          />
        ))}
      </div>
    </div>
  )
}

/**
 * `rx.pipe` runs both steps in one go: keep the values from 3 up, then double them.
 * Press the button and watch green bars come and go.
 */
export default function RxPipeFilterBars() {
  const source = signal([1, 4, 2, 5, 3])
  const result = rx.pipe(
    source,
    (list: number[]) => list.filter((value) => value >= 3),
    (list: number[]) => list.map((value) => value * 2),
  )
  const shift = () => source.update((list) => list.map((value) => (value % 6) + 1))

  return (
    <div class="col">
      <div>
        <button onClick={shift}>Change the source</button>
      </div>
      <div class="row">
        <Bars label="source" values={source()} color="var(--accent)" />
        <Bars label="result" values={result()} color="#16a34a" />
      </div>
    </div>
  )
}
