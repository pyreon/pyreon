import { Async, Show } from '@pyreon/core'
import { useQuery } from '@pyreon/query'
import { useHead } from '@pyreon/head'
import { useRoute } from '@pyreon/router'
import { fetchUser } from '../../lib/api'

// Client-side `useQuery` by an arbitrary user `id` — not enumerable at build
// time, so under `mode: 'ssg'` this dynamic route is silently skipped without a
// `getStaticPaths` (direct load / refresh would 404). `renderMode: 'spa'` ships
// a CSR shell that works for any `id`. ('ssr'/'isr' are build-errors in SSG.)
export const renderMode = 'spa'

export default function UserPage() {
  const route = useRoute()
  const id = () => route().params.id ?? ''

  const query = useQuery(() => ({
    queryKey: ['user', id()],
    queryFn: () => fetchUser(id()),
  }))

  useHead(() => ({ title: `${id()} | Hacker News (Pyreon)` }))

  return (
    <section class="user-detail">
      <Async
        of={query}
        pending={<div class="feed-state">Loading user…</div>}
        error={(e) => <div class="feed-state error">Failed to load: {String(e)}</div>}
        empty={<div class="feed-state">User not found.</div>}
      >
        {(user) => (
          <div class="user-card">
            <h1 class="user-name">{user().id}</h1>
            <dl class="user-stats">
              <dt>Created</dt>
              <dd>{user().created}</dd>
              <dt>Karma</dt>
              <dd>{user().karma}</dd>
              <Show when={() => Boolean(user().about)}>
                <dt>About</dt>
                <dd innerHTML={user().about} />
              </Show>
            </dl>
          </div>
        )}
      </Async>
    </section>
  )
}
