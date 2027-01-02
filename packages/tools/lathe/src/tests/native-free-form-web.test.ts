// @vitest-environment happy-dom
/**
 * Neither iOS nor Android has a type for free-form JSON, so an operation that answers with it is not in the
 * `.native.tsx` file of its tag. The web files have it, and give the app the answer as it is.
 */
import { h, type VNodeChild } from '@pyreon/core'
import { QueryClient, QueryClientProvider } from '@pyreon/query'
import { mount } from '@pyreon/runtime-dom'
import { cleanEmitted, emitToDisk } from './helpers/emit-to-disk'

type Hook = () => { data: () => unknown }

const spec = (answer: unknown): string =>
  JSON.stringify({
    openapi: '3.1.0',
    info: { title: 'T', version: '1' },
    servers: [{ url: 'https://api.test' }],
    paths: {
      '/thing': {
        get: { operationId: 'getThing', tags: ['things'], responses: { 200: { description: 'ok', content: { 'application/json': { schema: answer } } } } },
      },
    },
  })

const SHAPES: [string, unknown, unknown[]][] = [
  ['any value', {}, ['text', 5, true, null, [1, 'a'], { a: { b: 1 } }]],
  ['an object without properties', { type: 'object' }, [{}, { a: 1, b: 'x', c: null, d: [1] }]],
  ['a map of any value', { type: 'object', additionalProperties: true }, [{ a: 1, b: { c: null } }]],
  ['a map of lists', { type: 'object', additionalProperties: { type: 'array', items: {} } }, [{ a: [1, 'x'] }]],
  ['a list of any value', { type: 'array', items: {} }, [[], [1, 'a', null, { b: 1 }]]],
  ['a list of objects without properties', { type: 'array', items: { type: 'object' } }, [[{ a: 1 }, {}]]],
  ['a string or any value', { anyOf: [{ type: 'string' }, {}] }, ['a', 5]],
  ['only `null`', { type: 'null' }, [null]],
]

const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
})

afterAll(() => cleanEmitted('native-free-form'))

function serverAnswers(answer: unknown): void {
  globalThis.fetch = (async () => new Response(JSON.stringify(answer), { headers: { 'content-type': 'application/json' } })) as typeof fetch
}

/** What a component that uses the hook shows at the end, for an answer of the server. */
async function shown(useThing: Hook, answer: unknown): Promise<unknown> {
  serverAnswers(answer)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const host = document.createElement('div')
  let last: unknown = 'never called'
  const Thing = (): VNodeChild => {
    const thing = useThing()

    return (() => {
      last = thing.data()
      return null
    }) as VNodeChild
  }
  const dispose = mount(h(QueryClientProvider, { client }, () => h(Thing, {})), host)
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0))
  dispose()
  client.clear()

  return last
}

describe.each(['zod', 'pyreon'] as const)('free-form JSON on the web, with %s', (validator) => {
  const config = { target: 'multiplatform', validator, plugins: ['schemas', 'client', 'queries'] } as const
  const emit = (name: string, answer: unknown) => emitToDisk(`native-free-form/${validator}-${name.replace(/[^a-z]+/gi, '-')}`, spec(answer), config)

  it.each(SHAPES)('%s, in a field', async (name, schema, values) => {
    const out = emit(`${name}-field`, { type: 'object', properties: { f: schema }, required: ['f'] })
    expect(out.result.files.map((f) => f.path)).not.toContain('things.native.tsx')
    const { useGetThing } = await out.load<{ useGetThing: Hook }>('queries/things.ts')
    for (const value of values) expect(await shown(useGetThing, { f: value })).toEqual({ f: value })
  })

  it.each(SHAPES)('%s, as the whole answer', async (name, schema, values) => {
    const out = emit(`${name}-whole`, schema)
    // An answer without any schema is not checked anywhere, so the endpoint alone is in the native file.
    expect(out.result.files.some((f) => f.path === 'things.native.tsx')).toBe(name === 'any value')
    const { useGetThing } = await out.load<{ useGetThing: Hook }>('queries/things.ts')
    for (const value of values) expect(await shown(useGetThing, value)).toEqual(value)
  })
})
