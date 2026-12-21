/**
 * Work started from inside another run must not link its reads to that run.
 *
 * Places the core runs user code that is not the current run's own body —
 * an effect's teardown, the error handler, a computed's untracked `_v` read —
 * run it with no tracking frame. Before, each of these ran with the frame of
 * whatever run was active, so the reads landed on that run as dependencies it
 * never made: an unrelated write then re-ran it (a structural boundary would
 * remount). Two cases pin behaviour that was already right (a static `_bind`
 * re-settling itself, an effect's own error handler).
 */
import { afterEach, describe, expect, it } from 'vitest'
import { _bind } from '../effect'
import { computed, effect, effectScope, onCleanup, setErrorHandler, signal } from '../index'

afterEach(() => {
  setErrorHandler(() => {})
})

describe('no tracking-frame leak into the enclosing run', () => {
  it('a static `_bind` whose first run writes its own source re-settles without linking to the enclosing effect', () => {
    const s = signal(0)
    const other = signal(0)
    let outer = 0
    effect(() => {
      outer++
      other()
      _bind(() => {
        s()
        if (s.peek() === 0) s.set(1)
      })
    })
    s.set(5)
    expect(outer).toBe(1)
  })

  it("an effect disposed from inside another effect's run tears down without linking its cleanup's reads to that run", () => {
    const r = signal(0)
    const go = signal(0)
    const inner = effect(() => {
      onCleanup(() => {
        r()
      })
    })
    let outer = 0
    effect(() => {
      outer++
      if (go() === 1) inner.dispose()
    })
    go.set(1)
    expect(outer).toBe(2)
    r.set(1)
    expect(outer).toBe(2)
  })

  it("an effect's error handler runs with no frame: its reads do not become the failed effect's dependencies", () => {
    const h = signal(0)
    setErrorHandler(() => {
      h()
    })
    let runs = 0
    effect(() => {
      runs++
      throw new Error('boom')
    })
    expect(runs).toBe(1)
    h.set(1)
    expect(runs).toBe(1)
  })

  it("a computed's error handler runs with no frame: its reads do not become the reader's dependencies", () => {
    const h = signal(0)
    setErrorHandler(() => {
      h()
    })
    const c = computed((): number => {
      throw new Error('boom')
    })
    let runs = 0
    effect(() => {
      runs++
      c()
    })
    expect(runs).toBe(1)
    h.set(1)
    expect(runs).toBe(1)
  })

  it("a scope stopped from inside an effect's run reports a throwing disposer with no frame", () => {
    const h = signal(0)
    setErrorHandler(() => {
      h()
    })
    const go = signal(0)
    const scope = effectScope()
    scope.add(() => {
      throw new Error('disposer throws')
    })
    let runs = 0
    effect(() => {
      runs++
      if (go() === 1) scope.stop()
    })
    go.set(1)
    expect(runs).toBe(2)
    h.set(1)
    expect(runs).toBe(2)
  })

  it("a computed's `_v` read refreshes it without linking it to the run that reads `_v`", () => {
    const a = signal(0)
    const c = computed(() => a() + 1)
    c()
    a.set(1)
    let runs = 0
    effect(() => {
      runs++
      void c._v
    })
    a.set(2)
    expect(runs).toBe(1)
  })
})
