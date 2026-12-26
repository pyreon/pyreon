import { useLoaderData } from '@pyreon/router'
import { island } from '@pyreon/server/client'

export const hydrate = 'islands'

const Note = island(() => import('../islands/Note'), { name: 'Note', hydrate: 'load' })

export default function CardPage() {
  const user = useLoaderData<string>()

  return (
    <main data-testid="card">
      <h1>Card of {user()}</h1>
      <Note />
    </main>
  )
}
