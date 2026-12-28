/** The public types of a store, its subscribers and its plugins. */

export interface MutationInfo {
  readonly storeId: string
  readonly type: 'direct' | 'patch'
  readonly events: { key: string; newValue: unknown; oldValue: unknown }[]
  /**
   * A plain snapshot of every state field. LAZY: built on first read and
   * cached on the mutation, so a subscriber that only looks at `events` (or at
   * nothing) never pays for it. Read it inside the callback — it reflects the
   * store at the moment it is first read.
   */
  readonly state: Record<string, unknown>
}

export type SubscribeCallback = (mutation: MutationInfo) => void

export interface ActionContext {
  name: string
  storeId: string
  args: unknown[]
  after: (cb: (result: unknown) => void) => void
  onError: (cb: (error: unknown) => void) => void
}

export type OnActionCallback = (context: ActionContext) => void

/**
 * Global store plugin. Runs once per store at first creation. May return a
 * cleanup function — it runs when that store's `dispose()` is called (for
 * tearing down external resources the plugin attached: sync loops, timers,
 * server connections). Reactive primitives (`effect`/`computed`) created
 * inside a plugin body are owned by the store's scope and disposed
 * automatically — no cleanup needed for those.
 */
export type StorePlugin = (api: StoreApi<Record<string, unknown>>) => void | (() => void)

/** The structured result returned by every store hook. */
export interface StoreApi<T> {
  /** The user-defined store state, computeds, and actions. */
  store: T
  /** Store identifier. */
  id: string
  /** Read-only snapshot of all signal values. */
  readonly state: Record<string, unknown>
  /** Batch-update multiple signals (object form) or direct access (function form). */
  patch(partialState: Record<string, unknown>): void
  patch(fn: (state: Record<string, any>) => void): void
  /** Subscribe to state mutations. Returns an unsubscribe function. */
  subscribe(callback: SubscribeCallback, options?: { immediate?: boolean }): () => void
  /** Intercept action calls. Returns an unsubscribe function. */
  onAction(callback: OnActionCallback): () => void
  /** Reset all signals to their initial values. */
  reset(): void
  /** Teardown: unsubscribe all listeners and remove from registry. */
  dispose(): void
}
