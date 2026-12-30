/**
 * Every generated client must resolve a request to the SAME URL and the SAME
 * cache key, whichever HTTP library is underneath.
 *
 * This is the test that makes the duplicated URL logic in `client-runtime.ts`
 * safe. That duplication exists for a reason (a project that chose axios did
 * so to NOT depend on `@pyreon/http`), but duplication drifts, and drift here
 * is invisible: the generated code compiles, the app renders, and the only
 * symptom is a request going somewhere slightly different than it did before
 * someone changed one word in a config file.
 *
 * So `@pyreon/http`'s own `buildUrl` is the ORACLE and the emitted one is
 * compared against it, rather than against a table of expectations written by
 * the same person who wrote the implementation — a table can only ever confirm
 * that the author agrees with themselves.
 *
 * The matrix is chosen from where these libraries actually disagree:
 *
 *   - a leading-slash path under a based URL (axios and ky RESOLVE, discarding
 *     the base's own path segment; `@pyreon/http` PREFIXES)
 *   - `undefined` / `null` query values (a naive `URLSearchParams` build
 *     serializes the text `"undefined"`)
 *   - array query values (repeat the key, not `a,b`)
 *   - a path parameter containing `/`, `?` or `#` (must not break its segment)
 *
 * The emitted source is EXECUTED, not string-matched: a `toContain` assertion
 * on generated code proves the emitter wrote what the emitter meant to write
 * and nothing about whether it is correct.
 */
import {
  buildUrl as oracleBuildUrl,
  createHttp,
  encodeCookies as oracleEncodeCookies,
  encodeForm as oracleEncodeForm,
  type FormFieldEncoding,
  type FormValue,
  type QueryStyle,
  type QueryValue,
} from '@pyreon/http'
import { join } from 'node:path'
import vectors from '../../../../fundamentals/http/src/tests/body-key-vectors.json'
import { ADAPTER_CLIENTS, cleanGenerated, writeGenerated } from './helpers/adapter-fixture'

interface ClientModule {
  buildUrl: (
    base: string | undefined,
    path: string,
    params: Record<string, string | number> | undefined,
    query: Record<string, QueryValue> | undefined,
    styles?: Record<string, QueryStyle>,
  ) => string
  api: { endpoint: (spec: string, config?: { response?: unknown }) => never }
  KEY_SCOPE: string | undefined
}

const modules = new Map<string, ClientModule>()

beforeAll(async () => {
  for (const client of ADAPTER_CLIENTS) {
    const dir = writeGenerated(client)
    modules.set(client, (await import(join(dir, 'client.ts'))) as ClientModule)
  }
})

afterAll(() => {
  cleanGenerated()
})

/**
 * Cases where a hand-rolled URL builder, or one of these libraries' defaults,
 * gets it wrong. Each is a real reported bug shape somewhere.
 */
const CASES: {
  name: string
  base: string
  path: string
  params?: Record<string, string | number>
  query?: Record<string, QueryValue>
  styles?: Record<string, QueryStyle>
}[] = [
  { name: 'plain path', base: 'https://api.test/v1', path: '/books' },
  { name: 'base with trailing slash', base: 'https://api.test/v1/', path: '/books' },
  { name: 'path without leading slash', base: 'https://api.test/v1', path: 'books' },
  { name: 'no base at all', base: '', path: '/books' },
  {
    name: 'path parameter',
    base: 'https://api.test/v1',
    path: '/books/:id',
    params: { id: 'abc' },
  },
  {
    name: 'path parameter containing a slash',
    base: 'https://api.test/v1',
    path: '/books/:id',
    params: { id: 'a/b' },
  },
  {
    name: 'path parameter containing a query delimiter',
    base: 'https://api.test/v1',
    path: '/books/:id',
    params: { id: 'a?b#c' },
  },
  {
    // A BOOLEAN path parameter is unsupported on every client — `@pyreon/http`
    // types params as `string | number` and the adapters match it, so the same
    // spec cannot typecheck under one `client` and fail under another.
    name: 'numeric path parameters',
    base: 'https://api.test/v1',
    path: '/books/:id/:page',
    params: { id: 7, page: 2 },
  },
  {
    name: 'query values',
    base: 'https://api.test/v1',
    path: '/books',
    query: { q: 'dune', limit: 10 },
  },
  {
    name: 'nullish query values are DROPPED',
    base: 'https://api.test/v1',
    path: '/books',
    query: { q: 'dune', missing: undefined, empty: null },
  },
  {
    name: 'array query repeats the key',
    base: 'https://api.test/v1',
    path: '/books',
    query: { tag: ['a', 'b'] },
  },
  {
    name: 'array query containing a nullish member',
    base: 'https://api.test/v1',
    path: '/books',
    // `QueryValue` forbids a nullish ARRAY MEMBER, and both implementations
    // skip one anyway. The cast is deliberate: the types cannot stop a value
    // arriving from untyped JS, and this asserts the defensive branch agrees
    // on both sides rather than one dropping it and the other writing "null".
    query: { tag: ['a', null, 'b'] as unknown as QueryValue },
  },
  {
    name: 'query value needing encoding',
    base: 'https://api.test/v1',
    path: '/books',
    query: { q: 'a b&c=d' },
  },
  {
    name: 'path that already carries a query string',
    base: 'https://api.test/v1',
    path: '/books?sort=asc',
    query: { q: 'dune' },
  },
  {
    name: 'absolute path ignores the base',
    base: 'https://api.test/v1',
    path: 'https://other.test/books',
  },
  { name: 'false and zero survive', base: 'https://api.test', path: '/x', query: { a: 0, b: false } },
  // Object query parameters and OpenAPI styles (audit A10/B2) — every style
  // on both collection shapes, so the adapters' serializer cannot drift.
  { name: 'object query, default brackets', base: 'https://api.test', path: '/x', query: { f: { s: 'open', n: 1 } } },
  ...(['form', 'spaceDelimited', 'pipeDelimited', 'tabDelimited', 'deepObject'] as const).flatMap((style) =>
    [true, false].map((explode) => ({
      name: `style ${style} explode=${explode}`,
      base: 'https://api.test',
      path: '/x',
      query: { ids: [1, 'a b', 3], f: { a: 1, b: ['x', 'y'] } },
      styles: { ids: { style, explode }, f: { style, explode } },
    })),
  ),
  // `\:` is a LITERAL colon (a custom verb) — not a second parameter.
  { name: 'escaped literal colon', base: 'https://api.test', path: '/v1/:name\\:cancel', params: { name: 'a/b' } },
]

describe('adapter URL parity — @pyreon/http is the oracle', () => {
  for (const client of ADAPTER_CLIENTS) {
    describe(client, () => {
      for (const c of CASES) {
        it(c.name, () => {
          const mod = modules.get(client)
          if (!mod) throw new Error(`no module for ${client}`)
          const expected = oracleBuildUrl(c.base, c.path, c.params, c.query, c.styles)
          expect(mod.buildUrl(c.base, c.path, c.params, c.query, c.styles)).toBe(expected)
        })
      }
    })
  }

  it('a missing path parameter THROWS rather than leaving a literal `:id`', () => {
    for (const client of ADAPTER_CLIENTS) {
      const mod = modules.get(client)
      if (!mod) throw new Error(`no module for ${client}`)
      // A silently-malformed request is far harder to diagnose than a throw,
      // and `@pyreon/http` throws here too.
      expect(() => mod.buildUrl('https://api.test', '/books/:id', undefined, undefined)).toThrow(
        /needs the parameter "id"/,
      )
    }
  })
})

describe('adapter cache keys are identical to @pyreon/http', () => {
  it('the same endpoint produces the same key shape on every client', async () => {
    // A different key shape would make the generated `keys.ts` — which is
    // emitted IDENTICALLY for every client — match nothing, so an
    // invalidateQueries after a mutation would silently refresh no query.
    for (const client of ADAPTER_CLIENTS) {
      const mod = modules.get(client)
      if (!mod) throw new Error(`no module for ${client}`)
      // The generated client namespaces its keys (audit E1); the oracle is
      // configured with the SAME scope, so the shapes must agree exactly.
      expect(typeof mod.KEY_SCOPE, client).toBe('string')
      const oracle = createHttp({ baseUrl: 'https://api.test', keyScope: mod.KEY_SCOPE }).endpoint(
        'GET /books/:id',
      )
      const ep = mod.api.endpoint('GET /books/:id') as unknown as {
        method: string
        path: string
        key: ((args?: unknown) => unknown) & { prefix: unknown }
        query: (args?: unknown) => { queryKey: unknown }
      }
      expect(ep.method, client).toBe(oracle.method)
      expect(ep.path, client).toBe(oracle.path)
      expect(ep.key.prefix, client).toEqual(oracle.key.prefix)
      expect(ep.key({ params: { id: '1' } }), client).toEqual(oracle.key({ params: { id: '1' } }))
      expect(ep.query({ params: { id: '1' } }).queryKey, client).toEqual(
        oracle.query({ params: { id: '1' } }).queryKey,
      )
    }
  })
})

describe('adapter body encoders are byte-identical to @pyreon/http', () => {
  // The emitted `encodeForm` / `encodeCookies` duplicate `@pyreon/http`'s for
  // the same reason `buildUrl` does, and are held to the same oracle: a
  // different form encoding per `client` setting would send a different
  // request BODY for the same spec.
  const FORM_CASES: { name: string; fields: Record<string, FormValue>; enc?: Record<string, FormFieldEncoding> }[] = [
    { name: 'scalars and nullish', fields: { a: 1, b: true, c: 'x y', d: null, e: undefined } },
    { name: 'exploded array', fields: { t: ['a', 'b'] } },
    { name: 'comma array', fields: { t: ['a', 'b'] }, enc: { t: { explode: false } } },
    { name: 'pipe / space', fields: { p: ['a', 'b'], s: ['c', 'd'] }, enc: { p: { style: 'pipeDelimited' }, s: { style: 'spaceDelimited' } } },
    { name: 'tab (Swagger 2 tsv)', fields: { t: ['a', 'b c'] }, enc: { t: { style: 'tabDelimited' } } },
    {
      name: 'deepObject (Stripe)',
      fields: { metadata: { k: 'v', n: 1 }, items: [{ price: 'p', qty: 2 }], expand: ['a'] },
      enc: { metadata: { style: 'deepObject' }, items: { style: 'deepObject' }, expand: { style: 'deepObject' } },
    },
    { name: 'exploded object', fields: { o: { a: 1, b: null } } },
    { name: 'non-exploded object', fields: { o: { a: 1, b: 'x' } }, enc: { o: { explode: false } } },
    { name: 'nested under default style', fields: { o: { a: { b: 1 } }, l: [{ x: 1 }] } },
    { name: 'a Date', fields: { at: new Date('2026-01-02T03:04:05.000Z') } },
  ]

  for (const c of FORM_CASES) {
    it(`form: ${c.name}`, () => {
      const expected = oracleEncodeForm(c.fields, c.enc).toString()
      for (const client of ADAPTER_CLIENTS) {
        const mod = modules.get(client) as unknown as { encodeForm: typeof oracleEncodeForm }
        expect(mod.encodeForm(c.fields, c.enc).toString(), client).toBe(expected)
      }
    })
  }

  it('cookies', () => {
    const cookies = { a: 'x;y', b: null, c: 1, d: true }
    for (const client of ADAPTER_CLIENTS) {
      const mod = modules.get(client) as unknown as { encodeCookies: typeof oracleEncodeCookies }
      expect(mod.encodeCookies(cookies), client).toBe(oracleEncodeCookies(cookies))
    }
  })
})

describe('a body is in the key of every adapter as it is in @pyreon/http', () => {
  type Args = { query?: Record<string, QueryValue>; json?: unknown; form?: Record<string, unknown>; multipart?: Record<string, Blob> }
  interface BodyKeys {
    api: { endpoint: (spec: string) => { key: (args?: Args) => unknown; query: (args?: Args) => { queryKey: unknown } } }
  }
  const each = (check: (mod: BodyKeys, client: string) => void) => {
    for (const client of ADAPTER_CLIENTS) check(modules.get(client) as unknown as BodyKeys, client)
  }

  it('the shared examples', () => {
    each((mod, client) => {
      for (const { name, body, scope } of vectors.bodies) {
        const [, , , got] = mod.api.endpoint('POST /search').key(body as Args) as unknown[]
        expect(got, `${client}: ${name}`).toEqual(scope)
      }
    })
  })

  it('the whole key, and a file asks for one', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const args: Args = { query: { page: 1 }, json: { q: 'a', at: new Date(0), tags: new Set(['a']) } }
    const named: Args = { json: JSON.parse('{"__proto__":1}') as unknown }
    each((mod, client) => {
      const scope = (modules.get(client) as ClientModule).KEY_SCOPE
      const oracle = createHttp({ keyScope: scope }).endpoint('POST /search')
      const search = mod.api.endpoint('POST /search')
      for (const a of [args, named, { form: { t: ['b', 'a'] } }]) expect(search.query(a).queryKey, client).toEqual(oracle.query(a as never).queryKey)
      expect(warn, client).not.toHaveBeenCalled()
      expect(search.query({ multipart: { file: new Blob(['x']) } }).queryKey, client).toEqual([scope, 'POST', '/search'])
      expect(warn.mock.calls.splice(0), client).toEqual([[expect.stringContaining('the body of "POST /search" is not in its query key')]])
    })
    warn.mockRestore()
  })
})
