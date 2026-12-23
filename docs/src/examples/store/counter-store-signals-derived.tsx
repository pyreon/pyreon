import { computed, defineStore, signal } from '@pyreon/store'

const useCounter = defineStore('docs-counter', () => {
  const count = signal(0)
  const doubled = computed(() => count() * 2)
  const increment = () => count.update((n) => n + 1)
  const decrement = () => count.update((n) => n - 1)

  return { count, doubled, increment, decrement }
})

/**
 * The store holds the state, a derived value and the actions; the component only shows them.
 * `reset` comes with every store and brings back the first values.
 */
export default function CounterStoreSignalsDerived() {
  const { store, reset } = useCounter()

  return (
    <div class="col">
      <div class="card">
        <div>
          Count: <strong>{store.count()}</strong>
        </div>
        <div>
          Doubled: <strong>{store.doubled()}</strong>
        </div>
      </div>
      <div class="row">
        <button onClick={store.increment}>Increment</button>
        <button onClick={store.decrement}>Decrement</button>
        <button onClick={reset}>Reset</button>
      </div>
    </div>
  )
}
