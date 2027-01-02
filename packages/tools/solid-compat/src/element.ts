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
import { trackVisitorChanges } from '@pyreon/runtime-dom'
import type { Spread } from './compiled'
import { ownExpression, runBody } from './owner'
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

/** What to mount for a component of the app: one that ends what its body makes, and that waits for its data on a server. */
export function toCompatComponent<P extends object>(component: ComponentFn<P>): ComponentFn<P> {
  if (isNativeCompat(component)) return component
  const known = wrapped.get(component)
  if (known) return known as unknown as ComponentFn<P>
  const run = (given: P): VNodeChild => {
    const props = _compatProps(given)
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

/** `use:model={value()}`: the directive gets the element, and a function for its value. `isLast`: after each `ref`. */
type Directive = readonly [call: ((el: Element, value: () => unknown) => void) & { isLast?: true }, value: () => unknown]

/** Takes the `ref` and the directives out of the props, in the order in which Solid calls them: the last one first. */
export function takeRefs(props: Props): unknown[] {
  const refs: unknown[] = []
  const last: unknown[] = []
  for (const name of Object.keys(props)) {
    if (name !== 'ref' && !/^_use\d/.test(name)) continue
    const given = props[name]
    delete props[name]
    if (name === 'ref') refs.unshift(given)
    else {
      const [call, value] = given as Directive
      const use = (el: Element): void => runUntracked(() => call(el, value))
      if (call.isLast) last.push(use)
      else refs.unshift(use)
    }
  }

  return [...refs, ...last]
}

/** One `ref` for all of them. Solid calls a ref with an element, never with `null` when that goes: only `end` hears of it. */
export function refOf(refs: readonly unknown[], end?: unknown): unknown {
  const all = end ? [...refs, end] : refs
  if (all.length === 1 && (end || typeof all[0] !== 'function')) return all[0]

  return elementRef<Element>(all[0], (el) => {
    for (const ref of all) {
      if (typeof ref !== 'function') {
        if (ref) (ref as { current: Element | null }).current = el
      } else if (el || ref === end) ref(el)
    }
  })
}

const asText = (value: unknown): unknown => (typeof value === 'boolean' ? String(value) : value)
const blankIsOff = (value: unknown): unknown => (isBlank(value) ? false : value)

/** In Solid each name that begins with `on` is a listener, `onclick` too. A text is none: the renderer refuses it. */
function listenersIn(props: Props): void {
  for (const name of Object.keys(props)) {
    if (!/^on[a-z]/.test(name)) continue
    // One of a live spread is a getter, and the event asks it.
    const own = Object.getOwnPropertyDescriptor(props, name) as PropertyDescriptor
    if (typeof own.value === 'string') continue
    Object.defineProperty(props, `on${name.charAt(2).toUpperCase()}${name.slice(3)}`, own)
    delete props[name]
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
  if (typeof tag === 'string' && ('ref' in props || '_use0' in props)) props.ref = refOf(takeRefs(props))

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

/** `jsx()` without the note for development. */
export function element(type: string | ComponentFn | symbol, { children, ...rest }: Given, key?: string | number | null): VNode {
  const props = rest as Props
  if (type === Suspense && isHeld()) return h(Suspense, { ...props, children: h(Awaits, { children }) } as never)
  const spread = props._spread0 as Spread | undefined
  if (key != null) props.key = key
  let made: VNode
  if (typeof type === 'function') {
    const isPlacer = (isNativeCompat(type) && !('isOfLayer' in type)) || !!spread?.isPlacer
    if (children !== undefined) props.children = isPlacer ? toPlace(children) : children
    // `h()` looks at the names. The expression around it does not follow them: the component does, by what it reads.
    made = runUntracked(() => h(toCompatComponent(type), spread ? spread.props(props, isPlacer && children === undefined) : props))
  } else {
    const content = children === undefined ? [] : Array.isArray(children) ? children.map(ownChild) : [ownChild(children)]
    made = spread && typeof type === 'string' ? spread.element(type, props, content) : h(type, elementProps(type, props), ...content)
  }
  // `key` is a prop like any other in Solid. The renderer would keep what an old description with the same key has made.
  made.key = null

  return made
}
