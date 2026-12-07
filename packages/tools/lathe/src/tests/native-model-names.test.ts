/**
 * The `swift` / `kotlin` plugins name a model by THEIR rule (#4943): a name
 * that is a type the file writes or an app module uses gets a `Model` suffix,
 * whatever TypeScript does with it. The IR name of a model called `Error` is
 * `Error_` (TypeScript's suffix for a global the generated TS spells), and the
 * native printers used to inherit it: `Error` came out `Error_` while
 * `Exception` and `Result` came out `ExceptionModel` / `ResultModel`.
 *
 * And a component name too long for a class file (#4974): Kotlin writes each
 * class to a file named after it (`<Name>$$serializer.class` the longest), which
 * `kotlinc` could not write for a 260-character name. Only a name whose class
 * files would not fit in 255 bytes is shortened, with a digest.
 */
import { resolveConfig } from '../core/config'
import { generate } from '../core/generate'
import { KOTLIN_MODELS_PATH, SWIFT_MODELS_PATH } from '../emit/native-models'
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
        expect.arrayContaining(['ErrorModel', 'ExceptionModel', 'ResultModel', 'DateModel', 'AnyModel', 'MapModel', 'RecordModel', 'UserId']),
      )
      expect(text).not.toMatch(/\b(?:Error|Date|Any|Map|Record)_\b/)
    }
  })

  it('a name only TypeScript reserves keeps the spec spelling natively', () => {
    // `Promise` is a TypeScript global, not a Swift / Kotlin type: no `_`, no `Model`.
    const both = models({ Promise: obj('then') })
    expect(declared(both.swift)).toContain('Promise')
    expect(declared(both.kotlin)).toContain('Promise')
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

/** One object schema per name, each with a field that identifies it (`k0`, `k1`, …, in list order). */
const tagged = (names: readonly string[]): Record<string, unknown> => Object.fromEntries(names.map((n, i) => [n, obj(`k${i}`)]))

/** The native name each of `names` got (as `tagged` built them): the declaration holding its `k<i>` field. */
const bySpecName = (text: string, names: readonly string[]): Record<string, string> => {
  const out: Record<string, string> = {}
  for (const m of text.matchAll(/^(?:public )?(?:struct|data class) (\w+)[^\n]*\n?\s*(?:(?:public )?(?:var|let) |\(?(?:var|val) )k(\d+)\b/gm)) {
    out[names[Number(m[2])] as string] = m[1] as string
  }

  return out
}

/** Every name the native rule renames `<Name>Model` that a spec can also declare literally. */
const MODEL_RENAMED = ['Any', 'Array', 'Boolean', 'Date', 'Error', 'Map', 'Number', 'Object', 'Set', 'String', 'Function', 'Math', 'Record']

describe('a spec name that IS a native name is never taken from it by a rename', () => {
  it.each(MODEL_RENAMED)('`%sModel` keeps its name; the renamed one takes the next free number, in either declaration order', (name) => {
    // The same two schemas declared in both orders (and so with each field key on the other schema).
    const forward = models({ [name]: obj('k0'), [`${name}Model`]: obj('k1') })
    const backward = models({ [`${name}Model`]: obj('k1'), [name]: obj('k0') })
    expect(backward.swift).toBe(forward.swift)
    expect(backward.kotlin).toBe(forward.kotlin)
    for (const text of [forward.swift, forward.kotlin]) {
      expect(bySpecName(text, [name, `${name}Model`])).toEqual({ [`${name}Model`]: `${name}Model`, [name]: `${name}Model2` })
    }
  })

  it('a reference to each follows its own model', () => {
    const { swift, kotlin } = models({
      Error: obj('k0'),
      ErrorModel: obj('k1'),
      Holder: { type: 'object', properties: { e: { $ref: '#/components/schemas/Error' }, em: { $ref: '#/components/schemas/ErrorModel' } }, required: ['e', 'em'] },
    })
    expect(swift).toMatch(/var e: ErrorModel2\n\s*var em: ErrorModel\n/)
    expect(kotlin).toMatch(/val e: ErrorModel2,\s*val em: ErrorModel[,)]/)
  })
})

describe('#4943, the class: the native name comes from the spec name, never from the TypeScript one', () => {
  it('`Error` and `error` are `ErrorModel` and `ErrorModel2`: no `_` from TypeScript leaks', () => {
    for (const text of Object.values(models(tagged(['Error', 'error'])))) {
      expect(bySpecName(text, ['Error', 'error'])).toEqual({ Error: 'ErrorModel', error: 'ErrorModel2' })
      expect(text).not.toMatch(/\bError_/)
    }
  })

  it('a spec name `Error_` is normalized like `pet_owner`: `ErrorModel`; beside `Error`, `Error` claims first', () => {
    for (const text of Object.values(models(tagged(['Error_'])))) expect(bySpecName(text, ['Error_'])).toEqual({ Error_: 'ErrorModel' })
    for (const text of Object.values(models(tagged(['Error_', 'Error'])))) {
      expect(bySpecName(text, ['Error_', 'Error'])).toEqual({ Error: 'ErrorModel', Error_: 'ErrorModel2' })
    }
  })

  it('a name the emitted TypeScript binds (`ApiConfig` -> `ApiConfigModel` there) keeps its spelling natively', () => {
    for (const text of Object.values(models(tagged(['ApiConfig', 'Endpoint'])))) {
      expect(bySpecName(text, ['ApiConfig', 'Endpoint'])).toEqual({ ApiConfig: 'ApiConfig', Endpoint: 'Endpoint' })
    }
  })

  it('a `naming.model` rename is the native name too', () => {
    const spec = JSON.stringify({ openapi: '3.1.0', info: { title: 'R', version: '1' }, paths: {}, components: { schemas: tagged(['Error', 'Pet']) } })
    const out = generate(
      spec,
      resolveConfig({ input: 'x', plugins: ['swift', 'kotlin'], naming: { model: (m) => (m.name === 'Pet' ? 'Animal' : m.default) } }),
    )
    const swift = out.files.find((f) => f.path === SWIFT_MODELS_PATH)?.contents as string
    expect(bySpecName(swift, ['Error', 'Pet'])).toEqual({ Error: 'ErrorModel', Pet: 'Animal' })
  })
})

describe('a model named after a type Kotlin has in scope WITHOUT an import', () => {
  const NAMES = ['Function', 'Math', 'Record', 'Request', 'Response']
  const { kotlin } = models(tagged(NAMES))

  it('`Function`, `Math` and `Record` get `Model`; `Request` / `Response` (no platform type) keep their names', () => {
    expect(bySpecName(kotlin, NAMES)).toEqual({ Function: 'FunctionModel', Math: 'MathModel', Record: 'RecordModel', Request: 'Request', Response: 'Response' })
  })

  describe.skipIf(!hasKotlinc())('kotlinc', () => {
    it('an app file that imports the models with a wildcard still reaches the platform types', () => {
      const app = [
        'package app',
        'import api.*',
        'fun biggest(a: Int, b: Int): Int = Math.max(a, b)',
        'val twice: Function<Int>? = null',
        'val record: java.lang.Record? = null',
        'val bare: Record? = record',
        'val req: Request? = null',
      ].join('\n')
      const r = kotlinTypecheckStubbed({ 'Models.kt': kotlin, 'App.kt': app })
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

  it('a declared name is shortened only as far as its class files need, and the reference follows the rename', () => {
    for (const text of [swift, kotlin]) {
      const names = declared(text)
      expect(names.length).toBeGreaterThan(1)
      // A `@Serializable` class's longest file is `<Name>$$serializer.class`.
      for (const n of names) expect(Buffer.byteLength(`${n}$$serializer.class`)).toBeLessThanOrEqual(255)
      const model = names.find((n) => n.startsWith('Ll')) as string
      expect(model).toMatch(/^Ll+_[0-9a-f]{8}$/)
      expect(Buffer.byteLength(model)).toBe(255 - Buffer.byteLength('$$serializer.class'))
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
