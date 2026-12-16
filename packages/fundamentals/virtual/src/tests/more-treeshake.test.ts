// @vitest-environment node
/**
 * The `more` loader — TREE-SHAKE lock (LIB-level).
 *
 * The loader (its policy, signals and effect) is reached only through `loadMore()`, the value an app passes as
 * `more`. `useVirtualizer` / `useWindowVirtualizer` import nothing of it, so a list that never pages does not carry
 * it. This spec bundles the BUILT lib (`lib/`; CI test cells run post-bootstrap, locally run
 * `bun scripts/bootstrap.ts` or the package build first): a hooks-only entry must not contain `fetchNextPage`
 * (a property name, which minification keeps), and an entry that calls `loadMore` must (the positive control, so a
 * renamed member cannot pass the first check vacuously).
 *
 * BISECT: in `reactive-virtualizer.ts`, import `loadMore` from `./more` and attach `(user.more ?? loadMore(...))`
 * → rebuild the lib → the first test fails with the marker present; restore + rebuild → passes.
 */
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { describe, expect, it } from 'vitest'

const HERE = dirname(fileURLToPath(import.meta.url))
const LIB = resolve(HERE, '../../lib/index.js')

async function bundle(entry: string): Promise<string> {
  const result = await build({
    stdin: { contents: entry, resolveDir: resolve(HERE, '../..'), loader: 'ts' },
    bundle: true,
    minify: true,
    treeShaking: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    external: ['@pyreon/*', '@tanstack/*'],
    define: { 'process.env.NODE_ENV': '"production"' },
  })

  return result.outputFiles[0]!.text
}

const MARKER = 'fetchNextPage'

describe('the more loader stays out of bundles that do not page', () => {
  it('lib/ is present (a skipped suite must never masquerade as coverage)', () => {
    expect(existsSync(LIB)).toBe(true)
  })

  it('a useVirtualizer + useWindowVirtualizer bundle carries no loader', async () => {
    const code = await bundle(
      `import { useVirtualizer, useWindowVirtualizer } from ${JSON.stringify(LIB)}\nexport const r = [useVirtualizer, useWindowVirtualizer]`,
    )
    expect(code.includes(MARKER)).toBe(false)
  })

  it('positive control: loadMore brings it in', async () => {
    const code = await bundle(
      `import { loadMore, useVirtualizer } from ${JSON.stringify(LIB)}\nexport const r = [useVirtualizer, loadMore]`,
    )
    expect(code.includes(MARKER)).toBe(true)
  })
})
