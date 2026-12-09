/**
 * A run that re-reads a source after a flipped branch keeps ONE edge per
 * source. The previous run read something else at the cursor (an unconfirmed
 * tail is left), so `link` cannot use the "nothing unconfirmed is left" shortcut;
 * it must still notice that the source's newest edge from this subscriber sits
 * at or before the cursor. Without that every repeated read inserted another
 * edge, all dropped again when the run completed: the js-reactivity-benchmark
 * kairo "unstable" case (`head() % 2 ? double() : inverse()` twenty times per
 * run) ran 3x slower than the pre-graph core, mostly in GC.
 */
import { describe, expect, it } from 'vitest'
import { computed, effect, signal } from '../index'
import { depCount } from './graph-internals'

describe('repeated reads after a branch flip', () => {
  it('hold one edge per source while the run is in progress', () => {
    const head = signal(0)
    const double = computed(() => head() * 2)
    const inverse = computed(() => -head())
    let peak = 0
    const current = computed((): number => {
      let r = 0
      for (let i = 0; i < 20; i++) {
        r += head() % 2 ? double() : inverse()
        peak = Math.max(peak, depCount(current))
      }

      return r
    })
    const seen: number[] = []
    const fx = effect(() => {
      seen.push(current())
    })

    for (let v = 1; v <= 4; v++) {
      peak = 0
      head.set(v)
      // A constant, whatever the loop count: head, the branch read now, the
      // other branch's unconfirmed edge, and at most one more edge to head
      // (the branch's computed linked to head after this run did, so head's
      // newest edge is not this run's). 42 before the fix: one per read.
      expect(peak).toBeLessThanOrEqual(5)
      expect(depCount(current)).toBeLessThanOrEqual(3)
    }
    expect(seen).toEqual([0, 40, -40, 120, -80])
    fx.dispose()
  })
})
