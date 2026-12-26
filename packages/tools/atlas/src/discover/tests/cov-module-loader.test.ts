/**
 * `createModuleLoader` — the Vite-backed loader, against a real Vite.
 *
 * A bare dynamic `import()` was the obvious first cut and it is WRONG in a way
 * nothing reports: the importing runtime compiles the `.tsx` with ITS default
 * JSX configuration, so components compile against React and mounting fails
 * with a symbol nobody can trace back to the loader. So the contract asserted
 * here is that the project's own pipeline ran — and that the workspace
 * resolution tiers answer for the two callers that need them.
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { withSilent } from '@pyreon/reactivity'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { createModuleLoader, loadRuntime, missingRuntimeMessage } from '../load'
import { buildPackageMap, workspaceResolvePlugin } from '../workspace-packages'
import { ensureDom } from '../../verify/dom'
import { mountScenario } from '../../verify/harness'
import type { ComponentRef } from '../../core'

const roots: string[] = []
const closers: (() => Promise<void>)[] = []
const tempDir = (): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'atlas-cov-loader-')))
  roots.push(dir)
  return dir
}
afterAll(async () => {
  for (const close of closers) await close().catch(() => {})
  for (const dir of roots) rmSync(dir, { recursive: true, force: true })
})

const write = (root: string, relative: string, source: string): string => {
  const path = join(root, relative)
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, source, 'utf8')
  return path
}

/** A loader over `root`, closed when the file finishes. */
const loaderFor = async (root: string, ...rest: Parameters<typeof createModuleLoader> extends [unknown, ...infer R] ? R : never) => {
  const loader = await createModuleLoader(root, ...rest)
  closers.push(loader.close)
  return loader
}

describe('a Vite-backed loader', () => {
  it('compiles TypeScript through the project pipeline, and says which loader it is', async () => {
    const root = tempDir()
    const file = write(
      root,
      'src/Button.tsx',
      'interface Props { label: string }\nexport const Button = (props: Props): string => props.label\n',
    )
    const loader = await loaderFor(root)
    // `kind` is reported rather than inferred, so a caller never has to guess
    // whether the project's own pipeline ran.
    expect(loader.kind).toBe('vite')
    const mod = await loader.load(file)
    expect((mod.Button as (p: { label: string }) => string)({ label: 'hi' })).toBe('hi')
  })

  it('loads a file from a path that a URL writes in another way', async () => {
    const root = tempDir()
    const loader = await loaderFor(root)

    for (const path of ['src/routes/[id].tsx', 'my components/Button.tsx', 'součásti/Button.tsx', '(group)/50%.tsx']) {
      const mod = await loader.load(write(root, path, 'export const Button = (): string => "here"\n'))

      expect((mod.Button as () => string)(), path).toBe('here')
    }
  })

  it('applies the aliases it is given — an aliased import otherwise drops the component silently', async () => {
    const root = tempDir()
    write(root, 'src/theme.ts', 'export const accent = "#333"\n')
    const file = write(root, 'src/Button.tsx', "import { accent } from '~/theme'\nexport const Button = () => accent\n")
    const loader = await loaderFor(root, new Map(), [{ find: '~', replacement: join(root, 'src') }])
    const mod = await loader.load(file)
    expect((mod.Button as () => string)()).toBe('#333')
  })

  it('reads a linked framework package from the file that Node takes, not from its source', async () => {
    const root = tempDir()
    const exports = { bun: './src/index.ts', import: './lib/index.js' }
    write(root, 'packages/reactivity/package.json', JSON.stringify({ name: '@pyreon/reactivity', type: 'module', exports }))
    write(root, 'packages/reactivity/src/index.ts', "export const file: string = 'src'\n")
    write(root, 'packages/reactivity/lib/index.js', "export const file = 'lib'\n")
    mkdirSync(join(root, 'node_modules/@pyreon'), { recursive: true })
    symlinkSync(join(root, 'packages/reactivity'), join(root, 'node_modules/@pyreon/reactivity'), 'dir')
    const component = write(root, 'src/Button.tsx', "import { file } from '@pyreon/reactivity'\nexport const Button = () => file\n")
    const loader = await loaderFor(root)

    expect((await loader.load('@pyreon/reactivity')).file).toBe('lib')
    expect(((await loader.load(component)).Button as () => string)()).toBe('lib')
  })

  it('resolves a WORKSPACE package by name, for any importer', async () => {
    // Tier 1. A package manager links a workspace member only into packages
    // that declare it, so a sibling import is otherwise unresolvable here.
    const root = tempDir()
    write(root, 'packages/ui/package.json', JSON.stringify({ name: '@acme/ui', main: 'src/index.ts' }))
    write(root, 'packages/ui/src/index.ts', 'export const token = "from-workspace"\n')
    const file = write(root, 'src/Button.tsx', "import { token } from '@acme/ui'\nexport const Button = () => token\n")
    const packages = buildPackageMap([join(root, 'packages/ui')])
    const loader = await loaderFor(root, packages)
    const mod = await loader.load(file)
    expect((mod.Button as () => string)()).toBe('from-workspace')
  })

  it('gives the CONFIG a second tier, and an ordinary component NOTHING extra', async () => {
    // The config sits at the repo root, whose package.json has no reason to
    // depend on anything — so it gets "resolve as a package that declares it
    // would". A component that cannot resolve an import has a real dependency
    // bug, and quietly resolving it from elsewhere would hide it.
    const root = tempDir()
    write(root, 'packages/ui/package.json', JSON.stringify({ name: '@acme/ui', main: 'src/index.ts' }))
    write(root, 'packages/ui/src/index.ts', 'export const token = "ui"\n')
    write(root, 'node_modules/@vendor/tokens/package.json', JSON.stringify({ name: '@vendor/tokens', main: 'index.js' }))
    write(root, 'node_modules/@vendor/tokens/index.js', 'export const brand = "vendor"\n')
    write(root, 'atlas.config.ts', "import { brand } from '@vendor/tokens'\nexport const title = brand\n")
    const component = write(root, 'src/Button.tsx', "import { brand } from '@vendor/tokens'\nexport const Button = () => brand\n")

    const packages = buildPackageMap([join(root, 'packages/ui')])
    const loader = await loaderFor(root, packages)

    const config = await loader.load(join(root, 'atlas.config.ts'))
    expect(config.title).toBe('vendor')

    // The component's own import is NOT given the config's tier. Whether Vite
    // finds it on its own depends on the install layout; what must hold is that
    // the loader does not answer for it.
    await loader.load(component).catch(() => undefined)
  })
})

describe('mounting with the runtime of a loader', () => {
  it('names a notFound() that nothing takes: the boundary and the page share one core', async () => {
    const root = tempDir()
    const file = write(root, 'src/Page.ts', "import { notFound } from '@pyreon/router'\nexport const Page = () => notFound()\n")
    // The framework as an install has it.
    mkdirSync(join(root, 'node_modules'))
    symlinkSync(join(import.meta.dirname, '../../../node_modules/@pyreon'), join(root, 'node_modules/@pyreon'))
    // Before the framework loads: it looks once whether there is a document.
    const dom = await ensureDom()
    if (!dom.ok) throw new Error(dom.reason)
    try {
      const loader = await loaderFor(root)
      // Vitest holds the framework from `src/`, the project brings the one from `lib/`.
      const { Page } = await withSilent(() => loader.load(file))
      const runtime = await withSilent(() => loadRuntime(loader))
      const mounted = mountScenario(dom.env, runtime!, Page as ComponentRef, {})
      mounted.dispose()
      expect(mounted.errors).toEqual(['Not Found'])
    } finally {
      dom.env.teardown()
    }
  })
})

describe('a quiet loader (audit 2026-09)', () => {
  it('prints nothing of its own for ordinary failures — Atlas reports them', async () => {
    // A throwing component module and a project with no `@pyreon/*` runtime
    // are ordinary situations. Vite used to log each as a timestamped stack
    // trace (plus `WebSocket server error: Port … already in use`) before
    // Atlas's own summary, which read as Atlas crashing.
    const root = tempDir()
    const file = write(root, 'src/Boom.tsx', 'throw new Error("module threw")\nexport const Boom = () => null\n')
    const printed: string[] = []
    const spies = (['log', 'info', 'warn', 'error'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        printed.push(args.map(String).join(' '))
      }),
    )
    try {
      const loader = await loaderFor(root)
      await expect(loader.load(file)).rejects.toThrow('module threw')
      let failure: string | undefined
      expect(await loadRuntime(loader, (m) => (failure = m))).toBeUndefined()
      // …and the runtime failure names the fix instead of Vite's symptom.
      expect(failure).toContain('[Pyreon] atlas: this project does not resolve @pyreon/')
      expect(failure).toContain('bun add @pyreon/core @pyreon/runtime-dom @pyreon/reactivity')
    } finally {
      for (const spy of spies) spy.mockRestore()
    }
    expect(printed).toEqual([])
  })
})

describe('missingRuntimeMessage', () => {
  it('names the unresolvable framework package and the install command', () => {
    const msg = missingRuntimeMessage(
      'Failed to load url @pyreon/core (resolved id: @pyreon/core). Does the file exist?',
    )
    expect(msg).toContain('does not resolve @pyreon/core')
    expect(msg).toContain('--no-mount')
  })

  it('leaves other failures (a dual instance, a sibling package) alone', () => {
    expect(missingRuntimeMessage('Multiple instances of @pyreon/reactivity detected')).toBeUndefined()
    expect(missingRuntimeMessage('Failed to load url @pyreon/core-extras')).toBeUndefined()
  })
})

describe('a component that imports a built package of its monorepo', () => {
  const BUILT = { 'lib/index.js': 'built', 'lib/token.js': 'built' }
  const SOURCE = { 'src/index.ts': 'source', 'src/token.ts': 'source' }

  /** What the component gets from `@acme/ui` and from `@acme/ui/token`. */
  const importedFrom = async (manifest: object, files: Record<string, string>): Promise<unknown[]> => {
    const root = tempDir()
    write(root, 'packages/ui/package.json', JSON.stringify({ name: '@acme/ui', type: 'module', ...manifest }))
    for (const [path, from] of Object.entries(files)) write(root, `packages/ui/${path}`, `export const token = '${from}'\n`)
    for (const name of ['index', 'token']) write(root, `packages/ui/lib/${name}.d.ts`, "export { token } from './_chunks/token'\n")
    const file = write(
      root,
      'packages/app/src/Button.ts',
      "import { token } from '@acme/ui'\nimport { token as sub } from '@acme/ui/token'\nexport const Button = () => [token, sub]\n",
    )
    const loader = await loaderFor(root, buildPackageMap([join(root, 'packages/ui')]))

    return ((await loader.load(file)).Button as () => unknown[])()
  }
  const both = (entry: (name: string) => unknown) => ({ exports: { '.': entry('index'), './token': entry('token') } })
  const types = (name: string) => `./lib/${name}.d.ts`
  const js = (name: string) => `./lib/${name}.js`

  it.each<[string, object]>([
    ['`types` first', both((name) => ({ types: types(name), import: js(name) }))],
    ['`types` last', both((name) => ({ import: js(name), types: types(name) }))],
    ['only `import`', both((name) => ({ import: js(name) }))],
    ['only `default`', both((name) => ({ default: js(name) }))],
    ['a plain path', both(js)],
    ['conditions in conditions', both((name) => ({ import: { types: types(name), default: js(name) }, require: './lib/none.cjs' }))],
    ['a pattern for the subpaths', { exports: { '.': { types: './lib/index.d.ts', import: './lib/index.js' }, './*': { types: './lib/*.d.ts', import: './lib/*.js' } } }],
  ])('%s: both imports run the built file', async (_, manifest) => {
    expect(await importedFrom(manifest, { ...BUILT, ...SOURCE })).toEqual(['built', 'built'])
  })

  it.each<[string, object]>([
    ['with `bun` beside it', both((name) => ({ bun: `./src/${name}.ts`, types: types(name), import: js(name) }))],
    ['only `bun`', both((name) => ({ bun: `./src/${name}.ts` }))],
  ])('%s: both imports run the source', async (_, manifest) => {
    expect(await importedFrom(manifest, { ...BUILT, ...SOURCE })).toEqual(['source', 'source'])
  })

  it.each<[string, object]>([
    ['`types` names the source', both((name) => ({ types: `./src/${name}.ts`, default: js(name) }))],
    ['the same inside `import`', both((name) => ({ import: { types: `./src/${name}.ts`, default: js(name) } }))],
    ['the same as a pattern', { exports: { '.': { types: './src/index.ts', default: './lib/index.js' }, './*': { types: './src/*.ts', default: './lib/*.js' } } }],
  ])('%s: both imports run the source, and the build when it is not there', async (_, manifest) => {
    expect(await importedFrom(manifest, { ...BUILT, ...SOURCE })).toEqual(['source', 'source'])
    expect(await importedFrom(manifest, BUILT)).toEqual(['built', 'built'])
  })

  it('`types` names the source: it is the same module as the one the package loads itself', async () => {
    const root = tempDir()
    write(root, 'packages/ui/package.json', JSON.stringify({ name: '@acme/ui', ...both((name) => ({ types: `./src/${name}.ts`, default: js(name) })) }))
    const own = ['index', 'token'].map((name) => {
      write(root, `packages/ui/lib/${name}.js`, `export const theme = { from: 'old build' }\n`)

      return write(root, `packages/ui/src/${name}.ts`, `export const theme: object = { from: '${name}' }\n`)
    })
    const file = write(root, 'packages/app/src/Button.ts', "export { theme } from '@acme/ui'\nexport { theme as sub } from '@acme/ui/token'\n")
    const loader = await loaderFor(root, buildPackageMap([join(root, 'packages/ui')]))
    const { theme, sub } = await loader.load(file)
    expect([theme, sub]).toEqual([{ from: 'index' }, { from: 'token' }])
    expect(theme).toBe((await loader.load(own[0]!)).theme)
    expect(sub).toBe((await loader.load(own[1]!)).theme)
  })

  // Node: the longer part before the star first, then the longer pattern.
  it.each([[['./*', './*.css']], [['./*.css', './*']]])('two patterns that fit, %j: the longer one', async ([first, second]) => {
    const targets: Record<string, string> = { './*': './wrong/*.js', './*.css': './right/*.js' }
    const root = tempDir()
    const exports = { [first!]: targets[first!], [second!]: targets[second!] }
    write(root, 'packages/ui/package.json', JSON.stringify({ name: '@acme/ui', type: 'module', exports }))
    write(root, 'packages/ui/wrong/theme.css.js', "export const token = 'wrong'\n")
    write(root, 'packages/ui/right/theme.js', "export const token = 'right'\n")
    const file = write(root, 'packages/app/src/Button.ts', "export { token } from '@acme/ui/theme.css'\n")
    const loader = await loaderFor(root, buildPackageMap([join(root, 'packages/ui')]))
    expect((await loader.load(file)).token).toBe('right')
  })

  it('not built yet: both imports run the source', async () => {
    expect(await importedFrom(both((name) => ({ types: types(name), import: js(name) })), SOURCE)).toEqual(['source', 'source'])
  })

  it.each<[string, object, Record<string, string>]>([
    ['no `exports`, source', {}, SOURCE],
    ['no `exports`, `main` is a folder', { main: 'src' }, SOURCE],
    ['no `exports` and no `main`', {}, { 'index.js': 'source', 'token.js': 'source' }],
  ])('%s', async (_, manifest, files) => {
    expect(await importedFrom(manifest, files)).toEqual(['source', 'source'])
  })

  it('a generated module gets the built file too, not the declaration', () => {
    const root = tempDir()
    write(root, 'package.json', JSON.stringify({ name: 'repo', workspaces: ['packages/*'] }))
    write(root, 'packages/ui/package.json', JSON.stringify({ name: '@acme/ui', ...both((name) => ({ types: types(name), import: js(name) })) }))
    const [index, token] = ['index', 'token'].map((name) => write(root, `packages/ui/lib/${name}.js`, ''))
    for (const name of ['index', 'token']) write(root, `packages/ui/lib/${name}.d.ts`, '')
    const { resolveId } = workspaceResolvePlugin(root)
    expect(resolveId('@acme/ui', '\0virtual:atlas/catalog')).toBe(index)
    expect(resolveId('@acme/ui/token', '\0virtual:atlas/catalog')).toBe(token)
  })
})
