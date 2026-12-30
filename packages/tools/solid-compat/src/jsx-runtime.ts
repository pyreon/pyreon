/**
 * The JSX runtime of the layer for Solid.
 *
 * A component runs once. `@pyreon/vite-plugin` makes a function of every expression in JSX that calls something or reads a
 * member, as Solid's compiler does (`solid-reads.ts` there), so what an expression reads updates the place where it stands. What
 * arrives here is Pyreon's own form: `() => value` for an element, a branded `_live(() => value)` for a prop, which the
 * component gets as a getter.
 */
import { _rp, type ComponentFn, Fragment, h, makeReactiveProps, type Props, Suspense, type VNode, type VNodeChild } from '@pyreon/core'
import { _compatProps, _setAppComponent, blanksOff, BOOLEAN_PROP_RE, elementRef, isBlank, isNativeCompat } from '@pyreon/core/compat'
import { computed, runUntracked } from '@pyreon/reactivity'
import { _requestOwner } from '@pyreon/reactivity/internal'
import { _liveSpread, trackVisitorChanges } from '@pyreon/runtime-dom'
import { derived, ownExpression, runAtEnd, runBody, withoutScope } from './owner'
import { createRenderEffect } from './primitives'
import { merge, mergeProps } from './props'
import { counted } from './reads'
import { Awaits, isHeld, runHeld } from './resource'
import { inBody, noteJsx } from './unseen'

export { Fragment }
export type { TagJSX as JSX } from './jsx-types'

// What a visitor typed before the page was hydrated stays. The compiler writes this call for a module with a field, and
// it does not see an app in Solid mode. Here, because every element comes by: also in a Zero app, an island and a built library.
trackVisitorChanges()

type Content = VNodeChild | VNodeChild[]
export type Given = Props & { children?: Content }

// ─── Components ──────────────────────────────────────────────────────────────

const wrapped = new WeakMap<Function, ComponentFn>()

/** `lazy()` tells `<Suspense>` and a server through these how far it is. */
const LAZY = ['__loading', '__load', '__view'] as const

/** What to mount for a component of the app: one that ends what its body makes, and that waits for its data on a server. */
export function toCompatComponent<P extends object>(component: ComponentFn<P>): ComponentFn<P> {
  if (isNativeCompat(component)) return component
  const known = wrapped.get(component)
  if (known) return known as unknown as ComponentFn<P>
  const run = (given: P): VNodeChild => {
    const props = _compatProps(given)
    const body = (): VNodeChild =>
      process.env.NODE_ENV !== 'production' ? inBody(component, () => component(props)) : component(props)

    return ownChild(runBody(isHeld() ? () => runHeld(body) : body))
  }
  Object.defineProperty(run, 'name', { value: component.name })
  for (const key of LAZY) {
    if (key in component) Object.assign(run, { [key]: (component as unknown as Record<string, unknown>)[key] })
  }
  const made = run as unknown as ComponentFn
  wrapped.set(component, made)
  // One that comes back (a `lazy()` given to a route) is not wrapped again.
  wrapped.set(run, made)

  return run as ComponentFn<P>
}

// The framework asks here for the components it mounts itself: pages, `lazy()`, slots.
_setAppComponent('solid', toCompatComponent)

// ─── Elements ────────────────────────────────────────────────────────────────

const read = (value: unknown): unknown => (typeof value === 'function' ? (value as () => unknown)() : value)

/** Solid's `classList` adds its names to `class`. */
function joinClasses(props: Props): void {
  const { class: own, classList } = props
  const names = (): unknown[] => [read(own), read(classList)]
  props.class = typeof own === 'function' || typeof classList === 'function' ? names : names()
  delete props.classList
}

/** `use:model={value()}`: the directive gets the element, and a function for its value. */
type Directive = readonly [call: (el: Element, value: () => unknown) => void, value: () => unknown]

/** Solid calls a ref with an element, never with `null` when that goes. */
function refOf(ref: unknown, directives: Directive[]): unknown {
  const isCall = typeof ref === 'function'
  if (!isCall && directives.length === 0) return ref

  return elementRef<Element>(ref, (el) => {
    if (!el) return
    for (const [call, value] of directives) runUntracked(() => call(el, value))
    if (isCall) (ref as (el: Element) => void)(el)
  })
}

const asText = (value: unknown): unknown => (typeof value === 'boolean' ? String(value) : value)
const blankIsOff = (value: unknown): unknown => (isBlank(value) ? false : value)

/**
 * An empty text in a boolean attribute is off, as an expression is in Solid. A `data-` attribute says `true` or `false`, and is
 * never left out for it.
 */
function solidValues(tag: string, props: Props): void {
  blanksOff(tag, props, /^(?:allowFullS|auto[FP]|itemScope)/)
  for (const name in props) {
    const value = props[name]
    const change = name.startsWith('data-') ? asText : typeof value === 'function' && !tag.includes('-') && BOOLEAN_PROP_RE.test(name) ? blankIsOff : undefined
    if (change) props[name] = typeof value === 'function' ? () => change(value()) : change(value)
  }
}

/** The props of an element as the renderer takes them. */
function elementProps(tag: string | symbol, props: Props): Props {
  if (typeof tag === 'string') solidValues(tag, props)
  if ('classList' in props) joinClasses(props)
  const directives: Directive[] = []
  for (let at = 0; `_use${at}` in props; at++) {
    directives.push(props[`_use${at}`] as Directive)
    delete props[`_use${at}`]
  }
  if (typeof tag === 'string' && ('ref' in props || directives.length > 0)) props.ref = refOf(props.ref, directives)

  return props
}

// ─── Spreads ─────────────────────────────────────────────────────────────────

/** Attributes, or a function that gives them. */
type Source = Props | (() => Props)

/** One `{...source}`. It brings the code for spreads, so an app without any does not load that. */
interface Spread {
  source: Source
  element: typeof spreadElement
  props: (props: Props) => Props
}

/** What the build makes of `{...props}` and `{...props()}`: `_spread0={_spread(props)}`. */
export const _spread = (source: Source): Spread => ({ source, element: spreadElement, props: (props) => mergeProps(...sourcesOf(props)) as Props })

/** The attributes in the order they are written: objects for the named ones and for `{...props}`, a function for `{...props()}`. */
function sourcesOf(props: Props): Source[] {
  const sources: { spread?: Source; named: Props }[] = []
  for (const name of Object.keys(props)) {
    const value = props[name]
    const last = sources.at(-1)
    if (name.startsWith('_spread')) sources.push({ spread: (value as Spread).source, named: {} })
    else if (last && !('spread' in last)) last.named[name] = value
    else sources.push({ named: { [name]: value } })
  }

  return sources.map((source) => ('spread' in source ? (source.spread as Source) : makeReactiveProps(source.named)))
}

const propsOf = (source: Source): Props => (typeof source === 'function' ? source() : source) ?? {}

/** The children in the last source that has some. */
function childrenIn(sources: Source[]): VNodeChild {
  for (const source of sources.toReversed()) {
    const { children } = propsOf(source) as Given
    if (children !== undefined) return children as VNodeChild
  }

  return undefined
}

const LISTENER_RE = /^on[A-Z:]/

/** An attribute that is written by name becomes a getter, as the live props in a spread are. */
function withGetters(props: Props): Props {
  const made: Props = {}
  for (const name of Object.keys(props)) {
    const value = props[name]
    const isLive = typeof value === 'function' && name !== 'ref' && !LISTENER_RE.test(name)
    made[name] = isLive ? _live(() => value()) : value
  }

  return made
}

/**
 * A getter becomes what an element takes for a live attribute, a function. A listener stays one: the event asks it for the
 * listener of now.
 */
function withFunctions(props: Props): Props {
  for (const name of Object.keys(props)) {
    const get = Object.getOwnPropertyDescriptor(props, name)?.get
    if (!get || LISTENER_RE.test(name)) continue
    const value: unknown = name === 'ref' || name === 'key' ? get() : get
    Object.defineProperty(props, name, { value, writable: true, enumerable: true, configurable: true })
  }

  return props
}

/** A prop that is `undefined` leaves the one before it, as in Solid. A spread may have other names later. */
function spreadElement(tag: string, props: Props, children: VNodeChild[]): VNode {
  const sources = sourcesOf(withGetters(props))
  let hasChildren = false
  const all = (): Props => {
    const now = merge(sources.map(propsOf)) as Props
    hasChildren ||= 'children' in now
    delete now.children

    return elementProps(tag, withFunctions(now))
  }
  const made = _requestOwner() ? h(tag, all()) : _liveSpread(h(tag, { _spread0: all }))
  // Children between the tags count, and not those of a spread. The spread may change without them.
  made.children = children.length > 0 || !hasChildren ? children : [ownChild(derived(() => childrenIn(sources)) as VNodeChild)]

  return made
}

// ─── jsx() ───────────────────────────────────────────────────────────────────

/**
 * A component with typed props takes exactly those props, as `h()` does: a `ComponentFn` overload alone rejected every
 * component whose props have a required field (`Show`'s `when`, `ErrorBoundary`'s `fallback`).
 */
export function jsx<P extends object>(
  type: ComponentFn<P>,
  props: P & { children?: Content },
  key?: string | number | null,
): VNode
export function jsx(type: string | ComponentFn | symbol, props: Given, key?: string | number | null): VNode
export function jsx(type: string | ComponentFn | symbol, props: Given, key?: string | number | null): VNode {
  if (process.env.NODE_ENV !== 'production') noteJsx(undefined)

  return element(type, props, key)
}

const ownChild = (child: VNodeChild): VNodeChild =>
  typeof child === 'function' ? (ownExpression(child as () => VNodeChild) as VNodeChild) : child

/** `jsx()` without the note for development. */
export function element(type: string | ComponentFn | symbol, { children, ...rest }: Given, key?: string | number | null): VNode {
  const props = rest as Props
  const spread = props._spread0 as Spread | undefined
  if (typeof type === 'function') {
    if (type === Suspense && isHeld()) return h(Suspense, { ...props, children: h(Awaits, { children }) } as never)
    if (children !== undefined) props.children = children
    if (key != null) props.key = key
    const made = h(toCompatComponent(type), spread ? spread.props(props) : props)
    // A prop like any other in Solid. The renderer would keep an old component for it.
    made.key = null

    return made
  }
  const content = children === undefined ? [] : Array.isArray(children) ? children.map(ownChild) : [ownChild(children)]
  if (spread && typeof type === 'string') return spread.element(type, props, content)

  return h(type, elementProps(type, props), ...content)
}

export const jsxs = jsx

// ─── What the build writes ───────────────────────────────────────────────────

/** A prop that is live: the component gets it as a getter. */
export const _live = _rp

/**
 * `a() ? <A /> : <B />`: the test is remembered, and the content is made again only when its answer is another one. A test
 * inside another counts only while that one leads to it: `user() ? user().isAdmin ? … : … : …` does not ask nobody for a role.
 */
export function _cond(content: (test: (at: number, fn: () => unknown) => unknown) => unknown): () => unknown {
  if (_requestOwner()) return () => content(counted((_at, fn) => fn()))
  const tests: (() => unknown)[] = []
  let isReached: (() => boolean) | undefined
  const test = counted((at: number, fn: () => unknown): unknown => {
    let answer = tests[at]
    if (!answer) {
      const isAsked = isReached
      const made = withoutScope(() => computed(() => (isAsked && !isAsked() ? undefined : fn()), { equals: Object.is }))
      ends.push(() => made.dispose())
      answer = tests[at] = made
    }
    const value = answer()
    const known = answer
    isReached = () => known() === value

    return value
  })
  const ends: (() => void)[] = []
  runAtEnd(() => {
    for (const end of ends) end()
  })

  return () => {
    isReached = undefined

    return content(test)
  }
}

type Listener = (EventListener | (EventListenerObject & AddEventListenerOptions)) | null | undefined

/** `on:click={fn}`: a listener of the element itself. `oncapture:` gets the event on its way down. */
export const _on =
  (type: string, isCapture?: boolean) =>
  (el: Element, given: () => Listener): void => {
    const listener = given()
    // pyreon-lint-disable-next-line pyreon/no-raw-addeventlistener -- it goes with its element, as in Solid
    if (listener) el.addEventListener(type, listener, isCapture ?? (typeof listener === 'object' && listener))
  }

/** `onClick={[select, row]}`: the handler gets the data before the event. */
export const _bound =
  ([handler, data]: [handler: (data: unknown, event: Event) => unknown, data: unknown]) =>
  (event: Event): unknown =>
    handler(data, event)

/** `prop:value={text()}`: a property, also where the renderer would write an attribute. */
export const _prop =
  (name: string) =>
  (el: Element, value: () => unknown): void =>
    createRenderEffect(() => void Object.assign(el, { [name]: value() }))

/** The children of a component that are made when it asks for them, as one list. */
export const _kids = (make: () => VNode): (() => VNodeChild[]) => _rp(() => make().children)
