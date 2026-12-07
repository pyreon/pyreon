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
import { MAX_NATIVE_TYPE_NAME } from '../emit/native-types'
import { classifyWarning, undecodableFields, verifyNative, worstVerdict } from '../verify/lower'
import { hasKotlinc, hasSwiftc } from './helpers/native-toolchain'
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
  projects: { notes: { code: string }[]; verify: { files: { verdict: string; warnings: string[]; compiled?: { ok?: boolean; skipped?: string } }[] } }[]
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
      expect(f.warnings.some((w) => /^lathe: declaration `\w+`: field `\w+` is `[^`]*\bAny\b/.test(w)), f.warnings.join('\n')).toBe(true)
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

describe('#4974.2: long names compile', () => {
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

  it('every type and component a native module declares is at most the cap; the web keeps the spec name', () => {
    expect(modules.length).toBeGreaterThan(1)
    for (const m of modules) {
      const names = [...m.contents.matchAll(/^export (?:type|function|const) ([A-Z]\w*)/gm)].map((x) => x[1] as string)
      expect(names.length).toBeGreaterThan(0)
      for (const n of names) expect(n.length, n).toBeLessThanOrEqual(MAX_NATIVE_TYPE_NAME)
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
