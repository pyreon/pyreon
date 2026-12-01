/**
 * Component shapes the native modules used to drop while still naming them
 * (#4923, #4924), measured against the REAL native compiler — and, where the
 * toolchains are on the machine, against real `swiftc` / `kotlinc`.
 *
 * PMTC declares a struct only for a named OBJECT with fields. Every other
 * alias (`type W = { … } | null`, `type Tags = string[]`, a scalar, enum or
 * map alias) lowers to nothing and without a warning, so a field naming one
 * emitted Swift and Kotlin referencing a type that did not exist. A map
 * (`additionalProperties`) was spelled `object({})` on the native path, read
 * as a nested object with no fields and dropped — taking a map-only model's
 * whole struct with it, so `zodSchema(z.object(…))` was reproduced verbatim.
 *
 * Each shape below must now lower on both targets with no dropped field. The
 * two that still cannot (a map of arrays, free-form JSON) must say so by name.
 */
import { resolveConfig } from '../core/config'
import { generate } from '../core/generate'
import { classifyWarning, verifyNative } from '../verify/lower'
import { hasKotlinc, hasSwiftc } from './helpers/native-toolchain'
import { transform, validateKotlin, validateSwiftWithStubs } from './native-plugins'

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const obj = { type: 'object', properties: { from: { type: 'string' } }, required: ['from'] }

const thing = (props: Record<string, unknown>, required: string[] = []) => ({
  type: 'object',
  properties: { id: { type: 'string' }, ...props },
  required: ['id', ...required],
})

const spec = (schemas: Record<string, unknown>): string =>
  JSON.stringify({
    openapi: '3.1.0',
    info: { title: 'Repro', version: '1.0.0' },
    servers: [{ url: 'https://api.example.invalid' }],
    paths: {
      '/thing': {
        get: {
          operationId: 'getThing',
          responses: { 200: { description: 'ok', content: { 'application/json': { schema: ref('Thing') } } } },
        },
      },
    },
    components: { schemas },
  })

const run = (schemas: Record<string, unknown>, validator: 'zod' | 'pyreon' = 'zod') => {
  const out = generate(spec(schemas), resolveConfig({ input: 'x', target: 'multiplatform', validator }))
  const module = out.files.find((f) => f.path.endsWith('.native.tsx'))
  if (!module) throw new Error('no native module was generated')

  return { out, module }
}

/** Every shape that must LOWER: name → component schemas. */
const LOWERS: Record<string, Record<string, unknown>> = {
  // #4923 and the other spellings of a nullable component.
  'nullable object, 3.1 type list': {
    Window: { ...obj, type: ['object', 'null'] },
    Thing: thing({ window: ref('Window') }, ['window']),
  },
  'nullable object, 3.0 nullable: true': {
    Window: { ...obj, nullable: true },
    Thing: thing({ window: ref('Window') }, ['window']),
  },
  'nullable object, anyOf with null': {
    Window: { anyOf: [obj, { type: 'null' }] },
    Thing: thing({ window: ref('Window') }),
  },
  'nullable $ref, oneOf with null': {
    Inner: obj,
    Window: { oneOf: [ref('Inner'), { type: 'null' }] },
    Thing: thing({ window: ref('Window') }, ['window']),
  },
  'array alias': { Tags: { type: 'array', items: { type: 'string' } }, Thing: thing({ tags: ref('Tags') }, ['tags']) },
  'nullable array alias': {
    Tags: { type: ['array', 'null'], items: { type: 'string' } },
    Thing: thing({ tags: ref('Tags') }, ['tags']),
  },
  'nullable scalar alias': { S: { type: ['string', 'null'] }, Thing: thing({ s: ref('S') }, ['s']) },
  'nullable enum alias': { E: { type: ['string', 'null'], enum: ['a', 'b', null] }, Thing: thing({ e: ref('E') }) },
  // #4924 and the other map shapes.
  'map of numbers, the only field': {
    Thing: { type: 'object', properties: { scores: { type: 'object', additionalProperties: { type: 'number' } } } },
  },
  'map of numbers beside a field': { Thing: thing({ scores: { type: 'object', additionalProperties: { type: 'number' } } }) },
  'map of integers, required': {
    Thing: thing({ scores: { type: 'object', additionalProperties: { type: 'integer' } } }, ['scores']),
  },
  'map of inline objects': {
    Thing: thing({ m: { type: 'object', additionalProperties: { type: 'object', properties: { a: { type: 'string' } }, required: ['a'] } } }),
  },
  'map of $ref': { O: obj, Thing: thing({ m: { type: 'object', additionalProperties: ref('O') } }) },
  'map alias': { M: { type: 'object', additionalProperties: { type: 'string' } }, Thing: thing({ m: ref('M') }, ['m']) },
  'nullable map alias': {
    M: { type: ['object', 'null'], additionalProperties: { type: 'string' } },
    Thing: thing({ m: ref('M') }, ['m']),
  },
  // The same "inline object with no struct name" position as a map value.
  'array of inline objects': {
    Thing: thing({ n: { type: 'array', items: { type: 'object', properties: { a: { type: 'string' } }, required: ['a'] } } }),
  },
}

describe('component shapes a native module names now lower', () => {
  for (const [name, schemas] of Object.entries(LOWERS)) {
    describe(name, () => {
      const { module } = run(schemas)

      for (const target of ['swift', 'kotlin'] as const) {
        it(`${target}: no declaration is dropped, unlowered or broken`, () => {
          const { warnings } = transform(module.contents, { target })
          expect(warnings.filter((w) => classifyWarning(w) !== 'info')).toEqual([])
          const report = verifyNative([module], transform)
          expect(report.files.find((f) => f.target === target)?.verdict).toBe('lowers')
        })
      }

      describe.skipIf(!hasSwiftc())('swiftc', () => {
        it('swift: the emitted module compiles', () => {
          const res = validateSwiftWithStubs(transform(module.contents, { target: 'swift' }).code)
          expect(res.ok, res.error).toBe(true)
        })
      })

      describe.skipIf(!hasKotlinc())('kotlinc', () => {
        it('kotlin: the emitted module compiles', () => {
          const res = validateKotlin(transform(module.contents, { target: 'kotlin' }).code)
          expect(res.ok, res.error).toBe(true)
        })
      })
    })
  }
})

describe('#4923: a nullable object component is a struct, referenced as optional', () => {
  const { module } = run(LOWERS['nullable object, 3.1 type list'] as Record<string, unknown>)

  it('the native module declares the object and the reference adds `| null`', () => {
    expect(module.contents).toMatch(/export type Window = \{\n {2}from: string\n\}\n/)
    expect(module.contents).toContain('window: Window | null')
  })

  it('Swift and Kotlin declare Window and type the field optional', () => {
    const swift = transform(module.contents, { target: 'swift' }).code
    expect(swift).toMatch(/struct Window: Codable \{/)
    expect(swift).toContain('var window: Window?')
    const kotlin = transform(module.contents, { target: 'kotlin' }).code
    expect(kotlin).toContain('data class Window(')
    expect(kotlin).toContain('var window: Window?')
  })
})

describe('#4924: a map is a record on the native path', () => {
  const { module } = run(LOWERS['map of numbers, the only field'] as Record<string, unknown>)

  it('the native schema says record, not object({})', () => {
    expect(module.contents).toContain('scores: z.record(z.string(), z.number()).optional()')
    expect(module.contents).not.toContain('z.object({})')
  })

  it('the schema struct carries the map on both targets', () => {
    expect(transform(module.contents, { target: 'swift' }).code).toContain('var scores: [String: Double]? = nil')
    expect(transform(module.contents, { target: 'kotlin' }).code).toContain('var scores: Map<String, Double>? = null')
  })

  it('lowers under `validator: pyreon` too (s.record)', () => {
    const pyreon = run(LOWERS['map of numbers beside a field'] as Record<string, unknown>, 'pyreon').module
    expect(pyreon.contents).toContain('s.record(s.string(), s.number())')
    for (const target of ['swift', 'kotlin'] as const) {
      expect(transform(pyreon.contents, { target }).warnings.filter((w) => classifyWarning(w) !== 'info')).toEqual([])
    }
  })

  it('a map model gets no schema binding of its own (it is inlined where used)', () => {
    const { module: alias } = run(LOWERS['map alias'] as Record<string, unknown>)
    expect(alias.contents).not.toMatch(/export const M = /)
    expect(alias.contents).toContain('m: z.record(z.string(), z.string())')
  })
})

describe('shapes that still cannot lower say so by name', () => {
  it('a map of arrays: the field is reported, the rest of the model lowers', () => {
    const { module } = run({
      Thing: thing({ m: { type: 'object', additionalProperties: { type: 'array', items: { type: 'string' } } } }),
    })
    const report = verifyNative([module], transform)
    for (const f of report.files) {
      expect(f.verdict).toBe('partial')
      expect(f.warnings.join('\n')).toMatch(/field `m` is a z\.record\(\) with an unsupported value type \(z\.array\(\)\)/)
    }
  })

  it('free-form JSON is a `native-free-form-json` note naming every such field', () => {
    const { out } = run({
      Thing: thing({ m: { type: 'object', additionalProperties: true }, u: {}, free: { type: 'object' } }),
    })
    const notes = out.doc.notes.filter((n) => n.code === 'native-free-form-json')
    expect(notes).toHaveLength(1)
    expect(notes[0]?.at).toBe('#/components/schemas/Thing')
    expect(notes[0]?.message).toMatch(/`Thing\.m\{\}`, `Thing\.u`, `Thing\.free\{\}` are free-form JSON/)
  })

  it('the note is quiet for typed maps and for a web target', () => {
    const typed = run(LOWERS['map of numbers beside a field'] as Record<string, unknown>).out
    expect(typed.doc.notes.some((n) => n.code === 'native-free-form-json')).toBe(false)
    const web = generate(spec({ Thing: thing({ u: {} }) }), resolveConfig({ input: 'x', validator: 'zod' }))
    expect(web.doc.notes.some((n) => n.code === 'native-free-form-json')).toBe(false)
  })
})
