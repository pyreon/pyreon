/**
 * Several parts of one piece of content fail in the same update. The boundary around it shows its fallback for the first
 * one, and the others do not replace the page around it: they belong to what the fallback has replaced. Only an error of
 * the fallback itself goes to the boundary outside. A further error of a computed is for the error handler, because the
 * fallback can read that computed as well, and shows its last value.
 */
import * as Core from '@pyreon/core'
import { createErrorBoundary } from '@pyreon/core/internal'
import { batch, computed, effect, setErrorHandler, signal } from '@pyreon/reactivity'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '../index'
import { compilePlainModule } from './plain-harness'

const OWN = 'const a = computed(() => user().name); const b = computed(() => user().age)'

const NAME = "Cannot read properties of null (reading 'name')"
const AGE = "Cannot read properties of null (reading 'age')"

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

/** The parts with a computed that fails after the first error, and still has something that reads it. */
const HEARD_AFTER = ['two texts', 'two texts, computeds of the module', 'two attributes', 'a text and a condition', 'two components']

/** What stands in the boundary itself and not in a component: a computed that fails, and something else that does. */
const MIXED: Record<string, string> = {
  'a computed, then a plain read': '<h2>{a()}</h2><p>{user().age}</p>',
  'a plain read, then a computed': '<p>{user().age}</p><h2>{a()}</h2>',
  'a computed, then a plain attribute': '<h2>{a()}</h2><p title={user().age}>x</p>',
  'a computed, then a component that throws': '<h2>{a()}</h2><Throws />',
  'a computed, then what a component gets': '<h2>{a()}</h2><Says what={user().age} />',
  'two plain reads': '<h2>{user().name}</h2><p>{user().age}</p>',
}

/** Where the computed is told after the other error: that one stopped the building of the content. */
const STOPPED = Object.keys(MIXED).filter((name) => name.startsWith('a computed'))

const MIXED_PARTS = `${OWN}; const Throws = () => { throw new Error('throws') }; const Says = (props) => <i>{props.what}</i>`

/** The content reads `b` as well, and there it fails after something else. */
const BOTH_FAIL: Record<string, string> = {
  'two computeds': '<h2>{a()}</h2><p>{b()}</p>',
  'two computeds in one text': `<h2>{a() + ' ' + b()}</h2>`,
  'two computeds and a plain read': '<h2>{a()}</h2><p>{b()}</p><p>{user().name}</p>',
  'two computeds and a plain attribute': '<h2>{a()}</h2><p>{b()}</p><p title={user().name}>x</p>',
  'two computeds and a condition': '<h2>{a()}</h2><p>{b()}</p>{user().name ? <u>y</u> : <s>n</s>}',
}

/** How the fallback reads `b`. */
const FALLBACKS: Record<string, string> = {
  'a text': '{b()}',
  'an attribute': '<u title={b()}>x</u>',
  'a computed over it, in a text': '{over()}',
  'an effect': '<Follows />',
  'a component': '<Reads />',
}

const READS_B =
  'const over = computed(() => b()); const Follows = () => { effect(() => void b()); return <u>x</u> }; const Reads = () => <u>{b()}</u>'

/** How the content opens in its boundary. */
const PLACES: Record<string, (content: string) => string> = {
  'the boundary itself': (content) => `{() => open() ? <section>${content}</section> : null}`,
  'a condition': (content) => `{open() ? <section>${content}</section> : null}`,
  'a function in an element': (content) => `<div>{() => open() ? <section>${content}</section> : null}</div>`,
  'a Show': (content) => `<div><Show when={() => open()}><section>${content}</section></Show></div>`,
  'a Show with a function': (content) => `<div><Show when={() => open()}>{() => <section>${content}</section>}</Show></div>`,
  'a Match': (content) => `<div><Switch><Match when={() => open()}><section>${content}</section></Match></Switch></div>`,
  'a row': (content) => `<ul><For each={() => open() ? [1] : []} by={(n) => n}>{() => <li>${content}</li>}</For></ul>`,
  'a map': (content) => `<ul>{(open() ? [1] : []).map(() => <li>${content}</li>)}</ul>`,
  'a map with keys': (content) => `<ul>{(open() ? [1] : []).map((n) => <li key={n}>${content}</li>)}</ul>`,
}

const PAGE = `
const Bounded = (props) => <ErrorBoundary fallback={(error, reset) => { box[props.name] = reset; return <b>{props.name}</b> }}>{props.children}</ErrorBoundary>`

let host: HTMLElement
let stop: () => void
/** What the registered handlers hear. */
let reports: string[]
/** Each error that somebody hears of: a boundary has shown it, or the error handler got it. */
let heard: string[]
/** What the error handler of the app hears. */
let told: string[]
let unregister: () => void

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  host = document.createElement('div')
  document.body.append(host)
  stop = () => {}
  reports = []
  heard = []
  told = []
  unregister = Core.registerErrorHandler((c) => {
    reports.push(`${c.component} ${c.phase}`)
    heard.push((c.error as Error).message)
  })
  setErrorHandler((err) => told.push((err as Error).message))
})

afterEach(() => {
  stop()
  unregister()
  setErrorHandler(undefined as never)
  vi.restoreAllMocks()
  host.remove()
})

const shown = (): string => host.innerHTML.replace(/<!--.*?-->/g, '')

/** `content` with the menu of the page beside it, in a boundary of the page and one of its own. */
const nested = (content: string): string => `<Bounded name="page"><nav>menu</nav><Bounded name="part">${content}</Bounded></Bounded>`

/** As `nested`, and what `content` builds runs in the run of the boundary itself: no component is between them. */
const direct = (content: string): string =>
  `<Bounded name="page"><nav>menu</nav><ErrorBoundary fallback={() => <b>part</b>}>{() => open() ? <section>${content}</section> : null}</ErrorBoundary></Bounded>`

interface User {
  name: string
  age: number
}

/** The page, with the content opened. With a `reader` there is somebody at first, and the test opens it. */
function page(more: string, content: string, isOpen: boolean, names: Record<string, unknown> = {}, reader: User | null = null) {
  const user = signal<User | null>(reader)
  const open = signal(isOpen)
  const box: Record<string, () => void> = {}
  const { ErrorBoundary, For, Match, Show, Switch } = Core
  const { App } = compilePlainModule<{ App: Core.ComponentFn }>(
    `${PAGE}\n${more}\nexport const App = () => <main>${content}</main>`,
    ['App'],
    { box, computed, effect, ErrorBoundary, For, Match, open, Show, Switch, user, ...names },
  ).exports
  stop = mount(Core.h(App, null), host)
  if (!reader) open.set(true)

  return { box, open, user }
}

describe.each([
  ['at once', true],
  ['opened in an update', false],
])('%s', (_, isOpen) => {
  it.each(Object.keys(PARTS))('%s: the nearest boundary shows it, and the page around it stays', (name) => {
    page(PARTS[name]!, nested('{() => open() ? <Part /> : null}'), isOpen)
    expect(shown()).toBe('<main><nav>menu</nav><b>part</b></main>')
    const rest = !isOpen && HEARD_AFTER.includes(name) ? [AGE] : []
    expect(told).toEqual(rest)
    // While the page is built each one is reported, because the content is still going on.
    if (!isOpen) expect(reports).toHaveLength(1 + rest.length)
  })

  it.each(Object.keys(PARTS))('%s: in a boundary that opens with them', (name) => {
    page(PARTS[name]!, `<Bounded name="page"><nav>menu</nav>{() => open() ? <Bounded name="part"><Part /></Bounded> : null}</Bounded>`, isOpen)
    expect(shown()).toBe('<main><nav>menu</nav><b>part</b></main>')
    expect(told).toEqual(!isOpen && HEARD_AFTER.includes(name) ? [AGE] : [])
  })

  it.each(Object.keys(MIXED))('%s, in the boundary itself: it shows them, and the page around it stays', (name) => {
    page(MIXED_PARTS, direct(MIXED[name]!), isOpen)
    expect(shown()).toBe('<main><nav>menu</nav><b>part</b></main>')
    expect(told).toEqual(!isOpen && STOPPED.includes(name) ? [NAME] : [])
  })

  it('a computed, then a condition with a plain read: the page around it stays, and the error handler hears the second one', () => {
    page(MIXED_PARTS, direct('<h2>{a()}</h2>{user().age ? <u>y</u> : <s>n</s>}'), isOpen)
    expect(shown()).toBe('<main><nav>menu</nav><b>part</b></main>')
    expect(told).toEqual(isOpen ? [] : [AGE])
  })

  it.each([
    ['in a text', '<p>{a()}</p>'],
    ['in a component', '<Reads />'],
  ])('a boundary that takes one kind of error shows it, and a computed %s fails with another one: the error handler hears that', (_kind, reads) => {
    const Missing = createErrorBoundary({ accepts: (error) => (error as Error).message === 'missing' })
    const more = `${OWN}; const Reads = () => { const name = a(); return <p>{name}</p> }; const Throws = () => { throw new Error('missing') }`
    page(more, `<Bounded name="page"><nav>menu</nav><Missing fallback={() => <b>not found</b>}>{() => open() ? <section>${reads}<Throws /></section> : null}</Missing></Bounded>`, isOpen, { Missing })
    expect(shown()).toBe(isOpen ? '<main><b>page</b></main>' : '<main><nav>menu</nav><b>not found</b></main>')
    expect(told).toEqual(isOpen ? [] : [NAME])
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
    // It takes the next error too. Nothing reads the second computed any more then, so nobody is told.
    w.user.set(null)
    expect(shown()).toBe('<main><nav>menu</nav><b>part</b></main>')
    expect(told).toEqual(isOpen ? [AGE, AGE] : [AGE, AGE, AGE])
  })

  it.each([
    ['a text', '<i>{f()}</i>'],
    ['a text of a component', '<Fails />'],
  ])('%s of the fallback fails as well: the boundary outside shows it', (_kind, fallback) => {
    const more = `${PARTS['two texts']}; const f = computed(() => user().fallback); const Fails = () => <i>{f()}</i>`
    page(more, `<Bounded name="page"><nav>menu</nav><ErrorBoundary fallback={() => ${fallback}}>{() => open() ? <Part /> : null}</ErrorBoundary></Bounded>`, isOpen)
    expect(shown()).toBe('<main><b>page</b></main>')
    expect(told).toEqual(isOpen ? [] : [AGE])
  })

  describe.each(Object.keys(FALLBACKS))('%s of the fallback reads what failed in the content, too', (kind) => {
    it.each(Object.keys(BOTH_FAIL))('%s: the page around it stays, and that error is heard once', (name) => {
      const content = `<ErrorBoundary fallback={() => <i>sorry ${FALLBACKS[kind]}</i>}>{() => open() ? <section>${BOTH_FAIL[name]}</section> : null}</ErrorBoundary>`
      page(`${MIXED_PARTS}; ${READS_B}`, `<Bounded name="page"><nav>menu</nav>${content}</Bounded>`, isOpen)
      expect(shown()).toMatch(/^<main><nav>menu<\/nav><i>sorry .*<\/i><\/main>$/)
      expect(heard.filter((message) => message === AGE)).toHaveLength(1)
    })
  })

  describe.each(Object.keys(PLACES))('%s opens content with two computeds and a plain read', (place) => {
    const content = BOTH_FAIL['two computeds and a plain read']!

    it('the page around it stays', () => {
      page(OWN, nested(PLACES[place]!(content)), isOpen)
      expect(shown()).toBe('<main><nav>menu</nav><b>part</b></main>')
      // A condition of the boundary itself has ended all of its content by then: nothing reads the computed any more.
      expect(heard.filter((message) => message === AGE)).toHaveLength(place === 'a condition' && !isOpen ? 0 : 1)
    })

    it('the fallback reads one of them, too: that error is heard once', () => {
      page(OWN, `<Bounded name="page"><nav>menu</nav><ErrorBoundary fallback={() => <i>sorry {b()}</i>}>${PLACES[place]!(content)}</ErrorBoundary></Bounded>`, isOpen)
      // Here it runs again for the fallback, and fails there: that is an error of the fallback itself.
      const isRunAgain = place === 'a condition' && !isOpen
      expect(shown()).toBe(isRunAgain ? '<main><b>page</b></main>' : '<main><nav>menu</nav><i>sorry </i></main>')
      expect(heard.filter((message) => message === AGE)).toHaveLength(1)
    })
  })

  it.each([
    ['first', '<p>{a()}</p><Bounded name="inner"><p>{b()}</p></Bounded>'],
    ['last', '<Bounded name="inner"><p>{b()}</p></Bounded><p>{a()}</p>'],
  ])('a boundary in the content has a failing part of its own, the content fails %s: one fallback, around both', (order, content) => {
    page(OWN, nested(`{() => open() ? <section>${content}</section> : null}`), isOpen)
    expect(shown()).toBe('<main><nav>menu</nav><b>part</b></main>')
    expect(told).toEqual(isOpen || order === 'last' ? [] : [AGE])
  })

  it('two boundaries side by side: each shows its own', () => {
    page(PARTS['two texts']!, nested(`{() => open() ? <section><Bounded name="left"><Part /></Bounded><Bounded name="right"><Part /></Bounded></section> : null}`), isOpen)
    expect(shown()).toBe('<main><nav>menu</nav><section><b>left</b><b>right</b></section></main>')
    expect(told).toEqual(isOpen ? [] : [AGE, AGE])
  })
})

it.each(Object.keys(BOTH_FAIL))('%s, and a boundary in the fallback is around one more reader: it shows that error', (name) => {
  const content = `<ErrorBoundary fallback={() => <i>sorry <Bounded name="inner"><p>{b()}</p></Bounded></i>}>{() => open() ? <section>${BOTH_FAIL[name]}</section> : null}</ErrorBoundary>`
  page(MIXED_PARTS, `<Bounded name="page"><nav>menu</nav>${content}</Bounded>`, false)
  expect(shown()).toBe('<main><nav>menu</nav><i>sorry <b>inner</b></i></main>')
  expect(heard.filter((message) => message === AGE)).toHaveLength(1)
})

describe('something outside reads the computed that fails in content which the same update opens', () => {
  const open = (beside: string) => {
    const w = page(OWN, `<Bounded name="page"><nav>menu</nav>${beside}<ErrorBoundary fallback={() => <b>part</b>}>{() => open() ? <section><h2>{a()}</h2><p>{b()}</p></section> : null}</ErrorBoundary></Bounded>`, false, {}, { age: 7, name: 'Ann' })
    batch(() => {
      w.user.set(null)
      w.open.set(true)
    })
  }

  it('in a boundary of its own: both show their fallback', () => {
    open('<Bounded name="beside"><p>{b()}</p></Bounded>')
    expect(shown()).toBe('<main><nav>menu</nav><b>beside</b><b>part</b></main>')
    expect(heard.toSorted()).toEqual([AGE, NAME])
    // The first error of the part is the one that both read, so the other one is a further one.
    expect(told).toEqual([NAME])
  })

  it('in the boundary of the page: that one shows its fallback', () => {
    open('<p>{b()}</p>')
    expect(shown()).toBe('<main><b>page</b></main>')
    expect(heard.filter((message) => message === AGE)).toHaveLength(1)
  })
})
