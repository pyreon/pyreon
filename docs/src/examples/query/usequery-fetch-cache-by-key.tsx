import { Match, Switch } from '@pyreon/core'
import { QueryClient, QueryClientProvider, useQuery } from '@pyreon/query'
import { signal } from '@pyreon/reactivity'
import usersUrl from './users.json?url&no-inline'

type User = { id: number; name: string; email: string }

async function fetchUser(id: number, abort: AbortSignal): Promise<User> {
  const response = await fetch(usersUrl, { signal: abort })
  if (!response.ok) throw new Error(`The server answered with ${response.status}.`)
  const users: User[] = await response.json()
  const user = users.find((entry) => entry.id === id)
  if (!user) throw new Error('There is no such user.')

  return user
}

function UserPanel() {
  const userId = signal(1)
  const user = useQuery(() => {
    const id = userId()

    return {
      queryKey: ['user', id],
      queryFn: ({ signal: abort }) => fetchUser(id, abort),
      staleTime: Infinity,
    }
  })

  return (
    <div class="col">
      <div class="row">
        {[1, 2, 3, 4, 5].map((id) => (
          <button
            aria-label={`User #${id}`}
            aria-pressed={userId() === id}
            onClick={() => userId.set(id)}
            style={{ borderColor: userId() === id ? 'var(--accent)' : 'var(--border)' }}
          >
            #{id}
          </button>
        ))}
      </div>
      <div class="card" style={{ minHeight: '80px' }}>
        <Switch fallback={<div class="muted">Loading…</div>}>
          <Match when={() => user.isSuccess()}>
            <strong>{user.data()?.name}</strong>
            <div class="muted">{user.data()?.email}</div>
          </Match>
          <Match when={() => user.isError()}>
            <div role="alert">{user.error()?.message}</div>
          </Match>
        </Switch>
      </div>
      <div class="muted">{user.isFetching() ? 'fetching' : 'idle · cached'}</div>
    </div>
  )
}

/**
 * Choose a user: the id is part of the `queryKey`, so a new id starts a new request.
 * Go back to a user you have seen: the answer comes from the cache, without a request.
 */
export default function UseQueryFetchCacheByKey() {
  const client = new QueryClient()

  return (
    <QueryClientProvider client={client}>
      <UserPanel />
    </QueryClientProvider>
  )
}
