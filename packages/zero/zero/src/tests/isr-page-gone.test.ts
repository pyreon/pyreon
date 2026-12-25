/**
 * A stored page whose loader says that it is gone, or whose route was removed,
 * leaves the cache at the next background render. Such an answer is not a page,
 * so it cannot replace the stored one: the stored one is deleted, and no render
 * that started earlier puts it back.
 */
import { h } from '@pyreon/core'
import { notFound, redirect, RouterView, useLoaderData } from '@pyreon/router'
import { createHandler, wrapServer } from '@pyreon/server'
import { createServer } from '../entry-server'
import { _isrRendersInProgress, createISRHandler, type ISRCacheEntry, type ISRHandler, type ISRStore } from '../isr'

/** What the loader of the post finds. */
let post: string | (() => never) = 'v1'
let now = 1000

const Post = () => h('p', null, () => `[${String(post)}]`)
const loader = async () => (typeof post === 'function' ? post() : post)

const routes = [
  { path: '/', component: () => h('p', null, 'home') },
  { path: '/post', component: Post, loader },
]

const App = () => h(RouterView, null)

function memory() {
  const held = new Map<string, ISRCacheEntry>()
  const store: ISRStore = { get: (key) => held.get(key), set: (key, entry) => void held.set(key, entry), delete: (key) => void held.delete(key) }

  return { held, store }
}

type Make = (store: ISRStore, tree?: typeof routes) => ISRHandler

const page = (tree = routes, mode: 'string' | 'stream' = 'string') => createHandler({ App, routes: tree, mode })

const SERVERS: Array<[string, Make]> = [
  ['createHandler, string', (store, tree) => createISRHandler(page(tree), { revalidate: 1, store })],
  ['createHandler, stream', (store, tree) => createISRHandler(page(tree, 'stream'), { revalidate: 1, store })],
  ['createServer', (store, tree = routes) => createServer({ routes: tree, config: { mode: 'isr', isr: { revalidate: 1, store } } })],
  ['wrapServer', (store, tree) => {
    const inner = page(tree)

    return createISRHandler(wrapServer(inner, (req) => inner(req)), { revalidate: 1, store })
  }],
  ['a plain function', (store, tree) => {
    const inner = page(tree)

    return createISRHandler((req) => inner(req), { revalidate: 1, store })
  }],
]

/** One visitor, and the background render they start. */
async function visit(server: ISRHandler, headers = {}): Promise<string> {
  const res = await server(new Request('http://x/post', { headers }))
  const shown = /\[(.*?)\]/.exec((await res.text()).replaceAll(/<!--.*?-->/g, ''))?.[1]
  await vi.waitFor(() => expect(_isrRendersInProgress(server)).toBe(0))

  return [res.status, res.headers.get('x-isr-cache'), shown].filter(Boolean).join(' ')
}

const age = (): void => void (now += 5000)

beforeEach(() => {
  post = 'v1'
  now = 1000
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => vi.restoreAllMocks())

describe.each(SERVERS)('%s', (_name, make) => {
  it.each<[string, () => never, string]>([
    ['notFound()', () => notFound(), '404 BYPASS'],
    ['redirect()', () => redirect('/new'), '307 BYPASS'],
  ])('a loader that answers %s takes the stored page out, until the page is back', async (_what, answer, seen) => {
    const { held, store } = memory()
    const server = make(store)
    expect(await visit(server)).toBe('200 MISS v1')

    post = answer
    age()
    expect(await visit(server)).toMatch(/^200 STALE/)
    expect(held.size).toBe(0)
    expect(await visit(server)).toBe(seen)

    post = 'v2'
    expect(await visit(server)).toBe('200 MISS v2')
    expect(await visit(server)).toBe('200 HIT v2')
  })

  it('a route that was removed takes its page out of a store that outlives the release', async () => {
    const { held, store } = memory()
    expect(await visit(make(store))).toBe('200 MISS v1')

    const next = make(store, routes.slice(0, 1))
    age()
    expect(await visit(next)).toBe('200 STALE v1')
    expect(held.size).toBe(0)
    expect(await visit(next)).toBe('404 BYPASS')
  })

  it('a loader that fails says nothing about the page, which stays', async () => {
    const { held, store } = memory()
    const server = make(store)
    await visit(server)
    post = () => {
      throw new Error('the database is away')
    }
    age()
    expect(await visit(server)).toMatch(/^200 STALE/)
    expect(await visit(server)).toMatch(/^200 STALE/)
    expect(held.size).toBe(1)
  })
})

describe('a function of your own', () => {
  it('that answers 410 takes its page out', async () => {
    const { held, store } = memory()
    let status = 200
    const server = createISRHandler(async () => new Response('<p>[feed]</p>', { status, headers: { 'content-type': 'text/html' } }), { revalidate: 1, store })
    expect(await visit(server)).toBe('200 MISS feed')
    status = 410
    age()
    expect(await visit(server)).toBe('200 STALE feed')
    expect(held.size).toBe(0)
  })

  it.each(['the same server', 'a new server on the same store'])('that sends one visitor away keeps the page: %s', async (which) => {
    const { held, store } = memory()
    const inner = page()
    const start = () => createISRHandler(async (req) => (req.headers.has('x-late') ? Response.redirect('http://x/sign-in', 302) : inner(req)), { revalidate: 1, store })
    const first = start()
    await visit(first)
    age()
    expect(await visit(which === 'the same server' ? first : start(), { 'x-late': '1' })).toBe('200 STALE v1')
    expect(held.size).toBe(1)
  })
})

describe('a render that started before the page was gone does not put it back', () => {
  /** A loader and a store that wait until they are let go. */
  function slow(revalidateTimeoutMs?: number) {
    const { held, store } = memory()
    const loads: Array<() => void> = []
    const writes: Array<() => void> = []
    /** `next`: what the page is once a loader has read it. */
    const on: { loads: boolean; writes: boolean; next?: typeof post } = { loads: true, writes: false }
    const tree = [routes[0]!, {
      ...routes[1]!,
      loader: async () => {
        const seen = post
        if (on.next !== undefined) post = on.next
        if (on.loads) await new Promise<void>((resolve) => loads.push(resolve))

        return typeof seen === 'function' ? seen() : seen
      },
      component: () => {
        const data = useLoaderData<string>()

        return h('p', null, () => `[${data()}]`)
      },
    }]
    const server = createISRHandler(page(tree), {
      revalidate: 1,
      store: {
        ...store,
        set: async (key, entry) => {
          if (on.writes) await new Promise<void>((resolve) => writes.push(resolve))
          await store.set(key, entry)
        },
      },
      ...(revalidateTimeoutMs === undefined ? {} : { revalidateTimeoutMs }),
    })
    const get = async (headers = {}) => {
      const res = await server(new Request('http://x/post', { headers }))

      return [res.status, /\[(.*?)\]/.exec((await res.text()).replaceAll(/<!--.*?-->/g, ''))?.[1]].filter(Boolean).join(' ')
    }

    return { held, loads, writes, on, server, get }
  }

  /** The render of a visitor that nobody waits for any more, then one of a visitor who finds the page gone. */
  async function twoVisitors() {
    const setup = slow(20)
    const older = setup.get()
    await vi.waitFor(() => expect(setup.loads).toHaveLength(1))
    await new Promise((resolve) => setTimeout(resolve, 40))
    post = () => notFound()
    const newer = setup.get()
    await vi.waitFor(() => expect(setup.loads).toHaveLength(2))

    return { ...setup, older, newer }
  }

  it('when it ends after the visitor who was told', async () => {
    const { held, loads, older, newer } = await twoVisitors()
    loads[1]!()
    expect(await newer).toBe('404')
    loads[0]!()
    expect(await older).toBe('200 v1')
    expect(held.size).toBe(0)
  })

  it('when its page was stored just before', async () => {
    const { held, loads, older, newer } = await twoVisitors()
    loads[0]!()
    expect(await older).toBe('200 v1')
    expect(held.size).toBe(1)
    loads[1]!()
    expect(await newer).toBe('404')
    expect(held.size).toBe(0)
  })

  it('when its page is being written', async () => {
    const { held, loads, writes, on, older, newer } = await twoVisitors()
    on.writes = true
    loads[0]!()
    await vi.waitFor(() => expect(writes).toHaveLength(1))
    loads[1]!()
    expect(await newer).toBe('404')
    writes[0]!()
    expect(await older).toBe('200 v1')
    expect(held.size).toBe(0)
  })

  it.each([['ends later', false], ['is being written', true]])('when a background render was told, and its page %s', async (_when, isWriting) => {
    const { held, loads, writes, on, server, get } = slow()
    // Another server on the same store has the page, after this visitor's render started.
    const older = get()
    await vi.waitFor(() => expect(loads).toHaveLength(1))
    held.set('/post', { html: '<p>[v1]</p>', headers: {}, timestamp: now })
    age()
    post = () => notFound()
    expect(await get()).toBe('200 v1')
    await vi.waitFor(() => expect(loads).toHaveLength(2))
    if (isWriting) {
      on.writes = true
      loads[0]!()
      await vi.waitFor(() => expect(writes).toHaveLength(1))
    }
    loads[1]!()
    await vi.waitFor(() => expect(held.size).toBe(0))
    if (isWriting) writes[0]!()
    else loads[0]!()
    expect(await older).toBe('200 v1')
    await vi.waitFor(() => expect(_isrRendersInProgress(server)).toBe(0))
    expect(held.size).toBe(0)
  })

  it('when a visitor who waited for it was told', async () => {
    const { held, loads, on, get } = slow(20)
    on.next = () => notFound()
    const older = get()
    const waiting = get()
    await vi.waitFor(() => expect(loads).toHaveLength(2))
    loads[1]!()
    expect(await waiting).toBe('404')
    loads[0]!()
    expect(await older).toBe('200 v1')
    expect(held.size).toBe(0)
  })

  it('but a visitor with a cookie, whose page is not stored, does not decide for the others', async () => {
    const { held, loads, on, get } = slow()
    const older = get()
    await vi.waitFor(() => expect(loads).toHaveLength(1))
    on.loads = false
    post = () => notFound()
    expect(await get({ cookie: 'a=1' })).toBe('404')
    loads[0]!()
    expect(await older).toBe('200 v1')
    expect(held.size).toBe(1)
  })

  it('and a store that cannot delete does not cost the visitor their answer', async () => {
    const { held, loads, older, newer } = await twoVisitors()
    loads[0]!()
    await older
    vi.spyOn(held, 'delete').mockImplementation(() => {
      throw new Error('the store is away')
    })
    loads[1]!()
    expect(await newer).toBe('404')
  })
})
