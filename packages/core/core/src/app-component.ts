/**
 * One door for the components of the app.
 *
 * In a compat app a component only works inside the wrapper of its layer: that
 * is where its hooks find their state. JSX in the app gets the wrapper from the
 * layer's `jsx()`. A package of the framework mounts what the app hands it (a
 * route's page, a `lazy()` chunk, `styled(Own)`, a slot) with core's `h()`,
 * which knows no layer. So it asks here: `h(_appComponent(C), props)`.
 *
 * Without a layer the component comes back as it is. A bundler sees that
 * nobody sets `adapt` then, and drops the question.
 *
 * `check-app-components` keeps the list of places complete.
 */
import { isNativeCompat } from './compat-marker'
import { h } from './h'
import { REACTIVE_PROP } from './props'
import type { ComponentFn, Props, VNodeChild } from './types'

type Adapt = (component: never) => unknown

let adapt: Adapt | null = null
let layer = ''
/** Dev only: an app component went out before any layer had loaded. */
let early = false

/** The component to mount for `component`, which the app handed over. A tag name comes back as it is. */
export function _appComponent<T>(component: T): T {
  if (process.env.NODE_ENV !== 'production' && !adapt && typeof component === 'function' && !isNativeCompat(component)) {
    early = true
  }

  return adapt ? (adapt(component as never) as T) : component
}

/**
 * A compat layer says how it wraps a component. It is asked for functions
 * without the `nativeCompat` mark, and has to give the same wrapper for the
 * same component, and a wrapper of its own back as it is.
 */
export function _setAppComponent(name: string, wrap: Adapt | null): void {
  if (process.env.NODE_ENV !== 'production' && wrap) {
    if (adapt && layer !== name) {
      // oxlint-disable-next-line no-console
      console.warn(
        `[Pyreon] Two compat layers are on this page, "${layer}" and "${name}". Pages, lazy components and other ` +
          `components the framework mounts now use "${name}", so the hooks of "${layer}" fail in them. Use one layer per app.`,
      )
    } else if (early && !adapt) {
      // oxlint-disable-next-line no-console
      console.warn(
        `[Pyreon] The "${name}" compat layer loaded after the app had started. Components that are already on the page ` +
          `run without it, and their hooks fail. Import the layer in the entry of the app, before anything is mounted.`,
      )
    }
  }
  early = false
  // Here and not above: an app without a layer does not carry the question.
  adapt = wrap && ((component) => (typeof component === 'function' && !isNativeCompat(component) ? wrap(component) : component))
  layer = name
}

/**
 * The children in `props`, for a component that hands them on with `h()`. What stands between tags is a function already, or an
 * element. A layer like the one for Solid gives them as a live prop: a value that is read here would stay as it is now, so what
 * comes back is a function that reads it on the page.
 */
export function _childrenToPlace(props: Props): VNodeChild {
  const live = adapt && (Object.getOwnPropertyDescriptor(props, 'children')?.get as ((() => VNodeChild) & { [REACTIVE_PROP]?: true }) | undefined)

  return live && live[REACTIVE_PROP] ? () => live() : (props.children as VNodeChild)
}

/** Dev only: the name the loaded layer gave, for messages. */
export const _layerName = (): string => layer

/**
 * The output of a component of the app, for code that calls it in its own body
 * to save an instance (`attrs`, a table cell). A layer's wrapper cannot be
 * called like that: it is mounted.
 */
export function _renderAppComponent<P extends Props>(component: ComponentFn<P>, props: P): VNodeChild {
  const own = _appComponent(component)

  return own === component ? component(props) : h(own, props)
}
