/**
 * A custom element that answers an attribute by adding content of its own keeps that
 * content beside what the page puts into it, mounted and hydrated. The attribute is set
 * once the element's content stands: by the compiled template, or by `_customSpread`
 * while the page is hydrated. Real source through each compiler backend; the same shapes
 * run in Chromium in `custom-element-own-content.browser.test.tsx`.
 */
import * as core from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import * as server from '@pyreon/runtime-server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as dom from '../index'
import { backends, type Compile, evalApp } from './_compiled-app'

type AppProps = { v: unknown; a: { b: unknown }; rest: Record<string, unknown> }

let tags = 0
const open: (() => void)[] = []

afterEach(() => {
  for (const close of open.splice(0)) close()
  vi.restoreAllMocks()
})

/** An element that adds `+` in front or at the end when its `state` becomes "open". */
function defineAdding(where: 'prepend' | 'append'): string {
  const tag = `x-own-${++tags}`
  customElements.define(
    tag,
    class extends HTMLElement {
      static observedAttributes = ['state']

      attributeChangedCallback(_name: string, _before: string | null, now: string | null) {
        if (now === 'open') this[where](document.createElement('hr'))
      }
    },
  )

  return tag
}

const build = (compile: Compile, tag: string, body: string, target: 'client' | 'templates', scope: object = {}): core.ComponentFn<AppProps> =>
  evalApp(compile(`const Kid = () => <b>v</b>\nconst same = (s) => s\nconst App = (props) => { let v = props.v; const c = props.a.b; return <main>${body.replaceAll('x-el', tag)}</main> }`, target), {
    ...scope,
  }) as unknown as core.ComponentFn<AppProps>

const SHAPES: [name: string, body: string][] = [
  ['an attribute from a prop', '<x-el state={props.a.b}>{v}</x-el>'],
  ['an attribute from a prop, and a component', '<x-el state={props.a.b}><Kid /></x-el>'],
  ['an attribute from a call', '<x-el state={same(props.a.b)}>{v}</x-el>'],
  ['an attribute from a call, and a component', '<x-el state={same(props.a.b)}><Kid /></x-el>'],
  ['an attribute from a const', '<x-el state={c}>{v}</x-el>'],
  ['an attribute from a ternary', "<x-el state={props.a.b === 'open' ? 'open' : 'closed'}>{v}</x-el>"],
  ['an attribute from a template string', '<x-el state={`${props.a.b}`}>{v}</x-el>'],
  ['an attribute from a prop, and a key', '<x-el key="k" state={props.a.b}>{v}</x-el>'],
  ['a spread', '<x-el {...props.rest}>{v}</x-el>'],
  ['a spread of a call', '<x-el {...same(props.rest)}>{v}</x-el>'],
  ['a spread and a component', '<x-el {...props.rest}><Kid /></x-el>'],
  ['a spread, a name before and after it', '<x-el id="i" {...props.rest} lang="en">{v}</x-el>'],
]

const VALUES: [name: string, make: () => unknown][] = [
  ['an element', () => core.h('b', null, 'v')],
  ['a text', () => 'v'],
  ['a list', () => [core.h('b', null, 'v'), core.h('i', null, 'w')]],
]

const props = (v: unknown, state: unknown): AppProps => ({ v, a: { b: state }, rest: { state } })
const inside = (el: Element): string => el.innerHTML.replace(/<!--.*?-->/g, '')

describe.each(backends)('%s', (name, compile) => {
  // Without the option that `@pyreon/vite-plugin` sets, an element that holds a component is no
  // template. Like a hand-written `h()`, it sets its attributes first and loses the addition when
  // it is hydrated, unless they come from a spread.
  const isPlainH = name.includes('h() path')
  const shapes = SHAPES.filter(([, body]) => !isPlainH || !body.includes('<Kid />') || body.includes('...'))

  describe.each(shapes)('%s', (_shape, body) => {
    it.each(VALUES)('%s: what the element adds stays, and the nodes of the server too', async (_value, make) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      for (const where of ['prepend', 'append'] as const) {
        const tag = defineAdding(where)
        const html = await server.renderToString(core.h(build(compile, tag, body, 'templates'), props(make(), 'closed')))
        const host = document.createElement('div')
        document.body.append(host)
        host.innerHTML = html
        const el = host.querySelector(tag) as Element
        const sent = [...el.childNodes].filter((n) => n.nodeType !== 8)
        const own = inside(el)
        open.push(dom.hydrateRoot(host, core.h(build(compile, tag, body, 'client'), props(make(), 'open'))))
        expect(host.querySelector(tag)).toBe(el)
        expect(inside(el)).toBe(where === 'prepend' ? `<hr>${own}` : `${own}<hr>`)
        for (const node of sent) expect(node.parentNode).toBe(el)

        const fresh = document.createElement('div')
        document.body.append(fresh)
        open.push(dom.mount(core.h(build(compile, tag, body, 'client'), props(make(), 'open')), fresh))
        const mounted = inside(fresh.querySelector(tag) as Element)
        expect(mounted.replace('<hr>', '')).toBe(own)
        expect(mounted).toContain('<hr>')
        host.remove()
        fresh.remove()
      }
    })
  })

  it('a hydrated spread stays live, and ends with the element', async () => {
    const tag = defineAdding('append')
    const body = '<x-el {...rest()}>{v}</x-el>'
    const state = signal('closed')
    const seen: (Element | null)[] = []
    const ref = (el: Element | null) => seen.push(el)
    const rest = () => ({ state: state(), title: `t ${state()}`, ref })
    const html = await server.renderToString(core.h(build(compile, tag, body, 'templates', { rest: () => ({ state: 'closed' }) }), props('v', '')))
    const host = document.createElement('div')
    host.innerHTML = html
    const el = host.querySelector(tag) as Element
    const end = dom.hydrateRoot(host, core.h(build(compile, tag, body, 'client', { rest }), props('v', '')))
    expect(el.getAttribute('title')).toBe('t closed')
    expect(seen).toEqual([el])
    state.set('open')
    expect(el.getAttribute('title')).toBe('t open')
    expect(inside(el)).toBe('v<hr>')
    end()
    expect(seen).toEqual([el, null])
    state.set('closed')
    expect(el.getAttribute('title')).toBe('t open')
  })

  it.each(['div', 'x-shown-twice'])('a <%s> with a spread that is shown twice: each copy is live until it goes', async (tag) => {
    const title = signal('a')
    const one = signal(true)
    const two = signal(true)
    const source = `const App = (props) => { const el = <${tag} {...rest()}>{props.v}</${tag}>
      return <main><p>{() => (one() ? el : null)}</p><p>{() => (two() ? el : null)}</p></main> }`
    const app = (target: 'client' | 'templates') =>
      core.h(evalApp(compile(source, target), { rest: () => ({ title: title() }), one, two }) as unknown as core.ComponentFn<AppProps>, props('v', ''))
    const host = document.createElement('div')
    host.innerHTML = await server.renderToString(app('templates'))
    const end = dom.hydrateRoot(host, app('client'))
    const now = () => [...host.querySelectorAll('[title]')].map((el) => el.getAttribute('title'))
    expect(now()).toEqual(['a', 'a'])
    title.set('b')
    expect(now()).toEqual(['b', 'b'])
    two.set(false)
    title.set('c')
    expect(now()).toEqual(['c'])
    two.set(true)
    one.set(false)
    title.set('d')
    expect(now()).toEqual(['d'])
    const left = host.querySelector('[title]')
    end()
    title.set('e')
    expect(left?.getAttribute('title')).toBe('d')
  })

  it('a child that calls a listener of the spread while it is hydrated is heard', async () => {
    const tag = defineAdding('append')
    const body = '<x-el {...rest()}><Tab /></x-el>'
    const heard: string[] = []
    const Tab = (own: { side?: string }) => {
      core.onMount(() => void document.querySelector(`${tag} i`)?.dispatchEvent(new CustomEvent('register', { bubbles: true })))

      return core.h('i', null, own.side ?? 'tab')
    }
    const rest = () => ({ state: 'open', onRegister: () => heard.push('register') })
    const host = document.createElement('div')
    document.body.append(host)
    host.innerHTML = await server.renderToString(core.h(build(compile, tag, body, 'templates', { rest: () => ({ state: 'closed' }), Tab }), props('v', '')))
    open.push(dom.hydrateRoot(host, core.h(build(compile, tag, body, 'client', { rest, Tab }), props('v', ''))))
    expect(heard).toEqual(['register'])
    expect(inside(host.querySelector(tag) as Element)).toBe('<i>tab</i><hr>')
    host.remove()
  })

  it('a live attribute follows its signal, also behind a function, and ends with the element', async () => {
    const tag = defineAdding('append')
    const state = signal('closed')
    const body = "<x-el state={read('a')} lang={pick('a')} class={() => state()}>{v}</x-el>"
    const scope = { state, read: () => state(), pick: () => () => state() }
    const run = (target: 'client' | 'templates') => core.h(build(compile, tag, body, target, scope), props('v', ''))
    const host = document.createElement('div')
    host.innerHTML = await server.renderToString(run('templates'))
    const el = host.querySelector(tag) as Element
    const end = dom.hydrateRoot(host, run('client'))
    const now = () => [el.getAttribute('state'), el.getAttribute('lang'), el.className]
    expect(now()).toEqual(['closed', 'closed', 'closed'])
    state.set('open')
    expect(now()).toEqual(['open', 'open', 'open'])
    expect(inside(el)).toBe('v<hr>')
    end()
    state.set('later')
    expect(now()).toEqual(['open', 'open', 'open'])
  })

  it('a call in an attribute still runs before the component inside', async () => {
    const tag = defineAdding('append')
    const run = (target: 'client' | 'templates', order: string[]) =>
      build(compile, tag, "<x-el id={'l-' + next('attribute')} state={props.a.b}><Inner /></x-el>", target, {
        next: (what: string) => order.push(what),
        Inner: () => core.h('i', null, String(order.push('component'))),
      })
    const onServer: string[] = []
    await server.renderToString(core.h(run('templates', onServer), props('v', 'closed')))
    const inBrowser: string[] = []
    open.push(dom.mount(core.h(run('client', inBrowser), props('v', 'closed')), document.createElement('div')))
    expect(onServer).toEqual(['attribute', 'component'])
    expect(inBrowser).toEqual(onServer)
  })
})
