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

  it('treats a request whose tags cannot be read as untagged', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const page = site({
      tagsForRequest: () => {
        throw new Error('no tags')
      },
    })
    const visit = page.visit()
    await settle()
    expect(await page.handler.revalidateTag('posts')).toEqual({ dropped: 0 })
    await page.finish(0)
    await visit
    expect(await page.visit()).toBe('v0 HIT')
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('tagsForRequest threw'), expect.any(Error))
  })
})

describe('the revalidation timeout', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('covers the response body, and a body that ends later is not stored', async () => {
    const page = await staleWithRevalidation({ revalidateTimeoutMs: 20 })
    page.renders[1]?.head()
    await new Promise((resolve) => setTimeout(resolve, 40))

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
    await new Promise((resolve) => setTimeout(resolve, 40))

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

    await new Promise((resolve) => setTimeout(resolve, 80))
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
