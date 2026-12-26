// @vitest-environment node
/**
 * The page writer's contract with a transfer producer (`_provideTransfer`),
 * for any package: what it is told about the page, what of its answer goes
 * into the page, and that the answer is the active request's.
 *
 * `complete` is the condition query data goes out under, so each way a page
 * can be less than whole has a case here: a 404, a shown error fallback, a
 * component the stream left out, a boundary that timed out.
 */
import type { ComponentFn } from '@pyreon/core'
import { ErrorBoundary, h, Suspense } from '@pyreon/core'
import {
  _provideTransfer,
  _transferProducers,
  TRANSFER_SSR,
  type TransferPage,
  type TransferPart,
  type TransferProducer,
} from '@pyreon/reactivity/internal'
import { notFound, type RouteRecord, RouterView } from '@pyreon/router'
import { currentRequest } from '../index'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHandler } from '../handler'

const TEMPLATE =
  '<!DOCTYPE html><html><head><!--pyreon-head--></head>' +
  '<body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>'

const App: ComponentFn = () => h(RouterView, null)
const MODES = ['string', 'stream'] as const
const tick = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

const part = (state: Record<string, unknown>, channel?: string): TransferPart => ({ [TRANSFER_SSR]: true, state, channel })

afterEach(() => {
  _transferProducers().clear()
  vi.restoreAllMocks()
})

async function get(
  mode: (typeof MODES)[number],
  route: Omit<RouteRecord, 'path'>,
  options: { url?: string; suspenseTimeoutMs?: number } = {},
): Promise<{ html: string; status: number }> {
  const handler = createHandler({
    App,
    routes: [{ path: '/', ...route } as RouteRecord],
    mode,
    template: TEMPLATE,
    clientEntry: false,
    ...(options.suspenseTimeoutMs ? { suspenseTimeoutMs: options.suspenseTimeoutMs } : {}),
  })
  const res = await handler(new Request(options.url ?? 'http://x/'))

  return { html: await res.text(), status: res.status }
}

/** Register a producer that sends one entry with a complete page, and record every page it was asked about. */
function secretWhenComplete(): TransferPage[] {
  const pages: TransferPage[] = []
  _provideTransfer('probe', (page) => {
    pages.push(page)

    return page.complete ? [['x', part({ secret: 'S3CRET' })] as const] : []
  })

  return pages
}

describe('what a producer is told about the page', () => {
  it.each(MODES)('%s: `complete` once, at the last write of a whole page', async (mode) => {
    const pages = secretWhenComplete()
    async function Late() {
      await tick(5)
      return h('p', null, 'late')
    }
    const Page: ComponentFn = () => h(Suspense, { fallback: 'wait' }, h(Late as unknown as ComponentFn, null))
    const { html } = await get(mode, { component: Page })
    expect(html).toContain('{"k":"probe","v":{"x":{"secret":"S3CRET"}}}')
    expect(pages.filter((p) => p.complete).length).toBe(1)
    expect(pages.at(-1)!.complete).toBe(true)
    // The stream also asks after the shell and after the swap.
    expect(pages.length).toBe(mode === 'string' ? 1 : 3)
  })

  it.each(MODES)('%s: the loader data the page carries', async (mode) => {
    const pages = secretWhenComplete()
    const data = { list: [1] }
    await get(mode, { component: () => h('p', null, 'x'), loader: async () => data })
    expect(pages.at(-1)!.loaderData!['/']).toBe(data)
  })

  it.each(MODES)('%s: a loader that answers notFound() is a 404: never complete', async (mode) => {
    const pages = secretWhenComplete()
    const { html, status } = await get(mode, {
      component: () => h('p', null, 'x'),
      notFoundComponent: () => h('p', null, 'missing'),
      loader: () => notFound(),
    })
    expect(status).toBe(404)
    expect(pages.some((p) => p.complete)).toBe(false)
    expect(html).not.toContain('S3CRET')
  })

  it.each(MODES)('%s: a page that shows an ErrorBoundary fallback answers 200 but is not complete', async (mode) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const pages = secretWhenComplete()
    const Broken: ComponentFn = () => {
      throw new Error('boom')
    }
    const Page: ComponentFn = () => h(ErrorBoundary, { fallback: () => h('p', null, 'failed') }, h(Broken, null))
    const { html, status } = await get(mode, { component: Page })
    expect(status).toBe(200)
    expect(html).toContain('failed')
    expect(pages.some((p) => p.complete)).toBe(false)
    expect(html).not.toContain('S3CRET')
  })

  it('stream: a late boundary that failed keeps its fallback: not complete', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const pages = secretWhenComplete()
    async function Late() {
      await tick(5)
      throw new Error('boom')
    }
    const Page: ComponentFn = () => h(Suspense, { fallback: 'wait' }, h(Late as unknown as ComponentFn, null))
    const { html } = await get('stream', { component: Page })
    expect(pages.length).toBeGreaterThan(1)
    expect(pages.some((p) => p.complete)).toBe(false)
    expect(html).not.toContain('S3CRET')
  })

  it('stream: a boundary that timed out keeps its fallback: not complete', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const pages = secretWhenComplete()
    async function Late() {
      await tick(200)
      return h('p', null, 'late')
    }
    const Page: ComponentFn = () => h(Suspense, { fallback: 'wait' }, h(Late as unknown as ComponentFn, null))
    const { html } = await get('stream', { component: Page }, { suspenseTimeoutMs: 10 })
    expect(html).toContain('wait')
    expect(html).not.toContain('<p>late</p>')
    expect(pages.length).toBeGreaterThan(1)
    expect(pages.some((p) => p.complete)).toBe(false)
    expect(html).not.toContain('S3CRET')
  })

  it.each(MODES)('%s: a chain a guard refused: no producer is asked at all', async (mode) => {
    const pages = secretWhenComplete()
    const { html } = await get(mode, { component: () => h('p', null, 'x'), beforeEnter: () => false })
    expect(pages).toEqual([])
    expect(html).not.toContain('S3CRET')
  })
})

describe('what goes into the page', () => {
  const Page: ComponentFn = () => h('p', null, 'page')

  it('only an entry that says it may: one that says nothing, or false, is left out', async () => {
    _provideTransfer('probe', () => [
      ['yes', part({ a: 1 })],
      ['silent', { state: { a: 2 } }],
      ['no', { [TRANSFER_SSR]: false, state: { a: 3 } }],
    ])
    const { html } = await get('string', { component: Page })
    expect(html).toContain('{"k":"probe","v":{"yes":{"a":1}}}')
  })

  it('an entry with a channel goes to its own consumer', async () => {
    _provideTransfer('probe', () => [
      ['x', part({ a: 1 })],
      ['x', part({ a: 2 }, 'admin')],
    ])
    const { html } = await get('string', { component: Page })
    expect(html).toContain('{"k":"probe","v":{"x":{"a":1}}},{"k":"probe:admin","v":{"x":{"a":2}}}')
  })

  it('a producer that throws is reported and sends nothing; the page and the others go on', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    _provideTransfer('broken', function* () {
      yield ['first', part({ a: 1 })] as const
      throw new Error('boom')
    })
    _provideTransfer('fine', () => [['x', part({ a: 2 })]])
    const { html, status } = await get('string', { component: Page })
    expect(status).toBe(200)
    expect(html).toContain('{"k":"fine","v":{"x":{"a":2}}}')
    expect(html).not.toContain('"broken"')
    expect(error).toHaveBeenCalledTimes(1)
    expect(String(error.mock.calls[0]![0])).toContain('[Pyreon] The "broken" state was left out of the page')
  })

  it('a value cannot close the script, open a comment or set a prototype', async () => {
    _provideTransfer('probe', () => [
      ['x', part({ html: '</script><script>alert(1)</script><!--', u: '\u2028', map: JSON.parse('{"__proto__":{"admin":true}}') })],
    ])
    const { html } = await get('string', { component: Page })
    const script = /<script>(\(self\.__PYREON_TRANSFER__[\s\S]*?)<\/script>/.exec(html)![1]!
    expect(script).not.toMatch(/<\/script|<!--|\u2028/)
    const self: { __PYREON_TRANSFER__?: Array<{ v: { x: { html: string; map: object } } }> } = {}
    // oxlint-disable-next-line no-new-func -- evaluating the page's own script, as the browser does
    new Function('self', 'document', script)(self, { currentScript: null })
    const { x } = self.__PYREON_TRANSFER__![0]!.v
    expect(x.html).toBe('</script><script>alert(1)</script><!--')
    expect(Object.keys(x.map)).toEqual(['__proto__'])
    expect((x.map as { admin?: boolean }).admin).toBeUndefined()
  })

  it.each(MODES)('%s: the script removes itself, so the document keeps no copy of the payload', async (mode) => {
    _provideTransfer('probe', () => [['x', part({ a: 1 })]])
    const { html } = await get(mode, { component: Page })
    expect(html).toContain('document.currentScript.remove()</script>')
  })
})

describe('one producer per package, for every request', () => {
  it('registering a name again replaces it (a dev reload, a module loaded twice)', async () => {
    const old = vi.fn<TransferProducer>(() => [['x', part({ a: 'old' })]])
    _provideTransfer('probe', old)
    _provideTransfer('probe', () => [['x', part({ a: 'new' })]])
    expect(_transferProducers().size).toBe(1)
    const { html } = await get('string', { component: () => h('p', null, 'x') })
    expect(html).toContain('"new"')
    expect(old).not.toHaveBeenCalled()
  })

  it.each(MODES)('%s: two requests at once each get only their own answer', async (mode) => {
    // As a package does it: one function for the process, resolving the active request when it is called.
    _provideTransfer('probe', () => {
      const request = currentRequest()
      return request === undefined ? undefined : [['who', part({ name: new URL(request.url).searchParams.get('who') })]]
    })
    async function Slow() {
      const who = new URL(currentRequest()!.url).searchParams.get('who')
      await tick(who === 'alice' ? 20 : 1)
      return h('p', null, who)
    }
    const component: ComponentFn = () => h(Slow as unknown as ComponentFn, null)
    const [alice, bob] = await Promise.all([
      get(mode, { component }, { url: 'http://x/?who=alice' }),
      get(mode, { component }, { url: 'http://x/?who=bob' }),
    ])
    expect(alice.html).toContain('{"who":{"name":"alice"}}')
    expect(alice.html).not.toContain('bob')
    expect(bob.html).toContain('{"who":{"name":"bob"}}')
    expect(bob.html).not.toContain('alice')
    // Outside a request it has nothing to give.
    expect(_transferProducers().get('probe')!({ complete: true, loaderData: null })).toBeUndefined()
  })
})
