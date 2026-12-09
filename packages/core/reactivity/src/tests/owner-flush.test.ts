/**
 * The flush's ownership rule and its failure safety (review 2 of #4715).
 *
 * - Ownership, not depth: a watcher waits only for a queued watcher in its
 *   OWN owner chain. Many owned children that each write a signal one
 *   unrelated top-level reader reads: the reader runs once after them, as on
 *   the pre-graph core (an earlier "shallower first" rule ran it after every
 *   child, opened a pass per child and hit MAX_PASSES, dropping children).
 * - A throw from the flush that closes a new effect's or binding's first-run
 *   window does not orphan it.
 * - A queued function that cannot take the queue flag (frozen) leaves the
 *   queue clean: the next program behaves as in a fresh process.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { batch, effect, effectScope, renderEffect, signal, untrack } from '../index'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('many owned writers, one unrelated reader', () => {
  for (const N of [10, 40, 200]) {
    for (const kind of ['effect', 'render'] as const) {
      it(`${N} ${kind} children: every child re-runs once, the reader runs once more, no pass limit`, () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})
        const theme = signal(0)
        const total = signal(0)
        const childRuns = Array.from({ length: N }, () => 0)
        // A boundary mounts N children untracked, as runtime-dom does.
        const boundary = effect(() => {
          untrack(() => {
            for (let i = 0; i < N; i++) {
              const body = (): void => {
                theme()
                childRuns[i]!++
                total.update((n) => n + 1)
              }
              if (kind === 'effect') effect(body)
              else renderEffect(body)
            }
          })
        })
        let readerRuns = 0
        const reader = effect(() => {
          total()
          readerRuns++
        })
        theme.set(1)
        expect(childRuns.every((n) => n === 2)).toBe(true)
        expect(readerRuns).toBe(2)
        expect(total.peek()).toBe(2 * N)
        expect(warn).not.toHaveBeenCalled()
        expect(error).not.toHaveBeenCalled()
        boundary.dispose()
        reader.dispose()
      })
    }
  }

  it('two levels of owners: the reader still runs once, every grandchild once', () => {
    const theme = signal(0)
    const total = signal(0)
    let grandRuns = 0
    const root = effect(() => {
      untrack(() => {
        for (let i = 0; i < 20; i++) {
          effect(() => {
            untrack(() => {
              for (let j = 0; j < 5; j++) {
                effect(() => {
                  theme()
                  grandRuns++
                  total.update((n) => n + 1)
                })
              }
            })
          })
        }
      })
    })
    let readerRuns = 0
    effect(() => {
      total()
      readerRuns++
    })
    grandRuns = 0
    theme.set(1)
    expect(grandRuns).toBe(100)
    expect(readerRuns).toBe(2)
    root.dispose()
  })

  it('unrelated watchers keep their order; an owner queued later still runs before its child', () => {
    const s = signal(0)
    const order: string[] = []
    effect(() => {
      s()
      order.push('a')
    })
    let childMade = false
    const owner = effect(() => {
      if (s() > 1) return
      untrack(() => {
        if (childMade) return
        childMade = true
        effect(() => {
          s()
          order.push('child')
        })
      })
    })
    effect(() => {
      s()
      order.push('b')
    })
    order.length = 0
    s.set(1)
    // `a`, then the owner (it subscribed before `b`), then `b`; the child was
    // linked to `s` before `b` and after the owner.
    expect(order).toEqual(['a', 'child', 'b'])
    owner.dispose()
  })
})

describe('a queued owner does not jump ahead of unrelated watchers', () => {
  // The owned child waits for its owner; the owner does NOT move up to the
  // child's place. A watcher queued between them still runs before the owner,
  // as on the pre-graph core. (Pulling the owner up broke @pyreon/calendar:
  // its focus-follow effect ran after the grid re-rendered, saw focus already
  // gone, and did not refocus.)
  it('order: unrelated, owner, then the child', () => {
    const x = signal(0)
    const u = signal(0)
    const o = signal(0)
    const order: string[] = []
    const owner = effect(() => {
      o()
      order.push('owner')
      untrack(() => {
        effect(() => {
          x()
          order.push('child')
        })
      })
    })
    const unrelated = effect(() => {
      u()
      order.push('unrelated')
    })
    order.length = 0
    batch(() => {
      x.set(1)
      u.set(1)
      o.set(1)
    })
    // The owner's re-run makes a new child (it runs inside that run); the old
    // one (created in `untrack`, so the re-run does not dispose it) runs after
    // the owner.
    expect(order).toEqual(['unrelated', 'owner', 'child', 'child'])
    owner.dispose()
    unrelated.dispose()
  })
})

describe('a throw from the window that closes a first run does not orphan the watcher', () => {
  for (const kind of ['effect', 'renderEffect'] as const) {
    it(`${kind}: scope.stop() disposes it`, () => {
      const s = signal(0)
      const x = signal(0)
      // A listener that throws once the new watcher's first run writes `s`.
      const off = s.subscribe(() => {
        if (s.peek() === 1) throw new Error('listener threw')
      })
      // A second listener so the write is queued, not run inline.
      const off2 = s.subscribe(() => {})
      let runs = 0
      const scope = effectScope()
      let threw = false
      try {
        scope.runInScope(() => {
          const body = (): void => {
            x()
            runs++
            if (s.peek() === 0) s.set(1)
          }
          if (kind === 'effect') effect(body)
          else renderEffect(body)
        })
      } catch {
        threw = true
      }
      expect(threw).toBe(true)
      scope.stop()
      runs = 0
      x.set(1)
      x.set(2)
      expect(runs).toBe(0)
      off()
      off2()
    })
  }
})

describe('a queued function that cannot take the queue flag', () => {
  it('throws once and leaves the queue clean for the next program', () => {
    const s = signal(0)
    s.subscribe(Object.freeze(() => {}))
    s.subscribe(() => {})
    expect(() => s.set(3)).toThrow()
    // Canary: an ordinary program behaves as in a fresh process.
    const x = signal(0)
    const seen: number[] = []
    const e = effect(() => {
      seen.push(x())
    })
    x.set(7)
    batch(() => x.set(8))
    expect(seen).toEqual([0, 7, 8])
    e.dispose()
  })
})
