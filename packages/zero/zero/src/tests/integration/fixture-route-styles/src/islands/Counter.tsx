import { signal } from '@pyreon/reactivity'
import '../styles/counter.css'

export default function Counter() {
  const count = signal(0)

  return (
    <button type="button" class="counter" onClick={() => count.set(count() + 1)}>
      {count()}
    </button>
  )
}
