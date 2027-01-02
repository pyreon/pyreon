/**
 * What `jsx()` makes in the layer for Solid. A component runs once. `@pyreon/vite-plugin` makes a function of every expression in
 * JSX that calls something or reads a member, as Solid's compiler does (`solid-reads.ts` there), so what an expression reads
 * updates the place where it stands. What arrives here is Pyreon's own form: `() => value` for an element, a branded
 * `_live(() => value)` for a prop, which the component gets as a getter.
 */
import { _child, type ComponentFn, h, type Props, Suspense, type VNode, type VNodeChild } from '@pyreon/core'
import { _compatProps, _isAppChild, _setAppComponent, blanksOff, BOOLEAN_PROP_RE, elementRef, isBlank, isNativeCompat } from '@pyreon/core/compat'
import { REACTIVE_PROP } from '@pyreon/core/internal'
import { runUntracked } from '@pyreon/reactivity'
import { _requestOwner } from '@pyreon/reactivity/internal'
import { trackVisitorChanges } from '@pyreon/runtime-dom'
import type { Spread } from './compiled'
import { ownExpression, runBody, Runs } from './owner'
import { mergeProps, splitProps } from './props'
import { Awaits, isHeld, runHeld } from './resource'
import { inBody } from './unseen'

// What a visitor typed before the page was hydrated stays. The compiler writes this call for a module with a field, and
// it does not see an app in Solid mode. Here, because every element comes by: also in a Zero app, an island and a built library.
trackVisitorChanges()

export type Content = VNodeChild | VNodeChild[]
export type Given = Props & { children?: Content }

// ─── Components ──────────────────────────────────────────────────────────────

const wrapped = new WeakMap<Function, ComponentFn>()

/** `lazy()` tells `<Suspense>` and a server through these how far it is. */
const LAZY = ['__loading', '__load', '__view'] as const

/** A component gets props that may have other names later as one object, under this name. The renderer would read each that it sees. */
export const WHOLE = '_whole'

/** All props of a component. Somebody may have added some to its description, as kinetic does with a child: they count more. */
export function wholeProps(given: Props): Props {
  const whole = given?.[WHOLE] as Props | undefined
  if (!whole) return given
  const [, added] = splitProps(given, [WHOLE])

  return Object.keys(added).length > 0 ? mergeProps(whole, added) : whole
}

/** What to mount for a component of the app: one that ends what its body makes, and that waits for its data on a server. */
export function toCompatComponent<P extends object>(component: ComponentFn<P>): ComponentFn<P> {
  if (isNativeCompat(component)) return component
  const known = wrapped.get(component)
  if (known) return known as unknown as ComponentFn<P>
  const run = (given: P): VNodeChild => {
    const props = _compatProps(wholeProps(given as Props) as P)
    const make = (): VNodeChild => component(props)
    const body = (): VNodeChild => {
      // A function among the children of the app, which `component` calls: an expression of the page, asked again for each signal.
      if (_isAppChild(component)) return make

      return process.env.NODE_ENV !== 'production' ? inBody(component, make) : make()
    }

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

/** The same component, for props that may come as one object. One of the app takes them always. */
export function takesWhole<P extends object>(type: ComponentFn<P>): ComponentFn<P> {
  if (!isNativeCompat(type)) return toCompatComponent(type)
  const made = Object.assign((given: P): VNodeChild => type(wholeProps(given as Props) as P), type)

  return Object.defineProperty(made, 'name', { value: type.name })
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

/** What `use:` names, and what the build makes of `prop:`, `attr:` and the like. */
interface Use {
  (el: Element, value: () => unknown): void
  /** `prop:`: after each `ref`. */
  isLast?: true
  /** `attr:` and `bool:`: the name of the attribute, which is there before each `ref`, and what it gets for a value. */
  attribute?: readonly [name: string, textOf: (value: unknown) => unknown]
}

/** `use:model={value()}`: the directive gets the element, and a function for its value. */
type Directive = readonly [call: Use, value: () => unknown]

const USE_RE = /^_use\d/

/** What `attr:` and `bool:` give the page of a server, by name: nobody calls a directive there. */
export function servedBy(props: Props): Props {
  const served: Props = {}
  for (const name of Object.keys(props)) {
    if (!USE_RE.test(name)) continue
    const [{ attribute }, value] = props[name] as Directive
    if (attribute) served[attribute[0]] = () => attribute[1](value())
  }

  return served
}

/** Takes the `ref` and the directives out of the props, in the order in which Solid calls them: the last one first. */
export function takeRefs(props: Props): unknown[] {
  const attributes: unknown[] = []
  const refs: unknown[] = []
  const last: unknown[] = []
  for (const name of Object.keys(props)) {
    if (name !== 'ref' && !USE_RE.test(name)) continue
    const given = props[name]
    delete props[name]
    if (name === 'ref') refs.unshift(given)
    else {
      const [call, value] = given as Directive
      const use = (el: Element): void => call(el, value)
      if (call.attribute) attributes.push(use)
      else if (call.isLast) last.push(use)
      else refs.unshift(use)
    }
  }

  return [...attributes, ...refs, ...last]
}

/**
 * One `ref` for all of them. Solid calls a ref with an element, never with `null` when that goes: only `end` hears of it. What a ref
 * or a directive makes, an effect for example, ends with the element.
 */
export function refOf(refs: readonly unknown[], end?: unknown): unknown {
  if (refs.length === 0 || (!end && refs.length === 1 && typeof refs[0] !== 'function')) return end ?? refs[0]
  // The same JSX may stand at more than one place.
  const owners: Runs[] = []

  return elementRef<Element>(refs[0], (el) => {
    const owner = el ? new Runs() : owners.pop()
    if (el) owners.push(owner as Runs)
    else owner?.end()
    for (const ref of refs) {
      if (typeof ref === 'function') {
        if (el) runUntracked(() => owner?.run(() => ref(el)))
      } else if (ref) (ref as { current: Element | null }).current = el
    }
    if (typeof end === 'function') end(el)
  })
}

const asText = (value: unknown): unknown => (typeof value === 'boolean' ? String(value) : value)
const blankIsOff = (value: unknown): unknown => (isBlank(value) ? false : value)

type Bound = [handler: (data: unknown, event: Event) => unknown, data: unknown]

/** `onClick={[select, row]}`: the handler gets the data before the event. */
export const bound =
  ([handler, data]: Bound) =>
  (event: Event): unknown =>
    handler(data, event)

const listenerOf = (value: unknown): unknown => (Array.isArray(value) ? bound(value as Bound) : value)

/** In Solid each name that begins with `on` is a listener, `onclick` too. A text is none: the renderer refuses it. */
function listenersIn(props: Props): void {
  for (const name of Object.keys(props)) {
    if (!/^on[a-z]/i.test(name)) continue
    // One of a live spread is a getter, and the event asks it.
    const { get, value } = Object.getOwnPropertyDescriptor(props, name) as PropertyDescriptor
    if (typeof value === 'string') continue
    const listener = get ? { get: () => listenerOf(get()) } : { value: listenerOf(value), writable: true }
    delete props[name]
    Object.defineProperty(props, `on${name.charAt(2).toUpperCase()}${name.slice(3)}`, { ...listener, enumerable: true, configurable: true })
  }
}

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

/** Solid writes the value of a field after its limits and its type, wherever it stands: a browser cuts it down to those it has. */
function valueLast(props: Props): void {
  const { value } = props
  delete props.value
  props.value = value
}

/** The props of an element as the renderer takes them. */
export function elementProps(tag: string | symbol, props: Props): Props {
  if (typeof tag === 'string') {
    listenersIn(props)
    solidValues(tag, props)
  }
  if ('classList' in props) joinClasses(props)
  if (tag === 'input' && 'value' in props) valueLast(props)
  if (typeof tag === 'string' && ('ref' in props || '_use0' in props)) {
    if (_requestOwner()) Object.assign(props, servedBy(props))
    props.ref = refOf(takeRefs(props))
  }

  return props
}

export const ownChild = (child: VNodeChild): VNodeChild =>
  typeof child === 'function' ? (ownExpression(child as () => VNodeChild) as VNodeChild) : child

/** What the build makes of the children of a component: `isList` when they are several, which are made together. */
export type LiveChildren = (() => VNodeChild) & { [REACTIVE_PROP]?: true; isList?: true }

/**
 * `<Rows>{items().map(…)}</Rows>`: a component of Pyreon gets the only expression between its tags in the form that Pyreon's compiler
 * gives it, a function to place on the page. As a live prop it would stay as it is now in one that reads its children once. The
 * build does it by itself for a component that is imported from Pyreon (`_place`), and here it is done for one with the mark.
 */
function toPlace(children: Given['children']): Given['children'] {
  if (typeof children !== 'function') return children
  const { [REACTIVE_PROP]: isLive, isList } = children as LiveChildren

  return isLive && !isList ? (_child(children as LiveChildren) as VNodeChild) : children
}

/** `<Suspense>` waits for its content on a server, and while its page is taken over. */
const isWaiting = (type: unknown): boolean => type === Suspense && isHeld()

export function componentOf(type: ComponentFn, props: Props): VNode {
  if (!isWaiting(type)) return h(toCompatComponent(type), props)
  const { children, ...others } = props

  return h(Suspense, { ...others, children: h(Awaits, { children }) } as never)
}

/** `jsx()` without the note for development. */
export function element(type: string | ComponentFn | symbol, { children, ...rest }: Given, key?: string | number | null): VNode {
  const props = rest as Props
  const spread = props._spread0 as Spread | undefined
  if (key != null) props.key = key
  let made: VNode
  if (typeof type === 'function') {
    const isPlacer = !isWaiting(type) && ((isNativeCompat(type) && !('isOfLayer' in type)) || !!spread?.isPlacer)
    if (children !== undefined) props.children = isPlacer ? toPlace(children) : children
    // `h()` looks at the names. The expression around it does not follow them: the component does, by what it reads.
    made = runUntracked(() => (spread ? spread.component(type, props, isPlacer) : componentOf(type, props)))
  } else {
    const content = children === undefined ? [] : Array.isArray(children) ? children.map(ownChild) : [ownChild(children)]
    made = spread && typeof type === 'string' ? spread.element(type, props, content) : h(type, elementProps(type, props), ...content)
  }
  // `key` is a prop like any other in Solid. The renderer would keep what an old description with the same key has made.
  made.key = null

  return made
}
