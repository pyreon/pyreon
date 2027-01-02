/**
 * Compat JSX runtime for Vue compatibility mode.
 *
 * When `jsxImportSource` is redirected to `@pyreon/vue-compat` (via the vite
 * plugin's `compat: "vue"` option), OXC rewrites JSX to import from this file.
 *
 * A component of the app is wrapped, so that it lives as one of Vue does (see
 * `./instance`). An element keeps its lists as they are written: the place of a
 * child in them says which one it continues at the next render.
 */

import {
  type ClassValue,
  type ComponentFn,
  cx,
  For,
  Fragment,
  h,
  Match,
  type Props,
  Show,
  Switch,
  type VNode,
  type VNodeChild,
} from '@pyreon/core'
import { _setAppComponent, isNativeCompat } from '@pyreon/core/compat'
import { _createVNode, _isVNode } from '@pyreon/core/internal'
import { runUntracked } from '@pyreon/reactivity'
import { _replayReads, _requestOwner, _sampleReads } from '@pyreon/reactivity/internal'
import { _liveSpread, trackVisitorChanges } from '@pyreon/runtime-dom'
import { INSERTION, isPlainFunction } from '@pyreon/runtime-dom/compat'
import { currentInstance } from './current'
import { capturesErrors, guarded, guardedHook } from './errors'
import { wrapComponent } from './instance'
import { isProxy, isRef, type Ref } from './reactive'

export { Fragment }

// What a visitor typed before the page was hydrated stays. The compiler writes this call for a module with a field, and
// it does not see an app in Vue mode. Here, because every element comes by: also in a Zero app, an island and a built library.
trackVisitorChanges()

/**
 * What to mount for a component of the app: the wrapper, so that it lives as
 * one of Vue does, or the component itself when it is marked `nativeCompat`.
 * The choice `jsx()` makes, for a component that does not arrive as JSX: a
 * page, a `lazy()` chunk, a slot.
 */
export function toCompatComponent<P extends object>(component: ComponentFn<P>): ComponentFn<P> {
  return isNativeCompat(component)
    ? component
    : (wrapComponent(component) as unknown as ComponentFn<P>)
}

// The framework asks here for the components it mounts itself: pages, `lazy()`, slots.
_setAppComponent('vue', toCompatComponent)

// ─── Template refs ───────────────────────────────────────────────────────────

/** What the renderer calls with the element. It gives back what ends that; without an element it ends it itself. */
type ElementRef = ((el: Element | null) => () => void) & { when: typeof INSERTION }

const refs = new WeakMap<Ref, ElementRef>()

/** Vue sets the refs of all elements before any `mounted` hook runs. */
const elementRef = (set: (el: Element | null) => () => void): ElementRef => Object.assign(set, { when: INSERTION } as const)

function toElementRef(ref: unknown): unknown {
  if (typeof ref === 'function') {
    // Called again after every render, as in Vue, and with `null` only when the element goes.
    const set = guarded('ref function', ref as (el: Element | null) => unknown)

    return elementRef((el) => {
      set(el)

      return Object.assign(() => void set(null), { last: true } as const)
    })
  }
  if (!isRef(ref)) return ref
  let set = refs.get(ref)
  if (!set) {
    set = elementRef((el) => {
      ref.value = el

      return () => {
        ref.value = null
      }
    })
    refs.set(ref, set)
  }

  return set
}

// ─── Content that a Pyreon component asks for ────────────────────────────────

/** Shows what a function gives, and again when something changes that the function read. */
const Shown = (props: Props): VNodeChild => (props as { of: () => VNodeChild }).of()

type Content = (...args: unknown[]) => VNodeChild

/** By the function of the app: a list that gets the same one again keeps its rows. */
const contents = new WeakMap<Content, Content>()

/** An element or a component of the app, which a render changes in place. */
const isElement = (value: VNodeChild): value is VNode =>
  _isVNode(value) && (typeof value.type === 'string' || (typeof value.type === 'function' && '_compat' in value.type))

/**
 * What `fn` gives without arguments. Pyreon would make elements anew for each
 * change that `fn` reads, so they are shown by a component. Anything else goes
 * to the caller, who may look for a `<Match>` in it, and who follows it.
 */
function read(fn: Content): VNodeChild {
  const reads: Parameters<typeof _sampleReads>[1] = []
  const out = _requestOwner() ? fn() : _sampleReads(fn, reads)
  if (!isElement(out)) {
    _replayReads(reads)

    return out
  }
  let isFirst = true

  return jsx(
    Shown,
    {
      of: () => {
        if (!isFirst) return fn()
        isFirst = false
        _replayReads(reads)

        return out
      },
    },
    out.key,
  )
}

/**
 * The row of a `<For>`, the fallback of an `<ErrorBoundary>`: a Pyreon component
 * calls it once per place, so what it reads would stay as it was. As a component
 * it follows that.
 */
function toContent(fn: Content): Content {
  let content = contents.get(fn)
  if (!content) {
    content = (...args) => (args.length ? jsx(Shown, { of: () => fn(...args) }) : read(fn))
    // A component of Pyreon calls a function without parameters as a value, and gives its props to any other. Two that take
    // turns at one place it tells apart by their text.
    Object.defineProperties(content, { length: { value: fn.length }, toString: { value: () => String(fn) } })
    contents.set(fn, content)
  }

  return content
}

/**
 * A row of a `<TransitionGroup>`, which has to be an element, because the group moves it. So the element stays, and its attributes
 * and what is in it follow by themselves.
 */
export const toRow =
  <A extends unknown[]>(render: (...args: A) => VNode) =>
  (...args: A): VNode => {
    const { type, key } = runUntracked(() => render(...args))
    if (typeof type !== 'string') return jsx(Shown, { of: () => render(...args) })
    const row = _liveSpread(h(type, { _spread0: () => render(...args).props }, jsx(Shown, { of: () => render(...args).children })))
    row.key = key

    return row
  }

/**
 * What these show is only shown, and nobody looks into it. So a function that gives it can be an element from the start: a render
 * of the component around it changes that one in place, and it stays when the condition is asked again and gives the same.
 */
const showsOnly = (type: unknown, name: string): boolean => type === Show || type === Match || (type === Switch && name === 'fallback')

/** The props of a component of Pyreon. */
function toNative(type: ComponentFn, props: Props, key: string | number | null | undefined): Props {
  const own: Props = key == null ? props : { ...props, key }
  const given = (['children', 'fallback'] as const).flatMap((name) => {
    const value = own[name]
    if (!isPlainFunction(value)) return []

    return [[name, showsOnly(type, name) ? jsx(Shown, { of: value }) : toContent(value as Content)] as const]
  })

  return given.length ? { ...own, ...Object.fromEntries(given) } : own
}

// ─── Class and style ─────────────────────────────────────────────────────────

/** `style` as one object. A list gives its entries one after the other, so a later one wins, and an entry can be CSS text. */
function styleOf(style: unknown, own: Record<string, unknown> = {}): Record<string, unknown> {
  if (Array.isArray(style)) for (const part of style) styleOf(part, own)
  else if (typeof style !== 'string') Object.assign(own, style)
  else {
    // A `;` in brackets is part of a value: `url(data:image/png;base64,…)`.
    for (const declaration of style.replace(/\/\*[^]*?\*\//g, '').split(/;(?![^(]*\))/)) {
      const [, name, value] = /^([^:]+):([^]+)$/.exec(declaration) ?? []
      if (name && value) own[name.trim()] = value.trim()
    }
  }

  return own
}

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null

/**
 * A class and a style can be objects, and lists of them. As in Vue they are read where the element is made: the render follows
 * what it reads there, and an object that changes in place is another value at the next one. A plain `style` object goes on as
 * it is, so the same one is the same prop in every render of the parent.
 */
function withLooks(props: Props): Props {
  const { class: names, style } = props
  const isRead = Array.isArray(style) || isProxy(style)
  if (!isObject(names) && !isRead) return props
  const own = { ...props }
  if (isObject(names)) own.class = cx(names as ClassValue)
  if (isRead) own.style = styleOf(style)

  return own
}

// ─── Attributes and listeners ────────────────────────────────────────────────

type Handler = (event: Event) => unknown

/** One handler for a list of them. As in Vue, `stopImmediatePropagation()` in one is for the rest of the list too. */
const inTurn =
  (handlers: unknown[]): Handler =>
  (event) => {
    const stop = event.stopImmediatePropagation
    let isStopped = false
    event.stopImmediatePropagation = () => {
      isStopped = true
      stop.call(event)
    }
    for (const handler of handlers) if (!isStopped && typeof handler === 'function') handler(event)
  }

/** The `on…Once` props that an element has called. A render makes a new handler, and none of them is called again. */
const called = new WeakMap<EventTarget, Set<string>>()

const once =
  (name: string, handler: unknown): Handler =>
  (event) => {
    const el = event.currentTarget as EventTarget
    const names = called.get(el) ?? new Set()
    if (names.has(name)) return
    called.set(el, names.add(name))
    if (typeof handler === 'function') handler(event)
  }

/** `onClickOnce` and `onScrollPassive`. The renderer knows `onClickCapture`. */
const OPTIONS_RE = /(?:Capture|Once|Passive)+$/

/**
 * What Vue takes on an element and the renderer does not: a list of handlers, options in the name of an event, and `true` and `false`
 * as the text of a `data-` attribute. A `<select>` without a value shows none.
 */
function asInVue(tag: string, props: Props): void {
  for (const name of Object.keys(props)) {
    const value = props[name]
    if (typeof value === 'boolean' && name.startsWith('data-')) props[name] = String(value)
    if (!name.startsWith('on')) continue
    const handler = Array.isArray(value) ? inTurn(value) : value
    const [options = ''] = OPTIONS_RE.exec(name) ?? []
    const to = name.slice(0, name.length - options.length) + (options.includes('Capture') ? 'Capture' : '')
    if (to === name) props[name] = handler
    else {
      const own = options.includes('Once') ? once(name, handler) : handler
      props[to] = props[to] ? inTurn([props[to], own].flat()) : own
      delete props[name]
    }
  }
  if (tag === 'select' && 'value' in props) props.value ??= ''
}

// ─── JSX functions ───────────────────────────────────────────────────────────

/** An error in an event handler goes to the components above the one that renders the element. */
function guardHandlers(props: Props): void {
  for (const name in props) {
    const handler = props[name]
    if (name.startsWith('on') && typeof handler === 'function') {
      props[name] = guardedHook('native event handler', handler as (event: Event) => unknown)
    }
  }
}

/**
 * A component with typed props takes exactly those props, as core's `h()`
 * does: a `ComponentFn` (`Props`) signature alone rejected every component
 * whose props have a required field.
 */
export function jsx<P extends object>(
  type: ComponentFn<P>,
  props: P & { children?: VNodeChild | VNodeChild[] },
  key?: string | number | null,
): VNode
export function jsx(
  type: string | ComponentFn | symbol,
  props: Props & { children?: VNodeChild | VNodeChild[] },
  key?: string | number | null,
): VNode
export function jsx(
  type: string | ComponentFn | symbol,
  given: Props & { children?: VNodeChild | VNodeChild[] },
  key?: string | number | null,
): VNode {
  const props = withLooks(given)
  if (typeof type === 'function') {
    // Native Pyreon framework components (context Provider, RouterView,
    // QueryClientProvider, etc.) skip compat wrapping — they manage their
    // own reactivity via signals + Pyreon's lifecycle, and `provide()`,
    // `onMount()` and `onUnmount()` in their setup need Pyreon's context.
    // See `@pyreon/core`'s `nativeCompat()` for the contract.
    // `<For>` has no mark: the React and the Preact layer mount it as a component of the app.
    if ((type as unknown) === For || isNativeCompat(type)) return h(type as ComponentFn, toNative(type, props, key))

    return _createVNode(wrapComponent(type), props, [], key ?? null)
  }

  const { children, ...rest } = props as typeof given
  if (typeof type === 'string') {
    if (rest.ref != null) rest.ref = toElementRef(rest.ref)
    asInVue(type, rest)
    if (capturesErrors && currentInstance()) guardHandlers(rest)
  }

  // DOM element or symbol (Fragment): children go in vnode.children, lists in them stay lists
  return _createVNode(type, rest, children === undefined ? [] : Array.isArray(children) ? children : [children], key ?? null)
}

export const jsxs = jsx

/**
 * The layer's element factory (``h``) — routed through {@link jsx} so a
 * component built with it gets exactly what a JSX-written one gets: the compat
 * wrapper, or the component itself when it is marked `nativeCompat`. Handing a
 * user component to core's `h()` directly skipped the wrapper, so it never
 * rendered again.
 * `key` in `props` is passed as the key, and positional `children` win over
 * `props.children`, as in Vue.
 */
export function createElement<P extends object>(
  type: ComponentFn<P>,
  props: (P & { key?: string | number | null }) | null,
  ...children: VNodeChild[]
): VNode
export function createElement(
  type: string | ComponentFn | symbol,
  props?: (Props & { key?: string | number | null }) | null,
  ...children: VNodeChild[]
): VNode
export function createElement(
  type: string | ComponentFn | symbol,
  props?: (Props & { key?: string | number | null }) | null,
  ...children: VNodeChild[]
): VNode {
  const { key, ...rest } = (props ?? {}) as Props & { key?: string | number | null }
  const merged = rest as Props & { children?: VNodeChild | VNodeChild[] }
  if (children.length > 0) merged.children = children.length === 1 ? children[0] : children

  return jsx(type, merged, key ?? null)
}

export const jsxDEV = jsx
