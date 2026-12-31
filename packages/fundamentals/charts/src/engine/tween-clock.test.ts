import { describe, expect, it } from 'vitest'
import { followPointer, isFollowing, tweenClock } from './canvas-web'

describe('tweenClock', () => {
  it('counts from its first frame, to 1', () => {
    const clock = tweenClock()
    clock.start(false)
    expect([1000, 1050, 1100, 1400].map((now) => clock.at(now, 100))).toEqual([0, 0.5, 1, 1])
  })

  it('waits for the delay', () => {
    const clock = tweenClock()
    clock.start(false)
    expect([1000, 1040, 1100, 1150].map((now) => clock.at(now, 100, 50))).toEqual([0, 0, 0.5, 1])
  })

  it('takes over from a running transition at its last frame', () => {
    const clock = tweenClock()
    clock.start(false)
    clock.at(1000, 100)
    clock.at(1040, 100)
    clock.start(true)
    expect(clock.at(1050, 100)).toBeCloseTo(0.1)
  })

  it('a change in every frame moves a step in every frame', () => {
    const clock = tweenClock()
    clock.start(false)
    clock.at(1000, 100)
    for (let now = 1010; now < 3000; now += 10) {
      clock.start(true)
      expect(clock.at(now, 100)).toBeCloseTo(0.1)
    }
  })

  it('a change in every frame does not start the delay again', () => {
    const clock = tweenClock()
    clock.start(false)
    const seen: number[] = []
    for (let now = 1000; now < 1080; now += 10) {
      seen.push(clock.at(now, 100, 50))
      clock.start(true)
    }
    expect(seen.map((t) => Math.round(t * 10))).toEqual([0, 0, 0, 0, 0, 0, 1, 1])
  })

  it('two changes before the first frame start one transition', () => {
    const clock = tweenClock()
    clock.start(false)
    clock.at(500, 100)
    clock.at(600, 100)
    clock.start(false)
    clock.start(true)
    expect(clock.at(2000, 100)).toBe(0)
    expect(clock.at(2050, 100)).toBe(0.5)
  })
})

describe('followPointer', () => {
  it('holds until the event is over', async () => {
    expect(isFollowing()).toBe(false)
    followPointer()
    expect(isFollowing()).toBe(true)
    await Promise.resolve()
    expect(isFollowing()).toBe(false)
  })
})
