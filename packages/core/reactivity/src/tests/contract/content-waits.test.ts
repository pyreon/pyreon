/**
 * Contract — content waits for its owner (C26).
 *
 * Nothing an effect created runs while that effect, or one above it, is queued.
 * The owner runs first, in the place of its first queued content; it removes the
 * content or leaves it to run next. Nothing else changes its place.
 *
 * On-screen locks: `owner-first.test.tsx` in runtime-dom. What the queue keeps
 * per owner: `../owner-first.test.ts`.
 */
import {
  _bind,
  batch,
  computed,
  effect,
  effectScope,
  renderEffect,
  runUntracked,
  setErrorHandler,
  signal,
} from '../../index'

/** A boundary that KEEPS its content while its answer is the same, as `<Show>` does; disposing it ends the content. */
function boundary(when: () => boolean, content: () => () => void): { dispose(): void } {
  let end: (() => void) | null = null
  const stop = () => {
    const last = end
    end = null
    if (last) runUntracked(last)
  }
  const e = effect(() => {
    if (when() === (end !== null)) return
    if (end === null) end = runUntracked(content)
    else stop()
  })

  return {
    dispose() {
      e.dispose()
      stop()
    },
  }
}

type Source = ReturnType<typeof signal<number>>

const readEffect = (fn: () => void) => () => {
  const e = effect(fn)

  return () => e.dispose()
}

describe('C26 — content waits for its owner', () => {
  test('a binding never sees the value its owner removes it for', () => {
    const user = signal<{ name: string } | null>({ name: 'a' })
    const has = computed(() => user() !== null)
    const seen: unknown[] = []
    const e = boundary(has, () => _bind(() => seen.push(user()?.name ?? 'BAD')))
    user.set({ name: 'b' })
    user.set(null)
    user.set({ name: 'c' })
    user.set(null)
    expect(seen).toEqual(['a', 'b', 'c'])
    e.dispose()
  })

  test('the outermost queued owner runs first: it may remove the others', () => {
    const s = signal(1)
    const log: string[] = []
    const outer = computed(() => s() > 0)
    const middle = computed(() => s() > -1)
    boundary(outer, () => {
      const m = boundary(
        () => {
          log.push(`middle ${s()}`)

          return middle()
        },
        readEffect(() => log.push(`content ${s()}`)),
      )

      return () => m.dispose()
    })
    log.length = 0
    s.set(0)
    expect(log).toEqual([])
    s.set(2)
    expect(log).toEqual(['middle 2', 'content 2'])
  })

  // An effect writes in the middle of a flush, so the computed the owner reads is
  // evaluated only after the pass; the content is queued in the pass itself.
  const THROUGH: [string, (cur: () => unknown) => () => boolean][] = [
    ['reads the computed itself', (cur) => () => cur() !== null],
    ['through a computed', (cur) => computed(() => cur() !== null)],
    ['through two computeds', (cur) => { const a = computed(() => cur()); return computed(() => a() !== null) }],
    ['through a second { equals } computed', (cur) => computed(() => cur() !== null, { equals: Object.is })],
  ]
  for (const [label, make] of THROUGH) {
    for (const writerFirst of [true, false]) {
      test(`an effect writes in the middle of a flush: the owner ${label}, ${writerFirst ? 'writer' : 'content'} first`, () => {
        const [step, id] = [signal(0), signal<number | null>(1)]
        const seen: string[] = []
        const cur = computed(() => (id() === null ? null : { n: id() }), { equals: (a, b) => a?.n === b?.n })
        const when = make(cur)
        const build = () => boundary(when, () => _bind(() => seen.push(id() === null ? 'BAD' : 'ok')))
        if (!writerFirst) build()
        effect(() => id.set(step() === 1 ? null : 1))
        if (writerFirst) build()
        // Batched: a lone write runs its only reader before the flush starts.
        batch(() => step.set(1))
        expect(seen).toEqual(['ok'])
      })
    }
  }

  test('the write comes after content of the same owner has run: the rest of it waits', () => {
    const [step, id] = [signal(0), signal<number | null>(1)]
    const has = computed(() => id() !== null)
    const seen: string[] = []
    // `peek`: the write itself must not queue the last effect again.
    boundary(has, () => {
      const inner = effect(() => {
        effect(() => void seen.push(`first ${step()} ${id.peek()}`))
        effect(() => id.set(step() === 1 ? null : 1))
        effect(() => void seen.push(`last ${step()} ${id.peek()}`))
      })

      return () => inner.dispose()
    })
    seen.length = 0
    batch(() => step.set(1))
    expect(seen).toEqual(['first 1 1'])
  })

  test('the write queues the outer owner after an owner in between was found clear', () => {
    const [step, on] = [signal(0), signal(true)]
    const seen: string[] = []
    boundary(on, () => {
      const inner = effect(() => {
        effect(() => void seen.push(`first ${step()} ${on.peek()}`))
        effect(() => on.set(step() === 0))
        effect(() => void seen.push(`last ${step()} ${on.peek()}`))
      })

      return () => inner.dispose()
    })
    seen.length = 0
    batch(() => step.set(1))
    expect(seen).toEqual(['first 1 true'])
  })

  test('an owner that waits for the next pass makes its own content wait too', () => {
    const [step, n, again] = [signal(0), signal(1), signal(0)]
    const positive = computed(() => n() > 0)
    const seen: string[] = []
    const outside = effectScope()
    let made = false
    // Books `positive`, so the outer owner is undecided and the inner one waits.
    effect(() => n.set(step() + 1))
    boundary(
      () => {
        again()

        return positive()
      },
      () => {
        const inner = boundary(
          () => {
            seen.push(`inner ${step()}`)
            if (!made) {
              made = true
              // Between the inner owner and its content: makes the outer owner
              // run in this pass after all, so that one is decided again.
              runUntracked(() => outside.runInScope(() => effect(() => again.set(step()))))
            }

            return true
          },
          readEffect(() => void seen.push(`content ${step()}`)),
        )

        return () => inner.dispose()
      },
    )
    seen.length = 0
    batch(() => step.set(1))
    expect(seen).toEqual(['inner 1', 'content 1'])
    outside.dispose()
  })

  test('an owner that ran in the place of its content runs again in the next pass, not in this one', () => {
    const [s, x, y] = [signal(0), signal(0), signal(0)]
    let runs = 0
    let made = false
    effect(() => {
      if (!made) {
        made = true
        runUntracked(() => effect(() => x.set(s())))
      }
      runs++
      s()
      x()
      y()
    })
    effect(() => y.set(x()))
    runs = 0
    batch(() => s.set(1))
    // Once for `s`, and once for `x` and `y` together.
    expect(runs).toBe(2)
  })

  test('an owner that is queued already keeps its place when a computed it reads is booked', () => {
    const [step, n] = [signal(0), signal(1)]
    const positive = computed(() => n() > 0)
    const seen: string[] = []
    effect(() => n.set(step() + 1))
    effect(() => {
      seen.push(`${step()} ${positive()}`)
      _bind(() => {})
    })
    seen.length = 0
    // `positive` is evaluated again after the pass and stays true, so nothing
    // but `step` makes the owner run.
    batch(() => step.set(1))
    expect(seen).toEqual(['1 true'])
  })

  test('everything else keeps its place: an effect after the content sees what the content did', () => {
    const s = signal(1)
    const big = computed(() => s() > 0)
    const log: string[] = []
    effect(() => void log.push(`before ${s()}`))
    boundary(big, readEffect(() => log.push(`content ${s()}`)))
    effect(() => void log.push(`after ${s()}`))
    log.length = 0
    s.set(2)
    expect(log).toEqual(['before 2', 'content 2', 'after 2'])
  })

  test('the owner runs in the place of its first content, once', () => {
    const s = signal(1)
    const log: string[] = []
    // both read `s`; the content is subscribed first, as in `_mountSlot`
    boundary(
      () => true,
      () => () => {},
    )
    let made = false
    effect(() => {
      if (!made) {
        made = true
        runUntracked(() => {
          effect(() => void log.push(`content 1: ${s()}`))
          effect(() => void log.push(`content 2: ${s()}`))
        })
      }
      log.push(`owner: ${s()}`)
    })
    effect(() => void log.push(`after: ${s()}`))
    log.length = 0
    s.set(2)
    expect(log).toEqual(['owner: 2', 'content 1: 2', 'content 2: 2', 'after: 2'])
  })

  test('data written in two halves by two effects: the content sees both', () => {
    const src = signal(1)
    const [id, items] = [signal(1), signal<Record<number, string>>({ 1: 'one' })]
    const has = computed(() => items()[id()] !== undefined)
    const seen: unknown[] = []
    effect(() => id.set(src()))
    boundary(has, () => _bind(() => seen.push(items()[id()])))
    effect(() => items.set({ [src()]: `item ${src()}` }))
    seen.length = 0
    src.set(2)
    expect(seen).not.toContain(undefined)
    expect(seen.at(-1)).toBe('item 2')
  })
})

describe('C26 — a condition that has run already is asked again', () => {
  // The computed is booked by the first write. The condition reads it, and is
  // done, before the second write books it again: it is still in the queue.
  const KINDS: [string, (fn: () => void) => () => void][] = [
    ['a binding', (fn) => _bind(fn)],
    ['an effect', (fn) => readEffect(fn)()],
    ['a renderEffect', (fn) => renderEffect(fn)],
  ]
  for (const [kind, read] of KINDS) {
    for (const how of ['set', 'batch'] as const) {
      test(`it ran between two writes: ${kind} still waits for it (${how})`, () => {
        const step = signal(0)
        const price = signal<number | null>(1)
        const priced = computed(() => price() !== null)
        const seen: unknown[] = []
        effect(() => void (step() > 0 && price.set(2)))
        const e = boundary(
          () => step() >= 0 && priced(),
          () => read(() => seen.push(price() ?? 'BAD')),
        )
        effect(() => void (step() > 0 && price.set(null)))
        if (how === 'set') step.set(1)
        else batch(() => step.set(1))
        expect(seen).toEqual([1])
        e.dispose()
      })
    }
  }
})

describe('C26 — waiting ends', () => {
  let errors: string[] = []
  let warnings: string[] = []
  beforeEach(() => {
    errors = []
    warnings = []
    setErrorHandler((err) => errors.push((err as Error).message))
    vi.spyOn(console, 'warn').mockImplementation((...args) => void warnings.push(String(args[0])))
  })
  afterEach(() => {
    setErrorHandler((err) => console.error('[pyreon] Unhandled effect error:', err))
    vi.restoreAllMocks()
  })

  for (const depth of [3, 50]) {
    test(`${depth} owners, each queued through its own computed: the leaf runs once, with the last value`, () => {
      const s = signal(0)
      const log: number[] = []
      const nest = (d: number): void => {
        if (d === 0) {
          effect(() => void log.push(s()))

          return
        }
        const c = computed(() => s() + d)
        effect(() => {
          c()
          nest(d - 1)
        })
      }
      nest(depth)
      log.length = 0
      s.set(1)
      expect(log).toEqual([1])
      expect(warnings).toEqual([])
    })
  }

  test('an owner that queues itself again: content waits for it once, and the last run has the last value', () => {
    const [s, step] = [signal(0), signal(0)]
    const log: string[] = []
    let made = false
    effect(() => {
      const v = step()
      if (s() > 0 && v < 4) step.set(v + 1)
      if (made) return
      made = true
      runUntracked(() => effect(() => void log.push(`${s()} ${step()}`)))
    })
    log.length = 0
    s.set(1)
    // Waiting until the owner is done would be a wait without an end.
    expect(log).toEqual(['1 2', '1 4'])
    expect(warnings).toEqual([])
  })

  test('content waits once: a condition that is written again after that comes too late', () => {
    const [s, on] = [signal(0), signal(1)]
    const seen: string[] = []
    effect(() => void (s() > 0 && on.set(2)))
    const e = boundary(
      computed(() => on() > 0),
      () => {
        const clear = effect(() => void (s() > 0 && on.set(0)))
        const read = effect(() => void seen.push(`${s()} ${on()}`))

        return () => {
          clear.dispose()
          read.dispose()
        }
      },
    )
    seen.length = 0
    s.set(1)
    // Its owner was undecided in two passes, one after the other.
    expect(seen).toEqual(['1 0'])
    // The content is gone now: the writer above is the only reader left.
    expect(s.debug().subscriberCount).toBe(1)
    e.dispose()
  })

  test('two owners that write each other settle, and one that never does is reported as before', () => {
    const run = (limit: number) => {
      const [a, b] = [signal(0), signal(0)]
      const log: string[] = []
      const owner = (mine: typeof a, other: typeof a, name: string) => {
        let made = false
        effect(() => {
          const v = mine()
          if (v > 0 && v < limit) other.set(v + 1)
          if (made) return
          made = true
          runUntracked(() => effect(() => void log.push(`${name}${mine()}`)))
        })
      }
      owner(a, b, 'a')
      owner(b, a, 'b')
      a.set(1)

      return log
    }
    const settled = run(5)
    expect(settled.slice(-2).sort()).toEqual(['a5', 'b4'])
    expect(warnings).toEqual([])
    run(Number.POSITIVE_INFINITY)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('exceeded MAX_PASSES (64)')
    // and the next flush is an ordinary one
    const s = signal(0)
    let runs = 0
    effect(() => {
      s()
      runs++
    })
    s.set(1)
    expect(runs).toBe(2)
  })

  // One write per row to what the condition above is computed from. A row that
  // waited for a new decision after each of them would get one pass per row.
  const ABOVE: [string, (n: Source) => () => number][] = [
    ['a computed', (n) => computed(() => n())],
    ['a computed that stays the same', (n) => computed(() => (n() >= 0 ? 1 : 0))],
    ['the signal itself', (n) => n],
  ]
  for (const [label, above] of ABOVE) {
    test(`100 rows that each write what the owner reads (${label}): every row runs, once`, () => {
      const [tick, n] = [signal(0), signal(0)]
      const read = above(n)
      const ran: number[] = []
      let made = false
      effect(() => {
        read()
        if (made) return
        made = true
        runUntracked(() => {
          for (let i = 0; i < 100; i++) {
            effect(() => {
              if (tick() === 0) return
              ran.push(i)
              n.set(n.peek() + 1)
            })
          }
        })
      })
      tick.set(1)
      expect(ran.sort((a, b) => a - b)).toEqual(Array.from({ length: 100 }, (_, i) => i))
      expect(n()).toBe(100)
      batch(() => tick.set(2))
      expect(ran).toHaveLength(200)
      expect(warnings).toEqual([])
    })
  }

  // A pass per row: the content of a row writes what the condition of the next one
  // is computed from. As long as a pass gets to something new, it is no loop.
  for (const how of ['set', 'batch'] as const) {
    test(`a chain of 200 conditions, each written by the content before it (${how})`, () => {
      const offset = Array.from({ length: 201 }, () => signal(0))
      const runs = new Array<number>(200).fill(0)
      let total = 0
      // Runs in every pass. That does not make the passes a loop.
      effect(() => {
        total = offset.reduce((sum, o) => sum + o(), 0)
      })
      for (let i = 0; i < 200; i++) {
        boundary(
          computed(() => offset[i]!() >= 0),
          readEffect(() => {
            runs[i]!++
            offset[i + 1]!.set(offset[i]!() + 1)
          }),
        )
      }
      runs.fill(0)
      if (how === 'set') offset[0]!.set(10)
      else batch(() => offset[0]!.set(10))
      const want = offset.map((_, i) => 10 + i)
      expect(offset.map((o) => o())).toEqual(want)
      expect(total).toBe(want.reduce((sum, v) => sum + v, 0))
      expect(new Set(runs)).toEqual(new Set([1]))
      expect(warnings).toEqual([])
    })
  }

  test('a chain where only the conditions are new to a pass, because all content runs in every one', () => {
    const offset = Array.from({ length: 101 }, () => signal(0))
    const total = computed(() => offset.reduce((sum, o) => sum + o(), 0))
    for (let i = 0; i < 100; i++) {
      const mine = computed(() => offset[i]!())
      boundary(
        () => mine() >= 0,
        readEffect(() => {
          total()
          offset[i + 1]!.set(mine() + 1)
        }),
      )
    }
    offset[0]!.set(10)
    expect(offset.map((o) => o())).toEqual(offset.map((_, i) => 10 + i))
    expect(warnings).toEqual([])
  })

  // 0.59 has no limit for these: it runs the whole chain in one pass.
  test.each(['there before', 'made in the same update'])('a chain of 2,000 rows is no loop either: rows %s', (when) => {
    const offset = Array.from({ length: 2001 }, () => signal(0))
    const shown = signal(false)
    const rows = () => {
      for (let i = 0; i < 2000; i++) {
        boundary(
          computed(() => offset[i]!() >= 0),
          readEffect(() => void offset[i + 1]!.set(offset[i]!() + 1)),
        )
      }
    }
    if (when === 'there before') rows()
    else effect(() => void (shown() && rows()))
    batch(() => {
      shown.set(true)
      offset[0]!.set(10)
    })
    expect(offset.at(-1)!()).toBe(2010)
    offset[0]!.set(20)
    expect(offset.at(-1)!()).toBe(2020)
    expect(warnings).toEqual([])
  })

  // A run that is older than the update can be new to it only once, so these have
  // no limit, also when every row builds something on its way.
  const CHAINS: [string, (o: Source, next: Source) => void][] = [
    [
      'writes the next one',
      (o, next) =>
        boundary(
          computed(() => o() >= 0),
          readEffect(() => void next.set(o() + 1)),
        ),
    ],
    [
      'writes the next one and rebuilds a part of itself',
      (o, next) =>
        boundary(
          computed(() => o() >= 0),
          () => {
            const write = effect(() => void next.set(o() + 1))
            const part = effect(() => {
              const high = o() > 5
              runUntracked(() => effect(() => void high))
            })

            return () => {
              write.dispose()
              part.dispose()
            }
          },
        ),
    ],
  ]
  test.each(CHAINS)('a chain of 12,000 rows comes to its end: each %s', (_, row) => {
    const offset = Array.from({ length: 12_001 }, () => signal(0))
    for (let i = 0; i < 12_000; i++) row(offset[i]!, offset[i + 1]!)
    offset[0]!.set(10)
    expect(offset.filter((o, i) => o() !== 10 + i)).toHaveLength(0)
    expect(warnings).toEqual([])
  })

  test('a loop that mounts new content in every pass ends too, and says so once', () => {
    const n = signal(0)
    const key = computed(() => n())
    let mounts = 0
    let end: (() => void) | null = null
    effect(() => {
      const k = key()
      const last = end
      end = runUntracked(() => {
        last?.()
        mounts++

        return readEffect(() => void (n() > 0 && n.set(k + 1)))()
      })
    })
    n.set(1)
    // Not much more than 1,024: 50 rows a time are 50,000 rows by then.
    expect(mounts).toBeGreaterThan(1000)
    expect(mounts).toBeLessThan(1100)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('exceeded MAX_PASSES (1024)')
    // and the next flush is an ordinary one
    const s = signal(0)
    const seen: number[] = []
    effect(() => void seen.push(s()))
    s.set(1)
    expect(seen).toEqual([0, 1])
    expect(warnings).toHaveLength(1)
  })

  test('41 nested owners, each with content that writes what all of them read', () => {
    const [s, n] = [signal(0), signal(0)]
    const c = computed(() => n() >= 0)
    let ran = 0
    const nest = (depth: number): void => {
      let made = false
      effect(() => {
        c()
        if (made) return
        made = true
        runUntracked(() => {
          effect(() => {
            if (s() === 0) return
            ran++
            n.set(n.peek() + 1)
          })
          if (depth > 1) nest(depth - 1)
        })
      })
    }
    nest(41)
    batch(() => s.set(1))
    expect(ran).toBe(41)
    expect(warnings).toEqual([])
  })

  test('an owner queued for the next pass stays queued when a computed it reads is booked', () => {
    const [go, value, n] = [signal(0), signal(0), signal(0)]
    const same = computed(() => n() >= 0)
    const seen: number[] = []
    effect(() => {
      go()
      same()
      seen.push(value())
    })
    effect(() => void (go() > 0 && value.set(1)))
    effect(() => void (go() > 0 && n.set(1)))
    go.set(1)
    expect(seen).toEqual([0, 0, 1])
  })

  test('an owner that throws does not take its content along', () => {
    const s = signal(0)
    const log: string[] = []
    let made = false
    effect(() => {
      if (!made) {
        made = true
        runUntracked(() => effect(() => void log.push(`kept ${s()}`)))
      }
      if (s() > 0) throw new Error('owner')
    })
    log.length = 0
    s.set(1)
    expect(log).toEqual(['kept 1'])
    expect(errors).toEqual(['owner'])
    // Not even when the error handler throws.
    setErrorHandler((err) => {
      throw err
    })
    expect(() => s.set(2)).toThrow('owner')
    expect(log).toEqual(['kept 1', 'kept 2'])
  })
})

describe('C26 — renderEffect', () => {
  test('waits like a binding', () => {
    const user = signal<string | null>('a')
    const seen: unknown[] = []
    boundary(
      computed(() => user() !== null),
      () => renderEffect(() => void seen.push(user())),
    )
    user.set('b')
    user.set(null)
    expect(seen).toEqual(['a', 'b'])
  })

  test('what it creates on a re-run is content of the owner it has itself', () => {
    const [user, tick] = [signal<string | null>('a'), signal(0)]
    const seen: unknown[] = []
    boundary(
      computed(() => user() !== null),
      () => {
        let inner: { dispose(): void } | undefined
        const stop = renderEffect(() => {
          if (tick() > 0) inner = runUntracked(() => effect(() => void seen.push(user())))
        })

        return () => {
          stop()
          inner?.dispose()
        }
      },
    )
    // Batched, so the re-run happens in a flush, where nothing else is running.
    batch(() => tick.set(1))
    user.set(null)
    expect(seen).toEqual(['a'])
  })
})

describe('C26 — what counts as content', () => {
  test('a subscribe() listener is not content', () => {
    const user = signal<string | null>('a')
    const seen: unknown[] = []
    boundary(
      computed(() => user() !== null),
      () => user.subscribe(() => void seen.push(user())),
    )
    user.set(null)
    expect(seen).toEqual([null])
  })

  test('a direct updater that is disposed while it is queued does not run', () => {
    const [s, log] = [signal(0), [] as string[]]
    let end = () => {}
    s.direct(() => {
      log.push('first')
      end()
    })
    end = s.direct(() => void log.push('second'))
    s.set(1)
    batch(() => s.set(2))
    expect(log).toEqual(['first', 'first'])

    const c = computed(() => s() * 2)
    c()
    c.direct(() => {
      log.push('c')
      end()
    })
    end = c.direct(() => void log.push('c second'))
    s.set(3)
    expect(log).toEqual(['first', 'first', 'first', 'c'])
  })

  test('a nested effect runs when it is created, also when its owner has just become undecided', () => {
    const [s, n] = [signal(0), signal(0)]
    const positive = computed(() => n() > 0)
    const log: string[] = []
    effect(() => {
      positive()
      n.set(s())
      let ran = false
      effect(() => {
        ran = true
      })
      log.push(`${s()} ${ran}`)
    })
    log.length = 0
    batch(() => s.set(1))
    expect(log).toEqual(['1 true', '1 true'])
  })

  test('content made after a store was used still belongs to the boundary', () => {
    const user = signal<string | null>('a')
    const seen: unknown[] = []
    const store = effectScope()
    boundary(
      computed(() => user() !== null),
      () => {
        store.runInScope(() => {})

        return _bind(() => void seen.push(user()))
      },
    )
    user.set(null)
    expect(seen).toEqual(['a'])
  })

  test('a detached scope (a store) made inside an effect is not its content', () => {
    const s = signal(0)
    const log: string[] = []
    const store = effectScope()
    let made = false
    effect(() => {
      log.push(`owner ${s()}`)
      if (made) return
      made = true
      runUntracked(() =>
        store.runInScope(() => {
          effect(() => void log.push(`store ${s()}`))
        }),
      )
    })
    // The store subscribed after the owner; put it first, so waiting would show.
    const t = signal(0)
    const order: string[] = []
    const other = effectScope()
    let first = true
    effect(() => {
      if (first) {
        first = false
        runUntracked(() =>
          other.runInScope(() => {
            effect(() => void order.push(`store ${t()}`))
          }),
        )
      }
      order.push(`owner ${t()}`)
    })
    order.length = 0
    t.set(1)
    expect(order).toEqual(['store 1', 'owner 1'])
    store.dispose()
    other.dispose()
  })
})
