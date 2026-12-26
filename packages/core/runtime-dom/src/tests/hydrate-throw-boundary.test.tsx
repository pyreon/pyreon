/**
 * A function in an element that throws while the page hydrates asks the boundary around it,
 * as on a fresh mount: the fallback stands there, and nothing is reported as uncaught. Real
 * source through each compiler backend; the server sends the page as a stream, so a part
 * that waited can fail in the browser only.
 *
 * And `redirect()` / `notFound()` that nothing takes: printed, never given to `reportError`.
 */
import * as core from '@pyreon/core'
import { createErrorBoundary } from '@pyreon/core/internal'
import { setErrorHandler, signal } from '@pyreon/reactivity'
import { _hasSubscribers, _isFlowControl, _markFlowControl } from '@pyreon/reactivity/internal'
import * as server from '@pyreon/runtime-server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as dom from '../index'
import { backends, type Compile, evalApp } from './_compiled-app'

/** What the router's `redirect()` and `notFound()` do, as far as this package sees it (it cannot import the router). */
const flowControl = (message: string) => (): never => {
  const err = new Error(message)
  _markFlowControl(err)
  throw err
}

const notFound = flowControl('Not Found')
const redirect = flowControl('Redirect to /a')

/** Takes what the router's boundary of that name takes. */
const NotFoundBoundary = createErrorBoundary({ accepts: _isFlowControl, status: 404 })

const PARTS = `
const Slow = async () => { await wait(); return <i>slow</i> }
const Kid = () => { onUnmount(ended); return <s>{() => n()}</s> }
const X = () => <p>{() => notFound()}</p>
const Guard = () => notFound()
const N = (p) => <NotFoundBoundary fallback={() => <b>NOT FOUND</b>}><u>n0</u>{p.children}</NotFoundBoundary>
const E = (p) => <ErrorBoundary fallback={() => <b>SORRY</b>}><u>n0</u>{p.children}</ErrorBoundary>
`

const NONE = '<main><b>NOT FOUND</b></main>'
const SORRY = '<main><b>SORRY</b></main>'

const PAGES: [name: string, page: string, shown: string][] = [
  ['a text behind a slow part', '<N><Suspense fallback={<em>…</em>}><Slow /><p>{() => notFound()}</p></Suspense></N>', NONE],
  ['a text', '<N><p>{() => notFound()}</p></N>', NONE],
  ['a text in <Suspense>', '<N><Suspense fallback={<em>…</em>}><p>{() => notFound()}</p></Suspense></N>', NONE],
  ['a text of a component', '<N><X /></N>', NONE],
  ['an attribute', '<N><p title={(() => notFound())}>a</p></N>', NONE],
  ['an error in a text', "<E><p>{() => { throw new Error('x') }}</p></E>", SORRY],
  ['an error in a text behind a slow part', "<E><Suspense fallback={<em>…</em>}><Slow /><p>{() => { throw new Error('x') }}</p></Suspense></E>", SORRY],
  ['each of two parts', "<E><p>{() => { throw new Error('x') }}</p><p>{() => { throw new Error('x') }}</p></E>", SORRY],
  ['each row of a list', "<E><ul>{[1, 2, 3].map(() => <li>{() => { throw new Error('x') }}</li>)}</ul></E>", SORRY],
  [
    'undefined in one part and an error in the next, inside another boundary',
    "<ErrorBoundary fallback={() => <b>OUTER</b>}><E><p>{() => { throw undefined }}</p><p>{() => { throw new Error('x') }}</p></E></ErrorBoundary>",
    SORRY,
  ],
  ['a component', '<N><Guard /></N>', NONE],
  ['a component behind a slow part', '<N><Suspense fallback={<em>…</em>}><Slow /><Guard /></Suspense></N>', NONE],
]

const page = (host: HTMLElement): string => host.innerHTML.replace(/<!--.*?-->/g, '')
const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 30))

async function streamed(app: core.ComponentFn): Promise<string> {
  let html = ''
  const reader = server.renderToStream(core.h(app, null)).pipeThrough(new TextDecoderStream()).getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return html.replace(/<script[\s\S]*?<\/script>/g, '')
    html += value
  }
}

let reported: unknown[] = []
const open: (() => void)[] = []

beforeEach(() => {
  reported = []
  setErrorHandler(undefined as never)
  vi.stubGlobal('reportError', (err: unknown) => reported.push(err))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  for (const close of open.splice(0)) close()
  setErrorHandler((err) => console.error('[pyreon] Unhandled effect error:', err))
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const build = (compile: Compile, part: string, target: 'client' | 'templates', scope: object = {}): core.ComponentFn =>
  evalApp(compile(`${PARTS}const App = () => <main>${part}</main>`, target), {
    NotFoundBoundary,
    notFound,
    redirect,
    wait: () => new Promise((done) => setTimeout(done, 5)),
    ended: () => {},
    n: signal(0),
    ...scope,
  }) as core.ComponentFn

describe.each(backends)('%s', (_name, compile) => {
  it.each(PAGES)('%s that throws: the fallback, hydrated and mounted, and nothing uncaught', async (_what, part, shown) => {
    const host = document.createElement('div')
    host.innerHTML = await streamed(build(compile, part, 'templates'))
    open.push(dom.hydrateRoot(host, core.h(build(compile, part, 'client'), null)))
    await settle()
    expect(page(host)).toBe(shown)
    // The server sent nothing (its render failed): the page is built while it hydrates.
    const empty = document.createElement('div')
    open.push(dom.hydrateRoot(empty, core.h(build(compile, part, 'client'), null)))
    await settle()
    expect(page(empty)).toBe(shown)
    const fresh = document.createElement('div')
    open.push(dom.mount(core.h(build(compile, part, 'client'), null), fresh))
    await settle()
    expect(page(fresh)).toBe(shown)
    expect(reported).toEqual([])
  })

  it.each([
    ['a part beside it', '<E><p>{() => n()}</p><p>{() => read()}</p></E>', '<u>n0</u><p>0</p><p>fine</p>', 0],
    ['a component in the same element', '<E><div><i><Kid /></i><p>{() => read()}</p></div></E>', '<u>n0</u><div><i><s>0</s></i><p>fine</p></div>', 1],
    ['two parts that fail', '<E><p>{read()}</p><p>{read()}</p></E>', '<u>n0</u><p>fine</p><p>fine</p>', 0],
  ])('a text that fails in the browser only: the fallback, and what was hydrated before it has ended: %s', async (_what, part, sent, ends) => {
    const n = signal(0)
    const ended = vi.fn()
    const host = document.createElement('div')
    host.innerHTML = await streamed(build(compile, part, 'templates', { n, ended, read: () => 'fine' }))
    expect(page(host)).toBe(`<main>${sent}</main>`)
    ended.mockClear()
    const read = (): string => {
      throw new Error('browser')
    }
    open.push(dom.hydrateRoot(host, core.h(build(compile, part, 'client', { n, ended, read }), null)))
    expect(page(host)).toBe(SORRY)
    expect(reported).toEqual([])
    expect(_hasSubscribers(n)).toBe(false)
    expect(ended).toHaveBeenCalledTimes(ends)
  })

  it('no boundary takes it: the page of the server stays, and the error is reported once', async () => {
    const part = '<Show when={() => true}><p>{() => read()}</p></Show>'
    const host = document.createElement('div')
    host.innerHTML = await streamed(build(compile, part, 'templates', { read: () => 'fine' }))
    const error = new Error('browser')
    const read = (): string => {
      throw error
    }
    open.push(dom.hydrateRoot(host, core.h(build(compile, part, 'client', { read }), null)))
    expect(page(host)).toBe('<main><p>fine</p></main>')
    expect(reported).toEqual([error])
  })
})

describe.each([['h()', (source) => source] as [string, Compile], ...backends])('%s', (_name, compile) => {
  it.each(['notFound', 'redirect'])('%s() that nothing takes is printed and not reported', async (call) => {
    const part = `<Show when={() => true}><p>{() => ${call}()}</p></Show>`
    const bare = `<E>{() => ${call}()}</E>`
    for (const content of [part, bare]) {
      const sent = document.createElement('div')
      sent.innerHTML = await streamed(build(compile, content.replace(`${call}()}`, "'fine'}"), 'templates'))
      open.push(dom.hydrateRoot(sent, core.h(build(compile, content, 'client'), null)))
      const fresh = document.createElement('div')
      vi.mocked(console.error).mockClear()
      open.push(dom.mount(core.h(build(compile, content, 'client'), null), fresh))
      expect(vi.mocked(console.error)).toHaveBeenCalledTimes(1)
      expect(reported).toEqual([])
    }
  })
})
