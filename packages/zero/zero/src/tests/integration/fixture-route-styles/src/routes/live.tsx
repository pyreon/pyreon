import { island } from '@pyreon/server/client'
import '../styles/live.css'

const Counter = island(() => import('../islands/Counter'), { name: 'Counter', hydrate: 'load' })

export default function Live() {
  return (
    <main class="live">
      <Counter />
    </main>
  )
}
