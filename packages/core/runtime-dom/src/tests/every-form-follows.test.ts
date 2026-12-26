/**
 * A page whose value changes after it was shown has to look exactly like a page that
 * is mounted with the new value, whatever way the value is written in JSX. The forms
 * are in `_form-grammar.ts`; both backends of the compiler have to write the same code
 * for each, and that code has to follow. A frozen value shows no error anywhere, so
 * only a comparison with a fresh page finds one.
 */
import { type ComponentFn, createContext, createReactiveContext, h, provide } from '@pyreon/core'
import { createStore, type Signal, signal } from '@pyreon/reactivity'
import { describe, expect, it, vi } from 'vitest'
import { mount } from '../index'
import { backends, loadApp, type Scope } from './_compiled-app'
import { EXPRESSIONS, GETTER_PLACES, GETTERS, HANDLER_PLACES, HANDLERS, ONCE, PLACES, SHAPES, type Source, SOURCES, write } from './_form-grammar'

type State = [x: string, c: boolean]

const [, javascript] = backends[0]!
const rust = backends.find(([name]) => name === 'Rust')?.[1]

const Live = createReactiveContext('')
const Holder = createContext<{ s: () => string }>({ s: () => '' })

type Program = ReturnType<typeof loadApp>

/** One page of the program, with signals of its own. */
function open(program: Program, [firstX, firstC]: State) {
  const x = signal(firstX)
  const c = signal(firstC)
  const store = createStore({ x: firstX })
  const followers: Signal<string>[] = []
  const hits: unknown[] = []
  const scope: Scope = {
    x,
    c,
    store,
    known: x,
    KEY: 'x',
    LOOK: { red: 'l1', blue: 'l2', '': 'l3' },
    ROWS: ['r1', 'r2'],
    YES: true,
    Live,
    Holder,
    read: () => x(),
    follow: (n: Signal<string>) => followers.push(n),
    same: (v: unknown) => v,
    asProps: (v: unknown) => ({ v }),
    asTitle: (title: unknown) => ({ title }),
    hit: (v: unknown) => hits.push(v),
    hitter: (get: () => unknown) => () => hits.push(get()),
    hitWith: (v: unknown) => () => hits.push(v),
    PRESSED: { red: () => hits.push('red'), blue: () => hits.push('blue') },
    stop: () => hits.push('stop'),
  }
  const App = program(scope) as ComponentFn
  const root = document.createElement('div')
  const stop = mount(
    h(() => {
      provide(Live, () => x())
      provide(Holder, { s: x })

      return h(App, null)
    }, null),
    root,
  )

  return {
    stop,
    to([nextX, nextC]: State): void {
      c.set(nextC)
      x.set(nextX)
      store.x = nextX
      for (const n of followers) n.set(nextX)
    },
    /** What a user sees: the page without its markers, what the fields hold, what a click does. */
    look(): string {
      hits.length = 0
      const button = root.querySelector('button')
      button?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      button?.dispatchEvent(new Event('scroll'))
      const fields = [...root.querySelectorAll<HTMLInputElement>('input, textarea')].map((el) => `${el.value} ${el.checked}`)
      const page = root.innerHTML.replace(/<!--[^>]*-->/g, '')

      // A field's attribute is only where it started.
      return `${fields.length > 0 ? '' : page} ${fields.join()} ${hits.map(String).join()}`
    },
  }
}

/** The names of the scope that `open` makes. */
const NAMES = 'x c store known KEY LOOK ROWS YES Live Holder read follow same asProps asTitle hit hitter hitWith PRESSED stop'.split(' ')

const WALKS: State[][] = [
  [['red', true], ['blue', true], ['blue', false], ['', false], ['red', true]],
  [['', false], ['blue', true]],
]

/** The first change after which the page is not what a fresh one is, or null. */
function wrong(program: Program): string | null {
  const fresh = new Map<string, string>()

  for (const [first, ...rest] of WALKS) {
    const page = open(program, first!)
    for (const state of rest) {
      page.to(state)
      const name = state.join()
      if (!fresh.has(name)) {
        const other = open(program, state)
        fresh.set(name, other.look())
        other.stop()
      }
      const now = page.look()
      if (now !== fresh.get(name)) {
        page.stop()

        return `after ${first} -> ${state}: ${now}, and a fresh page: ${fresh.get(name)}`
      }
    }
    page.stop()
  }

  return null
}

const plain = EXPRESSIONS[0]!
const asFunction = SHAPES[0]!
const text = PLACES[0]!

/** Every third pair, in a pattern that meets each form of both lists. */
const pairs = <A, B, R>(a: A[], b: B[], program: (a: A, b: B) => R): R[] =>
  a.flatMap((x, i) => b.flatMap((y, j) => ((i + j) % 3 === 0 ? [program(x, y)] : [])))

/** The forms that do not follow, by the line that is written, and what they show. */
function frozen(programs: string[]): string[] {
  const found: string[] = []
  // A program that throws shows the same nothing before and after: that is no pass.
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {})

  for (const source of programs) {
    const code = javascript(source, 'client', ['known'])
    if (rust) expect(rust(source, 'client', ['known']), source).toBe(code)
    const what = wrong(loadApp(code, NAMES)) ?? errors.mock.calls[0]?.map(String).join(' ')
    errors.mockClear()
    if (what) found.push(`${source.split('\n').at(-3)}\n    ${what}`)
  }
  errors.mockRestore()

  return found
}

describe('every way to write a value in JSX follows it', { timeout: 120_000 }, () => {
  it('each source at each place', () => {
    expect(frozen(pairs(SOURCES, PLACES, (s, p) => write(s, plain, p, asFunction)))).toEqual([])
  })

  it('each source in each expression', () => {
    expect(frozen(pairs(SOURCES, EXPRESSIONS, (s, e) => write(s, e, text, asFunction)))).toEqual([])
  })

  it.each(['x()', "props['x']"])('%s in each expression at each place', (read) => {
    expect(frozen(pairs(EXPRESSIONS, PLACES, (e, p) => write({ read }, e, p, asFunction)))).toEqual([])
  })

  it('a function that reads it, at each place', () => {
    expect(frozen(GETTERS.flatMap((s) => GETTER_PLACES.map((p) => write(s, plain, p, asFunction))))).toEqual([])
  })

  it('each handler that is not written here', () => {
    expect(frozen(HANDLERS.flatMap((s) => HANDLER_PLACES.map((p) => write(s, plain, p, asFunction))))).toEqual([])
  })

  it.each(backends)('a handler that reads a counter keeps the one of its row, %s', (_name, compile) => {
    const pressed: number[] = []
    const program = loadApp(
      compile(
        `function Rows(props) { let n = 0; return <ul>{props.names.map((name) => { n++; return <li><button onClick={props.press[n]}>{name}</button></li> })}</ul> }
        function App() { return <Rows names={['a', 'b']} press={PRESS} /> }`,
        'client',
      ),
      ['PRESS'],
    )
    const root = document.createElement('div')
    const stop = mount(h(program({ PRESS: [0, 1, 2].map((n) => () => pressed.push(n)) }) as ComponentFn, null), root)
    for (const button of root.querySelectorAll('button')) button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    stop()
    expect(pressed).toEqual([1, 2])
  })

  it.each(backends)('a component gets the handler of now, or none, %s', (_name, compile) => {
    const canSave = signal(false)
    const saved: unknown[][] = []
    const program = loadApp(
      compile(
        `function Save(props) { return <button onClick={() => props.onSave(1, 2)}>{props.onSave ? 'Save' : 'Read only'}</button> }
        function App() { return <Save onSave={canSave() ? save : undefined} /> }`,
        'client',
      ),
      ['canSave', 'save'],
    )
    const root = document.createElement('div')
    const stop = mount(h(program({ canSave, save: (...args: unknown[]) => saved.push(args) }) as ComponentFn, null), root)
    expect(root.textContent).toBe('Read only')
    canSave.set(true)
    expect(root.textContent).toBe('Save')
    root.querySelector('button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    stop()
    expect(saved).toEqual([[1, 2]])
  })

  it.each(SHAPES.map((shape) => [shape('props', '…'), shape] as const))('in %s', (_name, shape) => {
    const programs = pairs(SOURCES, PLACES, (s, p) => write(s, plain, p, shape))
    expect(frozen(programs.filter((_, i) => i % 9 === 0))).toEqual([])
  })

  // Not live, and `reactivity-rules.md` says so. A form that starts to follow leaves both lists.
  it.each(ONCE)('reads once: %s', (_name, form: Source, place = text) => {
    expect(frozen([write(form, plain, place, asFunction)])).toHaveLength(1)
  })
})
