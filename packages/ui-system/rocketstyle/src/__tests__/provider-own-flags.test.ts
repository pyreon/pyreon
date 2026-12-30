/**
 * A component with `provider: true` in its own `.styles()`: it follows the flags of its own events, lets go of them, and
 * keeps the flags that a prop or its parent gives it. The CSS is read as the text that the styler gives to the browser;
 * the real mouse is in `provider-own-flags.browser.test.tsx`.
 */
import { h } from '@pyreon/core'
import type { ComponentFn, Props, VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { sheet } from '@pyreon/styler'
import { mountReactive } from '@pyreon/test-utils'
import { PyreonUI } from '@pyreon/ui-core'
import { breakpoints } from '@pyreon/unistyle'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { rocketstyle } from '../index'

const written = new Map<string, string>()
const insertLevels = sheet.insertLevels.bind(sheet)

beforeAll(() => {
  sheet.insertLevels = (levels, use) => {
    const names = insertLevels(levels, use)
    for (const [index, name] of names.split(' ').entries()) if (levels[index]) written.set(name, levels[index][0])

    return names
  }
})

afterAll(() => {
  sheet.insertLevels = insertLevels
})

const stops: (() => void)[] = []

afterEach(() => {
  for (const stop of stops.splice(0)) stop()
})

const show = (node: VNodeChild): HTMLElement => {
  const { cleanup, container } = mountReactive(h(PyreonUI, { theme: breakpoints as never }, node))
  stops.push(cleanup)

  return container.querySelector<HTMLElement>('[data-rocketstyle]')!
}

const cssOf = (el: Element) => [...el.classList].map((name) => written.get(name) ?? '').join('')

type Chain = ComponentFn<Props> & Record<'config' | 'theme' | 'states' | 'styles', (value: unknown) => Chain>
type Css = (...args: unknown[]) => unknown

interface StyleProps {
  $rocketstate: { pseudo: Record<string, unknown> }
}

let made = 0
const chain = (component = 'div') => rocketstyle()({ name: `Flags${++made}`, component: component as never }) as unknown as Chain

/** The CSS of the component is the list of the flags that are on. */
const flagsAsCss = (css: Css) =>
  css`content: "${({ $rocketstate: { pseudo } }: StyleProps) => Object.keys(pseudo).filter((key) => pseudo[key] === true).join(' ')}";`

const provider = (component?: string) => chain(component).config({ provider: true }).styles(flagsAsCss)
const flags = (el: Element) => /"(.*)"/.exec(cssOf(el))?.[1]

const fire = (el: Element, ...types: string[]) => {
  for (const type of types) el.dispatchEvent(new Event(type, { bubbles: true }))
}

const live = (name: string, read: () => unknown): Props => Object.defineProperty({}, name, { get: read, enumerable: true, configurable: true })

describe('the own flags of a provider', () => {
  it('follow its events, and go with them', () => {
    const el = show(h(provider(), null, 'x'))
    const seen: (string | undefined)[] = [flags(el)]
    for (const type of ['mouseenter', 'mousedown', 'mouseup', 'mouseleave', 'focus', 'blur']) {
      fire(el, type)
      seen.push(flags(el))
    }
    expect(seen).toEqual(['', 'hover', 'hover pressed', 'hover', '', 'focus', ''])
  })

  it('are let go when the class changed in between', () => {
    const state = signal('calm')
    const Card = provider().states({ calm: { opacity: 1 }, busy: { opacity: 0.5 } })
    const el = show(h(Card, live('state', state), 'x'))
    fire(el, 'mouseenter', 'mousedown')
    state.set('busy')
    expect(flags(el)).toBe('hover pressed')
    fire(el, 'mouseup', 'mouseleave')
    expect(flags(el)).toBe('')
  })

  it('stay with one component of several', () => {
    const Row = provider()
    const [a, b] = [show(h(Row, null, 'a')), show(h(Row, null, 'b'))]
    fire(a, 'mouseenter')
    expect([flags(a), flags(b)]).toEqual(['hover', ''])
  })

  it('leave the class alone when the CSS does not read them', () => {
    const Row = chain()
      .config({ provider: true })
      .styles((css: Css) => css`order: 1;`)
    const el = show(h(Row, null, 'x'))
    const before = el.className
    fire(el, 'mouseenter', 'mousedown', 'focus')
    expect(el.className).toBe(before)
  })
})

it('the handlers of the user run as well, and `false` is none', () => {
  let entered = 0
  const el = show(h(provider(), { onMouseEnter: () => entered++, onMouseDown: false }, 'x'))
  fire(el, 'mouseenter', 'mousedown')
  expect([entered, flags(el)]).toEqual([1, 'hover pressed'])
})

describe('a flag that a prop or the parent gives', () => {
  it('counts on a provider too, and stays when the mouse goes', () => {
    const el = show(h(provider(), { hover: true, pressed: true }, 'x'))
    expect(flags(el)).toBe('hover pressed')
    fire(el, 'mouseenter', 'mouseleave')
    expect(flags(el)).toBe('hover pressed')
  })

  it('follows a signal', () => {
    const open = signal(false)
    const el = show(h(provider(), live('pressed', open), 'x'))
    expect(flags(el)).toBe('')
    open.set(true)
    expect(flags(el)).toBe('pressed')
  })

  it('counts in a chain without .styles(), where the own flags are left to the selectors', () => {
    const Row = chain().config({ provider: true }).theme({ hover: { color: 'gold' }, focus: { color: 'navy' } })
    expect(cssOf(show(h(Row, { hover: true }, 'x')))).toMatch(/&\{\s*color: gold/)
    const el = show(h(Row, null, 'x'))
    fire(el, 'mouseenter', 'focus')
    expect(cssOf(el)).not.toMatch(/&\{/)
  })

  it('reaches the components inside', () => {
    const Icon = chain('i')
      .config({ consumer: (ctx: (read: (parent: StyleProps['$rocketstate']) => object) => object) => ctx(({ pseudo }) => ({ pseudo })) })
      .styles(flagsAsCss)
    const row = show(h(provider(), { hover: true }, h(Icon, null)))
    const icon = row.querySelector('i')!
    expect(flags(icon)).toBe('hover')
    fire(row, 'mousedown')
    expect(flags(icon)).toBe('hover pressed')
  })

  it('goes on through a consumer that is a provider itself', () => {
    const toParent = (ctx: (read: (parent: StyleProps['$rocketstate']) => object) => object) => ctx(({ pseudo }) => ({ pseudo }))
    const Icon = chain('i').config({ consumer: toParent }).styles(flagsAsCss)
    const Cell = chain('b').config({ consumer: toParent, provider: true }).styles(flagsAsCss)
    const row = show(h(provider(), null, h(Cell, null, h(Icon, null))))
    const inner = () => [...row.querySelectorAll('b, i')].map(flags)
    expect(inner()).toEqual(['', ''])
    row.dispatchEvent(new Event('mouseenter'))
    expect(inner()).toEqual(['hover', 'hover'])
    row.dispatchEvent(new Event('mouseleave'))
    expect(inner()).toEqual(['', ''])
  })
})
