/**
 * A component that writes, while its list or its condition is built for the first
 * time, the signal that list or condition reads (#5499): a row that marks itself
 * as read, a panel that closes itself. The boundary was run again in the MIDDLE of
 * its first run, so two runs built the same content: rows 1,2,3,1, and one that
 * stayed on the page when the list was cleared. It now runs again after its first
 * run. The rule is the core's (`first-run-request.test.ts` in reactivity).
 *
 * Real source through the compiler: mounted, and hydrated from the server's page,
 * where the write comes during hydration only.
 */
import { transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import * as server from '@pyreon/runtime-server'
import { transformSync } from 'esbuild'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as dom from '../index'
import { bindPolymorphicText } from '../mount'

type Scope = Record<string, unknown>

interface App {
  App: () => core.VNodeChild
  list: reactivity.Signal<number[]>
  name: reactivity.Signal<string>
  go: () => void
}

const RUNTIME: Scope = { ...reactivity, ...core, ...server, ...dom, bindPolymorphicText }
delete RUNTIME.default

/** The app of `source`, which defines `App`, `list`, `name` and `go`. */
const compile = (source: string, ssr: boolean): App => {
  const { code } = transformJSX_JS(source, 'first.tsx', { ssr, templatizeComponentChildren: true })
  const js = transformSync(code.replace(/^import[^\n]*\n/gm, ''), { loader: 'tsx', jsx: 'transform', jsxFactory: 'h', jsxFragment: 'Fragment' }).code

  return new Function(...Object.keys(RUNTIME), `${js}\nreturn { App, list, name, go }`)(...Object.values(RUNTIME)) as App
}

let root: HTMLElement
let warnings: string[]

beforeEach(() => {
  root = document.createElement('div')
  document.body.append(root)
  warnings = []
  vi.spyOn(console, 'warn').mockImplementation((...args) => void warnings.push(String(args[0])))
})

afterEach(() => {
  root.remove()
  vi.restoreAllMocks()
})

/** Nothing is written before `go()`, so the server's page is the one before the write. */
const start = async (source: string, mode: 'mount' | 'hydrate'): Promise<App & { end: () => void }> => {
  const app = compile(source, false)
  if (mode === 'mount') {
    app.go()

    return { ...app, end: dom.mount(core.h(app.App, null), root) }
  }
  root.innerHTML = await server.renderToString(core.h(compile(source, true).App, null))
  app.go()

  return { ...app, end: dom.hydrateRoot(root, core.h(app.App, null)) }
}

const HEAD = `const list = signal([1, 2, 3])
const name = signal('Bob')
let on = false
const go = () => { on = true }
const mark = (when) => { if (on && when) list.update((l) => [...l]) }
`

const LISTS = {
  '<For>': '<For each={() => list()} by={(id) => id}>{(id) => <Row id={id} />}</For>',
  'a keyed .map()': '{list().map((id) => <Row key={id} id={id} />)}',
  'a keyed .map() in an accessor': '{() => list().map((id) => <Row key={id} id={id} />)}',
}

const WRITES = {
  'in the setup': 'mark(true)',
  'in onMount': 'onMount(() => { mark(true) })',
  'in an effect': 'effect(() => { mark(true) })',
  'in the setup of one row': 'mark(p.id === 2)',
  'in onMount of one row': 'onMount(() => { mark(p.id === 2) })',
}

describe.each(['mount', 'hydrate'] as const)('content that writes what its boundary reads, during the first run: %s', (mode) => {
  const rows = () => [...root.querySelectorAll('li')].map((li) => li.textContent).join()

  describe.each(Object.entries(LISTS))('%s', (_list, jsx) => {
    it.each(Object.entries(WRITES))('a row writes the list %s', async (_when, write) => {
      const { list, end } = await start(`${HEAD}const Row = (p) => { ${write}; return <li>{p.id}</li> }\nconst App = () => <ul>${jsx}</ul>`, mode)
      expect(rows()).toBe('1,2,3')
      list.set([3])
      expect(rows()).toBe('3')
      list.set([])
      expect(rows()).toBe('')
      list.set([4, 1, 2])
      expect(rows()).toBe('4,1,2')
      end()
      expect(root.querySelector('li')).toBeNull()
      expect(warnings).toEqual([])
    })
  })

  const CONDITIONS = {
    '<Show>': '<Show when={() => list().length > 0} fallback={<i>none</i>}><Panel /></Show>',
    'a ternary': '{list().length > 0 ? <Panel /> : <i>none</i>}',
    'a ternary in an accessor': '{() => (list().length > 0 ? <Panel /> : <i>none</i>)}',
  }

  describe.each(Object.entries(CONDITIONS))('%s', (_condition, jsx) => {
    it.each(['close()', 'onMount(() => { close() })', 'effect(() => { close() })'])('its content closes it: %s', async (write) => {
      const source = `${HEAD}const close = () => { if (on) { on = false; list.set([]) } }
const Panel = () => { ${write}; return <b>{name()}</b> }
const App = () => <div>${jsx}</div>`
      const { list, name, end } = await start(source, mode)
      expect(root.textContent).toBe('none')
      expect(name.debug().subscriberCount).toBe(0)
      list.set([1])
      name.set('Ann')
      expect(root.textContent).toBe('Ann')
      list.set([])
      expect(root.textContent).toBe('none')
      end()
      expect(list.debug().subscriberCount + name.debug().subscriberCount).toBe(0)
      expect(warnings).toEqual([])
    })
  })

  it('an error it causes in another part of the page does not stop the component', async () => {
    const reported: unknown[] = []
    reactivity.setErrorHandler((err) => void reported.push(err))
    // The effect writes in its first run, and breaks <Side> in the run it asked for.
    const source = `${HEAD}const step = signal(0)
const Side = () => <aside>{name().trim()}</aside>
const Page = () => {
  effect(() => { if (step() === 0) { if (on) step.set(1) } else name.set(null) })
  return <p>page {step()}</p>
}
const App = () => <div><Side /><Page /><footer>end</footer></div>`
    const { name, end } = await start(source, mode)
    expect([...root.querySelectorAll('p, footer')].map((el) => el.textContent)).toEqual(['page 1', 'end'])
    expect(reported).toHaveLength(1)
    name.set('Ann')
    expect(root.querySelector('aside')?.textContent).toBe('Ann')
    end()
    expect(name.debug().subscriberCount).toBe(0)
    reactivity.setErrorHandler((err) => console.error(err))
  })
})

/** An accessor that writes, in its first run, what it has read. Its first value is out of date then. */
const OLD_VALUES: [name: string, app: string, page: string, next: string][] = [
  ['<Show> that opens', 'const App = () => <div><Show when={() => f()} fallback={<i>no</i>}><b>yes</b></Show></div>', '<div><b>yes</b></div>', '<div><i>no</i></div>'],
  ['<Show> that closes', 'const App = () => <div><Show when={() => !f()} fallback={<i>no</i>}><b>yes</b></Show></div>', '<div><i>no</i></div>', '<div><b>yes</b></div>'],
  ['<Match>', 'const App = () => <div><Switch fallback={<i>no</i>}><Match when={() => f()}><b>yes</b></Match></Switch></div>', '<div><b>yes</b></div>', '<div><i>no</i></div>'],
  ['an element', 'const App = () => <div>{() => <b>{f()}</b>}</div>', '<div><b>1</b></div>', '<div><b>0</b></div>'],
  ['an element with the value of the run', 'const App = () => <div><i>a</i>{() => { const v = f(); return <b>{v}</b> }}<i>z</i></div>', '<div><i>a</i><b>1</b><i>z</i></div>', '<div><i>a</i><b>0</b><i>z</i></div>'],
  ['an array', 'const App = () => <div>{() => { const v = f(); return [<b>{v}</b>, v] }}</div>', '<div><b>1</b>1</div>', '<div><b>0</b>0</div>'],
  ['a component', 'const Row = (p) => <b>{p.v}</b>; const App = () => <div>{() => { const v = f(); return <Row v={v} /> }}</div>', '<div><b>1</b></div>', '<div><b>0</b></div>'],
  ['a text first, then an element', 'const App = () => <div>{() => { const v = f(); return v ? <b>{v}</b> : "text" }}</div>', '<div><b>1</b></div>', '<div>text</div>'],
  ['an element first, then a text', 'const App = () => <div>{() => { const v = f(); return v ? "text" : <b>{v}</b> }}</div>', '<div>text</div>', '<div><b>0</b></div>'],
  ['nothing first', 'const App = () => <div>{() => { const v = f(); return v ? <b>{v}</b> : null }}</div>', '<div><b>1</b></div>', '<div></div>'],
  ['what a component returns', 'const App = () => () => { const v = f(); return <b>{v}</b> }', '<b>1</b>', '<b>0</b>'],
]

describe('an accessor that writes what it reads, during its first run', () => {
  const HEAD = `const list = signal(0)
const name = signal('')
let on = true
const go = () => {}
const f = () => { const v = list(); if (on) { on = false; list.set(1) } return v }
`
  const counted = (source: string) => compile(HEAD + source, false) as unknown as Omit<App, 'list'> & { list: reactivity.Signal<number> }
  const page = () => root.innerHTML.replace(/<!--[^>]*-->/g, '')
  const WAYS: [string, (mount: () => void) => void][] = [
    ['mounted', (mount) => mount()],
    ['mounted in a batch', (mount) => reactivity.batch(mount)],
    ['mounted in an update', (mount) => {
      const open = reactivity.signal(false)
      reactivity.effect(() => { if (open()) reactivity.runUntracked(mount) })
      open.set(true)
    }],
  ]

  describe.each(WAYS)('%s', (_way, run) => {
    it.each(OLD_VALUES)('the page has the value of the run that followed: %s', (_name, source, first, next) => {
      const { App, list } = counted(source)
      let end = () => {}
      run(() => { end = dom.mount(core.h(App, null), root) })
      expect(page()).toBe(first)
      list.set(0)
      expect(page()).toBe(next)
      list.set(1)
      expect(page()).toBe(first)
      end()
      expect(root.childNodes).toHaveLength(0)
      expect(list.debug().subscriberCount).toBe(0)
    })
  })

  it('the accessor itself as the root', () => {
    const s = reactivity.signal(0)
    const end = dom.mount((() => {
      const v = s()
      if (v === 0) s.set(1)

      return core.h('b', null, v)
    }) as never, root)
    expect(page()).toBe('<b>1</b>')
    end()
    expect(root.childNodes).toHaveLength(0)
  })

  it('what the first run made ends with it', () => {
    const source = `const log = []; const App = () => <div>{() => {
  const v = f(); effect(() => { log.push('effect ' + v + ' ' + name()) }); onCleanup(() => { log.push('end ' + v) })
  return <b>{v}</b>
}}</div>; App.log = log`
    const { App, name } = counted(source)
    const { log } = App as unknown as { log: string[] }
    const end = dom.mount(core.h(App, null), root)
    expect(log).toEqual(['effect 0 ', 'end 0', 'effect 1 '])
    name.set('Ann')
    expect(log.slice(3)).toEqual(['effect 1 Ann'])
    end()
    expect(name.debug().subscriberCount).toBe(0)
  })

  const THROWS = {
    'an attribute': '<p title={g()}>x</p>',
    'a text': '<p>{g()}</p>',
    'a text next to another': '<p>a {g()}</p>',
    'an accessor': '<p>{() => g()}</p>',
    'an accessor with an element': '<p>{() => { g(); return <b>x</b> }}</p>',
  }

  it.each(Object.entries(THROWS))('its next run throws: the <ErrorBoundary> around it shows its fallback: %s', (_where, jsx) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const source = `const g = () => { if (f() > 0) throw new Error('second'); return 'ok' }
const Card = (p) => <section>{p.children}</section>
const Page = () => ${jsx}
const App = () => <div><ErrorBoundary fallback={() => <i>caught</i>}><Page /></ErrorBoundary></div>`
    const { App, list } = counted(source)
    const end = dom.mount(core.h(App, null), root)
    expect(page()).toBe('<div><i>caught</i></div>')
    expect(list.debug().subscriberCount).toBe(0)
    end()
    expect(root.childNodes).toHaveLength(0)
  })

  // An error in the first run of a place inside `{props.children}` is logged, whether or
  // not a write came before it (#5482). When that is fixed, this row joins the table above.
  it('its next run throws in the content of a component: it is logged, and nothing stays', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const source = `const Card = (p) => <section>{p.children}</section>
const App = () => <Card>{() => { if (f() > 0) throw new Error('second'); return <b>x</b> }}</Card>`
    const { App, list } = counted(source)
    const end = dom.mount(core.h(App, null), root)
    expect(page()).toBe('<section></section>')
    expect(error).toHaveBeenCalledTimes(1)
    expect(list.debug().subscriberCount).toBe(0)
    end()
  })

  it('its first run throws: the run it had asked for does not come', () => {
    const source = `const built = []
const Row = () => { built.push('row'); return <b>row</b> }
const Page = () => () => { if (f() === 0) throw new Error('first'); return <Row /> }
const App = () => <div><ErrorBoundary fallback={() => <i>{built.length} built</i>}><Page /></ErrorBoundary></div>`
    const { App, list } = counted(source)
    const end = dom.mount(core.h(App, null), root)
    expect(page()).toBe('<div><i>0 built</i></div>')
    expect(list.debug().subscriberCount).toBe(0)
    end()
  })
})

it('an accessor that shows nothing at first runs once for the update that fills it', () => {
  const source = `const list = signal(0), name = signal(''), go = () => {}, log = []
const App = () => <p>{() => {
  const v = list(); if (v === 0) return null
  effect(() => { log.push('effect ' + v + ' ' + name()) }); onCleanup(() => { log.push('end ' + v) })
  return <b>{v}</b>
}}</p>; App.log = log`
  const { App, list, name } = compile(source, false) as unknown as Omit<App, 'list'> & { list: reactivity.Signal<number> }
  const { log } = App as unknown as { log: string[] }
  const end = dom.mount(core.h(App, null), root)
  list.set(1)
  expect(log).toEqual(['effect 1 '])
  name.set('Ann')
  list.set(2)
  expect(log.slice(1)).toEqual(['effect 1 Ann', 'end 1', 'effect 2 Ann'])
  end()
  expect(log.slice(4)).toEqual(['end 2'])
  expect(name.debug().subscriberCount).toBe(0)
})
