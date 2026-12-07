/**
 * #4974, under `target: 'multiplatform'`:
 *
 * 1. A `oneOf` / `anyOf` of different shapes (here an inline one with a
 *    discriminator) became `var shape: Any` in a `Codable` Swift struct: PMTC
 *    lowers a union of object types to `Any` without a word, `swiftc` failed,
 *    and Lathe reported nothing. PMTC has no native type for a union (its
 *    `discriminatedUnion` lowering is for a schema BINDING, not a field of the
 *    Codable type), so it is named: a `native-union` note, and a "does NOT
 *    compile" warning the verifier counts, so `--strict-native` fails with or
 *    without a toolchain. Free-form JSON, the other shape PMTC lowers to `Any`,
 *    goes the same way.
 * 2. A component schema with a 260-character name made `kotlinc` fail writing
 *    its `.class` file. Every type name a native module declares (models, the
 *    named result / body / event of an operation, the components themselves,
 *    whose lambdas are classes) is now at most 96 characters.
 */
import { parseArgv, run, type Fs } from '../cli/run'
import { resolveConfig } from '../core/config'
import { generate } from '../core/generate'
import { MAX_NATIVE_TYPE_NAME } from '../emit/native-types'
import { classifyWarning, verifyNative, worstVerdict } from '../verify/lower'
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
}

/** The issue's shape: a model property that is an inline `oneOf` with a discriminator. */
const UNION = spec({
  ...SHAPES,
  Thing: {
    type: 'object',
    properties: { id: { type: 'string' }, shape: { oneOf: [ref('Circle'), ref('Square')], discriminator: { propertyName: 'kind' } } },
    required: ['id', 'shape'],
  },
})

const multiplatform = (text: string) => generate(text, resolveConfig({ input: 'x', target: 'multiplatform', validator: 'zod' }))

describe('#4974.1: a union in a native module is named, never a silent `Any`', () => {
  const out = multiplatform(UNION)
  const module = out.files.find((f) => f.path.endsWith('.native.tsx'))

  it('a `native-union` note names the field', () => {
    const notes = out.doc.notes.filter((n) => n.code === 'native-union')
    expect(notes).toHaveLength(1)
    expect(notes[0]?.at).toBe('#/components/schemas/Thing')
    expect(notes[0]?.message).toMatch(/^`Thing\.shape` is a `oneOf` \/ `anyOf` of different shapes\. .*so the native `Thing` does not build\./)
  })

  it('the verifier counts it as "does NOT compile": the module is broken on both targets', () => {
    expect(out.nativeGaps.get('things.native.tsx') ?? out.nativeGaps.get(module?.path ?? '')).toHaveLength(1)
    const report = verifyNative(out.files, transform, undefined, { gaps: out.nativeGaps })
    for (const f of report.files) {
      expect(f.verdict).toBe('broken')
      const lathe = f.warnings.filter((w) => w.startsWith('lathe:'))
      expect(lathe).toEqual([expect.stringMatching(/^lathe: declaration `Thing`: `Thing\.shape` is a `oneOf` \/ `anyOf`/)])
      expect(classifyWarning(lathe[0] as string)).toBe('fatal')
      expect(f.declarations.find((d) => d.name === 'Thing')?.verdict).toBe('broken')
    }
    expect(worstVerdict(report)).toBe('broken')
  })

  it('without Lathe’s warning PMTC says nothing, and Swift does not compile: what the note stands for', () => {
    const swift = transform(module?.contents as string, { target: 'swift' })
    expect(swift.warnings).toEqual([])
    expect(swift.code).toContain('var shape: Any')
    if (hasSwiftc()) expect(validateSwiftWithStubs(swift.code).ok).toBe(false)
  }, 300_000)

  // Without a toolchain (the compile steps skip), so the failure is Lathe's warning, not `swiftc`.
  it('`lathe generate --strict-native` fails on it on a machine without swiftc / kotlinc', async () => {
    const files: Record<string, string> = { 'openapi.json': UNION }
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
    process.env.PYREON_SKIP_NATIVE_VALIDATE = '1'
    let strict: Awaited<ReturnType<typeof run>>
    try {
      strict = await run(parseArgv(['generate', '--dry-run', '--json', '--strict-native']), section, fs)
    } finally {
      if (before === undefined) delete process.env.PYREON_SKIP_NATIVE_VALIDATE
      else process.env.PYREON_SKIP_NATIVE_VALIDATE = before
    }
    expect(strict.code).toBe(1)
    const report = JSON.parse(strict.stdout) as {
      projects: { notes: { code: string }[]; verify: { files: { verdict: string; compiled?: { skipped?: string } }[] } }[]
    }
    expect(report.projects[0]?.notes.map((n) => n.code)).toContain('native-union')
    for (const f of report.projects[0]?.verify.files ?? []) {
      expect(f.compiled).toEqual({ skipped: expect.any(String) })
      expect(f.verdict).toBe('broken')
    }
  }, 300_000)

  it.each<[string, Record<string, unknown>, string]>([
    ['an `anyOf` of scalars', { Thing: { type: 'object', properties: { v: { anyOf: [{ type: 'string' }, { type: 'integer' }] } } } }, 'Thing.v'],
    [
      'a union model a field names',
      { ...SHAPES, Shape: { oneOf: [ref('Circle'), ref('Square')] }, Thing: { type: 'object', properties: { s: ref('Shape') } } },
      'Thing.s',
    ],
    [
      'a union as an array item',
      { ...SHAPES, Thing: { type: 'object', properties: { all: { type: 'array', items: { oneOf: [ref('Circle'), ref('Square')] } } } } },
      'Thing.all[]',
    ],
  ])('the class: %s', (_name, schemas, path) => {
    const o = multiplatform(spec(schemas))
    expect(o.doc.notes.find((n) => n.code === 'native-union')?.message).toContain(`\`${path}\``)
    expect([...o.nativeGaps.values()].flat().join('\n')).toContain(`\`${path}\``)
  })

  it('an operation response that is itself a union is named at the operation', () => {
    const o = multiplatform(
      spec(SHAPES, {
        '/shape': { get: { operationId: 'getShape', responses: { 200: { description: 'ok', ...json({ oneOf: [ref('Circle'), ref('Square')] }) } } } },
      }),
    )
    const note = o.doc.notes.find((n) => n.code === 'native-union')
    expect(note?.at).toMatch(/^#\/paths\//)
    expect(note?.message).toContain('`GET /shape response`')
  })

  it.each<[string, Record<string, unknown>]>([
    ['`X | null`', { ...SHAPES, Thing: { type: 'object', properties: { c: { oneOf: [ref('Circle'), { type: 'null' }] } } } }],
    ['a union of string enums', { Thing: { type: 'object', properties: { e: { oneOf: [{ type: 'string', enum: ['a'] }, { type: 'string', enum: ['b'] }] } } } }],
  ])('is quiet for %s', (_name, schemas) => {
    const o = multiplatform(spec(schemas))
    expect(o.doc.notes.filter((n) => n.code === 'native-union')).toEqual([])
    expect([...o.nativeGaps.values()].flat()).toEqual([])
  })

  it('free-form JSON reaches the verifier too, and nothing for a web target', () => {
    const free = multiplatform(spec({ Thing: { type: 'object', properties: { id: { type: 'string' }, meta: {} } } }))
    expect([...free.nativeGaps.values()].flat()).toEqual([expect.stringMatching(/`Thing\.meta` is free-form JSON, .*does NOT compile/)])
    const web = generate(UNION, resolveConfig({ input: 'x', validator: 'zod' }))
    expect(web.nativeGaps.size).toBe(0)
    expect(web.doc.notes.some((n) => n.code === 'native-union')).toBe(false)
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
