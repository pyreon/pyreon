import type { Props, VNode } from '@pyreon/core'
import { flushCompat, hostVNode, showValue } from '@pyreon/runtime-dom/compat'
import { isControlledBox, mapCheckedChange } from './checked-change'
import { withReactEvent } from './synthetic-event'

type Handler = (event: Event) => unknown

/**
 * A field with a `value` shows what the app says: a text that `onChange` does
 * not take goes again. That comes after the renders. Before them, every letter
 * that is taken would be written twice, and the text cursor would jump.
 */
function takeBackText(props: Props): void {
  const onInput = props.onInput as Handler | undefined
  props.onInput = (event: Event) => {
    const el = event.currentTarget as Element
    queueMicrotask(() => {
      flushCompat()
      showValue(el)
    })
    onInput?.(event)
  }
}

/** An element of a React app as the renderer gets it. */
export function reactHost(vnode: VNode): VNode {
  if (!isControlledBox(vnode)) {
    const host = hostVNode(vnode, withReactEvent)
    if (vnode.props.value != null && /^(?:input|textarea|select)$/.test(vnode.type as string)) takeBackText(host.props)

    return host
  }
  const { onChange, ...props } = vnode.props
  const host = hostVNode({ ...vnode, props }, withReactEvent)
  mapCheckedChange(
    host.props,
    typeof onChange === 'function' ? withReactEvent(onChange as Handler, 'change') : undefined,
  )

  return host
}
