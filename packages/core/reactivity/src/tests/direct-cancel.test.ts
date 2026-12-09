/**
 * A direct-tier entry (a `subscribe()` listener, a `direct()` updater such as
 * a compiled `_bindText`) that was queued by a write and then removed earlier
 * in the same flush does not run: its owner (a boundary removing its node)
 * disposed it, and running it would write into what is already gone. A later
 * notification from a source it is still registered on runs it as usual.
 * Found by the ownership fuzz's direct-tier axis (WRITE_AFTER_DISPOSE).
 *
 * The cancel is per (source, function): only the source that queued the
 * entry cancels it by removing it. An entry another source also queued, or
 * one added back before its turn, still runs (review 2 of #4715: a shared
 * listener and a store `patch()` lost a change).
 */
import { describe, expect, it } from 'vitest'
import { batch, effect, signal } from '../index'
import { _resumeSubscriber, _suspendSubscriber } from '../internal'

describe('a queued direct-tier entry removed mid-flush is cancelled', () => {
  for (const channel of ['subscribe', 'direct'] as const) {
    it(`${channel}: a removed entry stays removed and a re-subscribed one runs`, () => {
      const s = signal(0)
      const seen: number[] = []
      const fn = (): void => {
        seen.push(s.peek())
      }
      let off = s[channel](fn)
      const other = signal(0)
      effect(() => {
        if (other() === 1) off()
      })
      batch(() => {
        other.set(1)
        s.set(1)
      })
      off = s[channel](fn)
      s.set(2)
      expect(seen.at(-1)).toBe(2)
      off()
    })
  }

  for (const channel of ['subscribe', 'direct'] as const) {
    it(`${channel}: an entry queued by a write and removed by an earlier queue entry in the same flush does not run`, () => {
      const s = signal(0)
      const writes: number[] = []
      const trigger = signal(0)
      let offEntry: () => void = () => {}
      // A listener on `trigger` is queued first and removes the entry.
      trigger.subscribe(() => offEntry())
      offEntry = s[channel](() => writes.push(s.peek()))
      batch(() => {
        trigger.set(1)
        s.set(1)
      })
      expect(writes).toEqual([])
    })
  }

  it('a shared listener removed from ANOTHER source still runs for the one that changed', () => {
    const a = signal(0)
    const b = signal(0)
    const calls: string[] = []
    const fn = (): void => {
      calls.push(`a=${a.peek()}`)
    }
    const offA = a.subscribe(fn)
    const offB = b.subscribe(fn)
    // Two other listeners force the queue (a sole listener runs inline).
    const offA2 = a.subscribe(() => {})
    batch(() => {
      a.set(1)
      offB()
    })
    expect(calls).toEqual(['a=1'])
    offA()
    offA2()
  })

  it('an entry queued by two sources runs when one of them removes it', () => {
    const a = signal(0)
    const b = signal(0)
    const calls: number[] = []
    const fn = (): void => {
      calls.push(a.peek() + b.peek())
    }
    a.subscribe(fn)
    const offB = b.subscribe(fn)
    a.subscribe(() => {})
    batch(() => {
      a.set(1)
      b.set(1)
      offB()
    })
    expect(calls).toEqual([2])
  })

  it('suspended and resumed in the same batch (store patch): the queued change still arrives', () => {
    const s = signal(0)
    const seen: number[] = []
    const fn = (): void => {
      seen.push(s.peek())
    }
    s.subscribe(fn)
    s.subscribe(() => {})
    batch(() => {
      s.set(3)
      _suspendSubscriber(s, fn)
      _resumeSubscriber(s, fn)
    })
    expect(seen).toEqual([3])
  })
})

