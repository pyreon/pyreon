/**
 * A string-keyed map field — `z.record(z.string(), V)` / `s.record(V)` — lowers to `[String: V]` (Swift) and
 * `Map<String, V>` (Kotlin), and `parse()` checks every value (#4924).
 *
 * It used to have no lowering at all. Lathe spelled an OpenAPI `additionalProperties` field as `object({})` on the
 * native path, which the recogniser read as a nested object with no fields: the field was dropped, and a model whose
 * only field was a map lost its struct entirely — `zodSchema(z.object(…))` was reproduced verbatim into Swift and
 * Kotlin, which failed on `z` / `zodSchema`. A record the walker cannot lower is reported BY FIELD and dropped, never
 * lowered as something narrower.
 */
import { describe, expect, it } from 'vitest'
import {
  _missingSwiftRuntime,
  _swiftRuntimeDirCacheSize,
  _swiftRuntimeSourcesDir,
  isKotlincAvailable,
  isSwiftcAvailable,
} from '../validate'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'
import { canRunKotlinLite, canRunSwift, jvmPath } from './differential-harness'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const zod = (shape: string): string =>
  `import { z } from 'zod'\nimport { zodSchema } from '@pyreon/validation'\nexport const Thing = zodSchema(z.object({ ${shape} }))\n`

const pyreon = (shape: string): string => `import { s } from '@pyreon/validate'\nexport const Thing = s.object({ ${shape} })\n`

describe('a record field lowers', () => {
  const cases: [string, string, RegExp, RegExp][] = [
    ['zod, number values', zod(`scores: z.record(z.string(), z.number())`), /var scores: \[String: Double\]/, /var scores: Map<String, Double>/],
    ['zod, optional int values', zod(`id: z.string(), n: z.record(z.string(), z.number().int()).optional()`), /var n: \[String: Int\]\? = nil/, /var n: Map<String, Long>\? = null/],
    ['zod, string values with a constraint', zod(`tags: z.record(z.string(), z.string().min(2))`), /var tags: \[String: String\]/, /var tags: Map<String, String>/],
    ['zod, boolean values', zod(`flags: z.record(z.string(), z.boolean())`), /var flags: \[String: Bool\]/, /var flags: Map<String, Boolean>/],
    ['zod, object values', zod(`byId: z.record(z.string(), z.object({ a: z.string() }))`), /var byId: \[String: PyreonZodSchema_Thing_ById_Value\]/, /var byId: Map<String, PyreonZodSchema_Thing_ById_Value>/],
    ['s, one-argument form', pyreon(`scores: s.record(s.number())`), /var scores: \[String: Double\]/, /var scores: Map<String, Double>/],
    ['s, key + value form', pyreon(`scores: s.record(s.string(), s.number())`), /var scores: \[String: Double\]/, /var scores: Map<String, Double>/],
  ]

  for (const [name, src, swiftField, kotlinField] of cases) {
    describe(name, () => {
      const swift = transform(src, { target: 'swift' })
      const kotlin = transform(src, { target: 'kotlin' })

      it('no field is dropped and nothing is reproduced verbatim', () => {
        for (const out of [swift, kotlin]) {
          expect(out.warnings.join('\n')).not.toMatch(/dropping|silent-drop|VERBATIM/i)
          expect(out.code).not.toMatch(/zodSchema\(|z\.object\(|s\.object\(/)
        }
      })

      it('the map field is typed', () => {
        expect(swift.code).toMatch(swiftField)
        expect(kotlin.code).toMatch(kotlinField)
      })

      describe.skipIf(!isSwiftcAvailable())('swiftc', () => {
        it('the emitted Swift type-checks', () => {
          const res = validateSwiftWithStubs(swift.code)
          expect(res.ok, res.error).toBe(true)
        })
      })

      describe.skipIf(!isKotlincAvailable())('kotlinc', () => {
        it('the emitted Kotlin type-checks', () => {
          const res = validateKotlin(kotlin.code)
          expect(res.ok, res.error).toBe(true)
        })
      })
    })
  }

  it('parse() reads every value and applies the value constraint per value', () => {
    const swift = transform(zod(`tags: z.record(z.string(), z.string().min(2))`), { target: 'swift' }).code
    expect(swift).toContain('for (tagsKey, tagsEntry) in tagsRaw {')
    expect(swift).toContain('min length 2 (value)')
    const kotlin = transform(zod(`tags: z.record(z.string(), z.string().min(2))`), { target: 'kotlin' }).code
    expect(kotlin).toContain('for ((tagsKey, tagsEntry) in tagsRaw) {')
    expect(kotlin).toContain('min length 2 (value)')
  })
})

describe('an object key never reaches a synthesized type name unsanitised', () => {
  // Spec-controlled keys (lathe writes an OpenAPI property name here verbatim): a hyphen, a leading digit, keywords,
  // two keys that reduce to one synthesized name, and a key written to close the declaration and open another.
  const INJECTION = 'q: Int }; struct Evil { var z'
  const A = 'z.object({ a: z.string() })'
  const shapes: [string, string][] = [
    [
      'nested object, array item and map value',
      zod(
        `'x-m': z.record(z.string(), ${A}), '2fa': z.record(z.string(), ${A}), class: ${A}, fun: z.array(${A}), ` +
          `a: z.record(z.string(), ${A}), a_Value: ${A}, 'tags-x': z.array(z.string().min(2)), ${JSON.stringify(INJECTION)}: ${A}`,
      ),
    ],
    [
      'discriminated-union variants',
      `import { z } from 'zod'\nimport { zodSchema } from '@pyreon/validation'\nexport const Pet = zodSchema(z.discriminatedUnion('t', [` +
        `z.object({ t: z.literal('1a'), n: z.string() }), z.object({ t: z.literal('a-b'), n: z.string() }), ` +
        `z.object({ t: z.literal('a_b'), n: z.string() }), z.object({ t: z.literal('companion'), n: z.string() }), ` +
        `z.object({ t: z.literal(${JSON.stringify(INJECTION)}), n: z.string() })]))\n`,
    ],
  ]

  for (const [name, src] of shapes) {
    describe(name, () => {
      const swift = transform(src, { target: 'swift' })
      const kotlin = transform(src, { target: 'kotlin' })

      it('every synthesized type name is an identifier, and nothing is spliced', () => {
        for (const out of [swift, kotlin]) {
          expect(out.warnings.join('\n')).not.toMatch(/dropping|silent-drop|VERBATIM/i)
          const names = [...out.code.matchAll(/PyreonZodSchema_([^\s:(<>\]{,?)."]*)/g)].map((m) => m[1] ?? '')
          for (const n of names) expect(n).toMatch(/^[A-Za-z_][A-Za-z0-9_]*$/)
          expect(out.code).not.toMatch(/^\s*(struct|(data )?class|val|let|var|case) Evil/m)
        }
      })

      describe.skipIf(!isSwiftcAvailable())('swiftc', () => {
        it('the emitted Swift type-checks', () => {
          const res = validateSwiftWithStubs(swift.code)
          expect(res.ok, res.error).toBe(true)
        })
      })

      describe.skipIf(!isKotlincAvailable())('kotlinc', () => {
        it('the emitted Kotlin type-checks', () => {
          const res = validateKotlin(kotlin.code)
          expect(res.ok, res.error).toBe(true)
        })
      })
    })
  }

  it('two keys that reduce to one name take a deterministic suffix', () => {
    const { code } = transform(shapes[0]![1], { target: 'swift' })
    expect(code).toContain('struct PyreonZodSchema_Thing_A_Value: Codable')
    expect(code).toContain('struct PyreonZodSchema_Thing_A_Value_2: Codable')
    expect(code).toContain('struct PyreonZodSchema_Thing_XM_Value: Codable')
    expect(code).toContain('struct PyreonZodSchema_Thing__2fa_Value: Codable')
    const union = transform(shapes[1]![1], { target: 'kotlin' }).code
    expect(union).toContain('data class _1a(')
    expect(union).toContain('data class AB(')
    expect(union).toContain('data class A_b(')
    expect(union).toContain('data class Companion_2(')
  })
})

const RUNTIME = join(__dirname, '../../..')

/** Compile the schema `src` lowers to with the shipped PyreonSchema.swift, run `main`, return stdout. */
function runSwiftSchema(src: string, main: string): string {
  const code = transform(src, { target: 'swift' }).code.replace(/^import (SwiftUI|PyreonRuntime)$/gm, '')
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-record-swift-'))
  try {
    writeFileSync(join(dir, 'main.swift'), `import Foundation\n${code}\n${main}\n`)
    execFileSync('swiftc', ['-o', join(dir, 'run'), join(RUNTIME, 'runtime-swift/Sources/PyreonRuntime/PyreonSchema.swift'), join(dir, 'main.swift')], { stdio: 'pipe' })
    return execFileSync(join(dir, 'run'), { encoding: 'utf8' })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * The Kotlin twin of `runSwiftSchema`, on any JDK: the shipped PyreonSchema.kt needs kotlinx-serialization, which only
 * the Gradle cache has, so the types and read helpers `parse()` touches are declared here as that file declares them.
 */
function runKotlinSchema(src: string, main: string): string {
  const code = transform(src, { target: 'kotlin' }).code.replace(/^import .*$/gm, '').replace(/^package .*$/gm, '').replace(/^@Serializable$/gm, '')
  const runtime = [
    'sealed class PyreonSchemaError(message: String) : Exception(message) {',
    '    data class Missing(val field: String, val expected: String, val nullable: Boolean = false) : PyreonSchemaError("missing $field")',
    '    data class WrongType(val field: String, val expected: String) : PyreonSchemaError("wrong type $field")',
    '    data class ConstraintViolation(val field: String, val rule: String) : PyreonSchemaError("violated $rule")',
    '    companion object {',
    '        fun failedRead(input: Map<String, Any?>, field: String, expected: String): PyreonSchemaError =',
    '            if (!input.containsKey(field) || input[field] === PyreonTypedNil) Missing(field, expected) else WrongType(field, expected)',
    '    }',
    '}',
    'object PyreonTypedNil',
    'fun pyreonSchemaHasValue(input: Map<String, Any?>, key: String, acceptsNull: Boolean): Boolean =',
    '    input.containsKey(key) && input[key] !== PyreonTypedNil && !(acceptsNull && input[key] == null)',
    'fun pyreonSchemaIsNull(value: Any?): Boolean = value == null || value === PyreonTypedNil',
    'data class PyreonParseResult<T>(val success: Boolean, val data: T?)',
  ].join('\n')
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-record-kotlin-'))
  try {
    writeFileSync(join(dir, 'Main.kt'), `${runtime}\n${code}\nfun main() {\n${main}\n}\n`)
    execFileSync('kotlinc', ['-nowarn', join(dir, 'Main.kt'), '-include-runtime', '-d', join(dir, 'run.jar')], { stdio: 'pipe' })
    return execFileSync(jvmPath()!, ['-cp', join(dir, 'run.jar'), 'MainKt'], { encoding: 'utf8' })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('a nullable map value is `V?`, and parse() keeps a null value as the web does', () => {
  const src = zod(`m: z.record(z.string(), z.string().min(2).nullable()), o: z.record(z.string(), z.object({ a: z.string() }).nullable())`)
  const swift = transform(src, { target: 'swift' })
  const kotlin = transform(src, { target: 'kotlin' })

  it('both fields lower with no warning, typed with an optional value', () => {
    for (const out of [swift, kotlin]) expect(out.warnings).toEqual([])
    expect(swift.code).toContain('var m: [String: String?] = [:]')
    expect(swift.code).toContain('var o: [String: PyreonZodSchema_Thing_O_Value?] = [:]')
    expect(kotlin.code).toContain('var m: Map<String, String?> = emptyMap()')
    expect(kotlin.code).toContain('var o: Map<String, PyreonZodSchema_Thing_O_Value?> = emptyMap()')
  })

  // The web: `{ m: { a: null, b: 'xy' }, o: { a: null, b: { a: 'q' } } }` parses; `{ m: { b: 'x' } }` fails `.min(2)`;
  // `{ m: { a: 5 } }` fails the type.
  const swiftMain = [
    `func run(_ json: String) { do { let r = try PyreonZodSchema_Thing.parse(try JSONSerialization.jsonObject(with: json.data(using: .utf8)!) as! [String: Any]); print("ok", r.m.count, r.m.keys.sorted(), r.m["a"]! == nil, r.m["b"]! ?? "-", r.o["a"]! == nil, r.o["b"]!!.a) } catch { print("err") } }`,
    `run(#"{"m":{"a":null,"b":"xy"},"o":{"a":null,"b":{"a":"q"}}}"#)`,
    `run(#"{"m":{"b":"x"},"o":{}}"#)`,
    `run(#"{"m":{"a":5},"o":{}}"#)`,
  ].join('\n')
  const kotlinMain = [
    `fun run(input: Map<String, Any?>) { try { val r = PyreonZodSchema_Thing.parse(input); println("ok " + r.m.size + " " + r.m.keys.sorted() + " " + (r.m.containsKey("a") && r.m["a"] == null) + " " + r.m["b"] + " " + (r.o.containsKey("a") && r.o["a"] == null) + " " + r.o["b"]?.a) } catch (e: PyreonSchemaError) { println("err") } }`,
    `run(mapOf("m" to mapOf("a" to null, "b" to "xy"), "o" to mapOf("a" to null, "b" to mapOf("a" to "q"))))`,
    `run(mapOf("m" to mapOf("b" to "x"), "o" to emptyMap<String, Any?>()))`,
    `run(mapOf("m" to mapOf("a" to 5L), "o" to emptyMap<String, Any?>()))`,
  ].join('\n')

  describe.skipIf(!canRunSwift())('swift, run', () => {
    it('a null value is kept, a constraint and a type still fail', () => {
      expect(runSwiftSchema(src, swiftMain).trim().split('\n')).toEqual(['ok 2 ["a", "b"] true xy true q', 'err', 'err'])
    })
  })

  describe.skipIf(!canRunKotlinLite())('kotlin, run', () => {
    it('a null value is kept, a constraint and a type still fail', () => {
      expect(runKotlinSchema(src, kotlinMain).trim().split('\n')).toEqual(['ok 2 [a, b] true xy true q', 'err', 'err'])
    })
  })
})

describe('a record the walker cannot lower is reported by field', () => {
  it('an unsupported value type names the field and the value', () => {
    const { warnings } = transform(zod(`id: z.string(), m: z.record(z.string(), z.array(z.string()))`), { target: 'swift' })
    expect(warnings.join('\n')).toMatch(/field `m` is a z\.record\(\) with an unsupported value type \(z\.array\(\)\).*Dropping field/)
  })

  it('a key schema other than a bare string() names the field', () => {
    const { warnings } = transform(zod(`id: z.string(), m: z.record(z.string().min(1), z.number())`), { target: 'swift' })
    expect(warnings.join('\n')).toMatch(/field `m` is a z\.record\(\) whose key schema is not a bare z\.string\(\)/)
  })
})

describe('the Swift runtime is found where an INSTALLED project has it (#4924)', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-runtime-swift-')))
  const runtime = (dir: string): void => {
    mkdirSync(join(dir, 'Sources', 'PyreonRuntime'), { recursive: true })
    writeFileSync(join(dir, 'Sources', 'PyreonRuntime', 'PyreonCollections.swift'), '// collections\n')
    writeFileSync(join(dir, 'package.json'), '{"name":"@pyreon/native-runtime-swift"}')
  }
  /** A file of an installed compiler, as deep in its `lib/` as the bundler chooses to put it. */
  const compilerFile = (install: string, ...rel: string[]): string => {
    const file = join(install, 'node_modules', '@pyreon', 'native-compiler', ...rel)
    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(file, '')

    return file
  }

  it('resolved from the compiler, at any depth of its bundle (lib/index.js or lib/_chunks/…)', () => {
    const install = join(root, 'hoisted')
    runtime(join(install, 'node_modules', '@pyreon', 'native-runtime-swift'))
    const expected = join(install, 'node_modules', '@pyreon', 'native-runtime-swift', 'Sources', 'PyreonRuntime')
    for (const rel of [['lib', 'index.js'], ['lib', '_chunks', 'validate-abc123.js']]) {
      expect(_swiftRuntimeSourcesDir(join(root, 'nowhere'), compilerFile(install, ...rel))).toBe(expected)
    }
  })

  it('a strict (isolated) install: the peer is linked into the compiler\'s own node_modules', () => {
    const store = join(root, 'isolated', 'node_modules', '.pnpm', 'native-compiler', 'node_modules', '@pyreon')
    runtime(join(store, 'native-runtime-swift'))
    const file = join(store, 'native-compiler', 'lib', '_chunks', 'validate.js')
    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(file, '')
    expect(_swiftRuntimeSourcesDir(join(root, 'nowhere'), file)).toBe(join(store, 'native-runtime-swift', 'Sources', 'PyreonRuntime'))
  })

  it('resolved from the project when the compiler cannot see it', () => {
    const project = join(root, 'project')
    const pkg = join(project, 'node_modules', '@pyreon', 'native-runtime-swift')
    runtime(pkg)
    writeFileSync(join(project, 'package.json'), '{"name":"app"}')
    expect(_swiftRuntimeSourcesDir(project, compilerFile(join(root, 'bare'), 'lib', 'index.js'))).toBe(
      join(pkg, 'Sources', 'PyreonRuntime'),
    )
  })

  it('absent: a source naming PyreonMap fails by NAME, not as an emit error', () => {
    expect(_swiftRuntimeSourcesDir(join(root, 'none'), compilerFile(join(root, 'none'), 'lib', 'index.js'))).toBeUndefined()
    const res = _missingSwiftRuntime('struct T: Codable { var m: PyreonMap<String, Double> }', undefined)
    expect(res?.ok).toBe(false)
    expect(res?.error).toMatch(/PyreonMap from @pyreon\/native-runtime-swift, which was not found/)
    expect(_missingSwiftRuntime('struct T: Codable { var m: [String: Double] }', undefined)).toBeUndefined()
  })

  it('this checkout resolves its own runtime from the compiler (the declared peer)', () => {
    expect(_swiftRuntimeSourcesDir(join(root, 'nowhere'))).toMatch(/runtime-swift[\\/]Sources[\\/]PyreonRuntime$/)
  })

  it('the lookup cache is bounded: the oldest entry is evicted', () => {
    const install = join(root, 'many')
    runtime(join(install, 'node_modules', '@pyreon', 'native-runtime-swift'))
    const from = compilerFile(install, 'lib', 'index.js')
    for (let i = 0; i < 40; i++) _swiftRuntimeSourcesDir(join(root, `cwd-${i}`), from)
    expect(_swiftRuntimeDirCacheSize()).toBe(16)
  })

  it('cleans up', () => {
    rmSync(root, { recursive: true, force: true })
  })
})
