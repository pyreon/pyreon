/**
 * The server and the browser give one element different styles: a stored setting,
 * the window size, or a mistake. The page then has the style of the browser, as
 * after a fresh mount, and nothing of the server's.
 */
import { transformJSX } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import { h, onMount } from '@pyreon/core'
import { _bind, renderEffect, type Signal, signal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { query } from '@pyreon/test-utils'
import { transformSync } from 'esbuild'
import { describe, expect, it, vi } from 'vitest'
import * as dom from '../index'
import { hydrateRoot, mount } from '../index'

const internals = (from: object): Record<string, unknown> =>
  Object.fromEntries(Object.entries(from).filter(([name]) => name.startsWith('_')))

function compile(source: string, isOn: Signal<boolean>, ssr: boolean): () => unknown {
  const { code } = transformJSX(source, 'case.tsx', { ...(ssr ? { ssr: true } : {}), knownSignals: ['isOn'] })
  const plain = transformSync(code.replace(/^import[^\n]*\n/gm, ''), { loader: 'jsx', jsx: 'transform', jsxFactory: 'h' }).code
  const all = { ...internals(dom), ...internals(core), _bind, renderEffect, h, onMount, isOn }

  return new Function(...Object.keys(all), `${plain}\nreturn App`)(...Object.values(all)) as () => unknown
}

const STYLES: Record<string, [browser: string, server: string]> = {
  'nothing instead of an object': ['undefined', "{ display: 'none' }"],
  'nothing instead of a text': ['null', "'display: none'"],
  'an object with less': ["{ color: 'red' }", "{ color: 'blue', opacity: 0 }"],
  'an object instead of a text': ["{ color: 'red' }", "'color: blue; opacity: 0'"],
  'a text instead of an object': ["'color: red'", "{ color: 'blue', opacity: 0 }"],
  'an object of nothing': ['{ opacity: undefined }', '{ opacity: 0 }'],
  'a longer name': ['{ marginTop: 4 }', '{ margin: 9 }'],
  'the same': ["{ color: 'red' }", "{ color: 'red' }"],
}

const WAYS: Record<string, (style: string) => string> = {
  'an attribute': (style) => `const App = () => <main><p style={${style}}>a</p></main>`,
  'the root of a component': (style) => `const App = () => <p style={${style}}>a</p>`,
  'a prop': (style) => `const Kid = (props) => <p style={props.style}>a</p>\nconst App = () => <main><Kid style={${style}} /></main>`,
  'a spread': (style) => `const App = () => <main><p {...{ style: ${style} }}>a</p></main>`,
  'a function without the compiler': (style) => `const App = () => h('main', null, h('p', { style: () => ${style} }, 'a'))`,
  'a new element without the compiler': (style) => `const App = () => h('main', null, () => h('p', { style: ${style} }, 'a'))`,
}

/** The style after a fresh mount in this state. */
function freshStyle(source: string, on: boolean): string {
  const host = document.createElement('div')
  mount(h(compile(source, signal(on), false) as never, null), host)

  return styleIn(host)
}

const cases = Object.keys(STYLES).flatMap((style) => Object.keys(WAYS).map((way) => [style, way] as const))
const styleIn = (host: HTMLElement): string => query<HTMLElement>(host, 'p').style.cssText

async function hydrate(source: string, inBrowser = true): Promise<{ host: HTMLElement; sent: Element; isOn: Signal<boolean>; fresh: HTMLElement }> {
  const host = document.createElement('div')
  host.innerHTML = await renderToString(h(compile(source, signal(false), true) as never, null) as never)
  const sent = query(host, 'p')
  const isOn = signal(inBrowser)
  hydrateRoot(host, h(compile(source, isOn, false) as never, null))
  const fresh = document.createElement('div')
  mount(h(compile(source, inBrowser ? isOn : signal(false), false) as never, null), fresh)

  return { host, sent, isOn, fresh }
}

describe('a style of the server that the browser gives differently', () => {
  it.each(cases)('%s, in %s', async (style, way) => {
    const [browser, server] = STYLES[style]!
    const source = WAYS[way]!(`isOn() ? ${browser} : ${server}`)
    const { host, sent, isOn, fresh } = await hydrate(source)
    expect(query(host, 'p')).toBe(sent)
    for (const on of [true, false, true]) {
      isOn.set(on)
      for (const page of [host, fresh]) expect(styleIn(page)).toBe(freshStyle(source, on))
    }
  })

  it('what someone else sets on the element afterwards stays', async () => {
    const { host, isOn } = await hydrate(WAYS['an attribute']!("isOn() ? { color: 'red' } : undefined"))
    query<HTMLElement>(host, 'p').style.setProperty('width', '40px')
    isOn.set(false)
    expect(styleIn(host)).toBe('width: 40px;')
  })

  // `onMount` runs while hydrating, so the second write to the element does too.
  const measured = (first: string): string => `const App = () => {
    let el
    onMount(() => { el.style.width = '40px'; isOn.set(true) })
    return <main><p ref={(node) => { el = node }} style={${first}}>a</p></main>
  }`

  it.each([
    'isOn() ? { color: "red" } : undefined',
    'isOn() ? { color: "red" } : null',
    'isOn() ? { color: "red" } : {}',
    'isOn() ? { color: "red" } : { opacity: undefined }',
    'isOn() && { color: "red" }',
    'isOn() ? { color: "red" } : { opacity: 0 }',
  ])('what onMount sets stays when the style changes with it: %s', async (first) => {
    const { host, fresh } = await hydrate(measured(first), false)
    expect(styleIn(host)).toBe('width: 40px; color: red;')
    expect(styleIn(fresh)).toBe('width: 40px; color: red;')
  })

  it('what onMount sets stays when a spread gets its style with it', async () => {
    const { host, fresh } = await hydrate(`const App = () => {
      let el
      onMount(() => { el.style.width = '40px'; isOn.set(true) })
      return <main><p ref={(node) => { el = node }} {...(isOn() ? { style: { color: 'red' } } : {})}>a</p></main>
    }`, false)
    expect(styleIn(host)).toBe('width: 40px; color: red;')
    expect(styleIn(fresh)).toBe('width: 40px; color: red;')
  })

  it.each(['red !important', 'red ! IMPORTANT ', 'red!important'])('"%s" is important, as in the markup of the server', async (color) => {
    const { host, isOn, fresh } = await hydrate(WAYS['an attribute']!(`isOn() ? { color: '${color}' } : { color: 'blue' }`))
    for (const page of [host, fresh]) expect(styleIn(page)).toBe('color: red !important;')
    isOn.set(false)
    for (const page of [host, fresh]) expect(styleIn(page)).toBe('color: blue;')
  })

  it('what was set on a page that runs already stays when another part hydrates', async () => {
    const isOn = signal(false)
    const running = document.createElement('div')
    mount(h(compile(WAYS['an attribute']!('isOn() ? { color: "red" } : undefined'), isOn, false) as never, null), running)
    query<HTMLElement>(running, 'p').style.width = '40px'

    const island = document.createElement('div')
    island.innerHTML = '<b>a</b>'
    hydrateRoot(island, h(compile('const App = () => { onMount(() => isOn.set(true)); return <b>a</b> }', isOn, false) as never, null))
    expect(styleIn(running)).toBe('width: 40px; color: red;')
  })

  // `__html: ''`: the page does not know what is in the element, so hydration leaves it to the part inside.
  it('what was set on a part that runs already stays when the page around it hydrates', () => {
    const isOn = signal(true)
    const page = document.createElement('div')
    page.innerHTML = '<main><section><p style="opacity: 0">a</p></section></main>'
    hydrateRoot(query(page, 'section'), h('p', { style: () => (isOn() ? { color: 'red' } : { color: 'blue' }) }, 'a'))
    query<HTMLElement>(page, 'p').style.width = '40px'
    hydrateRoot(page, h('main', null, h('section', { dangerouslySetInnerHTML: { __html: '' } })))
    isOn.set(false)
    expect(styleIn(page)).toBe('color: blue; width: 40px;')
  })

  it.each(['lazy', 'async'])('in a part that hydrates later (%s): the browser\'s, and what someone sets then stays', async (kind) => {
    const isOn = signal(true)
    const Part: core.ComponentFn = () => h('p', { style: () => (isOn() ? { color: 'red' } : undefined) }, 'a')
    let land!: () => void
    const code = new Promise<void>((done) => (land = done))
    const lazyPart = async (): Promise<{ default: core.ComponentFn }> => {
      await code

      return { default: Part }
    }
    const asyncPart = async (): Promise<core.VNodeChild> => {
      await code

      return h(Part, null)
    }
    const Later: unknown = kind === 'lazy' ? core.lazy(lazyPart) : asyncPart
    const [open, close] = kind === 'lazy' ? ['<!--$-->', '<!--/$-->'] : ['<!--$pas-->', '<!--$pae-->']
    const host = document.createElement('div')
    host.innerHTML = `<main>${open}<p style="display: none">a</p>${close}</main>`
    hydrateRoot(host, h('main', null, h(Later as never, null)))
    expect(styleIn(host)).toBe('display: none;')
    land()
    await vi.waitFor(() => expect(styleIn(host)).toBe('color: red;'))
    query<HTMLElement>(host, 'p').style.width = '40px'
    isOn.set(false)
    expect(styleIn(host)).toBe('width: 40px;')
  })

  const OTHERS: Record<string, string> = {
    'a ref before it': "const App = () => <main><p ref={(el) => { el.style.width = '40px' }} style={isOn() ? { color: 'red' } : { color: 'blue', opacity: 0 }}>a</p></main>",
    'a ref after it': "const App = () => <main><p style={isOn() ? { color: 'red' } : { color: 'blue', opacity: 0 }} ref={(el) => { el.style.width = '40px' }}>a</p></main>",
    'a ref, without the compiler': "const App = () => h('p', { ref: (el) => { el.style.width = '40px' }, style: () => (isOn() ? { color: 'red' } : { opacity: 0 }) }, 'a')",
    'a text before a spread': "const App = () => <main><p style=\"width: 40px\" {...{ style: isOn() ? { color: 'red' } : { opacity: 0 } }}>a</p></main>",
    'a text after a spread': "const App = () => <main><p {...{ style: isOn() ? { color: 'red' } : { opacity: 0 } }} style=\"width: 40px\">a</p></main>",
    'an object before a spread': "const App = () => <main><p style={{ width: 40 }} {...{ style: isOn() ? { color: 'red' } : { opacity: 0 } }}>a</p></main>",
    'an object after a spread': "const App = () => <main><p {...{ style: isOn() ? { color: 'red' } : { opacity: 0 } }} style={{ width: 40 }}>a</p></main>",
    'a spread of nothing after it': "const App = () => <main><p style={isOn() ? { color: 'red' } : { opacity: 0 }} {...{ title: 'x' }}>a</p></main>",
  }

  it.each(Object.keys(OTHERS))('beside %s: as after a fresh mount', async (name) => {
    const { host, isOn, fresh } = await hydrate(OTHERS[name]!)
    expect(styleIn(host)).toBe(styleIn(fresh))
    isOn.set(false)
    expect(styleIn(host)).toBe(styleIn(fresh))
    isOn.set(true)
    expect(styleIn(host)).toBe(styleIn(fresh))
  })
})

describe('a style that is an object or nothing', () => {
  /** An element with a width that somebody else set, and its style, which goes from one object to another. */
  function change(from: Record<string, unknown>, to: Record<string, unknown>): string {
    const style = signal(from)
    const host = document.createElement('div')
    mount(h('p', { style: () => style() }, 'a'), host)
    query<HTMLElement>(host, 'p').style.width = '40px'
    style.set(to)

    return styleIn(host)
  }

  it('a null takes away what somebody else has set, a name that is not there does not', () => {
    expect(change({ color: 'red' }, { color: 'blue', width: null })).toBe('color: blue;')
    expect(change({ color: 'red' }, { color: 'blue' })).toBe('color: blue; width: 40px;')
  })

  it.each([false, true, null, undefined])('a value of %s is not set', (nothing) => {
    expect(change({ color: 'red' }, { color: nothing })).toBe('width: 40px;')
    expect(change({ '--accent': 'red' }, { '--accent': nothing })).toBe('width: 40px;')
  })

  it.each(['false', 'null', 'undefined', '0', '{}'])('%s takes the object away again', (nothing) => {
    const isOn = signal(true)
    const host = document.createElement('div')
    mount(h(compile(WAYS['an attribute']!(`isOn() ? { color: 'red' } : ${nothing}`), isOn, false) as never, null), host)
    query<HTMLElement>(host, 'p').style.width = '40px'
    expect(styleIn(host)).toBe('color: red; width: 40px;')
    isOn.set(false)
    expect(styleIn(host)).toBe('width: 40px;')
    isOn.set(true)
    expect(styleIn(host)).toBe('width: 40px; color: red;')
  })
})
