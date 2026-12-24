import { computed } from '../computed'
import { effect, onCleanup, setErrorHandler } from '../effect'
import { effectScope } from '../scope'
import { signal } from '../signal'
import { watch } from '../watch'

// #5196 — `watch`'s callback is documented as untracked: only `source`
// subscribes the watcher. It used to run inside the watcher's effect, so every
// signal the callback read became a dependency and re-fired it with the source
// unchanged.
describe('watch — the callback runs untracked (#5196)', () => {
  afterEach(() => setErrorHandler(() => {}))

  test('a signal read in the callback does not re-fire it (the issue repro)', () => {
    const src = signal(0)
    const other = signal('a')
    const calls: [number, number | undefined][] = []
    watch(
      () => src(),
      (next, prev) => {
        calls.push([next, prev])
        other()
      },
    )
    src.set(1)
    other.set('b')
    other.set('c')
    expect(calls).toEqual([[1, 0]])
    src.set(2)
    expect(calls).toEqual([
      [1, 0],
      [2, 1],
    ])
  })

  test('with `immediate`, the first call is untracked too', () => {
    const src = signal(0)
    const other = signal(0)
    let calls = 0
    watch(
      () => src(),
      () => {
        calls++
        other()
      },
      { immediate: true },
    )
    expect(calls).toBe(1)
    other.set(1)
    expect(calls).toBe(1)
    src.set(1)
    expect(calls).toBe(2)
  })

  test('a computed read in the callback does not subscribe the watcher', () => {
    const src = signal(0)
    const base = signal(1)
    const doubled = computed(() => base() * 2)
    let calls = 0
    watch(
      () => src(),
      () => {
        calls++
        doubled()
      },
      { immediate: true },
    )
    base.set(2)
    expect(calls).toBe(1)
  })

  test('the returned cleanup and onCleanup still run before the next call and on stop', () => {
    const src = signal(0)
    const other = signal(0)
    const log: string[] = []
    const stop = watch(
      () => src(),
      (v) => {
        other()
        onCleanup(() => log.push(`onCleanup-${v}`))
        return () => log.push(`returned-${v}`)
      },
      { immediate: true },
    )
    other.set(1)
    expect(log).toEqual([])
    src.set(1)
    expect(log).toEqual(['onCleanup-0', 'returned-0'])
    stop()
    expect(log).toEqual(['onCleanup-0', 'returned-0', 'onCleanup-1', 'returned-1'])
  })

  test('an effect the callback creates stays live and is disposed before the next call and on stop', () => {
    const src = signal(0)
    const inner = signal(0)
    const seen: string[] = []
    const stop = watch(
      () => src(),
      (v) => {
        effect(() => {
          seen.push(`${v}:${inner()}`)
        })
      },
      { immediate: true },
    )
    expect(seen).toEqual(['0:0'])
    // The nested effect tracks its own reads; the watcher does not.
    inner.set(1)
    expect(seen).toEqual(['0:0', '0:1'])
    // The next change disposes the previous run's effect and makes a new one.
    src.set(1)
    inner.set(2)
    expect(seen).toEqual(['0:0', '0:1', '1:1', '1:2'])
    stop()
    inner.set(3)
    expect(seen).toEqual(['0:0', '0:1', '1:1', '1:2'])
  })

  test('the watcher created inside a scope is disposed with it, nested effects included', () => {
    const src = signal(0)
    const inner = signal(0)
    let runs = 0
    const scope = effectScope()
    scope.runInScope(() => {
      watch(
        () => src(),
        () => {
          effect(() => {
            inner()
            runs++
          })
        },
        { immediate: true },
      )
    })
    expect(runs).toBe(1)
    scope.dispose()
    inner.set(1)
    src.set(1)
    expect(runs).toBe(1)
  })

  test('a throwing callback restores the tracking frame of the code around it', () => {
    const errors: unknown[] = []
    setErrorHandler((e) => errors.push(e))
    const after = signal(0)
    let outerRuns = 0
    // The outer effect reads `after` once the watcher's immediate call has
    // thrown, so a tracking frame left suspended by the throw would lose that
    // subscription.
    const outer = effect(() => {
      outerRuns++
      watch(
        () => 0,
        () => {
          throw new Error('boom')
        },
        { immediate: true },
      )
      after()
    })
    expect(errors).toHaveLength(1)
    after.set(1)
    expect(outerRuns).toBe(2)
    outer.dispose()
  })

  test('a throwing callback still advances the previous value and stays subscribed', () => {
    const errors: unknown[] = []
    setErrorHandler((e) => errors.push(e))
    const src = signal(0)
    const calls: [number, number | undefined][] = []
    watch(
      () => src(),
      (next, prev) => {
        calls.push([next, prev])
        if (next < 2) throw new Error(`boom ${next}`)
      },
      { immediate: true },
    )
    src.set(1)
    src.set(2)
    expect(calls).toEqual([
      [0, undefined],
      [1, 0],
      [2, 1],
    ])
    expect(errors).toHaveLength(2)
  })

  test('a callback that writes its own source reports the right previous value on re-entry', () => {
    const v = signal(20)
    const calls: [number, number | undefined][] = []
    watch(
      v,
      (next, prev) => {
        calls.push([next, prev])
        if (next > 10) v.set(10)
      },
      { immediate: true },
    )
    v.set(5)
    expect(calls).toEqual([
      [20, undefined],
      [10, 20],
      [5, 10],
    ])
  })
})
