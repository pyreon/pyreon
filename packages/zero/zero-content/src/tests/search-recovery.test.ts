/**
 * Search over a connection that fails, is slow, or answers after the reader
 * has moved on: `useSearch` and `<Search>` mounted for real, against a small
 * server the test switches on and off.
 */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  _cachedIndexCountForTesting,
  _resetSearchForTesting,
  loadSearchIndex,
  Search,
  type SearchProps,
  useSearch,
  type UseSearchOptions,
  type UseSearchResult,
} from '../search/search-runtime'

const CATALOG = '/search-index.json'
const CHUNK = '/search-index-docs.json'

const json = (body: unknown): Response => new Response(JSON.stringify(body))

/** A site with one page per word. `down` holds the URLs that fail, `asked` every request. */
function site(...words: string[]) {
  const down = new Set<string>()
  const asked: string[] = []
  let gate: Promise<void> = Promise.resolve()

  return {
    down,
    asked,
    /** Hold every answer until the returned function is called. */
    hold(): () => void {
      let open!: () => void
      gate = new Promise((resolve) => {
        open = resolve
      })

      return open
    },
    fetch: (async (url: string) => {
      asked.push(url)
      await gate
      if (down.has(url)) throw new TypeError('Failed to fetch')
      if (!url.includes('docs')) return json({ collections: [{ name: 'docs', url: url.replace('index', 'index-docs') }] })

      return json({ docs: words.map((title) => ({ id: title, title, body: title, url: `/${title}` })) })
    }) as unknown as typeof fetch,
  }
}

const cleanups: Array<() => void> = []

/** Mount a component that calls `useSearch`, and hand its state to the test. */
function mountSearch(options: UseSearchOptions): { state: UseSearchResult; unmount: () => void } {
  let state!: UseSearchResult
  const Probe = () => {
    state = useSearch({ debounceMs: 1, ...options })

    return null
  }
  const root = document.createElement('div')
  const unmount = mount(h(Probe, null), root)
  cleanups.push(unmount)

  return { state, unmount }
}

function mountBox(props: SearchProps): { root: HTMLElement; type: (text: string) => void } {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const unmount = mount(h(Search, { debounceMs: 1, ...props }), root)
  cleanups.push(() => {
    unmount()
    root.remove()
  })
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, ctrlKey: true }))

  return {
    root,
    type(text) {
      const input = root.querySelector<HTMLInputElement>('.pyreon-search__input')!
      input.value = text
      input.dispatchEvent(new Event('input', { bubbles: true }))
    },
  }
}

const titles = (state: UseSearchResult): unknown[] => state.results().map((r) => r.title)

const status = (state: UseSearchResult, expected: string) =>
  vi.waitFor(() => expect(state.status()).toBe(expected))

/** Long enough for the debounce, the load and every callback behind it. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 30))

const unhandled: unknown[] = []

const onUnhandled = (reason: unknown): void => {
  unhandled.push(reason)
}

beforeEach(() => {
  _resetSearchForTesting()
  unhandled.length = 0
  process.on('unhandledRejection', onUnhandled)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) cleanup()
  await settle()
  process.off('unhandledRejection', onUnhandled)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  _resetSearchForTesting()
  if (unhandled.length > 0) throw new Error(`A failed load that nobody handled: ${unhandled.join(', ')}`)
})

describe('useSearch — a load that fails once', () => {
  it.each([
    ['the catalog', CATALOG],
    ['an index file', CHUNK],
  ])('says so when %s fails, and the next search loads again', async (_, failing) => {
    const server = site('alpha')
    server.down.add(failing)
    const { state } = mountSearch(server)

    state.query.set('alp')
    await status(state, 'error')
    expect(titles(state)).toEqual([])
    expect(console.error).toHaveBeenCalledTimes(1)

    server.down.clear()
    state.query.set('alpha')
    await status(state, 'ready')
    expect(titles(state)).toEqual(['alpha'])
    expect(server.asked.filter((url) => url === CATALOG)).toHaveLength(2)
  })

  it('searches the same text again when it is typed again', async () => {
    const server = site('alpha')
    server.down.add(CATALOG)
    const { state } = mountSearch({ ...server, debounceMs: 5 })
    state.query.set('alpha')
    await status(state, 'error')

    server.down.clear()
    state.query.set('alphab')
    state.query.set('alpha')
    await status(state, 'ready')
    expect(titles(state)).toEqual(['alpha'])
  })

  it('searches the text in the field again on the next opening', async () => {
    const server = site('alpha')
    server.down.add(CATALOG)
    const { state } = mountSearch(server)
    state.toggle()
    state.query.set('alpha')
    await status(state, 'error')

    server.down.clear()
    state.close()
    state.toggle()
    await status(state, 'ready')
    expect(titles(state)).toEqual(['alpha'])
  })

  it('stays idle when only the load on opening fails, and the next opening loads again', async () => {
    const server = site('alpha')
    server.down.add(CATALOG)
    const { state } = mountSearch(server)
    state.toggle()
    await settle()
    expect(state.status()).toBe('idle')
    expect(server.asked).toEqual([CATALOG])

    server.down.clear()
    state.close()
    state.toggle()
    await settle()
    expect(server.asked).toEqual([CATALOG, CATALOG, CHUNK])
    state.query.set('alpha')
    await status(state, 'ready')
    expect(server.asked, 'the opening loaded it for the search').toHaveLength(3)
  })
})

describe('useSearch — an answer that comes too late', () => {
  it('leaves a field alone that was cleared while the index loaded', async () => {
    const server = site('alpha')
    const release = server.hold()
    const { state } = mountSearch(server)
    state.query.set('alpha')
    await status(state, 'searching')

    state.query.set('')
    expect(state.status(), 'a cleared field does not wait for the debounce').toBe('idle')
    release()
    await settle()
    expect(state.status()).toBe('idle')
    expect(titles(state)).toEqual([])
  })

  it.each([
    ['arrives', false],
    ['fails', true],
  ])('writes nothing when the index %s after the component is gone', async (_, fails) => {
    const server = site('alpha')
    const release = server.hold()
    if (fails) server.down.add(CATALOG)
    const { state, unmount } = mountSearch(server)
    state.query.set('alpha')
    await status(state, 'searching')

    unmount()
    release()
    await settle()
    expect(state.status()).toBe('searching')
    expect(titles(state)).toEqual([])
    expect(console.error).not.toHaveBeenCalled()
  })
})

describe('useSearch — two components at the same time', () => {
  it('share one request, one failure and the load after it', async () => {
    const server = site('alpha', 'beta')
    server.down.add(CATALOG)
    const release = server.hold()
    const a = mountSearch(server).state
    const b = mountSearch(server).state
    a.query.set('alpha')
    b.query.set('beta')
    await Promise.all([status(a, 'searching'), status(b, 'searching')])
    release()
    await Promise.all([status(a, 'error'), status(b, 'error')])
    expect(server.asked).toEqual([CATALOG])

    server.down.clear()
    a.query.set('alp')
    b.query.set('bet')
    await Promise.all([status(a, 'ready'), status(b, 'ready')])
    expect(titles(a)).toEqual(['alpha'])
    expect(titles(b)).toEqual(['beta'])
    expect(server.asked).toEqual([CATALOG, CATALOG, CHUNK])
  })

  it('keep the shared index for the one that stays', async () => {
    const server = site('alpha')
    const leaves = mountSearch(server)
    const stays = mountSearch(server).state
    leaves.state.query.set('alpha')
    await status(leaves.state, 'ready')

    leaves.unmount()
    stays.query.set('alpha')
    await status(stays, 'ready')
    expect(titles(stays)).toEqual(['alpha'])
    expect(server.asked).toEqual([CATALOG, CHUNK])
  })

  it('keep one index each for two catalogs, without loading them in turns', async () => {
    const server = site('alpha')
    const other = site('other')
    const fetchFn = ((url: string) =>
      (url.startsWith('/v2/') ? other : server).fetch(url)) as unknown as typeof fetch
    const a = mountSearch({ fetch: fetchFn }).state
    const b = mountSearch({ fetch: fetchFn, catalogUrl: '/v2/search-index.json' }).state
    for (const text of ['al', 'alp', 'alpha']) {
      a.query.set(text)
      b.query.set(text === 'alpha' ? 'other' : `oth${text}`)
      await settle()
    }
    expect(titles(a)).toEqual(['alpha'])
    expect(titles(b)).toEqual(['other'])
    expect(server.asked).toHaveLength(2)
    expect(other.asked).toHaveLength(2)
  })

  it('get the answer of their own fetch for one catalog', async () => {
    const [one, two] = [site('alpha one'), site('alpha two')]
    const a = mountSearch(one).state
    const b = mountSearch(two).state
    a.query.set('alpha')
    b.query.set('alpha')
    await Promise.all([status(a, 'ready'), status(b, 'ready')])
    expect(titles(a)).toEqual(['alpha one'])
    expect(titles(b)).toEqual(['alpha two'])
  })
})

describe('the index cache', () => {
  it('shares one load between parallel calls', async () => {
    const server = site('alpha')
    const [a, b] = await Promise.all([
      loadSearchIndex(CATALOG, { fetch: server.fetch }),
      loadSearchIndex(CATALOG, { fetch: server.fetch }),
    ])
    expect(a).toBe(b)
    expect(server.asked).toEqual([CATALOG, CHUNK])
  })

  it('rejects for every caller of a failed load', async () => {
    const server = site('alpha')
    server.down.add(CATALOG)
    const calls = [loadSearchIndex(CATALOG, { fetch: server.fetch }), loadSearchIndex(CATALOG, { fetch: server.fetch })]
    const settled = await Promise.allSettled(calls)
    expect(settled.map((s) => s.status)).toEqual(['rejected', 'rejected'])
    expect(server.asked).toEqual([CATALOG])
  })

  it('does not grow with searches that come and go beside one that stays', async () => {
    const stays = site('alpha')
    const { state } = mountSearch(stays)
    state.query.set('alpha')
    await status(state, 'ready')
    for (let i = 0; i < 5; i++) {
      const visitor = mountSearch(site('beta'))
      visitor.state.query.set('beta')
      await status(visitor.state, 'ready')
      visitor.unmount()
    }
    expect(_cachedIndexCountForTesting()).toBe(1)
    for (let i = 0; i < 5; i++) await loadSearchIndex(`/v${i}/search-index.json`, { fetch: site('beta').fetch })
    expect(_cachedIndexCountForTesting(), 'the one that stays and the latest direct load').toBe(2)
  })
})

describe('<Search> — a load that fails once', () => {
  const message = (root: HTMLElement) => root.querySelector('output.pyreon-search__empty')?.textContent

  it('shows a message, and results after the next search', async () => {
    const server = site('alpha')
    vi.stubGlobal('fetch', server.fetch)
    server.down.add(CATALOG)
    const { root, type } = mountBox({})
    type('alp')
    await vi.waitFor(() => expect(message(root)).toBe('Search could not load. Please try again.'))

    server.down.clear()
    type('alpha')
    await vi.waitFor(() => expect(root.querySelectorAll('.pyreon-search__result')).toHaveLength(1))
    expect(message(root)).toBeUndefined()
  })

  it('takes the message from errorText', async () => {
    const server = site('alpha')
    vi.stubGlobal('fetch', server.fetch)
    server.down.add(CATALOG)
    const { root, type } = mountBox({ errorText: (q) => `Suche nach ${q} nicht möglich` })
    type('alpha')
    await vi.waitFor(() => expect(message(root)).toBe('Suche nach alpha nicht möglich'))
  })
})
