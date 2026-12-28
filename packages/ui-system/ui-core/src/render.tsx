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

/** `render` without props. Apart, so that an app whose slots get no props does not carry `withProps`. */
export const renderSlot = (content: unknown): VNodeChild => show(content, undefined, (one) => one as VNodeChild)

/**
 * `render` for content that came as `children`. There `{open() ? <A /> : <B />}` arrives as a function without
 * parameters, which the compiler made, so the element that it returns gets the props. In a list, each one gets them.
 *
 * `single`: the props are for one element, such as a ref, so a list stays as it is. An element that is not a
 * component gets `single` in place of `props`.
 */
export const renderChild = (content: unknown, props: Attached, single?: Attached): VNodeChild => {
  const each = (list: readonly VNodeChild[]) => list.map((one) => renderChild(one, props))
  if (Array.isArray(content)) return single ? content : (each(content) as VNodeChild)
  if (typeof content === 'function') {
    if (content.length > 0 || hasMarker(content)) return show(content, props, withProps)
    // Another function in there is an accessor, and stays one.
    const into = (result: unknown): VNodeChild =>
      typeof result === 'function' ? ((() => into(result())) as VNodeChild) : renderChild(result, props, single)

    return h(() => into(content(props)), null)
  }
  if (!_isVNode(content)) return show(content, single ?? props, withProps)
  if (content.type === Fragment && !single) return h(Fragment, null, ...each(content.children))

  return withProps(content, typeof content.type === 'function' ? props : (single ?? props))
}

export default render
