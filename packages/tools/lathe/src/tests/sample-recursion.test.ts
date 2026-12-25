/**
 * Sample values follow the schema and end at recursion, not at a depth.
 *
 * The judge is always the GENERATED schema, imported from disk: every response,
 * error body, stream event and model of every spec in the repo, and random specs
 * whose models refer to each other freely.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { s } from '@pyreon/validate'
import { resolveConfig } from '../core/config'
import { generate } from '../core/generate'
import type { IrDocument, IrType } from '../core/ir'
import { asGeneratedValue, conforms } from '../core/sample'
import { sampleValue } from '../core/sample-value'
import { jsonLiteral } from '../emit/writer'
import { schemaExpr } from '../emit/schema'
import { cleanEmitted, emitToDisk } from './helpers/emit-to-disk'
import { cleanupGenerated, issuesOf, loadGeneratedSchemas, type StdSchema } from './helpers/generated-schemas'

const HERE = dirname(fileURLToPath(import.meta.url))
const CORPUS = join(HERE, 'fixtures', 'corpus')
const BOOKSHELF = join(HERE, '../../../../../examples/lathe-bookshelf/openapi.yaml')
const SPECS = [...readdirSync(CORPUS).filter((f) => /\.(json|ya?ml)$/.test(f)).map((f) => join(CORPUS, f)), BOOKSHELF]

type Json = Record<string, unknown>

const ref = (name: string): Json => ({ $ref: `#/components/schemas/${name}` })
const object = (properties: Json, required = Object.keys(properties)): Json => ({ type: 'object', required, properties })
const list = (items: Json, extra: Json = {}): Json => ({ type: 'array', items, ...extra })
const text = { type: 'string' }

/** A spec with one GET per entry of `responses`, answering with that schema. */
function specOf(schemas: Json, responses: Json = {}): string {
  return JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'T', version: '1' },
    servers: [{ url: 'https://api.test' }],
    paths: Object.fromEntries(
      Object.entries(responses).map(([id, schema]) => [
        `/${id}`,
        { get: { operationId: id, responses: { '200': { description: 'x', content: { 'application/json': { schema } } } } } },
      ]),
    ),
    components: { schemas },
  })
}

function docOf(schemas: Json): IrDocument {
  return generate(specOf(schemas), resolveConfig({ input: 'x' })).doc
}

const sampleOf = (doc: IrDocument, name: string): unknown => sampleValue({ kind: 'ref', name }, doc)

/** The generated schema of any type, built from the generated model schemas. */
function schemaFor(type: IrType, schemas: Record<string, StdSchema>): StdSchema {
  const names = Object.keys(schemas).filter((n) => /^[A-Za-z_$][\w$]*$/.test(n) && n !== 's')
  const body = `return ${schemaExpr(type, { native: false })}`
  return new Function('s', ...names, body)(s, ...names.map((n) => schemas[n])) as StdSchema
}

function countValues(value: unknown): number {
  if (value === null || typeof value !== 'object') return 1
  return Object.values(value).reduce<number>((sum, v) => sum + countValues(v), 1)
}

afterAll(() => {
  cleanupGenerated()
  cleanEmitted('deep-pyreon')
  cleanEmitted('deep-zod')
})

describe.each(SPECS)('%s', (path) => {
  it('every response, error body, stream event and model has a sample its schema accepts', async () => {
    const file = path.split('/').at(-1) as string
    const tag = `samples-${file.replace(/[^a-z0-9]/gi, '_')}`
    const { doc, schemas } = await loadGeneratedSchemas(readFileSync(path, 'utf8'), 'pyreon', tag)
    const rejected: string[] = []
    const check = (at: string, type: IrType): void => {
      const value = sampleValue(type, doc)
      expect(countValues(value), at).toBeLessThanOrEqual(2_000)
      const issues = issuesOf(schemaFor(type, schemas), value)
      if (issues.length > 0) rejected.push(`${at}: ${issues.map((i) => i.message).join('; ')}`)
    }
    for (const op of doc.operations) {
      for (const type of [op.response, ...(op.errors ?? []).map((e) => e.type), op.stream?.event]) if (type) check(op.id, type)
    }
    // The excerpts keep few operations and every model those reach.
    for (const { name } of doc.models) check(name, { kind: 'ref', name })
    expect(rejected).toEqual([])
  }, 120_000)
})

describe('a deep schema', () => {
  const SCHEMAS = {
    Report: object({ summary: object({ sections: list(ref('Section')) }) }),
    Section: object({ title: text, links: list(object({ label: text })) }),
  }

  for (const validator of ['pyreon', 'zod'] as const) {
    it(`${validator}: the strict client accepts its own mock`, async () => {
      const spec = specOf(SCHEMAS, { reports: object({ data: list(ref('Report')) }) })
      const e = emitToDisk(`deep-${validator}`, spec, { validator, plugins: ['schemas', 'client', 'mocks'] })
      const client = await e.load<{ setDevTransport(m: null): void }>('client.ts')
      const mocks = await e.load<{ installMocks(): void }>('mocks.ts')
      const endpoints = await e.load<Record<string, () => Promise<unknown>>>('endpoints/index.ts')
      mocks.installMocks()
      try {
        const links = [{ label: 'sample label 1' }, { label: 'sample label 2' }]
        await expect(endpoints.reports?.()).resolves.toMatchObject({
          data: [{ summary: { sections: [{ links }, {}] } }, {}],
        })
      } finally {
        client.setDevTransport(null)
      }
    })
  }

  it('reaches the bottom of seventy nested models, bigints included', () => {
    const type = (n: number): string => `M${n}`
    const doc: IrDocument = {
      ...docOf({ M0: text }),
      models: Array.from({ length: 70 }, (_, n) => ({
        name: type(n),
        type: {
          kind: 'object' as const,
          fields: [{ name: 'in', required: true, type: n === 69 ? { kind: 'bigint' as const } : { kind: 'ref' as const, name: type(n + 1) } }],
        },
      })),
    }
    const value = sampleOf(doc, 'M0')
    expect(jsonLiteral(value)).toMatch(/"in": ?1n/)
  })
})

describe('a model inside itself', () => {
  it('takes the way out the schema offers', () => {
    const doc = docOf({
      Optional: object({ id: text, next: { ...ref('Optional') } }, ['id']),
      Tree: object({ id: text, children: list(ref('Tree')) }),
      Nullable: object({ id: text, next: { nullable: true, allOf: [ref('Nullable')] } }),
      Expr: { oneOf: [ref('Not'), text] },
      Not: object({ not: ref('Expr') }),
      // The way out is one model further up: `Child` has none of its own.
      Parent: object({ children: list(ref('Child')) }),
      Child: object({ parent: ref('Parent') }),
    })
    expect(sampleOf(doc, 'Optional')).toEqual({ id: 'sample id' })
    expect(sampleOf(doc, 'Tree')).toEqual({ id: 'sample id', children: [] })
    expect(sampleOf(doc, 'Nullable')).toEqual({ id: 'sample id', next: null })
    expect(sampleOf(doc, 'Expr')).toBe('sample')
    expect(sampleOf(doc, 'Not')).toEqual({ not: 'sample' })
    expect(sampleOf(doc, 'Parent')).toEqual({ children: [] })
    expect(doc.notes.filter((n) => n.code === 'no-finite-value')).toEqual([])
  })

  it('is reported when the schema offers none', () => {
    const doc = docOf({
      Loop: object({ next: ref('Loop') }),
      Pair: object({ others: list(ref('Pair'), { minItems: 1 }) }),
      Holder: object({ loop: ref('Loop') }),
      Fine: object({ id: text, loop: ref('Loop') }, ['id']),
      Either: { oneOf: [ref('Loop'), text] },
    })
    const notes = doc.notes.filter((n) => n.code === 'no-finite-value')
    // `Holder` is mended with `Loop`, so it is not a cause of its own.
    expect(notes.map((n) => n.at)).toEqual(['#/components/schemas/Loop', '#/components/schemas/Pair'])
    expect(notes[0]?.message).toContain('`Loop` has no finite value')
    expect(sampleOf(doc, 'Holder')).toBeNull()
    expect(sampleOf(doc, 'Fine')).toEqual({ id: 'sample id' })
    expect(sampleOf(doc, 'Either')).toBe('sample')
  })
})

describe('models shared in many places', () => {
  /** `L0` holds `width` of `L1`, which holds `width` of `L2`, … */
  const layers = (depth: number, width: number, wrap: (next: Json) => Json): Json =>
    Object.fromEntries(
      Array.from({ length: depth }, (_, n) => [
        `L${n}`,
        object(Object.fromEntries(Array.from({ length: width }, (_, i) => [`f${i}`, n === depth - 1 ? text : wrap(ref(`L${n + 1}`))]))),
      ]),
    )

  const fits = (doc: IrDocument, name: string, value: unknown): boolean =>
    conforms(value, { kind: 'ref', name }, (n) => doc.models.find((m) => m.name === n)?.type)

  it('empties the innermost lists first', () => {
    const doc = docOf(layers(12, 3, (next) => list(next)))
    const value = sampleOf(doc, 'L0') as { f0: { f0: unknown[] }[] }
    expect(countValues(value)).toBeLessThanOrEqual(2_000)
    expect(value.f0).toHaveLength(2)
    expect(value.f0[0]?.f0).toHaveLength(2)
    expect(fits(doc, 'L0', value)).toBe(true)
  })

  it('writes the smallest value when what is required passes the limit', () => {
    const wide = layers(8, 3, (next) => next)
    const doc = docOf({ ...wide, Top: object({ a: ref('L0'), b: { oneOf: [ref('L0'), text] }, c: list(ref('L0')) }) })
    const value = sampleOf(doc, 'Top') as { b: unknown; c: unknown }
    expect(value).toMatchObject({ b: 'sample', c: [] })
    expect(fits(doc, 'Top', value)).toBe(true)
  })

  it('reports a model whose smallest value is too large, and goes round it', () => {
    const doc = docOf({ ...layers(30, 2, (next) => next), Top: object({ big: { oneOf: [ref('L0'), text] } }) })
    const notes = doc.notes.filter((n) => n.code === 'no-finite-value')
    expect(notes).toHaveLength(1)
    expect(notes[0]?.message).toContain('too large to write as a fixture')
    expect(sampleOf(doc, 'L0')).toBeNull()
    expect(sampleOf(doc, 'Top')).toEqual({ big: 'sample' })
  })
})

describe('unique items', () => {
  it('do not repeat', async () => {
    const status = { type: 'string', enum: ['a', 'b', 'c'] }
    const { doc, schemas } = await loadGeneratedSchemas(
      specOf({
        Status: status,
        All: object({
          texts: list(text, { uniqueItems: true, minItems: 3 }),
          statuses: list(ref('Status'), { uniqueItems: true, minItems: 2 }),
          flags: list({ type: 'boolean' }, { uniqueItems: true, minItems: 2 }),
          mails: list({ type: 'string', format: 'email' }, { uniqueItems: true }),
          links: list({ type: 'string', format: 'uri' }, { uniqueItems: true }),
          days: list({ type: 'string', format: 'date' }, { uniqueItems: true }),
          one: list({ type: 'string', enum: ['only'] }, { uniqueItems: true }),
        }),
      }),
      'pyreon',
      'unique',
    )
    const value = sampleOf(doc, 'All')
    expect(value).toMatchObject({ statuses: ['a', 'b'], flags: [true, false], one: ['only'], mails: ['user@example.com'], days: ['2026-01-01'] })
    expect(issuesOf(schemas.All, value)).toEqual([])
  })
})

describe('checking an example against its type', () => {
  const nested = (levels: number, leaf: unknown): unknown => (levels === 0 ? leaf : { in: nested(levels - 1, leaf) })
  const types: Record<string, IrType> = {
    Node: {
      kind: 'object',
      fields: [
        { name: 'in', required: false, type: { kind: 'union', options: [{ kind: 'ref', name: 'Node' }, { kind: 'bigint' }] } },
      ],
    },
    Self: { kind: 'union', options: [{ kind: 'ref', name: 'Self' }, { kind: 'string' }] },
    Alias: { kind: 'nullable', inner: { kind: 'ref', name: 'Alias' } },
  }
  const resolve = (name: string): IrType | undefined => types[name]
  const of = (name: string): IrType => ({ kind: 'ref', name })

  it('looks at the whole value', () => {
    expect(conforms(nested(12, 1), of('Node'), resolve)).toBe(true)
    expect(conforms(nested(12, 'x'), of('Node'), resolve)).toBe(false)
    expect(asGeneratedValue(nested(12, 1), of('Node'), resolve)).toEqual(nested(12, 1n))
  })

  it('asks the members of a union about each part once, not once per way there', () => {
    // The field that tells the members apart comes last, so each looks inside.
    const members = 8
    const depth = 5
    const models: Record<string, IrType> = {
      Filter: { kind: 'union', options: Array.from({ length: members }, (_, i) => ({ kind: 'ref' as const, name: `Op${i}` })) },
    }
    for (let i = 0; i < members; i++) {
      models[`Op${i}`] = {
        kind: 'object',
        fields: [
          { name: 'args', required: true, type: { kind: 'array', items: { kind: 'ref', name: 'Filter' } } },
          { name: 'op', required: true, type: { kind: 'enum', values: [`op${i}`] } },
        ],
      }
    }
    const filter = (levels: number, op: string): unknown => ({ args: levels === 0 ? [] : [filter(levels - 1, op)], op })
    let asked = 0
    const count = (name: string): IrType | undefined => {
      asked++

      return models[name]
    }
    // At each level every member refers to `Filter`, and that to every member.
    const once = (depth + 1) * members * (members + 1)
    expect(conforms(filter(depth, 'op7'), of('Filter'), count)).toBe(true)
    expect(asked).toBeLessThanOrEqual(once)
    asked = 0
    expect(conforms(filter(depth, 'other'), of('Filter'), count)).toBe(false)
    expect(asked).toBeLessThanOrEqual(once)
    asked = 0
    asGeneratedValue(filter(depth, 'op7'), of('Filter'), count)
    expect(asked).toBeLessThanOrEqual(3 * once)
  })

  it('keeps no answer that holds behind an open reference only', () => {
    const having = (name: string): IrType => ({ kind: 'object', fields: [{ name, required: true, type: { kind: 'string' } }] })
    // `B` accepts what `A` does. Inside `A` it cannot ask `A` again.
    const models: Record<string, IrType> = {
      A: { kind: 'union', options: [of('B'), having('a')] },
      B: { kind: 'union', options: [of('A'), having('b')] },
    }
    const holder = (key: string, also: string): IrType => ({
      kind: 'object',
      fields: [
        { name: 'part', required: true, type: of(key) },
        { name: also, required: true, type: { kind: 'string' } },
      ],
    })
    const type: IrType = { kind: 'union', options: [holder('A', 'missing'), holder('B', 'there')] }
    expect(conforms({ part: { a: 'x' }, there: 'x' }, type, (name) => models[name])).toBe(true)
  })

  it.each(['pyreon', 'zod'] as const)('%s: takes a format only where the generated schema does', async (validator) => {
    const FORMATS = {
      email: ['a.b+c@mail.example.com', 'a@b', 'user', '.a@example.com', 'a..b@example.com', 'a@-x.com', 'a b@example.com'],
      uuid: ['3FA85F64-5717-4562-b3fc-2c963f66afa6', '3fa85f64', '3fa85f64-5717-9562-b3fc-2c963f66afa6', '3fa85f64-5717-4562-c3fc-2c963f66afa6'],
      uri: ['https://example.com/a?b#c', 'git:git.example.com/x', 'urn:isbn:0451450523', '/a/b', 'example.com', 'https://', 'http://a b'],
    }
    const { doc, schemas } = await loadGeneratedSchemas(
      specOf(Object.fromEntries(Object.keys(FORMATS).map((format) => [format, object({ v: { type: 'string', format } })]))),
      validator,
      'formats',
    )
    for (const [format, [good, ...rest]] of Object.entries(FORMATS)) {
      const model = doc.models.find((m) => m.source?.at.endsWith(`/${format}`))
      if (!model) throw new Error(`no model for ${format}`)
      const taken = (v: unknown): boolean => conforms({ v }, model.type, resolve)
      expect(taken(good), format).toBe(true)
      for (const v of [good, ...rest]) if (taken(v)) expect(issuesOf(schemas[model.name], { v }), String(v)).toEqual([])
      expect(rest.filter(taken).filter((v) => !v?.includes(':')), format).toEqual([])
    }
  })

  it('ends on a reference that leads back to itself', () => {
    expect(conforms('x', of('Self'), resolve)).toBe(true)
    expect(conforms(1, of('Self'), resolve)).toBe(false)
    expect(asGeneratedValue('x', of('Self'), resolve)).toBe('x')
    expect(conforms(null, of('Alias'), resolve)).toBe(true)
    expect(conforms(1, of('Alias'), resolve)).toBe(false)
    expect(asGeneratedValue(1, of('Alias'), resolve)).toBe(1)
  })
})

describe('random schemas', () => {
  const GROUPS = 40
  const PER_GROUP = 6

  /** mulberry32: the same specs every run. */
  const random = (seed: number) => (): number => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  /** Models that refer to each other within their group, in every position. */
  function randomSchemas(seed: number): Json {
    const next = random(seed)
    const pick = (n: number): number => Math.floor(next() * n)
    const type = (group: number, depth: number): Json => {
      const roll = pick(depth > 2 ? 6 : 10)
      if (roll < 3) return ref(`G${group}M${pick(PER_GROUP)}`)
      if (roll === 3) return text
      if (roll === 4) return { type: 'integer', minimum: pick(5) }
      if (roll === 5) return { type: 'string', enum: ['a', 'b'] }
      if (roll === 6) return list(type(group, depth + 1), pick(3) === 0 ? { minItems: 1 + pick(3) } : {})
      if (roll === 7) return { nullable: true, allOf: [type(group, depth + 1)] }
      if (roll === 8) return { oneOf: [type(group, depth + 1), type(group, depth + 1)] }

      return model(group, depth + 1)
    }
    const model = (group: number, depth: number): Json => {
      const properties = Object.fromEntries(Array.from({ length: 1 + pick(3) }, (_, i) => [`p${i}`, type(group, depth)]))
      return object(properties, Object.keys(properties).filter(() => pick(4) > 0))
    }
    const out: Json = {}
    for (let g = 0; g < GROUPS; g++) for (let m = 0; m < PER_GROUP; m++) out[`G${g}M${m}`] = model(g, 0)

    return out
  }

  /** Which models have a value at all, decided without the code under test. */
  function satisfiable(doc: IrDocument): Set<string> {
    const yes = new Set<string>()
    const ok = (type: IrType): boolean => {
      switch (type.kind) {
        case 'ref':
          return yes.has(type.name)
        case 'array':
          return !type.minItems || ok(type.items)
        case 'union':
          return type.options.some(ok)
        case 'object':
          return type.fields.every((f) => !f.required || ok(f.type))
        default:
          return true
      }
    }
    for (let size = -1; size !== yes.size; ) {
      size = yes.size
      for (const m of doc.models) if (ok(m.type)) yes.add(m.name)
    }

    return yes
  }

  it.each([1, 2, 3])('seed %i: a sample its schema accepts wherever one exists', async (seed) => {
    const { doc, schemas } = await loadGeneratedSchemas(specOf(randomSchemas(seed)), 'pyreon', `random-${seed}`)
    const possible = satisfiable(doc)
    const rejected: string[] = []
    for (const { name } of doc.models) {
      const value = sampleOf(doc, name)
      if (!possible.has(name)) {
        expect(value, name).toBeNull()
        continue
      }
      const issues = issuesOf(schemas[name], value)
      if (issues.length > 0) rejected.push(`${name}: ${issues[0]?.message} ${JSON.stringify(value)}`)
    }
    expect(rejected).toEqual([])
    // Both kinds are in play, or the seed proves nothing.
    expect(possible.size).toBeGreaterThan(100)
    expect(possible.size).toBeLessThan(doc.models.length)
    expect(doc.notes.some((n) => n.code === 'no-finite-value')).toBe(true)
  }, 120_000)
})
