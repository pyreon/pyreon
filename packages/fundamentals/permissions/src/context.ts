import type { VNodeChild } from '@pyreon/core'
import { createContext, nativeCompat, provide, useContext } from '@pyreon/core'
import { _showsChildren } from '@pyreon/core/internal'
import { makePermissions } from './permissions'
import type { PermissionMap, Permissions } from './types'

const PermissionsContext = createContext<Permissions | null>(null)

/**
 * Make `can` the instance `usePermissions()` returns below the calling component: the function form of
 * `<PermissionsProvider>`.
 *
 * @example
 * ```tsx
 * function Admin(props: { children?: VNodeChild }) {
 *   providePermissions(can)
 *
 *   return <main>{props.children}</main>
 * }
 * ```
 */
export function providePermissions(can: Permissions): void {
  provide(PermissionsContext, can)
}

/**
 * Provide a permissions instance to descendant components.
 * Use this for SSR isolation or testing — each request/test gets its own instance.
 *
 * @example
 * ```tsx
 * const can = createPermissions({ ... })
 *
 * <PermissionsProvider value={can}>
 *   <App />
 * </PermissionsProvider>
 * ```
 */
function PermissionsProvider(props: {
  value: Permissions
  children?: VNodeChild
}): VNodeChild {
  providePermissions(props.value)

  return props.children ?? null
}

// Mark as native — compat-mode jsx() runtimes skip wrapCompatComponent so
// provide(PermissionsContext, ...) runs inside Pyreon's setup frame.
// ASSIGNMENT + /* @__PURE__ */ form (not a bare statement): inside a built
// lib's shared chunk a bare `nativeCompat(X)` call is an unremovable side
// effect that RETAINS the component body in every consumer bundle that
// never imports it (see runtime-dom's native-compat-treeshake lock). The
// PURE call is droppable exactly when the export is unused; when used it
// returns the SAME fn with the marker applied.
const _PermissionsProvider = /* @__PURE__ */ _showsChildren(/* @__PURE__ */ nativeCompat(PermissionsProvider))
export { _PermissionsProvider as PermissionsProvider }
/**
 * Access a permissions instance.
 *
 * Two forms, and both run on every target:
 *
 * - `usePermissions()` reads the nearest `<PermissionsProvider>`. Use it when
 *   the grants come from the session — one place decides, the whole tree reads.
 * - `usePermissions(['posts.edit', 'posts.*'])` builds a self-contained
 *   instance seeded with those grants and needs no provider. Use it when the
 *   grants are a fixed property of the screen.
 *
 * The seeded form exists because it is the shape the native targets compile to:
 * `@pyreon/native-compiler` lowers it to a `PyreonPermissions` seeded with the
 * same literal keys. Before this it was native-only — the identical call threw
 * `must be used within <PermissionsProvider>` in a browser, so a screen written
 * once could not run on all three targets.
 *
 * @example
 * ```tsx
 * const can = usePermissions()                  // from the provider
 * const can = usePermissions(['posts.edit'])    // self-contained
 * {() => can('posts.edit') && <EditButton />}
 * ```
 */
export function usePermissions(grants?: readonly string[]): Permissions {
  // A seeded call is self-contained by definition — it says what it grants, so
  // there is nothing for a provider to contribute and no reason to require one.
  // The mode is chosen by PRESENCE, not length: `usePermissions([])` states
  // "this screen grants nothing" and must be a deny-all instance. Keying on
  // `length > 0` made an empty (e.g. computed-to-empty) list silently fall
  // back to the provider — an authorization-widening footgun.
  if (grants !== undefined) {
    const map: PermissionMap = {}
    for (const key of grants) map[key] = true
    return makePermissions(map)
  }
  const instance = useContext(PermissionsContext)
  if (!instance) {
    throw new Error(
      '[Pyreon] usePermissions() must be used within <PermissionsProvider>, or seeded at the call site: usePermissions([\'posts.edit\']).',
    )
  }
  return instance
}
