/**
 * An update that throws while it builds a part of the page (#5482): what it had built ends, once, and leaves the
 * page. Nothing keeps following a signal that nobody can stop, and the next update builds the part again.
 */
import * as Core from '@pyreon/core'
import { effect, type Signal, signal } from '@pyreon/reactivity'
import { _of } from '@pyreon/reactivity/internal'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hydrateRoot, KeepAlive, mount, Transition, TransitionGroup } from '../index'
import { compilePlainModule, lowerResidualJsx } from './plain-harness'

type Path = 'compiled' | 'h()'

const PARTS = `
const boom = () => { if (armed.now) throw new Error('boom'); return 'fine' }
const bad = () => { boom() }
const Good = () => {
  log.push('setup')
  onUnmount(() => { log.push('unmount') })
  effect(() => { text() })
  return <u title={() => text() + '!'}>good</u>
}
const Stop = () => { page.stop(); return <i>stop</i> }
const Quit = () => { page.stop(); return null }
const Bye = () => {
  log.push('setup')
  onUnmount(() => { log.push('unmount'); const { stop } = page; page.stop = () => {}; stop() })
  return <u>bye</u>
}
const Late = async () => <main><Good /><i>{() => boom()}</i></main>
const LateStop = async () => <main><Good /><Stop /><Good /></main>
const LateQuit = async () => <><Good /><Quit /></>
const LazyStop = lazy(async () => ({ default: () => <><Good /><Stop /><Good /></> }))
const plainRow = () => <div>row</div>
const Slot = (props) => <section>{() => props.render()}</section>`

/** Content with a finished part in front of the one that throws, and what it shows when nothing throws. */
const CONTENT: Record<string, [string, string]> = {
  'a fragment, an element whose ref throws': ['<><Good /><i ref={bad} /></>', 'good'],
  'a fragment, a text that throws': ['<><Good /><i>{() => boom()}</i></>', 'goodfine'],
  'a fragment, an accessor that throws': ['<><Good />{() => boom()}</>', 'goodfine'],
  'an element with children': ['<p class={() => text() + "."}><Good /><i ref={bad} /></p>', 'good'],
  'a list': ['[<Good />, <i>{() => boom()}</i>]', 'goodfine'],
}

/** Where it stands. `on` makes it appear. */
const PLACES: Record<string, (content: string) => string> = {
  Show: (c) => `<main><Show when={() => on()}>{() => ${c}}</Show></main>`,
  'a condition': (c) => `<main>{on() ? ${c} : null}</main>`,
  'an accessor': (c) => `<main>{() => on() && ${c}}</main>`,
  'a text that becomes elements': (c) => `<main>{() => on() ? ${c} : 'text'}</main>`,
  'a list row': (c) => `<main><For each={() => on() ? [1] : []} by={(n) => n}>{() => ${c.startsWith('[') ? `<>{${c}}</>` : c}}</For></main>`,
}

function build(path: Path, source: string, names: Record<string, unknown>, ssr = false): Core.ComponentFn {
  if (path === 'compiled') return compilePlainModule<{ App: Core.ComponentFn }>(source, ['App'], names, { ssr }).exports.App
  const { js, extra } = lowerResidualJsx(source)
  const deps = { ...names, ...extra }
  const body = js.replace('export const App', 'const App').replace(/export\s*\{[^}]*\};?/, '')

  return new Function(...Object.keys(deps), `${body}\nreturn App`)(...Object.values(deps)) as Core.ComponentFn
}

function world(path: Path, page: string, shown = false, ssr = false) {
  const w = { log: [] as string[], on: signal(shown), text: signal('a'), armed: { now: true }, page: { stop: () => {} } }
  const { ErrorBoundary, For, lazy, Match, Show, Suspense, Switch, onUnmount } = Core
  const names = { ...w, ErrorBoundary, For, KeepAlive, lazy, Match, Show, Suspense, Switch, Transition, TransitionGroup, onUnmount, effect }
  const App = build(path, `${PARTS}\nexport const App = () => ${page}`, names, ssr)

  return { ...w, App }
}

const readers = (s: Signal<string>): number => s.debug().subscriberCount
let host: HTMLElement

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  host = document.createElement('div')
  document.body.append(host)
})

afterEach(() => {
  vi.restoreAllMocks()
  host.remove()
})

function end(stop: () => void): void {
  stop()
  expect(_of, 'the frame is closed and empty').toEqual({ d: 0, l: [] })
}

describe.each(['compiled', 'h()'] as const)('an update that throws while it builds (%s)', (path) => {
  for (const [place, page] of Object.entries(PLACES)) {
    // Only the compiler makes it follow its signal.
    if (place === 'a condition' && path === 'h()') continue
    for (const [name, [content, fine]] of Object.entries(CONTENT)) {
      it(`${place}, ${name}: what it built ends once and leaves the page`, () => {
        const { App, log, on, text, armed } = world(path, page(content))
        const stop = mount(Core.h(App, null), host)
        const before = host.textContent
        on.set(true)
        // The compiler builds the `<i>` of an array where it stands, before anything of the array is mounted.
        const nothingBuilt = path === 'compiled' && name === 'a list'
        expect(log).toEqual(nothingBuilt ? [] : ['setup', 'unmount'])
        expect(readers(text)).toBe(0)
        // Known gap: the static `<i>` of a row that fails stays. Nothing follows a signal in it.
        const left = place === 'a list row' && name === 'a fragment, an element whose ref throws' ? 1 : 0
        expect(host.querySelectorAll('main *').length).toBe(left)

        armed.now = false
        log.length = 0
        on.trigger()
        expect(host.textContent, 'the same answer again').toBe(fine)
        on.set(false)
        expect(log).toEqual(['setup', 'unmount'])
        log.length = 0
        expect(host.textContent).toBe(before)
        on.set(true)
        expect(host.textContent).toBe(fine)
        expect(log).toEqual(['setup'])
        end(stop)
        expect(log).toEqual(['setup', 'unmount'])
        expect(readers(text)).toBe(0)
      })
    }
  }

  it.each(path === 'h()' ? ['Show', 'an accessor'] : ['Show', 'a condition', 'an accessor'])('%s, whose first run throws, in a page that throws after it: ended once', (place) => {
    const part = PLACES[place]!(CONTENT['a fragment, an element whose ref throws']![0])
    const { App, log, text } = world(path, `<ErrorBoundary fallback={() => <b>failed</b>}>{() => <>${part}<i ref={bad} /></>}</ErrorBoundary>`, true)
    const stop = mount(Core.h(App, null), host)
    expect(log).toEqual(['setup', 'unmount'])
    expect(readers(text)).toBe(0)
    end(stop)
    expect(log).toEqual(['setup', 'unmount'])
  })

  it('a list keeps the rows that were there, and their bindings', () => {
    const { log, text, armed } = world(path, 'null')
    armed.now = false
    const items = signal([1])
    const App = build(
      path,
      `${PARTS}\nexport const App = () => <main><For each={() => items()} by={(n) => n}>{(n) => <p title={() => text() + '!'}>{n === 2 ? boom() : 'one'}</p>}</For></main>`,
      { log, text, armed, items, For: Core.For, lazy: Core.lazy, onUnmount: Core.onUnmount, effect },
    )
    const stop = mount(Core.h(App, null), host)
    armed.now = true
    items.set([1, 2])
    text.set('b')
    expect(host.querySelector('p')!.title).toBe('b!')
    expect(readers(text)).toBe(1)
    end(stop)
    expect(readers(text)).toBe(0)
  })
})

/** Content that unmounts the page in the middle of being built. */
const STOPS = '<div><Good /><Stop /><Good /></div>'
const STOPS_BARE = '<><Good /><Stop /><Good /></>'
/** Nothing is inserted after the unmount, so no failing insert ends the content. */
const QUITS = '<><Good /><Quit /></>'
const ROWS = '(n) => <div>{n === 1 ? <Stop /> : null}<Good /></div>'

describe.each(['compiled', 'h()'] as const)('a page unmounted by the content that an update builds (%s)', (path) => {
  function run(page: string) {
    const w = world(path, page)
    w.page.stop = mount(Core.h(w.App, null), host)
    w.on.set(true)

    return w
  }
  function expectEnded({ log, text }: ReturnType<typeof world>, neverMounted = 0) {
    expect(log.filter((l) => l === 'setup').length, 'it was built').toBeGreaterThan(0)
    expect(log.filter((l) => l === 'unmount').length).toBe(log.filter((l) => l === 'setup').length - neverMounted)
    expect(readers(text)).toBe(0)
    expect(host.innerHTML).toBe('')
    expect(_of, 'the frame is closed and empty').toEqual({ d: 0, l: [] })
  }

  it.each(Object.entries({
    Show: `<main><Show when={() => on()}>${STOPS}</Show></main>`,
    'the fallback of a Show': `<main><Show when={() => !on()} fallback={${STOPS}}><b>on</b></Show></main>`,
    Match: `<main><Switch><Match when={() => on()}>${STOPS}</Match></Switch></main>`,
    'an accessor that was empty': `<main>{() => on() ? ${STOPS} : null}</main>`,
    'an accessor that was a text': `<main>{() => on() ? ${STOPS} : 'text'}</main>`,
    'an accessor that was an element': `<main>{() => on() ? ${STOPS} : <b>off</b>}</main>`,
    'KeepAlive': `<main><Show when={() => on()}><KeepAlive>${STOPS}</KeepAlive></Show></main>`,
  }))('%s: the new content ends too', (_, page) => {
    expectEnded(run(page))
  })

  // A fragment, because one element as content hides the leak: its insert throws, and that ends it.
  it('a fragment in an accessor that was a text: the new content ends too', () => {
    const w = run(`<main>{() => on() ? ${STOPS_BARE} : 'text'}</main>`)
    // Known gap (0.61): through h() the second <Good> finds no place, and a component whose own output fails to
    // mount does not run its onUnmount. Nothing of it follows a signal.
    expectEnded(w, path === 'h()' ? 1 : 0)
  })

  it.each(Object.entries({
    'a Show': `<main><Show when={() => on()}>${QUITS}</Show></main>`,
    'an accessor that was empty': `<main>{() => on() ? ${QUITS} : null}</main>`,
    'an accessor that was a text': `<main>{() => on() ? ${QUITS} : 'text'}</main>`,
    'an accessor that was an element': `<main>{() => on() ? ${QUITS} : <b>off</b>}</main>`,
    'a Transition': '<main><Transition show={() => on()}><div><Good /><Quit /></div></Transition></main>',
    'a Transition around a fragment': `<main><Transition show={() => on()}>${QUITS}</Transition></main>`,
    'a TransitionGroup': '<main><TransitionGroup items={() => on() ? [1, 2] : []} keyFn={(n) => n} render={() => <div><Good /><Quit /></div>} /></main>',
  }))('%s: content whose last part unmounts the page ends too', (_, page) => {
    expectEnded(run(page))
  })

  /** Without CSS a leave ends in the next frame: long enough for whatever would still come. */
  const later = () => new Promise((done) => setTimeout(done, 80))
  const ROW = '<div><Good /></div>'

  it('an onBeforeLeave of a Transition that unmounts the page: no leave starts', async () => {
    const w = run(`<main><Transition show={() => !on()} onBeforeLeave={() => page.stop()} onAfterLeave={() => { log.push('afterLeave') }}>${ROW}</Transition></main>`)
    await later()
    expect(w.log).toEqual(['setup', 'unmount'])
    expectEnded(w)
  })

  it('an onBeforeLeave of a TransitionGroup that unmounts the page: each row ends once, no new one is built', async () => {
    const w = run(`<main><TransitionGroup items={() => on() ? [2, 3] : [1, 2]} keyFn={(n) => n} render={() => ${ROW}} onBeforeLeave={() => page.stop()} onAfterLeave={() => { log.push('afterLeave') }} /></main>`)
    await later()
    expect(w.log).toEqual(['setup', 'setup', 'unmount', 'unmount'])
    expectEnded(w)
  })

  // Compiled, `plainRow` is a template: the group keeps its element after the row has ended.
  it.each([`() => ${ROW}`, 'plainRow'])('an onBeforeEnter of a TransitionGroup that unmounts the page: no other row is told (%s)', async (render) => {
    const w = run(`<main><TransitionGroup items={() => on() ? [1, 2] : []} keyFn={(n) => n} render={${render}} onBeforeEnter={() => { log.push('beforeEnter'); page.stop() }} /></main>`)
    await later()
    expect(w.log.filter((l) => l === 'beforeEnter')).toEqual(['beforeEnter'])
    if (render !== 'plainRow') expectEnded(w)
    expect(host.innerHTML).toBe('')
  })

  it('a KeepAlive that failed at first and is built by a later run: its content ends too', () => {
    const w = world(path, `<main><KeepAlive active={() => on()}><Good /><i>{() => boom()}</i><Quit /></KeepAlive></main>`)
    w.page.stop = mount(Core.h(w.App, null), host)
    w.log.length = 0
    w.armed.now = false
    w.on.set(true)
    expectEnded(w)
  })

  it.each(['LateStop', 'LateQuit'])('the result of an async component ends too (%s)', async (name) => {
    const w = run(`<main><${name} /></main>`)
    await vi.waitFor(() => expect(w.log).toContain('setup'))
    expectEnded(w)
  })

  it('a lazy component behind a text fallback ends too', async () => {
    const w = run('<main><Suspense fallback="wait"><LazyStop /></Suspense></main>')
    expect(host.textContent).toBe('wait')
    await vi.waitFor(() => expect(w.log).toContain('setup'))
    expectEnded(w)
  })

  it.each(Object.entries({
    'the result of an async component': '<section><LateStop /></section>',
    'a lazy component': '<section><Suspense fallback="wait"><LazyStop /></Suspense></section>',
  }))('hydrated: %s ends too', async (_, page) => {
    host.innerHTML = await renderToString(Core.h(world(path, page, false, true).App, null))
    const server = host.querySelector('u')
    expect(server, 'the server sent the content').not.toBeNull()
    const w = world(path, page)
    w.page.stop = hydrateRoot(host, Core.h(w.App, null))
    expect(w.log, 'its content comes later').toEqual([])
    expect(host.querySelector('u'), 'the server content waits for it').toBe(server)
    await vi.waitFor(() => expect(w.log).toContain('setup'))
    expectEnded(w)
  })

  it.each(Object.entries({
    'a <For>': `<main><For each={() => on() ? [1, 2] : []} by={(n) => n}>{${ROWS}}</For></main>`,
    'a <For> with rows before': `<main><For each={() => on() ? [0, 1, 2] : [0]} by={(n) => n}>{${ROWS}}</For></main>`,
    'a <For> whose rows are all new': `<main><For each={() => on() ? [1, 2] : [8, 9]} by={(n) => n}>{${ROWS}}</For></main>`,
    'a keyed .map()': `<main>{() => (on() ? [1, 2] : []).map((n) => <div key={n}>{n === 1 ? <Stop /> : null}<Good /></div>)}</main>`,
    'a <For> whose next row throws': `<main><For each={() => on() ? [1, 2, 3] : []} by={(n) => n}>{(n) => n === 3 ? <i ref={bad} /> : <div>{n === 1 ? <Stop /> : null}<Good /></div>}</For></main>`,
  }))('%s: the rows built after the unmount end too', (_, page) => {
    expectEnded(run(page))
  })

  // Known gap (0.61): the old content is ended by the update and once more by the unmount in its own `onUnmount`.
  it.fails.each(Object.entries({
    Show: '<main><Show when={() => !on()} fallback={<b>off</b>}><Bye /></Show></main>',
    'a <For>': '<main><For each={() => on() ? [2] : [1]} by={(n) => n}>{(n) => n === 1 ? <Bye /> : <b>off</b>}</For></main>',
  }))('known gap: %s: an onUnmount of the old content that unmounts the page runs once', (_, page) => {
    expect(run(page).log).toEqual(['setup', 'unmount'])
  })
})

describe.each(['compiled', 'h()'] as const)('an async component whose result throws (%s)', (path) => {
  it('what it had built ends, and the boundary shows its fallback', async () => {
    const { App, log, text } = world(path, '<ErrorBoundary fallback={() => <b>failed</b>}><Late /></ErrorBoundary>')
    const stop = mount(Core.h(App, null), host)
    await vi.waitFor(() => expect(host.textContent).toBe('failed'))
    expect(log).toEqual(['setup', 'unmount'])
    expect(readers(text)).toBe(0)
    end(stop)
    expect(log).toEqual(['setup', 'unmount'])
  })
})

describe.each(['compiled', 'h()'] as const)('an error in content that is built late reaches the boundary (%s)', (path) => {
  const cases = Object.entries({
    'a fallback that throws': '<ErrorBoundary fallback={() => <><Good /><i>{() => boom()}</i></>}><i ref={bad} /></ErrorBoundary>',
    'content built in a function prop': '<Slot render={() => <><Good /><i>{() => boom()}</i></>} />',
    'an update': '<Show when={() => on()}>{() => <><Good /><i>{() => boom()}</i></>}</Show>',
  })
  function shown(content: string): string | null {
    const { App, on } = world(path, `<ErrorBoundary fallback={() => <b>failed</b>}>${content}</ErrorBoundary>`)
    const stop = mount(Core.h(App, null), host)
    on.set(true)
    const text = host.textContent
    stop()

    return text
  }
  for (const [name, content] of cases) {
    // Until #5496 hands the error of a reader to the boundary above it, these miss it. Then: always `it`.
    if (path === 'h()' || name === 'a fallback that throws') {
      it.fails(`${name} (not yet: #5496)`, () => {
        expect(shown(content)).toBe('failed')
      })
    } else {
      it(name, () => {
        expect(shown(content)).toBe('failed')
      })
    }
  }
})
