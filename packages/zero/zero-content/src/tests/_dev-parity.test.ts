/**
 * @pyreon/zero's dev/production parity contract (#5086), for this package's
 * plugin: a `configureServer` hook runs only under `vite dev`, so the plugin
 * declares what production does instead (`Symbol.for('pyreon.zero.devParity')`,
 * see `@pyreon/zero`'s `dev-parity.ts`). Its dev hook serves
 * `/search-index*.json`; `closeBundle` writes the same files at build.
 *
 * The hook definitions are found by scanning the sources, so a second plugin
 * with a dev hook fails here until it declares itself too.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { Plugin } from 'vite'
import { describe, expect, it } from 'vitest'
import content from '../plugin'

const SRC = join(import.meta.dirname, '..')
const HOOK = /^\s*(?:async\s+)?configureServer\s*[(:]/gm

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) return name === 'tests' ? [] : sources(full)

    return /\.tsx?$/.test(name) && !name.endsWith('.d.ts') ? [full] : []
  })
}

describe('zero-content: dev-server hooks declare their production counterpart', () => {
  it('the only dev hook is the content plugin’s', () => {
    const found = sources(SRC)
      .filter((f) => (readFileSync(f, 'utf-8').match(HOOK)?.length ?? 0) > 0)
      .map((f) => relative(SRC, f))
    expect(found).toEqual(['plugin.ts'])
  })

  it('the content plugin declares closeBundle, and has it', () => {
    const plugin = content() as Plugin & Record<symbol, unknown>
    expect(plugin.configureServer).toBeDefined()
    expect(plugin[Symbol.for('pyreon.zero.devParity')]).toEqual({ build: 'closeBundle' })
    expect(plugin.closeBundle).toBeDefined()
  })
})
