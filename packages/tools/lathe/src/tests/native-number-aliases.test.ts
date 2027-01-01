// A native module writes each spec number in the cross-target alias the native compiler reads as a native type:
// OpenAPI `integer` → `Int`, `number` → `Double`, both declared (`type Int = number`) only when used.
//
// A plain `number` field in a decoded type is an INTEGER natively, so a fractional value fails the whole decode — and
// the native compiler names every such field. A stream event has no response schema to settle it, so before this a
// generated stream module carried that warning for every number field (`Line.n`, `RoomEvent.at`), and a spec `number`
// field really did fail to decode `1.5`. The spec already says which it is; the generator now says it too.
import { createModuleIndex } from '@pyreon/native-compiler'
import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable, transform, validateKotlin, validateKotlinFiles, validateSwiftFilesWithStubs, validateSwiftWithStubs } from './native-plugins'
import { resolveConfig } from '../core/config'
import { generate } from '../core/generate'

const SPEC = JSON.stringify({
  openapi: '3.1.0',
  info: { title: 'Ticks', version: '1.0.0' },
  paths: {
    '/ticks': {
      get: {
        operationId: 'tailTicks',
        tags: ['ticks'],
        responses: { 200: { content: { 'application/x-ndjson': { itemSchema: { $ref: '#/components/schemas/Tick' } } } } },
      },
    },
  },
  components: {
    schemas: {
      Tick: {
        type: 'object',
        required: ['seq', 'price'],
        properties: { seq: { type: 'integer' }, price: { type: 'number' }, note: { type: 'string' } },
      },
    },
  },
})

const out = generate(SPEC, resolveConfig({ input: 'x', target: 'multiplatform' }))

const ticks = (): string => {
  const f = out.files.find((x) => x.path === 'ticks.native.tsx')
  if (!f) throw new Error(`no ticks.native.tsx; have ${out.files.map((x) => x.path).join(', ')}`)
  return f.contents
}

describe('native number fields are written as the spec types them', () => {
  it('integer → Int, number → Double, each alias declared once', () => {
    const src = ticks()
    expect(src).toMatch(/^type Int = number$/m)
    expect(src).toMatch(/^type Double = number$/m)
    expect(src).toMatch(/\bseq: Int\b/)
    expect(src).toMatch(/\bprice: Double\b/)
  })

  for (const target of ['swift', 'kotlin'] as const) {
    it(`${target}: zero warnings, a 64-bit integer and a Double field, and it compiles`, () => {
      const r = transform(ticks(), { target })
      expect(r.warnings).toEqual([])
      expect(r.code).toContain(target === 'swift' ? 'var seq: Int' : 'var seq: Long')
      expect(r.code).toContain('var price: Double')
      if (target === 'swift' && isSwiftcAvailable()) {
        const v = validateSwiftWithStubs(r.code)
        expect(v.ok, v.ok ? '' : v.error).toBe(true)
      }
      if (target === 'kotlin' && isKotlincAvailable()) {
        const v = validateKotlin(r.code)
        expect(v.ok, v.ok ? '' : v.error).toBe(true)
      }
    }, 180_000)
  }
})

// Every client declares the alias for itself, and an app compiles all of them together (#5931). An answer that is read through
// a schema (`City`) has the types of the schema. A result, a body and an event of a stream have only the alias.
describe('two clients of one app, each with fractions', () => {
  const number = { type: 'number' }
  const integer = { type: 'integer' }
  const json = (schema: object) => ({ content: { 'application/json': { schema } } })
  const ok = (content: object) => ({ 200: { description: 'ok', ...content } })

  /** The types that the operations of one client name, with the fields of each. */
  const typesOf = (model: string) => ({
    [model]: { id: integer, lat: number, name: { type: 'string' }, heights: { type: 'array', items: number } },
    [`${model}Tick`]: { seq: integer, price: number, isLast: { type: 'boolean' } },
    [`Add${model}Body`]: { lat: number, people: integer },
    [`Add${model}Result`]: { price: number, all: { type: 'array', items: number } },
  })
  const objects = (model: string) => Object.fromEntries(Object.entries(typesOf(model)).map(([name, properties]) => [name, { type: 'object', required: Object.keys(properties).slice(0, 2), properties }]))
  const pathsOf = (model: string, tag: string) => {
    const all = objects(model)

    return {
      [`/${tag}`]: {
        get: { operationId: `list${model}`, tags: [tag], responses: ok(json({ type: 'array', items: { $ref: `#/components/schemas/${model}` } })) },
        post: { operationId: `add${model}`, tags: [tag], requestBody: { required: true, ...json(all[`Add${model}Body`]!) }, responses: ok(json(all[`Add${model}Result`]!)) },
      },
      [`/${tag}/live`]: {
        get: { operationId: `watch${model}`, tags: [tag], responses: ok({ content: { 'application/x-ndjson': { itemSchema: { $ref: `#/components/schemas/${model}Tick` } } } }) },
      },
    }
  }
  const schemasOf = (model: string) => Object.fromEntries(Object.entries(objects(model)).filter(([name]) => !name.startsWith('Add')))
  const app = generate(
    JSON.stringify({
      openapi: '3.1.0',
      info: { title: 'Places', version: '1.0.0' },
      servers: [{ url: 'https://api.example.com' }],
      paths: { ...pathsOf('City', 'cities'), ...pathsOf('Venue', 'venues') },
      components: { schemas: { ...schemasOf('City'), ...schemasOf('Venue') } },
    }),
    resolveConfig({ input: 'x', target: 'multiplatform' }),
  )
  const sources = new Map(app.files.map((f) => [`/app/src/gen/${f.path}`, f.contents]))
  const clients = [...sources.keys()].filter((path) => path.endsWith('.native.tsx'))
  const compile = (target: 'swift' | 'kotlin', compiledModules = clients) => {
    const moduleIndex = createModuleIndex({ compiledModules, readModule: (path) => sources.get(path) })

    return compiledModules.map((filename) => transform(sources.get(filename)!, { target, filename, moduleIndex, compiledModules }))
  }

  /** What native code calls a type of the spec. */
  const nativeType = (schema: { type: string; items?: { type: string } }, target: 'swift' | 'kotlin'): string => {
    if (schema.items !== undefined) return target === 'swift' ? `[${nativeType(schema.items, target)}]` : `List<${nativeType(schema.items, target)}>`
    const names = { integer: ['Int', 'Long'], number: ['Double', 'Double'], string: ['String', 'String'], boolean: ['Bool', 'Boolean'] }[schema.type]!

    return names[target === 'swift' ? 0 : 1]!
  }

  it('both declare `Double`', () => {
    expect(clients.length).toBe(2)
    for (const path of clients) expect(sources.get(path)).toMatch(/^type Double = number$/m)
  })

  for (const target of ['swift', 'kotlin'] as const) {
    it(`${target}: every field has the type of the spec, with no warning`, () => {
      const out = compile(target)
      expect(out.flatMap(({ warnings }) => warnings)).toEqual([])
      const code = out.map((r) => r.code).join('\n\n')
      for (const [name, properties] of Object.entries({ ...typesOf('City'), ...typesOf('Venue') })) {
        const from = code.search(new RegExp(`(?:struct|data class) ${name}\\b`))
        const text = code.slice(from, code.indexOf('\n\n', from))
        const found = Object.keys(properties).map((field) => [field, new RegExp(`var ${field}: ([^?\\s,)]+)`).exec(text)?.[1]])
        expect(Object.fromEntries(found), name).toEqual(Object.fromEntries(Object.entries(properties).map(([field, schema]) => [field, nativeType(schema, target)])))
      }
    })

    it(`${target}: a client is the same alone and beside the other one`, () => {
      expect(compile(target).map((r) => r.code)).toEqual(clients.map((path) => compile(target, [path])[0]!.code))
    })

    it.runIf(target === 'swift' ? isSwiftcAvailable() : isKotlincAvailable())(`${target}: they compile as one app`, async () => {
      const codes = compile(target).map((r) => r.code)
      const v = await (target === 'swift' ? validateSwiftFilesWithStubs(codes) : validateKotlinFiles(codes))
      expect(v.ok, v.ok ? '' : v.error).toBe(true)
    }, 180_000)
  }
})
