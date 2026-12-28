/**
 * `const ranked = rank(props.items)` follows its props where JSX reads it. When rows
 * read it, it is evaluated once per change for all of them, and not once per row.
 */
import { type ComponentFn, ErrorBoundary, h } from '@pyreon/core'
import { type Signal, signal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { describe, expect, it, vi } from 'vitest'
import { hydrateRoot, mount } from '../index'
import { backends, type Compile, evalApp } from './_compiled-app'

const numbers = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1)

/** A table of bars, as wide as their share of the largest one. */
const TABLE = `function Table(props) {
  const ranked = rank(props.items)
  const max = Math.max(...ranked)
  return <ul title={props.title}>{ranked.map((n) => <li style={\`width:\${(n / max) * 100}%\`}>{n} of {max}</li>)}</ul>
}
function App() { return <Table items={items()} title={title()} /> }`

function setup(count: number) {
  const items = signal(numbers(count))
  const title = signal('one')
  const rank = vi.fn((list: number[]) => list.toSorted((a, b) => b - a))

  return { items, title, rank, scope: { items, title, rank } }
}

/** The page of `scope` without its markers. */
const text = (root: HTMLElement): string => root.innerHTML.replace(/<!--[^>]*-->/g, '')

describe.each(backends)('a const that rows read, %s', (_name, compile: Compile) => {
  it('is evaluated once for 1,000 rows, and once per change', () => {
    const { items, title, rank, scope } = setup(1000)
    const App = evalApp(compile(TABLE, 'client'), scope) as ComponentFn
    const root = document.createElement('div')
    const stop = mount(h(App, null), root)
    expect(root.querySelectorAll('li')).toHaveLength(1000)
    expect(rank).toHaveBeenCalledTimes(1)

    items.set(numbers(500))
    expect(root.querySelectorAll('li')).toHaveLength(500)
    expect(root.querySelector('li')?.textContent).toBe('500 of 500')
    expect(rank).toHaveBeenCalledTimes(2)

    title.set('two')
    expect(root.querySelector('ul')?.title).toBe('two')
    expect(rank).toHaveBeenCalledTimes(2)

    stop()
    items.set(numbers(3))
    expect(rank).toHaveBeenCalledTimes(2)
  })

  it.each(['server', 'templates'] as const)('is evaluated once on the server, and once when the page is taken over: %s', async (target) => {
    const { items, rank, scope } = setup(200)
    const root = document.createElement('div')
    root.innerHTML = await renderToString(h(evalApp(compile(TABLE, target), scope) as ComponentFn, null))
    expect(root.querySelectorAll('li')).toHaveLength(200)
    expect(rank).toHaveBeenCalledTimes(1)

    const first = root.querySelector('li')
    const stop = hydrateRoot(root, h(evalApp(compile(TABLE, 'client'), scope) as ComponentFn, null))
    expect(root.querySelector('li')).toBe(first)
    expect(rank).toHaveBeenCalledTimes(2)

    items.set(numbers(2))
    expect(root.textContent).toBe('2 of 21 of 2')
    expect(rank).toHaveBeenCalledTimes(3)
    stop()
  })

  it.each([
    ['a row callback', '{props.items.map((n) => <i>{best}</i>)}'],
    ['a row with a body', '{props.items.map((n) => { const b = best + 0; return <i>{b}</i> })}'],
    ['<For>', '<For each={props.items} by={(n) => n}>{(n) => <i>{best}</i>}</For>'],
    ['a helper', '{props.items.map(row)}'],
    ['a component in the rows', '{props.items.map((n) => <Cell v={best} />)}'],
    ['rows in rows', '{props.items.map((n) => <b>{[n].map(() => <i>{best}</i>)}</b>)}'],
    ['a const of it', '{props.items.map((n) => <i>{shown}</i>)}'],
  ])('is evaluated once per change for %s', (_what, rows) => {
    const { items, rank, scope } = setup(20)
    const App = evalApp(
      compile(
        `function Cell(props) { return <i>{props.v}</i> }
        function Rows(props) {
          const best = rank(props.items)[0]
          const shown = best
          const row = (n) => <i>{best}</i>
          return <p>${rows}</p>
        }
        function App() { return <Rows items={items()} /> }`,
        'client',
      ),
      scope,
    ) as ComponentFn
    const root = document.createElement('div')
    const stop = mount(h(App, null), root)
    expect(rank).toHaveBeenCalledTimes(1)
    items.set(numbers(3))
    expect([...root.querySelectorAll('i')].map((el) => el.textContent)).toEqual(['3', '3', '3'])
    expect(rank).toHaveBeenCalledTimes(2)
    stop()
  })

  it.each([
    ['an arrow', 'export default (props) => {BODY}'],
    ['a function', 'export default function (props) {BODY}'],
    ['a lowercase name', 'export default function rows(props) {BODY}'],
    ['an arrow with a type', 'export default ((props) => {BODY}) as ComponentFn'],
    ['a function with a type', 'export default (function (props) {BODY}) satisfies ComponentFn'],
    ['a name, and a type around the function', 'const Rows = ((props) => {BODY}) as ComponentFn'],
  ])('is evaluated once per change in a component that is %s', (_what, form) => {
    const { items, rank, scope } = setup(20)
    const source = `${form.replace('BODY', ' const best = rank(props.items)[0]; return <p>{props.items.map((n) => <i>{best}</i>)}</p> ')}
      function App() { return <Rows items={items()} /> }`
    const App = evalApp(compile(source, 'client').replace('export default ', 'const Rows = '), scope) as ComponentFn
    const root = document.createElement('div')
    const stop = mount(h(App, null), root)
    expect(root.querySelectorAll('i')).toHaveLength(20)
    expect(rank).toHaveBeenCalledTimes(1)
    items.set(numbers(3))
    expect([...root.querySelectorAll('i')].map((el) => el.textContent)).toEqual(['3', '3', '3'])
    expect(rank).toHaveBeenCalledTimes(2)
    stop()
  })

  it('follows a function that gives the same object every time', () => {
    const top = signal(10)
    const scale = { max: 1, to: (max: number) => Object.assign(scale, { max }), at: (n: number) => n / scale.max }
    const App = evalApp(
      compile(
        `function Bars(props) { const x = scale.to(props.top); return <p>{[5, 10].map((n) => <i>{x.at(n)}</i>)}</p> }
        function App() { return <Bars top={top()} /> }`,
        'client',
      ),
      { top, scale },
    ) as ComponentFn
    const root = document.createElement('div')
    const stop = mount(h(App, null), root)
    expect(text(root)).toBe('<p><i>0.5</i><i>1</i></p>')
    top.set(20)
    expect(text(root)).toBe('<p><i>0.25</i><i>0.5</i></p>')
    stop()
  })

  it('leaves the rows alone when it comes out as the same number', () => {
    const items = signal([1, 9])
    const drawn = vi.fn((n: number) => n)
    const App = evalApp(
      compile(
        `function Bars(props) { const max = Math.max(...props.items); return <p>{[1, 2].map((n) => <i>{drawn(max)}</i>)}</p> }
        function App() { return <Bars items={items()} /> }`,
        'client',
      ),
      { items, drawn },
    ) as ComponentFn
    const root = document.createElement('div')
    const stop = mount(h(App, null), root)
    items.set([2, 9])
    expect(drawn).toHaveBeenCalledTimes(2)
    items.set([2, 8])
    expect(root.textContent).toBe('88')
    stop()
  })

  it('throws where it stands', () => {
    const missing = new Error('no such item')
    const find = (id: number): never => {
      throw Object.assign(missing, { id })
    }
    const caught = vi.fn((error: unknown) => (error as Error).message)
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {})
    const App = evalApp(
      compile(
        `function Item(props) { const item = find(props.id); after(); return <p>{[1].map(() => <i>{item.name}</i>)}</p> }
        function App() { return <ErrorBoundary fallback={(error) => caught(error)}><Item id={7} /></ErrorBoundary> }`,
        'client',
      ),
      { find, caught, ErrorBoundary, after: () => expect.unreachable('the component went on') },
    ) as ComponentFn
    const root = document.createElement('div')
    const stop = mount(h(App, null), root)
    expect(caught).toHaveBeenCalledExactlyOnceWith(missing)
    expect(root.textContent).toBe('no such item')
    stop()
    reported.mockRestore()
  })

  it('keeps the page when a later evaluation throws, and goes on with the next', () => {
    const id = signal(1)
    const find = (n: number): string => {
      if (n === 2) throw new Error('no such item')

      return `item ${n}`
    }
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {})
    const App = evalApp(
      compile(
        `function Item(props) { const item = find(props.id); return <p>{[1, 2].map(() => <i>{item}</i>)}</p> }
        function App() { return <Item id={id()} /> }`,
        'client',
      ),
      { find, id },
    ) as ComponentFn
    const root = document.createElement('div')
    const stop = mount(h(App, null), root)
    id.set(2)
    expect(root.textContent).toBe('item 1item 1')
    expect(reported).toHaveBeenCalledTimes(1)
    id.set(3)
    expect(root.textContent).toBe('item 3item 3')
    stop()
    reported.mockRestore()
  })

  it('stays with its component: two of them have one each', () => {
    const a = signal([1, 2])
    const b = signal([7])
    const rank = vi.fn((list: number[]) => list)
    const App = evalApp(
      compile(
        `function Rows(props) { const r = rank(props.items); return <p>{r.map((n) => <i>{n}/{r.length}</i>)}</p> }
        function App() { return <div><Rows items={a()} /><Rows items={b()} /></div> }`,
        'client',
      ),
      { a, b, rank },
    ) as ComponentFn
    const root = document.createElement('div')
    const stop = mount(h(App, null), root)
    b.set([7, 8])
    expect(root.textContent).toBe('1/22/27/28/2')
    expect(rank).toHaveBeenCalledTimes(3)
    stop()
  })

  it('follows in an async component, on both sides of its await', async () => {
    const items: Signal<number[]> = signal([3, 1])
    const rank = vi.fn((list: number[]) => Math.max(...list))
    const App = evalApp(
      compile(
        `async function Rows(props) {
          const before = rank(props.items)
          await null
          const after = rank(props.items)
          return <p>{props.items.map((n) => <i>{before}{after}</i>)}</p>
        }
        function App() { return <Rows items={items()} /> }`,
        'client',
      ),
      { items, rank },
    ) as ComponentFn
    const root = document.createElement('div')
    const stop = mount(h(App, null), root)
    await vi.waitFor(() => expect(root.textContent).toBe('3333'))
    items.set([5, 1])
    expect(root.textContent).toBe('5555')
    stop()
    const calls = rank.mock.calls.length
    items.set([6, 1])
    expect(rank).toHaveBeenCalledTimes(calls)
  })
})
