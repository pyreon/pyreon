/** What the build writes into the files of an app (`solid-reads.ts` in `@pyreon/vite-plugin`), for `@pyreon/solid-compat/internal`. */
import { _child, _rp, h, makeReactiveProps, type Props, type VNode, type VNodeChild } from '@pyreon/core'
import { computed } from '@pyreon/reactivity'
import { _requestOwner } from '@pyreon/reactivity/internal'
import { _liveSpread } from '@pyreon/runtime-dom'
import { elementProps, type Given, type LiveChildren, ownChild, refOf, takeRefs } from './element'
import { createRoot, derived, runAtEnd, withoutScope } from './owner'
import { createRenderEffect } from './primitives'
import { merge, mergeProps } from './props'
import { counted } from './reads'

// ─── Spreads ─────────────────────────────────────────────────────────────────

/** Attributes, or a function that gives them. */
type Source = Props | (() => Props)

/** One `{...source}`. It brings the code for spreads, so an app without any does not load that. */
export interface Spread {
  source: Source
  element: typeof spreadElement
  props: typeof spreadProps
  /** On a component of Pyreon, see `_place`. */
  isPlacer?: true
}

/** What the build makes of `{...props}` and `{...props()}`: `_spread0={_spread(props)}`. */
export const _spread = (source: Source): Spread => ({ source, element: spreadElement, props: spreadProps })

/** The same on a component of Pyreon. */
export const _placed = (source: Source): Spread => ({ ..._spread(source), isPlacer: true })

/** The props of a component. `isPlaced`: live children become a function to place on the page. */
function spreadProps(named: Props, isPlaced: boolean): Props {
  const props = mergeProps(...sourcesOf(named)) as Props
  if (!isPlaced || !Object.getOwnPropertyDescriptor(props, 'children')?.get) return props

  return mergeProps(props, { children: _child(() => props.children) })
}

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

const LISTENER_RE = /^on/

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

/**
 * `attr:title` and `bool:hidden` are attributes. What `on:`, `oncapture:` and `prop:` name is no attribute: it is taken out, for
 * `direct()`.
 */
function takeDirect(props: Props): Props | undefined {
  let taken: Props | undefined
  for (const name of Object.keys(props)) {
    const [, kind, of] = /^(attr|bool|on|oncapture|prop):(.+)/.exec(name) ?? []
    if (!kind || !of) continue
    const own = Object.getOwnPropertyDescriptor(props, name) as PropertyDescriptor
    const { get } = own
    delete props[name]
    if (kind === 'bool') Object.defineProperty(props, of, get ? { ...own, get: () => !!get() } : { ...own, value: !!own.value })
    else Object.defineProperty(kind === 'attr' ? props : (taken ??= {}), kind === 'attr' ? of : name, own)
  }

  return taken
}

/**
 * The listeners and properties of a spread, on the element itself. They follow their signals until the returned function is called.
 * `known`: what the element has by now. A value that is the same is not written again, as that would undo what somebody typed.
 */
function direct(el: Element, props: Props, known: Props): () => void {
  const write = (name: string, value: unknown): void => {
    const last = known[name]
    if (value === last) return
    known[name] = value
    const [kind, of] = name.split(/:(.*)/) as [kind: string, of: string]
    if (kind === 'prop') return setProperty(el, of, value)
    const isCapture = kind === 'oncapture' || undefined
    listen('remove', el, of, last as Listener, isCapture)
    listen('add', el, of, value as Listener, isCapture)
  }

  return createRoot((end) => {
    for (const name of new Set([...Object.keys(known), ...Object.keys(props)])) {
      createRenderEffect(() => write(name, name in props ? props[name] : null))
    }

    return end
  })
}

/** A prop that is `undefined` leaves the one before it, as in Solid. A spread may have other names later. */
function spreadElement(tag: string, given: Props, children: VNodeChild[]): VNode {
  const named = withGetters(given)
  // Called once. What the spreads have is called again when they change.
  const own = takeRefs(named)
  const sources = sourcesOf(named)
  let hasChildren = false
  let known: WeakMap<Element, Props> | undefined
  const all = (): Props => {
    const now = merge(sources.map(propsOf)) as Props
    hasChildren ||= 'children' in now
    delete now.children
    const taken = takeDirect(now)
    const props = elementProps(tag, withFunctions(now))
    if (taken) known ??= new WeakMap()
    // Also when none is left: a listener that is gone is taken off.
    if (!known) return props
    const ofElement = known
    const ends: (() => void)[] = []
    props.ref = refOf([props.ref], (el: Element | null) => {
      if (el) {
        const last = ofElement.get(el) ?? {}
        ofElement.set(el, last)
        ends.push(direct(el, taken ?? {}, last))
      } else ends.pop()?.()
    })

    return props
  }
  const made = _requestOwner() ? h(tag, all()) : _liveSpread(h(tag, { _spread0: all }))
  if (own.length > 0) made.props.ref = refOf(own, made.props.ref)
  // Children between the tags count, and not those of a spread. The spread may change without them.
  made.children = children.length > 0 || !hasChildren ? children : [ownChild(derived(() => childrenIn(sources)) as VNodeChild)]

  return made
}

// ─── Expressions, listeners and children ─────────────────────────────────────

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

function listen(how: 'add' | 'remove', el: Element, type: string, listener: Listener, isCapture?: boolean): void {
  // pyreon-lint-disable-next-line pyreon/no-raw-addeventlistener -- it goes with its element, as in Solid
  if (listener) el[`${how}EventListener`](type, listener, isCapture ?? (typeof listener === 'object' && listener))
}

/** `on:click={fn}`: a listener of the element itself. `oncapture:` gets the event on its way down. */
export const _on =
  (type: string, isCapture?: boolean) =>
  (el: Element, given: () => Listener): void =>
    listen('add', el, type, given(), isCapture)

/** `onClick={[select, row]}`: the handler gets the data before the event. */
export const _bound =
  ([handler, data]: [handler: (data: unknown, event: Event) => unknown, data: unknown]) =>
  (event: Event): unknown =>
    handler(data, event)

/** A field without a value is empty: a browser would write the word `undefined` into it. */
function setProperty(el: Element, name: string, value: unknown): void {
  const isField = (name === 'value' || name === 'defaultValue') && /^(?:INPUT|TEXTAREA)$/.test(el.nodeName)
  Object.assign(el, { [name]: isField ? (value ?? '') : value })
}

/** `prop:value={text()}`: a property, also where the renderer would write an attribute. */
export const _prop = (name: string) =>
  Object.assign((el: Element, value: () => unknown): void => createRenderEffect(() => setProperty(el, name, value())), { isLast: true } as const)

/** The children of a component that are made when it asks for them, as one list. */
export const _kids = (make: () => VNode): LiveChildren => Object.assign(_rp(() => make().children), { isList: true } as const)
