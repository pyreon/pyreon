/**
 * The request-scoped registries `@pyreon/runtime-server` isolates per request
 * (each package publishes a provider setter on `globalThis`), and what each
 * needs beyond the one read-time rule below to decide whether a request is
 * per-visitor (#5012, #5031 review). The first entry is the store's (its ALS
 * is shared with `configureStoreIsolation`). A lock test enumerates this
 * list, so a new request-scoped registry cannot be added without a decision
 * (does it need `watchWrites` or an `inertKey`).
 */
export interface RegistrySeamDef {
  /** The `globalThis` property the owning package publishes its setter on. */
  readonly seamKey: string
  /**
   * The `globalThis` property the owning package publishes its registry
   * DISPOSER on, called with a request's map when the request ends. Only a
   * package whose entries own something beyond the map (a store's own
   * `effectScope` and plugin cleanups) needs one: dropping the map would leave
   * those subscribed to whatever outlives the request.
   */
  readonly disposeKey?: string
  /**
   * The channel kind an entry of this registry is reported as when it makes a
   * request per-visitor (`store "cart"`, `storage "entry:cookie:sid"`).
   */
  readonly name: 'store' | 'storage' | 'state-tree'
  /**
   * The registry's values expose `subscribe(callback)` (a store): an entry
   * created before the render is also watched, and a change notification
   * before the request ends marks the request even when the render never
   * looks the entry up (middleware handing the store to the page through
   * `ctx.locals`).
   */
  readonly watchWrites?: boolean
  /**
   * The `globalThis` property the owning package publishes an INERT probe on:
   * `(key, value) => boolean`, true for an entry that cannot hold visitor
   * data (`@pyreon/storage`: a cookie the request did not send and nothing
   * wrote). A pre-render entry the probe calls inert does not make the
   * request per-visitor. Asked when the decision is made, so a later write
   * counts.
   */
  readonly inertKey?: string
}

/**
 * How request-scoped state created BEFORE the render (by middleware, an API
 * route or an action) makes a request per-visitor (#5031 review round 4), one
 * rule for every registry: the RENDER looking up an entry created before it
 * (`get` on the request's map) marks the request, whatever wrote the entry and
 * however (a `set`, an in-place mutation, a plain field, a write still in
 * flight). Writing the data is not what counts; reaching the page is. A
 * streamed page sends its headers before its body renders, so it uses the
 * conservative form: any entry created before the render (that is not inert)
 * marks it.
 */
export const REGISTRY_SEAMS: readonly RegistrySeamDef[] = [
  {
    seamKey: '__PYREON_STORE_SET_REGISTRY_PROVIDER__',
    disposeKey: '__PYREON_STORE_DISPOSE_REGISTRY__',
    name: 'store',
    watchWrites: true,
  },
  { seamKey: '__PYREON_STORAGE_SET_REGISTRY_PROVIDER__', name: 'storage', inertKey: '__PYREON_STORAGE_ENTRY_INERT__' },
  { seamKey: '__PYREON_STATE_TREE_SET_REGISTRY_PROVIDER__', name: 'state-tree' },
]
