import { _b } from './batch'
import type { Signal } from './signal'

/**
 * @internal `source` holds something only the browser knows: a stored value, the window size, the online state.
 * `server` is what the server renders instead.
 *
 * Every read gives the real value, also while a page of the server is taken over. That page then differs from the HTML
 * where it shows the value, and nobody made a mistake: such a read is counted (`_b.u`), and `@pyreon/runtime-dom` does
 * not report the difference in the content that made it.
 */
export function _browserSignal<T>(source: Signal<T>, server: T): Signal<T> {
  const host = source as Signal<T> & { _v: T }
  const read = <R>(value: R): R => {
    if (host._v !== server) _b.u++

    return value
  }
  const facade = (() => read(source())) as Signal<T>
  // Everything else is the signal's own.
  for (const key of ['peek', 'set', 'update', 'subscribe', 'direct', 'trigger', 'debug'] as const) facade[key] = (source[key] as () => never).bind(source)

  // Compiled bindings read this field.
  return Object.defineProperty(facade, '_v', { get: () => read(host._v) })
}
