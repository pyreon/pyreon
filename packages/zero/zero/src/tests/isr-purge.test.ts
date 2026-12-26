// @vitest-environment node
/**
 * A purge (`revalidateNow` / `revalidateAll` / `revalidateTag`) also covers the
 * renders in progress: once its promise resolves, no page rendered before it is
 * in the store, and a visitor who arrives after it gets a page rendered after
 * it. Renders and store writes are released by hand, so each case is one exact
 * order of events; the last block tries every order of a few steps.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ISRCacheEntry, ISRHandler, ISRStore } from '../isr'
import { _isrRendersInProgress, createISRHandler, createMemoryStore } from '../isr'
import type { ISRConfig } from '../types'

const URL_P = 'http://x/p'

/** Let every pending promise callback run. */
async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) await new Promise((resolve) => setImmediate(resolve))
}

interface Render {
  /** Resolve the handler: status and headers are out, the body is not. */
  head: () => void
  /** Send the body and end it. */
  body: () => void
}

/** A page whose content is the data version its render started with. */
function site(config: Partial<ISRConfig> = {}) {
  const renders: Render[] = []
  const state = { version: 0 }
  const handler: ISRHandler = createISRHandler(
    () => {
      const html = `v${state.version}`
      let body!: () => void
      const stream = new ReadableStream({
        start(controller) {
          body = () => {
            controller.enqueue(new TextEncoder().encode(html))
            controller.close()
          }
        },
      })

      return new Promise<Response>((resolve) => {
        const head = () => resolve(new Response(stream, { headers: { 'content-type': 'text/html' } }))

        renders.push({ head, body })
      })
    },
    { revalidate: 60, cacheKey: 'path-only', ...config },
  )
  const visit = (url = URL_P) => handler(new Request(url)).then(async (res) => `${await res.text()} ${res.headers.get('x-isr-cache')}`)

  const finish = async (index: number) => {
    renders[index]?.head()
    renders[index]?.body()
    await settle()
  }

  return { handler, renders, state, visit, finish }
}

/** A store on the network: a write lands when the test says so. */
function remoteStore(options: { withDelete?: boolean } = {}) {
  const entries = new Map<string, ISRCacheEntry>()
  const landing: (() => void)[] = []
  const store: ISRStore = {
    get: async (key) => entries.get(key),
    set: (key, entry) =>
      new Promise<void>((resolve) => {
        landing.push(() => {
          entries.set(key, entry)
          resolve()
        })
      }),
    clear: async () => entries.clear(),
  }
  if (options.withDelete !== false) store.delete = async (key) => void entries.delete(key)

  return { store, entries, landing }
}

const PURGES: Record<string, (handler: ISRHandler) => Promise<unknown>> = {
  revalidateNow: (handler) => handler.revalidateNow('/p'),
  revalidateAll: (handler) => handler.revalidateAll(),
  revalidateTag: (handler) => handler.revalidateTag('posts'),
}

const tagged: Partial<ISRConfig> = { tagsForRequest: () => ['posts'] }

/** `/p` cached as v0 and stale, with its background render in progress. */
async function staleWithRevalidation(config: Partial<ISRConfig> = {}) {
  const page = site(config)
  const now = Date.now()
  const first = page.visit()
  await settle()
  await page.finish(0)
  await first
  vi.spyOn(Date, 'now').mockReturnValue(now + 61_000)

  expect(await page.visit()).toBe('v0 STALE')
  await settle()
  expect(page.renders).toHaveLength(2)

  return page
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe.each(Object.entries(PURGES))('%s covers the renders in progress', (_name, purge) => {
  it('a background render whose body is still streaming', async () => {
    const page = await staleWithRevalidation(tagged)
    page.renders[1]?.head()
    await settle()

    page.state.version = 1
    await purge(page.handler)
    page.renders[1]?.body()
    await settle()

    const next = page.visit()
    await settle()
    await page.finish(2)
    expect(await next).toBe('v1 MISS')
    expect(await page.visit()).toBe('v1 HIT')
  })

  it('a visitor after the purge does not wait for the render of a visitor before it', async () => {
    const page = site(tagged)
    const before = page.visit()
    await settle()

    page.state.version = 1
    await purge(page.handler)
    const after = page.visit()
    const together = page.visit()
    await settle()
    expect(page.renders).toHaveLength(2)

    // The older render finishes last and leaves nothing behind.
    await page.finish(1)
    expect(await after).toBe('v1 MISS')
    expect(await together).toBe('v1 MISS')
    await page.finish(0)
    expect(await before).toBe('v0 MISS')
    expect(await page.visit()).toBe('v1 HIT')
    expect(_isrRendersInProgress(page.handler)).toBe(0)
  })
})

describe('a purge covers a store write in progress', () => {
  for (const name of ['revalidateNow', 'revalidateAll'] as const) {
    it(`${name} resolves once the write is undone`, async () => {
      const { store, entries, landing } = remoteStore()
      const page = site({ store })
      const before = page.visit()
      await settle()
      await page.finish(0)
      expect(landing).toHaveLength(1)

      let purged = false
      const purging = PURGES[name]?.(page.handler).then(() => (purged = true))
      await settle()
      expect(purged).toBe(false)

      landing[0]?.()
      await purging
      expect([...entries.keys()]).toEqual([])
      expect(await before).toBe('v0 MISS')
    })
  }

  it('revalidateAll needs only `clear` from the store', async () => {
    const { store, entries, landing } = remoteStore({ withDelete: false })
    const page = site({ store })
    void page.visit()
    await settle()
    await page.finish(0)

    const purging = page.handler.revalidateAll()
    await settle()
    landing[0]?.()
    await purging
    expect([...entries.keys()]).toEqual([])
  })

  it('a purge while the tags are looked up leaves no page and no tag', async () => {
    let answer!: (tags: string[]) => void
    const setTags = vi.fn()
    const store = { ...createMemoryStore(), setTags }
    const page = site({ store, tagsForRequest: () => new Promise((resolve) => (answer = resolve)) })
    void page.visit()
    await settle()
    await page.finish(0)
    expect(await store.get('/p')).toBeDefined()

    const purging = page.handler.revalidateNow('/p')
    await settle()
    answer(['posts'])
    await purging
    expect(await store.get('/p')).toBeUndefined()
    expect(setTags).not.toHaveBeenCalled()
  })

  it('a page being purged is not offered to a shared cache', async () => {
    const { store, landing } = remoteStore()
    const page = site({ store })
    const leader = page.visit()
    await settle()
    const follower = page.visit()
    await page.finish(0)

    const purging = page.handler.revalidateNow('/p')
    landing[0]?.()
    await purging
    // Both arrived before the purge: they get the page, once.
    expect(await Promise.all([leader, follower])).toEqual(['v0 MISS', 'v0 MISS'])
    const next = page.visit()
    await settle()
    expect(page.renders).toHaveLength(2)
    await page.finish(1)
    landing[1]?.()
    await next
  })

  it('a write the store never answers holds a purge back only until the timeout', async () => {
    const { store } = remoteStore()
    const page = site({ store, revalidateTimeoutMs: 5_000 })
    void page.visit()
    await settle()
    await page.finish(0)

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let purged = false
    const purging = page.handler.revalidateNow('/p').then(() => (purged = true))
    await vi.advanceTimersByTimeAsync(4_999)
    expect(purged).toBe(false)
    await vi.advanceTimersByTimeAsync(2)
    await purging
    expect(vi.getTimerCount()).toBe(0)

    // It was waited for: later purges do not wait for it again.
    await page.handler.revalidateNow('/p')
    await page.handler.revalidateAll()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('writes the store never answers are waited for together', async () => {
    const { store, landing } = remoteStore()
    const page = site({ store: { ...store, setTags: () => {}, keysByTag: () => [] }, ...tagged, revalidateTimeoutMs: 5_000 })
    for (let i = 0; i < 3; i++) void page.visit(`http://x/${i}`)
    await settle()
    for (let i = 0; i < 3; i++) await page.finish(i)
    expect(landing).toHaveLength(3)

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const purging = page.handler.revalidateTag('posts')
    await vi.advanceTimersByTimeAsync(5_001)
    expect(await purging).toEqual({ dropped: 0 })
  })
})

describe('revalidateTag and pages that are not stored yet', () => {
  it('leaves a render without the tag alone', async () => {
    const page = site({ tagsForRequest: (req) => (req.url.endsWith('/p') ? ['posts'] : ['about']) })
    const about = page.visit('http://x/about')
    await settle()
    expect(await page.handler.revalidateTag('posts')).toEqual({ dropped: 0 })
    await page.finish(0)
    expect(await about).toBe('v0 MISS')
    expect(await page.visit('http://x/about')).toBe('v0 HIT')
  })

  it('covers a render whose tags cannot be read', async () => {
    let failing = false
    const page = site({
      tagsForRequest: () => {
        if (failing) throw new Error('no tags')

        return ['about']
      },
    })
    const visit = page.visit()
    await settle()
    failing = true
    expect(await page.handler.revalidateTag('posts')).toEqual({ dropped: 0 })
    failing = false
    await page.finish(0)
    expect(await visit).toBe('v0 MISS')
    const next = page.visit()
    await settle()
    await page.finish(1)
    expect(await next).toBe('v0 MISS')
  })

  it('drops the stored pages first, and waits for a tag lookup only until the timeout', async () => {
    const page = site({
      revalidateTimeoutMs: 5_000,
      tagsForRequest: (req) => (req.url.endsWith('/slow') ? new Promise(() => {}) : ['posts']),
    })
    const stored = page.visit()
    await settle()
    await page.finish(0)
    await stored
    const slow = page.visit('http://x/slow')
    await settle()

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let result: unknown
    const purging = page.handler.revalidateTag('posts').then((value) => (result = value))
    await vi.advanceTimersByTimeAsync(4_999)
    const next = page.visit()
    await settle()
    expect(page.renders).toHaveLength(3)
    expect(result).toBeUndefined()

    await vi.advanceTimersByTimeAsync(2)
    await purging
    expect(result).toEqual({ dropped: 1 })
    vi.useRealTimers()
    await page.finish(1)
    expect(await slow).toBe('v0 MISS')
    void next
  })

  it('looks the tags of all renders in progress up together', async () => {
    const answers: ((tags: string[]) => void)[] = []
    const page = site({ tagsForRequest: () => new Promise((resolve) => answers.push(resolve)) })
    for (let i = 0; i < 5; i++) void page.visit(`http://x/${i}`)
    await settle()
    const purging = page.handler.revalidateTag('posts')
    await settle()
    expect(answers).toHaveLength(5)
    for (const answer of answers) answer([])
    expect(await purging).toEqual({ dropped: 0 })
  })
})

describe('a store that fails', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  /** A purge arrives while `/p` is being written; `delete` fails the given number of times. */
  async function purgeDuringWrite(failures: number) {
    const { store, entries, landing } = remoteStore()
    store.delete = async (key) => {
      if (failures-- > 0) throw new Error('store is down')
      entries.delete(key)
    }
    const page = site({ store })
    const visitor = page.visit()
    await settle()
    await page.finish(0)
    const purging = page.handler.revalidateNow('/p')
    landing[0]?.()

    return { entries, visitor, purging }
  }

  it('one failed delete of an overtaken write: the purge deletes the page itself', async () => {
    const { entries, visitor, purging } = await purgeDuringWrite(1)
    await purging
    expect([...entries.keys()]).toEqual([])
    expect(await visitor).toBe('v0 MISS')
  })

  it('a page it cannot delete rejects the purge, and the visitor still gets the page', async () => {
    const { visitor, purging } = await purgeDuringWrite(Number.POSITIVE_INFINITY)
    await expect(purging).rejects.toThrow('store is down')
    expect(await visitor).toBe('v0 MISS')
  })

  /** A purge by tag failed to delete `/p`, which was being written and has no tags in the store. */
  async function undeletedPage() {
    const { store, entries, landing } = remoteStore()
    const state = { down: true, deletes: 0 }
    Object.assign(store, {
      setTags: () => {},
      keysByTag: () => [],
      delete: async (key: string) => {
        if (state.down) throw new Error('store is down')
        state.deletes++
        entries.delete(key)
      },
    } satisfies Partial<ISRStore>)
    const page = site({ store, ...tagged })
    void page.visit()
    await settle()
    await page.finish(0)
    page.state.version = 1
    const purging = page.handler.revalidateTag('posts')
    landing.shift()?.()
    await expect(purging).rejects.toThrow('store is down')
    expect(entries.get('/p')?.html).toBe('v0')
    state.down = false

    return { page, entries, landing, state }
  }

  it.each(Object.entries(PURGES))('a page a purge could not delete is gone after the next one: %s', async (_name, purge) => {
    const { page, entries } = await undeletedPage()
    await purge(page.handler)
    expect([...entries.keys()]).toEqual([])
    void page.visit()
    await settle()
    expect(page.renders).toHaveLength(2)
  })

  it('the next purge counts it, whatever its own key is, and the one after that does not try again', async () => {
    const byTag = await undeletedPage()
    expect(await byTag.page.handler.revalidateTag('posts')).toEqual({ dropped: 1 })
    expect(await byTag.page.handler.revalidateTag('posts')).toEqual({ dropped: 0 })

    const { page, entries, state } = await undeletedPage()
    expect(await page.handler.revalidateNow('/other')).toEqual({ dropped: false })
    expect([...entries.keys()]).toEqual([])
    entries.set('/p', { html: 'written by another instance', headers: {}, timestamp: Date.now() })
    await page.handler.revalidateNow('/other')
    expect(state.deletes).toBe(1)
    expect([...entries.keys()]).toEqual(['/p'])
  })

  it('a purge that fails again keeps it', async () => {
    const { page, entries, state } = await undeletedPage()
    state.down = true
    expect(await page.handler.revalidateNow('/other')).toEqual({ dropped: false })
    await expect(page.handler.revalidateTag('posts')).rejects.toThrow('store is down')
    expect([...entries.keys()]).toEqual(['/p'])
    state.down = false
    await page.handler.revalidateNow('/other')
    expect([...entries.keys()]).toEqual([])
  })

  it('a page it can never delete does not stop the others, nor a purge of another page', async () => {
    const page0: ISRCacheEntry = { html: 'v0', headers: {}, timestamp: Date.now() }
    const keys = ['/first', '/locked', ...Array.from({ length: 40 }, (_, index) => `/${index}`)]
    const entries = new Map(keys.map((key) => [key, page0]))
    let withTag = keys
    const page = site({
      store: {
        get: async (key) => entries.get(key),
        set: (key, entry) => void entries.set(key, entry),
        delete: async (key) => {
          if (key === '/locked') throw new Error('locked')
          entries.delete(key)
        },
        setTags: () => {},
        keysByTag: () => withTag,
      },
    })
    await expect(page.handler.revalidateTag('posts')).rejects.toThrow('locked')
    expect([...entries.keys()]).toEqual(['/locked'])

    // The log says that the locked page is still there, not the caller's result.
    entries.set('/first', page0)
    expect(vi.mocked(console.error)).not.toHaveBeenCalled()
    expect(await page.handler.revalidateNow('/first')).toEqual({ dropped: true })
    const logged = [[expect.stringContaining('cannot delete 1 page(s) of earlier purges'), new Error('locked')]]
    expect(vi.mocked(console.error).mock.calls).toEqual(logged)
    await expect(page.handler.revalidateNow('/locked')).rejects.toThrow('locked')
    expect(vi.mocked(console.error).mock.calls).toEqual(logged)
    // No page of the tag is left, but the locked one may have had it.
    withTag = []
    await expect(page.handler.revalidateTag('posts')).rejects.toThrow('locked')
  })

  it('deletes a few pages at a time, each once', async () => {
    const keys = Array.from({ length: 100 }, (_, index) => `/${index}`)
    const deleted: string[] = []
    let running = 0
    let most = 0
    const page = site({
      store: {
        get: () => ({ html: 'v0', headers: {}, timestamp: 0 }),
        set: () => {},
        delete: async (key) => {
          most = Math.max(most, ++running)
          await new Promise((resolve) => setImmediate(resolve))
          running--
          deleted.push(key)
        },
        setTags: () => {},
        keysByTag: () => keys,
      },
    })
    expect(await page.handler.revalidateTag('posts')).toEqual({ dropped: 100 })
    expect([...deleted].sort()).toEqual([...keys].sort())
    expect(most).toBe(16)
  })

  it('a later render that replaces it is not purged', async () => {
    const { page, landing } = await undeletedPage()
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now + 61_000)
    expect(await page.visit()).toBe('v0 STALE')
    await page.finish(1)
    landing.shift()?.()
    await settle()
    await page.handler.revalidateNow('/other')
    expect(await page.visit()).toBe('v1 HIT')
  })

  it('a failed purge by tag still covers the renders in progress', async () => {
    const entries = new Map<string, ISRCacheEntry>([['/old', { html: 'v0', headers: {}, timestamp: Date.now() }]])
    const store: ISRStore = {
      get: (key) => entries.get(key),
      set: (key, entry) => void entries.set(key, entry),
      delete: async () => {
        throw new Error('store is down')
      },
      setTags: () => {},
      keysByTag: () => ['/old'],
    }
    const page = site({ store, ...tagged })
    void page.visit()
    await settle()
    await expect(page.handler.revalidateTag('posts')).rejects.toThrow('store is down')
    await page.finish(0)
    expect([...entries.keys()]).toEqual(['/old'])
  })

  it('remembers 10,000 pages, forgets the oldest first, and says so once', async () => {
    const keys = Array.from({ length: 10_001 }, (_, index) => `/${index}`)
    // Only these: a purge of a page also asks for the other spelling of its address.
    const held = new Set([...keys, '/other'])
    let withTag = keys.slice(0, 9_999)
    const logged = () => vi.mocked(console.error).mock.calls.filter(([text]) => String(text).includes('10000 pages')).length
    const tried: string[] = []
    const state = { down: true }
    const page = site({
      store: {
        get: (key) => (held.has(key) ? { html: 'v0', headers: {}, timestamp: 0 } : undefined),
        set: () => {},
        delete: async (key) => {
          if (state.down) throw new Error('store is down')
          tried.push(key)
        },
        setTags: () => {},
        keysByTag: () => withTag,
      },
    })
    await expect(page.handler.revalidateTag('posts')).rejects.toThrow('store is down')
    expect(logged()).toBe(0)
    withTag = keys
    await expect(page.handler.revalidateTag('posts')).rejects.toThrow('store is down')
    await expect(page.handler.revalidateNow('/10000')).rejects.toThrow('store is down')
    expect(logged()).toBe(1)
    state.down = false
    await page.handler.revalidateNow('/other')
    expect([...tried].sort()).toEqual(['/other', ...keys.slice(1)].sort())
  })

  it('a page it cannot save is served, to every visitor who waited for it, and the failure is logged', async () => {
    const store = {
      ...createMemoryStore(),
      set: async () => {
        throw new Error('store is down')
      },
    }
    const page = site({ store })
    const visitors = Promise.all([page.visit(), page.visit()])
    await settle()
    await page.finish(0)
    expect(await visitors).toEqual(['v0 MISS', 'v0 MISS'])
    expect(page.renders).toHaveLength(1)
    expect(vi.mocked(console.error).mock.calls).toEqual([
      ['[Pyreon ISR] The store failed while saving /p; the page is not cached:', expect.any(Error)],
    ])
    expect(_isrRendersInProgress(page.handler)).toBe(0)
  })
})

describe('a custom store without `delete`', () => {
  it('keeps the entry it has, and never gets the page of an overtaken render', async () => {
    const { store, entries, landing } = remoteStore({ withDelete: false })
    const page = site({ store })
    const first = page.visit()
    await settle()
    await page.finish(0)
    landing[0]?.()
    await first
    expect(await page.handler.revalidateNow('/p')).toEqual({ dropped: false, problem: expect.stringContaining('no `delete`') })
    // Nothing is stored here, so there is no problem.
    expect(await page.handler.revalidateNow('/none')).toEqual({ dropped: false })
    expect(await page.visit()).toBe('v0 HIT')

    const other = page.visit('http://x/other')
    await settle()
    await page.handler.revalidateNow('/other')
    await page.finish(1)
    expect(await other).toBe('v0 MISS')
    expect([...entries.keys()]).toEqual(['/p'])
  })
})

describe('the revalidation timeout', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    // Only the timeout's own timer: a render that is meant to finish in time
    // must not run into it on a busy machine. `settle` needs `setImmediate`.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })

  it('covers the response body, and a body that ends later is not stored', async () => {
    const page = await staleWithRevalidation({ revalidateTimeoutMs: 20 })
    page.renders[1]?.head()
    vi.advanceTimersByTime(40)
    await settle()

    // The key is free again: the next stale hit starts another render.
    page.state.version = 1
    expect(await page.visit()).toBe('v0 STALE')
    await settle()
    expect(page.renders).toHaveLength(3)
    await page.finish(2)
    page.renders[1]?.body()
    await settle()
    expect(await page.visit()).toBe('v1 HIT')
  })

  it('a first render that outlives it does not replace a later page', async () => {
    const page = site({ revalidateTimeoutMs: 20 })
    const slow = page.visit()
    await settle()
    vi.advanceTimersByTime(40)
    await settle()

    page.state.version = 1
    const later = page.visit()
    await settle()
    await page.finish(1)
    expect(await later).toBe('v1 MISS')
    await page.finish(0)
    expect(await slow).toBe('v0 MISS')
    expect(await page.visit()).toBe('v1 HIT')
  })

  it('with `expireOnTimeout`, does not drop a page stored after a purge', async () => {
    const page = await staleWithRevalidation({ revalidateTimeoutMs: 60, expireOnTimeout: true })
    page.state.version = 1
    await page.handler.revalidateNow('/p')
    const next = page.visit()
    await settle()
    await page.finish(2)
    expect(await next).toBe('v1 MISS')

    vi.advanceTimersByTime(80)
    await settle()
    expect(await page.visit()).toBe('v1 HIT')
  })
})

describe('every order of a request, a render, a store write and a purge', () => {
  interface World {
    steps: Record<string, () => boolean>
    fault: () => string | null
  }

  /** A stale page v0 in the store; the purge publishes v1. */
  function world(remote: boolean, purge: (handler: ISRHandler) => Promise<unknown>): World {
    const { store: slow, entries, landing } = remoteStore()
    const store: ISRStore = remote ? slow : { ...slow, set: (key, entry) => void entries.set(key, entry) }
    const page = site({ store: { ...store, setTags: () => {}, keysByTag: () => [...entries.keys()] }, ...tagged })
    const answers: { version: number; atLeast: number }[] = []
    const phase: ('head' | 'body' | 'done')[] = []
    let visits = 0
    let purging = false
    let purged = 0
    entries.set('/p', { html: 'v0', headers: {}, timestamp: Date.now() - 61_000 })

    const advance = (index: number, from: 'head' | 'body', to: 'body' | 'done') => () => {
      const render = page.renders[index]
      if (!render || (phase[index] ?? 'head') !== from) return false
      phase[index] = to
      render[from]()

      return true
    }

    return {
      steps: {
        visit: () => {
          if (visits++ >= 3) return false
          const atLeast = purged
          void page.visit().then((text) => answers.push({ version: Number(text[1]), atLeast }))

          return true
        },
        head0: advance(0, 'head', 'body'),
        body0: advance(0, 'body', 'done'),
        head1: advance(1, 'head', 'body'),
        body1: advance(1, 'body', 'done'),
        land: () => {
          landing.shift()?.()

          return remote
        },
        purge: () => {
          if (purging) return false
          purging = true
          page.state.version = 1
          void purge(page.handler).then(() => (purged = 1))

          return true
        },
      },
      fault: () => {
        if (purged && entries.get('/p')?.html === 'v0') return 'the purged page is in the store'

        return answers.some((answer) => answer.version < answer.atLeast) ? 'a visitor after the purge got the page from before it' : null
      },
    }
  }

  /** Replay every sequence of up to `depth` steps; the first faulty one, or `null`. */
  async function explore(make: () => World, depth: number): Promise<{ fault: string | null; runs: number }> {
    let runs = 0

    const walk = async (path: string[]): Promise<string | null> => {
      for (const name of Object.keys(make().steps)) {
        const { steps, fault } = make()
        let possible = true
        for (const step of [...path, name]) {
          possible = steps[step]?.() === true
          await settle()
        }
        if (!possible) continue
        runs++

        const next = [...path, name]
        const found = fault() ?? (next.length < depth ? await walk(next) : null)
        if (found) return found.includes(' > ') ? found : `${next.join(' > ')}: ${found}`
      }

      return null
    }

    return { fault: await walk([]), runs }
  }

  it.each(
    Object.entries(PURGES).flatMap(([name, purge]) => [
      [name, 'an in-process', false, purge] as const,
      [name, 'a remote', true, purge] as const,
    ]),
  )('%s with %s store', { timeout: 60_000 }, async (_name, _kind, remote, purge) => {
    const { fault, runs } = await explore(() => world(remote, purge), 5)

    expect(fault).toBeNull()
    expect(runs).toBeGreaterThan(50)
  })
})
