// `module-resolve.ts` resolves `tsconfig` / `jsconfig` path aliases for every cross-file pass. Where it resolves an
// import, it must agree with TypeScript itself (`ts.resolveModuleName` with the same config), so an alias lowers
// exactly when the app's typecheck accepts it. Two edges differed before: `paths` resolve against the INHERITED
// `baseUrl` (from the config that declares it), and a `paths` pattern that matches but finds no file does NOT fall back
// to `baseUrl`. A solution-style config (Vite's `references` layout) reads the referenced config covering the file.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import ts from 'typescript'
import { afterAll, describe, expect, it } from 'vitest'
import { freshDiskReader, isAppImport, resolveModule } from '../module-resolve'

const root = mkdtempSync(join(tmpdir(), 'pyreon-module-resolve-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))
let seq = 0

function project(files: Record<string, string>): string {
  const dir = join(root, `p${seq++}`)
  for (const [n, t] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, n)), { recursive: true })
    writeFileSync(join(dir, n), t)
  }

  return dir
}

/** What TypeScript resolves `spec` to from `from`, with the options of `config`. */
function tsResolve(config: string, from: string, spec: string): string | undefined {
  const parsed = ts.getParsedCommandLineOfConfigFile(config, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} })
  const r = ts.resolveModuleName(spec, from, { ...parsed!.options, moduleResolution: ts.ModuleResolutionKind.Bundler }, ts.sys)

  return r.resolvedModule?.resolvedFileName
}

const ours = (from: string, spec: string): string | undefined => resolveModule(from, spec, freshDiskReader())?.path

const CASES: { label: string; files: Record<string, string>; config: string; from: string; spec: string }[] = [
  {
    label: '`paths` in the child config resolve against the baseUrl it INHERITS',
    files: {
      'base/tsconfig.base.json': '{ "compilerOptions": { "baseUrl": "../app" } }',
      'app/tsconfig.json': '{ "extends": "../base/tsconfig.base.json", "compilerOptions": { "paths": { "@/*": ["src/*"] } } }',
      'app/src/Panel.tsx': 'export const x = 1\n',
      'app/src/App.tsx': '',
    },
    config: 'app/tsconfig.json',
    from: 'app/src/App.tsx',
    spec: '@/Panel',
  },
  {
    label: '`paths` without any baseUrl resolve against the config that declares them',
    files: {
      'tsconfig.base.json': '{ "compilerOptions": { "paths": { "@/*": ["./app/src/*"] } } }',
      'app/tsconfig.json': '{ "extends": "../tsconfig.base.json" }',
      'app/src/Panel.tsx': 'export const x = 1\n',
      'app/src/App.tsx': '',
    },
    config: 'app/tsconfig.json',
    from: 'app/src/App.tsx',
    spec: '@/Panel',
  },
  {
    label: 'a `paths` pattern that matches but finds nothing does not fall back to baseUrl',
    files: {
      'tsconfig.json': '{ "compilerOptions": { "baseUrl": ".", "paths": { "lib/*": ["missing/*"] } } }',
      'lib/util.ts': 'export const x = 1\n',
      'src/App.tsx': '',
    },
    config: 'tsconfig.json',
    from: 'src/App.tsx',
    spec: 'lib/util',
  },
  {
    label: 'baseUrl alone resolves a bare specifier to an app file',
    files: { 'tsconfig.json': '{ "compilerOptions": { "baseUrl": "src" } }', 'src/components/Panel.tsx': '', 'src/App.tsx': '' },
    config: 'tsconfig.json',
    from: 'src/App.tsx',
    spec: 'components/Panel',
  },
  {
    label: 'the most specific pattern wins',
    files: {
      'tsconfig.json': '{ "compilerOptions": { "paths": { "@/*": ["./src/*"], "@/ui/*": ["./src/components/*"] } } }',
      'src/components/Panel.tsx': '',
      'src/App.tsx': '',
    },
    config: 'tsconfig.json',
    from: 'src/App.tsx',
    spec: '@/ui/Panel',
  },
]

describe('alias resolution agrees with TypeScript', () => {
  for (const c of CASES) {
    it(c.label, () => {
      const dir = project(c.files)
      const expected = tsResolve(join(dir, c.config), join(dir, c.from), c.spec)
      // Every case resolves in TypeScript except the one locking that a matching pattern does not fall back.
      if (c.label.includes('does not fall back')) expect(expected).toBeUndefined()
      else expect(expected).toBeDefined()
      expect(ours(join(dir, c.from), c.spec)).toBe(expected)
    })
  }

  it("Vite's solution-style `references` layout: the referenced config covering the file supplies the aliases", () => {
    const dir = project({
      'tsconfig.json': '{ "files": [], "references": [{ "path": "./tsconfig.node.json" }, { "path": "./tsconfig.app.json" }] }',
      'tsconfig.node.json': '{ "include": ["vite.config.ts"], "compilerOptions": { "paths": { "@/*": ["./wrong/*"] } } }',
      'tsconfig.app.json': '{ "include": ["src"], "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }',
      'src/components/Panel.tsx': '',
      'src/App.tsx': '',
    })
    const expected = tsResolve(join(dir, 'tsconfig.app.json'), join(dir, 'src/App.tsx'), '@/components/Panel')
    expect(expected).toBe(join(dir, 'src/components/Panel.tsx'))
    expect(ours(join(dir, 'src/App.tsx'), '@/components/Panel')).toBe(expected)
  })

  it('a workspace package mapped through `paths` outside the app stays a package import', () => {
    const dir = project({
      'packages/ui/src/index.ts': 'export const x = 1\n',
      'apps/web/tsconfig.json': '{ "compilerOptions": { "paths": { "@acme/ui": ["../../packages/ui/src/index.ts"] } } }',
      'apps/web/src/App.tsx': '',
    })
    const from = join(dir, 'apps/web/src/App.tsx')
    expect(tsResolve(join(dir, 'apps/web/tsconfig.json'), from, '@acme/ui')).toBe(join(dir, 'packages/ui/src/index.ts'))
    expect(ours(from, '@acme/ui')).toBeUndefined()
    expect(isAppImport(from, '@acme/ui', freshDiskReader())).toBe(false)
  })
})
