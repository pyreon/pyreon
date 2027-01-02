/**
 * Does a component follow its props? It does when a page whose value changed after
 * it was shown looks exactly like a page that was mounted with the new value.
 *
 * `follows` mounts a component with a signal behind one prop, changes the signal,
 * and compares the page with a fresh mount after every step. It does so for both
 * ways to write the prop: JSX through the real compiler, and `h()` with a getter.
 *
 * Give it one sample for each prop as `Samples<Props>`: a new prop without a sample
 * is then a type error, so the sweep covers it from its first day.
 */
import { transformJSX } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import { h } from '@pyreon/core'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import * as dom from '@pyreon/runtime-dom'
import { transformSync } from 'esbuild'

export interface Sample {
  /** Two values that give two different pages. */
  values: readonly [unknown, unknown]
  /** Props the prop needs to have an effect, e.g. `columns` for `size`. */
  with?: Record<string, unknown>
  /** Something to do on the page before it is read: a click, a scroll. What it returns is compared too. */
  probe?: (root: HTMLElement) => unknown
  /** `false`: the component needs this prop, so it is not tested without it. */
  optional?: false
}

/**
 * A prop that is read once, when the component is made: after a change the whole page still shows the first value. A part
 * that follows beside a part that does not would show two things at once.
 */
export interface ReadOnce extends Pick<Sample, 'with' | 'probe'> {
  once: readonly [unknown, unknown]
}

/** A sample for every prop, or the reason why the prop has none. */
export type Samples<Props> = { [Name in keyof Props]-?: Sample | Sample['values'] | ReadOnce | string }

export interface Finding {
  prop: string
  written: 'JSX' | 'h()'
  /** The change after which the page was not like a fresh one, or `no effect`: the sample proves nothing. */
  step: string
  page: string
  fresh: string
}

const RUNTIME: Record<string, unknown> = { ...reactivity, ...dom, ...core }
type Write = (component: ComponentFn, fixed: Record<string, unknown>, prop: string, value: () => unknown) => VNodeChild
/** The pages of one sweep, which mounts each of them several times. */
const compiled = new Map<string, (...scope: unknown[]) => VNodeChild>()

/** `<Comp fixed={…} prop={value()} />`, compiled as an app's file is. */
const asJsx: Write = (component, fixed, prop, value) => {
  const names = Object.keys(fixed).filter((name) => name !== 'children' && name !== prop)
  const attributes = [...names.map((name) => `${name}={fixed['${name}']}`), ...(prop === 'children' ? [] : [`${prop}={value()}`])]
  const content = prop === 'children' ? '{value()}' : 'children' in fixed ? '{fixed.children}' : ''
  const source = `const App = () => <Comp ${attributes.join(' ')}>${content}</Comp>`
  let app = compiled.get(source)
  if (!app) {
    const code = transformJSX(source, 'follows.tsx').code.replace(/^import\s.*$/gm, '')
    const { code: body } = transformSync(code, { loader: 'tsx', jsx: 'transform', jsxFactory: 'h', jsxFragment: 'Fragment' })
    app = new Function('Comp', 'fixed', 'value', ...Object.keys(RUNTIME), `${body}\nreturn App()`) as (...scope: unknown[]) => VNodeChild
    compiled.set(source, app)
  }

  return app(component, fixed, value, ...Object.values(RUNTIME))
}

/** `h(Comp, { get prop() { return value() } })`. A child is written as a function. */
const asCall: Write = (component, { children, ...fixed }, prop, value) => {
  if (prop === 'children') return h(component, fixed, value as VNodeChild)
  Object.defineProperty(fixed, prop, { get: value, enumerable: true, configurable: true })

  return h(component, fixed, children as VNodeChild)
}

/** Of a form field the state counts. Its attribute is only the state it started with, on a plain `<input>` too. */
const STARTS_WITH = new Set(['INPUT value', 'INPUT checked', 'TEXTAREA value', 'OPTION selected', 'VIDEO muted', 'AUDIO muted'])
const orderless = (css: string): string => css.split(/;\s*/).filter(Boolean).sort().join('; ')

const isDigit = (char: string | undefined): boolean => char !== undefined && char >= '0' && char <= '9'

/** Where the id in this word ends, which counts up from mount to mount: after its last number, as in `pyreon-tab-12-title`. 0 without one. */
function endOfId(word: string, start: number): number {
  for (let end = word.length; end > start; end--) {
    if (isDigit(word[end - 1]) && (end === word.length || word[end] === '-')) return end
  }

  return 0
}

/** `value` with `rename` for each id that Pyreon counts up. */
const renameIds = (value: string, rename: (id: string) => string): string =>
  value.replace(/[a-z0-9-]+/g, (word) => {
    const start = `-${word}`.indexOf('-pyreon-')
    const end = start < 0 ? 0 : endOfId(word, start)

    return end === 0 ? word : word.slice(0, start) + rename(word.slice(start, end)) + word.slice(end)
  })

/**
 * The page as text: elements, attributes, state of form fields and text, without what may differ from mount to mount.
 * Of an element that `closed` matches only its tag is written.
 */
export function pageOf(root: ParentNode, closed?: string): string {
  const ids = new Map<string, string>()
  const plain = (value: string): string => renameIds(value, (id) => ids.get(id) ?? ids.set(id, `#${ids.size}`).get(id)!)
  const lines: string[] = []
  const walk = (parent: Node, depth: number): void => {
    let text = ''
    const flush = (): void => {
      if (text) lines.push(`${'  '.repeat(depth)}"${plain(text)}"`)
      text = ''
    }
    for (const node of parent.childNodes) {
      if (node.nodeType === 3) text += node.textContent
      if (node.nodeType !== 1) continue
      flush()
      const el = node as HTMLElement & Record<string, unknown>
      const attributes = [...el.attributes]
        .filter(({ name }) => !STARTS_WITH.has(`${el.tagName} ${name}`))
        .map(({ name, value }) => `${name}="${plain(name === 'class' ? value.split(/\s+/).filter(Boolean).sort().join(' ') : name === 'style' ? orderless(value) : value)}"`)
        .filter((attribute) => attribute !== 'class=""' && attribute !== 'style=""')
        .sort()
      const state = ['value', 'checked', 'indeterminate', 'selected', 'disabled', 'open', 'muted']
        .filter((name) => el[name] !== undefined && el[name] !== '' && el[name] !== false)
        .map((name) => `.${name}=${plain(String(el[name]))}`)
      lines.push(`${'  '.repeat(depth)}<${[el.tagName.toLowerCase(), ...attributes, ...state].join(' ')}>`)
      if (el.tagName !== 'TEXTAREA' && !(closed && el.matches(closed))) walk(el, depth + 1)
    }
    flush()
  }
  walk(root, 0)

  return lines.join('\n')
}

type Around = (content: VNodeChild) => VNodeChild

interface Setup {
  /** What stands around the component: a theme, a parent it needs. */
  around?: Around
  /** Props of every mount. */
  props?: Record<string, unknown>
}

/** Mounts the page, does something on it, and gives it as text. */
async function pageAfter(vnode: VNodeChild, act?: (root: HTMLElement) => unknown, probe?: Sample['probe'], closed?: string): Promise<string> {
  const root = document.body.appendChild(document.createElement('div'))
  const end = dom.mount(vnode, root)
  await settled()
  await act?.(root)
  const seen = probe ? await probe(root) : ''
  await settled()
  // What a portal or a head tag shows is outside of the root.
  const page = `${pageOf(document.body, closed)}\n${pageOf(document.head)}\n${String(seen)}`
  end()
  root.remove()

  return page
}

/** Something that changes while the component is on the page, other than a prop: a click, or a new state of what it shows. */
export interface Act {
  /** The component with the state it shows. The state outlives the page. */
  page: () => VNodeChild
  act: (root: HTMLElement) => unknown
  /** The page it has to look like afterwards. Default: `page` again, which shows the state as `act` left it. */
  like?: () => VNodeChild
}

/**
 * Does a component follow what it shows? One line for each act after which the page does not look like one that is mounted
 * then, or that changes nothing. It finds a row of a keyed list that keeps what it was made with.
 */
export async function followsActs(acts: Record<string, Act>): Promise<string[]> {
  const findings: string[] = []
  // A live region says what has just happened. A page that is mounted afterwards has nothing to say.
  const show = (vnode: VNodeChild, act?: Act['act']): Promise<string> => pageAfter(vnode, act, undefined, '[aria-live]')
  for (const [name, { page, act, like = page }] of Object.entries(acts)) {
    const before = await show(page())
    const after = await show(page(), act)
    const fresh = await show(like())
    if (before === after) findings.push(`${name}: no effect`)
    else if (after !== fresh) findings.push(`${name}: ${apart(after, fresh)}`)
  }

  return findings
}

/** The first line where two pages part. */
function apart(page: string, fresh: string): string {
  const lines = page.split('\n')
  const wanted = fresh.split('\n')
  let at = 0
  while (lines[at] === wanted[at]) at++

  return `${lines[at]?.trim() ?? 'nothing more'} and not ${wanted[at]?.trim() ?? 'nothing more'}`
}

/** Every change of every prop after which the page differs from a fresh mount. An empty list: the component follows its props. */
export async function follows<Props>(component: unknown, samples: Partial<Samples<Props>>, { around = (content) => content, props = {} }: Setup = {}): Promise<Finding[]> {
  const findings: Finding[] = []
  const show = (vnode: VNodeChild, probe: Sample['probe'], act?: () => Promise<void>): Promise<string> => pageAfter(around(vnode), act, probe)

  for (const [prop, given] of Object.entries(samples) as [string, Sample | Sample['values'] | ReadOnce | string][]) {
    if (typeof given === 'string') continue
    const isOnce = 'once' in given
    const { values, with: needed, probe, optional } = (isOnce ? { ...given, values: given.once } : Array.isArray(given) ? { values: given } : given) as Sample
    const fixed = { ...props, ...needed }
    const [first, second] = values
    // The compiler hands an `on…` prop over as it is: `onClick={pick()}` is asked for once, on every element and component.
    const ways = /^on[A-Z]/.test(prop) ? ([['h()', asCall]] as const) : ([['JSX', asJsx], ['h()', asCall]] as const)
    for (const [written, write] of ways) {
      const fresh = (value: unknown): Promise<string> => show(write(component as ComponentFn, fixed, prop, () => value), probe)
      const before = await fresh(first)
      const after = await fresh(second)
      if (before === after) {
        findings.push({ prop, written, step: 'no effect', page: before, fresh: after })
        continue
      }
      if (isOnce) {
        const value = reactivity.signal<unknown>(first)
        const page = await show(write(component as ComponentFn, fixed, prop, () => value()), probe, async () => {
          value.set(second)
          await settled()
        })
        // Mounted again: the state behind a prop (an editor that has loaded) can look different after its first page.
        const wanted = await fresh(first)
        if (page !== wanted) findings.push({ prop, written, step: 'read once, but a part of the page changed', page, fresh: wanted })
        continue
      }
      const steps: [string, unknown[]][] = [
        ['changed', [second]],
        ['changed and back', [second, first]],
        ...(optional === false
          ? []
          : ([
              ['taken away', [undefined]],
              ['taken away and given again', [undefined, second]],
              ['given later', [undefined, first]],
            ] as [string, unknown[]][])),
      ]
      const starts = steps.map(([, changes], index) => ({ start: index === steps.length - 1 && optional !== false ? undefined : first, changes }))
      for (const [index, [step]] of steps.entries()) {
        const { start, changes } = starts[index]!
        const value = reactivity.signal<unknown>(start)
        const page = await show(write(component as ComponentFn, fixed, prop, () => value()), probe, async () => {
          for (const next of changes) {
            value.set(next)
            await settled()
          }
        })
        const wanted = await fresh(changes.at(-1))
        if (page !== wanted) findings.push({ prop, written, step, page, fresh: wanted })
      }
      const value = reactivity.signal<unknown>(first)
      const page = await show(write(component as ComponentFn, fixed, prop, () => value()), probe, async () => {
        reactivity.batch(() => {
          value.set(undefined)
          value.set(second)
        })
        await settled()
      })
      if (page !== after) findings.push({ prop, written, step: 'changed twice in a batch', page, fresh: after })
    }
  }

  compiled.clear()

  return findings
}

const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/** One line for each prop: `size: JSX and h(), changed, taken away`. */
export function summary(findings: Finding[]): string[] {
  const rows = new Map<string, { written: Set<string>; steps: Set<string> }>()
  for (const { prop, written, step } of findings) {
    const row = rows.get(prop) ?? rows.set(prop, { written: new Set(), steps: new Set() }).get(prop)!
    row.written.add(written)
    row.steps.add(step)
  }

  return [...rows].map(([prop, { written, steps }]) => `${prop}: ${[...written].join(' and ')}, ${[...steps].join(', ')}`)
}
