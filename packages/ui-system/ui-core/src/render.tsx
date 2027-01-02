import type { ComponentFn, Props, VNodeChild } from '@pyreon/core'
import { Fragment, h } from '@pyreon/core'
import { _appComponent, _childInLayer, _isVNode } from '@pyreon/core/internal'
import { effect, signal } from '@pyreon/reactivity'
import { _claimContextOwner } from '@pyreon/reactivity/internal'
import { hasMarker } from './isPyreonComponent'
import { withProps } from './withProps'

type RenderProps<T extends Record<string, unknown> | undefined> = (props: Partial<T>) => VNodeChild
type Attached = Record<string, unknown>

/**
 * Flexible element renderer that handles multiple content types:
 * - Primitives (string, number) — returned as-is
 * - Arrays and fragments — returned as-is
 * - Component functions — created via h()
 * - Elements — get the props; what an element sets itself stays (see `withProps`)
 * - Render props (functions) — called with attachProps
 * - Null, undefined, false and empty strings — return null
 */
export type Render = <T extends Record<string, any> | undefined>(
  content?: ComponentFn | string | VNodeChild | VNodeChild[] | RenderProps<T>,
  attachProps?: T,
) => VNodeChild

const show = (content: unknown, attachProps: Attached | undefined, attach: typeof withProps): VNodeChild => {
  if (content == null || content === false || content === '') return null

  if (typeof content === 'function') {
    // Extract key from props — it's a VNode concept, not a component prop.
    // Passing key inside props causes JSX runtime warnings.
    if (attachProps && 'key' in attachProps) {
      const { key: _key, ...rest } = attachProps
      return h(_appComponent(content as ComponentFn), rest as Props)
    }

    return h(_appComponent(content as ComponentFn), (attachProps ?? {}) as Props)
  }

  return typeof content !== 'object' || Array.isArray(content) || !attachProps
    ? (content as VNodeChild)
    : attach(content, attachProps)
}

const render: Render = (content, attachProps) => show(content, attachProps, withProps)

/**
 * `render` that leaves an element as it is: only a component or a function gets the props. Apart, so that an app
 * which needs no more does not carry `withProps`.
 */
export const renderPlain = (content: unknown, attachProps?: Attached): VNodeChild =>
  show(content, attachProps, (one) => one as VNodeChild)

/**
 * A function that asks for no props and does not say that it is a component, as the compiler makes one of `{open() ? … : …}`.
 * A class with a `render`, a component of React or Preact, is not one: it cannot be called.
 */
export const isBare = (value: unknown): value is () => unknown =>
  typeof value === 'function' && value.length === 0 && !value.prototype?.render && !hasMarker(value)

interface Followed {
  /** The function. It gives the child of now. */
  read: () => unknown
  /** What to put on the page for that child. */
  put: (child: unknown) => VNodeChild
}

const Follow = ({ read, put }: Followed): VNodeChild => {
  // A function that gives the child: a list which was changed in place counts as a new one, and an error is thrown where the
  // child belongs, not in the effect.
  const child = signal<() => unknown>(() => null)
  // What the function provides is for the child, in every run. A later run would give it to the parent of this component.
  _claimContextOwner()
  // The first run is part of this setup: if the function is a component after all, its hooks work. An effect, because that
  // runs again when the function writes a signal it has read, and it ends what the last run set up.
  effect(() => {
    try {
      const value = read()
      child.set(() => value)
    } catch (error) {
      child.set(() => {
        throw error
      })
    }
  })

  return () => put(child()())
}

/**
 * The child of a bare function (see `isBare`): `put` shows what it gives, and again when a signal that it read changes.
 * In a compat app the layer runs it, because it can be a component with the hooks of that layer.
 */
export const follow = (read: Followed['read'], put: Followed['put']): VNodeChild => {
  // A promise is from an async component. Only a component may give one.
  const shown: Followed['put'] = (value) => put(value instanceof Promise ? h((() => value) as unknown as ComponentFn, null) : value)

  return _childInLayer(read, shown) ?? h(Follow, { read, put: shown })
}

/** What a parent gives to its children. */
export interface Given {
  /** How: `withProps`, or `withAttributes` if a ref and attributes are all. An app carries only what is named here. */
  attach: typeof withProps
  /** For a component or a function. */
  component: Attached | undefined
  /** For an element. */
  element: Attached | undefined
  /** Each child of a list gets them. Without it a list stays as it is, because a ref is for one element. */
  each?: boolean
}

/**
 * `render` for content that came as `children`. There `{open() ? <A /> : <B />}` arrives as a function without
 * parameters, which the compiler made, so the element that it returns gets the props.
 */
export const renderChild = (content: unknown, given: Given): VNodeChild => {
  const each = (list: readonly VNodeChild[]) => list.map((one) => renderChild(one, given))
  if (Array.isArray(content)) return given.each ? (each(content) as VNodeChild) : content
  // Without the props: the compiler's function for `{props.children}` hands arguments on, and a component gets its
  // props from `h()`, where a value that changes becomes a getter.
  if (isBare(content)) return follow(content, (child) => renderChild(child, given))
  if (_isVNode(content)) {
    if (content.type === Fragment) {
      if (given.each) return h(Fragment, null, ...each(content.children))
      // What a React or Preact app has put into a prop of ours: a position that follows it, and what stands there gets the props.
      if ('_mount' in content && content.children.length === 1) return renderChild(content.children[0], given)
    }

    return show(content, typeof content.type === 'function' ? given.component : given.element, given.attach)
  }

  return show(content, typeof content === 'function' ? given.component : given.element, given.attach)
}

export default render
