/**
 * Compat JSX runtime for React compatibility mode.
 *
 * When `jsxImportSource` is set to `@pyreon/react-compat` (via the vite plugin's
 * `compat: "react"` option), OXC rewrites JSX to import from this file:
 *   <div className="x" />  →  jsx("div", { className: "x" })
 *
 * A component runs again on every state change, as in React. Its instance, its
 * children's instances and its DOM nodes are kept and patched: see
 * `compat-instance.ts` in `@pyreon/runtime-dom`.
 */

import type { ComponentFn, Props, VNode, VNodeChild } from '@pyreon/core'
import { Fragment } from '@pyreon/core'
import { _setAppComponent, isNativeCompat } from '@pyreon/core/compat'
import { trackVisitorChanges } from '@pyreon/runtime-dom'
import { compatElement, type CompatType, elementArgs, tooOften, wrapComponent } from '@pyreon/runtime-dom/compat'
import { reactHost } from './react-host'

export { Fragment }
export type { JSX } from './react-jsx'

// What a visitor typed before the page was hydrated stays. The compiler writes this call for a module with a field, and
// it does not see an app in React mode. Here, because every element comes by: also in a Zero app, an island and a built library.
trackVisitorChanges()

const wrap = (type: Function): ComponentFn => wrapComponent(type, 25, tooOften)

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

// The framework asks here for the components it mounts itself: pages, `lazy()`, slots.
// One without a hook of the layer is run as a component of Pyreon.
_setAppComponent('react', (component: Function) => wrapComponent(component, 25, tooOften, true))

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
  return compatElement(wrap, type, props, key, reactHost)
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
 * `props.children`, as in React.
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
