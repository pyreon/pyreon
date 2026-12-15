// ─── Request-scoped module signals (client-safe) ────────────────────────────
//
// A module-level signal is one value per PROCESS. In a browser that is one
// visitor; on a server it is every visitor, so a server-side write during a
// request (`setTheme()` in a layout, `setLocale()` from a loader) was rendered
// for whichever request read it next (#5069).
//
// `requestScopedSignal(key, base)` is a facade over `base` that, while a
// server request is active, reads and writes a signal of THAT request instead:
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

import type { Signal } from '@pyreon/reactivity'
import { signal } from '@pyreon/reactivity'

type RegistryResolver = (name: string) => Map<string, unknown> | undefined

/** The registry name zero's request-scoped signals live under. */
const REGISTRY = 'zero-request-signals'

/**
 * A facade over `base` that is per request on the server (see the module
 * comment). Every `Signal` method is forwarded, including `_v` for the
 * compiler's direct-binding fast path.
 */
export function requestScopedSignal<T>(key: string, base: Signal<T>): Signal<T> {
  const current = (): Signal<T> => {
    // `typeof`, not truthiness: in a browser, page markup with
    // `id="__PYREON_REQUEST_REGISTRY__"` makes that global an element.
    const resolve: unknown = (globalThis as { __PYREON_REQUEST_REGISTRY__?: unknown }).__PYREON_REQUEST_REGISTRY__
    const map = typeof resolve === 'function' ? (resolve as RegistryResolver)(REGISTRY) : undefined
    if (map === undefined) return base
    let own = map.get(key) as Signal<T> | undefined
    if (own === undefined) {
      own = signal(base.peek())
      map.set(key, own)
    }

    return own
  }

  const facade = (() => current()()) as unknown as Signal<T>
  facade.peek = () => current().peek()
  facade.set = (value: T) => current().set(value)
  facade.update = (fn: (v: T) => T) => current().update(fn)
  facade.trigger = () => current().trigger()
  facade.subscribe = (listener: () => void) => current().subscribe(listener)
  facade.direct = (updater: () => void) => current().direct(updater)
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
