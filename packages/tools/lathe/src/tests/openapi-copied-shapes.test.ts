/**
 * What the reader refers to by name, and what it copies.
 *
 * A merge (`allOf`, a `$ref` with constraints next to it) copies the fields of the models it reads. A copied field can
 * be a merge itself, so a copy where a name would do makes the output double with every model that leads back.
 * `allOf: [{ $ref: X }]` is the usual way to write "X, with a description" or "X, or null" in OpenAPI 3.0.
 */
import { afterAll, describe, expect, it } from 'vitest'
import { resolveConfig } from '../core/config'
import { generate } from '../core/generate'
import type { IrType } from '../core/ir'
import { loadOpenApi } from '../input/openapi'
import { cleanupGenerated, issuesOf, loadGeneratedSchemas } from './helpers/generated-schemas'

type Schema = Record<string, unknown>

const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` })
const object = (properties: Schema, required?: string[]): Schema => ({ type: 'object', properties, ...(required ? { required } : {}) })
const text = { type: 'string' }

const spec = (schemas: Record<string, Schema>, root = Object.keys(schemas)[0] as string): string =>
  JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'T', version: '1' },
    servers: [{ url: 'https://api.test' }],
    paths: { '/x': { get: { operationId: 'getX', responses: { 200: { description: 'ok', content: { 'application/json': { schema: ref(root) } } } } } } },
    components: { schemas },
  })

const read = (schemas: Record<string, Schema>) => {
  const { doc } = loadOpenApi(spec(schemas))

  return { doc, notes: doc.notes.map((n) => n.code), typeOf: (name: string): IrType | undefined => doc.models.find((m) => m.name === name)?.type }
}

const fieldOf = (type: IrType | undefined, name: string): IrType | undefined =>
  type?.kind === 'object' ? type.fields.find((f) => f.name === name)?.type : undefined

/** `Expr` is one of `members` models, and each of them has a field `arg` that leads back to `Expr`. */
const expression = (members: number, arg: Schema | ((member: number) => Schema)): Record<string, Schema> => ({
  Expr: { oneOf: Array.from({ length: members }, (_, i) => ref(`M${i}`)) },
  ...Object.fromEntries(
    Array.from({ length: members }, (_, i) => [
      `M${i}`,
      object({ kind: { type: 'string', enum: [`m${i}`] }, loc: text, arg: typeof arg === 'function' ? arg(i) : arg }, ['kind']),
    ]),
  ),
})

/** Every generated file together, for all targets. */
const outputSize = (src: string): number => {
  const plugins = ['types', 'schemas', 'client', 'mocks', 'faker', 'swift', 'kotlin'] as const
  const { files } = generate(src, resolveConfig({ input: 'x', target: 'multiplatform', plugins: [...plugins] }))

  return files.reduce((sum, f) => sum + f.contents.length, 0)
}

afterAll(() => cleanupGenerated())

describe('an allOf that adds nothing to one reference is that reference', () => {
  const SAME: Record<string, Schema> = {
    'one reference': { allOf: [ref('Expr')] },
    'with a description next to it': { allOf: [ref('Expr')], description: 'The operand.' },
    'with a part that only describes': { allOf: [ref('Expr'), { description: 'The operand.' }] },
    'nested': { allOf: [{ allOf: [ref('Expr')] }] },
    'the same reference twice': { allOf: [ref('Expr'), ref('Expr')] },
    'with a bare object type': { allOf: [ref('Expr'), { type: 'object' }] },
  }
  for (const [name, arg] of Object.entries(SAME)) {
    it(name, () => {
      const { typeOf, notes } = read(expression(3, arg))
      for (const m of ['M0', 'M1', 'M2']) expect(fieldOf(typeOf(m), 'arg')).toEqual({ kind: 'ref', name: 'Expr' })
      expect(notes).not.toContain('cyclic-ref')
    })
  }

  it('nullable, it is that reference or null', () => {
    const { typeOf } = read(expression(3, { nullable: true, allOf: [ref('Expr')] }))
    expect(fieldOf(typeOf('M0'), 'arg')).toEqual({ kind: 'nullable', inner: { kind: 'ref', name: 'Expr' } })
  })

  it('a model written this way is another name for the model', () => {
    const { typeOf } = read({ Cat: { allOf: [ref('Animal')], description: 'A cat.' }, Animal: object({ name: text }) })
    expect(typeOf('Cat')).toEqual({ kind: 'ref', name: 'Animal' })
  })

  it('a model that is only a name for itself describes no value', () => {
    const { typeOf, notes } = read({ A: { allOf: [ref('B')] }, B: { allOf: [ref('A')] }, C: object({ a: ref('A') }) })
    expect(typeOf('A')?.kind).toBe('unknown')
    expect(typeOf('B')?.kind).toBe('unknown')
    expect(fieldOf(typeOf('C'), 'a')).toEqual({ kind: 'ref', name: 'A' })
    expect(notes.filter((n) => n === 'cyclic-ref')).toHaveLength(2)
  })
})

describe('an allOf that adds something is merged', () => {
  it('a required list applies, and a bare object type next to it does not open the object', () => {
    const { typeOf } = read({ A: object({ b: { allOf: [ref('B'), { type: 'object', required: ['loc'] }] } }), B: object({ loc: text }) })
    expect(fieldOf(typeOf('A'), 'b')).toMatchObject({ kind: 'object', fields: [{ name: 'loc', required: true }], additional: undefined })
  })

  it('additionalProperties opens the object', () => {
    const { typeOf } = read({ A: object({ b: { allOf: [ref('B'), { type: 'object', additionalProperties: true }] } }), B: object({ loc: text }) })
    expect(fieldOf(typeOf('A'), 'b')).toMatchObject({ kind: 'object', fields: [{ name: 'loc' }], additional: { kind: 'unknown' } })
  })

  it('a limit next to the allOf applies, as it does inside', () => {
    const { typeOf } = read({
      A: object({ next: { allOf: [ref('Code')], maxLength: 3 }, inside: { allOf: [ref('Code'), { maxLength: 3 }] } }),
      Code: text,
    })
    expect(fieldOf(typeOf('A'), 'next')).toMatchObject({ kind: 'string', maxLength: 3 })
    expect(fieldOf(typeOf('A'), 'inside')).toMatchObject({ kind: 'string', maxLength: 3 })
  })

  const LIMITS: [string, Schema, Schema, object][] = [
    ['an enum narrows a text', text, { enum: ['a', 'b'] }, { kind: 'enum', values: ['a', 'b'] }],
    ['an enum narrows a number', { type: 'integer' }, { enum: [1, 2] }, { kind: 'enum', values: [1, 2] }],
    ['the length of a list leaves its items', { type: 'array', items: text }, { type: 'array', minItems: 2 }, { kind: 'array', items: { kind: 'string' }, minItems: 2 }],
  ]
  it.each(LIMITS)('%s, next to the allOf and inside it', (_name, base, limit, merged) => {
    const { typeOf, notes } = read({ A: object({ next: { allOf: [ref('Base')], ...limit }, inside: { allOf: [ref('Base'), limit] } }), Base: base })
    expect(fieldOf(typeOf('A'), 'next')).toMatchObject(merged)
    expect(fieldOf(typeOf('A'), 'inside')).toMatchObject(merged)
    expect(notes).not.toContain('unsupported-schema')
  })

  it('an enum of texts does not narrow a number, and a note says so', () => {
    const { typeOf, notes } = read({ A: object({ x: { allOf: [ref('Base'), { enum: ['a'] }] } }), Base: { type: 'integer' } })
    expect(fieldOf(typeOf('A'), 'x')?.kind).toBe('number')
    expect(notes).toContain('unsupported-schema')
  })

  it('a small merge stays in place, used once or twice', () => {
    const merge = { allOf: [ref('B'), { required: ['loc'] }] }
    const { doc, typeOf } = read({ A: object({ one: merge, two: merge }), B: object({ loc: text }) })
    expect(doc.models.map((m) => m.name)).toEqual(['A', 'B'])
    expect(fieldOf(typeOf('A'), 'one')?.kind).toBe('object')
    expect(fieldOf(typeOf('A'), 'two')).toEqual(fieldOf(typeOf('A'), 'one'))
  })

  it('a merge that leads back to itself becomes a model, with every field typed', () => {
    const { typeOf, notes } = read({ Not: object({ loc: text, arg: { allOf: [ref('Not'), { required: ['loc'] }] } }) })
    expect(fieldOf(typeOf('Not'), 'arg')).toEqual({ kind: 'ref', name: 'NotArg' })
    expect(typeOf('NotArg')).toMatchObject({
      kind: 'object',
      fields: [
        { name: 'loc', required: true },
        { name: 'arg', required: false, type: { kind: 'ref', name: 'NotArg' } },
      ],
    })
    expect(notes).not.toContain('cyclic-ref')
  })

  it('the same merge in several models is one model', () => {
    const { typeOf } = read(expression(3, { allOf: [ref('Expr'), { required: ['loc'] }] }))
    for (const m of ['M0', 'M1', 'M2']) expect(fieldOf(typeOf(m), 'arg')).toEqual({ kind: 'ref', name: 'M0Arg' })
  })

  for (const validator of ['pyreon', 'zod'] as const) {
    it(`${validator}: the constraint holds at every depth`, async () => {
      const src = spec(expression(2, { allOf: [ref('Expr'), { required: ['loc'] }] }))
      const { schemas } = await loadGeneratedSchemas(src, validator, 'copied-shapes')
      expect(issuesOf(schemas.Expr, { kind: 'm0', arg: { kind: 'm1', loc: 'a', arg: { kind: 'm0', loc: 'b' } } })).toEqual([])
      expect(issuesOf(schemas.Expr, { kind: 'm0', arg: { kind: 'm1' } }).length).toBeGreaterThan(0)
      expect(issuesOf(schemas.Expr, { kind: 'm0', arg: { kind: 'm1', loc: 'a', arg: { kind: 'm0' } } }).length).toBeGreaterThan(0)
    }, 60_000)
  }
})

describe('the output grows with the spec', () => {
  const chain = (levels: number, base: string): Record<string, Schema> =>
    Object.fromEntries(
      Array.from({ length: levels + 1 }, (_, i) => [
        `D${i}`,
        i < levels ? object({ a: { $ref: `${base}/D${i + 1}` }, b: { $ref: `${base}/D${i + 1}` } }) : object({ v: text }),
      ]),
    )
  const twice = (levels: number): Record<string, Schema> =>
    Object.fromEntries(
      Array.from({ length: levels + 1 }, (_, i) => {
        const next = { allOf: [ref(`N${i + 1}`), { required: ['loc'] }] }

        return [`N${i}`, object(i < levels ? { loc: text, a: next, b: next } : { loc: text })]
      }),
    )
  // The first size is small enough to be finished, and to fail, in a reader that doubles.
  const SHAPES: Record<string, (n: number) => Record<string, Schema>> = {
    'one reference in an allOf': (n) => expression(n, { allOf: [ref('Expr')] }),
    'an allOf with a required list': (n) => expression(n, { allOf: [ref('Expr'), { required: ['loc'] }] }),
    'an allOf with properties': (n) => expression(n, { allOf: [ref('Expr'), object({ extra: text })] }),
    'an allOf with properties of its own in each member': (n) => expression(n, (i) => ({ allOf: [ref('Expr'), object({ [`extra${i}`]: text })] })),
    'a $ref with properties next to it': (n) => expression(n, { ...ref('Expr'), properties: { extra: text } }),
    'two merges per level': twice,
    'two pointers into $defs per level': (n) => ({
      X: { ...object({ r: { $ref: '#/components/schemas/X/$defs/D0' } }), $defs: chain(n, '#/components/schemas/X/$defs') },
    }),
  }
  for (const [name, make] of Object.entries(SHAPES)) {
    it(name, () => {
      expect(outputSize(spec(make(4)))).toBeLessThan(120_000)
      expect(outputSize(spec(make(10)))).toBeLessThan(600_000)
    })
  }
})
