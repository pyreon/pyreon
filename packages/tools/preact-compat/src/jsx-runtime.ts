/**
 * Compat JSX runtime for Preact compatibility mode.
 *
 * When `jsxImportSource` is redirected to `@pyreon/preact-compat` (via the vite
 * plugin's `compat: "preact"` option), OXC rewrites JSX to import from this file.
 *
 * A component runs again on every state change, as in Preact. Its instance, its
 * children's instances and its DOM nodes are kept and patched: see
 * `compat-instance.ts` in `@pyreon/runtime-dom`.
 */

import type { ComponentFn, Props, VNode, VNodeChild } from '@pyreon/core'
import { Fragment } from '@pyreon/core'
import { _setAppComponent, BOOLEAN_PROP_RE, isNativeCompat } from '@pyreon/core/compat'
import { trackVisitorChanges } from '@pyreon/runtime-dom'
import {
  compatElement,
  type CompatType,
  elementArgs,
  hostVNode,
  withDefaults,
  wrapComponent,
} from '@pyreon/runtime-dom/compat'
import { readerOf } from './signal-brand'

export { Fragment }
export type { JSX } from './preact-jsx'

// What a visitor typed before the page was hydrated stays. The compiler writes this call for a module with a field, and
// it does not see an app in Preact mode. Here, because every element comes by: also in a Zero app, an island and a built library.
trackVisitorChanges()

const wrap = (type: Function): ComponentFn => wrapComponent(type)

type Read = () => unknown

/** The readers of signals on boolean attributes, by the reader: a render that gives the same signal changes nothing. */
const switches = new WeakMap<Read, Read>()

/** Reads a signal for a boolean attribute: `''` and `0` are `false`, as for a plain value. */
function switchOf(read: Read): Read {
  let made = switches.get(read)
  if (!made) switches.set(read, (made = () => read() || false))

  return made
}

/** An element for the renderer. A signal as an attribute is an accessor there: a new value writes only that attribute. */
function host(vnode: VNode): VNode {
  const element = hostVNode(vnode)
  const custom = (vnode.type as string).includes('-')
  for (const name in element.props) {
    const read = readerOf(element.props[name])
    if (read) element.props[name] = !custom && BOOLEAN_PROP_RE.test(name) ? switchOf(read) : read
  }

  return element
}

/**
 * What to mount for a component of the app: the wrapper, so that its hooks run
 * inside a render frame, or the component itself when it is marked
 * `nativeCompat`. The choice `jsx()` makes, for the chunk of a `lazy()`.
 */
export function toCompatComponent<P extends object>(component: ComponentFn<P>): ComponentFn<P> {
  return isNativeCompat(component)
    ? component
    : (wrap(component) as unknown as ComponentFn<P>)
}

const filled = new WeakMap<Function, Function>()

/** Preact fills in the `defaultProps` of a function component too. A class does it itself. */
function fillDefaults(component: Function): Function {
  if (!('defaultProps' in component) || component.prototype?.render) return component
  let body = filled.get(component)
  if (!body) {
    body = (props: Props) => component(withDefaults(component, { ...props }))
    filled.set(component, body)
  }

  return body
}

// The framework asks here for the components it mounts itself: pages, `lazy()`, slots.
// One without a hook of the layer is run as a component of Pyreon.
_setAppComponent('preact', (component: Function) =>
  wrapComponent(fillDefaults(component), undefined, undefined, true),
)

// ─── JSX functions ───────────────────────────────────────────────────────────

/**
 * A component with typed props takes exactly those props, as core's `h()`
 * does: a `ComponentFn` (`Props`) signature alone rejected every component
 * whose props have a required field.
 */
export function jsx<P extends object>(
  type: CompatType<P>,
  props: P & { children?: VNodeChild | VNodeChild[] },
  key?: string | number | null,
): VNode
export function jsx(
  type: string | ComponentFn | symbol,
  props: Props & { children?: VNodeChild | VNodeChild[] },
  key?: string | number | null,
): VNode
export function jsx(
  type: string | Function | symbol,
  props: Props & { children?: VNodeChild | VNodeChild[] },
  key?: string | number | null,
): VNode {
  // Preact fills them in for function components too.
  const given = typeof type === 'function' && 'defaultProps' in type ? withDefaults(type, { ...props }) : props

  return compatElement(wrap, type, given, key, host)
}

export const jsxs = jsx

/**
 * The layer's element factory (`createElement` / `h`) — routed through {@link jsx} so a
 * component built with it gets exactly what a JSX-written one gets: the compat
 * wrapper (hooks run inside a render frame, state changes re-render), or the
 * component itself when it is marked `nativeCompat`. Handing a user component
 * to core's `h()` directly skipped the wrapper, so its hooks threw
 * "Hook called outside of a component render" or it never re-rendered.
 * `key` in `props` is passed as the key, and positional `children` win over
 * `props.children`, as in Preact.
 */
export function createElement<P extends object>(
  type: CompatType<P> | string,
  props: (P & { key?: string | number | null; ref?: unknown }) | null,
  ...children: VNodeChild[]
): VNode
export function createElement(
  type: string | ComponentFn | symbol,
  props?: (Props & { key?: string | number | null }) | null,
  ...children: VNodeChild[]
): VNode
export function createElement(
  type: string | Function | symbol,
  props?: (Props & { key?: string | number | null }) | null,
  ...children: VNodeChild[]
): VNode {
  return jsx(type as ComponentFn, ...elementArgs(props, children))
}

export const jsxDEV = jsx
