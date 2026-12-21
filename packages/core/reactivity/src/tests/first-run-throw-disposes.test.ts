/**
 * A render binding whose FIRST run throws is disposed. The error leaves the
 * call, so nobody ever receives its disposer: before, it stayed subscribed to
 * everything it read before the throw and re-ran on every later write as an
 * orphan. `effect()` keeps its behaviour: it reports its own error and lives on.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { _bind, _renderBind, effect, renderEffect, setErrorHandler } from '../effect'
import { effectScope } from '../scope'
import { _hasSubscribers, signal } from '../signal'

afterEach(() => setErrorHandler(() => {}))

const makers = { renderEffect, _renderBind, _bind } as const

describe('a binding whose first run throws is disposed', () => {
  for (const [name, make] of Object.entries(makers)) {
    it(`${name}: no re-run and no subscription after its first run threw`, () => {
      const s = signal(0)
      let runs = 0
      expect(() =>
        make(() => {
          runs++
          s()
          throw new Error('first run')
        }),
      ).toThrow('first run')
      s.set(1)
      expect(runs).toBe(1)
      expect(_hasSubscribers(s)).toBe(false)
    })

    it(`${name}: the same when the throw comes from a flush its first run opened (a throwing listener)`, () => {
      setErrorHandler(() => {})
      const x = signal(0)
      const s = signal(0)
      s.subscribe(() => {
        if (s.peek() === 1) throw new Error('listener')
      })
      let runs = 0
      const scope = effectScope()
      expect(() =>
        scope.runInScope(() =>
          make(() => {
            runs++
            x()
            if (s.peek() === 0) s.set(1)
          }),
        ),
      ).toThrow('listener')
      scope.stop()
      x.set(1)
      x.set(2)
      expect(runs).toBe(1)
      expect(_hasSubscribers(x)).toBe(false)
    })
  }

  it('effect(): a first run that throws is reported and the effect stays live, as before', () => {
    const errors: unknown[] = []
    setErrorHandler((e) => errors.push(e))
    const s = signal(0)
    let runs = 0
    expect(() =>
      effect(() => {
        runs++
        if (s() === 0) throw new Error('effect first run')
      }),
    ).not.toThrow()
    expect(errors).toHaveLength(1)
    s.set(1)
    expect(runs).toBe(2)
  })
})
