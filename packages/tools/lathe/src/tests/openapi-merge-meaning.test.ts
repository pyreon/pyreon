/**
 * What two schemas mean together, for every pair of shapes but unions, written out and by reference, in both orders.
 *
 * A pair meets in one `allOf`, or as one field that a base model declares and a child model declares again. Either way a
 * value has to satisfy both. The generated validators are asked, and the answer is compared with the meaning of the two
 * schemas, which is written by hand here. Next to a union the later declaration counts, see below.
 */
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { IrType } from '../core/ir'
import { loadOpenApi } from '../input/openapi'
import { ANSWERS, UNIONS_DECLARED_AGAIN } from './fixtures/unions-declared-again'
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

  return { notes: doc.notes, models: doc.models.length, typeOf: (name: string): IrType | undefined => doc.models.find((m) => m.name === name)?.type }
}

const fieldOf = (type: IrType | undefined, name: string): IrType | undefined =>
  type?.kind === 'object' ? type.fields.find((f) => f.name === name)?.type : undefined

/** A model for each declaration of the field `x`, each made of the model before it, and `Last` for the last of them. */
const inTurn = (declared: readonly Schema[]): Record<string, Schema> => {
  const models = declared.map((schema, i) => [`M${i}`, { allOf: [...(i > 0 ? [ref(`M${i - 1}`)] : []), object({ x: schema })] }])

  return { ...Object.fromEntries(models), Last: { allOf: [ref(`M${declared.length - 1}`), object({})] } }
}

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

describe('next to a union the later declaration counts', () => {
  const NAMED = object({ name: text })
  const UNION_MEMBERS = [{ type: 'number' }, ref('Named')]
  const UNION = { kind: 'union', options: [{ kind: 'number' }, { kind: 'ref', name: 'Named' }] }
  const FIELDS: [string, Schema[], object][] = [
    ['a union after a text', [text, { oneOf: UNION_MEMBERS }], UNION],
    ['a union by name after a text', [text, ref('Union')], { kind: 'ref', name: 'Union' }],
    ['a text after a union', [ref('Union'), text], { kind: 'string' }],
    ['a model after a union that lists it', [ref('Union'), ref('Named')], { kind: 'ref', name: 'Named' }],
    ['a union with a text before and after it', [text, ref('Union'), { ...text, nullable: true }], { kind: 'string' }],
    ['two unions, and a text between them', [ref('Union'), text, { oneOf: [text, ref('Named')] }], { kind: 'union', options: [{ kind: 'string' }, { kind: 'ref', name: 'Named' }] }],
    ['a union between two numbers', [{ type: 'integer', minimum: 1 }, ref('Union'), { type: 'number', maximum: 5 }], { kind: 'number', integer: true, minimum: 1, maximum: 5 }],
    ['two declarations after a union are both checked', [ref('Union'), { type: 'integer', minimum: 1 }, { type: 'number', maximum: 5 }], { kind: 'number', integer: true, minimum: 1, maximum: 5 }],
    ['a schema that says nothing does not count', [ref('Union'), ref('Anything')], { kind: 'ref', name: 'Union' }],
    ['a limit alone does not count', [ref('Union'), { maximum: 5 }], { kind: 'ref', name: 'Union' }],
    ['a model that turns out to be a union', [text, ref('Alias')], { kind: 'ref', name: 'Alias' }],
  ]
  it.each(FIELDS)('%s', (_name, declared, kept) => {
    const { typeOf, notes } = read({
      ...inTurn(declared),
      Union: { oneOf: UNION_MEMBERS },
      Alias: ref('Union'),
      Named: NAMED,
      Anything: {},
    })
    expect(fieldOf(typeOf('Last'), 'x')).toMatchObject(kept)
    expect(notes).toEqual([])
  })

  for (const validator of ['pyreon', 'zod'] as const) {
    it(`${validator} gives every property of an answer back`, async () => {
      const { schemas } = await loadGeneratedSchemas(UNIONS_DECLARED_AGAIN, validator, 'unions-declared-again')
      const read = ANSWERS.map(({ model, json }) => schemas[model]?.['~standard'].validate(JSON.parse(json)))
      expect(read).toEqual(ANSWERS.map(({ json }) => ({ value: JSON.parse(json) })))
    })
  }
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

describe('parts that contradict each other: what fits the kept one stays', () => {
  const AT_LEAST = { type: 'integer', minimum: 1 }
  const AT_MOST = { type: 'number', maximum: 5 }
  const BOTH = { kind: 'number', integer: true, minimum: 1, maximum: 5 }

  it('in an allOf', () => {
    const { typeOf, notes } = read({ A: object({ x: { allOf: [{ allOf: [AT_LEAST, AT_MOST] }, { ...text, nullable: true }] } }) })
    expect(fieldOf(typeOf('A'), 'x')).toMatchObject(BOTH)
    expect(notes.map((n) => n.code)).toEqual(['unsupported-schema'])
  })

  const AGAIN: [string, Schema[], object][] = [
    ['two after the other', [text, AT_LEAST, AT_MOST], BOTH],
    ['one before and one after the other', [ref('Named'), text, object({ age: text })], { kind: 'object', fields: [{ name: 'age' }, { name: 'name' }] }],
    ['the first one again', [ref('Named'), text, ref('Named')], { kind: 'ref', name: 'Named' }],
  ]
  it.each(AGAIN)('a field declared again: %s', (_name, declared, kept) => {
    const { typeOf } = read({ ...inTurn(declared), Named: object({ name: text }) })
    expect(fieldOf(typeOf('Last'), 'x')).toMatchObject(kept)
  })
})

describe('merges stay in proportion to the spec', () => {
  /** How often a map is read. */
  const readsFor = (schemas: Record<string, Schema>): number => {
    const { get } = Map.prototype
    let reads = 0
    const counted = vi.spyOn(Map.prototype, 'get').mockImplementation(function (this: Map<unknown, unknown>, key) {
      // Without a limit the count doubles with every model, and the test would not end.
      if (++reads > 1_000_000) throw new Error('more than 1,000,000 reads')

      return get.call(this, key)
    })
    try {
      read(schemas)
    } finally {
      counted.mockRestore()
    }

    return reads
  }
  /** Models whose fields lead to the other models in different orders, and a merge of them all. */
  const inEveryOrder = (count: number, wrap: (next: Schema) => Schema): Record<string, Schema> => {
    const names = Array.from({ length: count }, (_, i) => `M${i}`)
    const swapped = [names[1], names[0], ...names.slice(2)]
    const models = names.map((name, i) => [name, object({ next: wrap(ref(names[(i + 1) % count] ?? '')), other: wrap(ref(swapped[i] ?? '')), [`own${i}`]: text })])

    return { ...Object.fromEntries(models), All: { allOf: names.map(ref) } }
  }

  it('a model that many ways lead to is looked at once', () => {
    const chain = (levels: number): Record<string, Schema> => {
      const pairs = Array.from({ length: levels }, (_, i) => ['P', 'Q'].map((side) => [`${side}${i + 1}`, { allOf: [ref(`P${i}`), ref(`Q${i}`), object({ [`${side}${i}`]: text })] }]))

      return { P0: object({ p: text }), Q0: object({ q: text }), ...Object.fromEntries(pairs.flat()) }
    }
    expect(readsFor(chain(24))).toBeLessThan(6 * readsFor(chain(12)))
  })

  it('the same models in another order are the same merge', () => {
    // The 7 models, `All`, and what its fields lead to: one for each model that can be declared last.
    expect(read(inEveryOrder(7, (next) => next)).models).toBe(15)
  })

  it('the items of many lists are merged at once', () => {
    const lists = (count: number) => inEveryOrder(count, (items) => ({ type: 'array', items }))
    expect(readsFor(lists(12))).toBeLessThan(10 * readsFor(lists(6)))
  })

  it('models that meet in ever new sets: a limit, and one note', () => {
    const steps = Array.from({ length: 20 }, (_, i) => [`M${i + 1}`, object({ a: ref(`M${i + 2}`), b: ref(`M${i + 2}`) })])
    const { notes } = read({ M0: object({ a: ref('M0'), b: { allOf: [ref('M0'), ref('M1')] } }), ...Object.fromEntries(steps), M21: object({ end: text }) })
    expect(notes.map((n) => n.code)).toEqual(['unsupported-schema'])
    expect(notes[0]?.message).toContain('more than 1000 shapes')
  })
})
