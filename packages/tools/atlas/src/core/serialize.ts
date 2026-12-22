/**
 * Serialisation helpers for the catalog file.
 */
import { _isVNodeLike } from '@pyreon/core/internal'

/**
 * `JSON.stringify` replacer for the catalog file.
 *
 * An authored scenario's args may carry what JSON cannot: a render-prop child
 * (`children: (state) => h(…)`), a vnode built with `h`. `JSON.stringify`
 * drops a function VALUE silently and serialises a vnode as its plain-object
 * innards (`{ props, children }`) — a lie about what the scenario mounts.
 * Both become a NAMED marker instead, so a reader of the file sees that the
 * real value lives in `atlas.config.ts`, which is where the workbench and the
 * verify harness both read it from.
 */
export function catalogReplacer(_key: string, value: unknown): unknown {
  if (typeof value === 'function') return '[atlas: function — see atlas.config.ts]'
  if (looksLikeVNode(value)) return '[atlas: vnode — see atlas.config.ts]'
  return value
}

/**
 * A vnode (or a compiled template) as JSX and `h()` create it. A plain object
 * is data, whatever its keys are.
 */
export function looksLikeVNode(value: unknown): boolean {
  return _isVNodeLike(value)
}
