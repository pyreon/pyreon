import { useQuery } from '@pyreon/query'
import { useHead } from '@pyreon/head'
import { Link } from '@pyreon/zero/link'
import { useUrlState } from '@pyreon/url-state'
import StoryRow from './StoryRow'
import type { FeedKind } from '../lib/api'
import { fetchFeed } from '../lib/api'
import { usePrefs } from '../lib/prefs'

export interface FeedPageProps {
  kind: FeedKind
  title: string
  pathBase: string
}

export default function FeedPage(props: FeedPageProps) {
  useHead({
    title: `${props.title} — Hacker News (Pyreon)`,
  })

  const pageParam = useUrlState('page', 1)
  const page = () => Math.max(1, pageParam())
  const prefs = usePrefs()

  const query = useQuery(() => ({
    queryKey: ['feed', props.kind, page()],
    queryFn: () => fetchFeed(props.kind, page()),
  }))

  return (
    <section class={() => `feed feed-density-${prefs.store.density()}`} data-testid="feed">
      {() => {
        if (query.isPending()) return <div class="feed-state">Loading…</div>
        if (query.isError())
          return <div class="feed-state error">Failed to load: {String(query.error())}</div>
        const stories = query.data() ?? []
        if (stories.length === 0) return <div class="feed-state">No stories.</div>
        const offset = (page() - 1) * 30
        return (
          <ol class="story-list">
            {stories.map((s, i) => (
              <StoryRow story={s} rank={offset + i + 1} />
            ))}
          </ol>
        )
      }}

      <nav class="pagination">
        {() => {
          const p = page()
          return (
            <>
              {p > 1 ? (
                <Link to={`${props.pathBase}${p > 2 ? `?page=${p - 1}` : ''}`} prefetch="intent">
                  ‹ prev
                </Link>
              ) : (
                <span class="disabled">‹ prev</span>
              )}
              <span class="page-indicator"> · page {p} · </span>
              <Link to={`${props.pathBase}?page=${p + 1}`} prefetch="intent">
                more ›
              </Link>
            </>
          )
        }}
      </nav>
    </section>
  )
}
