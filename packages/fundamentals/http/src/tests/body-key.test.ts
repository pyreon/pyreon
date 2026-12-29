import { h } from '@pyreon/core'
import { QueryClient, QueryClientProvider, hashKey, useQuery } from '@pyreon/query'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { bodyScope } from '../body-key'
import { createHttp, defineEndpoint } from '../index'
import { losslessJson } from '../json'
import { toHttpResponse } from '../transport'
import vectors from './body-key-vectors.json'

/** A client whose server answers with the text that it was sent. */
function echo(config: Parameters<typeof createHttp>[0] = {}) {
  const sent: string[] = []
  const api = createHttp({
    baseUrl: 'https://api.test',
    transport: async (request) => {
      const text = await new Response(request.body as BodyInit | null).text()
      sent.push(text)

      return toHttpResponse(new Response(JSON.stringify({ found: text }), { headers: { 'content-type': 'application/json' } }), request)
    },
    ...config,
  })

  return { api, sent }
}

const client = () => new QueryClient({ defaultOptions: { queries: { staleTime: 60_000, retry: false } } })

/** Mount one component below a provider of `queries`. */
function render(queries: QueryClient, body: () => unknown) {
  const el = document.body.appendChild(document.createElement('div'))
  const unmount = mount(h(QueryClientProvider, { client: queries }, h(() => body() as never, null)), el)

  return { el, unmount }
}

describe('useQuery with a body', () => {
  it('two searches on one page each show their own answer', async () => {
    const { api, sent } = echo()
    const search = api.endpoint('POST /search')
    const page = render(client(), () => {
      const cats = useQuery(() => search.query({ json: { q: 'cats' } }))
      const dogs = useQuery(() => search.query({ json: { q: 'dogs' } }))

      return [h('p', null, () => JSON.stringify(cats.data())), h('p', null, () => JSON.stringify(dogs.data()))]
    })
    await vi.waitFor(() => expect(page.el.textContent).toContain('found'))
    await vi.waitFor(() =>
      expect([...page.el.querySelectorAll('p')].map((p) => JSON.parse(p.textContent || 'null'))).toEqual([
        { found: '{"q":"cats"}' },
        { found: '{"q":"dogs"}' },
      ]),
    )
    expect(sent).toHaveLength(2)
    page.unmount()
  })

  it('a text that changes is searched for again, and an earlier one is still there', async () => {
    const { api, sent } = echo()
    const search = api.endpoint('POST /search')
    const text = signal('a')
    const page = render(client(), () => {
      const found = useQuery(() => search.query({ json: { q: text() } }))

      return () => JSON.stringify(found.data())
    })
    const shows = (q: string) => vi.waitFor(() => expect(page.el.textContent).toBe(JSON.stringify({ found: `{"q":"${q}"}` })))
    await shows('a')
    text.set('b')
    await shows('b')
    text.set('a')
    await shows('a')
    expect(sent).toEqual(['{"q":"a"}', '{"q":"b"}'])
    page.unmount()
  })
})

it.each(vectors.bodies)('what the key holds of a body: $name', ({ body, scope }) => {
  expect(bodyScope(body, undefined)).toEqual(scope)
})

describe('the body in the key', () => {
  it('two queries with different bodies have an answer each', async () => {
    const { api, sent } = echo()
    const search = api.endpoint('POST /search')
    const queries = client()

    const a = await queries.fetchQuery(search.query({ json: { q: 'a' } }))
    const b = await queries.fetchQuery(search.query({ json: { q: 'b' } }))
    expect([a, b]).toEqual([{ found: '{"q":"a"}' }, { found: '{"q":"b"}' }])

    // The same body, with its keys in another order, is the same query.
    await queries.fetchQuery(search.query({ json: { page: 1, q: 'a' } }))
    await queries.fetchQuery(search.query({ json: { q: 'a', page: 1 } }))
    expect(sent).toEqual(['{"q":"a"}', '{"q":"b"}', '{"page":1,"q":"a"}'])
  })

  it('keeps the front of the key, and the whole key of a request without a body', () => {
    const search = echo().api.endpoint('POST /search/:in')
    const params = { in: 'books' }
    expect(search.key({ params })).toEqual(['POST', '/search/:in', { params }])
    expect(search.key({ params, json: undefined, body: null })).toEqual(['POST', '/search/:in', { params }])
    expect(search.key({ params, json: { q: 'a' } })).toEqual([
      'POST',
      '/search/:in',
      { params, json: { q: 'a' } },
    ])
    expect(search.query({ params, json: { q: 'a' } }).queryKey).toEqual(search.key({ params, json: { q: 'a' } }))
  })

  it('the prefix, the params and the exact key each reach the stored answers', async () => {
    const search = echo().api.endpoint('POST /search/:in')
    const queries = client()
    const args = (within: string, q: string) => ({ params: { in: within }, json: { q } })
    await queries.fetchQuery(search.query(args('books', 'a')))
    await queries.fetchQuery(search.query(args('books', 'b')))
    await queries.fetchQuery(search.query(args('films', 'a')))

    const count = (queryKey: readonly unknown[]) => queries.getQueryCache().findAll({ queryKey }).length
    expect(count(search.key.prefix)).toBe(3)
    expect(count(search.key({ params: { in: 'books' } }))).toBe(2)
    expect(count(search.key(args('books', 'a')))).toBe(1)
    expect(queries.getQueryData(search.key(args('films', 'a')))).toEqual({ found: '{"q":"a"}' })
  })

  it('a key of your own replaces it: a value that is new each time stays out', async () => {
    const { api, sent } = echo()
    const search = api.endpoint('POST /search')
    const queries = client()
    const query = (text: string, sentAt: number) =>
      search.query({ json: { text, sentAt } }, { key: () => [...search.key.prefix, { text }] })
    expect(query('a', 1).queryKey).toEqual(['POST', '/search', { text: 'a' }])

    await queries.fetchQuery(query('a', 1))
    expect(await queries.fetchQuery(query('a', 2))).toEqual({ found: '{"text":"a","sentAt":1}' })
    expect(sent).toHaveLength(1)
  })

  it('is made of what the client sends', () => {
    const plain = echo().api.endpoint('POST /search')
    const lossless = echo({ json: losslessJson }).api.endpoint('POST /search')
    const id = 9007199254740993n
    // An own codec: the text that it writes, with every digit.
    expect(lossless.key({ json: { id } })).toEqual(['POST', '/search', { jsonText: '{"id":9007199254740993}' }])
    const alone = defineEndpoint(createHttp({ json: losslessJson }).extend({ baseUrl: '/v2' }), 'POST /search')
    expect(alone.key({ json: { id } })).toEqual(lossless.key({ json: { id } }))

    // The object may change after the request; its key does not.
    const json = { q: 'a' }
    const key = plain.key({ json })
    json.q = 'b'
    expect(key).toEqual(['POST', '/search', { json: { q: 'a' } }])
  })

  it('a form follows its encoding', () => {
    const search = echo().api.endpoint('POST /search', { formEncoding: { tag: { explode: false } } })
    expect(search.key({ form: { tag: ['a', 'b'] } })).toEqual(['POST', '/search', { form: 'tag=a%2Cb' }])
    expect(search.key({ form: { tag: ['a', 'b'] } })).toEqual(search.key({ form: { tag: 'a,b' } }))
  })
})

describe('two requests that send different texts never have one key', () => {
  class Range {
    constructor(
      readonly from: number,
      readonly to: number,
    ) {}
  }
  class Hidden {
    #q: string

    constructor(q: string) {
      this.#q = q
    }

    toJSON() {
      return { q: this.#q }
    }
  }
  const values: unknown[] = [
    null, true, false, 0, -0, 1, 1.5, 1e21, Number.NaN, '', 'a', '1', 'null', '{"q":"a"}', '{"__proto__":1}',
    [], [[]], [[1], 2], [[1, 2]], [1, 2], [2, 1], [1, [2]], [undefined], [null], [''], ['1'],
    {}, { a: undefined }, { a: null }, { a: {} }, { a: [] }, { a: 1, b: 2 }, { b: 2, a: 1 }, { a: { b: 1 } }, { a: { b: '1' } },
    new Map([['q', 'a']]), new Map([['q', 'b']]), new Set(['a']), new Set(['b']), { tags: new Set(['a']) }, { tags: new Map() },
    new Range(1, 2), new Range(2, 1), { from: 1, to: 2 }, new Hidden('a'), new Hidden('b'), { q: 'a' },
    new Date(0), new Date(1), { at: new Date(0) }, { at: '1970-01-01T00:00:00.000Z' }, Object.create(null),
    JSON.parse('{"__proto__":1}'), JSON.parse('{"__proto__":2}'), JSON.parse('{"a":{"__proto__":1}}'), Object.assign([1], { extra: 2 }),
    { json: 'a' }, { jsonText: '{"__proto__":1}' }, new Uint8Array([1]), Object('a'), Object(1),
  ]
  const requests = [
    ...values.map((json) => ({ json })),
    ...['', 'a=1', 'a=1&b=2', 'null', '{}', '{"q":"a"}', '{"__proto__":1}'].map((body) => ({ body })),
    ...[{}, { a: 1 }, { a: '1', b: 2 }, { b: 2, a: '1' }, { a: ['1', '2'] }, { a: ['2', '1'] }, { a: { b: 1 } }].map((form) => ({ form })),
    ...[{ a: 1 }, { a: '1', b: 2 }, { a: ['1', '2'] }, { a: ['2', '1'] }, { a: { b: 1 } }].map((multipart) => ({ multipart })),
  ]
  /** The JSON with sorted names: the order of the fields of an object is all that may differ. */
  const sorted = (value: unknown): string => {
    if (Array.isArray(value)) return `[${value.map(sorted).join()}]`
    if (value === null || typeof value !== 'object') return JSON.stringify(value)

    return `{${Object.entries(value)
      .map(([name, v]) => `${JSON.stringify(name)}:${sorted(v)}`)
      .sort()
      .join()}}`
  }

  it('and the same text has the same key', async () => {
    const { api, sent } = echo()
    const search = api.endpoint('POST /search')
    const textOf = new Map<string, string>()
    const hashOf = new Map<string, string>()
    for (const args of requests) {
      await search(args as never)
      const [kind] = Object.keys(args) as [string]
      // The boundary of a multipart body is new for each request.
      const raw = (sent.at(-1) as string).replaceAll(/-{4,}[\w-]+/g, 'boundary')
      const text = `${kind} ${kind === 'json' ? sorted(JSON.parse(raw)) : raw}`
      const hash = hashKey(search.key(args as never))
      expect(textOf.get(hash) ?? text).toBe(text)
      expect(hashOf.get(text) ?? hash).toBe(hash)
      textOf.set(hash, text)
      hashOf.set(text, hash)
    }
    expect(textOf.size).toBeGreaterThan(50)
  })
})

describe('`invalidateQueries` with the key of a search', () => {
  it.each([
    ['json', { json: { q: 'a', at: new Date(0) } }, { json: { q: 'a', at: new Date(1) } }],
    ['a class in json', { json: { tags: new Set(['a']), page: 1 } }, { json: { tags: new Set(['a']), page: 2 } }],
    ['a form', { form: { q: 'a' } }, { form: { q: 'b' } }],
    ['a multipart form', { multipart: { q: 'a' } }, { multipart: { q: 'b' } }],
    ['a text', { body: 'a' }, { body: 'b' }],
  ])('finds its query and no other: %s', async (_, args, other) => {
    const search = echo().api.endpoint('POST /search')
    const queries = client()
    await queries.fetchQuery(search.query(args as never))
    await queries.fetchQuery(search.query(other as never))
    await queries.invalidateQueries({ queryKey: search.key(args as never) })

    const stale = (key: readonly unknown[]) => queries.getQueryState(key)?.isInvalidated
    expect(stale(search.key(args as never))).toBe(true)
    expect(stale(search.key(other as never))).toBe(false)
  })
})

describe('a body that cannot be compared', () => {
  const file = () => new File(['x'], 'a.txt')
  const cyclic: Record<string, unknown> = {}
  cyclic.self = cyclic

  it.each([
    ['a file', { multipart: { file: file() } }],
    ['bytes', { body: new Uint8Array([1]) }],
    ['a value that JSON refuses', { json: cyclic }],
  ])('%s: the key stays without it, and a warning asks for a key once', (_, args) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const upload = echo().api.endpoint('POST /scan')
    expect(upload.query(args, { key: (base) => [...base, { file: 1 }] }).queryKey).toEqual(['POST', '/scan', { file: 1 }])
    expect(warn).not.toHaveBeenCalled()

    expect(upload.query(args).queryKey).toEqual(['POST', '/scan'])
    upload.query(args)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[0]).toContain('the body of "POST /scan" is not in its query key')
    warn.mockRestore()
  })
})
