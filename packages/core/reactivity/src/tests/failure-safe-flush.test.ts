/**
 * A throw does not end the flush. A render binding, a `_bind`, a raw
 * `subscribe()` listener or a callback the write runs in place can throw out of
 * the core (effects report their own errors). Before, that throw left the
 * flush: everything queued after it was dropped and the graph was left
 * inconsistent (some subscribers updated, some not). Now the error is held,
 * the rest of the flush runs, and when the outermost batch window closes the
 * FIRST error is rethrown to the writer and any later one goes to the error
 * handler, each exactly once. A frozen listener (it cannot carry its queue
 * flag) is the same: it throws once and the write still reaches the rest.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { _bind, effect, onCleanup, renderEffect, setErrorHandler } from '../effect'
import { batch, isBatching } from '../batch'
import { signal } from '../signal'

const handled: string[] = []

afterEach(() => {
  setErrorHandler(() => {})
  handled.length = 0
})

const collect = () => setErrorHandler((e) => handled.push((e as Error).message))

describe('a throw does not end the flush', () => {
  it('a binding that throws mid-flush: the work queued after it still runs, the error reaches the writer once', () => {
    collect()
    const s = signal(0)
    renderEffect(() => {
      if (s() === 1) throw new Error('binding')
    })
    const seen: number[] = []
    effect(() => {
      seen.push(s())
    })
    expect(() => s.set(1)).toThrow('binding')
    expect(seen).toEqual([0, 1])
    expect(handled).toEqual([])
  })

  it('a second throw in the same flush goes to the error handler; the first is rethrown', () => {
    collect()
    const s = signal(0)
    renderEffect(() => {
      if (s() === 1) throw new Error('first')
    })
    _bind(() => {
      if (s() === 1) throw new Error('second')
    })
    let after = 0
    effect(() => {
      s()
      after++
    })
    expect(() => s.set(1)).toThrow('first')
    expect(handled).toEqual(['second'])
    expect(after).toBe(2)
  })

  it('a throwing raw listener does not stop the subscribers after it', () => {
    const s = signal(0)
    const got: string[] = []
    s.subscribe(() => {
      throw new Error('listener')
    })
    s.subscribe(() => got.push('l2'))
    effect(() => {
      if (s() > 0) got.push('effect')
    })
    expect(() => s.set(1)).toThrow('listener')
    expect(got).toEqual(['l2', 'effect'])
  })

  it('a callback run in place by an unbatched write that throws: what it queued still runs, then the error is rethrown', () => {
    const s = signal(0)
    const t = signal(0)
    let tRuns = 0
    effect(() => {
      t()
      tRuns++
    })
    // The sole subscriber of `s`, run in place by the write.
    renderEffect(() => {
      if (s() === 1) {
        t.set(1)
        throw new Error('in place')
      }
    })
    expect(() => s.set(1)).toThrow('in place')
    expect(tRuns).toBe(2)
  })

  it('a frozen listener throws out of the write and leaves nothing queued: later writes work', () => {
    // (It cannot take its queue flag, so the write throws before queueing it;
    // subscribers after it in that write are not reached, as before.)
    const s = signal(0)
    s.subscribe(Object.freeze(() => {}))
    s.subscribe(() => {})
    expect(() => s.set(1)).toThrow(TypeError)
    expect(isBatching()).toBe(false)
    const t = signal(0)
    let runs = 0
    effect(() => {
      t()
      runs++
    })
    t.set(1)
    expect(runs).toBe(2)
    // A listener shared by two signals still runs once per batch afterwards.
    const a = signal(0)
    const b = signal(0)
    let shared = 0
    const fn = () => shared++
    a.subscribe(fn)
    b.subscribe(fn)
    batch(() => {
      a.set(1)
      b.set(1)
    })
    expect(shared).toBe(1)
  })

  it('a batch body that throws: its error leaves, and what it queued before the throw still flushed', () => {
    const s = signal(0)
    const seen: number[] = []
    effect(() => {
      seen.push(s())
    })
    expect(() =>
      batch(() => {
        s.set(1)
        throw new Error('body')
      }),
    ).toThrow('body')
    expect(seen).toEqual([0, 1])
    expect(isBatching()).toBe(false)
  })

  it('effects keep reporting their own errors to the handler at once, as before', () => {
    collect()
    const s = signal(0)
    effect(() => {
      if (s() === 1) throw new Error('effect')
    })
    effect(() => {
      onCleanup(() => {
        if (s.peek() === 1) throw new Error('cleanup')
      })
      s()
    })
    expect(() => s.set(1)).not.toThrow()
    expect(handled).toEqual(['effect', 'cleanup'])
  })

  it('after a throwing flush nothing is left behind: the next write flushes normally', () => {
    const s = signal(0)
    renderEffect(() => {
      if (s() === 1) throw new Error('once')
    })
    expect(() => s.set(1)).toThrow('once')
    expect(isBatching()).toBe(false)
    const t = signal(0)
    const seen: number[] = []
    effect(() => {
      seen.push(t())
    })
    t.set(1)
    batch(() => t.set(2))
    expect(seen).toEqual([0, 1, 2])
    expect(() => s.set(2)).not.toThrow()
  })
})
