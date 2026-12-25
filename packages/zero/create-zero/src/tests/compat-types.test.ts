/**
 * A `--compat` project imports from `react` (or `vue`, …), a package that is not installed there: the Vite plugin sends the import
 * to the compat layer. TypeScript needs the same list, or the first line of every component is red.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { scaffold } from '../scaffold'
import type { ProjectConfig } from '../templates'

const ALIASES = join(dirname(fileURLToPath(import.meta.url)), '../../../../tools/vite-plugin/src/compat-aliases.ts')
const root = mkdtempSync(join(tmpdir(), 'compat-types-'))

afterAll(() => rmSync(root, { recursive: true, force: true }))

async function projectWith(compat: ProjectConfig['compat'], template: ProjectConfig['template'] = 'app'): Promise<string> {
  const targetDir = join(root, `${template}-${compat}`)
  await scaffold({
    name: 'm',
    targetDir,
    template,
    renderMode: 'ssr-stream',
    adapter: 'node',
    features: [],
    packageStrategy: 'meta',
    integrations: [],
    aiTools: [],
    compat,
    lint: false,
    typedRoutes: false,
  })

  return template === 'monorepo' ? join(targetDir, 'apps/web') : targetDir
}

/** What the file declares, as `{ 'react-dom': '@pyreon/react-compat/dom' }`. */
function declared(dir: string): Record<string, string> {
  const source = readFileSync(join(dir, 'src/compat.d.ts'), 'utf8')

  return Object.fromEntries([...source.matchAll(/declare module '([^']+)' \{\s+export \* from '([^']+)'\s+\}/g)].map((m) => [m[1]!, m[2]!]))
}

const jsxTypes = (dir: string): string => JSON.parse(readFileSync(join(dir, 'tsconfig.json'), 'utf8')).compilerOptions.jsxImportSource

describe('the types of a compat project', () => {
  it.each(['react', 'preact', 'vue', 'solid'] as const)('%s: every import that Vite redirects is declared', async (compat) => {
    const { COMPAT_ALIASES } = (await import(/* @vite-ignore */ ALIASES)) as {
      COMPAT_ALIASES: Record<string, Record<string, string>>
    }
    const redirected = COMPAT_ALIASES[compat]!

    // Also the JSX runtime: the types of a library name it, as in `import("react/jsx-runtime").JSX.Element`.
    expect(Object.keys(redirected).filter((name) => name.endsWith('/jsx-runtime'))).not.toEqual([])
    expect(declared(await projectWith(compat))).toEqual(redirected)
  })

  // With core's JSX types, `<button {...rest}>` refuses the props that React's own ButtonHTMLAttributes describes.
  it.each(['react', 'preact', 'vue', 'solid'] as const)('%s: JSX has the types of the layer in every template', async (compat) => {
    for (const template of ['app', 'blog', 'dashboard'] as const) {
      expect(jsxTypes(await projectWith(compat, template))).toBe(`@pyreon/${compat}-compat`)
    }
  })

  it('the web app of a monorepo has both', async () => {
    const web = await projectWith('react', 'monorepo')

    expect(declared(web)).toHaveProperty('react')
    expect(jsxTypes(web)).toBe('@pyreon/react-compat')
  })

  it('a project without compat mode has neither', async () => {
    const dir = await projectWith('none')

    expect(existsSync(join(dir, 'src/compat.d.ts'))).toBe(false)
    expect(jsxTypes(dir)).toBe('@pyreon/core')
  })
})
