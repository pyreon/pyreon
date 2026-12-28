/**
 * D9: a run is never entered inside itself (#5499). A write during an effect's
 * FIRST run asks for another run; that one comes right after the first, or with
 * the batch or update that is open. Entered in the middle of the first run, two
 * runs of a list built the same rows.
 */
import { batch } from '../../batch'
import { computed } from '../../computed'
import { _bind, _effectOwned, _isAsked, _renderBind, effect, onCleanup, renderEffect, setErrorHandler } from '../../effect'
import { effectScope } from '../../scope'
import { signal } from '../../signal'

type Start = (fn: () => void) => unknown

const KINDS: [string, Start][] = [
  ['effect()', (fn) => effect(fn)],
  ['a boundary', (fn) => _effectOwned(fn)],
  ['a boundary that keeps its content', (fn) => _effectOwned(fn, true)],
  ['renderEffect()', (fn) => renderEffect(fn)],
  ['a render binding', (fn) => _renderBind(fn)],
  ['a template binding', (fn) => _bind(fn)],
]

let reported: unknown[] = []

beforeEach(() => {
  reported = []
  setErrorHandler((err) => void reported.push(err))
})

afterEach(() => {
  setErrorHandler((err) => console.error(err))
  vi.restoreAllMocks()
})

describe.each(KINDS)('D9: %s that writes what it read, during its first run', (_kind, start) => {
  /** Counts up to `last`, one write per run. */
  const counter = (last: number) => {
    const s = signal(0)
    const log: string[] = []

    return {
      s,
      log,
      fn: () => {
        const v = s()
        log.push(`start${v}`)
        if (v < last) s.set(v + 1)
        log.push(`end${v}`)
      },
    }
  }

  test('runs again after its first run, before it is handed out', () => {
    const { fn, log } = counter(1)
    start(fn)
    expect(log).toEqual(['start0', 'end0', 'start1', 'end1'])
  })

  test('writes again in the next run: one run after the other', () => {
    const { fn, log } = counter(3)
    start(fn)
    expect(log).toEqual([0, 1, 2, 3].flatMap((v) => [`start${v}`, `end${v}`]))
  })

  test('several writes in the first run ask for one run', () => {
    const [a, b] = [signal(0), signal(0)]
    const seen: string[] = []
    start(() => {
      seen.push(`${a()} ${b()}`)
      if (a.peek() === 0) {
        a.set(1)
        b.set(1)
        a.set(2)
      }
    })
    expect(seen).toEqual(['0 0', '2 1'])
  })

  test('with other readers of the signal: they run at the write, it runs after its first run', () => {
    const s = signal(0)
    const log: string[] = []
    effect(() => void log.push(`other ${s()}`))
    effect(() => void log.push(`second ${s()}`))
    log.length = 0
    start(() => {
      const v = s()
      log.push(`start${v}`)
      if (v === 0) s.set(1)
      log.push(`end${v}`)
    })
    expect(log).toEqual(['start0', 'other 1', 'second 1', 'end0', 'start1', 'end1'])
  })

  test('in a batch: with the batch', () => {
    const { fn, log } = counter(1)
    batch(() => {
      start(fn)
      log.push('batch')
    })
    expect(log).toEqual(['start0', 'end0', 'batch', 'start1', 'end1'])
  })

  test('ended before the batch is over: no second run', () => {
    const { s, fn, log } = counter(1)
    batch(() => {
      const made = start(fn) as (() => void) | { dispose(): void }
      if (typeof made === 'function') made()
      else made.dispose()
    })
    s.set(5)
    expect(log).toEqual(['start0', 'end0'])
    expect(s.debug().subscriberCount).toBe(0)
  })

  test('inside an effect that is created in a batch: with the batch, once', () => {
    const { fn, log } = counter(1)
    batch(() => {
      effect(() => {
        start(fn)
        log.push('outer')
      })
      log.push('batch')
    })
    expect(log).toEqual(['start0', 'end0', 'outer', 'batch', 'start1', 'end1'])
  })

  test('inside an effect that reads the same signal, in a batch: the outer one goes first and makes it again', () => {
    const { s, fn, log } = counter(1)
    let made: unknown
    const end = () => {
      if (typeof made === 'function') made()
      else (made as { dispose(): void } | undefined)?.dispose()
    }
    batch(() => {
      effect(() => {
        log.push(`outer${s()}`)
        end()
        made = start(fn)
      })
    })
    // The request of the first inner one ends with it: `start1` comes once.
    expect(log).toEqual(['outer0', 'start0', 'end0', 'outer1', 'start1', 'end1'])
  })

  test('with a batch of its own inside the first run', () => {
    const s = signal(0)
    const log: string[] = []
    start(() => {
      const v = s()
      log.push(`start${v}`)
      if (v === 0) batch(() => s.set(1))
      log.push(`end${v}`)
    })
    expect(log).toEqual(['start0', 'end0', 'start1', 'end1'])
  })

  test('created by another effect during an update: with that update', () => {
    const { fn, log } = counter(1)
    const go = signal(false)
    effect(() => {
      if (!go()) return
      start(fn)
      log.push('creator')
    })
    go.set(true)
    expect(log).toEqual(['start0', 'end0', 'creator', 'start1', 'end1'])
  })

  test('a computed that is read for the first time in it has the new value in the next run', () => {
    const s = signal(1)
    const evaluated: number[] = []
    const double = computed(() => {
      evaluated.push(s())

      return s() * 2
    })
    const seen: number[] = []
    start(() => {
      seen.push(double())
      if (s.peek() === 1) s.set(2)
    })
    expect(seen).toEqual([2, 4])
    expect(evaluated).toEqual([1, 2])
  })

  test('always writes: stops at the limit with the message', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const s = signal(0)
    let runs = 0
    start(() => {
      runs++
      s.set(s() + 1)
    })
    // The first run, the one it asked for (new in that flush), and 64 repeats.
    expect(runs).toBe(66)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[0]).toContain('exceeded MAX_PASSES (64)')
    // It still follows its signal.
    s.set(1000)
    expect(runs).toBeGreaterThan(66)
  })
})

describe('D9: what else can happen in the first run', () => {
  test('an effect that throws after its write runs again, and its error is told once', () => {
    const s = signal(0)
    const log: string[] = []
    effect(() => {
      const v = s()
      log.push(`start${v}`)
      if (v > 0) return
      s.set(1)
      throw new Error('first run')
    })
    expect(log).toEqual(['start0', 'start1'])
    expect(reported.map((e) => (e as Error).message)).toEqual(['first run'])
  })

  test.each([
    ['a template binding', _bind],
    ['a render binding', _renderBind],
  ])('%s that throws after its write is gone: the creator gets the error, no second run', (_name, start) => {
    const s = signal(0)
    let runs = 0
    expect(() =>
      start(() => {
        runs++
        s.set(s() + 1)
        throw new Error('first run')
      }),
    ).toThrow('first run')
    s.set(5)
    expect(runs).toBe(1)
    expect(s.debug().subscriberCount).toBe(0)
  })

  /** What each of them gives its creator to end it with. */
  const ENDED: [string, (fn: () => void) => () => void][] = [
    ['effect()', (fn) => effect(fn).dispose],
    ['a boundary', (fn) => _effectOwned(fn).dispose],
    ['a boundary that keeps its content', (fn) => _effectOwned(fn, true).dispose],
    ['renderEffect()', renderEffect],
    ['a render binding', _renderBind],
    ['a template binding', _bind],
  ]

  test.each(ENDED)('%s whose second run makes another reader throw: the handler gets the error, the creator the disposer', (_name, start) => {
    const [step, user] = [signal(0), signal<string | null>('Ann')]
    const seen: number[] = []
    const read = _bind(() => void user()!.length)
    const end = start(() => {
      seen.push(step())
      if (step() === 0) step.set(1)
      else user.set(null)
    })
    expect(seen).toEqual([0, 1])
    expect(reported).toHaveLength(1)
    // It is an ordinary one: it follows its signal, and it can be ended.
    step.set(2)
    expect(seen).toEqual([0, 1, 2])
    end()
    step.set(3)
    expect(seen).toEqual([0, 1, 2])
    expect(step.debug().subscriberCount).toBe(0)
    read()
  })

  test.each(ENDED.slice(0, 3))('%s whose second run throws itself: told once, and it can be ended', (_name, start) => {
    const s = signal(0)
    const end = start(() => {
      if (s() > 0) throw new Error('second run')
      s.set(1)
    })
    expect(reported.map((e) => (e as Error).message)).toEqual(['second run'])
    end()
    expect(s.debug().subscriberCount).toBe(0)
  })

  // A binding has no handler of its own. Told only to the global one, no `<ErrorBoundary>` got it.
  test.each(ENDED.slice(3))('%s whose second run throws itself is gone: the creator gets the error', (_name, start) => {
    const s = signal(0)
    let runs = 0
    const make = () =>
      start(() => {
        runs++
        if (s() > 0) throw new Error('second run')
        s.set(1)
      })
    expect(make).toThrow('second run')
    s.set(2)
    expect(runs).toBe(2)
    expect(s.debug().subscriberCount).toBe(0)
    expect(reported).toEqual([])
  })

  test.each(ENDED.slice(3))('%s whose second run throws after it made another reader throw: each error has its receiver', (_name, start) => {
    const [step, user] = [signal(0), signal<string | null>('Ann')]
    const read = _bind(() => void user()!.length)
    const make = () =>
      start(() => {
        if (step() === 0) return step.set(1)
        user.set(null)
        throw new Error('own')
      })
    expect(make).toThrow('own')
    expect(reported).toHaveLength(1)
    expect(reported[0]).toBeInstanceOf(TypeError)
    expect(step.debug().subscriberCount).toBe(0)
    read()
  })

  test.each(ENDED.slice(3))('%s that is made in the second run of another one: its own error goes to its own creator', (_name, start) => {
    const [outer, inner] = [signal(0), signal(0)]
    const log: string[] = []
    const end = start(() => {
      if (outer() === 0) return outer.set(1)
      try {
        start(() => {
          if (inner() > 0) throw new Error('inner')
          inner.set(1)
        })
      } catch (err) {
        log.push(`caught ${(err as Error).message}`)
      }
    })
    // An update is going on, so the inner second run comes with it, after its creator.
    expect(log).toEqual([])
    expect(reported.map((e) => (e as Error).message)).toEqual(['inner'])
    end()
    expect(outer.debug().subscriberCount).toBe(0)
  })

  test('_isAsked: only a write to what this run has read makes its value old', () => {
    const [s, other] = [signal(0), signal(0)]
    const seen: boolean[] = []
    const end = _renderBind(() => {
      const v = s()
      other.set(v + 1)
      seen.push(_isAsked())
      if (v === 0) s.set(1)
      seen.push(_isAsked())
    })
    expect(seen).toEqual([false, true, false, false])
    // In a batch the next run waits, and the value is just as old.
    seen.length = 0
    batch(() => {
      s.set(0)
      _renderBind(() => {
        if (s() === 0) s.set(1)
        seen.push(_isAsked())
      })
    })
    expect(seen[0]).toBe(true)
    expect(seen.at(-1)).toBe(false)
    end()
    expect(_isAsked()).toBe(false)
  })

  test('an effect still follows its signal when the error handler throws in its first run', () => {
    const s = signal(0)
    const seen: number[] = []
    setErrorHandler((err) => {
      throw err
    })
    expect(() =>
      effect(() => {
        seen.push(s())
        if (s() === 0) throw new Error('first run')
      }),
    ).toThrow('first run')
    s.set(1)
    s.set(2)
    expect(seen).toEqual([0, 1, 2])
  })

  test('an effect whose scope stops in its first run does not run again', () => {
    const s = signal(0)
    const scope = effectScope()
    let runs = 0
    scope.runInScope(() =>
      effect(() => {
        runs++
        s.set(s() + 1)
        scope.dispose()
      }),
    )
    s.set(50)
    expect(runs).toBe(1)
    expect(s.debug().subscriberCount).toBe(0)
  })

  test('the cleanup of the first run comes before the next run', () => {
    const s = signal(0)
    const log: string[] = []
    effect(() => {
      const v = s()
      log.push(`run${v}`)
      onCleanup(() => log.push(`cleanup${v}`))
      if (v === 0) s.set(1)

      return () => log.push(`returned${v}`)
    })
    expect(log).toEqual(['run0', 'cleanup0', 'returned0', 'run1'])
  })

  test('an inner effect that writes what the outer one read: the outer one is entered after its first run', () => {
    const s = signal(0)
    const log: string[] = []
    effect(() => {
      const v = s()
      log.push(`outer start${v}`)
      effect(() => {
        log.push(`inner${v}`)
        if (v === 0) s.set(1)
      })
      log.push(`outer end${v}`)
    })
    expect(log).toEqual(['outer start0', 'inner0', 'outer end0', 'outer start1', 'inner1', 'outer end1'])
  })
})
