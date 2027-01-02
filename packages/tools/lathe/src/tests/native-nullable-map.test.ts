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
 * Each shape below must now lower on both targets with no dropped field. A
 * map of arrays builds too; only the native schema cannot check it, and the
 * report says so by name. What native code has no type for (free-form JSON) is
 * in `native-gaps.test.ts`.
 */
import { resolveConfig } from '../core/config'
import { generate } from '../core/generate'
import { classifyWarning, verifyNative } from '../verify/lower'
import { hasKotlinc, hasSwiftc } from './helpers/native-toolchain'
import { transform, validateKotlin, validateSwiftWithStubs } from './native-plugins'

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const obj = { type: 'object', properties: { from: { type: 'string' } }, required: ['from'] }

const INLINE_A = { type: 'object', properties: { a: { type: 'string' } }, required: ['a'] }
/** A property name longer than any class file name allows once a type is named after it. */
const LONG = 'k'.repeat(260)
/** A property name written to close the synthesized declaration and open a new one, on either target. */
const INJECTION = 'q: Int }; struct Evil { var z'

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
  // A nullable map value (`additionalProperties: { type: [V, null] }`) is `V?` on both targets, as on the web.
  'map of nullable strings': { Thing: thing({ m: { type: 'object', additionalProperties: { type: ['string', 'null'] } } }) },
  'map of nullable inline objects': {
    Thing: thing({ m: { type: 'object', additionalProperties: { ...INLINE_A, type: ['object', 'null'] } } }),
  },
  'map of nullable $ref': {
    O: obj,
    Thing: thing({ m: { type: 'object', additionalProperties: { anyOf: [ref('O'), { type: 'null' }] } } }, ['m']),
  },
  // Spec-controlled property names reach the names of the types the schema plugin synthesizes for a nested object,
  // an array item and a map value: a hyphen, a leading digit, a keyword, two keys that reduce to one name, and a key
  // written to splice code into the output.
  'hostile property names on synthesized types': {
    Thing: thing({
      'x-m': { type: 'object', additionalProperties: INLINE_A },
      '2fa': { type: 'object', additionalProperties: INLINE_A },
      class: { type: 'array', items: INLINE_A },
      fun: INLINE_A,
      a: { type: 'object', additionalProperties: INLINE_A },
      a_Value: INLINE_A,
      [INJECTION]: { type: 'object', additionalProperties: INLINE_A },
    }),
  },
  // A property name long enough that every type named after it (PMTC's lift of a direct inline object, lathe's hoist
  // of an array item / map value, the schema plugin's synthesized types) is too long for a class file name: kotlinc
  // failed "error while writing … .class". And the empty property name, which spelled `var _` / `` var `` ``.
  'a 260-character property name': {
    Thing: thing({ [LONG]: INLINE_A, [`${LONG}m`]: { type: 'object', additionalProperties: INLINE_A }, [`${LONG}a`]: { type: 'array', items: INLINE_A } }),
  },
  'an empty property name': { Thing: thing({ '': { type: 'string', minLength: 5 } }, ['']) },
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

describe('a property name never reaches a synthesized type name unsanitised', () => {
  const { module } = run(LOWERS['hostile property names on synthesized types'] as Record<string, unknown>)

  for (const target of ['swift', 'kotlin'] as const) {
    it(`${target}: every synthesized type name is an identifier, and nothing is spliced`, () => {
      const { code } = transform(module.contents, { target })
      const names = [...code.matchAll(/PyreonZodSchema_([^\s:(<>\]{,?)."]*)/g)].map((m) => m[1] ?? '')
      expect(names.length).toBeGreaterThan(0)
      for (const n of names) expect(n).toMatch(/^[A-Za-z_][A-Za-z0-9_]*$/)
      // The key survives only inside string literals (the JSON key), never as a declaration.
      expect(code).not.toMatch(/^\s*(struct|(data )?class|val|let|var) Evil/m)
      for (const line of code.split('\n').filter((l) => l.includes('struct Evil'))) expect(line).toMatch(/"q: Int }; struct Evil { var z"/)
      // `a` + `_Value` and the key `a_Value` reduce to one name: the second takes a suffix.
      expect(code).toMatch(/PyreonZodSchema_Thing(Value)?_A_Value_2\b/)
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

  it('a nullable map value is `V?` in the schema struct, never narrowed to `V`', () => {
    const { module: m } = run(LOWERS['map of nullable strings'] as Record<string, unknown>)
    expect(m.contents).toContain('m: z.record(z.string(), z.string().nullable()).optional()')
    expect(transform(m.contents, { target: 'swift' }).code).toContain('var m: [String: String?]? = nil')
    expect(transform(m.contents, { target: 'kotlin' }).code).toContain('var m: Map<String, String?>? = null')
    const { module: o } = run(LOWERS['map of nullable inline objects'] as Record<string, unknown>)
    expect(transform(o.contents, { target: 'swift' }).code).toMatch(/var m: \[String: PyreonZodSchema_\w+_M_Value\?\]\? = nil/)
  })

  it('a map model gets no schema binding of its own (it is inlined where used)', () => {
    const { module: alias } = run(LOWERS['map alias'] as Record<string, unknown>)
    expect(alias.contents).not.toMatch(/export const M = /)
    expect(alias.contents).toContain('m: z.record(z.string(), z.string())')
  })
})

describe('a map that the native schema cannot check is named', () => {
  it('a map of arrays: the field is named, and the module lowers', () => {
    const { module } = run({
      Thing: thing({ m: { type: 'object', additionalProperties: { type: 'array', items: { type: 'string' } } } }),
    })
    const report = verifyNative([module], transform)
    for (const f of report.files) {
      expect(f.verdict).toBe('lowers')
      expect(f.unchecked).toEqual(['Thing.m'])
      // The type an answer is decoded into has the field.
      expect(transform(module.contents, { target: f.target }).code).toMatch(f.target === 'swift' ? /struct Thing: Codable \{[^}]*var m: PyreonMap<String, \[String\]>\?/ : /class Thing\([^)]*var m: MutableMap<String, List<String>>\?/)
      expect(f.warnings.join('\n')).toMatch(/field `m` is a z\.record\(\) with an unsupported value type \(z\.array\(\)\)/)
    }
  })

  // The original #4924 failure shape: the map is the model's ONLY field, so dropping it emptied the schema, and the
  // declaration was reproduced verbatim (`zodSchema(z.object(…))` in Swift and Kotlin) under a warning that blamed
  // the wrong thing ("the schema argument is not an inline literal").
  describe('a map of arrays as the only field', () => {
    const { module } = run({
      Thing: { type: 'object', properties: { m: { type: 'object', additionalProperties: { type: 'array', items: { type: 'string' } } } } },
    })

    for (const target of ['swift', 'kotlin'] as const) {
      it(`${target}: the field is named, nothing is reproduced verbatim, and no zod symbol is left`, () => {
        const { code, warnings } = transform(module.contents, { target })
        const text = warnings.join('\n')
        expect(text).toMatch(/field `m` is a z\.record\(\) with an unsupported value type \(z\.array\(\)\)/)
        expect(text).toMatch(/declaration `Thing\w*`: every field was dropped \(`m`\), so the native struct has NO fields/)
        expect(text).not.toMatch(/VERBATIM|not an inline literal|silent-drop/)
        expect(code).not.toMatch(/zodSchema\(|\bz\.(object|record|array|string)\(/)
        const report = verifyNative([module], transform)
        expect(report.files.find((f) => f.target === target)).toMatchObject({ verdict: 'lowers', unchecked: ['Thing.m'] })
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

  it('under `validator: pyreon`, a map of $ref names the field and the value it cannot follow', () => {
    const { module } = run(LOWERS['map of $ref'] as Record<string, unknown>, 'pyreon')
    expect(module.contents).toContain('m: s.record(s.string(), O).optional()')
    for (const target of ['swift', 'kotlin'] as const) {
      const text = transform(module.contents, { target }).warnings.join('\n')
      expect(text).toMatch(/field `m` is a s\.record\(\) with a value that is not a s\.X\(\) call \(`O`: a reference to another schema/)
      expect(text).toMatch(/Dropping field/)
    }
  })
})
