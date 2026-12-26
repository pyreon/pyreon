import type { VNodeChild } from '@pyreon/core'
import { nativeCompat } from '@pyreon/core'
import { _showsChildren } from '@pyreon/core/internal'
import { effect, isServer, untrack } from '@pyreon/reactivity'
import { _forUser, _held } from '@pyreon/reactivity/internal'
import type { DehydratedState, HydrateOptions } from '@tanstack/query-core'
import { hydrate } from '@tanstack/query-core'
import { _useHookClient } from './query-client'

export interface HydrationBoundaryProps {
  /**
   * Dehydrated cache produced by `dehydrate(queryClient)` on the server. The
   * queries/mutations it contains are merged into the nearest QueryClient
   * BEFORE children render, so a child's `useQuery` resolves from the
   * server-fetched cache instead of refetching.
   */
  state?: DehydratedState | null
  /** Forwarded to query-core's `hydrate` (e.g. `defaultOptions`). */
  options?: HydrateOptions
  children?: VNodeChild
}

/** A state that is in a client: whether its user has signed out since, and which clients were given it. */
interface Taken {
  hasLeft: (quiet?: true) => boolean
  clients: WeakSet<object>
}

/** The next test may use the state of the last one. */
const taken = /* @__PURE__ */ _held({ states: new WeakMap<object, Taken>() }, (kit, own) => {
  if (kit.scope === 'test') own.states = new WeakMap()
})

function takenOf(state: object): Taken {
  let one = taken.states.get(state)
  if (!one) taken.states.set(state, (one = { hasLeft: _forUser(), clients: new WeakSet() }))

  return one
}

/**
 * Hydrates a server-dehydrated query cache into the nearest QueryClient, then
 * renders its children — the ergonomic SSR companion to the `dehydrate` /
 * `hydrate` functions (mirrors TanStack's `<HydrationBoundary>`).
 *
 * The first `state` goes in synchronously, in component setup — before children
 * mount — so descendant `useQuery` calls see the hydrated data immediately
 * (no loading flash, no refetch). When `state` changes (a route's loader ran
 * again), the queries of the new one go in too, where their data is newer than
 * the client's. Paused mutations go in once, with the first state that is there.
 * After `resetScope('user')` a state object that was in a client before is left out.
 *
 * @example
 * // server: const state = dehydrate(queryClient)
 * // client:
 * h(QueryClientProvider, { client },
 *   h(HydrationBoundary, { state }, h(App, null)),
 * )
 */
function HydrationBoundary(props: HydrationBoundaryProps): VNodeChild {
  const client = _useHookClient()
  // Whether no state went in yet for the user of now: the boundary may stay on the page when one signs out.
  let isFirst: (quiet?: true) => boolean = () => true
  const enter = (state: DehydratedState | null | undefined) => {
    if (!state || typeof state !== 'object') return
    const { hasLeft, clients } = takenOf(state)
    // A page that is built again after a sign-out has the same state: it is the old user's, and so are its mutations.
    if (hasLeft(true)) return
    // `hydrate` keeps what the client has fetched since: the newer `dataUpdatedAt` wins. But it adds a paused mutation at
    // each call, and each one is sent: `state={dehydrate(source)}` is a new object at every read, and a page that is
    // opened again has the same one.
    const isNew = isFirst(true) && !clients.has(client)
    hydrate(client, isNew ? state : { ...state, mutations: [] }, props.options)
    clients.add(client)
    isFirst = _forUser()
  }
  // In the body, so that what is below finds the data.
  let known = props.state
  enter(known)
  if (!isServer) {
    // Read straight from the props, not through a computed: the effect would then run after the queries below that read the
    // same signal, and they would fetch what the new state brings.
    effect(() => {
      const next = props.state
      if (next === known) return
      known = next
      untrack(() => enter(next))
    })
  }

  return props.children
}

// Mark as native — compat-mode jsx() runtimes skip wrapCompatComponent so the
// `useQueryClient()` (useContext) lookup + hydrate() run in Pyreon's setup
// frame, BEFORE children mount. Same rationale as QueryClientProvider.
// ASSIGNMENT + /* @__PURE__ */ form (not a bare statement): inside a built
// lib's shared chunk a bare `nativeCompat(X)` call is an unremovable side
// effect that RETAINS the component body in every consumer bundle that
// never imports it (see runtime-dom's native-compat-treeshake lock). The
// PURE call is droppable exactly when the export is unused; when used it
// returns the SAME fn with the marker applied.
const _HydrationBoundary = /* @__PURE__ */ _showsChildren(/* @__PURE__ */ nativeCompat(HydrationBoundary))
export { _HydrationBoundary as HydrationBoundary }