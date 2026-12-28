/**
 * An element ref that writes a signal the component shows re-rendered it
 * without end (#5447): the element it got asked for a render, which made a new
 * element. The page of each case is what solid-js 1.9.21 shows, where the body
 * runs once.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { renderToString } from '@pyreon/runtime-server'
import { renderCounter, settle } from '@pyreon/test-utils/render-counter'
import { createSignal, Dynamic, hydrate, render, type Setter, Show } from '../index'
import { jsx } from '../jsx-runtime'

type App = () => VNodeChild

const renders = renderCounter()
let el: HTMLElement

const mounted = async (App: App) => {
  const stop = render(() => jsx(App as ComponentFn, {}), el)
  await settle()

  return stop
}

const hydrated = async (App: App) => {
  el.innerHTML = await renderToString(jsx(App as ComponentFn, {}))
  await settle()
  renders.reset()
  const stop = hydrate(() => jsx(App as ComponentFn, {}), el)
  await settle()

  return stop
}

const starts: [string, typeof mounted][] = [
  ['mounted', mounted],
  ['hydrated', hydrated],
]

beforeEach(() => {
  renders.reset()
  el = document.createElement('div')
  document.body.append(el)
})

afterEach(() => el.remove())

describe.each(starts)('an element ref that writes a signal, %s', (_name, start) => {
  it.each<[string, (set: Setter<Element | null>, children: string) => VNodeChild]>([
    ['the setter', (set, children) => jsx('p', { ref: set, children })],
    [
      'a function around it',
      (set, children) => jsx('p', { ref: (node: Element) => set(node), children }),
    ],
    ['<Dynamic>', (set, children) => jsx(Dynamic, { component: 'p', ref: set, children })],
  ])('renders once more for %s', async (_form, element) => {
    await start(() => {
      renders.hit()
      const [node, setNode] = createSignal<Element | null>(null)

      return element(setNode, node() ? 'has it' : 'none')
    })
    expect(renders.count()).toBe(2)
    expect(el.textContent).toBe('has it')
  })

  it('renders once for another change, and has the new element after it', async () => {
    let add = () => {}
    let node: () => Element | null = () => null
    await start(() => {
      renders.hit()
      const [own, setNode] = createSignal<Element | null>(null)
      const [n, setN] = createSignal(0)
      add = () => setN(n() + 1)
      node = own

      return jsx('p', { ref: setNode, children: `${own() ? 'has it' : 'none'} ${n()}` })
    })
    add()
    await settle()
    expect(renders.count()).toBe(3)
    expect(el.textContent).toBe('has it 1')
    expect(node()).toBe(el.querySelector('p'))
  })

  it('renders for an element that another ref brings', async () => {
    await start(() => {
      renders.hit()
      const [a, setA] = createSignal<Element | null>(null)
      const [b, setB] = createSignal<Element | null>(null)

      return [
        jsx('p', { ref: setA }),
        a() && jsx('q', { ref: setB }),
        jsx('b', { children: b() ? 'has it' : 'none' }),
      ]
    })
    expect(renders.count()).toBe(3)
    expect(el.textContent).toBe('has it')
  })

  it('stops for a child component when its parent renders again', async () => {
    let add = () => {}
    const child = renderCounter()
    const Child = () => {
      child.hit()
      const [node, setNode] = createSignal<Element | null>(null)

      return jsx('p', { ref: setNode, children: node() ? 'has it' : 'none' })
    }
    await start(() => {
      const [n, setN] = createSignal(0)
      add = () => setN(n() + 1)

      return [n(), jsx(Child as ComponentFn, {})]
    })
    child.reset()
    add()
    await settle()
    expect(child.count()).toBe(1)
    expect(el.textContent).toBe('1has it')
  })
})

describe('the calls of an element ref', () => {
  it('are with the element only: Solid never calls it with null', async () => {
    const calls: unknown[] = []
    let hide = () => {}
    await mounted(() => {
      const [on, setOn] = createSignal(true)
      hide = () => setOn(false)

      return jsx(Show, { when: on(), children: jsx('p', { ref: (node: Element) => calls.push(node.nodeName) }) })
    })
    hide()
    await settle()
    expect(el.querySelector('p')).toBeNull()
    expect(calls).toEqual(['P'])
  })
})
