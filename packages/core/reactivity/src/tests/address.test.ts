import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { _MAX_PARAM, _readSearch, _requiredSearchKeys, _searchText, type SearchSchema } from '../internal'

/** A Standard Schema over `page` (whole number, default 1) and `q` (text, default ''). */
function listSearch(extra?: (value: { page: number; q: string }) => { message: string }[]): SearchSchema & { runs: () => number } {
  let runs = 0

  return {
    runs: () => runs,
    '~standard': {
      validate: (input: unknown) => {
        runs++
        const raw = input as Record<string, string>
        if (raw.page !== undefined && !/^[1-9]\d{0,8}$/.test(raw.page)) return { issues: [{ message: 'page', path: ['page'] }] }
        const value = { page: raw.page === undefined ? 1 : Number(raw.page), q: raw.q ?? '' }
        const issues = extra?.(value) ?? []

        return issues.length > 0 ? { issues } : { value }
      },
    },
  }
}

describe('_readSearch', () => {
  it('leaves a refused key out and keeps the others', () => {
    expect(_readSearch(listSearch(), { page: 'abc', q: 'x' })).toEqual({ page: 1, q: 'x' })
  })

  it('reads the key of an issue whose path holds { key } segments', () => {
    const schema: SearchSchema = {
      '~standard': {
        validate: (raw) =>
          (raw as { a?: string }).a === undefined ? { value: { ...(raw as object) } } : { issues: [{ message: 'a', path: [{ key: 'a' }] }] },
      },
    }

    expect(_readSearch(schema, { a: '1', b: '2' })).toEqual({ b: '2' })
  })

  it('takes out what a strict schema does not know, and nothing else', () => {
    const strict: SearchSchema = {
      '~standard': {
        validate: (raw) => {
          const { page = '1', ...rest } = raw as Record<string, string>
          const keys = Object.keys(rest)

          return keys.length > 0 ? { issues: [{ message: 'unknown', path: [], keys }] } : { value: { page: Number(page) } }
        },
      },
    }
    expect(_readSearch(strict, { page: '2', utm_source: 'mail', ref: 'x' })).toEqual({ page: 2 })
    // The keys of an object inside a value: that value goes.
    const inside: SearchSchema = {
      '~standard': {
        validate: (raw) => ((raw as { f?: string }).f ? { issues: [{ path: ['f'], keys: ['page'] }] } : { value: { ...(raw as object) } }),
      },
    }
    expect(_readSearch(inside, { page: '2', f: 'x' })).toEqual({ page: '2' })
  })

  it('takes every key out when the refusal names none, and validates twice at most', () => {
    const schema = listSearch((v) => (v.q === 'x' ? [{ message: 'not together' }] : []))

    expect(_readSearch(schema, { page: '3', q: 'x' })).toEqual({ page: 1, q: '' })
    expect(schema.runs()).toBe(2)
  })

  it('is null when a required key is missing, after two passes', () => {
    const schema = listSearch(() => [{ message: 'never' }])

    expect(_readSearch(schema, { page: '3' })).toBeNull()
    expect(schema.runs()).toBe(2)
  })

  it('takes a plain function, and reads the issues of the error it throws', () => {
    const read = (raw: Record<string, string>) => {
      if (raw.page === 'abc') throw Object.assign(new Error('no'), { issues: [{ path: ['page'] }] })

      return { page: Number(raw.page ?? 1), q: raw.q ?? '' }
    }

    expect(_readSearch(read, { page: 'abc', q: 'x' })).toEqual({ page: 1, q: 'x' })
    expect(_readSearch(() => { throw new Error('no') }, {})).toBeNull()
  })

  it('never shows the schema a value over the limit, nor an unsafe or an empty key', () => {
    const seen = vi.fn((raw: Record<string, string>) => ({ ...raw }))
    const raw = JSON.parse('{"__proto__":"a","constructor":"b","prototype":"c","ok":"d"}') as Record<string, string>
    raw[''] = 'e'
    raw.long = 'x'.repeat(_MAX_PARAM + 1)
    raw.fits = 'x'.repeat(_MAX_PARAM)
    _readSearch(seen, raw)

    const [shown] = seen.mock.calls[0]!
    expect(Object.keys(shown)).toEqual(['ok', 'fits'])
    expect(Object.getPrototypeOf(shown)).toBeNull()
  })

  describe('a schema or a function that does not answer', () => {
    const standard = (validate: (raw: Record<string, string>) => unknown): SearchSchema => ({ '~standard': { validate: validate as never } })
    /** Reads `filter` as JSON, which throws for text that is none. */
    const parse = (raw: Record<string, string>) => ({ filter: JSON.parse(raw.filter ?? '{}') as unknown })
    const unhandled = vi.fn()
    const host = process as unknown as Record<'on' | 'off', (event: string, listener: () => void) => void>
    let error: ReturnType<typeof vi.spyOn>
    beforeEach(() => {
      error = vi.spyOn(console, 'error').mockImplementation(() => {})
      host.on('unhandledRejection', unhandled)
    })
    afterEach(() => {
      host.off('unhandledRejection', unhandled)
      unhandled.mockClear()
      vi.restoreAllMocks()
      vi.unstubAllEnvs()
    })
    const settled = () => new Promise((resolve) => setTimeout(resolve, 5))

    it.each([
      ['a schema that throws', standard((raw) => ({ value: parse(raw) }))],
      ['a schema that rejects because it threw', standard((raw) => {
        try {
          return { value: parse(raw) }
        } catch (err) {
          return Promise.reject(err)
        }
      })],
      ['a function that throws', parse],
    ])('%s refuses the value, and says nothing', async (_, schema) => {
      expect(_readSearch(schema, { filter: 'abc' })).toEqual({ filter: {} })
      expect(_readSearch(schema, { filter: '[1]' })).toEqual({ filter: [1] })
      await settled()
      expect(unhandled).not.toHaveBeenCalled()
      expect(error).not.toHaveBeenCalled()
    })

    it.each([
      ['an async schema', standard(async (raw) => ({ value: parse(raw) }))],
      ['a schema whose value is a promise', standard((raw) => ({ value: Promise.resolve().then(() => parse(raw)) }))],
      ['an async function', (async (raw: Record<string, string>) => parse(raw)) as never],
    ])('%s refuses every address, and development says why once', async (_, schema) => {
      for (const filter of ['abc', '[1]']) expect(_readSearch(schema, { filter })).toBeNull()
      await settled()
      expect(unhandled).not.toHaveBeenCalled()
      expect(error).toHaveBeenCalledTimes(1)
      expect(String(error.mock.calls[0])).toContain('must be synchronous')
    })

    it('production says nothing', async () => {
      vi.stubEnv('NODE_ENV', 'production')
      expect(_readSearch(standard(async (raw) => ({ value: parse(raw) })), { filter: 'abc' })).toBeNull()
      await settled()
      expect(unhandled).not.toHaveBeenCalled()
      expect(error).not.toHaveBeenCalled()
    })

    it('an answer that is nothing at all refuses it too', () => {
      expect(_readSearch(standard(() => undefined), {})).toBeNull()
      expect(_readSearch((() => undefined) as never, {})).toBeNull()
    })
  })

  it('is null for a result that is not an object', () => {
    expect(_readSearch((() => 'text') as never, {})).toBeNull()
  })
})

describe('_requiredSearchKeys', () => {
  it('names the keys the empty search lacks', () => {
    const schema: SearchSchema = {
      '~standard': { validate: () => ({ issues: [{ path: ['status'] }, { path: ['status'] }, { message: 'other' }] }) },
    }

    expect(_requiredSearchKeys(schema)).toEqual(['status', ''])
    expect(_requiredSearchKeys(listSearch())).toBeNull()
  })
})

describe('_searchText', () => {
  it('is the same for equal searches in any order of their keys, at any depth', () => {
    expect(_searchText({ b: { y: 1, x: [1, { d: 1, c: 2 }] }, a: 'x' })).toBe(_searchText({ a: 'x', b: { x: [1, { c: 2, d: 1 }], y: 1 } }))
    expect(_searchText({ a: 1 })).not.toBe(_searchText({ a: '1' }))
    expect(_searchText({ a: undefined })).toBe(_searchText({}))
    expect(_searchText({ d: new Date(0) })).not.toBe(_searchText({ d: new Date(1) }))
  })

  it.each([new Set(['a']), new Map(), () => 1, 1n, Number.NaN, Number.POSITIVE_INFINITY, Symbol('x'), new (class A {})()])(
    'is null when the text would not tell values apart: %s',
    (value) => {
      expect(_searchText({ value })).toBeNull()
    },
  )
})
