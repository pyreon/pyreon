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
import { _missingSwiftRuntime, _swiftRuntimeSourcesDir, isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'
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
  }

  it('node_modules/@pyreon/native-runtime-swift, beside the compiler', () => {
    const scope = join(root, 'hoisted', 'node_modules', '@pyreon')
    runtime(join(scope, 'native-runtime-swift'))
    expect(_swiftRuntimeSourcesDir(scope, join(root, 'nowhere'))).toBe(
      join(scope, 'native-runtime-swift', 'Sources', 'PyreonRuntime'),
    )
  })

  it('resolved from the project when it is not beside the compiler', () => {
    const project = join(root, 'project')
    const pkg = join(project, 'node_modules', '@pyreon', 'native-runtime-swift')
    runtime(pkg)
    writeFileSync(join(pkg, 'package.json'), '{"name":"@pyreon/native-runtime-swift"}')
    writeFileSync(join(project, 'package.json'), '{"name":"app"}')
    expect(_swiftRuntimeSourcesDir(join(root, 'isolated'), project)).toBe(join(pkg, 'Sources', 'PyreonRuntime'))
  })

  it('absent: a source naming PyreonMap fails by NAME, not as an emit error', () => {
    expect(_swiftRuntimeSourcesDir(join(root, 'none'), join(root, 'none'))).toBeUndefined()
    const res = _missingSwiftRuntime('struct T: Codable { var m: PyreonMap<String, Double> }', undefined)
    expect(res?.ok).toBe(false)
    expect(res?.error).toMatch(/PyreonMap from @pyreon\/native-runtime-swift, which was not found/)
    expect(_missingSwiftRuntime('struct T: Codable { var m: [String: Double] }', undefined)).toBeUndefined()
  })

  it('this checkout resolves its own runtime', () => {
    expect(_swiftRuntimeSourcesDir()).toMatch(/runtime-swift[\\/]Sources[\\/]PyreonRuntime$/)
  })

  it('cleans up', () => {
    rmSync(root, { recursive: true, force: true })
  })
})
