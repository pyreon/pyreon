import { effect, signal } from '@pyreon/reactivity'
import { Async, _resetAsyncWarning, type AsyncLike } from '../async'
import type { VNodeChild } from '../types'

interface State<T> {
  pending?: boolean
  error?: unknown
  data?: T | null | undefined
}

/** An AsyncLike over one signal, like a query result: `set` moves it to the next state. */
function source<T>(initial: State<T>): AsyncLike<T> & { set: (next: State<T>) => void } {
  const state = signal(initial)

  return {
    pending: () => state().pending === true,
    error: () => state().error,
    data: () => state().data as T | undefined,
    set: (next) => state.set(next),
  }
}

const read = (v: unknown) => (v as () => VNodeChild)()

describe('Async', () => {
  beforeEach(() => {
    _resetAsyncWarning()
  })

  test('returns a reactive accessor, like Show', () => {
    expect(typeof Async({ of: source({ data: 1 }), children: (n) => String(n()) })).toBe('function')
  })

  test('renders `pending` while pending, and nothing when it is omitted', () => {
    const s = source<number>({ pending: true })
    expect(read(Async({ of: s, pending: 'wait', children: () => 'D' }))).toBe('wait')
    expect(read(Async({ of: s, children: () => 'D' }))).toBe(null)
  })

  test('renders `error(e)` with the error value, and follows a new error', () => {
    const s = source<number>({ error: new Error('nope') })
    const r = Async({ of: s, error: (e) => `failed: ${(e as Error).message}`, children: () => 'D' })
    expect(read(r)).toBe('failed: nope')
    s.set({ error: new Error('again') })
    expect(read(r)).toBe('failed: again')
  })

  test('`null` is no error: TanStack results report it for a source without one', () => {
    const s: AsyncLike<number> = { pending: () => false, error: () => null, data: () => undefined }
    expect(read(Async({ of: s, empty: 'none', error: () => 'E', children: () => 'D' }))).toBe('none')
  })

  test('an error with no `error` prop renders nothing and warns ONCE', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const s = source<number>({ error: 'boom' })
    expect(read(Async({ of: s, children: () => 'D' }))).toBe(null)
    expect(read(Async({ of: s, children: () => 'D' }))).toBe(null)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]![0])).toContain('<Async>')
    warn.mockRestore()
  })

  test('data stays on screen while a reload is pending and after it failed', () => {
    const s = source({ data: 7 } as State<number>)
    const r = Async({ of: s, pending: 'P', error: () => 'E', children: (n) => `D${n()}` })
    expect(read(r)).toBe('D7')
    s.set({ pending: true, data: 7 })
    expect(read(r)).toBe('D7')
    s.set({ error: 'boom', data: 7 })
    expect(read(r)).toBe('D7')
  })

  test('an empty list is data too: a failed reload does not replace `empty`', () => {
    const s = source<number[]>({ error: 'boom', data: [] })
    expect(read(Async({ of: s, empty: 'none', error: () => 'E', children: () => 'rows' }))).toBe('none')
  })

  test('null/undefined data renders `empty`', () => {
    expect(read(Async({ of: source<number>({}), empty: 'none', children: () => 'D' }))).toBe('none')
    expect(read(Async({ of: source<number>({ data: null }), empty: 'none', children: () => 'D' }))).toBe('none')
  })

  test('null data with no `empty` renders nothing — children is never called', () => {
    const children = vi.fn(() => 'D')
    expect(read(Async({ of: source<number>({}), children }))).toBe(null)
    expect(children).not.toHaveBeenCalled()
  })

  test('an empty array uses `empty` when it is provided', () => {
    const r = Async({ of: source<number[]>({ data: [] }), empty: 'none', children: () => 'rows' })
    expect(read(r)).toBe('none')
  })

  test('a week without events is data: seven empty days, not an empty list', () => {
    const week = source<string[][]>({ data: [['Standup'], [], [], [], [], [], []] })
    const children = vi.fn((days: () => string[][]) => `${days().length} days`)
    const view = Async({ of: week, empty: 'Calendar not found', children })
    expect(read(view)).toBe('7 days')
    week.set({ data: [[], [], [], [], [], [], []] })
    expect(read(view)).toBe('7 days')
  })

  test('an empty array WITHOUT `empty` is passed to children — the list keeps its own empty state', () => {
    const r = Async({ of: source<number[]>({ data: [] }), children: (rows) => `own empty state, ${rows().length} rows` })
    expect(read(r)).toBe('own empty state, 0 rows')
  })

  test('falsy-but-present data is data, not empty', () => {
    expect(read(Async({ of: source({ data: 0 }), empty: 'none', children: (n) => `v${n()}` }))).toBe('v0')
    expect(read(Async({ of: source({ data: '' }), empty: 'none', children: (s) => `[${s()}]` }))).toBe('[]')
    expect(read(Async({ of: source({ data: false }), empty: 'none', children: (b) => `b:${b()}` }))).toBe('b:false')
  })

  test('new data does not run the outer accessor again when children reads it later', () => {
    const s = source({ data: ['a'] })
    let rows!: () => string[]
    const children = vi.fn((data: () => string[]) => {
      rows = data

      return 'content'
    })
    const outer = Async({ of: s, children })
    const runs = vi.fn(() => read(outer))
    effect(() => void runs())
    s.set({ data: ['a', 'b'] })
    expect(rows()).toEqual(['a', 'b'])
    expect(runs).toHaveBeenCalledTimes(1)
    expect(children).toHaveBeenCalledTimes(1)
  })

  test('children that reads the data directly runs again: never a stale value', () => {
    const s = source({ data: 1 })
    const outer = Async({ of: s, children: (n) => (n() > 1 ? 'many' : 'one') })
    const seen: unknown[] = []
    effect(() => void seen.push(read(outer)))
    s.set({ data: 2 })
    expect(seen).toEqual(['one', 'many'])
  })

  test('the accessor keeps the last data when the source has none any more', () => {
    const s = source<string[]>({ data: ['a'] })
    let rows!: () => string[]
    const outer = Async({
      of: s,
      empty: 'none',
      children: (data) => {
        rows = data

        return 'content'
      },
    })
    expect(read(outer)).toBe('content')
    // `rows` was never read before the source changed.
    s.set({ pending: true })
    expect(rows()).toEqual(['a'])
    s.set({ data: [] })
    expect(rows()).toEqual(['a'])
    s.set({ error: 'boom' })
    expect(rows()).toEqual(['a'])
  })

  test('says what `of` takes when it gets the data instead of the source', () => {
    const of = (value: unknown) => () => Async({ of: value as AsyncLike<number>, children: () => 'D' })
    expect(of(undefined)).toThrow('<Async> got undefined in `of`')
    expect(of([{ id: 1 }])).toThrow('<Async> got a value of type object in `of`')
    expect(of({ data: () => 1, error: () => undefined })).toThrow('pending, error and data accessors')
    expect(of([])).not.toThrow()
  })

  describe('several sources', () => {
    const view = (a: AsyncLike<string>, b: AsyncLike<number[]>) =>
      Async({
        of: [a, b],
        pending: 'P',
        empty: 'none',
        error: (e) => `E:${String(e)}`,
        children: (name, list) => `${name()}:${list().length}`,
      })

    test('the content shows once every source has data', () => {
      const a = source<string>({ pending: true })
      const b = source<number[]>({ pending: true })
      const r = view(a, b)
      expect(read(r)).toBe('P')
      a.set({ data: 'x' })
      expect(read(r)).toBe('P')
      b.set({ data: [1, 2] })
      expect(read(r)).toBe('x:2')
    })

    test('the first failure without data shows at once, also while another source is pending', () => {
      const a = source<string>({ pending: true })
      const b = source<number[]>({ error: 'boom' })
      expect(read(view(a, b))).toBe('E:boom')
      expect(read(view(source({ data: 'x' } as State<string>), source<number[]>({ error: 'late', data: [1] })))).toBe('x:1')
    })

    test('the data of a source is read once every source has data', () => {
      for (const state of [{ pending: true }, { error: 'boom' }] as State<number[]>[]) {
        const a = source<string>({ data: 'x' })
        const data = vi.fn(a.data)
        const b = source(state)
        const r = view({ ...a, data }, b)
        expect(read(r)).toBe(state.pending ? 'P' : 'E:boom')
        expect(data).not.toHaveBeenCalled()
        b.set({ data: [1] })
        expect(read(r)).toBe('x:1')
        expect(data).toHaveBeenCalled()
      }
    })

    test('one empty list among data is shown by the content; no value at all is `empty`', () => {
      expect(read(view(source({ data: 'x' }), source<number[]>({ data: [] })))).toBe('x:0')
      expect(read(view(source<string>({ data: null }), source({ data: [1] })))).toBe('none')
      const lists = Async({ of: [source<number[]>({ data: [] }), source<string[]>({ data: [] })], empty: 'none', children: () => 'D' })
      expect(read(lists)).toBe('none')
    })
  })
})
