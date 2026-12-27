/**
 * `_tplNs` is `_tpl` for a template that needs to know its namespace: the compiler calls it
 * for a root that is SVG or MathML content, for a root whose tag HTML shares with SVG, and
 * when something is mounted into an `<svg>` or a `<math>` of the template. Only an app with
 * such a template carries its code. Output of a compiler that gave these flags to `_tpl`
 * would be HTML without a word, so it is an error that says what to do.
 */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '../index'
import { _mountChild, _rsCollapse, _rsCollapseDyn, _rsCollapseDynH, _rsCollapseH, _tpl } from '../template'
import { _tplNs } from '../template-ns'
import { backends, loadApp } from './_compiled-app'

const SVG = 'http://www.w3.org/2000/svg'
const HTML = 'http://www.w3.org/1999/xhtml'
const OLDER = '[Pyreon] Compiled by an older @pyreon/compiler. Build this library again with the current one.'
const none = () => null

let host: HTMLElement

beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'))
})

afterEach(() => {
  vi.unstubAllEnvs()
  host.remove()
})

describe.each(['development', 'production'])('output of an older compiler, %s', (mode) => {
  beforeEach(() => vi.stubEnv('NODE_ENV', mode))

  // 2: SVG content, 4: MathML content, 64: a tag HTML shares with SVG; with 1 (late) and 128 (shown in HTML) too.
  it.each([2, 3, 4, 5, 64, 65, 130, 192])('`_tpl` with flag %i throws', (flags) => {
    expect(() => _tpl('<a>x</a>', none, flags)).toThrow(OLDER)
    expect(() => _tpl('<a>x</a>', none, flags, 'key')).toThrow(OLDER)
  })

  it('a collapsed root with a number for its last argument throws', () => {
    const [dark, old] = [() => false, 64 as never]
    expect(() => _rsCollapse('<a></a>', 'l', 'l', dark, null, old)).toThrow(OLDER)
    expect(() => _rsCollapse('<a></a>', 'l', 'd', dark, null, old)).toThrow(OLDER)
    expect(() => _rsCollapseH('<a></a>', 'l', 'd', dark, {}, null, old)).toThrow(OLDER)
    expect(() => _rsCollapseDyn('<a></a>', ['l', 'd'], () => 0, dark, null, old)).toThrow(OLDER)
    expect(() => _rsCollapseDynH('<a></a>', ['l', 'd'], () => 0, dark, {}, null, old)).toThrow(OLDER)
  })

  it('the flags `_tpl` has do not', () => {
    for (const flags of [undefined, 0, 1, 8, 128, 256]) expect(() => _tpl('<b>x</b>', none, flags)).not.toThrow()
  })
})

it('a component that is a link, in an <svg> of older output: HTML, and the warning names the step', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  // What an older compiler made of `<svg>{props.children}</svg>`: `_tpl`, without a word about the <svg>.
  const Frame = (props: { children?: unknown }) =>
    _tpl('<svg></svg>', (root) => _mountChild(props.children as never, root, null)) as never
  const Link = () => _tplNs('<a class="it">x</a>', none, 64) as never
  mount(h(Frame, null, h(Link, null)), host)
  const said = warn.mock.calls.map(([text]) => String(text))
  warn.mockRestore()

  expect(host.querySelector('.it')?.namespaceURI).toBe(HTML)
  expect(said).toEqual([expect.stringContaining('an older @pyreon/compiler made the library that has the element around it: build that library again')])
})

it('a late one is made anew by each mount', () => {
  const bound: Element[] = []
  const item = _tplNs('<g><path></path></g>', (el) => (bound.push(el), null), 3) as never
  expect(bound).toEqual([])
  const places = ['a', 'b'].map(() => host.appendChild(document.createElementNS(SVG, 'svg')))
  for (const place of places) mount(item, place)
  expect(bound.map((el) => el.namespaceURI)).toEqual([SVG, SVG])
  expect(places.map((el) => el.firstElementChild)).toEqual(bound)
  expect(bound[0]).not.toBe(bound[1])
})

it('a late one at a tag HTML shares with SVG is what the place it is mounted in makes of it', () => {
  const item = _tplNs('<a>x</a>', none, 65) as never
  const svg = host.appendChild(document.createElementNS(SVG, 'svg'))
  const p = host.appendChild(document.createElement('p'))
  mount(item, svg)
  mount(item, p)
  expect([svg, p].map((el) => el.firstElementChild?.namespaceURI)).toEqual([SVG, HTML])
})

it('one string is kept once for each namespace', () => {
  const made = [2, 0, 2, 0].map((flags) => (_tplNs('<a>kept apart</a>', none, flags) as unknown as { el: Element }).el.namespaceURI)
  expect(made).toEqual([SVG, HTML, SVG, HTML])
})

describe.each(backends)('what goes into an <svg> of a template, %s', (_name, compile) => {
  const show = (source: string): Element => {
    const on = signal(true)
    const App = loadApp(compile(source, 'client'), ['on'])({ on })
    mount(App() as never, host)
    // Made again by the update: that must not be HTML either.
    on.set(false)
    on.set(true)

    return host.querySelector('.it') as Element
  }

  it.each([
    ['a component', 'const Link = () => <a class="it">x</a>\nconst App = () => <div><svg><g><Link /></g></svg></div>'],
    ['a condition', 'const App = () => <div><svg>{on() ? <a class="it">x</a> : null}</svg></div>'],
    ['a component behind a condition', 'const Name = () => <title class="it">x</title>\nconst App = () => <svg>{on() ? <Name /> : null}</svg>'],
    ['an element from a constant', 'const App = () => { const link = <a class="it">x</a>; return <div><svg><g>{link}</g></svg></div> }'],
    ['an element from a prop', 'const Box = (props) => <div><svg>{props.icon}</svg></div>\nconst App = () => <Box icon={<a class="it">x</a>} />'],
    ['the child of a component', 'const Box = (props) => <g>{props.children}</g>\nconst App = () => <svg><Box><a class="it">x</a></Box></svg>'],
  ])('%s is SVG', (_what, source) => {
    expect(show(source).namespaceURI).toBe(SVG)
  })

  it('and HTML in a <foreignObject>', () => {
    const source = 'const Link = () => <a class="it">x</a>\nconst App = () => <svg><foreignObject><p><Link /></p></foreignObject></svg>'
    expect(show(source).namespaceURI).toBe(HTML)
  })
})
