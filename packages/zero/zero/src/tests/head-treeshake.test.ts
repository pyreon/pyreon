import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { build, type Rollup } from 'vite'
import { testCacheDir } from './vite-test-cache'

const dir = mkdtempSync(join(tmpdir(), 'pyreon-head-treeshake-'))
const root = join(import.meta.dirname, '..', '..')
const head = join(root, '..', '..', 'core', 'head', 'src')

afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** The files of `@pyreon/head` that an app with this code contains. */
async function headFilesOf(code: string): Promise<string[]> {
  writeFileSync(join(dir, 'main.ts'), code)
  const result = await build({
    cacheDir: testCacheDir(),
    root,
    configFile: false,
    logLevel: 'silent',
    resolve: { conditions: ['bun', 'browser'] },
    define: { 'process.env.NODE_ENV': '"production"' },
    build: { write: false, rollupOptions: { input: join(dir, 'main.ts') } },
  })
  const { output } = (Array.isArray(result) ? result[0] : result) as Rollup.RollupOutput

  return output
    .filter((file) => file.type === 'chunk')
    .flatMap(({ modules }) => Object.entries(modules))
    .filter(([id, { renderedLength }]) => id.startsWith(`${head}/`) && renderedLength > 0)
    .map(([id]) => id.slice(head.length + 1))
}

// Every zero app has a `HeadProvider` around it. What writes the head comes with `useHead`.
it('an app without useHead() does not carry the code that writes the head', async () => {
  const files = await headFilesOf(`import { HeadProvider } from '${head}/index'\nglobalThis.app = [HeadProvider]`)

  expect(files).toContain('provider.ts')
  expect(files).not.toContain('dom.ts')
})

it('useHead() brings it', async () => {
  expect(await headFilesOf(`import { useHead } from '${head}/index'\nglobalThis.app = [useHead]`)).toContain('dom.ts')
})
