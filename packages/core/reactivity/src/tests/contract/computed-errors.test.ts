// @vitest-environment happy-dom
/**
 * Contract — an error of a computed (C10; "Errors of an update" in batch.ts) that only
 * content read which the same update removed. Nobody needed the value: the error is
 * dropped, and the next read evaluates again. Never is one lost.
 */
import { _b } from '../../batch'
import { batch, computed, renderEffect, runUntracked, setErrorHandler, signal } from '../../index'

let reported: string[] = []

beforeEach(() => {
  reported = []
  setErrorHandler((err) => reported.push((err as Error).message))
})

afterEach(() => {
  setErrorHandler((err) => console.error('[pyreon] Unhandled effect error:', err))
})

type Source = ReturnType<typeof signal<number>>

const fail = (name: string): never => {
  throw new Error(name)
}

/** What the handler is told by a write that returns. */
function toldBy(write: () => void): string[] {
  reported.length = 0
  write()

  return [...reported]
}

// What `resetScope()` puts there, and an app without it.
const threw = _b.t
afterEach(() => void (_b.t = threw))

describe.each(['with', 'without'])('C10 — an error of a computed whose readers leave in the same update, in an app %s resetScope()', (app) => {
  beforeEach(() => {
    if (app === 'without') _b.t = null
  })
  test('is one', () => expect(_b.t !== null).toBe(app === 'with'))

  const eq = { equals: Object.is }
  const throwing = (s: Source, options?: typeof eq) => computed(() => (s() === 1 ? fail('gone') : s()), options)
  // Each is read by a binding; `c` is the one that throws.
  const readBy: Record<string, (s: Source) => () => unknown> = {
    'the binding': (s) => throwing(s),
    'the binding, and it compares': (s) => throwing(s, eq),
    'a computed': (s) => {
      const c = throwing(s)

      return computed(() => c())
    },
    'two computeds, over another one': (s) => {
      const c = throwing(s)
      const [left, right] = [computed(() => c()), computed(() => c())]

      return computed(() => (left() + right()) / 2)
    },
    'a computed that compares': (s) => {
      const c = throwing(s)

      return computed(() => c(), eq)
    },
    'one that compares, below another one': (s) => {
      const c = throwing(s)
      const middle = computed(() => c(), eq)

      return computed(() => middle())
    },
  }

  describe.each(Object.keys(readBy))('read by %s', (how) => {
    function setUp() {
      const s = signal(0)
      const last = readBy[how]!(s)

      return { s, last, off: renderEffect(() => void last()) }
    }

    // Without it only the readers of the computed itself are looked at, when it throws: some errors are told that nobody
    // needed. The plain case, content that the same flush removes, is in flush-errors.test.ts.
    test.each(['before the write', 'after it'])(`the binding leaves %s: told ${app === 'with' ? 'when' : 'at the latest when'} it is read again, once`, (when) => {
      const { s, last, off } = setUp()
      batch(() => {
        if (when === 'before the write') off()
        s.set(1)
        if (when === 'after it') off()
      })
      if (app === 'with') expect(reported).toEqual([])
      expect(last()).toBe(0)
      expect(reported).toEqual(['gone'])
      // Whoever reads it from now on follows it.
      const seen: unknown[] = []
      const again = renderEffect(() => void seen.push(last()))
      s.set(2)
      expect(seen).toEqual([0, 2])
      expect(last()).toBe(2)
      again()
    })

    test('it stays: reported, once', () => {
      const { s, off } = setUp()
      expect(toldBy(() => s.set(1))).toEqual(['gone'])
      off()
    })

    test('another one still reads it: reported', () => {
      const { s, last, off } = setUp()
      const other = renderEffect(() => void last())
      batch(() => {
        s.set(1)
        off()
      })
      expect(reported).toEqual(['gone'])
      other()
    })

    test('code reads it in the update: reported', () => {
      const { s, last, off } = setUp()
      off()
      batch(() => {
        s.set(1)
        last()
      })
      expect(reported).toEqual(['gone'])
    })

    test('a computed on the page reads it without following it: reported, at the next read when it compares', () => {
      const { s, last, off } = setUp()
      off()
      const shown = computed(() => [s(), runUntracked(last)])
      const page = renderEffect(() => void shown())
      s.set(1)
      // One that compares was refreshed for itself by then, and nobody read it.
      if (how.includes('compares')) last()
      expect(reported).toEqual(['gone'])
      page()
    })
  })
})
