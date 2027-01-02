/** What the build writes into the files of an app (`solid-reads.ts` in `@pyreon/vite-plugin`), for `@pyreon/solid-compat/internal`. */
import { _child, _rp, type ComponentFn, h, makeReactiveProps, Match, type Props, Suspense, type VNode, type VNodeChild } from '@pyreon/core'
import { isNativeCompat } from '@pyreon/core/compat'
import { isRefusedName, safeDomValue } from '@pyreon/core/internal'
import { computed } from '@pyreon/reactivity'
import { _requestOwner } from '@pyreon/reactivity/internal'
import { _liveSpread } from '@pyreon/runtime-dom'
import { componentOf, elementProps, type Given, type LiveChildren, ownChild, refOf, servedBy, takeRefs, takesWhole, WHOLE } from './element'
import { derived, runAtEnd, withoutScope } from './owner'
import { createRenderEffect } from './primitives'
import { mayHaveOthers, merge, mergeProps, propsIn } from './props'
import { counted } from './reads'

// ─── Spreads ─────────────────────────────────────────────────────────────────

/** Attributes, or a function that gives them. */
type Source = Props | (() => Props)

/** One `{...source}`. It brings the code for spreads, so an app without any does not load that. */
export interface Spread {
  source: Source
  element: typeof spreadElement
  component: typeof spreadComponent
  /** On a component of Pyreon, see `_place`. */
  isPlacer?: true
}

/** What the build makes of `{...props}` and `{...props()}`: `_spread0={_spread(props)}`. */
export const _spread = (source: Source): Spread => ({ source, element: spreadElement, component: spreadComponent })

/** The same on a component of Pyreon. */
export const _placed = (source: Source): Spread => ({ ..._spread(source), isPlacer: true })

/** Pyreon knows these by their type, and reads the props from outside: they get each of their names, as it may come later. */
const NAMES = new Map<unknown, readonly string[]>([
  [Suspense, ['fallback', 'children']],
  [Match, ['when', 'keyed', 'children']],
])

/**
 * A component with a spread reads a prop when it needs it, as in Solid. It gets each as the build writes it, by name, or all as one
 * object when there may be others later. `isPlacer`: live children are a function to place on the page.
 */
function spreadComponent(type: ComponentFn, named: Props, isPlacer: boolean): VNode {
  const all = mergeProps(...sourcesOf(named)) as Props
  // What stands between the tags is ready, and counts more than the children in a spread.
  const isReady = (name: string): boolean => name === 'children' && name in named
  const liveOf = (name: string): unknown => (name === 'children' && isPlacer ? _child : _rp)(() => all[name] as VNodeChild)
  const names = NAMES.get(type)
  if (!names && mayHaveOthers(all)) {
    // One from `lazy()` gives them on as they are: what it has loaded takes them, see there.
    if (!isNativeCompat(type) || ('isOfLayer' in type && '__load' in type)) return componentOf(type, { [WHOLE]: all })
    const isInSpread = isPlacer && 'children' in all && !isReady('children')
    const props = isInSpread ? mergeProps(all, { children: liveOf('children') }) : all

    return h(takesWhole(type), { [WHOLE]: props })
  }
  const props: Props = {}
  for (const name of names ?? Object.keys(all)) {
    const own = Object.getOwnPropertyDescriptor(isReady(name) ? named : all, name)
    props[name] = !isReady(name) && (own?.get || names) ? liveOf(name) : own?.value
  }

  return componentOf(type, props)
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

const propsOf = (source: Source): Props => propsIn(typeof source === 'function' ? source() : source) as Props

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

/** Takes out what `attr:`, `bool:`, `prop:`, `on:` and `oncapture:` name, for `direct()`. */
function takeDirect(props: Props): Props | undefined {
  let taken: Props | undefined
  for (const name of Object.keys(props)) {
    if (!/^(?:attr|bool|prop|on|oncapture):./.test(name)) continue
    Object.defineProperty((taken ??= {}), name, Object.getOwnPropertyDescriptor(props, name) as PropertyDescriptor)
    delete props[name]
  }

  return taken
}

/** `prop:value` in its two parts. */
const partsOf = (name: string): [kind: string, of: string] => name.split(/:(.*)/) as [string, string]

/** What the page of a server gets for `attr:` and `bool:` in a spread. */
function servedIn(taken: Props): Props {
  const served: Props = {}
  for (const name of Object.keys(taken)) {
    const [kind, of] = partsOf(name)
    if (kind === 'attr' || kind === 'bool') served[of] = () => TEXT_OF[kind](taken[name])
  }

  return served
}

/**
 * What a spread writes to the element itself. It follows its signals. `known`: what the element has by now. A value that is the same
 * is not written again, as that would undo what somebody typed.
 */
function direct(el: Element, props: Props, known: Props): void {
  const write = (name: string, value: unknown): void => {
    const last = known[name]
    if (value === last) return
    known[name] = value
    const [kind, of] = partsOf(name)
    if (kind === 'prop') setProperty(el, of, value)
    else if (kind === 'attr' || kind === 'bool') setAttribute(el, of, TEXT_OF[kind](value))
    else {
      const isCapture = kind === 'oncapture' || undefined
      listen('remove', el, of, last as Listener, isCapture)
      listen('add', el, of, value as Listener, isCapture)
    }
  }
  for (const name of new Set([...Object.keys(known), ...Object.keys(props)])) {
    createRenderEffect(() => write(name, name in props ? props[name] : null))
  }
}

/** A prop that is `undefined` leaves the one before it, as in Solid. A spread may have other names later. */
function spreadElement(tag: string, given: Props, children: VNodeChild[]): VNode {
  const named = withGetters(given)
  const served = _requestOwner() && servedBy(named)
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
    if (served) return Object.assign(props, served, taken && servedIn(taken))
    if (taken) known ??= new WeakMap()
    // Also when none is left: a listener that is gone is taken off.
    if (!known) return props
    const ofElement = known
    const write = (el: Element): void => {
      const last = ofElement.get(el) ?? {}
      ofElement.set(el, last)
      direct(el, taken ?? {}, last)
    }
    props.ref = refOf([props.ref, write])

    return props
  }
  const made = served ? h(tag, all()) : _liveSpread(h(tag, { _spread0: all }))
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

/** What `attr:` and `bool:` write for a value, `null` for no attribute. */
const TEXT_OF = {
  attr: (value: unknown): unknown => (typeof value === 'boolean' ? String(value) : (value ?? null)),
  bool: (value: unknown): unknown => (value ? '' : null),
}

/** An attribute, also where the element has a property of that name. What the renderer refuses, a URL that runs code, is left out. */
function setAttribute(el: Element, name: string, text: unknown): void {
  const safe = isRefusedName(el, name) ? null : safeDomValue(el, name, text)
  if (process.env.NODE_ENV !== 'production' && safe === null && text !== null) {
    console.warn(`[Pyreon] The attribute "${name}" of <${el.localName}> was not written: it would run code. Use a listener, or another URL.`)
  }
  if (safe === null) el.removeAttribute(name)
  else el.setAttribute(name, safe as string)
}

/** `attr:title={name()}` and, with `isFlag`, `bool:inert={isShut()}`. */
export function _attr(name: string, isFlag?: boolean) {
  const textOf = TEXT_OF[isFlag ? 'bool' : 'attr']
  const write = (el: Element, value: () => unknown): void => createRenderEffect(() => setAttribute(el, name, textOf(value())))

  return Object.assign(write, { attribute: [name, textOf] } as const)
}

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
