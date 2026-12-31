/**
 * What a native module writes in place stays in proportion to the spec.
 *
 * PMTC has a type only for a named object with fields, so a union, a list or a map model is written out wherever it is
 * used, and with zod every referenced model is nested in the schema. Models that refer to each other multiply there.
 */
import { afterAll, describe, expect, it } from 'vitest'
import { resolveConfig } from '../core/config'
import { generate } from '../core/generate'
import { cleanupGenerated, issuesOf, loadGeneratedSchemas } from './helpers/generated-schemas'

type Schema = Record<string, unknown>

const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` })
const object = (properties: Schema, required?: string[]): Schema => ({ type: 'object', properties, ...(required ? { required } : {}) })
const text = { type: 'string' }
const times = <T>(n: number, make: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => make(i))

const spec = (schemas: Record<string, Schema>): string =>
  JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'T', version: '1' },
    servers: [{ url: 'https://api.test' }],
    paths: {
      '/x': {
        get: {
          operationId: 'getX',
          responses: { 200: { description: 'ok', content: { 'application/json': { schema: ref(Object.keys(schemas)[0] as string) } } } },
        },
      },
    },
    components: { schemas },
  })

const native = (schemas: Record<string, Schema>, validator: 'pyreon' | 'zod' = 'pyreon') => {
  const { doc, files } = generate(spec(schemas), resolveConfig({ input: 'x', target: 'multiplatform', validator, plugins: ['types', 'schemas', 'client'] }))

  return {
    models: doc.models.map((m) => m.name),
    notes: doc.notes.filter((n) => n.code === 'native-large-schema').map((n) => n.message),
    module: files.filter((f) => f.path.endsWith('.native.tsx')).map((f) => f.contents).join('\n'),
  }
}

/** `count` unions of inline objects, each of them with an object that leads to each union. */
const unions = (count: number): Record<string, Schema> =>
  Object.fromEntries(
    times(count, (i) => [`U${i}`, { oneOf: times(count, (j) => object({ kind: { type: 'string', enum: [`to${j}`] }, arg: ref(`U${j}`) }, ['kind'])) }]),
  )

/** `levels` models, each with two fields of the next one. */
const chain = (levels: number): Record<string, Schema> =>
  Object.fromEntries([
    ...times(levels, (i) => [`D${i}`, object({ a: ref(`D${i + 1}`), b: ref(`D${i + 1}`) })]),
    [`D${levels}`, object({ v: text })],
  ])

afterAll(() => cleanupGenerated())

describe('an inline object in a union that leads back to the union has a name', () => {
  const FILTER = {
    Filter: { oneOf: [object({ and: { type: 'array', items: ref('Filter') } }, ['and']), object({ field: text, equals: text }, ['field', 'equals'])] },
  }

  it('after what tells it apart, and only the objects on the way back', () => {
    expect(native(FILTER).models).toEqual(['Filter', 'FilterAnd'])
    expect(native(unions(2)).models).toEqual(['U0', 'U1', 'U0To0', 'U0To1', 'U1To0', 'U1To1'])
  })

  it('a union that leads nowhere back keeps its objects inline', () => {
    expect(native({ A: object({ one: ref('U'), two: ref('U') }), U: { oneOf: [object({ a: text }), object({ b: text })] } }).models).toEqual(['A', 'U'])
  })

  for (const validator of ['pyreon', 'zod'] as const) {
    it(`${validator}: the web schema checks every depth`, async () => {
      const { schemas } = await loadGeneratedSchemas(spec(FILTER), validator, 'native-size')
      expect(issuesOf(schemas.Filter, { and: [{ and: [{ field: 'a', equals: 'b' }] }] })).toEqual([])
      expect(issuesOf(schemas.Filter, { and: [{ and: [{ field: 'a' }] }] }).length).toBeGreaterThan(0)
    }, 60_000)
  }

  it('the native module grows with the spec', () => {
    expect(native(unions(4)).module.length).toBeLessThan(40_000)
    expect(native(unions(10)).module.length).toBeLessThan(250_000)
  })

  it('a large object in a model used more than once has a name', () => {
    const level = (i: number): Schema => ({ oneOf: [object({ [`a${i}`]: ref(`L${i + 1}`) }), object({ [`b${i}`]: ref(`L${i + 1}`) })] })
    const levels = (n: number): Record<string, Schema> => ({ ...Object.fromEntries(times(n, (i) => [`L${i}`, level(i)])), [`L${n}`]: object({ v: text }) })
    expect(native(levels(3)).models).toEqual(['L0', 'L1', 'L2', 'L3'])
    expect(native(levels(12)).module.length).toBeLessThan(200_000)
  })
})

describe('a zod schema nests the models it refers to while it stays small', () => {
  it('nested, without a note', () => {
    const { module, notes } = native(chain(4), 'zod')
    expect(module).toMatch(/D3 = zodSchema\(z\.object\(\{\s*a: z\.object\(/)
    expect(notes).toEqual([])
  })

  it('named past the limit, with a note that says which models and how large', () => {
    const { module, notes } = native(chain(14), 'zod')
    expect(module).toMatch(/D0 = zodSchema\(z\.object\(\{\s*a: D1\.optional\(\)/)
    expect(module).toMatch(/D13 = zodSchema\(z\.object\(\{\s*a: z\.object\(/)
    expect(module.length).toBeLessThan(1_500_000)
    expect(notes).toHaveLength(1)
    expect(notes[0]).toContain('`D0`')
    expect(notes[0]).toContain('more than 10,000 types')
  })

  it('the default validator names them at any size, so there is no note', () => {
    expect(native(chain(14)).notes).toEqual([])
  })
})

describe('models that multiply without an object to name are refused', () => {
  /** Unions of lists, each of every union: nothing in them has a native name. */
  const lists = (count: number): Record<string, Schema> =>
    Object.fromEntries(times(count, (i) => [`U${i}`, { oneOf: times(count, (j) => ({ type: 'array', items: ref(`U${j}`) })) }]))

  it('by name, before anything is written', () => {
    expect(() => native(lists(12))).toThrow(/\[Pyreon\] lathe: the model `U0` is too large for a native module: .*more than 100,000 types/)
  })

  it('a few of them are written', () => {
    expect(native(lists(3)).models).toEqual(['U0', 'U1', 'U2'])
  })

  it('the web output has no such limit', () => {
    const { files } = generate(spec(lists(12)), resolveConfig({ input: 'x', plugins: ['types', 'schemas'] }))
    expect(files.length).toBeGreaterThan(0)
  })
})
