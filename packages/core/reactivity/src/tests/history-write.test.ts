import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const g = globalThis as { history?: unknown; location?: { href: string }; addEventListener?: unknown; removeEventListener?: unknown }

const saved = {
  history: g.history,
  location: g.location,
  addEventListener: g.addEventListener,
  removeEventListener: g.removeEventListener,
}

const href = 'https://app.example/a?x=1'

/** A history that moves the address, until `answer` says otherwise. */
let answer: 'accept' | 'throw' | 'drop' = 'accept'
let calls = 0
let events = new EventTarget()

const write = (_state: unknown, _title: string, url: string) => {
  calls++
  if (answer === 'throw') throw Object.assign(new Error('more than 100 times per 10 seconds'), { name: 'SecurityError' })
  if (answer === 'accept') g.location = new URL(url, g.location!.href)
}

beforeEach(() => {
  answer = 'accept'
  calls = 0
  events = new EventTarget()
  g.addEventListener = events.addEventListener.bind(events)
  g.removeEventListener = events.removeEventListener.bind(events)
  g.location = new URL(href)
  g.history = { pushState: write, replaceState: write }
})

afterEach(() => {
  for (const key of ['history', 'location', 'addEventListener', 'removeEventListener'] as const) {
    if (saved[key] === undefined) delete g[key]
    else (g as Record<string, unknown>)[key] = saved[key]
  }
  vi.restoreAllMocks()
  vi.resetModules()
})

const load = () => import('../history-write')

describe('_writeHistory', () => {
  it('writes, and says so', async () => {
    const warn = vi.spyOn(console, 'warn')
    const { _writeHistory, _isRefused, _location } = await load()
    _writeHistory('pushState', null, '/b')
    expect(_isRefused()).toBe(false)
    expect(_location().pathname).toBe('/b')
    // The same address again is not a refusal.
    _writeHistory('replaceState', { a: 1 }, '/b')
    expect(_isRefused()).toBe(false)
    expect(warn).not.toHaveBeenCalled()
    expect(_location().pathname).toBe('/b')
  })

  it.each(['throw', 'drop'] as const)('refused (%s): it says so, warns once, and the address the app is at is known', async (how) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { _writeHistory, _isRefused, _location } = await load()
    answer = how
    _writeHistory('replaceState', null, '/b?x=2#h')
    _writeHistory('replaceState', null, '/b?x=3#h')
    expect(_isRefused()).toBe(true)
    expect(calls).toBe(2)
    expect(warn).toHaveBeenCalledTimes(1)
    // One text: next to a second argument the console would read a `%` in the address as a place to fill.
    expect(warn.mock.calls[0]).toEqual([expect.stringContaining('refused to write "/b?x=2#h" to the history')])
    expect(warn.mock.calls[0]![0].endsWith(how === 'throw' ? 'Reported once. SecurityError: more than 100 times per 10 seconds' : 'Reported once.')).toBe(true)
    expect(g.location!.href).toBe(href)
    const { pathname, search, hash } = _location()
    expect(pathname + search + hash).toBe('/b?x=3#h')
    answer = 'accept'
    _writeHistory('replaceState', null, '/c')
    expect(_isRefused()).toBe(false)
    expect(_location().pathname).toBe('/c')
  })

  it('an address that somebody else writes counts, also the one a write of ours started from', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { _writeHistory, _location } = await load()
    _writeHistory('pushState', null, '/b')
    g.location = new URL(href)
    expect(_location().pathname).toBe('/a')
    answer = 'throw'
    _writeHistory('pushState', null, '/b')
    answer = 'accept'
    _writeHistory('pushState', null, '/c')
    g.location = new URL(href)
    expect(_location().pathname).toBe('/a')
  })

  it('Back after a refused write: the browser’s address counts again', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { _writeHistory, _location } = await load()
    answer = 'throw'
    _writeHistory('pushState', null, '/b')
    g.location = new URL('https://app.example/before')
    expect(_location().pathname).toBe('/before')
  })

  it('Back to an entry with the same address: the refused write is over', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { _onPopstate, _writeHistory, _isRefused, _location } = await load()
    const seen: string[] = []
    const read = () => seen.push(_location().search)
    // Added before anything was refused, and the only ones: the history write adds none.
    const stop = _onPopstate(read)
    answer = 'throw'
    for (const x of [2, 3]) {
      _writeHistory('replaceState', null, `/a?x=${x}`)
      expect(_location().search).toBe(`?x=${x}`)
      events.dispatchEvent(new Event('popstate'))
      expect(_location().search).toBe('?x=1')
      expect(_isRefused()).toBe(false)
    }
    expect(seen).toEqual(['?x=1', '?x=1'])
    stop()
    events.dispatchEvent(new Event('popstate'))
    expect(seen).toHaveLength(2)
  })

  it('any other error is the caller’s bug and is thrown', async () => {
    const { _writeHistory } = await load()
    g.history = {
      pushState: () => {
        throw Object.assign(new Error('cannot be cloned'), { name: 'DataCloneError' })
      },
    }
    expect(() => _writeHistory('pushState', null, '/b')).toThrow('cannot be cloned')
  })
})
