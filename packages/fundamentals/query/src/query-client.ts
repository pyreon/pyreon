import type { Props, VNode, VNodeChild } from '@pyreon/core'
import { createContext, nativeCompat, onMount, provide, useContext } from '@pyreon/core'
import { _showsChildren } from '@pyreon/core/internal'
import type { QueryClient } from '@tanstack/query-core'
import { _hookClient, _requestClient } from './client'

export interface QueryClientProviderProps extends Props {
  client: QueryClient
  children?: VNodeChild
}

export const QueryClientContext = createContext<QueryClient | null>(null)

/**
 * Provides a QueryClient to all descendant components via context.
 * Wrap your app root with this to enable useQuery / useMutation throughout the tree.
 *
 * @example
 * const client = new QueryClient()
 * mount(h(QueryClientProvider, { client }, h(App, null)), el)
 */
function QueryClientProvider(props: QueryClientProviderProps): VNode {
  provide(QueryClientContext, props.client)

  // client.mount() activates window focus refetching and online/offline handling.
  // client.unmount() unsubscribes focusManager + onlineManager when the provider leaves the tree.
  onMount(() => {
    props.client.mount()
    return () => props.client.unmount()
  })

  const ch = props.children

  return (typeof ch === 'function' ? (ch as () => VNodeChild)() : ch) as VNode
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
