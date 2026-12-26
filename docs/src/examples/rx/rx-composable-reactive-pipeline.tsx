import { For } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { rx } from '@pyreon/rx'

/**
 * Three steps: filter by price, sort by name, take the first three.
 * Each step gets the result of the one before, and the list follows the price limit.
 */
export default function RxComposableReactivePipeline() {
  const maxPrice = signal(5)
  const fruits = signal([
    { name: 'Mango', price: 4 },
    { name: 'Apple', price: 1 },
    { name: 'Papaya', price: 6 },
    { name: 'Cherry', price: 5 },
    { name: 'Banana', price: 2 },
  ])

  const affordable = rx.filter(fruits, (fruit) => fruit.price <= maxPrice())
  const sorted = rx.sortBy(affordable, 'name')
  const firstThree = rx.take(sorted, 3)

  return (
    <div class="col">
      <div class="row">
        <label class="row">
          Highest price
          <input
            type="range"
            min="0"
            max="6"
            value={maxPrice()}
            onInput={(e) => maxPrice.set(e.currentTarget.valueAsNumber)}
          />
        </label>
        <span class="badge">${maxPrice()}</span>
      </div>
      <div class="muted">
        {affordable().length} of {fruits().length} fruits fit, the first {firstThree().length} by
        name:
      </div>
      <div class="row">
        <For each={firstThree()} by={(fruit) => fruit.name}>
          {(fruit) => (
            <span class="card">
              {fruit.name}, ${fruit.price}
            </span>
          )}
        </For>
      </div>
    </div>
  )
}
