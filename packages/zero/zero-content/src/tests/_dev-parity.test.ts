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
// The hook as a method, property, shorthand or quoted key; never a member access. Comments stripped first.
const HOOK = /(?<![.\w$])['"`]?configure(?:Preview)?Server['"`]?(?![\w$])/g

function stripComments(source: string): string {
  // A small scanner: strings and template literals are kept (a glob like
  // '**/*.md' is not a comment opener), line and block comments are dropped.
  let out = ''
  let i = 0
  while (i < source.length) {
    const c = source[i]!
    const next = source[i + 1]
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1
      while (j < source.length && source[j] !== c) j += source[j] === '\\' ? 2 : 1
      out += source.slice(i, j + 1)
      i = j + 1
    } else if (c === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i++
    } else if (c === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2)
      i = end === -1 ? source.length : end + 2
    } else {
      out += c
      i++
    }
  }

  return out
}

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
      .filter((f) => (stripComments(readFileSync(f, 'utf-8')).match(HOOK)?.length ?? 0) > 0)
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
