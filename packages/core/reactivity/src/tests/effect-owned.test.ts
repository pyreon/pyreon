/**
 * `_effectOwned` — the `effect()` a runtime-dom structural boundary (a reactive
 * range, a keyed list) is built on. Its disposer is RETURNED to an owning
 * cleanup, so like `_bind` / `_renderBind` it does not also register with the
 * ambient `EffectScope`; an owner frame owns it on an error path. Inside a
 * `<For>` row that registration was the only thing that made the row keep an
 * `EffectScope` (plus its array and a stop closure) for every conditional cell.
 *
 * Bisect-verified: building `_effectOwned` as a plain `effect()` (scope
 * registration back, no owner-frame record) fails the first spec with
 * `expected false to be true` and the owner-frame spec with `expected 1 to be
 * +0`; the onUpdate and inner-effect specs stay green, because they pin what
 * it must KEEP doing.
 */
import { effect, effectScope, getCurrentScope, onCleanup, setCurrentScope, setErrorHandler, signal } from '../index'
import { _abortOwnerFrame, _closeOwnerFrame, _effectOwned, _openOwnerFrame } from '../internal'

const subs = (s: { debug(): { subscriberCount: number } }) => s.debug().subscriberCount

describe('_effectOwned', () => {
  test('does not register with the ambient scope; its own dispose releases it', () => {
    const x = signal(0)
    const scope = effectScope()
    const prev = getCurrentScope()
    setCurrentScope(scope)
    let runs = 0
    let e: { dispose(): void }
    try {
      e = _effectOwned(() => {
        x()
        runs++
      })
    } finally {
      setCurrentScope(prev)
    }
    expect(scope._isEmpty()).toBe(true)
    x.set(1)
    expect(runs).toBe(2)
    e!.dispose()
    expect(subs(x)).toBe(0)
  })

  test('re-runs notify the creating scope (onUpdate) exactly as effect() does', async () => {
    const x = signal(0)
    const scope = effectScope()
    let updates = 0
    scope.addUpdateHook(() => updates++)
    const prev = getCurrentScope()
    setCurrentScope(scope)
    let e: { dispose(): void }
    try {
      e = _effectOwned(() => {
        x()
      })
    } finally {
      setCurrentScope(prev)
    }
    x.set(1)
    await Promise.resolve()
    expect(updates).toBe(1)
    e!.dispose()
  })

  test('an aborted owner frame disposes it; a closed one leaves it to its owner', () => {
    const x = signal(0)
    const aborted = _openOwnerFrame()
    _effectOwned(() => {
      x()
    })
    expect(subs(x)).toBe(1)
    _abortOwnerFrame(aborted)
    expect(subs(x)).toBe(0)

    const closed = _openOwnerFrame()
    const e = _effectOwned(() => {
      x()
    })
    _closeOwnerFrame(closed)
    expect(subs(x)).toBe(1)
    e.dispose()
    expect(subs(x)).toBe(0)
  })

  test('an enclosing effect run still collects it as an inner effect', () => {
    const outer = signal(0)
    const x = signal(0)
    let inner = 0
    const e = effect(() => {
      outer()
      _effectOwned(() => {
        x()
        inner++
      })
    })
    expect(subs(x)).toBe(1)
    // The outer re-run disposes the previous inner effect before creating a new one.
    outer.set(1)
    expect(subs(x)).toBe(1)
    x.set(1)
    expect(inner).toBe(3)
    e.dispose()
    expect(subs(x)).toBe(0)
  })
})

describe('_effectOwned that keeps what its runs registered', () => {
  /** A boundary that builds content when its answer changes and keeps it otherwise. */
  function boundary() {
    const answer = signal(0)
    const inside = signal(0)
    const log: string[] = []
    let built = -1
    let fail = false
    const e = _effectOwned(() => {
      const now = Math.floor(answer() / 10)
      if (now === built) return
      if (built !== -1) log.push(`held ${e.dispose(true)}`)
      built = now
      effect(() => {
        log.push(`${now} saw ${inside()}`)
      })
      onCleanup(() => log.push(`${now} closed`))
      if (fail) throw new Error('boom')
    }, true)
    const step = (write: () => void) => {
      log.length = 0
      write()

      return log.slice()
    }

    return { answer, inside, e, step, failNext: (v: boolean) => (fail = v) }
  }

  test('a run that keeps the content does not end what it registered; dispose(true) does, dispose() does', () => {
    const { answer, inside, e, step } = boundary()
    expect(step(() => answer.set(1)), 'kept').toEqual([])
    expect(step(() => inside.set(1))).toEqual(['0 saw 1'])
    expect(step(() => answer.set(10)), 'new content').toEqual(['0 closed', 'held true', '1 saw 1'])
    expect(step(() => inside.set(2))).toEqual(['1 saw 2'])
    expect(step(() => answer.set(11)), 'still subscribed').toEqual([])
    expect(step(() => e.dispose())).toEqual(['1 closed'])
    expect(step(() => inside.set(3))).toEqual([])
    expect([subs(answer), subs(inside)]).toEqual([0, 0])
  })

  test('dispose(true) says whether there was anything, and leaves the effect alive', () => {
    const s = signal(0)
    let runs = 0
    const e = _effectOwned(() => {
      s()
      runs++
    }, true)
    expect(e.dispose(true)).toBe(false)
    s.set(1)
    expect(runs).toBe(2)
    e.dispose()
    s.set(2)
    expect(runs).toBe(2)
  })

  test('only this kind of effect has that form: a `true` passed along ends any other', () => {
    const s = signal(0)
    let runs = 0
    const run = () => {
      s()
      runs++
    }
    // `saved.then(e.dispose)`, `watch(done, e.dispose)`: the value comes along.
    for (const e of [effect(run), _effectOwned(run)]) (e.dispose as (value: unknown) => void)(true)
    s.set(1)
    expect([runs, subs(s)]).toEqual([2, 0])
  })

  test('a run that throws ends what it had registered', () => {
    const errors: unknown[] = []
    setErrorHandler((err) => errors.push(err))
    try {
      const { answer, inside, e, step, failNext } = boundary()
      failNext(true)
      expect(step(() => answer.set(10))).toEqual(['0 closed', 'held true', '1 saw 0', '1 closed'])
      expect(errors).toHaveLength(1)
      expect(step(() => inside.set(1))).toEqual([])
      failNext(false)
      expect(step(() => answer.set(20)), 'it goes on').toEqual(['held false', '2 saw 1'])
      e.dispose()
      expect([subs(answer), subs(inside)]).toEqual([0, 0])
    } finally {
      setErrorHandler((err) => console.error('[pyreon] Unhandled effect error:', err))
    }
  })

  test('disposed while it runs: what the rest of the run registers ends too', () => {
    const s = signal(0)
    const inside = signal(0)
    const e = _effectOwned(() => {
      if (s() === 0) return
      e.dispose()
      effect(() => {
        inside()
      })
    }, true)
    s.set(1)
    expect([subs(s), subs(inside)]).toEqual([0, 0])
  })

  test('it does not register with the ambient scope', () => {
    const scope = effectScope()
    const prev = getCurrentScope()
    setCurrentScope(scope)
    try {
      _effectOwned(() => {}, true).dispose()
    } finally {
      setCurrentScope(prev)
    }
    expect(scope._isEmpty()).toBe(true)
  })
})

test('a cleanup that writes what its own effect reads does not run the disposed effect again', () => {
  const s = signal(0)
  let runs = 0
  const e = effect(() => {
    s()
    runs++
    onCleanup(() => s.set(s.peek() + 1))
  })
  e.dispose()
  expect(runs).toBe(1)
  expect(s.peek()).toBe(1)
  expect(subs(s)).toBe(0)
})

describe('a cleanup that disposes its own effect', () => {
  for (const kind of ['onCleanup', 'a returned cleanup', 'an inner effect'] as const) {
    test(`${kind}: runs once, and nothing is reported`, () => {
      const errors: unknown[] = []
      setErrorHandler((err) => errors.push(err))
      const s = signal(0)
      let closed = 0
      try {
        const close = () => {
          closed++
          e.dispose()
        }
        const e = effect(() => {
          s()
          if (kind === 'a returned cleanup') return close
          if (kind === 'onCleanup') onCleanup(close)
          else effect(() => onCleanup(close))
        })
        e.dispose()
      } finally {
        setErrorHandler((err) => console.error('[pyreon] Unhandled effect error:', err))
      }
      expect(closed).toBe(1)
      expect(errors).toEqual([])
      expect(subs(s)).toBe(0)
    })

    test(`${kind}: on a re-run it is the end, the body does not run again`, () => {
      const s = signal(0)
      let runs = 0
      const e = effect(() => {
        s()
        runs++
        const close = () => e.dispose()
        if (kind === 'a returned cleanup') return close
        if (kind === 'onCleanup') onCleanup(close)
        else effect(() => onCleanup(close))
      })
      s.set(1)
      s.set(2)
      expect(runs).toBe(1)
      expect(subs(s)).toBe(0)
    })
  }
})
