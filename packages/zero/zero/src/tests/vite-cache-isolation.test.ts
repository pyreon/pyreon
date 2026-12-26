/**
 * Every Vite dev server or build a zero test starts must use a `cacheDir` of
 * its own (`vite-test-cache.ts`): sharing the package's `node_modules/.vite`,
 * two of them running in parallel raced on the optimized-deps directory and
 * failed CI with `ENOTEMPTY … rmdir …/.vite/deps`. This scans every test file
 * and fixture script that imports `createServer` or `build` from `vite` and
 * fails on a call whose config object does not open with `cacheDir`.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const TESTS = dirname(fileURLToPath(import.meta.url))

function sources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && !entry.name.startsWith('.') && entry.name !== 'dist') sources(full, out)
    } else if (/\.[mc]?[jt]sx?$/.test(entry.name)) out.push(full)
  }

  return out
}

/** The Vite calls in `code` that do not set `cacheDir` (`createServer({` / `build({` with a local name from `vite`). */
export function uncachedViteCalls(code: string): string[] {
  const names = new Set<string>()
  // An import statement starts its line; source text inside a string does not.
  for (const m of code.matchAll(/^import\s*\{([^}]*)\}\s*from\s*['"]vite['"]/gm)) {
    for (const part of m[1]!.split(',')) {
      const name = part.trim()
      if (!name || name.startsWith('type ')) continue
      const local = name.split(/\s+as\s+/).pop()!.trim()
      if (/^(createServer|build)$/.test(name.split(/\s+as\s+/)[0]!.trim())) names.add(local)
    }
  }
  const missing: string[] = []
  for (const name of names) {
    // A call statement: the name at the start of its line, after an optional
    // assignment and `await` (a mention in a comment or a string is not one).
    const call = new RegExp(
      `^[ \\t]*(?:(?:const|let|var)\\s+\\w+\\s*=\\s*|\\w+\\s*=\\s*|return\\s+)?(?:await\\s+)?${name}\\(\\{([\\s\\S]{0,200})`,
      'gm',
    )
    for (const m of code.matchAll(call)) {
      if (!/^\s*cacheDir\s*:/.test(m[1]!)) missing.push(`${name}({${m[1]!.split('\n')[0]}`)
    }
  }

  return missing
}

describe('zero tests: every Vite dev server and build has its own cacheDir', () => {
  it('no test or fixture script calls Vite without cacheDir', () => {
    const offenders: string[] = []
    for (const file of sources(TESTS)) {
      if (file === fileURLToPath(import.meta.url)) continue
      const code = readFileSync(file, 'utf8')
      if (!/from\s*['"]vite['"]/.test(code)) continue
      for (const call of uncachedViteCalls(code)) offenders.push(`${relative(TESTS, file)}: ${call}`)
    }
    expect(offenders).toEqual([])
  })

  it('the detector sees a call without cacheDir, and accepts one with it (anti-false-pass)', () => {
    expect(uncachedViteCalls(`import { createServer } from 'vite'\nawait createServer({\n  root: x,\n})`)).toHaveLength(1)
    expect(uncachedViteCalls(`import { build as viteBuild } from 'vite'\nawait viteBuild({ root: x })`)).toHaveLength(1)
    expect(uncachedViteCalls(`import { createServer } from 'vite'\nawait createServer({\n  cacheDir: testCacheDir(),\n})`)).toEqual([])
    // Another `createServer`, in a file that has the import of Vite's in a string.
    expect(uncachedViteCalls(`import { createServer } from '../entry-server'\n  "import { createServer } from 'vite'"\ncreateServer({ routes })`)).toEqual([])
  })
})
