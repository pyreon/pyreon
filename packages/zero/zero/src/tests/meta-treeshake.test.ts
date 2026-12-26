import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { build, type Rollup } from 'vite'
import { testCacheDir } from './vite-test-cache'

const dir = mkdtempSync(join(tmpdir(), 'pyreon-meta-treeshake-'))
const src = join(import.meta.dirname, '..')

afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** The files of zero that each chunk of an app with this code contains. */
async function chunksOf(code: string): Promise<{ isEntry: boolean; files: string[] }[]> {
  writeFileSync(join(dir, 'main.ts'), code)
  const result = await build({
    cacheDir: testCacheDir(),
    root: join(src, '..'),
    configFile: false,
    logLevel: 'silent',
    resolve: { conditions: ['bun', 'browser'] },
    define: { 'process.env.NODE_ENV': '"production"' },
    build: { write: false, rollupOptions: { input: join(dir, 'main.ts') } },
  })
  const { output } = (Array.isArray(result) ? result[0] : result) as Rollup.RollupOutput

  return output
    .filter((file) => file.type === 'chunk')
    .map(({ isEntry, modules }) => ({
      isEntry,
      files: Object.entries(modules).filter(([id, { renderedLength }]) => id.startsWith(`${src}/`) && renderedLength > 0).map(([id]) => id.slice(src.length + 1)),
    }))
}

// `<Meta favicon>` follows the theme, but a page without one must not pay for it.
it('an app that uses <Meta> and no theme does not ship the theme', async () => {
  const files = (await chunksOf(`import { Meta } from '${src}/meta'\nglobalThis.app = [Meta]`)).flatMap((chunk) => chunk.files)

  expect(files).toContain('color-mode-state.ts')
  expect(files).not.toContain('color-mode.tsx')
})

it('a theme that loads later is in a chunk of its own', async () => {
  const chunks = await chunksOf(`import { Meta } from '${src}/meta'\nglobalThis.app = [Meta, () => import('${src}/color-mode')]`)

  expect(chunks.filter((chunk) => chunk.files.includes('color-mode.tsx')).map((chunk) => chunk.isEntry)).toEqual([false])
  expect(chunks.filter((chunk) => chunk.files.includes('color-mode-state.ts'))).toHaveLength(1)
})
