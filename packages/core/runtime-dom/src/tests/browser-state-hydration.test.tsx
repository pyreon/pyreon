/**
 * State only the browser has (`_browserSignal`: a stored value, the window size)
 * on a page the server rendered without it, through the real compiler and the
 * real server renderer.
 *
 * The page is that of a fresh mount at once, and so is what its components did:
 * a branch that only the server showed is never set up. The difference is
 * nobody's mistake, so it is not reported; any other one on the page is.
 */
import { transformJSX } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import { Dynamic, ErrorBoundary, For, Fragment, h, lazy, Match, onMount, Show, Suspense, Switch, type VNodeChild } from '@pyreon/core'
import { _bind, computed, effect, renderEffect, signal } from '@pyreon/reactivity'
import { _browserSignal } from '@pyreon/reactivity/internal'
import { renderToString } from '@pyreon/runtime-server'
import { query } from '@pyreon/test-utils'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as dom from '../index'
import { _expected } from '../hydration-debug'
import { hydrateRoot, mount, onHydrationMismatch } from '../index'
import { bindPolymorphicText } from '../mount'

const internals = (from: object): Record<string, unknown> =>
  Object.fromEntries(Object.entries(from).filter(([name]) => name.startsWith('_')))

const SCOPE: Record<string, unknown> = {
  ...internals(dom),
  _$trackVisitorChanges: dom.trackVisitorChanges,
  ...internals(core),
  bindPolymorphicText,
  _bind,
  renderEffect,
  signal,
  computed,
  effect,
  onMount,
  h,
  hydrateRoot,
  Dynamic,
  ErrorBoundary,
  Fragment,
  For,
  Show,
  Switch,
  Match,
  Transition: dom.Transition,
  TransitionGroup: dom.TransitionGroup,
}

function compile(source: string, scope: Record<string, unknown>, ssr: boolean): () => unknown {
  const { code } = transformJSX(source, 'case.tsx', {
    ...(ssr ? { ssr: true } : {}),
    knownSignals: ['theme', 'list', 'rows', 'isOn', 'count', 'other'],
  })
  const plain = transformSync(code.replace(/^import[^\n]*\n/gm, ''), {
    loader: 'jsx',
    jsx: 'transform',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
  }).code
  const all = { ...SCOPE, ...scope }

  return new Function(...Object.keys(all), `${plain}\nreturn App`)(...Object.values(all)) as () => unknown
}

const hosts: HTMLElement[] = []

afterEach(() => {
  for (const host of hosts.splice(0)) host.remove()
})

function newHost(html = ''): HTMLElement {
  const host = document.createElement('div')
  host.innerHTML = html
  document.body.append(host)
  hosts.push(host)

  return host
}

const shown = (host: HTMLElement): string => host.innerHTML.replace(/<!--[^>]*-->/g, '')

/** A component that says what it does. */
const PART = `const Part = (props) => {
  log.push('setup ' + props.n)
  effect(() => { log.push('effect ' + props.n) })
  onMount(() => { log.push('mount ' + props.n); return () => { log.push('gone ' + props.n) } })
  return <b ref={(el) => { if (el) log.push('ref ' + props.n) }}>{props.n}</b>
}
`

/** The same rows with other content: a task that was ticked, a column that was made wider. */
const DEFAULTS = [{ id: 1, n: 'one', done: false }, { id: 2, n: 'two', done: false }]
const STORED = [{ id: 1, n: 'uno', done: true }, { id: 2, n: 'two', done: false }]

interface Outcome {
  /** The page when `hydrateRoot` returned, and the same page mounted in this browser. */
  page: string
  fresh: string
  /** What the components of each did. */
  did: string[]
  doneFresh: string[]
  reports: string[]
  host: HTMLElement
}

/** `before` runs on the page of the server, before it is hydrated. */
async function hydrate(source: string, before?: (host: HTMLElement) => void): Promise<Outcome> {
  const all = PART + source
  const server = compile(
    all,
    {
      log: [],
      isClient: false,
      theme: signal('light'),
      isOn: signal(false),
      list: signal(['b', 'c']),
      rows: signal(DEFAULTS),
      count: signal(0),
      other: signal('of the server'),
    },
    true,
  )
  const log: string[] = []
  const client = compile(
    all,
    {
      log,
      isClient: true,
      theme: _browserSignal(signal('dark'), 'light'),
      isOn: _browserSignal(signal(true), false),
      list: _browserSignal(signal(['a', 'b']), ['b', 'c']),
      rows: _browserSignal(signal(STORED), DEFAULTS),
      count: _browserSignal(signal(5), 0),
      other: signal('of the browser'),
    },
    false,
  )
  const host = newHost(await renderToString(h(server as never, null) as never))
  before?.(host)
  const reports: string[] = []
  const off = onHydrationMismatch(({ expected, actual }) => reports.push(`${String(actual)} -> ${String(expected)}`))
  hydrateRoot(host, h(client as never, null))
  const page = shown(host)
  await Promise.resolve()
  off()
  // Nothing changes afterwards.
  expect(shown(host)).toBe(page)
  const did = log.splice(0)
  const fresh = newHost()
  mount(h(client as never, null), fresh)

  return { page, fresh: shown(fresh), did, doneFresh: log.splice(0), reports, host }
}

const ROW = "<li>{r.n}{r.done ? <b>done</b> : <i>open</i>}</li>"
const KID = 'const Kid = (props) => <em>{props.v}{props.children}</em>\n'

/** Everything a page can do with such a value. */
const CONTENT: Record<string, string> = {
  'a text': 'const App = () => <p>{theme()}</p>',
  'the signal itself': 'const App = () => <p>{theme}</p>',
  'an expression': "const App = () => <p>{theme() + ' x'}</p>",
  'a text between others': 'const App = () => <div><p>a {theme()} b</p><i>{theme()}</i></div>',
  'a text after an element': 'const App = () => <p><b>x</b>{theme()}</p>',
  'a fragment': 'const App = () => <><p>{theme()}</p>{theme()}</>',
  'a class': 'const App = () => <p class={theme()}>x</p>',
  'an attribute': "const App = () => <p title={theme() + '!'}>x</p>",
  'a spread': 'const App = () => <p {...{ title: theme() }}>x</p>',
  'a condition with two sides': "const App = () => <p>{theme() === 'dark' ? <b>d</b> : <i>l</i>}</p>",
  'a condition on the signal itself': 'const App = () => <p>{isOn() ? <b>on</b> : <i>off</i>}</p>',
  'a condition that turns something on': "const App = () => <p>{theme() === 'dark' && <b>d</b>}</p>",
  'a condition that turns something off': "const App = () => <p>{theme() !== 'dark' && <b>d</b>}</p>",
  'a value read inside a branch': "const App = () => <p>{theme() !== 'x' ? <b title={theme()}>{theme()}</b> : null}</p>",
  'nested templates':
    "const App = () => <main><section><p>{theme()}</p></section>{theme() === 'dark' ? <p>{theme()}</p> : null}</main>",
  Show: "const App = () => <p><Show when={() => theme() === 'dark'} fallback={<i>l</i>}><b>d</b></Show></p>",
  Switch:
    "const App = () => <p><Switch fallback={<i>l</i>}><Match when={() => theme() === 'dark'}><b>d</b></Match></Switch></p>",
  'a prop': `${KID}const App = () => <p><Kid v={theme()} /></p>`,
  'the children of a component': `${KID}const App = () => <p><Kid>{theme()}</Kid></p>`,
  'a function of the component': "const App = () => { const text = () => theme() + '!'; return <p>{text()}</p> }",
  'an accessor without the compiler': "const App = () => h('p', null, () => theme())",
  'a mapped list': 'const App = () => <ul>{list().map((row) => <li key={row}>{row}</li>)}</ul>',
  'the length of a list': 'const App = () => <p>{list().length} left</p>',
  'the value of a field': 'const App = () => <input value={theme()} />',
  'a checked box': 'const App = () => <input type="checkbox" checked={isOn()} />',
  'a text field': 'const App = () => <textarea value={theme()} />',
  'a style': "const App = () => <p style={{ color: isOn() ? 'red' : 'blue' }}>x</p>",
  'rows with the same keys': `const App = () => <ul><For each={() => rows()} by={(r) => r.id}>{(r) => ${ROW}}</For></ul>`,
  'rows with the same keys, of the signal itself': `const App = () => <ul><For each={rows} by={(r) => r.id}>{(r) => ${ROW}}</For></ul>`,
  'rows with the same keys, of its value': `const App = () => <ul><For each={rows()} by={(r) => r.id}>{(r) => ${ROW}}</For></ul>`,
  'rows of components': `${KID}const App = () => <ul><For each={rows} by={(r) => r.id}>{(r) => <Kid v={r.n} />}</For></ul>`,
  'what stands behind a value in what it picks':
    "const App = () => <div>{() => h('section', null, isOn() ? null : null, h('p', null, () => theme()), h('p', null, () => (isClient ? 'on' : 'off')))}</div>",
  'a function in what it picks': "const App = () => <div>{() => (isOn() ? h('p', null, () => 'on') : h('p', null, () => 'off'))}</div>",
}

const IN = '<Part n="in" />'
const OUT = '<Part n="out" />'

/** The server shows one part, this browser another. */
const BRANCHES: Record<string, string> = {
  'a condition': `const App = () => <div>{isOn() ? ${IN} : ${OUT}}</div>`,
  'a condition between others': `const App = () => <div><i>x</i>{isOn() ? ${IN} : ${OUT}}<u>y</u></div>`,
  'a condition that turns something off': `const App = () => <div>{!isOn() && ${OUT}}<u>y</u></div>`,
  'a condition that turns something on': `const App = () => <div>{isOn() && ${IN}}</div>`,
  'a condition in a condition': `const App = () => <div>{count() < 9 ? <section>{isOn() ? ${IN} : ${OUT}}</section> : null}</div>`,
  'a condition in what is new': `const Inner = () => <p>{() => (isOn() ? ${IN} : ${OUT})}</p>\nconst App = () => <div>{isOn() ? <Inner /> : <i>x</i>}</div>`,
  Show: `const App = () => <div><Show when={() => isOn()} fallback={${OUT}}>${IN}</Show></div>`,
  'Show with the signal itself': `const App = () => <div><Show when={isOn} fallback={${OUT}}>${IN}</Show><u>y</u></div>`,
  Switch: `const App = () => <div><Switch fallback={${OUT}}><Match when={() => isOn()}>${IN}</Match></Switch></div>`,
  'a function': `const App = () => <div>{() => (isOn() ? ${IN} : ${OUT})}</div>`,
  'a function without the compiler':
    "const App = () => h('div', null, () => (isOn() ? h(Part, { n: 'in' }) : h(Part, { n: 'out' })))",
  'a component that is a function': `const App = () => () => (isOn() ? ${IN} : ${OUT})`,
  'a fragment': `const App = () => <><i>x</i>{isOn() ? ${IN} : ${OUT}}</>`,
  Dynamic: `const In = () => ${IN}\nconst Out = () => ${OUT}\nconst App = () => <div><Dynamic component={isOn() ? In : Out} /></div>`,
  'a Transition that it opens': `const App = () => <div><Transition show={() => isOn()}><section>${IN}</section></Transition><u>y</u></div>`,
  'a Transition with a value that it opens': `const App = () => <div><Transition show={isOn()}><section>${IN}</section></Transition></div>`,
  'a Transition that it closes': `const App = () => <div><Transition show={() => !isOn()}><section>${OUT}</section></Transition></div>`,
  TransitionGroup:
    'const App = () => <TransitionGroup tag="ul" items={() => list()} keyFn={(x) => x} render={(x) => <li><Part n={x} /></li>} />',
  'rows with keys': 'const App = () => <ul>{list().map((row) => <Part key={row} n={row} />)}</ul>',
  'rows without keys': 'const App = () => <ul>{list().map((row) => <Part n={row} />)}</ul>',
  For: 'const App = () => <ul><For each={() => list()} by={(x) => x}>{(x) => <Part n={x} />}</For></ul>',
}

/** In these a row that both show is taken over first, and then the list is updated: a new row is set up after it. */
const KEYED = ['rows with keys', 'For']

/** What each part did, in its own order. */
const perPart = (log: string[]): Record<string, string[]> => Object.groupBy(log, (entry) => entry.split(' ')[1]!) as Record<string, string[]>

/** The value differs, the part it picks does not. */
const SAME: Record<string, string> = {
  'a condition': 'const App = () => <div>{count() < 9 ? <p><Part n="same" /><input /></p> : <i>x</i>}</div>',
  Show: 'const App = () => <div><Show when={() => count() < 9}><p><Part n="same" /><input /></p></Show></div>',
  Switch:
    'const App = () => <div><Switch><Match when={() => count() < 9}><p><Part n="same" /><input /></p></Match></Switch></div>',
  'a function': 'const App = () => <div>{() => (count() < 9 ? <p><Part n="same" /><input /></p> : null)}</div>',
}

/** `other` differs too, and that is a mistake. */
const MISTAKES: Record<string, string> = {
  'before it': 'const App = () => <div><p>{other()}</p><p>{theme()}</p></div>',
  'after it': 'const App = () => <div><p>{theme()}</p><p>{other()}</p></div>',
  'after a function': 'const App = () => <div>{() => theme()}<p>{other()}</p></div>',
  'after a Transition': 'const App = () => <div><Transition show={() => isOn()}><b>1</b></Transition><p>{other()}</p></div>',
  'after a condition': 'const App = () => <div>{isOn() ? <b>1</b> : <i>2</i>}<p>{other()}</p></div>',
  'without the compiler': "const App = () => h('div', null, h('p', null, () => theme()), h('p', null, () => other()))",
  'in an element that shows it elsewhere': 'const App = () => <p class={theme()} title={theme()}>{other()}</p>',
  'in a prop next to it': 'const Kid = (props) => <p title={props.t}>{props.v}</p>\nconst App = () => <div><Kid t={theme()} v={other()} /></div>',
  'in an expression of such an element': "const App = () => <p class={theme()}>{'' + other()}</p>",
  'in a function of such an element': 'const App = () => { const text = () => other(); return <p class={theme()}>{text()}</p> }',
  'in a prop of such an element': "const Kid = (props) => <p class={theme()}>{props.v}</p>\nconst App = () => <Kid v={'' + other()} />",
  'in a fixed prop of such an element':
    "const Kid = (props) => <p class={theme()}>{props.v}</p>\nconst App = () => <Kid v={isClient ? 'of the browser' : 'of the server'} />",
  'after a list': `const App = () => <div><For each={rows} by={(r) => r.id}>{(r) => ${ROW}}</For><p>{other()}</p></div>`,
  'in a list of its own': 'const App = () => <ul class={theme()}><For each={() => [other()]} by={() => 1}>{(text) => <li>{text}</li>}</For></ul>',
  'after a part that throws':
    "const Bad = () => { if (isClient) throw new Error('x'); return <i>2</i> }\nconst App = () => <div><ErrorBoundary fallback={() => <i>2</i>}>{() => (isOn() ? <Bad /> : <i>2</i>)}</ErrorBoundary>{() => h('p', null, () => other())}</div>",
  'when an effect or a setup reads it':
    'const App = () => { const own = theme(); effect(() => { log.push(theme() + own) }); return <p>{other()}</p> }',
}

describe('browser state on a page of the server', () => {
  const fail = (): never => {
    throw new Error('in what it picks')
  }

  it.each(Object.entries(CONTENT))('%s: is the page of a fresh mount at once, and nothing is reported', async (_name, source) => {
    const { page, fresh, reports } = await hydrate(source)
    expect(page).toBe(fresh)
    expect(reports).toEqual([])
  })

  it.each(Object.entries(BRANCHES))('%s: never sets up what only the server showed', async (name, source) => {
    const { page, fresh, did, doneFresh, reports } = await hydrate(source)
    if (KEYED.includes(name)) expect(perPart(did)).toEqual(perPart(doneFresh))
    else expect(did).toEqual(doneFresh)
    expect(page).toBe(fresh)
    expect(reports).toEqual([])
  })

  it.each(Object.entries(SAME))('%s: keeps the part, its elements and what was typed', async (_name, source) => {
    let sent: HTMLInputElement | undefined
    const { did, host, reports } = await hydrate(source, (page) => {
      sent = query<HTMLInputElement>(page, 'input')
      sent.value = 'typed'
    })
    expect(query(host, 'input')).toBe(sent)
    expect(sent?.value).toBe('typed')
    expect(did).toEqual(['setup same', 'effect same', 'ref same', 'mount same'])
    expect(reports).toEqual([])
  })

  it.each([
    ['a condition', "{other() === 'of the browser' ? <b>new</b> : <i>old</i>}", 'i -> b'],
    ['a Transition', "<Transition show={() => other() === 'of the browser'}><b>new</b></Transition>", ' -> b'],
  ])('a mistake in %s on something else is reported', async (_name, content, report) => {
    expect((await hydrate(`const App = () => <div>${content}</div>`)).reports).toEqual([report])
  })

  it('a mistake in content whose stored value is the default is reported', async () => {
    const theme = _browserSignal(signal('light'), 'light')
    const host = newHost('<p>light of the server</p>')
    const reports: unknown[] = []
    const off = onHydrationMismatch(({ expected }) => reports.push(expected))
    hydrateRoot(host, h('p', null, () => `${theme()} of the browser`))
    off()
    expect(reports).toEqual(['light of the browser'])
  })

  const BROKEN: Record<string, () => VNodeChild> = {
    'a function in it': () => h('b', null, fail),
    'a component in it': () => h(fail, null),
    'a component in an element in it': () => h('b', null, h(fail, null)),
    'a ref in it': () => h('b', { ref: fail }),
    'a prop in it': () => h('b', { title: fail }),
    'a value that is no content': () => ({}) as VNodeChild,
  }
  const PLACES: Record<string, [string, (content: () => VNodeChild) => VNodeChild]> = {
    'the only child': ['<p><b></b></p>', (content) => h('p', null, content)],
    'one of two': ['<p><!--$--><b></b><!--/$-->x</p>', (content) => h('p', null, content, 'x')],
    'the whole page': ['<b></b>', (content) => content],
    'empty on the server': ['<p></p>', (content) => h('p', null, content)],
  }
  const errors = Object.keys(BROKEN).flatMap((what) => Object.keys(PLACES).map((where) => [what, where] as const))

  it.each(errors)('an error of %s, as %s, leaves nothing switched off for the next page', (what, where) => {
    const isOn = _browserSignal(signal(true), false)
    const [sent, page] = PLACES[where]!
    const reports: unknown[] = []
    const console = spyOnErrors()
    hydrateRoot(newHost(sent), page(() => (isOn() ? BROKEN[what]!() : null)))
    const off = onHydrationMismatch(({ expected }) => reports.push(expected))
    hydrateRoot(newHost('<p>of the server</p>'), h('p', null, () => 'of the browser'))
    off()
    console.mockRestore()
    expect(reports).toEqual(['of the browser'])
  })

  const LATE: Record<string, (tag: 'b' | 'i') => VNodeChild> = {
    'a lazy component': (tag) => h(Suspense, { fallback: null }, h(tag === 'b' ? LazyB : LazyI, null)),
    'an async component': (tag) => h(Async as never, { tag }),
  }
  const LazyB = lazy(async () => ({ default: () => h('b', null, 'b') }))
  const LazyI = lazy(async () => ({ default: () => h('i', null, 'i') }))
  const Async = async (props: { tag: 'b' | 'i' }): Promise<VNodeChild> => h(props.tag, null, props.tag)

  it.each(Object.entries(LATE))('%s that it picks is nobody\'s mistake, also when it comes later', async (_name, part) => {
    const page = (isOn: () => boolean): VNodeChild => h('p', null, () => part(isOn() ? 'b' : 'i'))
    const reports = async (isOn: () => boolean): Promise<unknown[]> => {
      const host = newHost(await renderToString(page(() => false) as never))
      const found: unknown[] = []
      const off = onHydrationMismatch(({ expected }) => found.push(expected))
      hydrateRoot(host, page(isOn))
      await vi.waitFor(() => expect(host.querySelector('b')).not.toBeNull())
      off()
      expect(_expected.on).toBe(false)

      return found
    }
    expect(await reports(_browserSignal(signal(true), false))).toEqual([])
    expect(await reports(signal(true))).toEqual(['b'])
  })

  it('a list whose row throws leaves nothing switched off for what stands behind it', async () => {
    const page = (list: () => typeof STORED, row: () => VNodeChild, text: string): VNodeChild =>
      h('div', null, h('ul', null, h(For, { each: list, by: (r: { id: number }) => r.id, children: row } as never)), h('p', null, () => text))
    const host = newHost(await renderToString(page(() => DEFAULTS, () => h('li', null, 'a'), 'of the server') as never))
    const list = _browserSignal(signal(STORED), DEFAULTS)
    const reports: unknown[] = []
    const console = spyOnErrors()
    const off = onHydrationMismatch(({ expected }) => reports.push(expected))
    hydrateRoot(host, page(list, fail, 'of the browser'))
    off()
    console.mockRestore()
    expect(reports).toEqual(['of the browser'])
  })

  // `__html: ''`: the page does not know what is in the element, so hydration leaves it to the page inside.
  it('a page that opened inside of what it picks changes nothing for what stands behind it', () => {
    const reports: unknown[] = []
    const open = (el: Element | null): void => {
      if (el) hydrateRoot(el, h('u', null, () => 'same'))
    }
    const isOn = _browserSignal(signal(true), false)
    const off = onHydrationMismatch(({ expected }) => reports.push(expected))
    const html = '<main><section><i><u>same</u></i><p>off</p></section></main>'
    hydrateRoot(newHost(html), h('main', null, () => (isOn() ? h('section', null, h('i', { ref: open, dangerouslySetInnerHTML: { __html: '' } }), h('p', null, () => 'on')) : null)))
    off()
    expect(reports).toEqual([])
  })

  // Without it the element is emptied for the page inside, which then misses what the server had there.
  it('a page that opened in an emptied element reports what it misses, and nothing that stands behind it', () => {
    const reports: unknown[] = []
    const open = (el: Element | null): void => {
      if (el) hydrateRoot(el, h('u', null, () => 'same'))
    }
    const isOn = _browserSignal(signal(true), false)
    const off = onHydrationMismatch(({ expected }) => reports.push(expected))
    const html = '<main><section><i><u>same</u></i><p>off</p></section></main>'
    hydrateRoot(newHost(html), h('main', null, () => (isOn() ? h('section', null, h('i', { ref: open }), h('p', null, () => 'on')) : null)))
    off()
    expect(reports).toEqual(['u'])
  })

  // `__html: ''` as above.
  it('a page that opens inside of what it picks reports its own mistakes', () => {
    const reports: unknown[] = []
    const open = (el: Element | null): void => {
      if (el) hydrateRoot(el, h('u', null, () => 'of the browser'))
    }
    const isOn = _browserSignal(signal(true), false)
    const off = onHydrationMismatch(({ expected }) => reports.push(expected))
    hydrateRoot(newHost('<p><i><u>of the server</u></i></p>'), h('p', null, () => (isOn() ? h('i', { ref: open, dangerouslySetInnerHTML: { __html: '' } }) : null)))
    off()
    expect(reports).toEqual(['of the browser'])
  })

  it.each(Object.entries(MISTAKES))('a mistake %s is reported', async (_name, source) => {
    const { page, fresh, reports } = await hydrate(source)
    expect(reports).toEqual(['of the server -> of the browser'])
    expect(page).toBe(fresh)
  })
})
