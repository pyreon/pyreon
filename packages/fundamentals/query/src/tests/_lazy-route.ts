// A route module a server loads lazily: its top level is first evaluated
// during the request that needs it (Node runs it in that request's async
// context). Imported only dynamically by `request-client-escape.ssr.test.ts`.
import { lazyClient } from './_lazy-route-client'

export const queryCache = lazyClient.getQueryCache()
export const mutationCache = lazyClient.getMutationCache()
