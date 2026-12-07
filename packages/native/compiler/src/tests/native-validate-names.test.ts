/**
 * Every NAME a lowered schema declares is built from an object key — spec-controlled when lathe wrote the schema — and
 * every entry of a shape either lowers or is reported. Measured through the real compiler and, where the toolchains
 * are on the machine, real `swiftc` / `kotlinc` (and a run of the emitted `parse()` on both).
 *
 * - An entry the walker cannot read (a spread `...base.shape`) is DROPPED BY NAME. It was skipped silently: a
 *   spread-only shape became an empty struct that accepts any object on iOS/Android, with no warning at all.
 * - The empty key `''` lowers (the web validates `{ "": … }`): the property is `_empty`, the key stays the JSON key.
 * - `Type` / `Protocol` are backticked (a Swift type member may not be named either).
 * - Two keys one target spells alike (`'x-m'` / `xM`, `日本` / `😀`, the Kotlin getters of `a` / `A`) get distinct
 *   properties and `parse()` locals, each still read by its own key.
 * - Synthesized type names are unique in the MODULE (a nested `A` + `b` beside a top-level `A_B`), never take a
 *   hand-written binding's name, and are short enough for `kotlinc` to write their class files.
 * - A user type named `Result` does not shadow `kotlin.Result` in `safeParse`.
 * - PMTC's own struct (a model type, outside the schema plugin) cannot rename a colliding key, so the collision is a
 *   named "does NOT compile" diagnostic instead of an unexplained compile failure.
 */
import { describe, expect, it } from 'vitest'
import { _swiftRuntimeSourcesDir, isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'
import {
  KOTLIN_SCHEMA_RESERVED,
  SWIFT_SCHEMA_RESERVED,
} from '../../../../fundamentals/validation/src/native-plugin/synth-names'
import { canRunKotlinLite, canRunSwift, jvmPath } from './differential-harness'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ZOD_HEAD = `import { z } from 'zod'\nimport { zodSchema } from '@pyreon/validation'\nimport { Base } from './base'\n`
const zod = (shape: string): string => `${ZOD_HEAD}export const Thing = zodSchema(z.object({ ${shape} }))\n`

const pyreon = (shape: string): string =>
  `import { s } from '@pyreon/validate'\nimport { Base } from './base'\nexport const Thing = s.object({ ${shape} })\n`

const arktype = (shape: string): string =>
  `import { type } from 'arktype'\nimport { arktypeSchema } from '@pyreon/validation'\nimport { Base } from './base'\nexport const Thing = arktypeSchema(type({ ${shape} }))\n`

/** Both targets' output, and whether each compiles (`undefined` when the toolchain is absent). */
function lower(src: string) {
  const swift = transform(src, { target: 'swift' })
  const kotlin = transform(src, { target: 'kotlin' })

  return { swift, kotlin }
}

function expectCompiles(out: ReturnType<typeof lower>): void {
  if (isSwiftcAvailable()) {
    const res = validateSwiftWithStubs(out.swift.code)
    expect(res.ok, res.error).toBe(true)
  }
  if (isKotlincAvailable()) {
    const res = validateKotlin(out.kotlin.code)
    expect(res.ok, res.error).toBe(true)
  }
}

const RUNTIME = join(__dirname, '../../..')

/** Compile the schema `src` lowers to with the shipped PyreonSchema.swift, run `main`, return stdout. */
function runSwiftSchema(src: string, main: string): string {
  const code = transform(src, { target: 'swift' }).code.replace(/^import (SwiftUI|PyreonRuntime)$/gm, '')
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-names-swift-'))
  try {
    writeFileSync(join(dir, 'main.swift'), `import Foundation\n${code}\n${main}\n`)
    execFileSync('swiftc', ['-o', join(dir, 'run'), join(RUNTIME, 'runtime-swift/Sources/PyreonRuntime/PyreonSchema.swift'), join(dir, 'main.swift')], { stdio: 'pipe' })
    return execFileSync(join(dir, 'run'), { encoding: 'utf8' })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The Kotlin twin, on any JDK, with the two runtime types `parse()` touches declared as PyreonSchema.kt does. */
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
  ].join('\n')
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-names-kotlin-'))
  try {
    writeFileSync(join(dir, 'Main.kt'), `${runtime}\n${code}\nfun main() {\n${main}\n}\n`)
    execFileSync('kotlinc', ['-nowarn', join(dir, 'Main.kt'), '-include-runtime', '-d', join(dir, 'run.jar')], { stdio: 'pipe' })
    return execFileSync(jvmPath()!, ['-cp', join(dir, 'run.jar'), 'MainKt'], { encoding: 'utf8' })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** A warning lathe's `--strict-native` treats as a failure (`verify/lower.ts` classifies by `\bdropped\b`). */
const DROPPED = /\bdropped\b/

describe('an entry of a shape that cannot be read is dropped BY NAME', () => {
  const cases: [string, string, string][] = [
    ['zod, spread only', zod(`...Base.shape`), '...Base.shape'],
    ['s, spread only', pyreon(`...Base.shape`), '...Base.shape'],
    ['arktype, spread only', arktype(`...Base`), '...Base'],
  ]
  for (const [name, src, spread] of cases) {
    it(`${name}: the spread is named, and the empty struct says every field was dropped`, () => {
      const out = lower(src)
      for (const { warnings } of [out.swift, out.kotlin]) {
        const text = warnings.join('\n')
        expect(text).toContain(`the spread \`${spread}\` cannot be read at compile time`)
        expect(text).toMatch(/every field was dropped \(`\.\.\./)
        for (const w of warnings) expect(w).toMatch(DROPPED)
      }
      expectCompiles(out)
    })
  }

  const beside: [string, string][] = [
    ['zod', zod(`id: z.string(), ...Base.shape`)],
    ['s', pyreon(`id: s.string(), ...Base.shape`)],
    ['arktype', arktype(`id: 'string', ...Base`)],
  ]
  for (const [name, src] of beside) {
    it(`${name}: a spread beside real fields is reported too, and the real field still lowers`, () => {
      const out = lower(src)
      expect(out.swift.warnings).toHaveLength(1)
      expect(out.swift.warnings[0]).toMatch(/the spread `\.\.\.Base(\.shape)?` cannot be read at compile time, so every field it adds is dropped/)
      expect(out.swift.code).toContain('var id: String = ""')
      expect(out.kotlin.code).toContain('var id: String = ""')
      expectCompiles(out)
    })
  }

  it('a computed key beside real fields is a dropped-class warning too', () => {
    const { swift } = lower(`${ZOD_HEAD}const k = 'a'\nexport const Thing = zodSchema(z.object({ id: z.string(), [k]: z.string() }))\n`)
    expect(swift.warnings.find((w) => w.includes('`[k]`'))).toMatch(DROPPED)
  })
})

describe('the empty key lowers, spelled `_empty`, read and written by its key', () => {
  for (const [name, src] of [
    ['zod', zod(`'': z.string().min(5)`)],
    ['s', pyreon(`'': s.string().min(5)`)],
  ] as const) {
    it(`${name}: a field, not an empty struct`, () => {
      const out = lower(src)
      for (const { warnings } of [out.swift, out.kotlin]) expect(warnings).toEqual([])
      expect(out.swift.code).toContain('var _empty: String = ""')
      expect(out.swift.code).toContain('case _empty = ""')
      expect(out.swift.code).toContain('input[""]')
      expect(out.kotlin.code).toContain('var _empty: String = ""')
      expect(out.kotlin.code).toContain('input[""]')
      expectCompiles(out)
    })
  }

  describe.skipIf(!canRunSwift())('swift, run', () => {
    it('`{"": …}` is validated by its constraint, and encodes back under the key ""', () => {
      const main = [
        `func run(_ json: String) { do { let r = try PyreonZodSchema_Thing.parse(try JSONSerialization.jsonObject(with: json.data(using: .utf8)!) as! [String: Any]); print("ok", r._empty, String(data: try JSONEncoder().encode(r), encoding: .utf8)!) } catch { print("err") } }`,
        `run(#"{"":"hello"}"#)`,
        `run(#"{"":"hi"}"#)`,
      ].join('\n')
      expect(runSwiftSchema(zod(`'': z.string().min(5)`), main).trim().split('\n')).toEqual(['ok hello {"":"hello"}', 'err'])
    })
  })
})

describe('a member name a key spells is legal and unique in its struct', () => {
  it('a key of underscores only (`_`) is `__empty`, read by its key', () => {
    const out = lower(zod(`_: z.string(), __: z.string()`))
    expect(out.swift.code).toContain('var __empty: String = ""')
    expect(out.swift.code).toContain('case __empty = "_"')
    expect(out.kotlin.code).toContain('var ___empty: String = ""')
    expect(out.kotlin.code).toContain('input["_"]')
    expectCompiles(out)
  })

  it('`Type` and `Protocol` are backticked Swift members', () => {
    const out = lower(zod(`Type: z.string(), Protocol: z.string()`))
    expect(out.swift.code).toContain('var `Type`: String = ""')
    expect(out.swift.code).toContain('var `Protocol`: String = ""')
    expectCompiles(out)
  })

  const COLLIDING = zod(
    `'x-m': z.string(), xM: z.string().min(2), '日本': z.string(), '😀': z.string(), a: z.string(), A: z.string(), ` +
      `m1: z.record(z.string(), z.string()), 'm-1': z.record(z.string(), z.number())`,
  )

  it('two keys one target spells alike get distinct members and locals; the key whose name IS the key keeps it', () => {
    const out = lower(COLLIDING)
    for (const { warnings } of [out.swift, out.kotlin]) expect(warnings).toEqual([])
    expect(out.swift.code).toContain('var xM: String = ""')
    expect(out.swift.code).toContain('var xM_2: String = ""')
    expect(out.swift.code).toContain('case xM_2 = "x-m"')
    expect(out.swift.code).toContain('case ___empty_2 = "😀"')
    expect(out.swift.code).toContain('var m1_2: [String: Double] = [:]')
    // Kotlin quotes `x-m`, so only the JVM getter clash (`a` / `A` → `getA`) and the locals need a suffix.
    expect(out.kotlin.code).toContain('var A_2: String = ""')
    expect(out.kotlin.code).toContain('A_2 = AVal')
    expect(out.kotlin.code).toContain('val m1_2Val: Map<String, Double> = run {')
    expectCompiles(out)
  })

  const swiftMain = [
    `func run(_ json: String) { do { let r = try PyreonZodSchema_Thing.parse(try JSONSerialization.jsonObject(with: json.data(using: .utf8)!) as! [String: Any]); print("ok", r.xM_2, r.xM, r.___empty, r.___empty_2, r.a, r.A, r.m1["k"]!, r.m1_2["k"]!) } catch { print("err") } }`,
    `run(#"{"x-m":"1","xM":"22","日本":"3","😀":"4","a":"5","A":"6","m1":{"k":"7"},"m-1":{"k":8.5}}"#)`,
    `run(#"{"x-m":"1","xM":"2","日本":"3","😀":"4","a":"5","A":"6","m1":{"k":"7"},"m-1":{"k":8.5}}"#)`,
  ].join('\n')
  const kotlinMain = [
    `fun run(input: Map<String, Any?>) { try { val r = PyreonZodSchema_Thing.parse(input); println(listOf("ok", r.\`x-m\`, r.xM, r.\`日本\`, r.\`😀\`, r.a, r.A_2, r.m1["k"], r.\`m-1\`["k"]).joinToString(" ")) } catch (e: PyreonSchemaError) { println("err") } }`,
    `run(mapOf("x-m" to "1", "xM" to "22", "日本" to "3", "😀" to "4", "a" to "5", "A" to "6", "m1" to mapOf("k" to "7"), "m-1" to mapOf("k" to 8.5)))`,
    `run(mapOf("x-m" to "1", "xM" to "2", "日本" to "3", "😀" to "4", "a" to "5", "A" to "6", "m1" to mapOf("k" to "7"), "m-1" to mapOf("k" to 8.5)))`,
  ].join('\n')

  describe.skipIf(!canRunSwift())('swift, run', () => {
    it('each key lands in its own property, and the constraint is the right key\'s', () => {
      expect(runSwiftSchema(COLLIDING, swiftMain).trim().split('\n')).toEqual(['ok 1 22 3 4 5 6 7 8.5', 'err'])
    })
  })

  describe.skipIf(!canRunKotlinLite())('kotlin, run', () => {
    it('each key lands in its own property, and the constraint is the right key\'s', () => {
      expect(runKotlinSchema(COLLIDING, kotlinMain).trim().split('\n')).toEqual(['ok 1 22 3 4 5 6 7 8.5', 'err'])
    })
  })
})

describe('a key that names code the schema struct itself generates is renamed, read by its key', () => {
  const RESERVED = [...SWIFT_SCHEMA_RESERVED, ...KOTLIN_SCHEMA_RESERVED, 'PyreonZodSchema_X']
  const src = zod(
    `${RESERVED.map((k) => `${k}: z.string().min(2)`).join(', ')}, link: z.string().url().uuid(), n: z.number(), i: z.number().int()`,
  )

  it('every reserved key gets a trailing `_` on the target that reserves it, and both targets compile', () => {
    const out = lower(src)
    for (const { warnings } of [out.swift, out.kotlin]) expect(warnings).toEqual([])
    for (const k of SWIFT_SCHEMA_RESERVED) {
      expect(out.swift.code).toContain(`var ${k}_: String = ""`)
      expect(out.swift.code).toContain(`case ${k}_ = "${k}"`)
    }
    expect(out.swift.code).toContain('var PyreonZodSchema_X_: String = ""')
    expect(out.kotlin.code).toContain('var Companion_: String = ""')
    expect(out.kotlin.code).toContain('input["Companion"]')
    expectCompiles(out)
  })

  it('the Swift set covers every name the emitted struct calls unqualified (derived from the emit, not listed by hand)', () => {
    const sources = [
      zod(`a: z.string().min(1).max(9).email().url().uuid().regex(/x/i), n: z.number().min(1), i: z.number().int(), ` +
        `m: z.record(z.string(), z.number().nullable()), o: z.object({ q: z.string() }).optional(), ao: z.array(z.object({ q: z.string() }))`),
      `import { s } from '@pyreon/validate'\nexport const Rich = s.object({ a: s.string().email().url({ protocol: /^https$/ }), ` +
        `h: s.string().url(), i: s.number().int(), m: s.record(s.object({ q: s.string() })) })\n` +
        `export function check(v: unknown): boolean { return s.object({ a: s.string().min(1) }).safeParse(v).ok }\n`,
    ]
    const called = new Set<string>()
    for (const source of sources) {
      const { code } = transform(source, { target: 'swift' })
      for (const m of code.matchAll(/(?<![.\w`$])([A-Z][A-Za-z0-9_]*|abs)(?=[(.])/g)) {
        if (!m[1]!.startsWith('PyreonZodSchema_')) called.add(m[1]!)
      }
    }
    expect(called.size).toBeGreaterThan(5)
    for (const name of called) expect(SWIFT_SCHEMA_RESERVED, name).toContain(name)
  })
})

describe('a synthesized type name is unique in the module and short enough to write', () => {
  it('a nested `A` + `b` never takes the name of a top-level schema `A_B`', () => {
    const src = `${ZOD_HEAD}export const A = zodSchema(z.object({ b: z.object({ c: z.string() }) }))\nexport const A_B = zodSchema(z.object({ d: z.string() }))\n`
    const out = lower(src)
    expect(out.swift.code).toContain('struct PyreonZodSchema_A_B_2: Codable')
    expect(out.swift.code.match(/^struct PyreonZodSchema_A_B: Codable/gm)).toHaveLength(1)
    expectCompiles(out)
  })

  it('nor the name of a hand-written module binding', () => {
    const src = `${ZOD_HEAD}export const Thing_A = 1\nexport const Thing = zodSchema(z.object({ a: z.object({ c: z.string() }) }))\n`
    const out = lower(src)
    expect(out.swift.code).toContain('struct PyreonZodSchema_Thing_A_2: Codable')
    expectCompiles(out)
  })

  it('a 260-character key is shortened to a stable name both toolchains can write', () => {
    const key = 'k'.repeat(260)
    const out = lower(
      `${zod(`${key}: z.object({ c: z.string() })`)}export const U = zodSchema(z.discriminatedUnion('t', [z.object({ t: z.literal('${'v'.repeat(260)}') })]))\n`,
    )
    const names = [...out.kotlin.code.matchAll(/class (\w+)/g)].map((m) => m[1]!)
    for (const n of names) expect(n.length).toBeLessThanOrEqual(16 + 96)
    expect(out.kotlin.code).toMatch(/PyreonZodSchema_Thing_Kk+_[0-9a-f]{8}\b/)
    expect(transform(zod(`${key}: z.object({ c: z.string() })`), { target: 'kotlin' }).code).toBe(
      transform(zod(`${key}: z.object({ c: z.string() })`), { target: 'kotlin' }).code,
    )
    expectCompiles(out)
  })

  it('a schema renamed after a type of the same name keeps its synthesized names within the cap', () => {
    // The schema `Thing` beside `type Thing` is renamed (`ThingValue`), and its aux names follow it.
    const out = lower(`${ZOD_HEAD}export type Thing = { a: string }\nexport const Thing = zodSchema(z.object({ ${'k'.repeat(260)}: z.object({ c: z.string() }) }))\n`)
    const names = [...out.kotlin.code.matchAll(/PyreonZodSchema_(\w+)/g)].map((m) => m[1]!)
    expect(names.some((n) => n.startsWith('ThingValue_Kkk'))).toBe(true)
    for (const n of names) expect(n.length).toBeLessThanOrEqual(96)
    expectCompiles(out)
  })

  it('a user type named `Result` does not shadow kotlin.Result in safeParse', () => {
    const out = lower(`${ZOD_HEAD}export type Result = { a: string }\nexport const Thing = zodSchema(z.object({ a: z.string() }))\n`)
    expect(out.kotlin.code).toContain('fun safeParse(input: Map<String, Any?>): kotlin.Result<PyreonZodSchema_Thing> {')
    expectCompiles(out)
  })
})

describe("PMTC's own struct: a key that cannot be spelled is kept, a collision is named", () => {
  it('the empty key and `Type` compile, keeping the JSON key (CodingKeys / @SerialName)', () => {
    const out = lower(`export type T = { '': string; Type: string; Protocol: number }\n`)
    expect(out.swift.code).toContain('var _empty: String')
    expect(out.swift.code).toContain('case _empty = ""')
    expect(out.swift.code).toContain('var `Type`: String')
    expect(out.kotlin.code).toContain('@SerialName("") var _empty: String')
    expectCompiles(out)
  })

  it('two keys one Swift property spells: a named "does NOT compile" warning', () => {
    const { warnings } = transform(`export type T = { 'x-m': string; xM: string }\n`, { target: 'swift' })
    expect(warnings).toEqual([
      'struct `T`: the keys "x-m" and "xM" are all the Swift property `xM`, so the generated Swift does NOT compile (invalid redeclaration). Rename one of the keys in the source type (for a generated client, in the spec).',
    ])
  })

  it('a key `_` (no property name on either target): a named "does NOT compile" warning', () => {
    expect(transform(`export type T = { _: string }\n`, { target: 'swift' }).warnings).toEqual([
      'struct `T`: the key "_" is no Swift property name (`var _` binds nothing), so the generated Swift does NOT compile. Rename the key in the source type (for a generated client, in the spec).',
    ])
    expect(transform(`export type T = { _: string }\n`, { target: 'kotlin' }).warnings).toEqual([
      'struct `T`: the key "_" is a name Kotlin reserves, so the generated Kotlin does NOT compile. Rename the key in the source type (for a generated client, in the spec).',
    ])
  })

  it('a key named like the code Codable / kotlinx generate in the struct: a named "does NOT compile" warning', () => {
    expect(transform(`export type T = { CodingKeys: string }\n`, { target: 'swift' }).warnings).toEqual([
      'struct `T`: the key "CodingKeys" is the name of the nested enum `Codable` synthesizes, so the generated Swift does NOT compile (the struct no longer conforms to Decodable). Rename the key in the source type (for a generated client, in the spec).',
    ])
    expect(transform(`export type T = { Companion: string }\n`, { target: 'kotlin' }).warnings).toEqual([
      'struct `T`: the key "Companion" is the name of the companion object kotlinx-serialization generates for a @Serializable class, so the generated Kotlin does NOT compile on the real build (conflicting declarations). Rename the key in the source type (for a generated client, in the spec).',
    ])
  })

  it('two keys with one Kotlin getter: a named "does NOT compile" warning', () => {
    const { warnings } = transform(`export type T = { a: string; A: string }\n`, { target: 'kotlin' })
    expect(warnings).toEqual([
      'struct `T`: the keys "a" and "A" are all the Kotlin property getter `getA()`, so the generated Kotlin does NOT compile (platform declaration clash). Rename one of the keys in the source type (for a generated client, in the spec).',
    ])
  })
})

describe('a cached Swift runtime location that has gone is resolved again', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-runtime-moved-')))
  const install = join(root, 'app')
  const pkg = join(install, 'node_modules', '@pyreon', 'native-runtime-swift')
  const compilerFile = join(install, 'node_modules', '@pyreon', 'native-compiler', 'lib', 'index.js')

  it('a moved package is not answered from the cache', () => {
    mkdirSync(join(pkg, 'Sources', 'PyreonRuntime'), { recursive: true })
    writeFileSync(join(pkg, 'Sources', 'PyreonRuntime', 'PyreonCollections.swift'), '// collections\n')
    writeFileSync(join(pkg, 'package.json'), '{"name":"@pyreon/native-runtime-swift"}')
    mkdirSync(join(compilerFile, '..'), { recursive: true })
    writeFileSync(compilerFile, '')
    const cwd = join(root, 'nowhere')
    expect(_swiftRuntimeSourcesDir(cwd, compilerFile)).toBe(join(pkg, 'Sources', 'PyreonRuntime'))
    renameSync(pkg, join(root, 'moved-away'))
    // Gone: the lookup misses (so `_missingSwiftRuntime` names the package) instead of returning a dead path.
    expect(_swiftRuntimeSourcesDir(cwd, compilerFile)).toBeUndefined()
    // Back (a reinstall): found again.
    renameSync(join(root, 'moved-away'), pkg)
    expect(_swiftRuntimeSourcesDir(cwd, compilerFile)).toBe(join(pkg, 'Sources', 'PyreonRuntime'))
  })

  it('cleans up', () => {
    rmSync(root, { recursive: true, force: true })
  })
})
