// ─── Request-scoped module signals: the browser build ──────────────────────
//
// `@pyreon/reactivity/request-scope` under the `browser` export condition. A
// browser serves one visitor, so a module-level signal is already that
// visitor's own: `requestScopedSignal(base)` IS `base`, and none of the
// server facade (`./request-scope`) ships.
//
// This build must never run silently on a server: there it would share one
// value between visitors. When `@pyreon/runtime-server` installs its
// request-owner reader in a process that called this build, the renderer's
// load fails with the error below (the condition order sends every server
// runtime Pyreon knows to the server build, so this means a bundler resolved
// `browser` for server code).
import type { Signal } from './signal'
import { _onRequestOwnerReader } from './scope'

let watching = false

/**
 * A signal that is per request on a server and the plain `base` signal
 * everywhere else. In this (browser) build it returns `base`.
 *
 * @example
 * const theme = requestScopedSignal(signal<'light' | 'dark'>('light'))
 */
export function requestScopedSignal<T>(base: Signal<T>): Signal<T> {
  if (!watching) {
    watching = true
    _onRequestOwnerReader(() => {
      throw new Error(
        '[Pyreon] @pyreon/reactivity/request-scope: the browser build is running on a server. Add the "pyreon-server" export condition to the server build.',
      )
    })
  }

  return base
}
