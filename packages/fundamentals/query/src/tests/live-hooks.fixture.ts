/**
 * One page with the three live hooks, for the server test and the hydration test.
 * `renderToString` cannot run in the page, so the server test proves that
 * SERVER_HTML is what the server renders, and the browser test hydrates it.
 */
import { h } from '@pyreon/core'
import type { QueryClient } from '@tanstack/query-core'
import type { StreamSourceContext } from '../use-stream'

export const LIVE_SOCKET_URL = 'ws://127.0.0.1:9/live'
export const LIVE_EVENTS_URL = 'http://127.0.0.1:9/events'

/** The entry under test is passed in: the server and the browser build are two modules. */
type QueryEntry = Pick<
  typeof import('../index'),
  'QueryClientProvider' | 'useSSE' | 'useStream' | 'useSubscription'
>

export interface LivePageOptions {
  enabled?: boolean
  /** Opens the stream. By default one that never says anything. */
  source?: (ctx: StreamSourceContext) => AsyncIterable<string> | undefined
}

/** Never says anything, and ends when it is stopped. */
const silent = ({ signal }: StreamSourceContext): AsyncIterable<string> => ({
  [Symbol.asyncIterator]: () => ({
    next: () =>
      new Promise((resolve) => {
        const end = () => resolve({ done: true, value: undefined })
        if (signal.aborted) end()
        else signal.addEventListener('abort', end)
      }),
  }),
})

export function livePage(
  query: QueryEntry,
  client: QueryClient,
  { enabled = true, source = silent }: LivePageOptions = {},
) {
  const Live = () => {
    const socket = query.useSubscription({ url: LIVE_SOCKET_URL, enabled, onMessage: () => {} })
    const events = query.useSSE({ url: LIVE_EVENTS_URL, enabled })
    const stream = query.useStream(source, { enabled })

    return h(
      'p',
      { id: 'live' },
      () => `${socket.status()} / ${events.status()} ${events.readyState()} / ${stream.status()}`,
    )
  }

  return h(query.QueryClientProvider, { client }, h(Live, null))
}

export const SERVER_HTML = '<p id="live">connecting / connecting 0 / connecting</p>'
export const SERVER_HTML_DISABLED = '<p id="live">disconnected / disconnected 2 / idle</p>'
