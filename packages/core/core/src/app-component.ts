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
import { runUntracked } from '@pyreon/reactivity'
import { isNativeCompat } from './compat-marker'
import { h } from './h'
import type { ComponentFn, Props, VNodeChild } from './types'

type Adapt = (component: never) => unknown

interface AppChildProps {
  /** The function that the app handed over. */
  read: () => unknown
  /** What to put on the page for its value. */
  show: (value: unknown) => VNodeChild
}

type ChildInLayer = (read: AppChildProps['read'], show: AppChildProps['show']) => VNodeChild

let adapt: Adapt | null = null
/** What {@link _childInLayer} does in an app with a layer. */
let childInLayer: ChildInLayer | null = null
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
  // door: the wrapper of the layer itself
  childInLayer = wrap && ((read, show) => h(wrap(appChildOf(read) as never) as ComponentFn<AppChildProps>, { read, show }))
  layer = name
}

/** See {@link appChildOf}. The one that was asked for last stands at the end. */
const appChildren = /* @__PURE__ */ new Map<string, ComponentFn<AppChildProps>>()
/** Far more than the functions among the children of an app. Only an app that evaluates code, such as a live editor, makes new texts without end. */
const MAX_APP_CHILDREN = 1000
const isAppChild = /* @__PURE__ */ new WeakSet<object>()

/**
 * A function without parameters among the children of the app: a value to follow, or a component of the layer, with its
 * hooks. As the body of a component it can be both, if the layer runs that again for every signal the function reads. A
 * component of the app is asked again only for its state, so each layer knows this one (`_isAppChild`): see {@link _runBody}
 * for Vue, Solid and Svelte, and `wrapComponent` in `@pyreon/runtime-dom` for React and Preact.
 *
 * A layer keeps the state of a place as long as the same component stands there, so each function has a component of its own:
 * `B` of `{flag ? A : B}` must not go on with the state of `A`. The function itself does not say which one it is. One that
 * stands in the JSX is new in each render, and so is the one that the compiler makes of a condition. Its text is the same.
 */
function appChildOf(read: AppChildProps['read']): ComponentFn<AppChildProps> {
  const text = String(read)
  let AppChild = appChildren.get(text)
  if (AppChild) appChildren.delete(text)
  else {
    AppChild = (props) => props.show(props.read())
    isAppChild.add(AppChild)
    if (appChildren.size >= MAX_APP_CHILDREN) appChildren.delete(appChildren.keys().next().value!)
  }
  appChildren.set(text, AppChild)

  return AppChild
}

/** @internal For a layer: whether `component` runs a function from among the children, whose signals are followed. */
export const _isAppChild = (component: unknown): boolean => isAppChild.has(component as object)

/** @internal The component for `read` (see `appChildOf`), wrapped by the layer. Null in an app without one, which does not carry the rest. */
export const _childInLayer: ChildInLayer = (read, show) => childInLayer && childInLayer(read, show)

/** @internal For a layer: run the `body` of `component`. The signals it reads are not followed, but those of an {@link _isAppChild}. */
export const _runBody = <T>(component: unknown, body: () => T): T => (_isAppChild(component) ? body() : runUntracked(body))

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
