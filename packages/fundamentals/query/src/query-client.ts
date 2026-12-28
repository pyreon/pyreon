import type { Props, VNodeChild } from '@pyreon/core'
import { createContext, nativeCompat, onMount, onUnmount, provide, useContext } from '@pyreon/core'
import { _showsChildren } from '@pyreon/core/internal'
import { isClient } from '@pyreon/reactivity'
import { _bound } from '@pyreon/reactivity/internal'
import type { MutationCache, QueryCache } from '@tanstack/query-core'
import { _endHook, _holdClient, _hookClient, _requestClient, type QueryClient } from './client'
import { _mountClient } from './mounted-clients'

export interface QueryClientProviderProps extends Props {
  client: QueryClient
  children?: VNodeChild
}

export const QueryClientContext = createContext<QueryClient | null>(null)

/** @internal Provide `client`, and let `resetScope()` clear it: a plain TanStack client does not register itself. */
export function _provideClient(client: QueryClient): void {
  provide(QueryClientContext, client)
  if (isClient) _holdClient(client)
}

/**
 * Make `client` the one every query hook below the calling component uses: the function form of `<QueryClientProvider>`.
 * While the component is mounted the client also refetches when the window gets the focus or the network is back.
 *
 * @example
 * function App() {
 *   provideQueryClient(client)
 *
 *   return <Routes />
 * }
 */
export function provideQueryClient(client: QueryClient): void {
  _provideClient(client)
  // Window focus and online/offline handling, and a server action's
  // `ctx.invalidate`, for as long as the provider is in the tree.
  onMount(() => _mountClient(client))
}

/**
 * Provides a QueryClient to all descendant components via context.
 * Wrap your app root with this to enable useQuery / useMutation throughout the tree.
 *
 * @example
 * const client = new QueryClient()
 * mount(h(QueryClientProvider, { client }, h(App, null)), el)
 */
function QueryClientProvider(props: QueryClientProviderProps): VNodeChild {
  provideQueryClient(props.client)

  return props.children
}

// Mark as native — compat-mode jsx() runtimes skip wrapCompatComponent so
// QueryClientProvider's provide() + onMount() (focusManager / onlineManager
// activation) run inside Pyreon's setup frame.
// ASSIGNMENT + /* @__PURE__ */ form (not a bare statement): inside a built
// lib's shared chunk a bare `nativeCompat(X)` call is an unremovable side
// effect that RETAINS the component body in every consumer bundle that
// never imports it (see runtime-dom's native-compat-treeshake lock). The
// PURE call is droppable exactly when the export is unused; when used it
// returns the SAME fn with the marker applied.
const _QueryClientProvider = /* @__PURE__ */ _showsChildren(/* @__PURE__ */ nativeCompat(QueryClientProvider))
export { _QueryClientProvider as QueryClientProvider }

/**
 * Returns the nearest QueryClient provided by <QueryClientProvider>.
 * Throws if called outside of one.
 *
 * It is the provided client. A `QueryClient` from `@pyreon/query` is
 * request-scoped on a server by itself; a plain `@tanstack/query-core` client
 * is replaced, during a server request, by that request's own copy.
 */
export function useQueryClient(): QueryClient {
  const client = useContext(QueryClientContext)
  if (!client) {
    throw new Error(
      '[Pyreon] No QueryClient found. Wrap your app with <QueryClientProvider client={client}>.',
    )
  }

  return _requestClient(client)
}

/**
 * @internal What this package's hooks use: the client `useQueryClient()`
 * returns, resolved once to the client it runs on now. During a server request
 * that is the request's own client, which observers call directly; in a browser
 * it is the instance, whose methods go through the request wrappers (a null
 * check per call).
 */
export function _useHookClient(): QueryClient {
  return _hookClient(useQueryClient())
}

/**
 * @internal Runs `end` when the hook that calls this is over: at the unmount of its component or, in a server render,
 * where nothing unmounts, with the request. Every hook that subscribes to a client ends here, never in an `onUnmount`
 * of its own. (`useSubscription`, `useSSE` and `useStream` do not: they end their own connection in an `onUnmount`.)
 * `observer`: the query observer `end` lets go of, if it is one.
 */
export function _onHookEnd(client: QueryClient, end: () => void, observer?: object): void {
  if (!_endHook(client, end, observer)) onUnmount(end)
}

/**
 * @internal A hook that runs `listener` on every change of a cache, until it ends. On a server it runs in the request
 * of the hook, not in that of the change: it calls the page's `predicate` and `select`.
 */
export function _onCacheChange(client: QueryClient, cache: QueryCache | MutationCache, listener: () => void): void {
  _onHookEnd(client, cache.subscribe(_bound(listener)))
}
