import { signal } from '@pyreon/reactivity'
import { rx } from '@pyreon/rx'

const catalog = [
  { item: 'Coffee', price: 4 },
  { item: 'Cake', price: 6 },
  { item: 'Sandwich', price: 9 },
]

/**
 * Add something to the bill. Each function gets the signal and returns one live value.
 * `sum` and `average` give a number; `max` gives the whole item with the highest price.
 */
export default function RxAggregationSumAvgMax() {
  const bill = signal(catalog)
  const total = rx.sum(bill, 'price')
  const average = rx.average(bill, 'price')
  const dearest = rx.max(bill, 'price')

  return (
    <div class="col">
      <div class="row">
        {catalog.map((entry) => (
          <button onClick={() => bill.update((list) => [...list, entry])}>
            Add {entry.item} (${entry.price})
          </button>
        ))}
        <button onClick={() => bill.set([])}>Clear</button>
      </div>
      <div class="muted">
        {bill()
          .map((entry) => entry.item)
          .join(', ') || 'The bill is empty.'}
      </div>
      <div class="row">
        <div class="card">Sum: ${total()}</div>
        <div class="card">Average: ${average().toFixed(2)}</div>
        <div class="card">Max: {dearest()?.item ?? 'none'}</div>
      </div>
    </div>
  )
}
