/**
 * Several parts of one piece of content fail in the same update. The boundary around it shows its fallback for the first
 * one, and has taken the others too: they belong to what the fallback has replaced. Only an error of the fallback itself
 * goes to the boundary outside.
 */
import * as Core from '@pyreon/core'
import { createErrorBoundary } from '@pyreon/core/internal'
import { computed, setErrorHandler, signal } from '@pyreon/reactivity'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '../index'
import { compilePlainModule } from './plain-harness'

const OWN = 'const a = computed(() => user().name); const b = computed(() => user().age)'

/** A part with something that fails in two places. */
const PARTS: Record<string, string> = {
  'two texts': `const Part = () => { ${OWN}; return <section><p>{a()}</p><p>{b()}</p></section> }`,
  'two texts, computeds of the module': `${OWN}; const Part = () => <section><p>{a()}</p><p>{b()}</p></section>`,
  'two attributes': `const Part = () => { ${OWN}; return <section><p title={a()} id={b()}>x</p></section> }`,
  'a text and a condition': `const Part = () => { ${OWN}; return <section><p>{a()}</p>{b() ? <u>y</u> : <s>n</s>}</section> }`,
  'a text and a Show': `const Part = () => { ${OWN}; return <section><p>{a()}</p><Show when={() => b()}><u>y</u></Show></section> }`,
  'one computed in two texts': `const Part = () => { ${OWN}; return <section><p>{a()}</p><p>{a()}</p></section> }`,
  'two components': `const A = () => { ${OWN}; return <p>{a()}</p> }; const B = () => { ${OWN}; return <p>{b()}</p> }; const Part = () => <section><A /><B /></section>`,
  'plain functions': `const Part = () => { const a = () => user().name; const b = () => user().age; return <section><p>{a()}</p><p>{b()}</p></section> }`,
  'plain reads': `const Part = () => <section><p>{user().name}</p><p>{user().age}</p></section>`,
}

/** What stands in the boundary itself and not in a component: a computed that fails, and something else that does. */
const MIXED: Record<string, string> = {
  'a computed, then a plain read': '<h2>{a()}</h2><p>{user().age}</p>',
  'a plain read, then a computed': '<p>{user().age}</p><h2>{a()}</h2>',
  'a computed, then a plain attribute': '<h2>{a()}</h2><p title={user().age}>x</p>',
  'a computed, then a component that throws': '<h2>{a()}</h2><Throws />',
  'a computed, then what a component gets': '<h2>{a()}</h2><Says what={user().age} />',
  'two plain reads': '<h2>{user().name}</h2><p>{user().age}</p>',
}

const MIXED_PARTS = `${OWN}; const Throws = () => { throw new Error('throws') }; const Says = (props) => <i>{props.what}</i>`

const PAGE = `
const Bounded = (props) => <ErrorBoundary fallback={(error, reset) => { box[props.name] = reset; return <b>{props.name}</b> }}>{props.children}</ErrorBoundary>`

let host: HTMLElement
let stop: () => void
/** What the registered handlers hear. */
let reports: string[]
/** What the error handler of the app hears. */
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

/** The boundary around this part has gone with the content when it is told, so no boundary is left for it. */
const OF_THE_REST = ["Cannot read properties of null (reading 'age')"]

const shown = (): string => host.innerHTML.replace(/<!--.*?-->/g, '')

/** `content` with the menu of the page beside it, in a boundary of the page and one of its own. */
const nested = (content: string): string => `<Bounded name="page"><nav>menu</nav><Bounded name="part">${content}</Bounded></Bounded>`

/** As `nested`, and what `content` builds runs in the run of the boundary itself: no component is between them. */
const direct = (content: string): string =>
  `<Bounded name="page"><nav>menu</nav><ErrorBoundary fallback={() => <b>part</b>}>{() => open() ? <section>${content}</section> : null}</ErrorBoundary></Bounded>`

function page(more: string, content: string, isOpen: boolean, names: Record<string, unknown> = {}) {
  const user = signal<{ name: string; age: number } | null>(null)
  const open = signal(isOpen)
  const box: Record<string, () => void> = {}
  const { ErrorBoundary, Show } = Core
  const { App } = compilePlainModule<{ App: Core.ComponentFn }>(
    `${PAGE}\n${more}\nexport const App = () => <main>${content}</main>`,
    ['App'],
    { box, computed, ErrorBoundary, open, Show, user, ...names },
  ).exports
  stop = mount(Core.h(App, null), host)
  open.set(true)

  return { box, open, user }
}

describe.each([
  ['at once', true],
  ['opened in an update', false],
])('%s', (_, isOpen) => {
  it.each(Object.keys(PARTS))('%s: the nearest boundary shows it, and the page around it stays', (name) => {
    page(PARTS[name]!, nested('{() => open() ? <Part /> : null}'), isOpen)
    expect(shown()).toBe('<main><nav>menu</nav><b>part</b></main>')
    expect(told).toEqual([])
    // While the page is built each one is reported, because the content is still going on.
    if (!isOpen) expect(reports).toHaveLength(1)
  })

  it.each(Object.keys(PARTS))('%s: in a boundary that opens with them', (name) => {
    page(PARTS[name]!, `<Bounded name="page"><nav>menu</nav>{() => open() ? <Bounded name="part"><Part /></Bounded> : null}</Bounded>`, isOpen)
    expect(shown()).toBe('<main><nav>menu</nav><b>part</b></main>')
    expect(told).toEqual([])
  })

  it.each(Object.keys(MIXED))('%s, in the boundary itself: it shows them, and the page around it stays', (name) => {
    page(MIXED_PARTS, direct(MIXED[name]!), isOpen)
    expect(shown()).toBe('<main><nav>menu</nav><b>part</b></main>')
    expect(told).toEqual([])
  })

  it('a computed, then a condition with a plain read: the page around it stays, and the error handler hears the second one', () => {
    page(MIXED_PARTS, direct('<h2>{a()}</h2>{user().age ? <u>y</u> : <s>n</s>}'), isOpen)
    expect(shown()).toBe('<main><nav>menu</nav><b>part</b></main>')
    expect(told).toEqual(isOpen ? [] : OF_THE_REST)
  })

  it.each([
    ['in a text', '<p>{a()}</p>'],
    ['in a component', '<Reads />'],
  ])('a boundary that takes one kind of error shows it, and a computed %s fails with another one: the error handler hears that', (_kind, reads) => {
    const Missing = createErrorBoundary({ accepts: (error) => (error as Error).message === 'missing' })
    const more = `${OWN}; const Reads = () => { const name = a(); return <p>{name}</p> }; const Throws = () => { throw new Error('missing') }`
    page(more, `<Bounded name="page"><nav>menu</nav><Missing fallback={() => <b>not found</b>}>{() => open() ? <section>${reads}<Throws /></section> : null}</Missing></Bounded>`, isOpen, { Missing })
    expect(shown()).toBe(isOpen ? '<main><b>page</b></main>' : '<main><nav>menu</nav><b>not found</b></main>')
    expect(told).toEqual(isOpen ? [] : ["Cannot read properties of null (reading 'name')"])
  })

  it('"try again" that fails again shows the same fallback, and one that does not shows the content', () => {
    const w = page(PARTS['two texts']!, nested('{() => open() ? <Part /> : null}'), isOpen)
    for (let i = 0; i < 2; i++) {
      w.box.part!()
      expect(shown()).toBe('<main><nav>menu</nav><b>part</b></main>')
    }
    w.user.set({ name: 'Ann', age: 7 })
    w.box.part!()
    expect(shown()).toBe('<main><nav>menu</nav><section><p>Ann</p><p>7</p></section></main>')
    // It takes the next error too.
    w.user.set(null)
    expect(shown()).toBe('<main><nav>menu</nav><b>part</b></main>')
    expect(told).toEqual([])
  })

  it.each([
    ['a text', '<i>{f()}</i>'],
    ['a text of a component', '<Fails />'],
  ])('%s of the fallback fails as well: the boundary outside shows it', (_kind, fallback) => {
    const more = `${PARTS['two texts']}; const f = computed(() => user().fallback); const Fails = () => <i>{f()}</i>`
    page(more, `<Bounded name="page"><nav>menu</nav><ErrorBoundary fallback={() => ${fallback}}>{() => open() ? <Part /> : null}</ErrorBoundary></Bounded>`, isOpen)
    expect(shown()).toBe('<main><b>page</b></main>')
    expect(told).toEqual(isOpen ? [] : OF_THE_REST)
  })

  it.each([
    ['first', '<p>{a()}</p><Bounded name="inner"><p>{b()}</p></Bounded>'],
    ['last', '<Bounded name="inner"><p>{b()}</p></Bounded><p>{a()}</p>'],
  ])('a boundary in the content has a failing part of its own, the content fails %s: one fallback, around both', (order, content) => {
    page(OWN, nested(`{() => open() ? <section>${content}</section> : null}`), isOpen)
    expect(shown()).toBe('<main><nav>menu</nav><b>part</b></main>')
    expect(told).toEqual(isOpen || order === 'last' ? [] : OF_THE_REST)
  })

  it('two boundaries side by side: each shows its own', () => {
    page(PARTS['two texts']!, nested(`{() => open() ? <section><Bounded name="left"><Part /></Bounded><Bounded name="right"><Part /></Bounded></section> : null}`), isOpen)
    expect(shown()).toBe('<main><nav>menu</nav><section><b>left</b><b>right</b></section></main>')
    expect(told).toEqual([])
  })
})
