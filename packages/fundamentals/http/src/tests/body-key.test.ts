import { createHash } from 'node:crypto'
import { h } from '@pyreon/core'
import { QueryClient, QueryClientProvider, hashKey, useQuery } from '@pyreon/query'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { bodyDigest, digestText } from '../body-key'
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

describe('the examples that the web, generated clients and the native runtimes share', () => {
  it.each(vectors.texts)('digest of %j', ({ text, digest }) => {
    expect(digestText(text)).toBe(digest)
  })

  it('is the start of the SHA-256, for every length up to three blocks', () => {
    for (let length = 0; length <= 192; length++) {
      const text = 'é'.repeat(length % 5) + 'a'.repeat(length)
      expect(digestText(text)).toBe(createHash('sha256').update(text).digest('hex').slice(0, 32))
    }
  })

  // The last bit of `**` may differ between browsers: an error of about 2^-18 here.
  it('its constants are the same in every browser: no root is near the edge to the next one', () => {
    const primes = Array.from({ length: 310 }, (_, i) => i + 2).filter((n) => {
      for (let by = 2; by * by <= n; by++) if (n % by === 0) return false

      return true
    })
    const roots = [...primes.slice(0, 8).map((p) => p ** (1 / 2)), ...primes.map((p) => p ** (1 / 3))]
    const toEdge = roots.map((root) => Math.abs(root * 2 ** 32 - Math.round(root * 2 ** 32)))

    expect(primes).toHaveLength(64)
    expect(Math.min(...toEdge)).toBeGreaterThan(2 ** -12)
  })

  it.each(vectors.bodies)('body $name', ({ body, digest }) => {
    expect(bodyDigest(body)).toBe(digest)
  })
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
      { params, body: bodyDigest({ json: { q: 'a' } }) },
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

  it('the text of the body is not in the key', () => {
    const search = echo().api.endpoint('POST /search')
    const text = 'a phrase that must stay out'
    for (const args of [{ json: { text } }, { form: { text } }, { multipart: { text } }, { body: text }]) {
      const hash = hashKey(search.key(args))
      expect(hash).toMatch(/^\["POST","\/search",\{"body":"[0-9a-f]{32}"\}\]$/)
      expect(hash).not.toContain('phrase')
    }
  })

  it('is made of the text that the client sends', () => {
    const plain = echo().api.endpoint('POST /search')
    const lossless = echo({ json: losslessJson }).api.endpoint('POST /search')
    const id = 9007199254740993n
    expect(lossless.key({ json: { id } })).not.toEqual(lossless.key({ json: { id: id + 1n } }))
    // The codec writes both as the number 5.
    expect(lossless.key({ json: { id: 5n } })).toEqual(plain.key({ json: { id: 5 } }))
    const alone = defineEndpoint(createHttp({ json: losslessJson }).extend({ baseUrl: '/v2' }), 'POST /search')
    expect(alone.key({ json: { id: 5n } })).toEqual(plain.key({ json: { id: 5 } }))

    const sets = { parse: JSON.parse, stringify: (v: unknown) => JSON.stringify(v, (_, x: unknown) => (x instanceof Set ? [...x] : x)) }
    const custom = echo({ json: sets }).api.endpoint('POST /search')
    expect(custom.key({ json: { tags: new Set(['a']) } })).not.toEqual(custom.key({ json: { tags: new Set(['b']) } }))
  })

  it('tells apart what a sorted copy could lose', () => {
    const key = (json: unknown) => bodyDigest({ json })
    expect(key(JSON.parse('{"__proto__":1}'))).not.toBe(key(JSON.parse('{"__proto__":2}')))
    expect(key([1, 2])).not.toBe(key([2, 1]))
    expect(key(new Date(0))).not.toBe(key(new Date(1)))
    expect(key({ a: undefined })).toBe(key({}))
    expect(key(null)).not.toBe(key({}))
    expect(bodyDigest({ body: '{}' })).not.toBe(key({}))
  })

  it('a form follows its encoding, and the order of a repeated field counts', () => {
    const search = echo().api.endpoint('POST /search', { formEncoding: { tag: { explode: false } } })
    expect(search.key({ form: { tag: ['a', 'b'] } })).toEqual(search.key({ form: { tag: 'a,b' } }))
    expect(bodyDigest({ form: { tag: ['a', 'b'] } })).not.toBe(bodyDigest({ form: { tag: ['b', 'a'] } }))
    expect(bodyDigest({ form: { a: 1, b: 2 } })).toBe(bodyDigest({ form: { b: 2, a: 1 } }))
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

  it('a multipart body of texts is in the key', () => {
    const digest = bodyDigest({ multipart: { b: '2', a: { x: 1 } } })
    expect(digest).toBe(bodyDigest({ multipart: { a: { x: 1 }, b: '2' } }))
    expect(digest).not.toBe(bodyDigest({ multipart: { b: '2', a: { x: 2 } } }))
  })
})
