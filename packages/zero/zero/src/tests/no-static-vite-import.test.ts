/**
 * #4926: no published entry of `@pyreon/zero` or `@pyreon/zero-content`
 * reaches a STATIC value import of `vite`.
 *
 * `vite` is a peer that apps keep in devDependencies, and a deployed SSR
 * server loads `@pyreon/zero/server` (and whatever else its routes import)
 * from a `--production` install: the scaffolded Dockerfiles run
 * `bun install --frozen-lockfile --production`. `public-env.ts` imported
 * `loadEnv` from `vite` at the top level, so the server's `lib/server.js`
 * did too and the server failed at boot with `Cannot find package 'vite'`.
 * Vite must be imported lazily (`await import('vite')`) inside the build-time
 * hook that needs it.
 *
 * `@pyreon/vite-plugin` counts as Vite: its entry imports `createFilter` from
 * `vite` at the top level, so a static value import of it carries Vite along.
 *
 * Static graph walk over SOURCE, from every `exports` entry's `bun` path,
 * following relative static imports and re-exports. Type-only imports are
 * erased and do not count; `import()` is lazy and does not count.
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSync } from 'oxc-parser'
import { describe, expect, it } from 'vitest'

const ZERO_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const PACKAGES = [ZERO_DIR, resolve(ZERO_DIR, '../zero-content')]

/** Bare specifiers whose static value import loads Vite. */
const VITE_SPECIFIERS = new Set(['vite', '@pyreon/vite-plugin'])

function packageOf(specifier: string): string {
  const parts = specifier.split('/')

  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] as string)
}

function resolveRelative(from: string, specifier: string): string | undefined {
  const base = resolve(dirname(from), specifier)
  const stem = base.replace(/\.(js|jsx|mjs)$/, '')
  const candidates = [
    base,
    `${stem}.ts`,
    `${stem}.tsx`,
    join(base, 'index.ts'),
    join(base, 'index.tsx'),
  ]

  return candidates.find((c) => existsSync(c) && /\.(ts|tsx|js|mjs)$/.test(c))
}

/** The VALUE (non-type) static import/re-export specifiers of one module. */
function valueSpecifiers(file: string, code: string): string[] {
  const { module } = parseSync(file, code)
  const out: string[] = []
  for (const imp of module.staticImports) {
    // `import 'x'` (no entries) is a value import; so is any non-type binding.
    if (imp.entries.length === 0 || imp.entries.some((e) => !e.isType)) {
      out.push(imp.moduleRequest.value)
    }
  }
  for (const exp of module.staticExports) {
    for (const e of exp.entries) {
      if (e.moduleRequest && !e.isType) out.push(e.moduleRequest.value)
    }
  }

  return out
}

/** `entry → … → module` paths that statically import Vite. */
export function staticVitePaths(entry: string): string[] {
  const offenders: string[] = []
  const seen = new Set<string>()
  const walk = (file: string, trail: string[]): void => {
    if (seen.has(file)) return
    seen.add(file)
    const here = [...trail, file.slice(ZERO_DIR.length - 'zero'.length)]
    for (const spec of valueSpecifiers(file, readFileSync(file, 'utf8'))) {
      if (spec.startsWith('.')) {
        const next = resolveRelative(file, spec)
        if (next) walk(next, here)
      } else if (VITE_SPECIFIERS.has(packageOf(spec))) {
        offenders.push(`${here.join(' → ')} imports '${spec}'`)
      }
    }
  }
  walk(entry, [])

  return offenders
}

function bunEntries(pkgDir: string): { name: string; subpath: string; file: string }[] {
  const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as {
    name: string
    exports: Record<string, string | { bun?: string }>
  }

  return Object.entries(pkg.exports).flatMap(([subpath, target]) => {
    const bun = typeof target === 'object' ? target.bun : undefined
    return bun && /\.(ts|tsx)$/.test(bun)
      ? [{ name: pkg.name, subpath, file: join(pkgDir, bun) }]
      : []
  })
}

describe('no published zero entry statically imports vite (#4926)', () => {
  const entries = PACKAGES.flatMap(bunEntries)

  it('walks the entries (not vacuous)', () => {
    expect(entries.map((e) => `${e.name}${e.subpath.slice(1)}`)).toContain('@pyreon/zero/server')
    expect(entries.length).toBeGreaterThan(10)
  })

  it('every entry is free of a static vite value import', () => {
    const offenders = entries.flatMap((e) =>
      staticVitePaths(e.file).map((p) => `${e.name}${e.subpath.slice(1)}: ${p}`),
    )
    expect(offenders, offenders.join('\n')).toEqual([])
  })

  it('the walk does catch a static vite import', () => {
    expect(valueSpecifiers('a.ts', "import { loadEnv } from 'vite'")).toEqual(['vite'])
    expect(valueSpecifiers('a.ts', "import type { Plugin } from 'vite'")).toEqual([])
    expect(valueSpecifiers('a.ts', "const v = await import('vite')")).toEqual([])
  })
})
