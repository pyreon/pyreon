/**
 * Contract — the errors of an update (C10; "Errors of an update" in batch.ts): an error
 * of a reader goes to the error handler, once, and never to the code that wrote the
 * signal. The other readers still run. The body of a `batch()` is the writer's own code.
 * An error of a binding the same flush removed is dropped.
 */
import { _bind, batch, computed, effect, renderEffect, runUntracked, setErrorHandler, signal } from '../../index'

let reported: string[] = []

beforeEach(() => {
  reported = []
  setErrorHandler((err) => reported.push((err as Error).message))
})

afterEach(() => {
  setErrorHandler((err) => console.error('[pyreon] Unhandled effect error:', err))
})

const fail = (name: string): never => {
  throw new Error(name)
}

/** What the writer gets. */
function thrownBy(write: () => void): string | null {
  try {
    write()
  } catch (err) {
    return (err as Error).message
  }

  return null
}

/** What the handler is told by a write that returns. */
function toldBy(write: () => void): string[] {
  reported.length = 0
  expect(thrownBy(write), 'nothing is thrown at the writer').toBe(null)

  return [...reported]
}

type Source = ReturnType<typeof signal<number>>

// Every kind of reader but an effect and a computed, which have their own cases.
const READERS: [string, (s: Source, name: string) => void][] = [
  ['a binding', (s, name) => void _bind(() => (s() > 0 ? fail(name) : undefined))],
  ['a renderEffect', (s, name) => void renderEffect(() => (s() > 0 ? fail(name) : undefined))],
  ['a raw listener', (s, name) => void s.subscribe(() => fail(name))],
  [
    'a direct updater of a computed',
    (s, name) => {
      const c = computed(() => s())
      c()
      c.direct(() => fail(name))
    },
  ],
  [
    'the equals of a computed',
    (s, name) => void computed(() => s(), { equals: () => (s.peek() > 0 ? fail(name) : false) })(),
  ],
]

for (const [kind, add] of READERS) {
  describe(`C10 — ${kind}`, () => {
    test('that fails: the handler gets exactly that error, and the readers after it have run', () => {
      const s = signal(0)
      const seen: number[] = []
      add(s, 'one')
      effect(() => void seen.push(s()))
      _bind(() => void seen.push(s()))
      expect(toldBy(() => batch(() => s.set(1)))).toEqual(['one'])
      expect(seen).toEqual([0, 0, 1, 1])
    })

    test('several fail: every one is reported, in order, none twice', () => {
      const s = signal(0)
      for (const name of ['one', 'two', 'three']) add(s, name)
      expect(toldBy(() => batch(() => s.set(1)))).toEqual(['one', 'two', 'three'])
    })
  })
}

test('C10: every kind at once: each error arrives exactly once', () => {
  const s = signal(0)
  for (const [kind, add] of READERS) add(s, kind)
  expect(toldBy(() => batch(() => s.set(1))).sort()).toEqual(READERS.map(([kind]) => kind).sort())
})

test('C10: a computed that is evaluated after a pass in which a binding failed', () => {
  const [s, t] = [signal(0), signal(0)]
  const c = computed(() => t(), { equals: () => (t.peek() > 0 ? fail('equals') : false) })
  effect(() => void c())
  effect(() => t.set(s()))
  _bind(() => (s() > 0 ? fail('binding') : undefined))
  expect(toldBy(() => s.set(1))).toEqual(['binding', 'equals'])
})

describe('C10 — an error in front of the flush, and one in it', () => {
  // The only reader of a signal is called directly, before the flush that runs
  // what it wrote.
  const SOLE: [string, (s: Source, run: () => void) => void][] = [
    ['a binding', (s, run) => void _bind(() => (s() > 0 ? run() : undefined))],
    ['a renderEffect', (s, run) => void renderEffect(() => (s() > 0 ? run() : undefined))],
    ['a raw listener', (s, run) => void s.subscribe(run)],
    ['a direct updater', (s, run) => void s.direct(run)],
  ]
  for (const [kind, add] of SOLE) {
    test(`${kind}, the only reader, writes another signal and throws; so does the reader of that one`, () => {
      const [s, t] = [signal(0), signal(0)]
      _bind(() => (t() > 0 ? fail('second') : undefined))
      add(s, () => {
        t.set(t.peek() + 1)
        fail('first')
      })
      expect(toldBy(() => s.set(1))).toEqual(['first', 'second'])
      expect(toldBy(() => s.trigger())).toEqual(['first', 'second'])
      expect(toldBy(() => batch(() => s.set(2)))).toEqual(['first', 'second'])
    })
  }

  test('the body of a batch() throws, and so do two readers of what it wrote', () => {
    const s = signal(0)
    const seen: number[] = []
    for (const name of ['one', 'two']) _bind(() => (s() > 0 ? fail(name) : undefined))
    effect(() => void seen.push(s()))
    const write = () =>
      batch(() => {
        s.set(1)
        fail('body')
      })
    expect(thrownBy(write)).toBe('body')
    expect(reported).toEqual(['one', 'two'])
    expect(seen).toEqual([0, 1])
  })

  test('a batch() inside another one throws to its caller, at once', () => {
    const s = signal(0)
    const log: string[] = []
    effect(() => void log.push(`effect ${s()}`))
    log.length = 0
    batch(() => {
      const inner = thrownBy(() =>
        batch(() => {
          s.set(1)
          fail('inner')
        }),
      )
      log.push(`caught ${inner}`)
    })
    expect(log).toEqual(['caught inner', 'effect 1'])
    expect(reported).toEqual([])
  })
})

describe('C10 — an error handler that throws', () => {
  const NAMES = ['one', 'two', 'three', 'four']

  test('at every error: it is told each one once, and the writer gets its first throw', () => {
    const s = signal(0)
    setErrorHandler((err) => {
      reported.push((err as Error).message)
      throw new Error(`handler: ${(err as Error).message}`)
    })
    for (const name of NAMES) _bind(() => (s() > 0 ? fail(name) : undefined))
    expect(thrownBy(() => batch(() => s.set(1)))).toBe('handler: one')
    expect(reported).toEqual(NAMES)
  })

  // An effect tells the handler inside its own run, so what the handler throws there
  // is an error of the effect, and is told as well.
  test('at every error of an effect: none is lost, and the writer hears that the handler throws', () => {
    const s = signal(0)
    setErrorHandler((err) => {
      reported.push((err as Error).message)
      throw err
    })
    for (const name of NAMES) effect(() => (s() > 0 ? fail(name) : undefined))
    expect(thrownBy(() => batch(() => s.set(1)))).toBe('one')
    expect([...new Set(reported)]).toEqual(NAMES)
  })

  test('at the first one only: it still hears the others', () => {
    const s = signal(0)
    setErrorHandler((err) => {
      if (reported.push((err as Error).message) === 1) throw new Error('handler')
    })
    for (const name of NAMES) _bind(() => (s() > 0 ? fail(name) : undefined))
    expect(thrownBy(() => s.set(1))).toBe('handler')
    expect(reported).toEqual(NAMES)
    // And the next update starts clean.
    expect(toldBy(() => s.set(0))).toEqual([])
  })
})

test('C10: a plain write: a direct updater that throws does not stop the readers after it', () => {
  const s = signal(0)
  const seen: number[] = []
  s.direct(() => fail('direct'))
  effect(() => void seen.push(s()))
  expect(toldBy(() => s.set(1))).toEqual(['direct'])
  expect(seen).toEqual([0, 1])
})

test('C10: a computed that is disposed does not evaluate to find out whether it still fails', () => {
  const [s, gone] = [signal(0), signal(false)]
  let evaluations = 0
  let c!: ReturnType<typeof computed<number>>
  let end: (() => void) | null = null
  effect(() => {
    if (gone()) {
      end?.()
      c.dispose()
    } else {
      end ??= runUntracked(() => {
        c = computed(() => {
          evaluations++

          return s() > 0 ? fail('gone') : 0
        })

        return _bind(() => void c())
      })
    }
  })
  effect(() => {
    if (s() > 0) gone.set(true)
  })
  s.set(1)
  const before = evaluations
  c()
  expect(evaluations).toBe(before)
  expect(reported).toEqual([])
})

test('C10: the next flush starts clean', () => {
  const s = signal(0)
  let runs = 0
  _bind(() => (s() === 1 ? fail('one') : undefined))
  effect(() => {
    s()
    runs++
  })
  expect(toldBy(() => s.set(1))).toEqual(['one'])
  expect(toldBy(() => s.set(2))).toEqual([])
  expect(runs).toBe(3)
})

describe('C10 — an error of content that the same flush removes', () => {
  // `inner` reads `s` before `outer` is known to change: an effect writes `gone`
  // in the middle of the pass, after the content has run.
  function setUp(content: (s: Source) => { dispose(): void } | (() => void)) {
    const [s, gone] = [signal(0), signal(false)]
    let end: { dispose(): void } | (() => void) | null = null

    effect(() => {
      if (!gone()) end ??= runUntracked(() => content(s))
      else if (typeof end === 'function') end()
      else end?.dispose()
    })
    effect(() => {
      if (s() > 0) gone.set(true)
    })

    return s
  }

  test('a binding: dropped, the page has no such binding', () => {
    const s = setUp((s) => _bind(() => (s() > 0 ? fail('gone') : undefined)))
    expect(toldBy(() => s.set(1))).toEqual([])
  })

  test('a direct updater: dropped, like a binding', () => {
    const s = setUp((s) => s.direct(() => fail('gone')))
    expect(toldBy(() => s.set(1))).toEqual([])
  })

  test('a direct updater that is the only reader: dropped, also when it was never queued', () => {
    const [s, open] = [signal(0), signal(true)]
    let end = () => {}
    effect(() => void (open() || end()))
    end = s.direct(() => {
      open.set(false)
      fail('gone')
    })
    expect(toldBy(() => s.set(1))).toEqual([])
  })

  test.each([
    ['binding', _bind],
    ['renderEffect', renderEffect],
  ])('a %s that is the only reader: dropped, though it runs before the flush', (_, bind) => {
    const [s, open] = [signal(0), signal(true)]
    let end = () => {}
    effect(() => void (open() || end()))
    end = bind(() => {
      if (s() === 0) return
      open.set(false)
      fail('gone')
    })
    expect(toldBy(() => s.set(1))).toEqual([])
  })

  test('a direct updater that was queued, removed, and is the only reader now: reported', () => {
    const [s, other] = [signal(0), signal(0)]
    const updater = () => fail('again')
    const stop = s.direct(updater)
    // Two readers, so the updater is queued.
    const reader = effect(() => void s())
    expect(toldBy(() => s.set(1))).toEqual(['again'])
    reader.dispose()
    stop()
    other.direct(updater)
    expect(toldBy(() => other.set(1))).toEqual(['again'])
  })

  test('a direct updater that is registered again: reported again', () => {
    const s = signal(0)
    effect(() => void s())
    const updater = () => fail('again')
    const stop = s.direct(updater)
    expect(toldBy(() => s.set(1))).toEqual(['again'])
    stop()
    // A second call is not one for the new registration.
    s.direct(updater)
    stop()
    expect(toldBy(() => s.set(2))).toEqual(['again'])
  })

  test('an effect: reported, it is not part of the page', () => {
    const s = setUp((s) => effect(() => (s() > 0 ? fail('effect') : undefined)))
    expect(toldBy(() => s.set(1))).toEqual(['effect'])
  })

  test('a computed only that content read: dropped, and evaluated again on the next read', () => {
    let evaluations = 0
    let c!: () => number
    const s = setUp((s) => {
      c = computed(() => {
        evaluations++

        return s() === 1 ? fail('gone') : s()
      })

      return _bind(() => void c())
    })
    s.set(1)
    expect(reported).toEqual([])
    const before = evaluations
    c()
    expect(evaluations).toBe(before + 1)
    expect(reported).toEqual(['gone'])
  })

  test('a computed that something else still reads: reported', () => {
    const outside: number[] = []
    const s = setUp((s) => {
      const c = computed(() => (s() === 1 ? fail('kept') : s()))
      runUntracked(() => effect(() => void outside.push(c())))

      return _bind(() => void c())
    })
    s.set(1)
    expect(reported).toEqual(['kept'])
  })
})

test('a value after none is not compared with it', () => {
  type Row = { id: number }
  const s = signal<Row | null>(null)
  const row = computed(() => s() ?? fail('none'), { equals: (a: Row, b: Row) => a.id === b.id })
  const seen: unknown[] = []
  const off = renderEffect(() => void seen.push(row()))
  expect(reported).toEqual(['none'])
  s.set({ id: 1 })
  s.set({ id: 1 })
  s.set({ id: 2 })
  expect([seen, reported]).toEqual([[undefined, { id: 1 }, { id: 2 }], ['none']])
  off()
})

test('C10: outside a flush an error is reported at once', () => {
  const s = signal(1)
  const c = computed(() => (s() > 0 ? fail('now') : 0))
  c()
  expect(reported).toEqual(['now'])
})

describe('C10 — a computed that throws', () => {
  test('read by plain code: the last value, `undefined` before there is one, and the handler is told', () => {
    const s = signal(0)
    const c = computed(() => (s() > 0 ? fail('later') : 'fine'))
    const never = computed(() => fail('never'))
    c()
    s.set(1)
    expect([c(), never()]).toEqual(['fine', undefined])
    expect(reported).toEqual(['later', 'never'])
  })

  test('read by a binding: told once, and the write returns', () => {
    const s = signal(0)
    const c = computed(() => (s() > 0 ? fail('computed') : 'fine'))
    const seen: unknown[] = []
    _bind(() => void seen.push(c()))
    expect(toldBy(() => s.set(1))).toEqual(['computed'])
    expect(seen, 'its value did not change').toEqual(['fine'])
  })
})
