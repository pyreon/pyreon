// What every web primitive has in common: `draw` makes the element, with the attributes that go through to it (`data-*`,
// `aria-*`, `id`, `role`, `class`), the shared accessibility props under their ARIA names, and the style.
//
// A prop that reads a signal is a GETTER, and a component runs once: a value that is read here is the value forever. So an
// attribute whose prop can change is given to `h()` as an accessor. The others are given as values, and cost no effect.
//
// On iOS and Android `native-plugin/attributes.ts` gives `aria-label`, `aria-hidden` and `role` their native names, and warns
// about any other `aria-*`. `data-*` (but for `data-testid`), `id` and `class` do nothing there.

import { h } from '@pyreon/core'
import type { VNode, VNodeChild } from '@pyreon/core'
import { computed, isServer, runUntracked, signal, type Signal } from '@pyreon/reactivity'
import type { StyleObject, StyleValue, TransformProps } from '../types/shared'

type Attributes = Record<string, unknown>
type Styles = Record<string, string>

/** Whether a prop can still change. */
export const isLive = (props: object, name: string): boolean => !!Object.getOwnPropertyDescriptor(props, name)?.get

/** A value that may be given as an accessor. */
export const valueOf = <T,>(value: T | (() => T)): T => (typeof value === 'function' ? (value as () => T)() : value)

/**
 * What `make` makes of the prop `name`: an accessor when that prop can still change, else the value. An attribute made of
 * two props binds the second one inside: `bind('kind', (kind) => (isDate(kind) ? bind('min') : undefined))`.
 */
export type Bind<Props> = <Name extends keyof Props & string>(name: Name, make?: (value: Props[Name]) => unknown) => unknown

export function binderOf<Props extends object>(props: Props): Bind<Props> {
  return (name, make = (value) => value) => {
    const read = (): unknown => make(props[name])

    return isLive(props, name) ? () => valueOf(read()) : read()
  }
}

/** A prop that holds content: an accessor when it can change. */
export const contentOf = (props: object, name: string): VNodeChild => {
  const read = (): VNodeChild => (props as Record<string, VNodeChild>)[name]

  return isLive(props, name) ? read : read()
}

/**
 * For a prop that decides WHICH element is drawn. A change of `read` draws a new one; any other change keeps the element,
 * its focus and what is in it.
 */
export function drawPer<T>(props: object, name: string, read: () => T, element: (value: T) => VNode): VNodeChild {
  if (!isLive(props, name)) return element(read())
  const value = computed(read)

  return () => {
    const now = value()

    return runUntracked(() => element(now))
  }
}

/** `accessibilityRole` → the ARIA `role`, 1:1 with the iOS trait and the Compose Role. */
const ARIA_ROLE: Record<string, string> = {
  button: 'button',
  image: 'img',
  header: 'heading',
}

/** The attributes that go through to the element. `style` is not one of them: see `styleOf`. */
export function passthrough(props: Attributes): Attributes {
  const out: Attributes = {}
  const bind = binderOf(props)
  for (const name in props) {
    if (name.startsWith('data-') || name.startsWith('aria-') || name === 'id' || name === 'role' || name === 'class') out[name] = bind(name)
  }
  // A raw `aria-*` or `role` is the explicit web spelling, so it wins as long as it has a value.
  const shared = (name: string, from: string, convert: (value: unknown) => string | undefined): void => {
    const raw = out[name]
    const read = (): unknown => valueOf(raw) ?? convert(props[from])
    if (from in props) out[name] = isLive(props, from) || typeof raw === 'function' ? read : read()
  }
  shared('aria-label', 'accessibilityLabel', (label) => (typeof label === 'string' ? label : undefined))
  // The STRING "true": a present `aria-hidden=""` is ignored by assistive tech. An absent one means "not hidden".
  shared('aria-hidden', 'accessibilityHidden', (hidden) => (hidden === true ? 'true' : undefined))
  shared('role', 'accessibilityRole', (role) => ARIA_ROLE[role as string])

  return out
}

/** The class of a primitive that brings a stylesheet, then the app's own: `bind('class', classAfter('pyreon-tabs'))`. */
export const classAfter = (own: string) => (app: string | undefined): string => (app === undefined ? own : `${own} ${app}`)

interface Drawing<Props> {
  /** The style of the primitive itself. The app's `style` is merged after it. */
  style?: () => Styles
  /** What wins over the app's `style`: the state of an animation. */
  over?: () => Styles
  /** Its own attributes, which win over the ones that go through. `through` holds those. */
  attrs?: (bind: Bind<Props>, through: Attributes) => Attributes
}

/** The element of a primitive. */
export function draw<Props extends object>(tag: string, props: Props, { style = () => ({}), over, attrs }: Drawing<Props> = {}, ...children: VNodeChild[]): VNode {
  const through = passthrough(props as Attributes)
  // Any prop, not a list of the ones the style is made of: it would go stale. The children bind themselves.
  const live = Object.keys(props).some((name) => name !== 'children' && isLive(props, name))

  // door: `tag` is a tag name
  return h(tag, { ...through, style: styleOf(props, live, style, over), ...attrs?.(binderOf(props), through) }, ...children)
}

/** The consumer `style` and the transform props. */
interface StyleSourceProps extends TransformProps {
  style?: string | StyleObject | null | undefined
}

/**
 * Whether the window is in the REGULAR size class: at least 600 CSS px wide,
 * the boundary `useSizeClass` and the native lowerings use. Reactive, so a
 * style holding a responsive pair re-resolves when the window crosses it.
 *
 * One `matchMedia` listener for the page's lifetime, created on first use and
 * never per element (registration is idempotent; nothing to evict). Without a
 * `window` (SSR) the class is compact, the first entry of the pair.
 */
let regularWidth:
  | { readonly value: Signal<boolean>; readonly query: MediaQueryList; readonly onChange: (e: MediaQueryListEvent) => void }
  | undefined

function isRegularWidth(): boolean {
  if (isServer || typeof window.matchMedia !== 'function') return false
  if (regularWidth === undefined) {
    const query = window.matchMedia('(min-width: 600px)')
    const value = signal(query.matches)
    const onChange = (e: MediaQueryListEvent): void => value.set(e.matches)
    // pyreon-lint-disable-next-line pyreon/no-raw-addeventlistener -- one listener for the page's lifetime, shared by every element; no component owns it, so there is no unmount to clean up on. `_resetRegularWidth` removes it.
    query.addEventListener('change', onChange)
    regularWidth = { value, query, onChange }
  }

  return regularWidth.value()
}

/** Test-only: remove the size-class listener so the next read builds one against the current window. */
export function _resetRegularWidth(): void {
  regularWidth?.query.removeEventListener('change', regularWidth.onChange)
  regularWidth = undefined
}

function hasResponsive(style: string | StyleObject): style is StyleObject {
  return typeof style === 'object' && Object.values(style).some(Array.isArray)
}

/**
 * Resolve every `[compact, regular]` pair for the current size class. Any
 * other array length has no lossless mapping onto two size classes — the
 * native targets drop it with a warning — so it is dropped here too, rather
 * than reaching the DOM as the invalid CSS `8,16,24`.
 */
function resolveResponsive(style: StyleObject): Record<string, string> {
  const out: Record<string, string> = {}
  let regular: boolean | undefined
  for (const [key, value] of Object.entries(style) as [string, StyleValue][]) {
    if (!Array.isArray(value)) {
      out[key] = value as string
      continue
    }
    if (value.length !== 2) {
      if (process.env.NODE_ENV !== 'production') {
        // oxlint-disable-next-line no-console
        console.warn(
          `[Pyreon] style.${key} is a ${value.length}-element responsive array. Primitives resolve a TWO-element \`[compact, regular]\` pair at the 600px size-class boundary (the one iOS and Android have); a longer array is dropped on every target. Use two values, or branch on \`useSizeClass()\`.`,
        )
      }
      continue
    }
    regular ??= isRegularWidth()
    out[key] = (regular ? value[1] : value[0]) as string
  }

  return out
}

/**
 * The CSS `transform` for the {@link TransformProps}, or an empty string when
 * none is set. Order matches the native lowerings: CSS applies the list right to
 * left, so `translate() scale() rotate()` rotates, then scales, then
 * translates — a translation is not multiplied by the scale.
 */
export function transformCss(props: TransformProps): string {
  const tx = props.translateX
  const ty = props.translateY
  const s = props.scale
  const r = props.rotate
  const parts: string[] = []
  if (tx !== undefined || ty !== undefined) parts.push(`translate(${tx ?? 0}px, ${ty ?? 0}px)`)
  if (s !== undefined) parts.push(`scale(${s})`)
  if (r !== undefined) parts.push(`rotate(${r}deg)`)

  return parts.join(' ')
}

const textOf = (style: string | Styles): string =>
  typeof style === 'string'
    ? style
    : Object.entries(style)
        .map(([name, value]) => `${name}: ${value}`)
        .join('; ')

/** Two styles as one; the second wins. A string is appended to what is before it. */
const join = (first: string | Styles, second: string | Styles): string | Styles =>
  typeof first === 'string' || typeof second === 'string' ? [textOf(first), textOf(second)].filter(Boolean).join('; ') : { ...first, ...second }

/**
 * The `style` of a primitive, each part winning over the one before: its own, the app's `style`, the transform props, and
 * `over`, the state of an animation. An accessor when it is `live`.
 */
export function styleOf(props: StyleSourceProps, live: boolean, own: () => Styles, over: () => Styles = () => ({})): string | Styles | (() => string | Styles) {
  const written = (): string | StyleObject => props.style ?? {}
  const read = (): string | Styles => {
    const style = written()
    const transform = transformCss(props)
    const app = hasResponsive(style) ? resolveResponsive(style) : (style as string | Styles)

    return [app, transform ? { transform } : {}, over()].reduce(join, own())
  }

  // A `[compact, regular]` pair follows the width of the window, also when no prop can change.
  return live || hasResponsive(written()) ? read : read()
}
