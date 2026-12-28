/**
 * A child that a `<Suspense>` waits for leaves the page before its promise
 * settles, or it never does. The boundary waits for it no longer, and still
 * for every other one.
 */
import { transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import { type ComponentFn, For, h, lazy, onUnmount, Show, Suspense, UserScope, type VNode, type VNodeChild } from '@pyreon/core'
import { resetScope, type Signal, signal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { transformSync } from 'esbuild'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as dom from '../index'
import { hydrateRoot, mount } from '../index'

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 2))

/** A component that waits until `land()`, and how often it was on the page. */
interface Waiting {
  Late: ComponentFn
  land: (text: string) => Promise<void>
}

const makers: [string, () => Waiting][] = [
  ['lazy()', () => {
    let land!: (page: { default: ComponentFn }) => void
    const loads = new Promise<{ default: ComponentFn }>((resolve) => {
      land = resolve
    })

    return { Late: lazy(() => loads), land: (text) => (land({ default: () => h('p', null, text) }), settle()) }
  }],
  ['an async component', () => {
    let land!: (text: string) => void
    const answer = new Promise<string>((resolve) => {
      land = resolve
    })
    const Late = (async () => h('p', null, await answer)) as unknown as ComponentFn

    return { Late, land: (text) => (land(text), settle()) }
  }],
]

let el: HTMLElement
let stop: (() => void) | undefined
/** An element's name can be defined once. */
let tags = 0

beforeEach(() => {
  el = document.body.appendChild(document.createElement('div'))
})

afterEach(() => {
  stop?.()
  stop = undefined
  const left = el.innerHTML
  el.remove()
  if (left) throw new Error(`left on the page: ${left}`)
})

const html = (): string => el.innerHTML.replace(/<!--.*?-->/gs, '')
const boundary = (...children: VNodeChild[]) => h(Suspense, { fallback: h('i', null, 'wait') }, h('main', null, ...children))
const next = () => h('b', null, 'next')

/** The ways a child leaves. */
const ways: [string, (on: Signal<boolean>, child: () => VNode) => VNodeChild][] = [
  ['a function child', (on, child) => () => (on() ? child() : next())],
  ['<Show>', (on, child) => h(Show, { when: () => on(), fallback: next() }, child)],
  ['a row of <For>', (on, child) =>
    h(For, { each: () => (on() ? ['late'] : ['next']), by: (key: string) => key, children: (key: string) => (key === 'late' ? h('em', null, child()) : next()) })],
]

describe.each(makers)('%s that leaves while <Suspense> waits for it', (_name, make) => {
  it.each(ways)('%s: the page is there', async (_way, place) => {
    const { Late, land } = make()
    const on = signal(true)
    stop = mount(boundary(place(on, () => h(Late, null))), el)
    await settle()
    expect(html()).toBe('<i>wait</i>')
    on.set(false)
    expect(html()).toBe('<main><b>next</b></main>')
    await land('late')
    expect(html()).toBe('<main><b>next</b></main>')
  })

  it('a second one keeps the fallback, also when the first one settles after it left', async () => {
    const one = make()
    const two = make()
    const on = signal(true)
    stop = mount(boundary(() => (on() ? h(one.Late, null) : next()), h(two.Late, null)), el)
    const fallback = el.querySelector('i')
    on.set(false)
    expect(html()).toBe('<i>wait</i>')
    await one.land('one')
    expect(html()).toBe('<i>wait</i>')
    expect(el.querySelector('i')).toBe(fallback)
    await two.land('two')
    expect(html()).toBe('<main><b>next</b><p>two</p></main>')
  })

  it('one takes the place of another: the same fallback stays', async () => {
    const one = make()
    const two = make()
    const on = signal(true)
    stop = mount(boundary(() => h(on() ? one.Late : two.Late, null)), el)
    const fallback = el.querySelector('i')
    on.set(false)
    expect(html()).toBe('<i>wait</i>')
    expect(el.querySelector('i')).toBe(fallback)
    await two.land('two')
    expect(html()).toBe('<main><p>two</p></main>')
  })

  it('that comes back before it settles counts once', async () => {
    const { Late, land } = make()
    const on = signal(true)
    stop = mount(boundary(() => (on() ? h(Late, null) : next())), el)
    on.set(false)
    expect(html()).toBe('<main><b>next</b></main>')
    on.set(true)
    expect(html()).toBe('<i>wait</i>')
    await land('late')
    expect(html()).toBe('<main><p>late</p></main>')
    on.set(false)
    expect(html()).toBe('<main><b>next</b></main>')
  })

  it('at a sign-out, below a boundary outside <UserScope>', async () => {
    const { Late } = make()
    let user = 'ada'
    const Page = () => (user === 'ada' ? h(Late, null) : h('b', null, user))
    stop = mount(boundary(h(UserScope, null, h(Page, null))), el)
    await settle()
    expect(html()).toBe('<i>wait</i>')
    user = 'bob'
    await resetScope('user')
    expect(html()).toBe('<main><b>bob</b></main>')
  })

  it('through the real compiler', async () => {
    const { Late, land } = make()
    const on = signal(true)
    const { code } = transformJSX_JS(
      `const App = () => <Suspense fallback={<i>wait</i>}><main><h1>Title</h1>{on() ? <Late /> : <b>next</b>}</main></Suspense>`,
      'gone.tsx',
      { knownSignals: ['on'] },
    )
    const all: Record<string, unknown> = { ...core, ...dom, on, Late }
    const names = Object.keys(all).filter((name) => /^[A-Za-z_$][\w$]*$/.test(name))
    const body = transformSync(code.replace(/^import\s+.*$/gm, ''), { loader: 'tsx', jsx: 'transform', jsxFactory: 'h', jsxFragment: 'Fragment' }).code
    const App = new Function(...names, `${body}\nreturn App`)(...names.map((name) => all[name])) as ComponentFn
    stop = mount(h(App, null), el)
    await settle()
    expect(html()).toBe('<i>wait</i>')
    on.set(false)
    expect(html()).toBe('<main><h1>Title</h1><b>next</b></main>')
    await land('late')
    expect(html()).toBe('<main><h1>Title</h1><b>next</b></main>')
  })

  it.each(['mounted', 'hydrated'])('the whole page leaves (%s): what the cleanup of the fallback writes builds nothing in the content', async (how) => {
    const { Late } = make()
    const on = signal(false)
    const written = signal(0)
    let built = 0
    const Wait = () => {
      onUnmount(() => written.update((n) => n + 1))

      return h('i', null, 'wait')
    }
    const Content = (props: { written: number }) => {
      built++

      return h('b', null, props.written, h(Late, null))
    }
    const page = () => h(Suspense, { fallback: h(Wait, null) }, h('main', null, () => (on() ? h(Content, { written: written() }) : null)))
    if (how === 'hydrated') el.innerHTML = await renderToString(page())
    const unmount = how === 'hydrated' ? hydrateRoot(el, page()) : mount(page(), el)
    on.set(true)
    expect([html(), built]).toEqual(['<i>wait</i>', 1])
    unmount()
    expect([html(), built, written.peek()]).toEqual(['', 1, 1])
    el.textContent = ''
  })

  it.each(['mounted', 'hydrated'])('the whole page leaves (%s): nothing that waited is put on it once more', async (how) => {
    const { Late } = make()
    const on = signal(false)
    const seen: string[] = []
    const tag = `x-seen-${++tags}`
    customElements.define(tag, class extends HTMLElement {
      connectedCallback() {
        seen.push('on the page')
      }
    })
    const page = () => boundary(() => (on() ? h(Late, null) : null), h(tag, null))
    if (how === 'hydrated') el.innerHTML = await renderToString(page())
    const unmount = how === 'hydrated' ? hydrateRoot(el, page()) : mount(page(), el)
    on.set(true)
    expect(html()).toBe('<i>wait</i>')
    seen.length = 0
    unmount()
    expect(seen).toEqual([])
    expect(html()).toBe('')
    el.textContent = ''
  })
})
