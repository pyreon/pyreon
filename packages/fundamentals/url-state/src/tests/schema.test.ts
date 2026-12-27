/** `useUrlState(search)`: the cells of what `defineSearch` made of a schema or a function. */
import { s } from '@pyreon/validate'
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import { defineSearch, useUrlState } from '../index'
import { ownScope, tick } from './helpers'

ownScope()
const at = (path: string) => history.replaceState(null, '', path)

const pop = (path: string) => {
  at(path)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

beforeEach(() => at('/'))
afterEach(() => vi.restoreAllMocks())

const schema = s.object({
  q: s.string().max(5).default(''),
  status: s.enum(['all', 'open', 'paid']).default('all'),
  page: s.coerce.number().int().min(1).default(1),
  ref: s.string().optional(),
})

const search = defineSearch(schema)

describe('reading', () => {
  it('gives every key the type and the value the schema gives', () => {
    at('/?q=hat&page=3&ref=mail&utm_source=x')
    const { q, status, page, ref } = useUrlState(search)
    expect([q(), status(), page(), ref()]).toEqual(['hat', 'all', 3, 'mail'])
    expectTypeOf(page()).toEqualTypeOf<number>()
    expectTypeOf(status()).toEqualTypeOf<'all' | 'open' | 'paid'>()
    expectTypeOf(ref()).toEqualTypeOf<string | undefined>()
    // @ts-expect-error -- `status` takes one of three words
    void (() => status.set('new'))
  })

  it('a refused value is absent, the others stay', () => {
    at('/?q=hat&page=0&status=nope')
    const { q, status, page } = useUrlState(search)
    expect([q(), status(), page()]).toEqual(['hat', 'all', 1])
    pop('/?q=much-too-long&page=2')
    expect([q(), page()]).toEqual(['', 2])
  })

  it('takes a function too', () => {
    at('/?n=4')
    const { n } = useUrlState(defineSearch((raw) => ({ n: Number(raw.n ?? 0) })))
    expect(n()).toBe(4)
    n.set(5)
    expect(n()).toBe(5)
  })

  it('validates once per change, however many cells there are', () => {
    const validate = vi.fn((raw: Record<string, string>) => ({ a: raw.a ?? '', b: raw.b ?? '', c: raw.c ?? '' }))
    const { a, b, c } = useUrlState(defineSearch(validate))
    expect([a(), b(), c()]).toEqual(['', '', ''])
    expect(validate).toHaveBeenCalledTimes(1)
    pop('/?a=1&b=2&c=3')
    expect([a(), b(), c()]).toEqual(['1', '2', '3'])
    expect(validate).toHaveBeenCalledTimes(2)
  })

  it('an address the schema refuses altogether: the last valid search stays, and there has to be one', () => {
    const strict = defineSearch(s.object({ id: s.coerce.number() }))
    at('/?id=4')
    const { id } = useUrlState(strict)
    pop('/?id=x')
    pop('/')
    expect(id()).toBe(4)
    expect(() => useUrlState(strict)).toThrow('[Pyreon] url-state: the `search` accepts neither this address nor one without parameters.')
  })

  it('a rule over several keys can change a cell nobody wrote', () => {
    const range = (raw: Record<string, string>) => {
      const [min, max] = [Number(raw.min ?? 0), Number(raw.max ?? 9)]
      if (min > max) throw new Error('min is above max')

      return { min, max }
    }
    at('/?min=5&max=7')
    const { min, max } = useUrlState(defineSearch(range))
    max.set(3)
    expect([min(), max()]).toEqual([0, 3])
    max.set(6)
    expect([min(), max()]).toEqual([5, 6])
  })
})

it('gives the same cell for a key every time', () => {
  const cells = useUrlState(search)
  expect(cells.page).toBe(cells.page)
})

describe('writing', () => {
  it('what is left out depends on what the address says besides', async () => {
    at('/?view=grid')
    const { size } = useUrlState(
      defineSearch((raw) => ({
        view: raw.view ?? 'list',
        size: Number(raw.size ?? (raw.view === 'grid' ? 12 : 10)),
      })),
    )
    size.set(10)
    await tick()
    expect(location.search).toBe('?view=grid&size=10')
    size.set(12)
    await tick()
    expect(location.search).toBe('?view=grid')
  })

  it('leaves out what the schema gives anyway, and takes `resets` along', async () => {
    at('/?page=4&utm_source=x')
    const { q, status, page } = useUrlState(search, { resets: 'page' })
    q.set('hat')
    status.set('open')
    expect(page()).toBe(1)
    await tick()
    expect(location.search).toBe('?utm_source=x&q=hat&status=open')
    status.set('all')
    page.set(2)
    await tick()
    expect(location.search).toBe('?utm_source=x&q=hat&page=2')
    page.update((n) => n - 1)
    q.reset()
    await tick()
    expect(location.search).toBe('?utm_source=x')
  })

  it('`clearOnDefault: false` writes the default; `remove` and `undefined` take the parameter out', async () => {
    const { page, ref } = useUrlState(search, { clearOnDefault: false })
    ref.set('mail')
    page.reset()
    await tick()
    expect(location.search).toBe('?ref=mail&page=1')
    ref.set(undefined)
    page.remove()
    await tick()
    expect(location.search).toBe('')
  })

  it('a list, a date and an object are written the way a schema can read them', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const rich = (raw: Record<string, string>) => ({
      tags: raw.tags?.split(',') ?? [],
      from: new Date(raw.from ?? 0),
      range: JSON.parse(raw.range ?? '{"min":0}') as { min: number },
    })
    const { tags, from, range } = useUrlState(defineSearch(rich))
    tags.set(['a', 'b'])
    from.set(new Date(5))
    range.set({ min: 2 })
    await tick()
    expect(Object.fromEntries(new URLSearchParams(location.search))).toEqual({
      tags: 'a,b',
      from: '1970-01-01T00:00:00.005Z',
      range: '{"min":2}',
    })
    expect(warn).not.toHaveBeenCalled()
  })

  it('a value the schema refuses stays in the cell that got it, and development says so', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { q } = useUrlState(search)
    const other = useUrlState(search).q
    q.set('too long')
    await tick()
    expect([q(), other()]).toEqual(['too long', ''])
    expect(String(warn.mock.calls[0]?.[0])).toContain('a reload does not show the value just set for ?q')
    pop('/')
    expect(q()).toBe('')
  })
})

it('the cells can pass through an `await`', async () => {
  const cells = await Promise.resolve(useUrlState(search))
  expect(cells.page()).toBe(1)
})

describe('what is no search', () => {
  /** What a JavaScript caller can write. */
  const untyped = useUrlState as (what: unknown) => Record<string, () => unknown>
  const check = (raw: Record<string, string>) => ({ q: raw.q ?? '' })

  it('a plain schema or function is a type error, and in development one that names the fix', () => {
    const fix = "Write `const search = defineSearch(…)` around it and `useUrlState(search)`, with `defineSearch` from '@pyreon/router', or from '@pyreon/url-state' in an app without a router."
    // @ts-expect-error -- not without `defineSearch`
    expect(() => useUrlState(schema)).toThrow(fix)
    // @ts-expect-error -- not without `defineSearch`
    expect(() => useUrlState(check)).toThrow(fix)
    const literal = { '~standard': { version: 1, vendor: 'x', validate: (value: unknown) => ({ value }) } } as const
    // @ts-expect-error -- a schema written by hand is no object of defaults
    expect(() => useUrlState(literal)).toThrow(fix)
  })

  it('an object of defaults stays one, also with a key called like a part of a search', () => {
    at('/?defineSearch=x&~standard=y&parse=2')
    const cells = untyped({ defineSearch: 'a', '~standard': 'b', parse: 1 })
    expect(Object.fromEntries(Object.entries(cells).map(([key, cell]) => [key, cell()]))).toEqual({
      defineSearch: 'x',
      '~standard': 'y',
      parse: 2,
    })
    // @ts-expect-error -- the one name that is taken: what `defineSearch` made has it
    void (() => useUrlState({ _defineSearch: 1 }))
  })
})

it('`defineSearch` around what it made changes nothing', () => {
  at('/?q=much-too-long&page=2')
  const again = defineSearch(search)
  expectTypeOf(again).toEqualTypeOf<typeof search>()
  const { q, page } = useUrlState(again)
  expect([q(), page()]).toEqual(['', 2])
})
