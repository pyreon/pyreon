/**
 * `<Async of={user}>{props.children}</Async>`: a component that hands its child on
 * hands on a function too, with the arguments it is called with. A component that
 * only places the child goes on following it.
 */
import { type AsyncLike, type ComponentFn, h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { describe, expect, it } from 'vitest'
import { hydrateRoot, mount } from '../index'
import { backends, type Compile, evalApp } from './_compiled-app'

/** What `Wrap` does with the child of `App`. */
const WAYS: [way: string, wrap: string][] = [
  ['props.children', 'return <To>{props.children}</To>'],
  ['a const', 'const kids = props.children\n return <To>{kids}</To>'],
  ['splitProps', "const [own] = splitProps(props, ['children'])\n return <To>{own.children}</To>"],
  ['a const of splitProps', "const [own] = splitProps(props, ['children'])\n const kids = own.children\n return <To>{kids}</To>"],
  ['a type', 'return <To>{(props.children as Render)!}</To>'],
  ['a member of a prop', 'return <To>{props.more?.row}</To>'],
  ['a list', "return <To>{props.list[props.at]}</To>"],
  ['a condition', 'return <To>{props.never ? null : props.children}</To>'],
  ['&&', 'return <To>{props.at === 0 && props.children}</To>'],
  ['??', 'return <To>{props.never ?? props.children}</To>'],
  ['a comment beside it', 'return <To>\n  {/* the row */}\n  {props.children}\n</To>'],
  ['two components', 'return <Inner>{props.children}</Inner>'],
  ['inside an element', 'return <div><To>{props.children}</To></div>'],
  ['the prop `children`', 'return <To children={props.children} />'],
]

const source = (to: string, wrap: string, child: string): string => `
type Render = (value: () => number) => unknown
const To = (props) => ${to}
function Inner(props) { return <To>{props.children}</To> }
function Wrap(props) { ${wrap} }
const show = ${child}
function App() {
  return <Wrap at={0} more={{ row: other() ? other() : show }} list={[other() ? other() : show]}>{other() ? other() : show}</Wrap>
}`

const CALLS = '<section>{() => props.children(n, "second")}</section>'
const PLACES = '<section>{props.children}</section>'
const plain = (html: string): string => html.replace(/<!--[\s\S]*?-->|<\/?div>/g, '')

const scopeOf = () => ({ n: signal(1), other: signal<unknown>(null), seen: [] as number[] })

const appOf = (compile: Compile, text: string, target: 'client' | 'server' | 'templates', scope: object): ComponentFn =>
  evalApp(compile(text, target), { ...scope }) as ComponentFn

describe.each(backends)('a child that a component hands on, %s', (_name, compile) => {
  describe.each(WAYS)('%s', (_way, wrap) => {
    const called = source(CALLS, wrap, '(value, second) => <b title={second}>{value()}</b>')

    it('gets its arguments, and is the one of now', () => {
      const scope = scopeOf()
      const root = document.createElement('div')
      const stop = mount(h(appOf(compile, called, 'client', scope), null), root)
      expect(plain(root.innerHTML)).toBe('<section><b title="second">1</b></section>')

      scope.n.set(2)
      expect(plain(root.innerHTML)).toBe('<section><b title="second">2</b></section>')

      scope.other.set((value: () => number, second: string) => h('i', null, second, () => value()))
      expect(plain(root.innerHTML)).toBe('<section><i>second2</i></section>')

      scope.n.set(3)
      expect(plain(root.innerHTML)).toBe('<section><i>second3</i></section>')
      stop()
    })

    it.each(['server', 'templates'] as const)('gets its arguments on the server, and the page is taken over: %s', async (target) => {
      const scope = scopeOf()
      const root = document.createElement('div')
      root.innerHTML = await renderToString(h(appOf(compile, called, target, scope), null))
      expect(plain(root.innerHTML)).toBe('<section><b title="second">1</b></section>')

      const first = root.querySelector('b')
      const stop = hydrateRoot(root, h(appOf(compile, called, 'client', scope), null))
      expect(root.querySelector('b')).toBe(first)

      scope.n.set(2)
      expect(root.querySelector('b')).toBe(first)
      expect(plain(root.innerHTML)).toBe('<section><b title="second">2</b></section>')
      stop()
    })

    it('is called without arguments where it is only placed, and is followed', async () => {
      const placed = source(PLACES, wrap, '(...given) => (seen.push(given.length), n())')
      const scope = scopeOf()
      const html = await renderToString(h(appOf(compile, placed, 'server', scope), null))
      expect(plain(html)).toBe('<section>1</section>')

      const server = document.createElement('div')
      server.innerHTML = html
      const fresh = document.createElement('div')
      const App = appOf(compile, placed, 'client', scope)
      const stops = [hydrateRoot(server, h(App, null)), mount(h(App, null), fresh)]
      const later: [value: unknown, page: string][] = [
        [null, '1'],
        [h('i', null, 'an element'), '<i>an element</i>'],
        [() => `${scope.n()} again`, '1 again'],
        ['a text', 'a text'],
      ]
      for (const [value, page] of later) {
        scope.other.set(value)
        expect(plain(server.innerHTML)).toBe(`<section>${page}</section>`)
        expect(plain(fresh.innerHTML)).toBe(`<section>${page}</section>`)
      }
      expect(new Set(scope.seen)).toEqual(new Set([0]))
      for (const stop of stops) stop()
    })

    it('is a function for a component that asks', () => {
      const root = document.createElement('div')
      const stop = mount(h(appOf(compile, source('<p>{typeof props.children}</p>', wrap, '"a text"'), 'client', scopeOf()), null), root)
      expect(root.textContent).toBe('function')
      stop()
    })
  })

  it('<Async> and <For> get the function', () => {
    const rows = signal([{ id: 1, name: 'Ada' }])
    const of: AsyncLike<{ id: number; name: string }[]> = { pending: () => false, error: () => null, data: () => rows() }
    const text = `
function List(props) { return <ul><For each={props.each} by={(r) => r.id}>{props.children}</For></ul> }
function Loaded(props) { return <Async of={props.of}>{props.children}</Async> }
function App() { return <Loaded of={of}>{(all) => <List each={all()}>{(row) => <li>{row.name}</li>}</List>}</Loaded> }`
    const root = document.createElement('div')
    const stop = mount(h(appOf(compile, text, 'client', { of }), null), root)
    expect(plain(root.innerHTML)).toBe('<ul><li>Ada</li></ul>')

    rows.set([...rows(), { id: 2, name: 'Bo' }])
    expect(plain(root.innerHTML)).toBe('<ul><li>Ada</li><li>Bo</li></ul>')
    stop()
  })

  // The rule leaves calls out: nearly every child that changes is one, and gives text.
  it('what a call returns is handed on with the prop `children`', () => {
    const page = (to: string): string => {
      const root = document.createElement('div')
      const text = `
const To = (props) => ${CALLS}
const Wrap = (props) => ${to}
const make = () => (value, second) => <b title={second}>{value?.()}</b>
const App = () => <Wrap make={make} />`
      const stop = mount(h(appOf(compile, text, 'client', scopeOf()), null), root)
      const html = plain(root.innerHTML)
      stop()

      return html
    }
    expect(page('<To children={props.make()} />')).toBe('<section><b title="second">1</b></section>')
    expect(page('<To>{props.make()}</To>')).toBe('<section><b></b></section>')
  })
})
