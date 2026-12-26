/**
 * `palette.retry()` and `palette.canRetry()` (#4976): asking the async sources that failed for the current query again,
 * through the headless palette. The component's retry button is covered in `components.test.tsx` and in Chromium.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCommands } from '../commands'
import { createPalette } from '../palette'
import type { Palette } from '../palette-types'
import type { Command, Commands } from '../types'

const cmd = (id: string, extra?: Partial<Command>): Command => ({ id, title: id, ...extra })
const ids = (p: Palette): string[] => p.results().map((r) => r.id)

const settle = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) await Promise.resolve()
}

interface Pending {
  query: string
  signal: AbortSignal
  resolve(rows: Command[]): void
  reject(error: unknown): void
}

/** A source that records every request and answers only when the test says so. */
function controlled(): { load: (query: string, signal: AbortSignal) => Promise<Command[]>; calls: Pending[]; last(): Pending } {
  const calls: Pending[] = []

  return {
    calls,
    last: () => calls.at(-1) as Pending,
    load: (query, signal) =>
      new Promise<Command[]>((resolve, reject) => {
        calls.push({ query, signal, resolve, reject })
      }),
  }
}

let registry: Commands
let palettes: Palette[]

const make = (options?: Parameters<typeof createPalette>[0]): Palette => {
  const p = createPalette({ commands: registry, hotkey: false, debounceMs: 0, ...options })
  palettes.push(p)

  return p
}

beforeEach(() => {
  registry = createCommands()
  palettes = []
})

afterEach(() => {
  for (const p of palettes) p.dispose()
  registry.dispose()
  vi.useRealTimers()
})

describe('retry a page source', () => {
  it('asks the failed source again for the same query, shows loading with the error cleared, and lists the answer', async () => {
    const s = controlled()
    registry.register(cmd('users', { children: s.load }))
    const p = make()
    p.open('users')
    p.setQuery('ok')
    s.last().reject(new Error('503'))
    await settle()
    expect(p.status()).toBe('error')
    expect(p.canRetry()).toBe(true)
    expect(s.calls.map((c) => c.query)).toEqual(['', 'ok'])

    p.retry()
    expect(s.calls.map((c) => c.query)).toEqual(['', 'ok', 'ok'])
    expect(p.status()).toBe('loading')
    expect(p.error()).toBeUndefined()
    expect(p.canRetry()).toBe(false)
    expect(p.announcement()).toBe('Loading…')
    s.last().resolve([cmd('okta')])
    await settle()
    expect(p.status()).toBe('idle')
    expect(ids(p)).toEqual(['okta'])
    expect(p.activeId()).toBe('okta')
  })

  it('a retry that fails again is an error again, and can be retried again', async () => {
    const s = controlled()
    registry.register(cmd('users', { children: s.load }))
    const p = make()
    p.open('users')
    s.last().reject(new Error('first'))
    await settle()
    p.retry()
    s.last().reject(new Error('second'))
    await settle()
    expect(p.status()).toBe('error')
    expect((p.error() as Error).message).toBe('second')
    expect(ids(p)).toEqual([])
    expect(p.canRetry()).toBe(true)
    p.retry()
    s.last().resolve([cmd('third')])
    await settle()
    expect(ids(p)).toEqual(['third'])
    expect(s.calls).toHaveLength(3)
  })

  it('does nothing when nothing failed: no request while idle, none while loading, none after a success', async () => {
    const s = controlled()
    registry.register(cmd('users', { children: s.load }))
    const p = make()
    p.retry()
    expect(s.calls).toHaveLength(0)
    p.open('users')
    expect(p.canRetry()).toBe(false)
    p.retry()
    expect(s.calls).toHaveLength(1)
    expect(s.calls[0]!.signal.aborted).toBe(false)
    s.last().resolve([cmd('a')])
    await settle()
    p.retry()
    expect(s.calls).toHaveLength(1)
    expect(ids(p)).toEqual(['a'])
  })

  it('is debounce-free: a retry asks at once, even with a debounce', async () => {
    vi.useFakeTimers()
    const s = controlled()
    registry.register(cmd('users', { children: s.load }))
    const p = make({ debounceMs: 200 })
    p.open('users')
    p.setQuery('x')
    await vi.advanceTimersByTimeAsync(200)
    s.last().reject(new Error('down'))
    await vi.advanceTimersByTimeAsync(0)
    expect(p.status()).toBe('error')
    p.retry()
    expect(s.calls.map((c) => c.query)).toEqual(['', 'x', 'x'])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a new query supersedes an in-flight retry: its signal is aborted and its late answer is ignored', async () => {
    const s = controlled()
    registry.register(cmd('users', { children: s.load }))
    const p = make()
    p.open('users')
    s.last().reject(new Error('down'))
    await settle()
    p.retry()
    const retried = s.last()
    p.setQuery('new')
    expect(retried.signal.aborted).toBe(true)
    s.last().resolve([cmd('fresh')])
    await settle()
    retried.resolve([cmd('stale')])
    await settle()
    expect(ids(p)).toEqual(['fresh'])
    expect(p.status()).toBe('idle')
  })

  it('leaving the page aborts an in-flight retry; closing does too', async () => {
    const s = controlled()
    registry.register([cmd('a'), cmd('users', { children: s.load })])
    const p = make()
    p.open('users')
    s.last().reject(new Error('down'))
    await settle()
    p.retry()
    const first = s.last()
    p.back()
    expect(first.signal.aborted).toBe(true)
    expect(p.status()).toBe('idle')

    p.open('users')
    s.last().reject(new Error('down'))
    await settle()
    p.retry()
    const second = s.last()
    p.close()
    expect(second.signal.aborted).toBe(true)
  })

  it('leaving a failed page drops its error: the root is not in an error state and has nothing to retry', async () => {
    const s = controlled()
    registry.register([cmd('a'), cmd('users', { children: s.load })])
    const p = make()
    p.open('users')
    s.last().reject(new Error('down'))
    await settle()
    expect(p.status()).toBe('error')
    p.back()
    expect(p.status()).toBe('idle')
    expect(p.error()).toBeUndefined()
    expect(p.announcement()).toBe('')
    expect(p.canRetry()).toBe(false)
    p.retry()
    expect(s.calls).toHaveLength(1)
  })

  it('closing a failed page drops its error, so the palette reopens clean', async () => {
    const s = controlled()
    registry.register([cmd('a'), cmd('users', { children: s.load })])
    const p = make()
    p.open('users')
    s.last().reject(new Error('down'))
    await settle()
    p.close()
    p.retry()
    expect(s.calls).toHaveLength(1)
    p.open()
    expect(p.status()).toBe('idle')
    expect(p.announcement()).toBe('')
  })
})

describe('retry inline sources', () => {
  it('asks only the failed source again; the rows of the source that answered stay, and are not asked again', async () => {
    const good = controlled()
    const bad = controlled()
    registry.register([cmd('people', { title: 'People', inline: true, children: good.load }), cmd('orders', { title: 'Orders', inline: true, children: bad.load })])
    const p = make()
    p.open()
    p.setQuery('ac')
    good.last().resolve([cmd('p1')])
    bad.last().reject(new Error('orders down'))
    await settle()
    expect(ids(p)).toEqual(['p1'])
    expect(p.activeId()).toBe('p1')
    expect(p.status()).toBe('error')

    p.retry()
    expect(good.calls).toHaveLength(1)
    expect(bad.calls.map((c) => c.query)).toEqual(['ac', 'ac'])
    expect(p.status()).toBe('loading')
    expect(ids(p)).toEqual(['p1'])
    expect(p.activeId()).toBe('p1')
    bad.last().resolve([cmd('o1')])
    await settle()
    expect(ids(p)).toEqual(['p1', 'o1'])
    expect(p.activeId()).toBe('p1')
    expect(p.status()).toBe('idle')
  })

  it('two failed sources are both asked again, each with its own new signal', async () => {
    const one = controlled()
    const two = controlled()
    registry.register([cmd('one', { inline: true, children: one.load }), cmd('two', { inline: true, children: two.load })])
    const p = make()
    p.open()
    p.setQuery('x')
    one.last().reject(new Error('1'))
    two.last().reject(new Error('2'))
    await settle()
    p.retry()
    expect([one.calls.length, two.calls.length]).toEqual([2, 2])
    expect([one.last().signal.aborted, two.last().signal.aborted]).toEqual([false, false])
    one.last().resolve([cmd('a1')])
    expect(p.status()).toBe('loading')
    two.last().reject(new Error('2 again'))
    await settle()
    expect(ids(p)).toEqual(['a1'])
    expect(p.status()).toBe('error')
    expect(p.canRetry()).toBe(true)
    p.retry()
    expect([one.calls.length, two.calls.length]).toEqual([2, 3])
  })

  it('a retry while another source is still in flight leaves that request alone (not aborted, not asked twice)', async () => {
    const slow = controlled()
    const bad = controlled()
    registry.register([cmd('slow', { inline: true, children: slow.load }), cmd('bad', { inline: true, children: bad.load })])
    const p = make()
    p.open()
    p.setQuery('q')
    bad.last().reject(new Error('down'))
    await settle()
    expect(p.status()).toBe('error')
    p.retry()
    expect(slow.calls).toHaveLength(1)
    expect(slow.last().signal.aborted).toBe(false)
    bad.last().resolve([cmd('b')])
    slow.last().resolve([cmd('s')])
    await settle()
    expect(ids(p)).toEqual(['s', 'b'])
  })

  it('typing supersedes an in-flight inline retry: aborted, and its late answer is never listed', async () => {
    const bad = controlled()
    registry.register(cmd('bad', { inline: true, children: bad.load }))
    const p = make()
    p.open()
    p.setQuery('q')
    bad.last().reject(new Error('down'))
    await settle()
    p.retry()
    const retried = bad.last()
    p.setQuery('qr')
    expect(retried.signal.aborted).toBe(true)
    // The fresh answer first, the stale one LAST: only the ticket check keeps the stale one from overwriting it.
    bad.last().resolve([cmd('fresh')])
    await settle()
    retried.resolve([cmd('stale')])
    await settle()
    expect(ids(p)).toEqual(['fresh'])
  })

  it('a failed run on show hides a failed source: canRetry() is false and retry() does nothing until the run error goes', async () => {
    const bad = controlled()
    registry.register([cmd('acme-export', { title: 'Acme export', run: () => Promise.reject(new Error('export failed')) }), cmd('orders', { title: 'Orders', inline: true, children: bad.load })])
    const p = make()
    p.open()
    p.setQuery('ac')
    bad.last().reject(new Error('orders down'))
    await settle()
    expect(ids(p)).toEqual(['acme-export'])
    expect(p.canRetry()).toBe(true)
    await p.runActive()
    expect((p.error() as Error).message).toBe('export failed')
    // The error on show is the run's: the source's retry is not offered next to it, and not run behind it.
    expect(p.canRetry()).toBe(false)
    p.retry()
    expect(bad.calls).toHaveLength(1)
    expect((p.error() as Error).message).toBe('export failed')
    // The run error goes as it always did (a query, Back, the next run); the source's failure is then on show, retryable.
    p.setQuery('ac')
    expect((p.error() as Error).message).toBe('orders down')
    expect(p.canRetry()).toBe(true)
    p.retry()
    expect(bad.calls).toHaveLength(2)
    bad.last().resolve([cmd('o1')])
    await settle()
    expect(p.status()).toBe('idle')
    expect(ids(p)).toEqual(['acme-export', 'o1'])
  })

  it('a failed run is not something retry() re-runs: the command is not run again and canRetry is false', async () => {
    const run = vi.fn(() => Promise.reject(new Error('run failed')))
    registry.register(cmd('act', { run }))
    const p = make()
    p.open()
    await p.runActive()
    expect(p.status()).toBe('error')
    expect(p.canRetry()).toBe(false)
    p.retry()
    expect(run).toHaveBeenCalledOnce()
    expect(p.status()).toBe('error')
  })
})

describe('what a retry announces', () => {
  const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

  it('a source that fails again synchronously still passes through "Loading…", so the repeated failure is announced', async () => {
    registry.register(cmd('users', { children: () => { throw new Error('offline') } }))
    const p = make()
    p.open('users')
    expect(p.announcement()).toBe('Failed: offline')
    const heard: string[] = []
    p.retry()
    heard.push(p.announcement())
    await tick()
    heard.push(p.announcement())
    expect(heard).toEqual(['Loading…', 'Failed: offline'])
    expect(p.canRetry()).toBe(true)
  })

  it('a source that answers synchronously on retry passes through "Loading…" too, then lists its rows', async () => {
    let up = false
    registry.register(cmd('users', { children: () => (up ? [cmd('ada')] : (() => { throw new Error('offline') })()) }))
    const p = make()
    p.open('users')
    up = true
    p.retry()
    expect(p.announcement()).toBe('Loading…')
    await tick()
    expect(ids(p)).toEqual(['ada'])
    expect(p.announcement()).toBe('1 result')
  })

  it('a sync retry that is superseded before it settles is dropped, and leaves no timer behind', async () => {
    vi.useFakeTimers()
    registry.register([cmd('a'), cmd('users', { children: () => { throw new Error('offline') } })])
    const p = make()
    p.open('users')
    p.retry()
    expect(vi.getTimerCount()).toBe(1)
    p.back()
    expect(vi.getTimerCount()).toBe(0)
    expect(p.status()).toBe('idle')
  })

  it('an async failure on retry: "Failed" → "Loading…" → "Failed"', async () => {
    const s = controlled()
    registry.register(cmd('users', { children: s.load }))
    const p = make()
    p.open('users')
    s.last().reject(new Error('offline'))
    await settle()
    const heard = [p.announcement()]
    p.retry()
    heard.push(p.announcement())
    s.last().reject(new Error('offline'))
    await settle()
    heard.push(p.announcement())
    expect(heard).toEqual(['Failed: offline', 'Loading…', 'Failed: offline'])
  })

  it('a source that rejects with no reason (undefined or null) is an error that can be retried, not an empty success', async () => {
    const s = controlled()
    registry.register(cmd('users', { children: s.load }))
    const p = make()
    p.open('users')
    s.last().reject(undefined)
    await settle()
    expect(p.status()).toBe('error')
    expect((p.error() as Error).message).toContain('[Pyreon]')
    expect(p.canRetry()).toBe(true)
    p.retry()
    s.last().reject(null)
    await settle()
    expect(p.status()).toBe('error')
    expect(p.canRetry()).toBe(true)
  })
})
