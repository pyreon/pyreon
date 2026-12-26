/** The two queries of `routes/action-invalidate.tsx`, with the client they belong to. */
import { QueryClient, QueryClientProvider, useQuery } from '@pyreon/query'
import { isClient } from '@pyreon/reactivity'

const client = new QueryClient({ defaultOptions: { queries: { enabled: isClient, staleTime: Number.POSITIVE_INFINITY } } })
const list = (path: string) => async (): Promise<unknown[]> => (await fetch(path)).json()

function Lists() {
  const notes = useQuery(() => ({ queryKey: ['notes'], queryFn: list('/api/notes') }))
  const posts = useQuery(() => ({ queryKey: ['posts'], queryFn: list('/api/posts') }))

  return (
    <div>
      <p data-testid="notes">{() => (notes.data() ? `notes: ${notes.data()!.join(', ')}` : 'loading')}</p>
      <p data-testid="posts">{() => (posts.data() ? `posts: ${posts.data()!.length}` : 'loading')}</p>
    </div>
  )
}

export default function NoteLists() {
  return (
    <QueryClientProvider client={client}>
      <Lists />
    </QueryClientProvider>
  )
}
