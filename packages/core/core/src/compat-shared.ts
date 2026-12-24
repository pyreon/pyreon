/**
 * Code shared by the framework-compat JSX runtimes
 * (`@pyreon/react-compat`, `@pyreon/preact-compat`).
 *
 * These helpers were previously copy-pasted byte-for-byte into both
 * packages. `@pyreon/core` is the correct single home — it's already a
 * dependency of every compat package and already hosts the sibling
 * cross-compat module `compat-marker.ts` (`nativeCompat` / `isNativeCompat`).
 */

import type { VNode } from './types'

/** An element of a compat layer: its props stay as the app wrote them, and `_host` makes what a renderer reads. */
export interface HostVNode extends VNode {
  _host?: ((vnode: VNode) => VNode) | undefined
}

/** The element as a renderer reads it. */
export const _hostVNode = (vnode: HostVNode): VNode => (vnode._host ? vnode._host(vnode) : vnode)

/**
 * The boolean attributes by the names React has for them.
 *
 * The frameworks of the layers hand such a value to the DOM property, and `''`,
 * `0` and `NaN` are `false` there: `disabled={error}` with no error is a button
 * that works. Pyreon's own JSX reads them as HTML does, as an attribute that is
 * there. So a layer makes `false` of them before a renderer gets the element.
 */
export const BOOLEAN_PROP_RE =
  /^(?:allowFullScreen|async|auto(?:Focus|Play)|checked|controls|default(?:Checked|Muted)?|defer|disable(?:d|PictureInPicture|RemotePlayback)|hidden|indeterminate|inert|itemScope|loop|multiple|muted|(?:formN|n)oValidate|noModule|open|playsInline|readOnly|required|reversed|selected)$/

const ANY_CASE_RE = /* @__PURE__ */ new RegExp(BOOLEAN_PROP_RE.source, 'i')

/**
 * A value that switches a boolean attribute off. `null` and `undefined` are no
 * value: `checked={undefined}` leaves the box to the user, `false` does not.
 */
export const isBlank = (value: unknown): boolean => !value && value != null

/**
 * The same for the frameworks that know these names in lower case too. `kept`
 * are those that the framework writes as an attribute, read as `name=value`.
 */
export function blanksOff(tag: string, props: Record<string, unknown>, kept: RegExp): void {
  if (tag.includes('-')) return
  for (const name in props) {
    const value = props[name]
    if (isBlank(value) && ANY_CASE_RE.test(name) && !kept.test(`${name}=${value}`)) props[name] = false
  }
}

/**
 * Shallow props comparison used by compat `memo()` / `useState` bailout.
 * Same-length key sets with `Object.is`-equal values → equal.
 */
export function shallowEqualProps<P extends Record<string, unknown>>(a: P, b: P): boolean {
  const keysA = Object.keys(a)
  const keysB = Object.keys(b)
  if (keysA.length !== keysB.length) return false
  for (const k of keysA) {
    if (!Object.is(a[k], b[k])) return false
  }
  return true
}
