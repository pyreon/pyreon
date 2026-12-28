/**
 * An element of the React and the Preact layer: its props stay as written, so
 * that code which reads them (`child.props.className`, a Slot, `cloneElement`)
 * finds React's names. What the renderer gets is made from them here, when the
 * element is mounted, updated or written by a server.
 */
import { type Props, toKebabCase, type VNode } from '@pyreon/core'
import { BOOLEAN_PROP_RE, isBlank } from '@pyreon/core/compat'
import { isClient } from '@pyreon/reactivity'
import { _requestOwner } from '@pyreon/reactivity/internal'

type Handler = (event: Event) => unknown
/** Changes a handler of the element before the renderer gets it. `type` is the name of the event in React. */
export type WrapHandler = (handler: Handler, type: string) => Handler

/** React's name, under which event of the browser it comes. Focus bubbles in React, so here it is the one that does. */
const EVENTS: Record<string, string> = {
  DoubleClick: 'DblClick',
  Focus: 'FocusIn',
  Blur: 'FocusOut',
  Change: 'Input',
}

const EVENT_RE = /^on([A-Z]\w*?(?:PointerCapture)?)(Capture)?$/
const OWN_RE = /^(?:children|key|suppress(?:Hydration|ContentEditable)Warning)$/

/** `onClickCapture`: the handler runs on the way down, so the renderer cannot hold it with the others. */
export const isCapture = (key: string): boolean => !!EVENT_RE.exec(key)?.[2]

/** The renderer knows `className`, `htmlFor` and the names of HTML. The rest of React's names is SVG. */
function nameOf(key: string, custom: boolean): string {
  // A custom element names its properties itself, and one can have the name of a style.
  if (custom || !/[A-Z]/.test(key)) return key
  // `strokeWidth`: an SVG attribute that is a style as well has dashes. The server knows them by itself.
  if (isClient && key in document.documentElement.style) return toKebabCase(key)

  return key.replace(/^(xlink|xml(?:ns)?)([A-Z].*)/, (_, space, rest) => `${space}:${rest.toLowerCase()}`)
}

/** The value a select starts with. In a browser it is the user's from then on, on a server it marks the options. */
export function startSelect(props: Props): void {
  props.value ??= props.defaultValue
  delete props.defaultValue
}

const asWritten: WrapHandler = (handler) => handler

/** The handlers of one event. The second one runs also after an error of the first. */
function inTurn(first: Handler | undefined, second: Handler | undefined): Handler {
  if (!first || !second) return (first ?? second)!

  return (event) => {
    try {
      first(event)
    } finally {
      second(event)
    }
  }
}

/** The value of an attribute as the renderer has to get it. */
function valueOf(key: string, value: unknown, custom: boolean): unknown {
  if (typeof value === 'boolean' && key.startsWith('data-')) return `${value}`

  return isBlank(value) && !custom && BOOLEAN_PROP_RE.test(key) ? false : value
}

/** The element with the props that the renderer gets. */
export function hostVNode(vnode: VNode, wrap?: WrapHandler): VNode {
  return { ...vnode, props: hostProps(vnode.type as string, vnode.props, wrap) }
}

function hostProps(tag: string, props: Props, wrap = asWritten): Props {
  const out: Props = {}
  const custom = tag.includes('-')
  for (const key in props) {
    const value = props[key]
    if (OWN_RE.test(key)) continue
    const [, event, capture = ''] = EVENT_RE.exec(key) ?? []
    // Not in the way of the other handler of the same event.
    if (event && value == null) continue
    if (!event || typeof value !== 'function') {
      out[nameOf(key, custom)] = valueOf(key, value, custom)
      continue
    }
    // A custom element says itself when it changed.
    const own = event === 'Change' && custom
    const to = `on${(!own && EVENTS[event]) || event}${capture}`
    const handler = wrap(value as Handler, event === 'DoubleClick' ? 'dblclick' : event.toLowerCase())
    const other = out[to] as Handler | undefined
    // `onInput` and `onChange` are one event here. React calls `onInput` first.
    out[to] = event === 'Change' ? inTurn(other, handler) : inTurn(handler, other)
  }
  if (tag === 'select' && _requestOwner()) startSelect(out)

  return out
}
