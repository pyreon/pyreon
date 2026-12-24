import type { Computed } from '@pyreon/reactivity'

// ─── Permission values ───────────────────────────────────────────────────────

/**
 * A permission predicate — receives optional context and returns a boolean.
 * Used for instance-level checks (e.g., "can update THIS post?").
 *
 * Declared through a METHOD signature so the context parameter is checked
 * bivariantly (as DOM event handlers are): a predicate states the context it
 * expects, `(post: Post) => post.authorId === me()`, and still fits a
 * `PermissionMap`, whose values are `PermissionValue<unknown>`. A plain
 * function type checked it contravariantly, so the documented typed predicate
 * failed strict TypeScript (TS2322, #4362). The context is whatever the caller
 * passes to `can(key, context)`, and nothing when it passes none: a predicate
 * that reads it must handle `undefined` (a throw counts as denied).
 */
export type PermissionPredicate<TContext = unknown> = {
  bivarianceHack(context?: TContext): boolean
}['bivarianceHack']

/**
 * A permission value is either a static boolean or a predicate function.
 * - `true` / `false` — static grant or denial
 * - `(context?) => boolean` — dynamic, evaluated per-check
 */
export type PermissionValue<TContext = unknown> = boolean | PermissionPredicate<TContext>

/** Options of `createPermissions()`. */
export interface PermissionsOptions {
  /**
   * Whether the grants belong to the signed-in user. Default `true`:
   * `resetScope('user')` takes them all away at sign-out. Set `false` for a set
   * every user of the browser shares, such as feature flags.
   */
  perUser?: boolean | undefined
}

// ─── Permission map ──────────────────────────────────────────────────────────

/**
 * A map of permission keys to their values.
 * Keys are dot-separated strings (e.g., 'posts.read', 'users.manage').
 * Wildcards: `'posts.*'` matches exactly one segment (`'posts.read'`, not
 * `'posts.read.title'`); `'posts.**'` matches any depth below `posts`;
 * `'*'` matches everything. Resolution is most-specific-first, so an exact or
 * `**` deny overrides a broader subtree grant.
 */
export type PermissionMap = Record<string, PermissionValue>

// ─── Permissions instance ────────────────────────────────────────────────────

/**
 * The permissions instance returned by `createPermissions()`.
 * Callable — `can('posts.read')` returns a boolean, reactive in effects/computeds/JSX.
 */
export interface Permissions {
  /**
   * Check if a permission is granted.
   * Returns a boolean — reactive when read inside effects, computeds, or JSX `{() => ...}`.
   *
   * @param key - Permission key (e.g., 'posts.read')
   * @param context - Optional context for predicate evaluation (e.g., a post instance)
   *
   * @example
   * ```tsx
   * can('posts.read')              // static check
   * can('posts.update', post)      // instance check
   * {() => can('posts.delete') && <DeleteButton />}
   * ```
   */
  (key: string, context?: unknown): boolean

  /**
   * Inverse check — returns true when the permission is denied.
   *
   * @example
   * ```tsx
   * can.not('billing.export')  // true if user cannot export
   * ```
   */
  not: (key: string, context?: unknown) => boolean

  /**
   * Check if ALL listed permissions are granted.
   *
   * @example
   * ```tsx
   * can.all('posts.read', 'posts.create')
   * can.all(['posts.read', 'posts.update'], post) // context → predicates
   * ```
   */
  all: {
    (...keys: string[]): boolean
    /** Array form — `context` is passed to every predicate. */
    (keys: readonly string[], context?: unknown): boolean
  }

  /**
   * Check if ANY of the listed permissions is granted.
   *
   * @example
   * ```tsx
   * can.any('posts.update', 'posts.delete')
   * can.any(['posts.update', 'posts.delete'], post) // context → predicates
   * ```
   */
  any: {
    (...keys: string[]): boolean
    /** Array form — `context` is passed to every predicate. */
    (keys: readonly string[], context?: unknown): boolean
  }

  /**
   * Replace all permissions. All reactive reads update automatically.
   *
   * @example
   * ```tsx
   * can.set({ 'posts.read': true, 'users.manage': false })
   * ```
   */
  set: (permissions: PermissionMap) => void

  /**
   * Merge permissions into the current map.
   * Existing keys are overwritten, new keys are added.
   *
   * @example
   * ```tsx
   * can.patch({ 'billing.export': true })
   * ```
   */
  patch: (permissions: PermissionMap) => void

  /**
   * Remove all permissions (deny everything). Reactive reads update.
   * Equivalent to `can.set({})` — e.g. on logout.
   *
   * @example
   * ```tsx
   * can.clear() // user logged out
   * ```
   */
  clear: () => void

  /**
   * Throw if a permission is NOT granted — for loaders, route guards, and
   * server actions where a denial should halt execution. Throws a
   * `[Pyreon]`-prefixed error (a custom `message`, or `permission denied:
   * '<key>'` by default); otherwise returns void.
   *
   * @example
   * ```tsx
   * can.assert('posts.delete', post) // "[Pyreon] permission denied: 'posts.delete'"
   * can.assert('billing.export', undefined, 'Upgrade to export') // custom message
   * await deletePost(post)
   * ```
   */
  assert: (key: string, context?: unknown, message?: string) => void

  /**
   * All currently granted permission keys (static true + predicates that exist).
   * Reactive signal — updates when permissions change.
   *
   * @example
   * ```tsx
   * // For help dialogs or admin dashboards
   * can.granted()  // ['posts.read', 'posts.create', 'users.manage']
   * ```
   */
  granted: Computed<string[]>

  /**
   * All permission entries as [key, value] pairs.
   * Reactive signal — updates when permissions change.
   */
  entries: Computed<[string, PermissionValue][]>
}
