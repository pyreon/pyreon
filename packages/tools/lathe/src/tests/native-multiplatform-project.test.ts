/**
 * #4952: three problems a real multiplatform project hit with one spec.
 *
 * 1. A filtered project imported a model it did not write: `filters` kept the
 *    models a kept operation's SUCCESS response reached, and the endpoint still
 *    imported the model its `400` names. `operationTypes` (the one list of what
 *    an operation carries) left out error bodies and the stream event, so every
 *    reader of it missed them: the filter, the dangling-reference check, and
 *    `naming.model`, which renamed a model but not an error body's reference.
 * 2. `<Op>Data` (and `<Op>Mutation`, `<Op>Stream`) returned `() => unknown`,
 *    which `@pyreon/core`'s JSX does not accept as a component.
 * 3. A native module could not send a credential: `nativeAuth` names the app's
 *    store, and every native client is `createHttp({ use: [bearer(() => …)] })`.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createModuleIndex } from '@pyreon/native-compiler'
import { parseArgv, run, type Fs } from '../cli/run'
import { resolveConfig, type LatheSection } from '../core/config'
import { generate } from '../core/generate'
import { classifyWarning, verifyNative, type NativeProject } from '../verify/lower'
import { hasKotlinc, hasSwiftc } from './helpers/native-toolchain'
import { cleanTypecheck, typecheckSpec, TYPECHECK_BUDGET } from './helpers/typecheck'
import { transform, validateKotlinFiles, validateSwiftFilesWithStubs } from './native-plugins'

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const json = (schema: unknown) => ({ content: { 'application/json': { schema } } })

/** The issue's spec, verbatim in shape. */
const SPEC = {
  openapi: '3.1.0',
  info: { title: 'Shop', version: '1' },
  servers: [{ url: 'https://api.example.com' }],
  paths: {
    '/v1/items': {
      get: {
        operationId: 'listItems',
        security: [{ token: [] }],
        responses: { 200: { description: 'ok', ...json(ref('Items')) }, 400: { description: 'bad', ...json(ref('Error')) } },
      },
    },
    '/v1/other': { get: { operationId: 'other', responses: { 200: { description: 'ok', ...json(ref('Error')) } } } },
  },
  components: {
    securitySchemes: { token: { type: 'http', scheme: 'bearer' } },
    schemas: {
      Error: { type: 'object', properties: { message: { type: 'string' } }, required: ['message'] },
      Item: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' } }, required: ['id', 'name'] },
      Items: { type: 'object', properties: { items: { type: 'array', items: ref('Item') } }, required: ['items'] },
    },
  },
}

const TEXT = JSON.stringify(SPEC)

/** The issue's `pyreon.config.ts`. */
const ISSUE_CONFIG = {
  plugins: ['schemas', 'client', 'queries'],
  target: 'multiplatform',
  strictNative: true,
  validator: 'zod',
  filters: { include: [{ path: '/v1/items', method: 'get' }] },
} satisfies Omit<LatheSection, 'input'>

afterAll(() => {
  for (const name of ['4952-filter', '4952-stream-filter', '4952-naming', '4952-jsx', '4952-jsx-all']) cleanTypecheck(name)
})

describe('#4952.1: a model only an error response (or a stream event) names', () => {
  it('is written under `filters`, and the filtered client typechecks', () => {
    const { errors, result } = typecheckSpec('4952-filter', TEXT, ISSUE_CONFIG)
    expect(errors).toEqual([])
    expect(result.doc.models.map((m) => m.name).sort()).toEqual(['Error_', 'Item', 'Items'])
    expect(result.files.find((f) => f.path === 'schemas.ts')?.contents).toContain("export * from './schemas/Error_'")
  }, TYPECHECK_BUDGET.timeout)

  it('is written when only a kept stream names it', () => {
    const spec = JSON.stringify({
      openapi: '3.1.0',
      info: { title: 'S', version: '1' },
      servers: [{ url: 'https://api.example.com' }],
      paths: {
        '/events': {
          get: {
            operationId: 'events',
            responses: { 200: { description: 'ok', content: { 'text/event-stream': { itemSchema: ref('Tick') } } } },
          },
        },
        '/other': { get: { operationId: 'other', responses: { 200: { description: 'ok', ...json(ref('Other')) } } } },
      },
      components: {
        schemas: {
          Tick: { type: 'object', properties: { n: { type: 'integer' } }, required: ['n'] },
          Other: { type: 'object', properties: { x: { type: 'string' } } },
        },
      },
    })
    const { errors, result } = typecheckSpec('4952-stream-filter', spec, {
      plugins: ['schemas', 'client', 'queries'],
      filters: { include: { operationId: 'events' } },
    })
    expect(errors).toEqual([])
    expect(result.doc.models.map((m) => m.name)).toEqual(['Tick'])
  }, TYPECHECK_BUDGET.timeout)

  it('`naming.model` renames the reference from an error body too', () => {
    const { errors, result } = typecheckSpec('4952-naming', TEXT, {
      plugins: ['schemas', 'client', 'queries'],
      naming: { model: ({ default: name }) => `${name.replace(/_$/, '')}Dto` },
    })
    expect(errors).toEqual([])
    const items = result.files.find((f) => f.path === 'endpoints/items.ts')?.contents as string
    expect(items).toContain('errors: { 400: ErrorDto }')
  }, TYPECHECK_BUDGET.timeout)
})

const APP = `import { For } from '@pyreon/core'
import { ListItemsData } from './items.native'

export function App() {
  return (
    <div>
      <ListItemsData>{(data) => <For each={data?.items ?? []} by={(i) => i.id}>{(i) => <span>{i.name}</span>}</For>}</ListItemsData>
    </div>
  )
}
`

describe('#4952.2: the native components are valid JSX element types', () => {
  it("the issue's App.tsx typechecks against the generated module", () => {
    const { errors, result } = typecheckSpec('4952-jsx', TEXT, ISSUE_CONFIG, { native: true, extra: { 'App.tsx': APP } })
    expect(errors).toEqual([])
    expect(result.files.find((f) => f.path === 'items.native.tsx')?.contents).toContain(
      'export function ListItemsData(props: { children: (data: Items | undefined, error: Error | undefined, refetch: () => void) => VNodeChild }): VNodeChild {',
    )
  }, TYPECHECK_BUDGET.timeout)

  it('so do a mutation and a stream component', () => {
    const spec = JSON.stringify({
      openapi: '3.1.0',
      info: { title: 'N', version: '1' },
      servers: [{ url: 'https://api.example.com' }],
      paths: {
        '/notes': {
          post: {
            operationId: 'createNote',
            requestBody: { required: true, ...json(ref('Note')) },
            responses: { 200: { description: 'ok', ...json(ref('Note')) } },
          },
        },
        '/ticks': {
          get: {
            operationId: 'ticks',
            responses: { 200: { description: 'ok', content: { 'text/event-stream': { itemSchema: ref('Note') } } } },
          },
        },
      },
      components: { schemas: { Note: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } } },
    })
    const app = `import { CreateNoteMutation } from './notes.native'
import { TicksStream } from './ticks.native'

export function App() {
  return (
    <div>
      <CreateNoteMutation json={{ text: 'hi' }}>{(mutate, data, isPending) => <button disabled={isPending} onClick={mutate}>{data?.text ?? ''}</button>}</CreateNoteMutation>
      <TicksStream>{(events) => <span>{events.length}</span>}</TicksStream>
    </div>
  )
}
`
    const { errors } = typecheckSpec('4952-jsx-all', spec, { target: 'multiplatform', validator: 'zod' }, { native: true, extra: { 'App.tsx': app } })
    expect(errors).toEqual([])
  }, TYPECHECK_BUDGET.timeout)

  it('lowers exactly as before: the asserted accessor emits the same Swift and Kotlin as the bare one', () => {
    const module = generate(TEXT, resolveConfig({ input: 'x', ...ISSUE_CONFIG })).files.find((f) => f.path === 'items.native.tsx')
      ?.contents as string
    const bare = module
      .replace("import type { VNodeChild } from '@pyreon/core'\n", '')
      .replace('=> VNodeChild }): VNodeChild {', '=> unknown }) {')
      .replace(/return \((\(\) => props\.children\(.*\))\) as VNodeChild/, 'return $1')
    expect(bare).not.toContain('VNodeChild')
    for (const target of ['swift', 'kotlin'] as const) {
      const now = transform(module, { target })
      expect(now.warnings).toEqual([])
      expect(now.code).toBe(transform(bare, { target }).code)
    }
  })
})

const STORE = `import { signal } from '@pyreon/reactivity'
import { defineStore } from '@pyreon/store'

export const useAuth = defineStore('auth', () => {
  const token = signal('')
  return { token }
})
`

const AUTH = { bearer: { from: './src/auth', store: 'useAuth', token: 'token' } }

const authConfig = (over: Partial<LatheSection> = {}, auth = true): LatheSection => ({
  input: 'x',
  output: './src/gen',
  target: 'multiplatform',
  validator: 'zod',
  ...(auth ? { nativeAuth: AUTH } : {}),
  ...over,
})

describe('#4952.3: `nativeAuth` sends the app store’s token from every native module', () => {
  const out = generate(TEXT, resolveConfig(authConfig()))
  const module = out.files.find((f) => f.path === 'items.native.tsx')?.contents as string

  it('writes the literal `use: [bearer(…)]` PMTC lowers, importing the store relative to the output', () => {
    expect(module).toContain("import { bearer } from '@pyreon/http/middleware'")
    expect(module).toContain("import { useAuth } from '../auth'")
    expect(module).toContain(
      "const api = createHttp({ baseUrl: 'https://api.example.com', schema: standardSchema, use: [bearer(() => useAuth().store.token())] })",
    )
  })

  it('changes nothing without it', () => {
    const plain = generate(TEXT, resolveConfig(authConfig({}, false))).files.find((f) => f.path === 'items.native.tsx')
      ?.contents as string
    expect(plain).not.toMatch(/bearer|useAuth/)
    expect(plain).toContain("const api = createHttp({ baseUrl: 'https://api.example.com', schema: standardSchema })")
  })

  it('gives a module with its own server the token too', () => {
    const spec = structuredClone(SPEC) as typeof SPEC & { paths: Record<string, Record<string, unknown>> }
    ;(spec.paths['/v1/items'] as Record<string, unknown>).servers = [{ url: 'https://items.example.com' }]
    const text = generate(JSON.stringify(spec), resolveConfig(authConfig())).files.find((f) => f.path === 'items.native.tsx')
      ?.contents as string
    expect(text).toContain(
      "const api2 = createHttp({ baseUrl: 'https://items.example.com', schema: standardSchema, use: [bearer(() => useAuth().store.token())] })",
    )
  })

  it.each([
    ['./src/gen', './src/auth', '../auth'],
    ['src/gen', './src/state/auth.ts', '../state/auth.ts'],
    ['./gen', './auth', '../auth'],
    ['./src/gen/api', './src/gen/auth', '../auth'],
    ['./src/gen', './src/gen/auth', './auth'],
    ['./out', '../shared/auth', '../../shared/auth'],
  ])('output %s, from %s: imports %s', (output, from, specifier) => {
    expect(resolveConfig(authConfig({ output, nativeAuth: { bearer: { ...AUTH.bearer, from } } })).nativeAuth?.specifier).toBe(specifier)
  })

  it.each<[string, Partial<LatheSection>, RegExp]>([
    ['a web target', { target: 'web', validator: 'zod' }, /`nativeAuth` configures the native modules/],
    ['a package specifier', { nativeAuth: { bearer: { ...AUTH.bearer, from: '@app/auth' } } }, /relative to the project root/],
    ['a store that is not an identifier', { nativeAuth: { bearer: { ...AUTH.bearer, store: 'use-auth' } } }, /`nativeAuth.bearer.store` must be an identifier/],
    ['a token that is not an identifier', { nativeAuth: { bearer: { ...AUTH.bearer, token: 'a.b' } } }, /`nativeAuth.bearer.token` must be an identifier/],
    ['no bearer', { nativeAuth: {} as never }, /needs `bearer: \{ from, store, token \}`/],
    ['an absolute output', { output: '/abs/gen' }, /`output` `\/abs\/gen` is absolute/],
    ['an output above the root', { output: '../gen' }, /climbs above the project root/],
  ])('refuses %s', (_name, over, message) => {
    expect(() => resolveConfig(authConfig(over))).toThrow(message)
  })

  it.each([
    ['an operation named after the store', 'useAuth', /operation `useAuth` is declared there under the same name/],
    ['an operation named `bearer`', 'bearer', /operation `bearer` is declared there/],
  ])('refuses %s', (_name, operationId, message) => {
    const spec = structuredClone(SPEC)
    ;(spec.paths['/v1/items'].get as { operationId: string }).operationId = operationId
    expect(() => generate(JSON.stringify(spec), resolveConfig(authConfig()))).toThrow(message)
  })

  it('refuses a store named like a binding the module declares', () => {
    expect(() => generate(TEXT, resolveConfig(authConfig({ nativeAuth: { bearer: { ...AUTH.bearer, store: 'api' } } })))).toThrow(
      /`nativeAuth.bearer.store` `api` is a name the native modules bind themselves/,
    )
  })

  it('keeps a stream web-only, by name: the native stream runtime does not apply client middleware', () => {
    const spec = JSON.stringify({
      ...SPEC,
      paths: {
        ...SPEC.paths,
        '/v1/ticks': {
          get: {
            operationId: 'ticks',
            responses: { 200: { description: 'ok', content: { 'text/event-stream': { itemSchema: ref('Item') } } } },
          },
        },
      },
    })
    const withAuth = generate(spec, resolveConfig(authConfig()))
    expect(withAuth.reach.get('ticks')).toEqual({
      reach: 'web-only',
      reason: expect.stringContaining('the native modules send a bearer token (`nativeAuth`)'),
    })
    expect(withAuth.files.find((f) => f.path === 'ticks.native.tsx')?.contents).not.toContain('TicksStream')
    expect(generate(spec, resolveConfig(authConfig({}, false))).reach.get('ticks')?.reach).toBe('web+native')
  })

  describe('compiled with the store, as one app', () => {
    const root = mkdtempSync(join(tmpdir(), 'lathe-native-auth-'))
    afterAll(() => rmSync(root, { recursive: true, force: true }))
    const storePath = join(root, 'src', 'auth.ts')
    mkdirSync(dirname(storePath), { recursive: true })
    writeFileSync(storePath, STORE)
    const project: NativeProject<ReturnType<typeof createModuleIndex>> = {
      outputDir: join(root, 'src', 'gen'),
      companions: [{ path: storePath, contents: STORE }],
      createModuleIndex,
      transform,
    }

    it('the token closure lowers to the store singleton, with no warning, on both targets', () => {
      const report = verifyNative(out.files, transform, undefined, { project })
      for (const f of report.files) {
        expect(f.warnings).toEqual([])
        expect(f.verdict).toBe('lowers')
      }
    })

    it('alone, the module is refused for the store it cannot see', () => {
      for (const target of ['swift', 'kotlin'] as const) {
        expect(() => transform(module, { target })).toThrow(/`useAuth` cannot be read: '\.\.\/auth' was not found/)
      }
    })

    for (const target of ['swift', 'kotlin'] as const) {
      const toolchain = target === 'swift' ? hasSwiftc() : hasKotlinc()
      describe.skipIf(!toolchain)(target === 'swift' ? 'swiftc' : 'kotlinc', () => {
        it(`${target}: the module and the store compile as one module, the bearer reading the store`, () => {
          const report = verifyNative(out.files, transform, {
            swiftFiles: validateSwiftFilesWithStubs,
            kotlinFiles: validateKotlinFiles,
          }, { project })
          const file = report.files.find((f) => f.target === target)
          expect(file?.compiled, JSON.stringify(file?.compiled)).toEqual({ ok: true, errors: [] })
          expect(file?.verdict).toBe('lowers')
        }, 300_000)
      })
    }

    it('the lowered client sends the bearer from the store on each request', () => {
      const path = join(project.outputDir, 'items.native.tsx')
      const sources = new Map([[path, module], [storePath, STORE]])
      for (const [target, expected] of [
        ['swift', '.bearer(baseUrl: "https://api.example.com", crossOrigin: false, token: { PyreonStore_auth.shared.token })'],
        ['kotlin', 'PyreonHttpMiddleware.Bearer(baseUrl = "https://api.example.com", crossOrigin = false, token = { PyreonStore_auth.token })'],
      ] as const) {
        const moduleIndex = createModuleIndex({ compiledModules: [...sources.keys()], readModule: (p) => sources.get(p) })
        expect(transform(module, { target, filename: path, moduleIndex }).code).toContain(expected)
      }
    })
  })

  describe('`lathe generate` verifies the modules with the store', () => {
    const memoryFs = (files: Record<string, string>): Fs => ({
      read: (p) => {
        const c = files[p.replace(/^\.\//, '')]
        if (c === undefined) throw new Error(`ENOENT ${p}`)
        return c
      },
      write: (p, c) => {
        files[p.replace(/^\.\//, '')] = c
      },
      exists: (p) => p.replace(/^\.\//, '') in files,
      mkdirp: () => undefined,
      remove: (p) => {
        delete files[p.replace(/^\.\//, '')]
      },
      join: (...parts) => parts.join('/').replace(/\/+/g, '/'),
      resolve: (p) => join('/virtual-app', p),
    })
    const section = (from: string): LatheSection => ({
      input: 'openapi.json',
      output: './src/gen',
      target: 'multiplatform',
      validator: 'zod',
      plugins: ['schemas', 'client', 'queries'],
      nativeAuth: { bearer: { ...AUTH.bearer, from } },
    })

    it('a missing store module is a module that does NOT compile, by name', async () => {
      const fs = memoryFs({ 'openapi.json': TEXT })
      const r = await run(parseArgv(['generate', '--json', '--dry-run']), section('./src/missing'), fs)
      const report = JSON.parse(r.stdout) as { projects: { verify: { files: { verdict: string; warnings: string[] }[] } }[] }
      const files = report.projects[0]?.verify.files ?? []
      expect(files.length).toBeGreaterThan(0)
      for (const f of files) {
        expect(f.verdict).toBe('broken')
        expect(f.warnings.join('\n')).toMatch(/`nativeAuth.bearer.from` `\.\/src\/missing` does not exist/)
        expect(classifyWarning(f.warnings.at(-1) as string)).toBe('fatal')
      }
    }, 300_000)

    // Without a toolchain: `swiftc` / `kotlinc` used to be the only thing that caught a wrong name here.
    const strictNoToolchain = async (fs: Fs, sec: LatheSection) => {
      const before = process.env.PYREON_SKIP_NATIVE_VALIDATE
      process.env.PYREON_SKIP_NATIVE_VALIDATE = '1'
      try {
        const r = await run(parseArgv(['generate', '--json', '--dry-run', '--strict-native']), sec, fs)
        const report = JSON.parse(r.stdout) as { projects: { verify: { files: { verdict: string; warnings: string[] }[] } }[] }

        return { code: r.code, files: report.projects[0]?.verify.files ?? [] }
      } finally {
        if (before === undefined) delete process.env.PYREON_SKIP_NATIVE_VALIDATE
        else process.env.PYREON_SKIP_NATIVE_VALIDATE = before
      }
    }

    it.each<[string, Partial<typeof AUTH.bearer>, string, RegExp]>([
      ['a token the store does not declare', { token: 'tokn' }, STORE, /the store `useAuth` declares no `tokn` \(it declares `token`\), so this module does NOT compile/],
      ['a store hook the module does not export', { store: 'useSession' }, STORE, /no `@pyreon\/store` store of that name is declared there/],
      ['a token that is not a string', {}, STORE.replace("signal('')", 'signal(0)'), /`token` is a number in the store `useAuth`: a bearer token is a string/],
      ['a hook that is not a store', {}, "export const useAuth = () => ({ store: { token: () => 'x' } })\n", /no `@pyreon\/store` store of that name/],
    ])('%s fails `--strict-native` by name, without swiftc / kotlinc', async (_name, bearer, store, message) => {
      const fs = memoryFs({ 'openapi.json': TEXT, 'src/auth.ts': store })
      const sec = { ...section('./src/auth'), nativeAuth: { bearer: { ...AUTH.bearer, ...bearer } } }
      const { code, files } = await strictNoToolchain(fs, sec)
      expect(code).toBe(1)
      expect(files.length).toBeGreaterThan(0)
      for (const f of files) {
        expect(f.verdict).toBe('broken')
        const named = f.warnings.find((w) => message.test(w))
        expect(named, f.warnings.join('\n')).toBeDefined()
        expect(classifyWarning(named as string)).toBe('fatal')
      }
    }, 300_000)

    // The runtimes take `token: () -> String?` (Swift and Kotlin): a logged-out store holds `null` / `undefined`.
    const withToken = (type: string, initial: string) => STORE.replace("signal('')", `signal<${type}>(${initial})`)
    it.each<[string, string]>([
      ['string', "''"],
      ['string | null', 'null'],
      ['string | undefined', 'undefined'],
      ['string | null | undefined', 'null'],
    ])('a `%s` token passes `--strict-native` with no warning about it', async (type, initial) => {
      const { code, files } = await strictNoToolchain(memoryFs({ 'openapi.json': TEXT, 'src/auth.ts': withToken(type, initial) }), section('./src/auth'))
      expect(code).toBe(0)
      for (const f of files) {
        expect(f.verdict).toBe('lowers')
        expect(f.warnings.join('\n')).not.toMatch(/nativeAuth/)
      }
    }, 300_000)

    it.each<[string, string]>([
      ['number | null', 'null'],
      ['string | number', "''"],
    ])('a `%s` token fails `--strict-native` by name', async (type, initial) => {
      const { code, files } = await strictNoToolchain(memoryFs({ 'openapi.json': TEXT, 'src/auth.ts': withToken(type, initial) }), section('./src/auth'))
      expect(code).toBe(1)
      for (const f of files) expect(f.warnings.join('\n')).toMatch(/`token` is a .* in the store `useAuth`: a bearer token is a string/)
    }, 300_000)

    describe.skipIf(!hasSwiftc() || !hasKotlinc())('with swiftc and kotlinc', () => {
      it.each<[string, string]>([
        ['string | null', 'null'],
        ['string | undefined', 'undefined'],
      ])('a `%s` token compiles on both targets, with no warning about it', async (type, initial) => {
        const fs = memoryFs({ 'openapi.json': TEXT, 'src/auth.ts': withToken(type, initial) })
        const r = await run(parseArgv(['generate', '--json', '--dry-run', '--strict-native']), section('./src/auth'), fs)
        const report = JSON.parse(r.stdout) as { projects: { verify: { files: { verdict: string; warnings: string[]; compiled?: unknown }[] } }[] }
        expect(r.code).toBe(0)
        for (const f of report.projects[0]?.verify.files ?? []) {
          expect(f.compiled).toEqual({ ok: true, errors: [] })
          expect(f.warnings.join('\n')).not.toMatch(/nativeAuth/)
        }
      }, 300_000)
    })

    it('the right store and token pass `--strict-native` without swiftc / kotlinc', async () => {
      const { code, files } = await strictNoToolchain(memoryFs({ 'openapi.json': TEXT, 'src/auth.ts': STORE }), section('./src/auth'))
      expect(code).toBe(0)
      for (const f of files) expect(f.verdict).toBe('lowers')
    }, 300_000)

    it('a store that exists is compiled with them: no warning about it', async () => {
      const fs = memoryFs({ 'openapi.json': TEXT, 'src/auth.ts': STORE })
      const r = await run(parseArgv(['generate', '--json', '--dry-run']), section('./src/auth'), fs)
      const report = JSON.parse(r.stdout) as {
        projects: { verify: { ran: boolean; files: { target: string; verdict: string; warnings: string[]; compiled?: unknown }[] } }[]
      }
      const verify = report.projects[0]?.verify
      expect(verify?.ran).toBe(true)
      for (const f of verify?.files ?? []) {
        expect(f.warnings.join('\n')).not.toMatch(/useAuth|nativeAuth/)
        // Compiled WITH the store where the toolchain exists: alone, the module names a store it cannot see.
        expect(f.verdict, JSON.stringify(f.compiled)).toBe('lowers')
        if (f.target === 'swift' ? hasSwiftc() : hasKotlinc()) expect(f.compiled).toEqual({ ok: true, errors: [] })
      }
    }, 300_000)
  })
})
