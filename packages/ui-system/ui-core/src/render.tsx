import type { ComponentFn, Props, VNodeChild } from '@pyreon/core'
import { Fragment, h } from '@pyreon/core'
import { _appComponent, _isVNode } from '@pyreon/core/internal'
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

/** A function that asks for no props and does not say that it is a component, as the compiler makes one of `{open() ? … : …}`. */
const isBare = (value: unknown): value is () => unknown =>
  typeof value === 'function' && value.length === 0 && !hasMarker(value)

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
  if (isBare(content)) {
    // Without the props: the compiler's function for `{props.children}` hands arguments on, and a component gets its
    // props from `h()`, where a value that changes becomes a getter. In a component, because it may be one itself.
    const into = (result: unknown): VNodeChild =>
      isBare(result) ? ((() => into(result())) as VNodeChild) : renderChild(result, given)
    const Child = (): VNodeChild => into(content())

    return h(Child, null)
  }
  if (_isVNode(content)) {
    if (content.type === Fragment && given.each) return h(Fragment, null, ...each(content.children))

    return show(content, typeof content.type === 'function' ? given.component : given.element, given.attach)
  }

  return show(content, typeof content === 'function' ? given.component : given.element, given.attach)
}

export default render
