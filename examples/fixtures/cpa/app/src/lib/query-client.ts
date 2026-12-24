import { defineQueryClient, QueryClient } from '@pyreon/query'

/**
 * The app's QueryClient: one per app in the browser. On the server it is
 * request-scoped: during a request, every call (the render, route loaders,
 * `dehydrate`) runs on that request's own cache, cleared when the request ends,
 * so one visitor's data never reaches another.
 *
 * A loader can warm a query before the page renders. The page then carries the
 * data to the browser by itself, so the loader returns nothing:
 *   export const loader = async () => { await getQueryClient().query({ ...postsQuery, staleTime: 'static' }) }
 */
export const getQueryClient = defineQueryClient(
  () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } }),
)
