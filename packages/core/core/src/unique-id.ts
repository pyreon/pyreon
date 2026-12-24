// Hydration-stable unique ids. Kept OUT of `props.ts` on purpose: the JSX runtime imports `props.ts`, and this file needs
// `context.ts`, which has load-time side effects (it registers the owner snapshot hook). Sharing a module would make
// every minimal `@pyreon/core/jsx-runtime` import carry the context machinery it never calls (measured +141 B,
// `check-import-budgets`).
import { nativeCompat } from './compat-marker'
import { createContext, provide, useContext } from './context'
import { _showsChildren } from './shows-children'
import type { VNodeChild } from './types'

// ─── Unique ID ───────────────────────────────────────────────────────────────

/**
 * A namespace + counter that `createUniqueId()` draws from. Ids only line up between the server render and
 * hydration if BOTH sides number the same components in the same order, which a process-wide counter cannot
 * give: the server's keeps growing across requests, the client's starts at 0 on every page load, and an
 * island hydrates later as a separate root.
 *
 * So the scope is a CONTEXT value:
 *  - the page uses the default scope on the client (a fresh page load starts it at 0) and a per-request scope
 *    on the server (the request stack's first frame, see `_requestIdFrame`), so both count 1, 2, 3 … through
 *    the same synchronous render order;
 *  - each island gets its OWN namespace (`pyreon-i1-…`) on both sides (`_IslandIds`), so its ids neither
 *    depend on the page's count (an island's subtree is not part of the client page walk) nor collide with it;
 *  - each mounted Portal gets its own namespace too (`pyreon-p1-…`, `_PortalIds`): its content runs in the browser
 *    only, so counting it on the page would shift the ids of everything after it.
 */
interface IdScope {
  prefix: string
  n: number
  /** How many islands this scope has handed out (their prefixes nest: `pyreon-i1-i2-`). */
  islands: number
  /** Server: an island the browser does not run (`hydrate: 'never'`, or an island inside one). */
  still?: boolean | undefined
}

const IdScopeContext = /* @__PURE__ */ createContext<IdScope | undefined>(undefined)
const _defaultScope: IdScope = { prefix: 'pyreon-', n: 0, islands: 0 }
let _portals = 0
const currentScope = (): IdScope => useContext(IdScopeContext) ?? _defaultScope

/**
 * Generate a unique ID string for accessibility attributes (htmlFor, aria-describedby, etc.).
 *
 * Hydration-stable: a server-rendered `id` and the id the hydrated component holds are the same string, because
 * the server counts per request and each island has its own namespace (see {@link IdScope}). It holds while the
 * components that call it render in the same order on both sides — the synchronous page render and each island
 * are; a streamed Suspense boundary that resolves out of order is the exception.
 *
 * Make an id in the body of the component, `const id = createUniqueId()`, not inside the JSX: an id that is asked
 * for in the JSX can differ between server and browser.
 *
 * @example
 * const id = createUniqueId()
 * return <>
 *   <label for={id}>Name</label>
 *   <input id={id} />
 * </>
 */
export function createUniqueId(): string {
  const scope = currentScope()
  return `${scope.prefix}${++scope.n}`
}

/** Reset the DEFAULT scope's counter (test helper; the server scopes per request instead). */
export function _resetIdCounter(): void {
  _defaultScope.n = 0
  _defaultScope.islands = 0
  _portals = 0
}

/** The first frame of a server request stack: a fresh page scope, so every request counts from 1. */
export function _requestIdFrame(): Map<symbol, unknown> {
  return new Map<symbol, unknown>([[IdScopeContext.id, { prefix: 'pyreon-', n: 0, islands: 0 } satisfies IdScope]])
}

/** The id namespace for the next island under the current scope (`pyreon-i1-`, `pyreon-i2-`, …). */
export function _nextIslandIdPrefix(): string {
  const scope = currentScope()
  return `${scope.prefix}i${++scope.islands}-`
}

/**
 * Gives its subtree a scope of its own: an id namespace and, on the server, whether the browser leaves it as it is
 * (`still`). Rendered around an island on the server and around the island's root when it hydrates, with the same
 * prefix on both sides (the server writes it to `data-id-prefix`).
 */
export const _IslandIds = /* @__PURE__ */ nativeCompat(function IslandIds(props: {
  prefix: string
  still?: boolean
  children?: VNodeChild
}): VNodeChild {
  provide(IdScopeContext, { prefix: props.prefix, n: 0, islands: 0, still: props.still })
  return props.children ?? null
})

/** Server: is this island inside one the browser does not run? Then the browser does not run it either. */
export function _inStillIsland(): boolean {
  return currentScope().still === true
}

/** Gives a Portal's content an id namespace of its own (the server renders no Portal content to agree with). */
export const _PortalIds = /* @__PURE__ */ _showsChildren(/* @__PURE__ */ nativeCompat(function PortalIds(props: { children?: VNodeChild }): VNodeChild {
  provide(IdScopeContext, { prefix: `pyreon-p${++_portals}-`, n: 0, islands: 0 })
  return props.children ?? null
}))
