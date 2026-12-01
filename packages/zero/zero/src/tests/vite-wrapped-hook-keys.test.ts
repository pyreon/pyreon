/**
 * `WRAPPED_HOOK_KEYS` is a hand copy of the plugin keys Vite wraps per
 * environment (`ROLLUP_HOOKS` in vite's `node.js` chunk). Vite does not export
 * that list, so this test reads it from the installed Vite's built source.
 *
 * Why it matters: the SSR/SSG sub-build copies a hook object another Vite copy
 * wrapped only under these keys (#4926). If a later Vite wraps a key the copy
 * does not list, that hook is forwarded as is and an app with two Vite copies
 * fails again with `Cannot redefine property: filter`.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

import { WRAPPED_HOOK_KEYS } from '../ssr-build-shared'

function viteRollupHooks(): string[] {
  const require = createRequire(import.meta.url)
  const chunks = join(dirname(require.resolve('vite/package.json')), 'dist', 'node', 'chunks')

  for (const name of readdirSync(chunks)) {
    if (!name.endsWith('.js')) continue

    const match = /const ROLLUP_HOOKS = \[([^\]]*)\]/.exec(readFileSync(join(chunks, name), 'utf8'))
    if (match) return [...(match[1] as string).matchAll(/"([^"]+)"/g)].map((m) => m[1] as string)
  }

  throw new Error(
    '[Pyreon] vite no longer declares ROLLUP_HOOKS in dist/node/chunks. Find the keys wrapEnvironmentPlugin passes to wrapHookObject and update this test and WRAPPED_HOOK_KEYS.',
  )
}

describe('WRAPPED_HOOK_KEYS', () => {
  it('lists exactly the plugin keys the installed vite wraps', () => {
    const fromVite = viteRollupHooks()

    expect(fromVite.length).toBeGreaterThan(10)
    expect([...WRAPPED_HOOK_KEYS].sort()).toEqual([...fromVite].sort())
  })
})
