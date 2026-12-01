import type { Props, VNode, VNodeChild } from '@pyreon/core'
import { createContext, nativeCompat, onMount, provide, useContext } from '@pyreon/core'
import { isServer } from '@pyreon/reactivity'
import { _requestOwner } from '@pyreon/reactivity/internal'
import type { QueryClient } from '@tanstack/query-core'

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
const _QueryClientProvider = /* @__PURE__ */ nativeCompat(QueryClientProvider)
export { _QueryClientProvider as QueryClientProvider }

// ─── Dev: one QueryClient reaching two server requests ───────────────────────
// A `QueryClient` created at module scope is evaluated once per PROCESS, so on
// a server every request renders into the same cache: `useQuery` subscribes
// during setup, TanStack fetches on subscribe, and the result one user's
// request fetched is what the next request renders (#4998). The cache also
// grows for the life of the process — server queries default to
// `gcTime: Infinity`, and a server render never unmounts their observers.
//
// Detected exactly, not guessed: each server request has its own owner scope
// (`_requestOwner()`, null on a client), so a client seen under two different
// scopes IS shared between requests. Both maps are weak — keyed by the client
// and by the request scope — so neither retains anything once the client or
// the request is gone. Dev only; the production build drops all of it.
const _devRequestIds: WeakMap<object, number> | null =
  process.env.NODE_ENV !== 'production' ? new WeakMap() : null

const _devClientRequest: WeakMap<QueryClient, number> | null =
  process.env.NODE_ENV !== 'production' ? new WeakMap() : null

let _devNextRequestId = 0
/** Marks a client already warned about, so it warns once, not once per request. */
const WARNED = -1

function devCheckSharedAcrossRequests(client: QueryClient): void {
  const request = _requestOwner()
  if (request === null) return
  let id = _devRequestIds!.get(request)
  if (id === undefined) {
    id = ++_devNextRequestId
    _devRequestIds!.set(request, id)
  }
  const seen = _devClientRequest!.get(client)
  if (seen === undefined) {
    _devClientRequest!.set(client, id)
    return
  }
  if (seen === id || seen === WARNED) return
  _devClientRequest!.set(client, WARNED)
  // The caller is already dev-gated; the gate is repeated where the warning
  // is emitted so the guard is visible (and lint-checked) at the call site.
  if (process.env.NODE_ENV !== 'production') {
    // oxlint-disable-next-line no-console
    console.warn(
      '[Pyreon] One QueryClient was used by two different server requests. A client created at module scope ' +
        'is shared by every request this server renders: data a query fetched for one user is served from the ' +
        'cache to the next (a cross-user data leak), and the cache grows for the life of the process. Create the ' +
        'client inside the component that provides it — `const client = new QueryClient()` in the layout body, ' +
        'then `<QueryClientProvider client={client}>` — so the server makes one per request and the browser one ' +
        'per app.',
    )
  }
}

/**
 * Returns the nearest QueryClient provided by <QueryClientProvider>.
 * Throws if called outside of one.
 */
export function useQueryClient(): QueryClient {
  const client = useContext(QueryClientContext)
  if (!client) {
    throw new Error(
      '[Pyreon] No QueryClient found. Wrap your app with <QueryClientProvider client={client}>.',
    )
  }
  if (process.env.NODE_ENV !== 'production' && isServer) devCheckSharedAcrossRequests(client)

  return client
}
