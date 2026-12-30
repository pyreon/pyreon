import { _b, _placeOf, type QueuedEffect } from '../internal'
import { effectScope, renderEffect, signal } from '../index'

describe('_placeOf()', () => {
  it('a run that throws instead of answering has no place, and the updates go on', () => {
    const count = signal(0)
    const seen: number[] = []
    const stop = renderEffect(() => void seen.push(count()))
    const broken = (() => {
      _b.q = [null, effectScope()]
      throw new Error('asked')
    }) as unknown as QueuedEffect

    expect(_placeOf(broken)).toEqual([])
    expect([_b.l, _b.q]).toEqual([null, null])
    count.set(1)
    expect(seen).toEqual([0, 1])
    stop()
  })
})
