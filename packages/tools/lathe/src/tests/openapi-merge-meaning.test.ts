/**
 * What two schemas mean together, for every pair of shapes, written out and by reference, in both orders.
 *
 * A pair meets in one `allOf`, or as one field that a base model declares and a child model declares again. Either way a
 * value has to satisfy both. The generated validators are asked, and the answer is compared with the meaning of the two
 * schemas, which is written by hand here.
 */
import { afterAll, describe, expect, it } from 'vitest'
import type { IrType } from '../core/ir'
import { loadOpenApi } from '../input/openapi'
import { cleanupGenerated, loadGeneratedSchemas, type StdSchema } from './helpers/generated-schemas'

type Schema = Record<string, unknown>

interface Shape {
  schema: Schema
  accepts: (value: unknown) => boolean
}

const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` })
const object = (properties: Schema, required: string[] = []): Schema => ({ type: 'object', properties, required })
const text = { type: 'string' }

const isObject = (v: unknown): v is Schema => typeof v === 'object' && v !== null && !Array.isArray(v)
const hasName = (v: unknown): boolean => isObject(v) && typeof v.name === 'string'
const hasAge = (v: unknown): boolean => isObject(v) && Number.isInteger(v.age)
const isListOfTexts = (v: unknown): v is unknown[] => Array.isArray(v) && v.every((item) => typeof item === 'string')

const SHAPES: Record<string, Shape> = {
  Color: { schema: { type: 'string', enum: ['red', 'blue'] }, accepts: (v) => v === 'red' || v === 'blue' },
  Light: { schema: { type: 'string', enum: ['red', 'green'] }, accepts: (v) => v === 'red' || v === 'green' },
  Size: { schema: { type: 'integer', enum: [1, 9] }, accepts: (v) => v === 1 || v === 9 },
  AtLeast: { schema: { type: 'integer', minimum: 1 }, accepts: (v) => Number.isInteger(v) && Number(v) >= 1 },
  AtMost: { schema: { type: 'number', maximum: 5 }, accepts: (v) => typeof v === 'number' && v <= 5 },
  Text: { schema: text, accepts: (v) => typeof v === 'string' },
  Short: { schema: { type: 'string', maxLength: 3 }, accepts: (v) => typeof v === 'string' && v.length <= 3 },
  Named: { schema: object({ name: text }, ['name']), accepts: hasName },
  Aged: { schema: object({ age: { type: 'integer' } }, ['age']), accepts: hasAge },
  Bare: { schema: { type: 'object' }, accepts: isObject },
  TextOrNamed: { schema: { oneOf: [text, object({ name: text }, ['name'])] }, accepts: (v) => typeof v === 'string' || hasName(v) },
  NumberOrAged: {
    schema: { oneOf: [{ type: 'number' }, object({ age: { type: 'integer' } }, ['age'])] },
    accepts: (v) => typeof v === 'number' || hasAge(v),
  },
  Texts: { schema: { type: 'array', items: text }, accepts: isListOfTexts },
  Two: { schema: { type: 'array', minItems: 2 }, accepts: (v) => Array.isArray(v) && v.length >= 2 },
  MaybeText: { schema: { type: 'string', nullable: true }, accepts: (v) => v === null || typeof v === 'string' },
  MaybeNamed: { schema: { ...object({ name: text }, ['name']), nullable: true }, accepts: (v) => v === null || hasName(v) },
  Anything: { schema: {}, accepts: () => true },
}

const VALUES: unknown[] = [
  'red', 'blue', 'green', '', -1, 0, 1, 1.5, 3, 9, true, null, [], ['a'], ['a', 'b'], [1, 2],
  {}, { name: 'a' }, { name: 1 }, { age: 1 }, { age: 'a' }, { name: 'a', age: 1 }, { name: 'a', other: true },
]

/** Each pair of shapes in each way to write it: `Color_ref_AtMost_plain`. */
const PAIRS = Object.keys(SHAPES).flatMap((a) =>
  Object.keys(SHAPES).flatMap((b) => ['ref', 'plain'].flatMap((x) => ['ref', 'plain'].map((y) => ({ name: `${a}_${x}_${b}_${y}`, a, x, b, y })))),
)

/** `prefix` decides if the shapes are read before the models that hold the pairs, or after them. */
const specOf = (prefix: string): string => {
  const written = (shape: string, form: string): Schema => (form === 'ref' ? ref(`${prefix}${shape}`) : (SHAPES[shape] as Shape).schema)
  const fields = (side: (pair: (typeof PAIRS)[number]) => Schema): Schema => object(Object.fromEntries(PAIRS.map((p) => [p.name, side(p)])))

  return JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'T', version: '1' },
    servers: [{ url: 'https://api.test' }],
    paths: {},
    components: {
      schemas: {
        Inside: fields((p) => ({ allOf: [written(p.a, p.x), written(p.b, p.y)] })),
        Base: fields((p) => written(p.a, p.x)),
        Child: { allOf: [ref('Base'), fields((p) => written(p.b, p.y))] },
        ...Object.fromEntries(Object.entries(SHAPES).map(([name, shape]) => [`${prefix}${name}`, shape.schema])),
      },
    },
  })
}

/** For each value: the pairs of a model that refuse it. Every pair is asked at once, and an issue names its field. */
const refusals = (schema: StdSchema | undefined): Set<unknown>[] =>
  VALUES.map((value) => {
    const result = schema?.['~standard'].validate(Object.fromEntries(PAIRS.map((p) => [p.name, value])))
    const { issues = [] } = result as { issues?: readonly { path?: readonly unknown[] }[] }

    return new Set(issues.map((issue) => issue.path?.[0]))
  })

afterAll(() => cleanupGenerated())

describe('two schemas for one value are both checked', () => {
  for (const validator of ['pyreon', 'zod'] as const) {
    for (const [order, prefix] of [['before', 'A'], ['after', 'Z']] as const) {
      it(`${validator}, the shapes are read ${order} the pairs`, async () => {
        const { doc, schemas } = await loadGeneratedSchemas(specOf(prefix), validator, `merge-meaning-${order}`)
        const noted = new Set(doc.notes.filter((n) => n.code === 'unsupported-schema').map((n) => n.at))
        const wrong: string[] = []
        for (const model of ['Inside', 'Child']) {
          const refused = refusals(schemas[model])
          for (const { name, a, b } of PAIRS) {
            const first = SHAPES[a] as Shape
            const second = SHAPES[b] as Shape
            const both = VALUES.filter((v) => first.accepts(v) && second.accepts(v))
            const accepted = VALUES.filter((_, i) => !refused[i]?.has(name))
            // No value satisfies both: one of the two is kept, and a note says so.
            const right =
              both.length > 0
                ? JSON.stringify(accepted) === JSON.stringify(both)
                : noted.has(`#/components/schemas/${model}/properties/${name}`) && accepted.every((v) => first.accepts(v) || second.accepts(v))
            if (!right) wrong.push(`${model}.${name}: accepts ${JSON.stringify(accepted)}, the spec ${JSON.stringify(both)}`)
          }
        }
        expect(wrong).toEqual([])
      }, 60_000)
    }
  }
})

const read = (schemas: Record<string, Schema>) => {
  const { doc } = loadOpenApi(JSON.stringify({ openapi: '3.0.3', info: { title: 'T', version: '1' }, servers: [{ url: 'https://api.test' }], paths: {}, components: { schemas } }))

  return { notes: doc.notes, typeOf: (name: string): IrType | undefined => doc.models.find((m) => m.name === name)?.type }
}

const fieldOf = (type: IrType | undefined, name: string): IrType | undefined =>
  type?.kind === 'object' ? type.fields.find((f) => f.name === name)?.type : undefined

describe('a limit without a type narrows what it can limit', () => {
  const LIMITS: [string, Schema, Schema, object][] = [
    ['a number', { type: 'integer', minimum: 1 }, { maximum: 5 }, { kind: 'number', integer: true, minimum: 1, maximum: 5 }],
    ['a list', { type: 'array', items: text }, { minItems: 2 }, { kind: 'array', items: { kind: 'string' }, minItems: 2 }],
    ['not a text', text, { maximum: 5 }, { kind: 'ref', name: 'Base' }],
  ]
  it.each(LIMITS)('%s', (_name, base, limit, merged) => {
    const { typeOf, notes } = read({
      A: object({ next: { allOf: [ref('Base')], ...limit }, inside: { allOf: [ref('Base'), limit] }, sibling: { ...ref('Base'), ...limit } }),
      Base: base,
      Child: { allOf: [object({ again: ref('Base') }), object({ again: limit })] },
    })
    for (const field of ['next', 'inside', 'sibling']) expect(fieldOf(typeOf('A'), field)).toMatchObject(merged)
    expect(fieldOf(typeOf('Child'), 'again')).toMatchObject(merged)
    expect(notes).toEqual([])
  })

  it('two different limits in two places stay apart', () => {
    const { typeOf } = read({ A: object({ low: { allOf: [ref('Base'), { maximum: 5 }] }, high: { allOf: [ref('Base'), { maximum: 7 }] } }), Base: { type: 'integer' } })
    expect(fieldOf(typeOf('A'), 'low')).toMatchObject({ maximum: 5 })
    expect(fieldOf(typeOf('A'), 'high')).toMatchObject({ maximum: 7 })
  })
})

describe('an enum keeps the values that fit the other limits', () => {
  const FITS: [string, Schema, Schema, unknown[]][] = [
    ['a length', { enum: ['a', 'bc', 'def'] }, { type: 'string', minLength: 2, maxLength: 2 }, ['bc']],
    ['a pattern', { enum: ['a1', 'b'] }, { type: 'string', pattern: '[0-9]$' }, ['a1']],
    ['a pattern that JavaScript cannot read', { enum: ['a1', 'b'] }, { type: 'string', pattern: '(?i)a' }, ['a1', 'b']],
    ['strict bounds', { enum: [1, 2, 3] }, { type: 'number', exclusiveMinimum: 1, exclusiveMaximum: 3 }, [2]],
    ['a step', { enum: [0.1, 0.25, 0.3] }, { type: 'number', multipleOf: 0.1 }, [0.1, 0.3]],
    ['whole numbers', { enum: [1, 1.5] }, { type: 'integer' }, [1]],
    ['a kind of value', { enum: [true, 'yes', 1] }, { type: 'boolean' }, [true]],
  ]
  it.each(FITS)('%s', (_name, values, limit, kept) => {
    const { typeOf } = read({ A: object({ x: { allOf: [values, limit] }, y: { allOf: [limit, values] } }) })
    expect(fieldOf(typeOf('A'), 'x')).toEqual({ kind: 'enum', values: kept })
    expect(fieldOf(typeOf('A'), 'y')).toEqual({ kind: 'enum', values: kept })
  })
})

describe('a bare object type is left out only next to a reference that is an object', () => {
  const NAMED = object({ name: text })
  const OBJECTS: Record<string, Record<string, Schema>> = {
    'an object': { X: NAMED },
    'another name for an object': { X: ref('Y'), Y: NAMED },
    'an allOf with an object in it': { X: { allOf: [ref('Y'), { required: ['name'] }] }, Y: NAMED },
    'a union of objects': { X: { oneOf: [ref('Y'), object({ age: { type: 'integer' } })] }, Y: NAMED },
  }
  for (const [name, schemas] of Object.entries(OBJECTS)) {
    it(name, () => {
      const { typeOf } = read({ A: object({ x: { allOf: [ref('X'), { type: 'object' }] } }), ...schemas })
      expect(fieldOf(typeOf('A'), 'x')).toEqual({ kind: 'ref', name: 'X' })
    })
  }

  const OTHERS: Record<string, Record<string, Schema>> = {
    'an object or null': { X: { ...NAMED, nullable: true } },
    'a union with a text in it': { X: { oneOf: [text, ref('Y')] }, Y: NAMED },
    'a union that leads back to itself': { X: { oneOf: [ref('X'), text] } },
    'a schema without a type': { X: { description: 'Anything.' } },
  }
  for (const [name, schemas] of Object.entries(OTHERS)) {
    it(`not next to ${name}`, () => {
      const { typeOf } = read({ A: object({ x: { allOf: [ref('X'), { type: 'object' }] } }), ...schemas })
      expect(fieldOf(typeOf('A'), 'x')?.kind).toBe('object')
    })
  }
})

describe('a union declared again keeps the names of its members', () => {
  const animal = (kind: string): Schema => object({ kind: { type: 'string', enum: [kind] } }, ['kind'])
  const older = (name: string): Schema => ({ allOf: [ref(name), object({ age: { type: 'integer' } })] })
  const NARROWER: [string, Schema, object][] = [
    ['one member', ref('Cat'), { kind: 'ref', name: 'Cat' }],
    ['two members', { oneOf: [ref('Cat'), ref('Dog')] }, { kind: 'union', options: [{ kind: 'ref', name: 'Cat' }, { kind: 'ref', name: 'Dog' }] }],
    ['a smaller union', ref('Small'), { kind: 'ref', name: 'Small' }],
    ['the same members', { oneOf: [ref('Cat'), ref('Dog'), ref('Bird')] }, { kind: 'ref', name: 'Pet' }],
    ['a model made of a member', ref('Kitten'), { kind: 'ref', name: 'Kitten' }],
    ['models made of members', { oneOf: [ref('Kitten'), ref('Puppy')] }, { kind: 'union', options: [{ kind: 'ref', name: 'Kitten' }, { kind: 'ref', name: 'Puppy' }] }],
  ]
  it.each(NARROWER)('%s', (_name, again, kept) => {
    const { typeOf, notes } = read({
      Pet: { oneOf: [ref('Cat'), ref('Dog'), ref('Bird')] },
      Small: { oneOf: [ref('Cat'), ref('Bird')] },
      Cat: animal('cat'),
      Dog: animal('dog'),
      Bird: animal('bird'),
      Kitten: older('Cat'),
      Puppy: older('Dog'),
      Base: object({ pet: ref('Pet') }),
      Child: { allOf: [ref('Base'), object({ pet: again })] },
      Inside: object({ pet: { allOf: [ref('Pet'), again] } }),
    })
    expect(fieldOf(typeOf('Child'), 'pet')).toMatchObject(kept)
    expect(fieldOf(typeOf('Inside'), 'pet')).toMatchObject(kept)
    expect(notes).toEqual([])
  })

  it('too many shapes: a field keeps its later declaration, and a note says so', () => {
    const texts = (prefix: string): Schema => ({ oneOf: Array.from({ length: 9 }, (_, i) => ({ type: 'string', pattern: `${prefix}${i}` })) })
    const { typeOf, notes } = read({ Base: object({ x: texts('a') }), Child: { allOf: [ref('Base'), object({ x: texts('b') })] } })
    const x = fieldOf(typeOf('Child'), 'x')
    expect(x?.kind === 'union' && x.options).toHaveLength(9)
    expect(x).toMatchObject({ options: [{ pattern: 'b0' }, { pattern: 'b1' }, {}, {}, {}, {}, {}, {}, {}] })
    expect(notes.map((n) => n.code)).toEqual(['unsupported-schema'])
  })
})

describe('a field declared again leads back to its models', () => {
  it('each of the two models leads to itself: the merge is one model', () => {
    const { typeOf, notes } = read({
      A: object({ next: ref('A'), name: text }),
      B: object({ next: ref('B'), age: { type: 'integer' } }),
      Both: { allOf: [ref('A'), ref('B')] },
    })
    const next = fieldOf(typeOf('Both'), 'next')
    expect(next?.kind).toBe('ref')
    const model = typeOf(next?.kind === 'ref' ? next.name : '')
    expect(model).toMatchObject({ kind: 'object', fields: [{ name: 'next', type: next }, { name: 'name' }, { name: 'age' }] })
    expect(notes).toEqual([])
  })

  it('the child model is still being read', () => {
    const { typeOf, notes } = read({
      Base: object({ next: ref('Node'), name: text }),
      Node: { allOf: [ref('Base'), object({ next: { type: 'object', required: ['name'] } })] },
    })
    expect(fieldOf(typeOf('Node'), 'next')).toMatchObject({ kind: 'ref' })
    expect(notes).toEqual([])
  })

  it('a list of itself, with a limit on each level', () => {
    const { typeOf } = read({ Tree: { type: 'array', items: { allOf: [ref('Tree'), { maxItems: 2 }] } } })
    expect(typeOf('Tree')).toMatchObject({ kind: 'array', items: { kind: 'ref', name: 'Tree2' } })
    expect(typeOf('Tree2')).toMatchObject({ kind: 'array', maxItems: 2, items: { kind: 'ref', name: 'Tree2' } })
  })

  it('a union that lists only itself says nothing', () => {
    const { typeOf } = read({ A: object({ x: { allOf: [ref('X'), text] } }), X: { oneOf: [ref('X'), ref('X')] } })
    expect(fieldOf(typeOf('A'), 'x')).toMatchObject({ kind: 'string' })
  })

  it('two models that are only names for each other say nothing', () => {
    const { typeOf, notes } = read({ A: ref('B'), B: ref('A'), C: object({ x: { allOf: [ref('A'), text] } }) })
    expect(fieldOf(typeOf('C'), 'x')).toMatchObject({ kind: 'string' })
    expect(notes.map((n) => n.code)).toContain('cyclic-ref')
  })

  it('the same reference again keeps its name', () => {
    const { typeOf } = read({ Base: object({ x: { nullable: true, allOf: [ref('X')] } }), Child: { allOf: [ref('Base'), object({ x: ref('X') })] }, X: object({ name: text }) })
    expect(fieldOf(typeOf('Child'), 'x')).toEqual({ kind: 'ref', name: 'X' })
  })
})
