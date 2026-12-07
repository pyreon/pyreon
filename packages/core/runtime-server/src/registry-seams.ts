/**
 * The request-scoped registries `@pyreon/runtime-server` isolates per request
 * (each package publishes a provider setter on `globalThis`), and how state
 * middleware writes into each BEFORE the render marks the request
 * per-visitor (#5012, #5031 review). The first entry is the store's (its ALS
 * is shared with `configureStoreIsolation`). A lock test enumerates this
 * list, so a new request-scoped registry cannot be added without a decision.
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
  /** What the request's entries are, for the per-visitor reason: `store`, `storage`, `state-tree`. */
  readonly name: string
  /**
   * How state middleware writes into this registry BEFORE the render makes
   * the request per-visitor. REQUIRED:
   * - `'tracks-writes'`: the package marks the request itself when an entry
   *   is WRITTEN before the render (`__PYREON_REQUEST_PHASE__.perVisitor`),
   *   and denies serialising it (`@pyreon/store`).
   * - `'any-entry'`: any entry present when the render begins marks it (the
   *   package cannot tell a read from a write; nothing it holds is serialised
   *   into the page).
   */
  readonly preRender: 'tracks-writes' | 'any-entry'
}

export const REGISTRY_SEAMS: readonly RegistrySeamDef[] = [
  {
    seamKey: '__PYREON_STORE_SET_REGISTRY_PROVIDER__',
    disposeKey: '__PYREON_STORE_DISPOSE_REGISTRY__',
    name: 'store',
    preRender: 'tracks-writes',
  },
  { seamKey: '__PYREON_STORAGE_SET_REGISTRY_PROVIDER__', name: 'storage', preRender: 'any-entry' },
  { seamKey: '__PYREON_STATE_TREE_SET_REGISTRY_PROVIDER__', name: 'state-tree', preRender: 'any-entry' },
]
