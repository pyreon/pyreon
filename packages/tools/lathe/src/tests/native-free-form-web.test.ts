// @vitest-environment happy-dom
/**
 * A web app with `target: 'multiplatform'` runs the `.native.tsx` module as well, and the schema there checks every
 * answer. Free-form JSON and `null` stood in it as `string()`, so a correct answer was refused, and the component of
 * the operation stayed at its loading state.
 */
import { h, type VNodeChild } from '@pyreon/core'
import { QueryClient, QueryClientProvider } from '@pyreon/query'
import { mount } from '@pyreon/runtime-dom'
import { cleanEmitted, emitToDisk } from './helpers/emit-to-disk'

type DataComponent = (props: { children: (thing: unknown) => VNodeChild }) => VNodeChild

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

// No type to decode into, or an answer that natively looks like none.
const withoutComponent = ['any value', 'only `null`']

const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
})

afterAll(() => cleanEmitted('native-free-form'))

function serverAnswers(answer: unknown): void {
  globalThis.fetch = (async () => new Response(JSON.stringify(answer), { headers: { 'content-type': 'application/json' } })) as typeof fetch
}

/** What the component hands to its children at the end, for an answer of the server. */
async function shown(component: DataComponent, answer: unknown): Promise<unknown> {
  serverAnswers(answer)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const host = document.createElement('div')
  let last: unknown = 'never called'
  const dispose = mount(
    h(QueryClientProvider, { client }, () =>
      h(component, {
        children: (thing) => {
          last = thing
          return null
        },
      }),
    ),
    host,
  )
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0))
  dispose()
  client.clear()

  return last
}

describe.each(['zod', 'pyreon'] as const)('free-form JSON in a native module, on the web, with %s', (validator) => {
  const config = { target: 'multiplatform', validator, plugins: ['schemas', 'client', 'queries'] } as const
  const folder = (name: string): string => `native-free-form/${validator}-${name.replace(/[^a-z]+/gi, '-')}`

  it.each(SHAPES)('%s, in a field', async (name, schema, values) => {
    const out = emitToDisk(folder(`${name}-field`), spec({ type: 'object', properties: { f: schema }, required: ['f'] }), config)
    const { GetThingData } = await out.load<{ GetThingData: DataComponent }>('things.native.tsx')
    for (const value of values) expect(await shown(GetThingData, { f: value })).toEqual({ f: value })
  })

  it.each(SHAPES.filter(([name]) => !withoutComponent.includes(name)))('%s, as the whole answer', async (name, schema, values) => {
    const out = emitToDisk(folder(`${name}-whole`), spec(schema), config)
    const { GetThingData } = await out.load<{ GetThingData: DataComponent }>('things.native.tsx')
    for (const value of values) expect(await shown(GetThingData, value)).toEqual(value)
  })

  it.each(SHAPES.filter(([name]) => withoutComponent.includes(name)))('%s, as the whole answer: the endpoint gives it as it is, and there is no component', async (name, schema, values) => {
    const out = emitToDisk(folder(`${name}-whole`), spec(schema), config)
    const things = await out.load<{ getThing: () => Promise<unknown> }>('things.native.tsx')
    expect(Object.keys(things)).toEqual(['getThing'])
    for (const value of values) {
      serverAnswers(value)
      expect(await things.getThing()).toEqual(value)
    }
  })
})
