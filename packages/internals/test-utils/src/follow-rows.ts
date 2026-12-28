/**
 * Does a component follow a prop? It does when the page whose value changed
 * after it was shown looks like a page mounted with the new value.
 *
 * One entry per prop, typed by the props of the component: a new prop is a type
 * error in the sweep until somebody says how it behaves.
 */
import { _rp, h } from '@pyreon/core'
import type { ComponentFn } from '@pyreon/core'
import { batch, signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'

/** Where two pages part, with a little of what is before it. */
function apart(page: string, wanted: string): string {
  let at = 0
  while (page[at] === wanted[at]) at++
  const from = Math.max(0, at - 60)

  return `the page shows …${page.slice(from, at + 80)}… and a new one …${wanted.slice(from, at + 80)}…`
}

/** Two values that look different on the page. `required`: the prop is never `undefined`. */
export interface FollowCase<T> {
  from: T
  to: T
  required?: true
}

/** Why the prop is not compared: read once (and the docs say so), or nothing on the page depends on it. */
export interface NotCompared {
  skip: string
}

export type FollowCases<P> = { [K in keyof P as string extends K ? never : K]-?: FollowCase<P[K]> | NotCompared }

export interface SweepOptions<P> {
  /** The other props, made anew for every page: a page must not see the state of the one before it. */
  props?: () => Partial<P>
  /** Puts `page` where it can work (a provider), and may return what ends the page's state. */
  around?: (page: () => unknown) => unknown
  /** Something to do on every page before it is read, for example to open a dialog. */
  act?: () => unknown
  /** Parts of the page that are the user's state and not the prop's: they stay when the prop changes. */
  ignore?: RegExp
}

/**
 * What `value` looks like as a prop: from compiled JSX (`x={value()}`), with
 * `h()` and a getter, or as the compiler writes children (`<X>{value()}</X>`).
 */
export type PropForm = 'compiled' | 'getter' | 'accessor'

const IDS = /^(id|for|aria-(labelledby|describedby|controls|activedescendant|owns))$/

/** The page as text: attributes in one order, no comments, numbers in ids left out. */
function look(node: Node): string {
  if (node.nodeType === 3) return node.nodeValue ?? ''
  if (!(node instanceof Element) || node.localName === 'style') return ''
  const attributes = [...node.attributes].map((a) => ` ${a.name}="${IDS.test(a.name) ? a.value.replace(/\d+/g, '#') : a.value}"`).toSorted()
  const { value, checked, disabled } = node as HTMLInputElement
  const state = 'value' in node ? ` .value=${String(value)} .checked=${String(checked)} .disabled=${String(disabled)}` : ''

  return `<${node.localName}${attributes.join('')}${state}>${[...node.childNodes].map(look).join('')}</${node.localName}>`
}

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** Shows the component, runs `steps` one after another, and gives the look of the page after each. */
async function looks<P>(component: ComponentFn<never>, own: object, options: SweepOptions<P>, steps: (() => void)[]): Promise<string[]> {
  const host = document.body.appendChild(document.createElement('div'))
  const props = Object.defineProperties({ ...options.props?.() }, Object.getOwnPropertyDescriptors(own))
  const page = () => h(component as ComponentFn, props)
  const around = () => (options.around ? options.around(page) : page()) as never
  const unmount = mount(h(around, null), host)
  const seen: string[] = []
  try {
    await options.act?.()
    for (const step of steps) {
      step()
      await settled()
      seen.push(options.ignore ? look(document.body).replace(options.ignore, '') : look(document.body))
    }
  } finally {
    unmount()
    host.remove()
  }

  return seen
}

/**
 * The first change after which the page is not the one a fresh mount shows, or
 * `undefined` when the component follows. Goes to the other value, to
 * `undefined`, back, and twice in one batch.
 */
async function whereItStops<P extends object, K extends keyof P & string>(
  component: ComponentFn<P>,
  prop: K,
  { from, to, required }: FollowCase<P[K]>,
  form: PropForm,
  options: SweepOptions<P> = {},
): Promise<string | undefined> {
  const value = signal<unknown>(from)
  const read = () => value()
  const own = form === 'getter' ? Object.defineProperty({}, prop, { get: read, enumerable: true, configurable: true }) : { [prop]: form === 'compiled' ? _rp(read) : read }
  const missing = required ? to : undefined
  const changes: [string, unknown, () => void][] = [
    ['at first', from, () => {}],
    ['another value', to, () => value.set(to)],
    ['undefined', missing, () => value.set(missing)],
    ['back again', from, () => value.set(from)],
    ['there and back in one batch', from, () => batch(() => { value.set(to); value.set(from) })],
    ['twice in one batch', to, () => batch(() => { value.set(missing); value.set(to) })],
  ]
  const seen = await looks(component as ComponentFn<never>, own, options, changes.map(([, , change]) => change))
  const fresh = new Map<unknown, string>()
  for (const [index, [what, now]] of changes.entries()) {
    if (!fresh.has(now)) fresh.set(now, (await looks(component as ComponentFn<never>, { [prop]: now }, options, [() => {}]))[0]!)
    const [page, wanted] = [seen[index]!, fresh.get(now)!]
    if (page !== wanted) return `${what}: ${apart(page, wanted)}`
  }
  if (fresh.get(from) === fresh.get(to)) return `"from" and "to" look the same, so this says nothing: ${fresh.get(from)?.slice(0, 300)}`

  return undefined
}

/** The rows for `it.each`: every compared prop, in every form that JSX and `h()` give it. Children are always an accessor. */
export function followRows<P>(cases: FollowCases<P>): [string, PropForm, FollowCase<never>][] {
  return Object.entries(cases as Record<string, FollowCase<never> | NotCompared>).flatMap(([prop, one]) =>
    'skip' in one ? [] : (prop === 'children' ? (['accessor'] as const) : (['compiled', 'getter'] as const)).map((form): [string, PropForm, FollowCase<never>] => [prop, form, one]),
  )
}

/** Throws, and says where the pages part, when `component` does not follow `prop`. */
export async function expectFollows<P extends object, K extends keyof P & string>(
  component: ComponentFn<P>,
  prop: K,
  one: FollowCase<P[K]>,
  form: PropForm,
  options: SweepOptions<P> = {},
): Promise<void> {
  const stops = await whereItStops(component, prop, one, form, options)
  if (stops !== undefined) throw new Error(`[Pyreon] "${prop}" is not followed, ${stops}`)
}
