/**
 * The `swift` / `kotlin` plugins name a model by THEIR rule (#4943): a name
 * that is a type the file writes or an app module uses gets a `Model` suffix,
 * whatever TypeScript does with it. The IR name of a model called `Error` is
 * `Error_` (TypeScript's suffix for a global the generated TS spells), and the
 * native printers used to inherit it: `Error` came out `Error_` while
 * `Exception` and `Result` came out `ExceptionModel` / `ResultModel`.
 *
 * And a component name too long for a class file (#4974): Kotlin writes each
 * class to `<Name>.class`, which `kotlinc` could not write for a 260-character
 * name. The name is shortened with a digest, as every synthesized one is.
 */
import { resolveConfig } from '../core/config'
import { generate } from '../core/generate'
import { KOTLIN_MODELS_PATH, SWIFT_MODELS_PATH } from '../emit/native-models'
import { MAX_NATIVE_TYPE_NAME } from '../emit/native-types'
import { hasKotlinc, hasSwiftc, kotlinTypecheckStubbed, swiftTypecheck } from './helpers/native-toolchain'

const obj = (field: string) => ({ type: 'object', properties: { [field]: { type: 'string' } }, required: [field] })

const models = (schemas: Record<string, unknown>) => {
  const spec = JSON.stringify({ openapi: '3.1.0', info: { title: 'Repro', version: '1' }, paths: {}, components: { schemas } })
  const out = generate(spec, resolveConfig({ input: 'x', plugins: ['swift', 'kotlin'] }))
  const file = (path: string) => out.files.find((f) => f.path === path)?.contents as string

  return { swift: file(SWIFT_MODELS_PATH), kotlin: file(KOTLIN_MODELS_PATH) }
}

const declared = (text: string): string[] =>
  [...text.matchAll(/^(?:public )?(?:struct|data class|final class) (\w+)/gm)].map((m) => m[1] as string)

/** The issue's spec, plus every other name TypeScript suffixes that the native rule renames, and one it does not. */
const ISSUE = {
  Error: obj('code'),
  Exception: obj('code'),
  Result: obj('ok'),
  UserID: obj('raw'),
  Date: obj('day'),
  Any: obj('value'),
  Map: obj('key'),
  Record: obj('id'),
}

describe('#4943: a model TypeScript suffixes with `_` follows the native naming rule', () => {
  const { swift, kotlin } = models(ISSUE)

  it('`Error` is `ErrorModel` on both platforms, like `Exception` and `Result`', () => {
    for (const text of [swift, kotlin]) {
      expect(declared(text)).toEqual(
        expect.arrayContaining(['ErrorModel', 'ExceptionModel', 'ResultModel', 'DateModel', 'AnyModel', 'MapModel', 'UserId']),
      )
      expect(text).not.toMatch(/\b(?:Error|Date|Any|Map|Record)_\b/)
    }
  })

  it('a name only TypeScript reserves keeps the spec spelling natively', () => {
    // `Record` is a TypeScript global, not a Swift / Kotlin type: no `_`, no `Model`.
    expect(declared(swift)).toContain('Record')
    expect(declared(kotlin)).toContain('Record')
  })

  describe.skipIf(!hasSwiftc())('swiftc', () => {
    it('the Swift file type-checks', () => {
      const r = swiftTypecheck({ 'Models.swift': swift })
      expect(r.ok, r.output).toBe(true)
    }, 300_000)
  })

  describe.skipIf(!hasKotlinc())('kotlinc', () => {
    it('the Kotlin file compiles', () => {
      const r = kotlinTypecheckStubbed({ 'Models.kt': kotlin })
      expect(r.ok, r.output).toBe(true)
    }, 300_000)
  })
})

describe('#4974: a component name too long for a class file', () => {
  const LONG = 'L'.repeat(260)
  const { swift, kotlin } = models({
    [LONG]: {
      type: 'object',
      properties: { code: { type: 'string' }, either: { oneOf: [{ type: 'string' }, { type: 'integer' }] } },
      required: ['code'],
    },
    Thing: { type: 'object', properties: { long: { $ref: `#/components/schemas/${LONG}` } } },
  })

  it('every declared name is at most the native cap, and the reference follows the rename', () => {
    for (const text of [swift, kotlin]) {
      const names = declared(text)
      expect(names.length).toBeGreaterThan(1)
      for (const n of names) expect(n.length).toBeLessThanOrEqual(MAX_NATIVE_TYPE_NAME)
      const model = names.find((n) => n.startsWith('Ll')) as string
      expect(model).toMatch(/^Ll+_[0-9a-f]{8}$/)
      expect(text).toContain(`${model}?`)
    }
  })

  describe.skipIf(!hasKotlinc())('kotlinc', () => {
    it('writes every class file', () => {
      const r = kotlinTypecheckStubbed({ 'Models.kt': kotlin })
      expect(r.ok, r.output).toBe(true)
    }, 300_000)
  })

  describe.skipIf(!hasSwiftc())('swiftc', () => {
    it('the Swift file type-checks', () => {
      const r = swiftTypecheck({ 'Models.swift': swift })
      expect(r.ok, r.output).toBe(true)
    }, 300_000)
  })
})
