// ─── Request-scoped module signals: the server build ───────────────────────
//
// `@pyreon/reactivity/request-scope` under every condition but `browser`
// (servers, and any runtime or bundler not resolving `browser`). A browser
// resolves `./request-scope-browser`, which returns `base` unchanged, so a
// browser bundle carries none of this module (the facade only matters where
// one process serves many visitors).
//
// A module-level signal is one value per PROCESS. In a browser that is one
// visitor; on a server it is every visitor, so what a request sets
// (`setColorMode()` in a layout, the locale of a module-level i18n instance) has to
// belong to that request (#5069).
//
// `requestScopedSignal(base)` is a facade over `base` that, while a server
// request is active, reads and writes a signal of THAT request instead:
// created on first use from `base`'s current value (the startup default), kept
// in the request's own registry (`__PYREON_REQUEST_REGISTRY__`, published by
// `@pyreon/runtime-server` and answered from the request's async context), and
// dropped with it. Outside a request (startup code, a script, the browser,
// where no renderer publishes the registry) it IS `base`: a default set at
// startup stays the default, and no request ever writes it.
//
// No `typeof window` / `isServer` guess: "inside a server request" is exactly
// "the request registry answers". A runtime without the renderer has no
// request, so the facade degrades to the module signal there, which is the
// browser behaviour.
//
// The request's entry is keyed by `base` itself (the registry map is per
// request, so a key needs only to be unique within the process): two facades
// can never share an entry by choosing the same name.

import type { Direct } from './direct'
import type { Signal } from './signal'
import { signal } from './signal'

type RegistryResolver = (name: string) => Map<unknown, unknown> | undefined

/** The registry name request-scoped signals live under. */
const REGISTRY = 'pyreon-request-signals'

/**
 * A signal that is per request on a server and the plain `base` signal
 * everywhere else. Every `Signal` method is forwarded, including `_v` for the
 * compiler's direct-binding fast path.
 *
 * Use it for a module-level signal that server code may write: inside a
 * request, a write changes that request's value only, starting from `base`'s
 * value; outside one (startup, a browser) it reads and writes `base`.
 *
 * @example
 * const theme = requestScopedSignal(signal<'light' | 'dark'>('light'))
 * theme.set('dark') // during a server request: this request only
 */
export function requestScopedSignal<T>(base: Signal<T>): Signal<T> {
  const current = (): Signal<T> => {
    // `typeof`, not truthiness: in a browser, page markup with
    // `id="__PYREON_REQUEST_REGISTRY__"` makes that global an element.
    const resolve: unknown = (globalThis as { __PYREON_REQUEST_REGISTRY__?: unknown }).__PYREON_REQUEST_REGISTRY__
    const map = typeof resolve === 'function' ? (resolve as RegistryResolver)(REGISTRY) : undefined
    if (map === undefined) return base
    let own = map.get(base) as Signal<T> | undefined
    if (own === undefined) {
      own = signal(base.peek())
      map.set(base, own)
    }

    return own
  }

  const facade = (() => current()()) as unknown as Signal<T>
  facade.peek = () => current().peek()
  facade.set = (value: T) => current().set(value)
  facade.update = (fn: (v: T) => T) => current().update(fn)
  facade.trigger = () => current().trigger()
  facade.subscribe = (listener: () => void) => current().subscribe(listener)
  facade.direct = (updater: () => void, isBinding?: true) => (current().direct as Direct)(updater, isBinding)
  facade.debug = () => current().debug()
  Object.defineProperty(facade, 'label', {
    get: () => base.label,
    set: (v: string | undefined) => {
      base.label = v
    },
    configurable: true,
  })
  Object.defineProperty(facade, '_v', {
    get: () => (current() as unknown as { _v: T })._v,
    configurable: true,
  })

  return facade
}
