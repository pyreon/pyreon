/**
 * The `.native.tsx` module is shared source: PMTC lowers it for iOS / Android,
 * and the WEB build of the app imports the same file (`<GetThingData>` renders
 * there too). Its response schema validates every web response. A union field
 * used to be `z.string()` there whatever the union held, so a valid object,
 * number or integer-enum value failed validation on the web: every response of
 * such an operation was rejected.
 *
 * Run for real: the generated module is imported and its endpoint is called
 * against a fetch that answers with a valid body.
 */
import { cleanEmitted, emitToDisk } from './helpers/emit-to-disk'

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })

const SHAPES = {
  Circle: { type: 'object', properties: { kind: { type: 'string', enum: ['circle'] }, r: { type: 'number' } }, required: ['kind', 'r'] },
  Square: { type: 'object', properties: { kind: { type: 'string', enum: ['square'] }, side: { type: 'number' } }, required: ['kind', 'side'] },
  Leaf: { type: 'object', properties: { v: { type: 'string' } }, required: ['v'] },
}

const withField = (f: unknown): string =>
  JSON.stringify({
    openapi: '3.1.0',
    info: { title: 'U', version: '1' },
    servers: [{ url: 'https://api.test' }],
    paths: {
      '/thing': {
        get: { operationId: 'getThing', tags: ['things'], responses: { 200: { description: 'ok', content: { 'application/json': { schema: ref('Thing') } } } } },
      },
    },
    components: { schemas: { ...SHAPES, Thing: { type: 'object', properties: { id: { type: 'string' }, f }, required: ['id', 'f'] } } },
  })

const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
})

afterAll(() => cleanEmitted('native-union-web'))

/** `file` has the endpoint, and it accepts each value of the field `f`. */
async function accepts(file: string, name: string, field: unknown, values: unknown[]): Promise<void> {
  const e = emitToDisk(`native-union-web/${name.replace(/[^a-z]+/gi, '-')}`, withField(field), {
    target: 'multiplatform',
    validator: 'zod',
    plugins: ['schemas', 'client', 'queries'],
  })
  expect(e.result.files.some((f) => f.path === 'things.native.tsx')).toBe(file === 'things.native.tsx')
  const mod = await e.load<{ getThing: () => Promise<unknown> }>(file)
  for (const f of values) {
    const body = { id: '1', f }
    globalThis.fetch = (async () => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })) as typeof fetch
    await expect(mod.getThing()).resolves.toEqual(body)
  }
}

describe('a union with no native type is only in the web files, and validates there', () => {
  it.each<[string, unknown, unknown[]]>([
    [
      'a discriminated `oneOf` of two object shapes',
      { oneOf: [ref('Circle'), ref('Square')], discriminator: { propertyName: 'kind' } },
      [{ kind: 'circle', r: 1 }, { kind: 'square', side: 2 }],
    ],
    ['a string or an integer', { anyOf: [{ type: 'string' }, { type: 'integer' }] }, ['a', 3]],
  ])('%s', (name, field, values) => accepts('endpoints/things.ts', name, field, values))
})

describe('a union field in a native module validates on the web', () => {
  it.each<[string, unknown, unknown[]]>([
    ['two integer enums', { oneOf: [{ type: 'integer', enum: [1] }, { type: 'integer', enum: [2] }] }, [1, 2]],
    ['the same `$ref` twice', { anyOf: [ref('Leaf'), ref('Leaf')] }, [{ v: 'x' }]],
    ['a string or a uuid string', { anyOf: [{ type: 'string' }, { type: 'string', format: 'uuid' }] }, ['plain', '0b7e4c2a-3f5d-4c1e-9a8b-1d2c3e4f5a6b']],
  ])('%s', (name, field, values) => accepts('things.native.tsx', name, field, values))
})
