/**
 * A component whose build throws ends every part it had finished: a child component, and a boundary with everything
 * in it. Once each, with its `onUnmount`, on every path that can build a page.
 */
import v8 from 'node:v8'
import vm from 'node:vm'
import * as Core from '@pyreon/core'
import { effect, getContextOwner, type Signal, signal } from '@pyreon/reactivity'
import { _of } from '@pyreon/reactivity/internal'
import * as Server from '@pyreon/runtime-server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { _bindText, _mountSlot, _tpl, bindPolymorphicText, hydrateRoot, KeepAlive, mount } from '../index'
import { compilePlainModule, lowerResidualJsx } from './plain-harness'

type Path = 'compiled' | 'h()'

interface World {
  log: string[]
  on: Signal<boolean>
  text: Signal<string>
  /** `true`: `boom()` throws. */
  armed: { now: boolean }
  App: Core.ComponentFn
  /** The same page as the server renders it. */
  html: () => Promise<string>
}

const PARTS = `
const boom = () => { if (armed.now) throw new Error('boom'); return 'fine' }
const Opener = () => { on.set(true); return null }
const Good = () => {
  log.push('setup')
  onUnmount(() => { log.push('unmount') })
  effect(() => { text() })
  return <u title={text()}>good</u>
}`

const SAFE = '<ErrorBoundary fallback={() => <b>failed</b>}><Bad /></ErrorBoundary>'

function world(path: Path, bad: string, extra: Record<string, unknown> = {}, page = SAFE): World {
  const w = { log: [] as string[], on: signal(false), text: signal('a'), armed: { now: true } }
  const { ErrorBoundary, For, Portal, Show, Suspense, onUnmount } = Core
  const names = { ...w, ErrorBoundary, For, Portal, Show, Suspense, onUnmount, KeepAlive, effect, mount, ...extra }
  const source = `${PARTS}
const Bad = () => { ${bad} }
export const App = () => ${page}`
  if (path === 'compiled') {
    const { exports, code } = compilePlainModule<{ App: Core.ComponentFn }>(source, ['App'], names)
    expect(code).toContain('_tpl(')
    const html = (): Promise<string> => {
      const server = compilePlainModule<{ App: Core.ComponentFn }>(source, ['App'], { ...Server, ...names }, { ssr: true })

      return Server.renderToString(Core.h(server.exports.App, null))
    }

    return { ...w, App: exports.App, html }
  }
  const { js, extra: runtime } = lowerResidualJsx(source)
  const deps = { ...names, ...runtime }
  const App = new Function(...Object.keys(deps), `${js.replace('export const App', 'const App').replace(/export\s*\{[^}]*\};?/, '')}\nreturn App`)(
    ...Object.values(deps),
  ) as Core.ComponentFn

  return { ...w, App, html: () => Server.renderToString(Core.h(App, null)) }
}

const readers = (s: Signal<never> | Signal<string> | Signal<boolean>): number => (s as Signal<string>).debug().subscriberCount

const undo: (() => void)[] = []

function host(html = ''): HTMLElement {
  const el = document.createElement('div')
  el.innerHTML = html
  document.body.append(el)
  undo.push(() => el.remove())

  return el
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  for (const end of undo.splice(0).reverse()) end()
  vi.restoreAllMocks()
})

const THROWS = '<p>{() => boom()}</p>'

/** What is finished when the throw comes. `Good` is in it, built with the page. */
const finished: Record<string, string> = {
  'a component': '<Good />',
  'a component in an element': '<div><Good /></div>',
  'a component in a component': '<Show when={true}><Show when={true}><Good /></Show></Show>',
  'an accessor': '<div>{() => <Good />}</div>',
  'a condition': '<div>{() => (text() ? <Good /> : null)}</div>',
  'a list': '<For each={() => [1]} by={(x) => x}>{() => <div><Good /></div>}</For>',
  'a keyed map': '<ul>{() => [1].map((x) => <li key={x}><Good /></li>)}</ul>',
  'a portal': '<Portal target={document.body}><Good /></Portal>',
  Suspense: '<Suspense fallback="wait"><Good /></Suspense>',
  ErrorBoundary: '<ErrorBoundary fallback={() => "inner"}><Good /></ErrorBoundary>',
  KeepAlive: '<KeepAlive active={() => true}><Good /></KeepAlive>',
}

for (const path of ['compiled', 'h()'] as const) {
  describe(`a part that was finished when a later part throws (${path})`, () => {
    for (const [name, part] of Object.entries(finished)) {
      it(`${name}: ends once`, () => {
        const w = world(path, `return <main>${part}${THROWS}</main>`)
        const el = host()
        const before = document.body.childNodes.length
        const end = mount(Core.h(w.App, null), el)
        expect(el.textContent).toBe('failed')
        // `<KeepAlive>` builds its content in `onMount`, and a page that throws while it is built has none.
        const log = name === 'KeepAlive' ? [] : ['setup', 'unmount']
        expect(w.log).toEqual(log)
        expect(readers(w.text)).toBe(0)
        expect(document.body.childNodes.length).toBe(before)
        end()
        expect(w.log).toEqual(log)
      })

      it(`${name}: without a throw it lives until the page goes`, () => {
        const w = world(path, `return <main>${part}${THROWS}</main>`)
        w.armed.now = false
        const end = mount(Core.h(w.App, null), host())
        expect(w.log).toEqual(['setup'])
        expect(readers(w.text)).toBeGreaterThan(0)
        expect(_of).toEqual({ d: 0, l: [] })
        end()
        expect(w.log).toEqual(['setup', 'unmount'])
        expect(readers(w.text)).toBe(0)
      })
    }

    it('a component in a list row that throws', () => {
      const w = world(path, `return <main><For each={() => [1]} by={(x) => x}>{() => <div><Good />${THROWS}</div>}</For></main>`)
      mount(Core.h(w.App, null), host())
      expect(w.log).toEqual(['setup', 'unmount'])
      expect(readers(w.text)).toBe(0)
    })

    it('a portal whose own content throws leaves nothing in its target', () => {
      const target = host()
      const w = world(path, `return <main><Portal target={target}><Good />${THROWS}</Portal></main>`, { target })
      mount(Core.h(w.App, null), host())
      expect(w.log).toEqual(['setup', 'unmount'])
      expect(target.childNodes.length).toBe(0)
    })

    it('a root mounted in a setup belongs to its handle', () => {
      const other = host()
      let end = (): void => {}
      const w = world(path, `keep(mount(<Good />, other)); return <main>${THROWS}</main>`, {
        other,
        keep: (e: () => void) => (end = e),
      })
      mount(Core.h(w.App, null), host())
      expect(w.log).toEqual(['setup'])
      end()
      expect(w.log).toEqual(['setup', 'unmount'])
      expect(readers(w.text)).toBe(0)
    })

    it("a failed hydration leaves the server's list rows on the page", async () => {
      const list = '<ul><For each={() => [1, 2, 3]} by={(x) => x}>{(x) => <li><Good />{x}</li>}</For></ul>'
      const w = world(path, `return <main>${list}${THROWS}</main>`, {}, '<Bad />')
      w.armed.now = false
      const el = host(await w.html())
      w.armed.now = true
      w.log.length = 0
      const rows = [...el.querySelectorAll('li')]
      expect(rows.map((row) => row.textContent)).toEqual(['good1', 'good2', 'good3'])
      hydrateRoot(el, Core.h(w.App, null))
      expect([...el.querySelectorAll('li')]).toEqual(rows)
      expect(rows.every((row) => row.isConnected)).toBe(true)
      expect(w.log.filter((entry) => entry === 'unmount').length).toBe(3)
    })

    for (const name of ['a component', 'an accessor', 'a condition', 'a list', 'a keyed map', 'Suspense']) {
      it(`${name}, hydrated: ends once`, async () => {
        const w = world(path, `return <main>${finished[name]}${THROWS}</main>`)
        w.armed.now = false
        const html = await w.html()
        expect(html).toContain('good')
        w.armed.now = true
        w.log.length = 0
        const el = host(html)
        const readersBefore = readers(w.text)
        const end = hydrateRoot(el, Core.h(w.App, null))
        expect(w.log).toEqual(['setup', 'unmount'])
        expect(readers(w.text)).toBe(readersBefore)
        end()
        expect(w.log).toEqual(['setup', 'unmount'])
      })

      it(`${name}, hydrated with no ErrorBoundary: ends once, and the page keeps what a good hydration keeps`, async () => {
        const w = world(path, `return <main>${finished[name]}${THROWS}</main>`, {}, '<Bad />')
        w.armed.now = false
        const html = await w.html()
        // A keyed `.map()` mounts its rows fresh, also when nothing throws; every other part adopts the server's.
        const fine = host(html)
        const served = fine.querySelector('u')
        const endFine = hydrateRoot(fine, Core.h(w.App, null))
        const adopts = fine.querySelector('u') === served
        expect(adopts).toBe(name !== 'a keyed map')
        endFine()
        w.armed.now = true
        w.log.length = 0
        const el = host(html)
        const good = el.querySelector('u')
        expect(good).not.toBeNull()
        hydrateRoot(el, Core.h(w.App, null))
        expect(w.log).toEqual(['setup', 'unmount'])
        expect(el.querySelector('u') === good).toBe(adopts)
        expect(el.querySelectorAll('u').length).toBe(1)
      })
    }
  })
}

/** The slot of a row is finished when the ref after it throws. The row's element came from the server. */
describe('a row that throws while its list hydrates', () => {
  const THROWS = 'ref={() => { if (x === bad.now) throw new Error("boom") }}'
  const forms: [form: string, path: Path, row: string][] = [
    ['a slot before the ref', 'compiled', `<li>{[<Good />]}<i ${THROWS}>{x}{() => text()}</i></li>`],
    // The compiler leaves this one to `h()`, so the row is hydrated after its callback has returned.
    ['a component before the ref', 'compiled', `<li><Good /><i ${THROWS}>{x}{() => text()}</i></li>`],
    ['a component before the ref', 'h()', `<li><Good /><i ${THROWS}>{x}{() => text()}</i></li>`],
  ]

  async function hydrated(path: Path, row: string, failing: number) {
    const rows = signal([1, 2, 3])
    const bad = { now: 0 }
    const w = world(path, 'return null', { rows, bad }, `<ul><For each={() => rows()} by={(x) => x}>{(x) => ${row}}</For></ul>`)
    const el = host(await w.html())
    const served = { html: el.innerHTML, rows: [...el.querySelectorAll('li')] }
    w.log.length = 0
    bad.now = failing
    const end = hydrateRoot(el, Core.h(w.App, null))
    bad.now = 0

    return { ...w, rows, el, served, end }
  }

  const visible = (el: Element): string[] => [...el.querySelectorAll('li')].map((li) => li.textContent)

  describe.each(forms)('%s, %s', (_form, path, row) => {
    it.each([1, 2, 3])("row %i: the server's nodes stay, what it finished ends, and the rows before it live", async (failing) => {
      const { el, served, log, text, end } = await hydrated(path, row, failing)
      expect([...el.querySelectorAll('li')]).toEqual(served.rows)
      expect(visible(el)).toEqual(['good1a', 'good2a', 'good3a'])
      expect(log).toEqual([...Array.from({ length: failing }, () => 'setup'), 'unmount'])
      text.set('b')
      expect(visible(el)).toEqual([1, 2, 3].map((x) => `good${x}${x < failing ? 'b' : 'a'}`))
      end()
      expect(log.filter((entry) => entry === 'unmount').length).toBe(failing)
      expect(readers(text)).toBe(0)
    })

    // The rows from the failed one on are the server's and in no key of the list, so the next change makes all again.
    it.each([1, 2, 3])('row %i: the next change of the list is right', async (failing) => {
      const { el, rows, end } = await hydrated(path, row, failing)
      rows.set([3, 1, 4])
      expect(visible(el)).toEqual(['good3a', 'good1a', 'good4a'])
      end()
    })
  })
})

describe('the end of a part that throws while it hydrates writes a signal, and another part under the same parent follows', () => {
  const PAGE = `
const Closes = () => { onUnmount(() => { on.set(false) }); return <u>part</u> }
const Bad = () => <section><Closes /><i ref={() => { boom() }}>x</i></section>`
  const pages: Record<string, string> = {
    'a component': '<main><Show when={() => on()}><p>dialog</p></Show><Bad /></main>',
    'a list row': '<main><Show when={() => on()}><p>dialog</p></Show><For each={() => [1]} by={(x) => x}>{() => <div><Closes /><i ref={() => { boom() }}>x</i></div>}</For></main>',
  }

  async function hydrated(path: Path, page: string, extra: Record<string, unknown> = {}) {
    const w = world(path, 'return null', extra, `(() => { ${PAGE}; return ${page} })()`)
    w.on.set(true)
    w.armed.now = false
    const el = host(await w.html())
    w.armed.now = true
    const end = hydrateRoot(el, Core.h(w.App, null))
    w.armed.now = false

    return { ...w, el, end }
  }

  for (const path of ['compiled', 'h()'] as const) {
    for (const [name, page] of Object.entries(pages)) {
      it(`${name} (${path}): what the write closes leaves the page, and opens once`, async () => {
        const { el, on, end } = await hydrated(path, page)
        expect(on()).toBe(false)
        expect(el.querySelectorAll('p').length).toBe(0)
        on.set(true)
        expect(el.querySelectorAll('p').length).toBe(1)
        end()
      })

      it(`${name} (${path}): the other part throws, and the frames are closed all the same`, async () => {
        const closing = { now: false }
        const fails = page.replace('<p>dialog</p>', '<p title={() => { if (!on() && closing.now) throw new Error("other"); return "t" }}>dialog</p>').replace('when={() => on()}', 'when={() => true}')
        const owner = getContextOwner()
        closing.now = true
        const { el, end } = await hydrated(path, fails, { closing })
        expect([_of.d, _of.l.length]).toEqual([0, 0])
        expect(getContextOwner()).toBe(owner)
        expect(el.querySelectorAll('p').length).toBe(1)
        end()
        expect(el.querySelectorAll('p').length).toBe(0)
      })
    }
  }
})

describe('content that a later write in the same setup replaces, before the setup throws', () => {
  type Slot = Signal<Core.VNodeChildAtom>
  const slots: Record<string, (slot: Slot, root: HTMLElement) => () => void> = {
    'a compiled signal': (slot, root) => _bindText(slot, root.firstChild as Text),
    'a compiled expression': (slot, root) => _bindText((() => slot()) as unknown as Parameters<typeof _bindText>[0], root.firstChild as Text),
    'a text that became content': (slot, root) => bindPolymorphicText(() => slot(), root.firstChild as Text, root),
    'an accessor': (slot, root) => _mountSlot(() => slot(), root, root.firstChild as Text),
  }
  const fails = (): never => {
    throw new Error('boom')
  }
  const part = (log: string[], id: string): Core.VNode =>
    Core.h(() => {
      Core.onUnmount(() => {
        log.push(id)
      })

      return Core.h('u', null, id)
    }, null)

  for (const [name, bind] of Object.entries(slots)) {
    for (const [by, next, ended] of [
      ['a text', () => 'text', ['first']],
      ['another part', (log: string[]) => part(log, 'second'), ['first', 'second']],
    ] as const) {
      it(`${name}, replaced by ${by}: each ends once`, () => {
        const log: string[] = []
        const slot: Slot = signal<Core.VNodeChildAtom>(part(log, 'first'))
        const Writer = () => {
          slot.set(next(log))

          return null
        }
        const Broken = () =>
          Core.h(
            'main',
            null,
            _tpl('<p> </p>', (root) => bind(slot, root)) as unknown as Core.VNode,
            Core.h(Writer, null),
            Core.h('i', { ref: fails }),
          )
        const end = mount(Core.h(Core.ErrorBoundary, { fallback: () => 'failed' }, Core.h(Broken, null)), host())
        expect(log).toEqual(ended)
        end()
        expect(log).toEqual(ended)
      })
    }

    it(`${name}: a part that writes its own slot, and the next content fails`, () => {
      const log: string[] = []
      const next = Core.h('i', { ref: fails })
      const slot: Slot = signal<Core.VNodeChildAtom>(null)
      const Writer = () => {
        slot.set(next)

        return part(log, 'first')
      }
      slot.set(Core.h(Writer, null))
      const Broken = () =>
        Core.h('main', null, _tpl('<p> </p>', (root) => bind(slot, root)) as unknown as Core.VNode)
      const root = Core.h(Core.ErrorBoundary, { fallback: () => 'failed' }, Core.h(Broken, null))
      let end = (): void => {}
      try {
        end = mount(root, host())
      } catch {
        // Where the error goes is not the question here.
      }
      end()
      expect(log).toEqual(['first'])
    })
  }
})

it('nothing of a finished build stays in the frame', async () => {
  v8.setFlagsFromString('--expose-gc')
  const gc = vm.runInNewContext('gc') as () => void
  const kept: WeakRef<object>[] = []
  const w = world('compiled', 'return <main><Holds /><div>{() => <Holds />}</div></main>', {
    Holds: () => {
      const big = { rows: [1] }
      kept.push(new WeakRef(big))
      Core.onUnmount(() => big.rows.pop())

      return Core.h('i', null, 'x')
    },
  })
  // Production, as in `template-cleanup-context.test.tsx`: the dev tools keep records of their own.
  vi.stubEnv('NODE_ENV', 'production')
  try {
    mount(Core.h(w.App, null), host())()
  } finally {
    vi.unstubAllEnvs()
  }
  await new Promise((r) => setTimeout(r, 0))
  gc()
  expect(kept.length).toBe(2)
  expect(kept.map((r) => r.deref())).toEqual([undefined, undefined])
})
