/**
 * What fails in an update reaches the nearest `<ErrorBoundary>`, as a component that throws does (#5496): a text, an
 * attribute, an effect, a list, a condition, a computed. The boundary shows its fallback and reports once. Without a
 * boundary the page keeps what it showed, and the error handler hears it.
 */
import * as Core from '@pyreon/core'
import { ErrorBoundaryContext } from '@pyreon/core/internal'
import { batch, computed, createSelector, effect, effectScope, onScopeDispose, renderEffect, setErrorHandler, signal, wrapSignal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { _bindDirect, _setText, _tpl, hydrateRoot, KeepAlive, mount, Transition } from '../index'
import { compilePlainModule, lowerResidualJsx } from './plain-harness'

type Path = 'compiled' | 'h()'

const PARTS = `
const name = () => user().name
const Follows = () => { effect(() => { log.push(name()) }); return <p>effect</p> }
const Reads = () => { const n = computed(name); return <p>{n()}</p> }
const ReadsInAttribute = () => { const n = computed(name); return <p title={n()}>computed</p> }
const ReadsThrough = () => { const n = computed(name); const twice = computed(() => n() + n()); return <p>{twice()}</p> }
const ReadsEager = () => { const n = computed(name, { equals: (a, b) => a === b }); return <p>{() => n()}</p> }
const ReadsBehindEager = () => { const n = computed(name); const same = computed(() => n(), { equals: (a, b) => a === b }); return <p>{() => same()}</p> }
const ReadsInBinding = () => { const n = computed(name); return <p>{n() + '/' + n()}</p> }
const ReadsInSpread = () => { const n = computed(name); return <p {...{ title: () => n() }}>spread</p> }
const ReadsInEffect = () => { const n = computed(name); effect(() => { log.push(n()) }); return <p>effect</p> }
const ReadsInTernary = () => { const n = computed(name); return <div>{n() ? <p>yes</p> : <p>no</p>}</div> }
const ReadsInAnd = () => { const n = computed(name); return <div>{n() && <p>yes</p>}</div> }
const ShowsText = (props) => <p>{props.value}</p>
const ShowsAttribute = (props) => <p title={props.value}>given</p>
const GivesText = () => { const n = computed(name); return <ShowsText value={n()} /> }
const GivesAttribute = () => { const n = computed(name); return <ShowsAttribute value={n()} /> }
const Ends = () => { onUnmount(() => { log.push('unmount') }); return null }
const Failed = (props) => <b>{'failed: ' + props.error.message}</b>
const Bounded = (props) => <ErrorBoundary fallback={(error) => <Failed error={error} />}>{props.children}</ErrorBoundary>`

/** One failing part each. All of them say "Ann" somewhere at first, or nothing. */
const CASES: Record<string, string> = {
  'a text': '<p>{user().name}</p>',
  'a text beside another': '<p>Hello {user().name}!</p>',
  'a text accessor': '<p>{() => name()}</p>',
  'an attribute': '<p title={user().name}>attribute</p>',
  'a class': '<p class={{ [user().name]: true }}>class</p>',
  'a style': '<p style={{ color: user().name }}>style</p>',
  'a property': '<input value={user().name} />',
  'a spread': '<p {...{ title: user().name }}>spread</p>',
  'a content accessor': '<div>{() => <p>{user().name}</p>}</div>',
  'a list': '<ul><For each={() => user().name.split("")} by={(c) => c}>{(c) => <li>{c}</li>}</For></ul>',
  'a list row that is new': '<ul><For each={() => user() ? [1] : [1, 2]} by={(n) => n}>{(n) => <li>{n === 2 ? name() : n}</li>}</For></ul>',
  'a keyed map': '<ul>{user().name.split("").map((c) => <li key={c}>{c}</li>)}</ul>',
  'HTML': '<p dangerouslySetInnerHTML={{ __html: user().name }} />',
  'a condition': '<div><Show when={() => user().name}><p>shown</p></Show></div>',
  'a ternary': '<div>{user().name ? <p>yes</p> : <p>no</p>}</div>',
  'a Match': '<div><Switch><Match when={() => user().name}><p>match</p></Match></Switch></div>',
  'an effect': '<Follows />',
  'a computed in a text': '<Reads />',
  'a computed in an attribute': '<ReadsInAttribute />',
  'a computed behind a computed': '<ReadsThrough />',
  'a computed with equals': '<ReadsEager />',
  'a computed behind a computed with equals': '<ReadsBehindEager />',
  'a computed in a function of a spread': '<ReadsInSpread />',
  'a computed in an effect': '<ReadsInEffect />',
  'a computed in a ternary': '<ReadsInTernary />',
  'a computed in an && condition': '<ReadsInAnd />',
  'a computed given to a component that shows it': '<GivesText />',
  'a computed given to a component, in an attribute': '<GivesAttribute />',
  'a component': '<div>{() => user() ? <p>fine</p> : <Reads2 />}</div>',
}

/** Only the compiler makes a plain read in JSX follow its signal: with `h()` it is read once. */
const follows = (path: Path, content: string): boolean => path === 'compiled' || !/\{[^}]*user\(\)\.name/.test(content.replace(/\(\) =>[^}]*/g, ''))

function build(path: Path, source: string, names: Record<string, unknown>, ssr = false): Core.ComponentFn {
  if (path === 'compiled') return compilePlainModule<{ App: Core.ComponentFn }>(source, ['App'], names, { ssr }).exports.App
  const { js, extra } = lowerResidualJsx(source)
  const deps = { ...names, ...extra }
  const body = js.replace('export const App', 'const App').replace(/export\s*\{[^}]*\};?/, '')

  return new Function(...Object.keys(deps), `${body}\nreturn App`)(...Object.values(deps)) as Core.ComponentFn
}

interface User {
  name: string
}

function world(path: Path, page: string, more = '', ssr = false, extra: Record<string, unknown> = {}) {
  const user = signal<User | null>({ name: 'Ann' })
  const Reads2 = () => {
    throw new TypeError(`Cannot read properties of null (reading 'name')`)
  }
  const w = { log: [] as string[], user, other: signal(1) }
  const { ErrorBoundary, For, Match, onMount, onUnmount, Show, Switch } = Core
  const names = { ...w, ...extra, computed, effect, ErrorBoundary, ErrorBoundaryContext, For, KeepAlive, Match, onMount, onUnmount, provide: Core.provide, Reads2, Show, signal, Switch, Transition }
  // Only the compiler makes a plain read follow its signal.
  const parts = path === 'compiled' ? PARTS : PARTS.replace(/\{(n|twice)\(\)(\}| \?| &&)/g, '{() => $1()$2')
  const App = build(path, `${parts}\n${more}\nexport const App = () => <main>${page}<i>{() => 'other ' + other()}</i></main>`, names, ssr)

  return { ...w, App }
}

let host: HTMLElement
let stop: () => void
/** What the registered handlers hear: the way into error monitoring. */
let reports: string[]
/** What the error handler of the app hears: nothing that a boundary shows. */
let told: string[]
let unregister: () => void

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  host = document.createElement('div')
  document.body.append(host)
  stop = () => {}
  reports = []
  told = []
  unregister = Core.registerErrorHandler((c) => reports.push(`${c.component} ${c.phase}`))
  setErrorHandler((err) => told.push((err as Error).message))
})

afterEach(() => {
  stop()
  unregister()
  setErrorHandler(undefined as never)
  vi.restoreAllMocks()
  host.remove()
})

const NO_USER = "failed: Cannot read properties of null (reading 'name')"
const hasFailed = (el: Element | null = host): string | undefined => el?.querySelector('b')?.textContent ?? undefined

type World = ReturnType<typeof world>

const HOW: Record<string, (w: World) => void> = {
  'a write': (w) => w.user.set(null),
  'a batch': (w) =>
    batch(() => {
      w.user.set({ name: 'Bob' })
      w.user.set(null)
    }),
}

async function start(at: 'mounted' | 'hydrated', path: Path, page: string, more?: string): Promise<World> {
  if (at === 'mounted') {
    const w = world(path, page, more)
    stop = mount(Core.h(w.App, null), host)

    return w
  }
  host.innerHTML = await renderToString(Core.h(world(path, page, more, true).App, null))
  const w = world(path, page, more)
  stop = hydrateRoot(host, Core.h(w.App, null))

  return w
}

describe.each(['compiled', 'h()'] as const)('an update that fails (%s)', (path) => {
  describe.each(['mounted', 'hydrated'] as const)('%s', (at) => {
    for (const [name, content] of Object.entries(CASES)) {
      if (!follows(path, content)) continue
      for (const [how, fail] of Object.entries(HOW)) {
        it(`${name}, ${how}: the nearest boundary shows it, once`, async () => {
          const w = await start(at, path, `<Bounded><section><Bounded>${content}<Ends /></Bounded></section></Bounded>`)
          expect(hasFailed(), 'nothing has failed').toBeUndefined()
          fail(w)
          expect(hasFailed(host.querySelector('section'))).toBe(NO_USER)
          expect(host.querySelectorAll('b').length).toBe(1)
          expect(reports.length).toBe(1)
          expect(told).toEqual([])
          expect(w.log.at(-1), 'the content has ended').toBe('unmount')
          w.other.set(2)
          expect(host.querySelector('i')?.textContent, 'the rest of the page goes on').toBe('other 2')
        })
      }
    }
  })

  for (const [name, content] of Object.entries(CASES)) {
    if (name === 'a component' || !follows(path, content)) continue
    it(`${name}, without a boundary: the page stays, and the handler hears it once`, async () => {
      const w = await start('mounted', path, content)
      const before = host.querySelector('main')!.firstElementChild!.outerHTML
      w.user.set(null)
      expect(told).toEqual(["Cannot read properties of null (reading 'name')"])
      expect(reports).toEqual(['Effect effect'])
      expect(host.querySelector('main')!.firstElementChild!.outerHTML).toBe(before)
      w.other.set(2)
      expect(host.querySelector('i')?.textContent).toBe('other 2')
    })
  }
})

describe('what the compiler binds in a way of its own', () => {
  it.each([
    ['a method of a signal', 'const word = signal("ann")', '<p>{word().toUpperCase()}</p>'],
    ['a class from a method', 'const word = signal("ann")', '<p class={word().toUpperCase()}>x</p>'],
  ])('%s', async (_, more, content) => {
    const w = await start('mounted', 'compiled', `<Bounded>${content}</Bounded>`, `${more}\nlog.push(word)`)
    const word = w.log[0] as unknown as { set: (value: string | null) => void }
    word.set(null)
    expect(hasFailed()).toBe("failed: Cannot read properties of null (reading 'toUpperCase')")
    expect(reports).toEqual(['ErrorBoundary render'])
    expect(told).toEqual([])
  })

  it.each(['a signal', 'a wrapped signal'])('%s in a child function, whose first run builds it before anything owns it', (kind) => {
    const base = signal<string | null>('ann')
    const word = kind === 'a signal' ? base : wrapSignal(base, { set: (value) => base.set(value) })
    const Page = () => _tpl('<p> </p>', (root) => _bindDirect(word, (v) => _setText(root.firstChild as Text, (v as string).toUpperCase())))
    stop = mount(Core.h(Core.ErrorBoundary, { fallback: () => Core.h('b', null, 'failed'), children: () => Page() as never }), host)
    word.set(null)
    expect(hasFailed()).toBe('failed')
    expect(told).toEqual([])
  })

  it('a function beside a live spread, of an element that a component gets', async () => {
    // It stands there twice: one read of the spread, and two elements that show it.
    const more = `const Box = (props) => { const twice = props.children; return <div>{twice}{twice}</div> }
      const Live = () => { const n = computed(name); return <Box><p {...(other() > 0 ? { lang: 'en' } : {})} title={() => n()}>x</p></Box> }`
    const w = await start('mounted', 'compiled', '<Bounded><Live /></Bounded>', more)
    expect(host.querySelector('p')?.title).toBe('Ann')
    w.user.set(null)
    expect(hasFailed()).toBe(NO_USER)
    expect(reports).toEqual(['ErrorBoundary render'])
  })
})

describe('a binding of createSelector()', () => {
  const ROW: Record<string, string> = {
    'a class': `<p class={isChosen(props.id) ? user().name : 'off'}>row</p>`,
    'a text': `<p>{isChosen(props.id) ? user().name : 'off'}</p>`,
  }
  // Made outside every boundary, as for the rows of a list. The compiler binds each row with `isChosen.subscribe()`.
  const more = (row: string) => `const isChosen = createSelector(chosen)
const Row = (props) => ${row}
const Rows = () => <Bounded><Row id={1} /><Row id={2} /></Bounded>`

  function rows(row: string, page = '<Bounded><Rows /></Bounded>', first = 0) {
    const chosen = signal(first)
    const w = world('compiled', page, more(row), false, { chosen, createSelector })
    if (first) w.user.set(null)
    stop = mount(Core.h(w.App, null), host)

    return { ...w, chosen }
  }

  it.each(Object.keys(ROW))('%s: the nearest boundary shows what it throws, once', (name) => {
    const { chosen, user } = rows(ROW[name]!)
    user.set(null)
    expect(hasFailed()).toBeUndefined()
    chosen.set(1)
    expect(host.innerHTML.match(/<b>/g)).toHaveLength(1)
    expect(host.querySelector('p')).toBeNull()
    expect([hasFailed(), reports, told]).toEqual([NO_USER, ['ErrorBoundary render'], []])
  })

  it('without a boundary: the handler hears it, and the row that is chosen instead shows it', () => {
    const { chosen, user } = rows(`<p class={isChosen(props.id) ? 'on' : user().name}>row</p>`, '<div><Row id={1} /><Row id={2} /></div>')
    chosen.set(1)
    user.set(null)
    chosen.set(2)
    expect([...host.querySelectorAll('p')].map((p) => p.className)).toEqual(['on', 'on'])
    expect(told).toEqual(["Cannot read properties of null (reading 'name')"])
  })

  it('that the same update removes: nobody is told', () => {
    const { chosen, other, user } = rows(ROW['a class']!, '<Bounded><div>{() => other() > 1 ? null : <Row id={1} />}</div></Bounded>')
    batch(() => {
      user.set(null)
      chosen.set(1)
      other.set(2)
    })
    expect([hasFailed(), reports, told]).toEqual([undefined, [], []])
  })

  it('that fails while it is built: the boundary shows it, and it does not run again', () => {
    const { chosen } = rows(ROW['a class']!, '<ErrorBoundary fallback={() => <u>outside</u>}><Rows /></ErrorBoundary>', 1)
    expect(hasFailed()).toBe(NO_USER)
    chosen.set(2)
    chosen.set(1)
    expect([hasFailed(), host.querySelector('u'), told]).toEqual([NO_USER, null, []])
  })
})

describe('which boundary, and how often', () => {
  it('several parts fail in one update: one fallback, one report', async () => {
    const w = await start('mounted', 'compiled', '<Bounded><p>{user().name}</p><p title={user().name}>a</p><Reads /></Bounded>')
    w.user.set(null)
    expect(hasFailed()).toBe(NO_USER)
    expect(reports).toEqual(['ErrorBoundary render'])
    expect(told).toEqual([])
  })

  it('an effect fails beside them: its own error is told too, to the handler, because the fallback has ended it', async () => {
    const w = await start('mounted', 'compiled', '<Bounded><p>{user().name}</p><Follows /></Bounded>')
    w.user.set(null)
    expect(hasFailed()).toBe(NO_USER)
    expect(reports.sort()).toEqual(['Effect effect', 'ErrorBoundary render'])
    expect(told).toHaveLength(1)
  })

  it('each boundary around a failing part shows it', async () => {
    const w = await start('mounted', 'compiled', `<Bounded><p>{user().name}</p></Bounded><Bounded><p title={user().name}>a</p></Bounded>`)
    w.user.set(null)
    expect(host.querySelectorAll('b').length).toBe(2)
    expect(reports).toEqual(['ErrorBoundary render', 'ErrorBoundary render'])
  })

  it('a computed that two boundaries read: both show it, and it is reported once', async () => {
    const page = `<Bounded><p>{shared()}</p><p title={shared()}>a</p></Bounded><Bounded><p>{() => shared()}</p></Bounded><p>{shared()}</p>`
    const w = await start('mounted', 'compiled', page, 'const shared = computed(name)')
    w.user.set(null)
    expect(host.querySelectorAll('b').length).toBe(2)
    expect(reports).toEqual(['ErrorBoundary render'])
    expect(told).toEqual([])
    expect(host.querySelector('p')?.textContent, 'a reader outside keeps the last value').toBe('Ann')
  })

  it('a computed that a boundary and its own fallback read: the boundary outside is not asked', async () => {
    const page = `<section><Bounded><ErrorBoundary fallback={() => <em>{() => shared()}</em>}><p>{shared()}</p><p title={shared()}>a</p></ErrorBoundary></Bounded></section>`
    const w = await start('mounted', 'compiled', page, 'const shared = computed(name)')
    w.user.set(null)
    expect(hasFailed()).toBeUndefined()
    expect(host.querySelector('section')?.textContent).toBe('Ann')
    expect(reports).toEqual(['ErrorBoundary render'])
  })

  it('a boundary that a <Transition> hands the error on to is not asked again for the readers beside it', async () => {
    const page = `<section><Bounded><div><Bounded><Transition show={() => true}><div><Shows /></div></Transition><p title={shared()}>a</p></Bounded></div></Bounded></section>`
    const w = await start('mounted', 'compiled', page, 'const shared = computed(name); const Shows = () => <p>{shared()}</p>')
    w.user.set(null)
    expect(hasFailed(host.querySelector('section div'))).toBe(NO_USER)
    expect(reports).toEqual(['ErrorBoundary render'])
  })

  it('a boundary of another kind, which keeps its content: asked once for all its readers', async () => {
    const more = `const shared = computed(name)
      const Shows = () => <p>{shared()}</p>
      const Keeps = (props) => { provide(ErrorBoundaryContext, (error) => { log.push(error.message); return true }); return props.children }`
    const w = await start('mounted', 'compiled', '<Bounded><Keeps><div><Shows /><Shows /></div></Keeps></Bounded>', more)
    w.user.set(null)
    expect(w.log).toHaveLength(1)
    expect(hasFailed()).toBeUndefined()
  })

  it('a computed that nobody reads yet: the boundary around the text that is being built', async () => {
    const page = `<Bounded>{() => other() > 1 ? <Reads /> : <p>later</p>}</Bounded>`
    const w = await start('mounted', 'compiled', page)
    w.user.set(null)
    expect(hasFailed()).toBeUndefined()
    w.other.set(2)
    expect(hasFailed()).toBe(NO_USER)
    expect(reports).toEqual(['ErrorBoundary render'])
    expect(told).toEqual([])
  })

  it.each(['<Reads />', '<ReadsInBinding />', '<ReadsInAttribute />', '<ReadsInTernary />', '<GivesText />', '<ReadsBehindEager />', '<Follows />', '<ReadsInEffect />'])('%s that fails while the page is built', (content) => {
    const w = world('compiled', `<Bounded>${content}</Bounded>`)
    w.user.set(null)
    stop = mount(Core.h(w.App, null), host)
    expect(hasFailed()).toBe(NO_USER)
    expect(reports).toEqual(['ErrorBoundary render'])
    expect(told).toEqual([])
  })

  it.each(['<Reads />', '<ReadsInAttribute />', '<ReadsInTernary />', '<ReadsInAnd />', '<GivesText />'])('%s that failed while it was built is gone: what stands there instead goes on', (content) => {
    const page = `<ErrorBoundary fallback={(error, reset) => { log.push(reset); return <Failed error={error} /> }}>{() => other() > 1 ? <u>instead</u> : <div>${content}</div>}</ErrorBoundary>`
    const w = world('compiled', page)
    w.user.set(null)
    stop = mount(Core.h(w.App, null), host)
    expect(hasFailed()).toBe(NO_USER)
    w.other.set(2)
    const reset = w.log.pop() as unknown as () => void
    reset()
    expect(host.querySelector('u')?.textContent).toBe('instead')
    w.user.set({ name: 'Bob' })
    w.user.set(null)
    expect([hasFailed(), host.querySelector('u')?.textContent, told]).toEqual([undefined, 'instead', []])
  })
})

describe('the fallback', () => {
  it.each(['build', 'update'])('shows also a thrown undefined and null, as an error (%s)', (when) => {
    for (const value of [undefined, null]) {
      const bad = signal(when === 'build')
      const text = () => {
        if (bad()) throw value

        return 'fine'
      }
      let reset = (): void => {}
      const fallback = (error: unknown, again: () => void) => {
        reset = again

        return Core.h('b', null, (error as Error).message)
      }
      stop = mount(Core.h(Core.ErrorBoundary, { fallback }, Core.h('p', null, text)), host)
      bad.set(true)
      expect(hasFailed()).toBe(String(value))
      bad.set(false)
      reset()
      expect(host.textContent).toBe('fine')
      stop()
    }
    expect(told).toEqual([])
    expect(reports).toHaveLength(2)
  })

  it('that throws goes to the boundary outside, and the first error is not reported again', async () => {
    const page = `<section><Bounded><ErrorBoundary fallback={(error) => { throw error }}><p>{user().name}</p></ErrorBoundary></Bounded></section>`
    const w = await start('mounted', 'compiled', page)
    w.user.set(null)
    expect(hasFailed()).toBe(NO_USER)
    expect(reports).toEqual(['ErrorBoundary render'])
  })

  it('that throws with no boundary outside goes to the handler, once', async () => {
    const page = `<ErrorBoundary fallback={() => { throw new Error('fallback') }}><p>{user().name}</p></ErrorBoundary>`
    const w = await start('mounted', 'compiled', page)
    w.user.set(null)
    expect(told).toEqual(['fallback'])
    expect(reports.sort()).toEqual(['Effect effect', 'ErrorBoundary render'])
    w.other.set(2)
    expect(host.querySelector('i')?.textContent).toBe('other 2')
  })

  it.each([
    ['in a text that is being built', '<em>{() => user().name}</em>', 1],
    ['in a later update', '<em>{() => { if (other() > 1) throw new Error("fallback"); return "calm" }}</em>', 2],
  ])('that fails %s goes to the boundary outside', async (_, fallback, last) => {
    const page = `<section><Bounded><ErrorBoundary fallback={() => ${fallback}}><p>{user().name}</p></ErrorBoundary></Bounded></section>`
    const w = await start('mounted', 'compiled', page)
    w.user.set(null)
    w.other.set(last)
    expect(hasFailed()).toBe(last === 1 ? NO_USER : 'failed: fallback')
    expect(reports).toHaveLength(2)
    expect(told).toEqual([])
  })

  it('reset() builds the content again, and the boundary takes the next error too', async () => {
    const page = `<ErrorBoundary fallback={(error, again) => { keep(again); return <Failed error={error} /> }}><p>{user().name}</p></ErrorBoundary>`
    const w = world('compiled', page, 'const keep = (again) => { log.push(again) }')
    stop = mount(Core.h(w.App, null), host)
    w.user.set(null)
    const reset = w.log.at(-1) as unknown as () => void
    reset()
    expect(hasFailed(), 'nothing is repaired').toBe(NO_USER)
    w.user.set({ name: 'Bob' })
    reset()
    expect(host.querySelector('p')?.textContent).toBe('Bob')
    w.user.set({ name: 'Cid' })
    expect(host.querySelector('p')?.textContent).toBe('Cid')
    w.user.set(null)
    expect(hasFailed()).toBe(NO_USER)
    expect(reports).toHaveLength(3)
  })
})

describe('not for a boundary', () => {
  it('a part that the same update removes: nobody is told', async () => {
    const page = `<Bounded><div>{() => other() > 1 ? null : <p>{user().name}</p>}</div></Bounded>`
    const w = await start('mounted', 'compiled', page)
    batch(() => {
      w.user.set(null)
      w.other.set(2)
    })
    expect(hasFailed()).toBeUndefined()
    expect([reports, told]).toEqual([[], []])
  })

  it('an effect that ends in the update it fails in: the handler hears it, because it does more than write to the page', async () => {
    const more = `const Closes = () => { effect(() => { if (user() === null) { other.set(2); throw new Error('last run') } }); return <p>dialog</p> }`
    const w = await start('mounted', 'compiled', '<Bounded><div>{() => other() > 1 ? null : <Closes />}</div></Bounded>', more)
    w.user.set(null)
    expect(hasFailed()).toBeUndefined()
    expect(host.querySelector('p')).toBeNull()
    expect(told).toEqual(['last run'])
  })

  it('a listener: subscribe() and direct() run once for a write, and the handler hears them', async () => {
    const runs: string[] = []
    const w = await start('mounted', 'compiled', '<Bounded><p>{other()}</p></Bounded>')
    const ends = [
      w.user.subscribe(() => {
        runs.push('subscribe')
        throw new Error('subscribe')
      }),
      w.user.direct(() => {
        runs.push('direct')
        throw new Error('direct')
      }),
    ]
    w.user.set(null)
    expect(runs.sort()).toEqual(['direct', 'subscribe'])
    expect(told.sort()).toEqual(['direct', 'subscribe'])
    expect(hasFailed()).toBeUndefined()
    ends.forEach((end) => end())
  })

  it('a direct() listener of a computed that fails is not called to find a boundary', async () => {
    let runs = 0
    const w = await start('mounted', 'compiled', '<Bounded><p>{other()}</p></Bounded>')
    const shared = computed(() => w.user()!.name)
    shared()
    const end = shared.direct(() => runs++)
    w.user.set(null)
    expect(runs).toBe(0)
    expect(told).toHaveLength(1)
    end()
    shared.dispose()
  })

  it('a computed that only an effect outside reads, evaluated because a component in a boundary writes', async () => {
    const w = world('compiled', '<Bounded><Writes /></Bounded>', 'const Writes = () => { user.set(null); return <p>writes</p> }')
    const shared = computed(() => w.user()!.name)
    const e = effect(() => void shared())
    stop = mount(Core.h(w.App, null), host)
    expect(hasFailed()).toBeUndefined()
    expect(told).toHaveLength(1)
    e.dispose()
    shared.dispose()
  })

  it('an effect outside a component', async () => {
    const w = await start('mounted', 'compiled', '<Bounded><p>{other()}</p></Bounded>')
    const e = effect(() => void w.user()!.name)
    w.user.set(null)
    expect(hasFailed()).toBeUndefined()
    expect(told).toHaveLength(1)
    e.dispose()
  })
})

describe('a scope that lives on its own (a store) belongs to nobody who uses it', () => {
  type Use = (name: () => string) => void
  const MAKES: Record<string, Use> = {
    'an effect': (name) => void effect(() => void name()),
    'an effect in an effect': (name) => void effect(() => void effect(() => void name())),
    'a renderEffect': (name) => void renderEffect(() => void name()),
    'a computed that an effect reads': (name) => {
      const read = computed(name)
      effect(() => void read())
    },
    'an effect of a scope in it': (name) => effectScope().runInScope(() => void effect(() => void name())),
  }

  /** `useStore()` in a component of a panel, and before that in the app when `first` says so. */
  function page(make: Use, first: 'panel' | 'app') {
    const user = signal<User | null>({ name: 'Ann' })
    const isOpen = signal(true)
    const scope = effectScope()
    let isMade = false
    const useStore = () => {
      if (!isMade) scope.runInScope(() => make(() => user()!.name))
      isMade = true
    }
    const User = () => {
      useStore()

      return Core.h('p', null, 'panel')
    }
    const App = () => {
      if (first === 'app') useStore()

      return Core.h(
        Core.ErrorBoundary,
        { fallback: () => Core.h('b', null, 'failed') },
        Core.h('u', null, 'content'),
        Core.h(Core.Show, { when: () => isOpen() }, Core.h(User, null)),
      )
    }
    stop = mount(Core.h(App, null), host)

    return { user, isOpen, scope }
  }

  describe.each(Object.keys(MAKES))('%s', (name) => {
    it.each([
      ['the panel', 'panel', true],
      ['a panel that is gone', 'panel', false],
      ['the app', 'app', true],
    ] as const)('first used by %s: the page stays, and the handler hears it', (_, first, isOpen) => {
      const w = page(MAKES[name]!, first)
      w.isOpen.set(isOpen)
      w.user.set(null)
      expect(host.textContent).toBe(isOpen ? 'contentpanel' : 'content')
      expect(told).toHaveLength(1)
      w.scope.dispose()
    })
  })

  it('an effect whose first run fails: the panel is built all the same', () => {
    const w = page(() => {
      effect(() => {
        throw new Error('first run')
      })
    }, 'panel')
    expect([host.textContent, told]).toEqual(['contentpanel', ['first run']])
    w.scope.dispose()
  })

  it('a computed that is read while the scope is set up', () => {
    const w = page((name) => {
      const broken = computed(() => (name() as unknown as { missing: string }).missing.length)
      broken()
    }, 'panel')
    expect(host.textContent).toBe('contentpanel')
    expect(told).toHaveLength(1)
    w.scope.dispose()
  })

  it('an app that it mounts has boundaries of its own', () => {
    const inner = document.createElement('div')
    const bad = signal(false)
    const text = () => {
      if (bad()) throw new Error('inner')

      return 'fine'
    }
    const w = page(() => {
      const failed = () => Core.h('b', null, 'failed inside')
      const end = mount(Core.h(Core.ErrorBoundary, { fallback: failed }, Core.h('p', null, text)), inner)
      onScopeDispose(end)
    }, 'panel')
    bad.set(true)
    expect([inner.textContent, host.textContent, told]).toEqual(['failed inside', 'contentpanel', []])
    w.scope.dispose()
  })
})

describe('an onMount hook that throws', () => {
  const more = `const Hooked = () => {
    onMount(() => { throw new Error('no width') })
    onMount(() => { log.push('second') })
    return <p>hooked</p>
  }
  const Cleans = () => { onMount(() => () => { throw new Error('cleanup') }); onUnmount(() => { throw new Error('unmount') }); return <p>cleans</p> }`

  it.each(['mounted', 'hydrated'] as const)('goes to the nearest boundary of its component (%s)', async (at) => {
    const w = await start(at, 'compiled', '<Bounded><section><Bounded><Hooked /><Ends /></Bounded></section></Bounded>', more)
    expect(hasFailed(host.querySelector('section'))).toBe('failed: no width')
    expect(reports).toEqual(['ErrorBoundary render'])
    expect(w.log, 'the content is gone: no other hook of it').toEqual(['unmount'])
    expect(console.error).not.toHaveBeenCalled()
  })

  it('without a boundary: logged and reported, and the other hooks run', async () => {
    const w = await start('mounted', 'compiled', '<Hooked />', more)
    expect(host.querySelector('p')?.textContent).toBe('hooked')
    expect(reports).toEqual(['Hooked mount'])
    expect(w.log).toEqual(['second'])
  })

  it('its cleanup and an onUnmount hook do not: the component is leaving', async () => {
    const w = await start('mounted', 'compiled', '<Bounded><div>{() => other() > 1 ? null : <Cleans />}</div></Bounded>', more)
    w.other.set(2)
    expect(hasFailed()).toBeUndefined()
    expect(reports).toEqual(['Cleans unmount', 'Cleans unmount'])
  })
})

describe('content that is out of view does not replace the page', () => {
  const LEAVES = '<Transition show={() => user() !== null}><div>{() => <p>{user().name}</p>}</div></Transition>'

  it('a <Transition> that leaves keeps its last content until the animation ends: nothing in it runs', async () => {
    const w = await start('mounted', 'compiled', `<Bounded>${LEAVES}</Bounded>`)
    w.user.set(null)
    expect(hasFailed()).toBeUndefined()
    expect(host.querySelector('p')?.textContent).toBe('Ann')
    expect(told).toEqual([])
  })

  it('nor does a boundary inside it show anything', async () => {
    const page = `<Bounded><section><Transition show={() => user() !== null}><div><Bounded>{() => <p>{user().name}</p>}</Bounded></div></Transition></section></Bounded>`
    const w = await start('mounted', 'compiled', page)
    w.user.set(null)
    expect(hasFailed()).toBeUndefined()
    expect(host.querySelector('section p')?.textContent).toBe('Ann')
  })

  it('a <Transition> that is shown is like any other content', async () => {
    const w = await start('mounted', 'compiled', `<Bounded><Transition show={() => other() > 0}><div>{() => <p>{user().name}</p>}</div></Transition></Bounded>`)
    w.user.set(null)
    expect(hasFailed()).toBe(NO_USER)
  })

  it('a <KeepAlive> that starts hidden: what fails while its content is built is shown', () => {
    const w = world('compiled', '<Bounded><KeepAlive active={() => other() > 1}><Reads2 /></KeepAlive></Bounded>')
    stop = mount(Core.h(w.App, null), host)
    expect(hasFailed()).toBe(NO_USER)
  })

  it('a hidden <KeepAlive>: the handler hears it. Shown, the boundary takes it', async () => {
    const page = `<Bounded><KeepAlive active={() => other() === 1}><p>{user().name}</p></KeepAlive></Bounded>`
    const w = await start('mounted', 'compiled', page)
    w.other.set(2)
    w.user.set(null)
    expect(hasFailed()).toBeUndefined()
    expect(told).toHaveLength(1)
    w.user.set({ name: 'Bob' })
    w.other.set(1)
    expect(host.querySelector('p')?.textContent).toBe('Bob')
    w.user.set(null)
    expect(hasFailed()).toBe(NO_USER)
    expect(told).toHaveLength(1)
  })
})
