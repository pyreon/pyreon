import { defineQueryClient, QueryClient } from '@pyreon/query'

/**
 * The app's QueryClient: one per app in the browser, and one per request on
 * the server — the same one for that request's route loaders and its render,
 * cleared when the request ends.
 *
 * Never `new QueryClient()` at module scope: a server evaluates a module once
 * for every request, so that would be one cache shared by all visitors.
 *
 * A loader can warm a query before the page renders:
 *   export const loader = () => getQueryClient().ensureQueryData(postsQuery)
 */
export const getQueryClient = defineQueryClient(
  () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } }),
)
