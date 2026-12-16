// @vitest-environment node
//
// #5068: on the server, `useCookie` reads the Cookie header of the request it
// renders for, with no setup, under `createHandler` and `@pyreon/zero`. The
// old recipe (`setCookieSource(request.headers.get('cookie'))` per request)
// wrote ONE module slot, so a render resumed after an await read whichever
// visitor's header was written last.
//
// And because the page now depends on the visitor's cookies, a render that
// reads them marks its request per-visitor: ISR neither stores nor serves it
// and no shared cache is granted, so one visitor's page (anonymous included)
// is never served to another. Driven through real handlers with overlapping
// requests, string and stream.
import { type ComponentFn, h, Suspense } from '@pyreon/core'
import { RouterView } from '@pyreon/router'
import { createHandler, currentRequest } from '@pyreon/server'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { setCookieSource, useCookie } from '@pyreon/storage'
import { createISRHandler, createServer } from '@pyreon/zero/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** A cookie pair as `useCookie` writes it (a JSON value, URI-encoded). */
const c = (key: string, value: unknown) => `${key}=${encodeURIComponent(JSON.stringify(value))}`

/** Reads the visitor's cookies in its own setup. */
const Who: ComponentFn = () => h('p', null, `who=${useCookie('who', '-')()};id=${useCookie('id', '?')()}`)

/**
 * Awaits (for the visitor's `d` cookie, in ms) BEFORE its child reads the
 * cookies, so a render resumes after other requests ran; a streamed page
 * renders this while its body is being read.
 */
const Page: ComponentFn = (async () => {
  await sleep(useCookie('d', 0)())
  return h(Who, null)
}) as unknown as ComponentFn

/** Reads the request itself, after an await (`x-id`, `x-delay`). */
const ReqPage: ComponentFn = (async () => {
  const before = currentRequest()
  await sleep(Number(before?.headers.get('x-delay') ?? 0))
  return h('p', null, `req=${currentRequest()?.headers.get('x-id') ?? '?'}`)
}) as unknown as ComponentFn

/**
 * Reads the visitor's cookies only after an await inside a Suspense boundary:
 * a streamed page sends its shell (and the handler returns its Response)
 * before this renders, so the request is marked only while the body is read.
 */
const LateWho: ComponentFn = (async () => {
  await sleep(5)
  return h(Who, null)
}) as unknown as ComponentFn

const LatePage: ComponentFn = () => h(Suspense, { fallback: h('i', null, 'wait') }, h(LateWho, null))

/**
 * Sets a cookie signal on the server (`.set()` updates the render's signal
 * only), awaits, then reads it back: the value must be this request's own.
 */
const SetPage: ComponentFn = (async () => {
  const who = useCookie('who', '-')
  who.set(`set-by-${useCookie('id', '?')()}`)
  await sleep(useCookie('d', 0)())

  return h(Who, null)
}) as unknown as ComponentFn

/** Reads nothing of the visitor: stays cacheable (no over-marking). */
const Static: ComponentFn = () => h('p', null, 'static')

const routes = [
  { path: '/q', component: Page, loader: async () => sleep(1) },
  { path: '/r', component: ReqPage },
  { path: '/late', component: LatePage },
  { path: '/set', component: SetPage },
  { path: '/static', component: Static },
]

const App = () => h(RouterView, null)

/** A visitor with cookies (`who` omitted: a visitor with no `who` cookie). */
function visit(id: string, who: string | null, delay: number): Request {
  const cookie = `${c('id', id)}; ${c('d', delay)}${who === null ? '' : `; ${c('who', who)}`}`

  return new Request('http://x/q', { headers: { cookie } })
}

/** No Cookie header at all for anonymous (`who === null`). */
function plain(path: string, id: string, who: string | null): Request {
  const headers: Record<string, string> = { 'x-id': id }
  if (who !== null) headers.cookie = `${c('who', who)}; ${c('id', id)}`

  return new Request(`http://x${path}`, { headers })
}

const bodyOf = (html: string) => html.match(/<p>[^<]*<\/p>/)?.[0] ?? html.slice(0, 120)

const ENTRIES = {
  'createHandler string': () => createHandler({ App, routes }),
  'createHandler stream': () => createHandler({ App, routes, mode: 'stream' }),
  'zero ssr string': () => createServer({ routes, config: { mode: 'ssr', ssr: { mode: 'string' } } }),
  'zero ssr stream': () => createServer({ routes, config: { mode: 'ssr', ssr: { mode: 'stream' } } }),
  'zero isr string': () => createServer({ routes, config: { mode: 'isr', ssr: { mode: 'string' }, isr: { revalidate: 60 } } }),
  'zero isr stream': () => createServer({ routes, config: { mode: 'isr', ssr: { mode: 'stream' }, isr: { revalidate: 60 } } }),
  'createISRHandler(createHandler string)': () => createISRHandler(createHandler({ App, routes }), { revalidate: 60 }),
  'createISRHandler(createHandler stream)': () => createISRHandler(createHandler({ App, routes, mode: 'stream' }), { revalidate: 60 }),
  'createISRHandler(zero ssr)': () =>
    createISRHandler(createServer({ routes, config: { mode: 'ssr', ssr: { mode: 'string' } } }), { revalidate: 60 }),
} as const

type Entry = keyof typeof ENTRIES

afterEach(() => {
  vi.restoreAllMocks()
})

describe.each(Object.keys(ENTRIES) as Entry[])('%s', (entry) => {
  it('overlapping requests: each render reads its own visitor’s cookies, never another’s', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const handler = ENTRIES[entry]()
    // The first visitor's render waits longest, so every later request's
    // middleware and render run while it is suspended.
    const requests = [
      visit('1', 'alice', 30),
      visit('2', 'bob', 5),
      visit('3', null, 10),
      visit('4', 'carol', 0),
      visit('5', 'bob', 20),
      visit('6', null, 1),
    ]
    const bodies = await Promise.all(requests.map(async (r) => bodyOf(await (await handler(r)).text())))
    expect(bodies).toEqual([
      '<p>who=alice;id=1</p>',
      '<p>who=bob;id=2</p>',
      '<p>who=-;id=3</p>',
      '<p>who=carol;id=4</p>',
      '<p>who=bob;id=5</p>',
      '<p>who=-;id=6</p>',
    ])
  })

  it('overlapping requests: a server-side useCookie().set() stays in its own request', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const handler = ENTRIES[entry]()
    const req = (id: string, delay: number) => new Request('http://x/set', { headers: { cookie: `${c('id', id)}; ${c('d', delay)}` } })
    const bodies = await Promise.all([req('1', 25), req('2', 0), req('3', 10)].map(async (r) => bodyOf(await (await handler(r)).text())))
    expect(bodies).toEqual(['<p>who=set-by-1;id=1</p>', '<p>who=set-by-2;id=2</p>', '<p>who=set-by-3;id=3</p>'])
  })

  it('overlapping requests: currentRequest() is the request the render serves', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const handler = ENTRIES[entry]()
    const req = (id: string, delay: number) => new Request('http://x/r', { headers: { 'x-id': id, 'x-delay': String(delay) } })
    const bodies = await Promise.all([req('1', 25), req('2', 0), req('3', 10)].map(async (r) => bodyOf(await (await handler(r)).text())))
    expect(bodies).toEqual(['<p>req=1</p>', '<p>req=2</p>', '<p>req=3</p>'])
  })

  it.each(['/q', '/r', '/late'])('%s: alice, then anonymous, then bob: a page that read the visitor is never stored or shared', async (path) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const handler = ENTRIES[entry]()
    const seen: { body: string; isr: string | null; cache: string | null }[] = []
    for (const [id, who] of [['a', 'alice'], ['n', null], ['b', 'bob'], ['n2', null]] as const) {
      const res = await handler(plain(path, id, who))
      seen.push({ body: bodyOf(await res.text()), isr: res.headers.get('x-isr-cache'), cache: res.headers.get('cache-control') })
    }
    expect(seen.map((s) => s.body)).toEqual(
      path === '/r'
        ? ['<p>req=a</p>', '<p>req=n</p>', '<p>req=b</p>', '<p>req=n2</p>']
        : ['<p>who=alice;id=a</p>', '<p>who=-;id=?</p>', '<p>who=bob;id=b</p>', '<p>who=-;id=?</p>'],
    )
    // Behind ISR every one of them is a bypass, never a HIT of an earlier one.
    for (const s of seen) {
      if (s.isr !== null) expect(s.isr).toBe('BYPASS')
      if (s.cache !== null) expect(s.cache).not.toMatch(/public|s-maxage/)
    }
  })

  it('a page that reads nothing of the visitor is still cached (no over-marking)', async () => {
    const handler = ENTRIES[entry]()
    const first = await handler(new Request('http://x/static', { headers: { cookie: c('who', 'alice') } }))
    await first.text()
    const second = await handler(new Request('http://x/static'))
    expect(bodyOf(await second.text())).toBe('<p>static</p>')
    if (entry.includes('isr') || entry.startsWith('createISRHandler')) {
      expect(second.headers.get('x-isr-cache')).toBe('MISS')
      const third = await handler(new Request('http://x/static'))
      expect(third.headers.get('x-isr-cache')).toBe('HIT')
    }
  })
})

describe('custom servers', () => {
  afterEach(() => setCookieSource(null))

  it('runWithRequestContext(fn, { request }) serves the request: overlapping renders read their own cookies', async () => {
    const render = (who: string, delay: number) =>
      runWithRequestContext(
        () => renderToString(h(Page, null)),
        { request: new Request('http://x/', { headers: { cookie: `${c('who', who)}; ${c('id', who)}; ${c('d', delay)}` } }) },
      )
    expect((await Promise.all([render('alice', 20), render('bob', 0), render('carol', 5)])).map(bodyOf)).toEqual([
      '<p>who=alice;id=alice</p>',
      '<p>who=bob;id=bob</p>',
      '<p>who=carol;id=carol</p>',
    ])
  })

  it('outside any request there is no request and no cookie', async () => {
    expect(currentRequest()).toBeUndefined()
    expect(await renderToString(h(Who, null))).toBe('<p>who=-;id=?</p>')
  })

  it('an accessor source answers (a custom host) and takes precedence', async () => {
    setCookieSource(() => c('who', 'from-accessor'))
    expect(await renderToString(h(Who, null))).toBe('<p>who=from-accessor;id=?</p>')
  })

  it('a string source is refused with the fix', () => {
    expect(() => setCookieSource('who=alice' as unknown as () => string)).toThrow(/takes an accessor or null, not a string/)
  })
})
