/**
 * #4974, under `target: 'multiplatform'`:
 *
 * 1. A `oneOf` / `anyOf` of different shapes (here an inline one with a
 *    discriminator) became `var shape: Any` in a `Codable` Swift struct: PMTC
 *    types a value with no single native type as `Any` without a word, `swiftc`
 *    failed, and Lathe reported nothing. The verifier now reads the EMITTED
 *    source for an `Any`-typed field of a `Codable` / `@Serializable`
 *    declaration, so the diagnosis is the compiler's own decision: a union the
 *    compiler collapses to one type (`string | uuid`, `string | enum`, the same
 *    `$ref` twice, two integer enums) is NOT reported, and lowers and exits 0 as
 *    before. And a compile that ran and succeeded outranks every fatal warning
 *    it could have caught (`settle`).
 * 2. A component schema with a 260-character name made `kotlinc` fail writing
 *    its `.class` file. Every type name a native module declares (models, the
 *    named result / body / event of an operation, the components themselves,
 *    whose lambdas are classes) is now capped by the class-file limit.
 */
import { parseArgv, run, type Fs } from '../cli/run'
import { resolveConfig } from '../core/config'
import { generate } from '../core/generate'
import { fitClassFile, kotlinFileClass, SERIALIZABLE_CLASS } from '../emit/native-types'
import { classifyWarning, undecodableFields, verifyNative, worstVerdict } from '../verify/lower'
import { hasKotlinc, hasSwiftc, kotlinCompileReal, kotlinxSerialization } from './helpers/native-toolchain'
import { transform, validateKotlin, validateSwiftWithStubs } from './native-plugins'

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const json = (schema: unknown) => ({ content: { 'application/json': { schema } } })

const spec = (schemas: Record<string, unknown>, paths?: Record<string, unknown>): string =>
  JSON.stringify({
    openapi: '3.1.0',
    info: { title: 'Repro', version: '1' },
    servers: [{ url: 'https://api.example.invalid' }],
    paths: paths ?? {
      '/thing': { get: { operationId: 'getThing', responses: { 200: { description: 'ok', ...json(ref('Thing')) } } } },
    },
    components: { schemas },
  })

const SHAPES = {
  Circle: { type: 'object', properties: { kind: { type: 'string', enum: ['circle'] }, r: { type: 'number' } }, required: ['kind', 'r'] },
  Square: { type: 'object', properties: { kind: { type: 'string', enum: ['square'] }, side: { type: 'number' } }, required: ['kind', 'side'] },
  Leaf: { type: 'object', properties: { v: { type: 'string' } }, required: ['v'] },
}

/** A spec whose `Thing` has an `id` and one field `f` of the given schema (the reviewer's probe). */
const withField = (f: unknown): string =>
  spec({ ...SHAPES, Thing: { type: 'object', properties: { id: { type: 'string' }, f }, required: ['id', 'f'] } })

/** The issue's shape: a model property that is an inline `oneOf` with a discriminator. */
const UNION = withField({ oneOf: [ref('Circle'), ref('Square')], discriminator: { propertyName: 'kind' } })

const multiplatform = (text: string) => generate(text, resolveConfig({ input: 'x', target: 'multiplatform', validator: 'zod' }))

interface StrictReport {
  projects: { notes: { code: string }[]; verify: { files: { verdict: string; warnings: string[]; declarations: { name: string; verdict: string }[]; compiled?: { ok?: boolean; skipped?: string } }[] } }[]
}

/** `lathe generate --dry-run --json --strict-native` over `text`, with or without the toolchain. */
async function strict(text: string, toolchain: boolean): Promise<{ code: number; report: StrictReport }> {
  const files: Record<string, string> = { 'openapi.json': text }
  const fs: Fs = {
    read: (p) => files[p] as string,
    write: (p, c) => {
      files[p] = c
    },
    exists: (p) => p in files,
    mkdirp: () => undefined,
    remove: (p) => {
      delete files[p]
    },
    join: (...parts) => parts.join('/').replace(/\/+/g, '/'),
  }
  const section = { input: 'openapi.json', output: 'gen', target: 'multiplatform' as const, validator: 'zod' as const }
  const before = process.env.PYREON_SKIP_NATIVE_VALIDATE
  if (!toolchain) process.env.PYREON_SKIP_NATIVE_VALIDATE = '1'
  try {
    const r = await run(parseArgv(['generate', '--dry-run', '--json', '--strict-native']), section, fs)

    return { code: r.code, report: JSON.parse(r.stdout) as StrictReport }
  } finally {
    if (before === undefined) delete process.env.PYREON_SKIP_NATIVE_VALIDATE
    else process.env.PYREON_SKIP_NATIVE_VALIDATE = before
  }
}

/**
 * Unions the native compiler COLLAPSES to one concrete type. Each generated, lowered and compiled on main
 * (`lowers`, `compiled.ok`, exit 0), and must still.
 */
const COLLAPSED: [string, unknown, RegExp][] = [
  ['a string or a uuid string', { anyOf: [{ type: 'string' }, { type: 'string', format: 'uuid' }] }, /var f: String$/m],
  ['a string or a string enum ("known values or any string")', { anyOf: [{ type: 'string' }, { type: 'string', enum: ['x', 'y'] }] }, /var f: String$/m],
  ['the same `$ref` twice', { anyOf: [ref('Leaf'), ref('Leaf')] }, /var f: Leaf$/m],
  ['two integer enums', { oneOf: [{ type: 'integer', enum: [1] }, { type: 'integer', enum: [2] }] }, /var f: Int$/m],
]

describe('#4974.1: a field the compiler types `Any` is named; a union it collapses is not', () => {
  it.each(COLLAPSED)('%s: no warning, `lowers`, and `--strict-native` exits 0 without a toolchain', async (_name, field, swiftField) => {
    const module = multiplatform(withField(field)).files.find((f) => f.path.endsWith('.native.tsx'))?.contents as string
    expect(transform(module, { target: 'swift' }).code).toMatch(swiftField)
    const { code, report } = await strict(withField(field), false)
    expect(code).toBe(0)
    for (const f of report.projects[0]?.verify.files ?? []) {
      expect(f.verdict).toBe('lowers')
      expect(f.warnings.filter((w) => w.startsWith('lathe:'))).toEqual([])
    }
  }, 300_000)

  describe.skipIf(!hasSwiftc() || !hasKotlinc())('with swiftc and kotlinc', () => {
    it.each(COLLAPSED)('%s: compiles on both targets and exits 0', async (_name, field) => {
      const { code, report } = await strict(withField(field), true)
      expect(code).toBe(0)
      for (const f of report.projects[0]?.verify.files ?? []) {
        expect(f.compiled).toEqual({ ok: true, errors: [] })
        expect(f.verdict).toBe('lowers')
      }
    }, 300_000)
  })

  it('the issue\'s discriminated `oneOf` of two object shapes is named on both targets and is `broken`', () => {
    const out = multiplatform(UNION)
    const report = verifyNative(out.files, transform)
    for (const f of report.files) {
      expect(f.verdict).toBe('broken')
      const lathe = f.warnings.filter((w) => w.startsWith('lathe:'))
      expect(lathe).toEqual([
        f.target === 'swift'
          ? expect.stringMatching(/^lathe: declaration `Thing`: field `f` is `Any` in the emitted Swift, and `Any` is not `Codable`, so this module does NOT compile\./)
          : expect.stringMatching(/^lathe: declaration `Thing`: field `f` is `Any` in the emitted Kotlin, .*does NOT compile on the real build/),
      ])
      expect(classifyWarning(lathe[0] as string)).toBe('fatal')
      expect(f.declarations.find((d) => d.name === 'Thing')?.verdict).toBe('broken')
    }
    expect(worstVerdict(report)).toBe('broken')
  })

  it('PMTC itself says nothing fatal about it, and Swift does not compile: what the warning stands for', () => {
    const module = multiplatform(UNION).files.find((f) => f.path.endsWith('.native.tsx'))?.contents as string
    const swift = transform(module, { target: 'swift' })
    // It drops the schema binding's `union(…)` field (a `dropped` warning); of the `Any` in the type it says nothing.
    expect(swift.warnings.filter((w) => classifyWarning(w) === 'fatal' || /\bAny\b/.test(w))).toEqual([])
    expect(swift.code).toContain('var f: Any')
    if (hasSwiftc()) expect(validateSwiftWithStubs(swift.code).ok).toBe(false)
  }, 300_000)

  it('`lathe generate --strict-native` fails on it on a machine without swiftc / kotlinc', async () => {
    const { code, report } = await strict(UNION, false)
    expect(code).toBe(1)
    for (const f of report.projects[0]?.verify.files ?? []) {
      expect(f.compiled).toEqual({ skipped: expect.any(String) })
      expect(f.verdict).toBe('broken')
    }
  }, 300_000)

  // The compiler names a value of several kinds itself. `swiftc` refuses it; `kotlinc` compiles it, and the decode throws.
  it.each([
    ['without a toolchain', false],
    ['with one', true],
  ])('free-form JSON in a model is `broken` on both targets and `--strict-native` fails, %s', async (_name, toolchain) => {
    const { code, report } = await strict(withField({}), toolchain)
    expect(code).toBe(1)
    const files = report.projects[0]?.verify.files ?? []
    expect(files.length).toBeGreaterThan(0)
    for (const f of files) {
      expect(f.verdict).toBe('broken')
      expect(f.warnings).toContainEqual(expect.stringMatching(/ carries `Thing` whose `f` can be of several kinds as JSON\./))
      expect(f.declarations.find((d) => d.name === 'Thing')?.verdict).toBe('broken')
    }
  }, 300_000)

  it.each<[string, unknown]>([
    ['an `anyOf` of a string and an integer', { anyOf: [{ type: 'string' }, { type: 'integer' }] }],
    ['an integer or a number', { oneOf: [{ type: 'integer' }, { type: 'number' }] }],
    ['a multi-type', { type: ['string', 'integer'] }],
    ['free-form JSON', {}],
    ['a free-form map (`type: object` alone)', { type: 'object' }],
    ['a union as an array item', { type: 'array', items: { oneOf: [ref('Circle'), ref('Square')] } }],
  ])('the class: %s is named on both targets', (_name, field) => {
    const report = verifyNative(multiplatform(withField(field)).files, transform)
    for (const f of report.files) {
      expect(f.verdict, f.target).toBe('broken')
      expect(f.warnings.some((w) => /^lathe: declaration `\w+`: field `\w+` is `[^`]*\bAny\b| carries `\w+` whose `[\w.]+` can be of several kinds as JSON/.test(w)), f.warnings.join('\n')).toBe(true)
    }
  })

  it('a union model a field names, and an operation response that is a union, are named', () => {
    const viaModel = spec({ ...SHAPES, Shape: { oneOf: [ref('Circle'), ref('Square')] }, Thing: { type: 'object', properties: { s: ref('Shape') }, required: ['s'] } })
    const asResponse = spec(SHAPES, {
      '/shape': { get: { operationId: 'getShape', responses: { 200: { description: 'ok', ...json({ type: 'object', properties: { s: { oneOf: [ref('Circle'), ref('Square')] } }, required: ['s'] }) } } } },
    })
    for (const text of [viaModel, asResponse]) {
      const report = verifyNative(multiplatform(text).files, transform)
      expect(worstVerdict(report)).toBe('broken')
      for (const f of report.files) expect(f.warnings.some((w) => w.startsWith('lathe: declaration')), f.warnings.join('\n')).toBe(true)
    }
  })

  it.each<[string, unknown]>([
    ['`X | null`', { oneOf: [ref('Circle'), { type: 'null' }] }],
    ['a union of string enums', { oneOf: [{ type: 'string', enum: ['a'] }, { type: 'string', enum: ['b'] }] }],
    ['a union of consts', { oneOf: [{ const: 'a' }, { const: 'b' }] }],
  ])('is quiet for %s', (_name, field) => {
    const report = verifyNative(multiplatform(withField(field)).files, transform)
    for (const f of report.files) expect(f.warnings.filter((w) => w.startsWith('lathe:'))).toEqual([])
  })

  it('reads Swift `Codable` structs and Kotlin `@Serializable` classes, and nothing else', () => {
    const swift = [
      'struct Thing: Codable {',
      '  var id: String',
      '  var f: Any',
      '  var m: PyreonMap<String, Any>',
      '  static func parse(_ input: [String: Any]) throws -> Self { fatalError() }',
      '}',
      'struct Plain {',
      '  var any: Any',
      '}',
    ].join('\n')
    expect(undecodableFields(swift, 'swift').map((w) => /field `(\w+)` is `([^`]+)`/.exec(w)?.slice(1))).toEqual([
      ['f', 'Any'],
      ['m', 'PyreonMap<String, Any>'],
    ])
    const kotlin = [
      '@Serializable',
      'data class Thing(var id: String, var f: Any, var m: MutableMap<String, Any>, @Contextual var c: Any)',
      '',
      'data class Plain(var any: Any)',
      '@Serializable',
      'data class Multi(',
      '    var a: List<Map<String, Int>>,',
      '    var b: Any? = null,',
      ')',
    ].join('\n')
    expect(undecodableFields(kotlin, 'kotlin').map((w) => /declaration `(\w+)`: field `(\w+)` is `([^`]+)`/.exec(w)?.slice(1))).toEqual([
      ['Thing', 'f', 'Any'],
      ['Thing', 'm', 'MutableMap<String, Any>'],
      ['Multi', 'b', 'Any?'],
    ])
  })
})

describe('a successful compile outranks a fatal warning it could have caught', () => {
  const files = [{ path: 'a.native.tsx', contents: 'export const A = 1' }]
  const fatal = 'declaration `Thing`: a key collides, so the generated Swift does NOT compile.'
  const realBuild = 'declaration `Thing`: key `Companion` collides with the companion kotlinx.serialization generates for an @Serializable class, so the generated Kotlin does NOT compile on the real build.'
  const fake = (warnings: string[]) => () => ({ code: 'PyreonFetch<X>', warnings })
  const ok = () => ({ ok: true })
  const fail = () => ({ ok: false, error: 'Input.swift:1:1: error: nope' })

  it('without a compile, the fatal warning decides: broken', () => {
    expect(verifyNative(files, fake([fatal])).files.map((f) => f.verdict)).toEqual(['broken', 'broken'])
  })

  it('with a compile that succeeded, it does not: lowers, and the warning is still reported', () => {
    const report = verifyNative(files, fake([fatal]), { swift: ok, kotlin: ok })
    expect(report.files.map((f) => f.verdict)).toEqual(['lowers', 'lowers'])
    expect(report.files.every((f) => f.warnings.includes(fatal) && f.declarations.length === 0)).toBe(true)
  })

  it('a failure the stub compile cannot see ("on the real build") still counts after it succeeds', () => {
    const report = verifyNative(files, fake([realBuild]), { swift: ok, kotlin: ok })
    expect(report.files.map((f) => f.verdict)).toEqual(['broken', 'broken'])
  })

  it('a failed compile is broken whatever the warnings say', () => {
    expect(verifyNative(files, fake([]), { swift: fail, kotlin: fail }).files.map((f) => f.verdict)).toEqual(['broken', 'broken'])
  })
})

describe('#4974.2: long names compile, and every name that built keeps it', () => {
  const LONG = 'L'.repeat(260)
  const OP = 'o'.repeat(250)
  const obj = { type: 'object', properties: { a: { type: 'string' } }, required: ['a'] }
  const longSpec = spec(
    { [LONG]: obj, Thing: { type: 'object', properties: { id: { type: 'string' }, l: ref(LONG) }, required: ['id', 'l'] } },
    {
      '/thing': {
        get: { operationId: 'getThing', responses: { 200: { description: 'ok', ...json(ref('Thing')) } } },
        post: {
          operationId: `make${OP}`,
          requestBody: { required: true, ...json(obj) },
          responses: { 200: { description: 'ok', ...json(obj) } },
        },
      },
      '/read': { get: { operationId: `read${OP}`, responses: { 200: { description: 'ok', ...json(obj) } } } },
      '/ev': { get: { operationId: `ev${OP}`, responses: { 200: { description: 'ok', content: { 'text/event-stream': { itemSchema: obj } } } } } },
    },
  )
  const out = multiplatform(longSpec)
  const modules = out.files.filter((f) => f.path.endsWith('.native.tsx'))

  it('every class file a native module declares fits in 255 bytes; the web keeps the spec name', () => {
    expect(modules.length).toBeGreaterThan(1)
    for (const m of modules) {
      const file = kotlinFileClass(m.path)
      for (const [, kind, n] of m.contents.matchAll(/^export (type|function) ([A-Z]\w*)/gm)) {
        const name = n as string
        // The longest class file per declaration (measured): a model's schema struct, a struct's `$$serializer`, a
        // component's lambdas. A stream component compiles to no class of its own.
        const model = m.contents.includes(`export const ${name} = zodSchema(`)
        const longest =
          kind === 'type'
            ? model
              ? `PyreonZodSchema_${name}Value$Companion.class`
              : `${name}$$serializer.class`
            : name.startsWith('Make')
              ? `${file}$${name}$1$1$1$1$1$1.class`
              : /^(?:Read|Get)/.test(name)
                ? `${file}$${name}$1$1$1.class`
                : ''
        expect(Buffer.byteLength(longest), longest).toBeLessThanOrEqual(255)
      }
    }
    expect(out.files.some((f) => f.path === `schemas/${LONG.charAt(0)}${LONG.slice(1).toLowerCase()}.ts`)).toBe(true)
  })

  for (const target of ['swift', 'kotlin'] as const) {
    const toolchain = target === 'swift' ? hasSwiftc() : hasKotlinc()
    describe.skipIf(!toolchain)(target === 'swift' ? 'swiftc' : 'kotlinc', () => {
      it(`${target}: every module compiles, with no warning`, () => {
        for (const m of modules) {
          const r = transform(m.contents, { target })
          expect(r.warnings.filter((w) => classifyWarning(w) !== 'info'), m.path).toEqual([])
          const res = target === 'swift' ? validateSwiftWithStubs(r.code) : validateKotlin(r.code)
          expect(res.ok, `${m.path}: ${res.error ?? ''}`).toBe(true)
        }
      }, 300_000)
    })
  }

  it('a model keeps its spelling while its class files fit: 218 bytes in a native module, the 220 that built on main in the plugin', () => {
    const at = (name: string) =>
      multiplatform(spec({ [name]: obj }, { '/l': { get: { operationId: 'getLong', responses: { 200: { description: 'ok', ...json(ref(name)) } } } } }))
        .files.find((f) => f.path.endsWith('.native.tsx'))?.contents as string
    const fits = `Long${'x'.repeat(214)}`
    expect(Buffer.byteLength(`PyreonZodSchema_${fits}Value$Companion.class`)).toBe(255)
    expect(at(fits)).toContain(`export type ${fits} = {`)
    expect(at(`${fits}x`)).not.toContain(`export type ${fits}x = {`)
    // The reviewer's 220-character model, which built on main through the `kotlin` plugin, keeps its name there.
    const reviewer = `Long${'x'.repeat(216)}`
    const kotlin = generate(spec({ [reviewer]: obj }), resolveConfig({ input: 'x', plugins: ['kotlin'] })).files.find((f) => f.path.endsWith('.kt'))
    expect(kotlin?.contents).toContain(`data class ${reviewer}(`)
  })

  it('a component is fitted against ITS file class: a long tag shortens what fits after it', () => {
    const id = `get${'o'.repeat(200)}`
    const named = (tag: string) =>
      multiplatform(spec({}, { '/x': { get: { operationId: id, tags: [tag], responses: { 200: { description: 'ok', ...json(obj) } } } } }))
        .files.find((f) => f.path.endsWith('.native.tsx'))
    const component = (m: { contents: string } | undefined) => /export function (Get\w+)\(/.exec(m?.contents ?? '')?.[1] as string
    const short = named('t')
    expect(component(short)).toBe(`Get${'o'.repeat(200)}Data`)
    const long = named('t'.repeat(60))
    const fitted = component(long)
    expect(fitted).toMatch(/^Geto+_[0-9a-f]{8}$/)
    expect(Buffer.byteLength(`${kotlinFileClass(long?.path as string)}$${fitted}$1$1$1.class`)).toBe(255)
  })
})

describe('the class-file limit, at the boundary', () => {
  const obj = { type: 'object', properties: { a: { type: 'string' } }, required: ['a'] }

  it('a name keeps its spelling up to the last byte that fits, and one byte over is shortened deterministically', () => {
    const room = 255 - Buffer.byteLength('$$serializer.class')
    const fits = 'F'.repeat(room)
    const over = 'F'.repeat(room + 1)
    expect(fitClassFile(fits, SERIALIZABLE_CLASS)).toBe(fits)
    const fitted = fitClassFile(over, SERIALIZABLE_CLASS)
    expect(fitted).toMatch(/^F+_[0-9a-f]{8}$/)
    expect(Buffer.byteLength(fitted)).toBe(room)
    expect(fitClassFile(over, SERIALIZABLE_CLASS)).toBe(fitted)
    expect(fitClassFile(`${over}G`, SERIALIZABLE_CLASS)).not.toBe(fitted)
    // Bytes, not characters: a two-byte character counts twice.
    const accented = `${'F'.repeat(room - 1)}é`
    expect(fitClassFile(accented, SERIALIZABLE_CLASS)).not.toBe(accented)
  })

  it('the file class of a module is what kotlinc names it', () => {
    expect(kotlinFileClass('pet-store.native.tsx')).toBe('Pet_store_nativeKt')
    expect(kotlinFileClass('things.native.tsx')).toBe('Things_nativeKt')
  })

  const kx = kotlinxSerialization()
  describe.skipIf(!kx)('kotlinc with the real kotlinx.serialization plugin', () => {
    it('the swift / kotlin plugin: the longest struct name that fits is unchanged and builds; one byte over is shortened and builds', () => {
      const room = 255 - Buffer.byteLength('$$serializer.class')
      const fits = `A${'a'.repeat(room - 1)}`
      const over = `B${'b'.repeat(room)}`
      const text = JSON.stringify({ openapi: '3.1.0', info: { title: 'T', version: '1' }, paths: {}, components: { schemas: { [fits]: obj, [over]: obj } } })
      const kotlin = generate(text, resolveConfig({ input: 'x', plugins: ['kotlin'] })).files.find((f) => f.path.endsWith('.kt'))
        ?.contents as string
      expect(kotlin).toContain(`data class ${fits}(`)
      expect(kotlin).not.toContain(`data class ${over}(`)
      const real = kx as NonNullable<typeof kx>
      const r = kotlinCompileReal({ 'Models.kt': kotlin }, real)
      expect(r.ok, r.output).toBe(true)
      expect(r.classes).toContain(`${fits}$$serializer.class`)
      expect(Math.max(...r.classes.map((c) => Buffer.byteLength(c)))).toBe(255)
      // The control: the same declaration one byte longer is what kotlinc cannot write.
      const control = kotlinCompileReal({ 'Models.kt': kotlin.replaceAll(fits, `${fits}a`) }, real)
      expect(control.ok).toBe(false)
    }, 300_000)
  })
})

// Found on the way: an inline-object response written twice (the hook's type argument and the render prop's
// parameter) matched a DIFFERENT same-shape struct at each occurrence (a mutation's `Body` and `Result`), so the
// module compiled on neither target, with no warning. It is named once now, like a stream event or a result.
describe('an inline-object read response beside same-shape mutation types', () => {
  const obj = { type: 'object', properties: { a: { type: 'string' } }, required: ['a'] }
  const out = multiplatform(
    spec({}, {
      '/thing': {
        get: { operationId: 'getThing', responses: { 200: { description: 'ok', ...json(obj) } } },
        post: { operationId: 'makeThing', requestBody: { required: true, ...json(obj) }, responses: { 200: { description: 'ok', ...json(obj) } } },
      },
    }),
  )
  const module = out.files.find((f) => f.path === 'thing.native.tsx')?.contents as string

  it('is named once and both positions use the name', () => {
    expect(module).toContain('export type GetThingResponse = {')
    expect(module).toContain('children: (data: GetThingResponse | undefined) => VNodeChild')
    expect(module).toContain('useQuery<GetThingResponse>(')
  })

  for (const target of ['swift', 'kotlin'] as const) {
    const toolchain = target === 'swift' ? hasSwiftc() : hasKotlinc()
    describe.skipIf(!toolchain)(target === 'swift' ? 'swiftc' : 'kotlinc', () => {
      it(`${target}: the module compiles`, () => {
        const r = transform(module, { target })
        const res = target === 'swift' ? validateSwiftWithStubs(r.code) : validateKotlin(r.code)
        expect(res.ok, res.error).toBe(true)
      }, 300_000)
    })
  }
})
