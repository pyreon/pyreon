/**
 * A direct-tier entry (a `subscribe()` listener, a `direct()` updater such as
 * a compiled `_bindText`) that was queued by a write and then removed earlier
 * in the same flush does not run: its owner (a boundary removing its node)
 * disposed it, and running it would write into what is already gone. A later
 * notification from a source it is still registered on runs it as usual.
 * Found by the ownership fuzz's direct-tier axis (WRITE_AFTER_DISPOSE).
 */
import { describe, expect, it } from 'vitest'
import { batch, effect, signal } from '../index'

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
})
