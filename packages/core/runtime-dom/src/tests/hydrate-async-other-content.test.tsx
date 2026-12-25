/**
 * An async component in a place where the server rendered something else, or nothing. What
 * stands there stays until the component has something to show. Then the page is what a fresh
 * mount renders, and the difference is reported. What stands beside the place works at once.
 *
 * Each page is one JSX source, written with `h()` and compiled; `C` says which side renders
 * it. In a browser a component waits at `load(name)` until the test calls `arrive(name)`.
 * Seeded pages: `hydrate-other-content-fuzz.test.tsx`. In Chromium, with typed text and
 * focus: `hydrated-region.browser.test.tsx`.
 */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { _browserSignal } from '@pyreon/reactivity/internal'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { hydrateRoot, mount, onHydrationMismatch } from '../index'
import { backends, type Compile, evalApp } from './_compiled-app'

const open: (() => void)[] = []

afterEach(() => {
  for (const close of open.splice(0).toReversed()) close()
  vi.restoreAllMocks()
})

const clean = (el: Element): string => el.innerHTML.replace(/<!--.*?-->/g, '')

const settle = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve()
}

const PARTS = `
const A = async () => { await load('A'); return <b>a</b> }
const B = async () => { await load('B'); return <em>b</em> }
const Two = async () => { await load('Two'); return <><b>a</b><i>i</i></> }
const None = async () => { await load('None'); return null }
const Fails = async () => { await load('Fails'); throw new Error('no answer') }
const Button = async () => { await load('Button'); return <button onClick={click}>{() => text()}</button> }
const Sync = () => <b>sync</b>
const Lazy = lazy(async () => { await load('Lazy'); return { default: () => <b>lazy</b> } })
`

/** Hydrate the page `App` of `source`, with the signals of `scope` in the browser and what `edit` makes of the server's HTML. */
async function hydrate(compile: Compile, source: string, scope: () => object = () => ({}), edit = (html: string) => html) {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const errors: string[] = []
  vi.spyOn(console, 'error').mockImplementation((...said: unknown[]) => void errors.push(said.join(' ')))
  const gates = new Map<string, PromiseWithResolvers<void>>()
  const gate = (name: string) => {
    if (!gates.has(name)) gates.set(name, Promise.withResolvers<void>())

    return gates.get(name) as PromiseWithResolvers<void>
  }
  const click = vi.fn()
  const page = (client: boolean, given: object) =>
    h(evalApp(compile(PARTS + source, client ? 'client' : 'server'), {
      on: signal(false), text: signal('text'), click, load: (name: string) => client && gate(name).promise, ...given, C: client,
    }) as never, null)
  const host = document.createElement('div')
  const fresh = document.createElement('div')
  document.body.append(host, fresh)
  open.push(() => host.remove(), () => fresh.remove())
  host.innerHTML = edit(await renderToString(page(false, {})))
  const sent = [...host.querySelectorAll('*')]
  const reports: string[] = []
  open.push(onHydrationMismatch(({ actual, expected }) => reports.push(`${actual} -> ${expected}`)))
  const given = scope()
  const end = hydrateRoot(host, page(true, given))
  let endFresh = () => {}

  return {
    host,
    click,
    errors,
    reports,
    page: () => clean(host),
    /** Which elements of the page are still the server's. */
    kept: () => sent.filter((el) => host.contains(el)).map((el) => el.localName),
    /** These components have loaded. */
    arrive: async (...names: string[]) => {
      for (const name of names) gate(name).resolve()
      await settle()
    },
    /** What the browser renders by itself, once all has loaded. */
    fresh: async () => {
      endFresh = mount(page(true, scope()), fresh)
      for (const { resolve } of gates.values()) resolve()
      await settle()

      return clean(fresh)
    },
    end: () => {
      end()
      endFresh()

      return host.innerHTML
    },
  }
}

const writings: [string, Compile][] = [['h()', (source) => source], ...backends]
const ALL = ['A', 'B', 'Two', 'None', 'Lazy']
const inSuspense = '<Suspense fallback={<i>wait</i>}><Lazy /></Suspense>'

describe.each(writings)('%s', (writing, compile) => {
  // The first is what the browser renders, the second what the server rendered.
  it.each<[string, string, string]>([
    ['an async component for an element', '<A />', '<b>light</b>'],
    ['an async component for an element of another name', '<A />', '<span>x</span>'],
    ['an async component for nothing', '<A />', 'null'],
    ['an async component for a component', '<A />', '<Sync />'],
    ['an async component for a text', '<A />', "'text'"],
    ['an async component for a lazy one', '<A />', inSuspense],
    ['an element for an async component', '<b>dark</b>', '<A />'],
    ['nothing for an async component', 'null', '<A />'],
    ['a component for an async component', '<Sync />', '<A />'],
    ['a lazy component for an element', inSuspense, '<b>light</b>'],
    ['a lazy component without <Suspense> for an element', '<Lazy />', '<b>light</b>'],
    ['a lazy component for nothing', inSuspense, 'null'],
    ['an element for a lazy component', '<b>dark</b>', inSuspense],
    ['nothing for a lazy component', 'null', inSuspense],
  ])('%s', async (_what, browser, server) => {
    const places = [
      `{on() ? ${browser} : ${server}}`,
      `{() => (on() ? ${browser} : ${server})}`,
      `<Show when={() => on()} fallback={${server}}>${browser === 'null' ? '' : browser}</Show>`,
    ]
    for (const place of places) {
      for (const behind of ['', '<s>s</s>']) {
        for (const stored of [true, false]) {
          const on = () => (stored ? _browserSignal(signal(true), false) : signal(true))
          const r = await hydrate(compile, `const App = () => <main>${place}${behind}</main>`, () => ({ on: on() }))
          await r.arrive(...ALL)
          expect(r.page()).toBe(await r.fresh())
          expect(r.kept()).toEqual(expect.arrayContaining(behind === '' ? ['main'] : ['main', 's']))
          // With `h()` the first place reads `on` in the component itself, which no accessor can tell.
          if (stored && (place !== places[0] || writing !== 'h()')) expect(r.reports).toEqual([])
          if (!stored && server !== 'null') expect(r.reports.length).toBeGreaterThan(0)
          expect(r.end()).toBe('')
        }
      }
    }
  })

  // `at`: the page while the component is loading. What a later child of the place can want is not held back for it.
  it.each<{ what: string; browser: string; server: string; at: string; page: string; kept: string[] }>([
    { what: 'two async components for one element', browser: '<><A /><B /></>', server: '<b>light</b>', at: '<b>light</b>', page: '<b>a</b><em>b</em>', kept: [] },
    { what: 'an element behind it', browser: '<><A /><u>u</u></>', server: '<><i>x</i><u>u</u></>', at: '<i>x</i><u>u</u>', page: '<b>a</b><u>u</u>', kept: ['u'] },
    { what: 'an element in front of it', browser: '<><u>u</u><A /></>', server: '<><u>u</u><i>x</i></>', at: '<u>u</u><i>x</i>', page: '<u>u</u><b>a</b>', kept: ['u'] },
    { what: 'a component behind it', browser: '<><A /><Sync /></>', server: '<><i>x</i><b>sync</b></>', at: '<b>sync</b>', page: '<b>a</b><b>sync</b>', kept: ['b'] },
    { what: 'it shows one element more', browser: '<Two />', server: '<b>a</b>', at: '<b>a</b>', page: '<b>a</b><i>i</i>', kept: ['b'] },
    { what: 'it shows nothing', browser: '<None />', server: '<b>light</b>', at: '<b>light</b>', page: '', kept: [] },
    { what: 'a list was there', browser: '<A />', server: '<For each={[1, 2]} by={(n) => n}>{(n) => <p>{n}</p>}</For>', at: '<p>1</p><p>2</p>', page: '<b>a</b>', kept: [] },
    { what: 'another async component was there', browser: '<Two />', server: '<B />', at: '<em>b</em>', page: '<b>a</b><i>i</i>', kept: [] },
  ])('$what', async ({ browser, server, at, page, kept }) => {
    const r = await hydrate(compile, `const App = () => <main><q>q</q>{() => (C ? ${browser} : ${server})}<s>s</s></main>`)
    const around = (inside: string) => `<main><q>q</q>${inside}<s>s</s></main>`
    await settle()
    expect(r.page()).toBe(around(at))
    await r.arrive(...ALL)
    expect(r.page()).toBe(around(page))
    expect(r.page()).toBe(await r.fresh())
    expect(r.kept()).toEqual(expect.arrayContaining(['main', 'q', 's', ...kept]))
    expect(r.reports.length).toBeGreaterThan(0)
    expect(r.end()).toBe('')
  })

  it('an async component on the server only: what stands behind the component keeps its elements', async () => {
    for (const shown of ['null', "'text'", "' '", '<u>u</u>']) {
      const r = await hydrate(compile, `const One = () => (C ? ${shown} : <A />); const App = () => <main><q>q</q><One /><s id="s"><input type="text" />s</s></main>`)
      expect(r.kept()).toEqual(['main', 'q', 's', 'input'])
      expect(r.page()).toBe(await r.fresh())
      expect(r.reports.length).toBeGreaterThan(0)
      expect(r.end()).toBe('')
    }
  })

  it('in one row of a list, and as the row', async () => {
    for (const [row, second] of [['<li><A /></li>', '<li><b>a</b></li>'], ['<A />', '<b>a</b>']]) {
      const r = await hydrate(compile, `const App = () => <ul><For each={[1, 2, 3]} by={(n) => n}>{(n) => (n === 2 && C ? ${row} : <li>{n}</li>)}</For></ul>`)
      await r.arrive('A')
      expect(r.page()).toBe(`<ul><li>1</li>${second}<li>3</li></ul>`)
      expect(r.page()).toBe(await r.fresh())
      expect(r.kept()).toEqual(expect.arrayContaining(['ul', 'li', 'li']))
      expect(r.end()).toBe('')
    }
  })

  it('two of them that arrive in the other order', async () => {
    const r = await hydrate(compile, 'const App = () => <main>{() => (C ? <A /> : <i>x</i>)}<q>q</q>{() => (C ? <B /> : <u>y</u>)}</main>')
    await r.arrive('B')
    expect(r.page()).toBe('<main><i>x</i><q>q</q><em>b</em></main>')
    expect(r.kept()).toEqual(['main', 'i', 'q'])
    await r.arrive('A')
    expect(r.page()).toBe('<main><b>a</b><q>q</q><em>b</em></main>')
    expect(r.kept()).toEqual(['main', 'q'])
    expect(r.end()).toBe('')
  })

  it('what stands beside it works while it is loading, and it works once it is there', async () => {
    const text = signal('text')
    const source = 'const App = () => <main><button onClick={click}>{() => text()}</button>{C ? <Button /> : <button>sent</button>}</main>'
    const r = await hydrate(compile, source, () => ({ text }))
    const [beside, sent] = r.host.querySelectorAll('button')
    text.set('new')
    beside?.click()
    expect(r.page()).toBe('<main><button>new</button><button>sent</button></main>')
    expect(r.click).toHaveBeenCalledTimes(1)
    // Nothing of the page is bound to it yet.
    sent?.click()
    expect(r.click).toHaveBeenCalledTimes(1)
    await r.arrive('Button')
    expect(r.page()).toBe('<main><button>new</button><button>new</button></main>')
    r.host.querySelectorAll('button')[1]?.click()
    expect(r.click).toHaveBeenCalledTimes(2)
    text.set('last')
    expect(r.page()).toBe('<main><button>last</button><button>last</button></main>')
    expect(r.end()).toBe('')
  })

  it('the accessor shows something else before it arrives', async () => {
    const show = signal(true)
    const r = await hydrate(compile, 'const App = () => <main>{() => (C ? (show() ? <A /> : <em>off</em>) : <i>x</i>)}<s>s</s></main>', () => ({ show }))
    expect(r.page()).toBe('<main><i>x</i><s>s</s></main>')
    show.set(false)
    expect(r.page()).toBe('<main><em>off</em><s>s</s></main>')
    await r.arrive('A')
    expect(r.page()).toBe('<main><em>off</em><s>s</s></main>')
    show.set(true)
    await settle()
    expect(r.page()).toBe('<main><b>a</b><s>s</s></main>')
    expect(r.end()).toBe('')
  })

  it('the page ends before it arrives', async () => {
    const r = await hydrate(compile, 'const App = () => <main>{C ? <A /> : <i>x</i>}<s>s</s></main>')
    expect(r.page()).toBe('<main><i>x</i><s>s</s></main>')
    expect(r.end()).toBe('')
    await r.arrive('A')
    expect(r.host.innerHTML).toBe('')
    expect(r.errors).toEqual([])
  })

  it('one that fails leaves what the server rendered, and its error is reported', async () => {
    const r = await hydrate(compile, 'const App = () => <main>{C ? <Fails /> : <i>x</i>}<s>s</s></main>')
    await r.arrive('Fails')
    expect(r.page()).toBe('<main><i>x</i><s>s</s></main>')
    expect(r.errors.join()).toContain('<Fails> async hydration rejected')
    expect(r.errors.join()).toContain('no answer')
    expect(r.kept()).toEqual(['main', 'i', 's'])
    expect(r.end()).toBe('')
  })

  it('one that fails in an <ErrorBoundary> gives its place to the fallback', async () => {
    const r = await hydrate(compile, 'const App = () => <main>{C ? <ErrorBoundary fallback={() => <em>failed</em>}><Fails /></ErrorBoundary> : <i>x</i>}<s>s</s></main>')
    await r.arrive('Fails')
    expect(r.page()).toBe('<main><em>failed</em><s>s</s></main>')
    expect(r.page()).toBe(await r.fresh())
    expect(r.end()).toBe('')
  })

  it('one that is the whole page and shows nothing leaves what the container holds, as any component does', async () => {
    for (const shown of ['null', '<None />', '<Around />', '<><None /></>']) {
      const r = await hydrate(compile, `const Around = async () => <None />; const App = () => (C ? ${shown} : <nav>of the site</nav>)`)
      await r.arrive('None')
      expect(r.page(), shown).toBe('<nav>of the site</nav>')
      expect(r.kept()).toEqual(['nav'])
      expect(r.reports).toEqual([])
    }
    // It shows something, or something else on the page does.
    for (const [shown, page] of [['<A />', '<b>a</b>'], ['<><None /><s>s</s></>', '<s>s</s>']]) {
      const r = await hydrate(compile, `const App = () => (C ? ${shown} : <nav>of the site</nav>)`)
      await r.arrive('A', 'None')
      expect(r.page()).toBe(page)
      expect(r.end()).toBe('')
    }
  })

  it('what a component that failed left stays, also when the one behind it arrives', async () => {
    const parts = "const Broken = () => { if (C) throw new Error('broken'); return <i>x</i> }"
    for (const shown of ['<Sync />', '<A />']) {
      const r = await hydrate(compile, `${parts}; const App = () => <main><Broken />{C ? ${shown} : <u>u</u>}</main>`)
      await r.arrive('A')
      expect(r.page()).toBe(`<main><b>${shown === '<A />' ? 'a' : 'sync'}</b><i>x</i><u>u</u></main>`)
      expect(r.kept()).toEqual(['main', 'i', 'u'])
      expect(r.errors.join()).toContain('broken')
      expect(r.end()).toBe('')
    }
  })

  // Written by hand, by another server, or the comments were taken out on the way.
  it('HTML without the comments around it is taken over', async () => {
    const text = signal('text')
    const source = 'const App = () => <main><Button /><s>s</s></main>'
    const r = await hydrate(compile, source, () => ({ text }), (html) => html.replace(/<!--\$pa.*?-->/g, ''))
    await r.arrive('Button')
    expect(r.kept()).toEqual(['main', 'button', 's'])
    expect(r.reports).toEqual([])
    text.set('new')
    r.host.querySelector('button')?.click()
    expect(r.page()).toBe('<main><button>new</button><s>s</s></main>')
    expect(r.click).toHaveBeenCalledTimes(1)
    expect(r.end()).toBe('')
  })
})
