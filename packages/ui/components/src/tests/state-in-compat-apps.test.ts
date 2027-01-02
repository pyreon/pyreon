/**
 * What an app puts into one of our components stays when the app renders again, as it does in an element: the state of its
 * components, what they typed into a field, their effects. For apps that are written for React, Preact or Vue.
 */
import attrs from '@pyreon/attrs'
import type { VNode, VNodeChild } from '@pyreon/core'
import * as coolgrid from '@pyreon/coolgrid'
import * as elements from '@pyreon/elements'
import type * as react from '@pyreon/react-compat'
import * as rocket from '@pyreon/rocketstyle'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import * as styler from '@pyreon/styler'
import { query } from '@pyreon/test-utils'
import * as core from '@pyreon/ui-core'
import { theme } from '@pyreon/ui-theme'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const { Col, Container, Row } = coolgrid
const { Element, Iterator, List, Overlay, OverlayProvider, Portal, Text, Util } = elements
const { rocketstyle } = rocket

type Props = Record<string, unknown>
type Make = (type: unknown, props: Props, key?: string) => VNodeChild
type Layer = Pick<typeof react, 'createContext' | 'useContext' | 'useEffect' | 'useId' | 'useState'> & { jsx: Make }

/** The layer that is loaded last is the one that the framework asks. So each is loaded in front of its tests. */
const layers: [string, () => Promise<Layer>][] = [
  ['React', async () => {
    const { jsx } = await import('@pyreon/react-compat/jsx-runtime')

    return { ...(await import('@pyreon/react-compat')), jsx: jsx as Make }
  }],
  ['Preact', async () => {
    const { createContext } = await import('@pyreon/preact-compat')
    const { jsx } = await import('@pyreon/preact-compat/jsx-runtime')

    return { ...(await import('@pyreon/preact-compat/hooks')), createContext, jsx } as unknown as Layer
  }],
  ['Vue', async () => {
    const { createUniqueId } = await import('@pyreon/core')
    const { inject, onMounted, onUnmounted, provide, ref } = await import('@pyreon/vue-compat')
    const { jsx } = await import('@pyreon/vue-compat/jsx-runtime')
    const useState = (first: unknown) => {
      const state = ref<unknown>()
      state.value ??= typeof first === 'function' ? first() : first

      return [state.value, (next: unknown) => void (state.value = next)]
    }
    const useId = () => useState(createUniqueId)[0]
    const createContext = (first: unknown) => {
      const key = Symbol('context')
      const Provider = ({ value, children }: Props) => {
        const state = ref(value)
        state.value = value
        provide(key, state)

        return children as VNodeChild
      }

      return { key, first, Provider }
    }
    const useContext = ({ key, first }: { key: symbol; first: unknown }) => (inject(key) as { value: unknown } | undefined)?.value ?? first
    const useEffect = (fn: () => () => void) => {
      let end = (): void => {}
      onMounted(() => void (end = fn()))
      onUnmounted(() => end())
    }

    return { createContext, jsx, useContext, useEffect, useId, useState } as unknown as Layer
  }],
]

const Styled = styler.styled(Element as never)`color: red;`
const Attrs = attrs({ name: 'Attrs', component: Element as never })
const Rocket = rocketstyle()({ name: 'Rocket', component: Element as never })
const RocketList = rocketstyle()({ name: 'RocketList', component: List as never })
type WithState = { $rocketstate: { pseudo: { hover?: boolean } } }

const Hovered = rocketstyle()({ name: 'Hovered', component: Element as never })
  .config({ provider: true } as never)
  .styles(((css: typeof styler.css) => css`
    color: ${(props) => ((props as unknown as WithState).$rocketstate.pseudo.hover ? 'blue' : 'red')};
  `) as never)

const stops: (() => void)[] = []

afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 10))

/** What shows `panel()`, a component of the app, in one of our components. The first word is the name of ours. */
const places = (jsx: Make, panel: () => VNodeChild, Panel: unknown): [string, (n: number) => VNodeChild][] => {
  const place = (name: string) => (p: Props) => jsx('div', { ref: p.ref, title: name, children: panel() })
  const button = (n: number) => jsx('button', { children: `t${n}` })

  return [
    ['Element', (n) => jsx(Element, { gap: n, title: `t${n}`, children: panel() })],
    ['Element with more around it', (n) => jsx(Element, { beforeContent: `b${n}`, afterContent: 'z', children: panel() })],
    ['Element before its content', (n) => jsx(Element, { gap: n, beforeContent: panel(), children: `c${n}` })],
    ['Element with `content`', (n) => jsx(Element, { gap: n, content: panel() })],
    ['Element as a button', (n) => jsx(Element, { tag: 'button', onClick: () => n, children: panel() })],
    ['Text', (n) => jsx(Text, { title: `t${n}`, children: panel() })],
    ['Portal', () => jsx(Portal, { children: panel() })],
    ['Util', (n) => jsx(Util, { className: `u${n}`, children: panel() })],
    ['Iterator', () => jsx(Iterator, { children: panel() })],
    ['List', () => jsx(List, { children: panel() })],
    ['List with several', () => jsx(List, { children: [jsx('i', {}, 'i'), jsx(Panel, {}, 'panel')] })],
    ['List with several and no keys', () => jsx(List, { children: [jsx('i', {}), panel()] })],
    ['List with wrapComponent', (n) => jsx(List, { wrapComponent: 'li', wrapProps: () => ({ title: `t${n}` }), children: panel() })],
    ['List with a root', (n) => jsx(List, { rootElement: true, gap: n, children: panel() })],
    ['List of data', () => jsx(List, { data: [{ id: 'a' }], component: Panel })],
    ['List of data with itemProps', (n) => jsx(List, { data: [{ id: 'a' }], component: Panel, itemProps: () => ({ text: `t${n}` }) })],
    ['Overlay as its trigger', (n) => jsx(Overlay, { trigger: jsx('div', { title: `t${n}`, children: panel() }), children: 'x' })],
    ['Overlay with a function for its trigger', () => jsx(Overlay, { trigger: place('trigger'), children: 'x' })],
    ['Overlay with a function without parameters for its trigger', () => jsx(Overlay, { trigger: () => jsx('div', { children: panel() }), children: 'x' })],
    ['Overlay when it is open', (n) => jsx(Overlay, { isOpen: true, trigger: button(n), children: jsx('div', { children: panel() }) })],
    ['Overlay with a function, open', (n) => jsx(Overlay, { isOpen: true, trigger: button(n), children: place('content') })],
    ['OverlayProvider', () => jsx(OverlayProvider, { children: panel() })],
    ['Container', (n) => jsx(Container, { gap: n, children: panel() })],
    ['Row', (n) => jsx(Row, { gap: n, children: panel() })],
    ['Col', (n) => jsx(Container, { children: jsx(Row, { children: jsx(Col, { size: n + 1, children: panel() }) }) })],
    ['PyreonUI', (n) => jsx(core.PyreonUI, { theme, mode: n % 2 ? 'dark' : 'light', children: panel() })],
    ['PyreonUI with another theme', (n) => jsx(core.PyreonUI, { theme: { ...theme, rootSize: 16 + n }, children: panel() })],
    ['Provider of ui-core', (n) => jsx(core.Provider, { theme, mode: n % 2 ? 'dark' : 'light', children: panel() })],
    ['Provider of rocketstyle', (n) => jsx(rocket.Provider, { mode: n % 2 ? 'dark' : 'light', children: panel() })],
    ['styled(Element)', (n) => jsx(Styled, { gap: n, children: panel() })],
    ['attrs(Element)', (n) => jsx(Attrs, { gap: n, children: panel() })],
    ['rocketstyle(Element)', (n) => jsx(Rocket, { gap: n, children: panel() })],
    ['rocketstyle(List)', (n) => jsx(RocketList, { rootElement: true, gap: n, children: panel() })],
  ]
}

it('each component of these packages has a place in the list', () => {
  const names = [elements, coolgrid, core, rocket]
    .flatMap((exports) => Object.entries(exports))
    .filter(([name, value]) => /^[A-Z][a-z]/.test(name) && typeof value === 'function')
    .map(([name]) => name)
  const tested = places(() => null, () => null, null).map(([name]) => name.split(' ')[0])
  expect(names.length).toBeGreaterThan(10)
  expect(names.filter((name) => !tested.includes(name))).toEqual([])
})

describe.each(layers)('in a %s app', (_, load) => {
  let layer: Layer
  let Round: react.Context<number>
  beforeAll(async () => {
    layer = await load()
    Round = layer.createContext(-1)
  })
  const jsx: Make = (type, props, key) => layer.jsx(type, props, key)
  let made = 0
  let log: string[] = []

  /** A component of the app with a field. It says which one it is, and what it gets from the app in this render. */
  const Panel = ({ text }: { text?: string }) => {
    const [own] = layer.useState(() => ++made)
    const id = layer.useId()
    const round = layer.useContext(Round)
    layer.useEffect(() => {
      log.push(`+${own}`)

      return () => log.push(`-${own}`)
    }, [])

    return jsx('label', { id, children: [jsx('input', {}), `${text ?? ''}${own} in ${round}`] })
  }

  /** Shows what `view` gives for the render `n`, and returns a function that renders the app again. */
  const show = async (view: (n: number) => VNodeChild, onServer = false): Promise<() => Promise<void>> => {
    made = 0
    log = []
    let next = (): void => {}
    const App = () => {
      const [n, setN] = layer.useState(0)
      next = () => setN(n + 1)

      return jsx(Round.Provider, { value: n, children: jsx(core.PyreonUI, { theme, children: jsx('main', { children: view(n) }) }) })
    }
    const box = document.body.appendChild(document.createElement('div'))
    if (onServer) box.innerHTML = await renderToString(jsx(App, {}) as VNode)
    const sent = [...box.querySelectorAll('*')]
    made = 0
    stops.push(onServer ? hydrateRoot(box, jsx(App, {})) : mount(jsx(App, {}), box))
    await settled()
    // The page of the server is taken over, not built again.
    expect(sent.filter((el) => !el.isConnected)).toEqual([])

    return async () => {
      next()
      await settled()
    }
  }

  const panel = (): VNodeChild => jsx(Panel, {})
  const rows = places(jsx, () => jsx(Panel, {}), Panel).flatMap(([name, view]): [string, typeof view, boolean][] => [
    [name, view, false],
    [`${name}, on a page of the server`, view, true],
  ])

  it.each(rows)('it stays: %s', async (_name, view, onServer) => {
    const said = [vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')]
    const again = await show(view, onServer)
    const field = query<HTMLInputElement>(document.body, 'input')
    const { id } = field.parentElement!
    field.value = 'typed'
    for (const n of [1, 2, 3]) {
      await again()
      expect(query(document.body, 'input')).toBe(field)
      expect(field.parentElement!.textContent).toMatch(new RegExp(`1 in ${n}$`))
    }
    expect([field.value, field.parentElement!.id, log.join()]).toEqual(['typed', id, '+1'])
    expect(said.flatMap(({ mock }) => mock.calls)).toEqual([])
    stops.splice(0).forEach((stop) => stop())
    await settled()
    expect(log).toEqual(['+1', '-1'])
  })

  it('an Overlay that a click has opened stays open', async () => {
    const again = await show((n) =>
      jsx(Overlay, { trigger: jsx('button', { title: `t${n}`, children: 'open' }), children: (p: Props) => jsx('div', { ref: p.ref, children: panel() }) }))
    query(document.body, 'button').click()
    await settled()
    const field = query(document.body, 'input')
    await again()
    expect(query(document.body, 'input')).toBe(field)
    query(document.body, 'button').click()
    await settled()
    expect(document.querySelector('input')).toBeNull()
  })

  it('a component that the mouse is over stays in that state', async () => {
    const again = await show((n) => jsx(Hovered, { title: `t${n}`, children: panel() }))
    const root = query(document.body, '[title]')
    const before = root.className
    root.dispatchEvent(new Event('mouseenter'))
    await settled()
    const over = root.className
    expect(over).not.toBe(before)
    await again()
    expect([root.isConnected, root.title, root.className]).toEqual([true, 't1', over])
    root.dispatchEvent(new Event('mouseleave'))
    await settled()
    expect(root.className).toBe(before)
  })

  it.each<[string, (panelOf: (p: Props) => VNodeChild, key?: string) => VNodeChild]>([
    ['trigger', (panelOf, key) => jsx(Overlay, { trigger: panelOf, children: 'x' }, key)],
    ['trigger without parameters', (panelOf, key) => jsx(Overlay, { trigger: () => panelOf({}), children: 'x' }, key)],
    ['child of a List', (panelOf, key) => jsx(List, { children: () => panelOf({}) }, key)],
  ])('two functions with the same source are one component, and a `key` starts it again: %s', async (_name, view) => {
    const panelFor = (text: string) => (p: Props) => jsx('div', { ref: p.ref, children: jsx(Panel, { text }) })
    const label = () => query(document.body, 'label').textContent
    const again = await show((n) => view(panelFor(`t${n}-`)))
    await again()
    expect(label()).toBe('t1-1 in 1')
    stops.splice(0).forEach((stop) => stop())
    document.body.innerHTML = ''
    const next = await show((n) => view(panelFor(`t${n}-`), `k${n}`))
    await next()
    expect(label()).toBe('t1-2 in 1')
  })

  it.each<[string, (shown: () => VNodeChild) => VNodeChild]>([
    ['trigger', (shown) => jsx(Overlay, { trigger: shown, children: 'x' })],
    ['content', (shown) => jsx(Overlay, { isOpen: true, trigger: 't', children: shown })],
    ['child of a List', (shown) => jsx(List, { children: shown })],
  ])('two functions without parameters do not share their state: %s', async (_name, view) => {
    const one = () => jsx('div', { children: panel() })
    const other = () => jsx('div', { title: 'other', children: panel() })
    const again = await show((n) => view(n % 2 ? other : one))
    const label = () => query(document.body, 'label').textContent
    expect(label()).toBe('1 in 0')
    await again()
    expect(label()).toBe('2 in 1')
  })

  it('two lists side by side that one function makes have a state each', async () => {
    const listOf = (text: string) => jsx(List, { children: () => jsx(Panel, { text }) })
    const again = await show((n) => jsx('div', { children: [n === 1 ? null : listOf('a'), listOf('b')] }))
    const texts = () => [...document.querySelectorAll('label')].map((label) => label.textContent)
    expect(texts()).toEqual(['a1 in 0', 'b2 in 0'])
    await again()
    expect(texts()).toEqual(['b2 in 1'])
    await again()
    expect(texts()).toEqual(['a3 in 2', 'b2 in 2'])
  })

  const sorted = (n: number): string[] => (n % 2 ? ['c', 'a', 'd'] : ['a', 'b', 'c'])

  it.each<[string, (keys: string[]) => VNodeChild]>([
    ['children', (keys) => jsx(List, { children: keys.map((key) => jsx(Panel, { text: key }, key)) })],
    ['children in a wrapper', (keys) => jsx(List, { wrapComponent: 'li', children: keys.map((key) => jsx(Panel, { text: key }, key)) })],
    ['data', (keys) => jsx(List, { data: keys.map((id) => ({ id, text: id })), component: Panel })],
    ['data in a wrapper', (keys) => jsx(List, { data: keys.map((id) => ({ id, text: id })), component: Panel, wrapComponent: 'li' })],
    ['data with `by`', (keys) => jsx(List, { data: keys.map((text) => ({ text })), by: 'text', component: Panel })],
    ['texts with `by`', (keys) => jsx(List, { data: keys, valueName: 'text', by: (text: string) => text, component: Panel })],
  ])('an item of a List moves with its key: %s', async (_name, view) => {
    const again = await show((n) => view(sorted(n)))
    const texts = () => [...document.querySelectorAll('label')].map((label) => label.textContent)
    const [first] = document.querySelectorAll('input')
    expect(texts()).toEqual(['a1 in 0', 'b2 in 0', 'c3 in 0'])
    await again()
    expect(texts()).toEqual(['c3 in 1', 'a1 in 1', 'd4 in 1'])
    expect(document.querySelectorAll('input')[1]).toBe(first)
    expect(log).toEqual(['+1', '+2', '+3', '-2', '+4'])
  })

  const clicks: number[] = []
  const click = (el: HTMLElement): string => {
    el.click()

    return clicks.splice(0).join()
  }
  const refs = [0, 1, 2].map(() => ({ current: null as Element | null }))
  const inRefs = (el: HTMLElement): string => refs.map(({ current }) => (current === el ? 'here' : `${current}`)).join()
  const color = (el: HTMLElement): string => getComputedStyle(el).color
  const both = [Element, Text]

  it.each<[string, unknown[], (n: number) => Props, (el: HTMLElement) => unknown, unknown[]]>([
    ['title', both, (n) => ({ title: `t${n}` }), (el) => el.title, ['t0', 't1', 't2']],
    ['one that is `undefined` at first', both, (n) => ({ title: n ? `t${n}` : undefined }), (el) => el.title, ['', 't1', 't2']],
    ['className', both, (n) => ({ className: `c${n}` }), (el) => /c\d/.exec(el.className)?.[0], ['c0', 'c1', 'c2']],
    ['style', both, (n) => ({ style: { top: `${n}px` } }), (el) => el.style.top, ['0px', '1px', '2px']],
    ['onClick', both, (n) => ({ onClick: () => clicks.push(n) }), click, ['0', '1', '2']],
    ['css', both, (n) => ({ css: `color: ${['red', 'green', 'blue'][n]}` }), color, ['red', 'green', 'blue']],
    ['ref', both, (n) => ({ ref: refs[n] }), inRefs, ['here,null,null', 'null,here,null', 'null,null,here']],
    ['a ref function', both, (n) => ({ ref: (el: unknown) => el && clicks.push(n) }), () => clicks.splice(0).join(), ['0', '1', '2']],
    ['disabled', [Element], (n) => ({ tag: 'button', disabled: n === 1 }), (el) => el.hasAttribute('disabled'), [false, true, false]],
    ['direction', [Element], (n) => ({ beforeContent: 'b', direction: n === 1 ? 'rows' : 'inline' }), (el) =>
      getComputedStyle(el).flexDirection, ['row', 'column', 'row']],
    ['one that goes and comes back', both, (n) => (n === 1 ? {} : { title: 't', css: 'color: red' }), (el) =>
      [el.title, color(el) === 'red'].join(), ['t,true', ',false', 't,true']],
  ])('a prop that changes arrives, and the content stays: %s', async (_name, types, props, read, seen) => {
    for (const type of types) {
      const again = await show((n) => jsx(type, { ...props(n), children: panel() }))
      const field = query(document.body, 'input')
      const root = () => query<HTMLElement>(document.body, 'main').firstElementChild as HTMLElement
      const now = [read(root())]
      for (let i = 0; i < 2; i++) {
        await again()
        now.push(read(root()))
      }
      expect(now).toEqual(seen)
      expect(query(document.body, 'input')).toBe(field)
      stops.splice(0).forEach((stop) => stop())
      expect(refs.map(({ current }) => current)).toEqual([null, null, null])
      document.body.innerHTML = ''
    }
  })

  const makers: [string, (component: unknown) => { attrs: (read: (p: Props) => Props) => unknown; compose: (hocs: Props) => unknown }][] = [
    ['attrs', (component) => attrs({ name: 'Mine', component: component as never }) as never],
    ['rocketstyle', (component) => rocketstyle()({ name: 'Mine', component: component as never }) as never],
  ]
  const titles = async (type: unknown): Promise<string[]> => {
    const again = await show((n) => jsx(type, { label: `l${n}`, children: panel() }))
    const field = query(document.body, 'input')
    const seen = [query(document.body, 'main [title]').title]
    for (let i = 0; i < 2; i++) {
      await again()
      seen.push(query(document.body, 'main [title]').title)
    }
    expect(query(document.body, 'input')).toBe(field)
    stops.splice(0).forEach((stop) => stop())
    document.body.innerHTML = ''

    return seen
  }

  it.each(makers)('%s() around one of ours asks the app with each render, and the content stays', async (_name, make) => {
    for (const type of [Element, Text, List]) {
      const Mine = make(type).attrs((p) => ({ title: `${p.label as string}`, rootElement: true }))
      expect(await titles(Mine)).toEqual(['l0', 'l1', 'l2'])
    }
  })

  it.each(makers)('a wrapper of the app in `compose` of %s() has its hooks', async (_name, make) => {
    const withState = (Inner: unknown) => (p: Props) => {
      const [own] = layer.useState(() => 'own')

      return jsx(Inner, { ...p, title: `${own} ${p.label as string}` })
    }
    expect(await titles(make(Element).compose({ withState }))).toEqual(['own l0', 'own l1', 'own l2'])
  })

  // Another element is another place, as in React. And a prop that was never there makes the component start again.
  it.each<[string, (n: number) => Props, string[]]>([
    ['tag', (n) => ({ tag: ['div', 'section', 'main'][n], title: 't' }), ['DIV t', 'SECTION t', 'MAIN t']],
    ['one that comes', (n) => (n ? { title: `t${n}` } : {}), ['DIV ', 'DIV t1', 'DIV t2']],
  ])('a prop that changes arrives: %s', async (_name, props, seen) => {
    for (const type of both) {
      const again = await show((n) => jsx(type, { tag: 'div', ...props(n), children: panel() }))
      const now: string[] = []
      for (let i = 0; i < 3; i++) {
        const root = query(document.body, 'main').firstElementChild as HTMLElement
        now.push(`${root.tagName} ${root.title}`)
        expect(root.querySelectorAll('input').length).toBe(1)
        await again()
      }
      expect(now).toEqual(seen)
      stops.splice(0).forEach((stop) => stop())
      document.body.innerHTML = ''
    }
  })
})
