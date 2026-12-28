// The package stability-tier gate (1.0 semver contract) — unit coverage for
// each policy function, plus the REAL-REPO invariant the gate exists to hold.
//
// Policy functions are called DIRECTLY (no subprocess fork — see
// .agents/rules/anti-patterns.md "Subprocess testing as a default"). The one
// exception is the real-repo smoke test at the bottom, which runs the gate
// script and asserts its exit status only.

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  COMPILER_ABI,
  DEPRECATED_ALLOWLIST,
  dependencyFailures,
  deprecatedFailures,
  findDeprecatedTags,
  isTestPath,
  listPrivatePackages,
  metaFailures,
  privatePackageFailures,
  readmeFailures,
  readStabilityField,
  readTextIfExists,
  renderStatusLine,
  type PublishedPackage,
  type StabilityField,
  internalImportPinFailures,
  internalTagFailures,
  isExactRange,
  underscoreExportFailures,
  writeStatusLine,
} from '../../../../../scripts/check-stability-tier'

const REPO = resolve(__dirname, '../../../../..')

const pkg = (name: string, extra: Partial<PublishedPackage['pkg']> = {}, dir = '/nowhere'): PublishedPackage => ({
  name,
  dir,
  pkg: { name, ...extra },
})

describe('readStabilityField', () => {
  it('rejects a package with no tier', () => {
    expect(readStabilityField(pkg('@pyreon/x'))).toMatch(/has no `"pyreon": \{ "stability"/)
  })

  it('rejects an experimental subpath that is not an export key', () => {
    const p = pkg('@pyreon/x', {
      exports: { '.': {}, './plain': {} },
      pyreon: { stability: 'stable', experimentalSubpaths: ['./plain', './nope'] },
    })
    expect(readStabilityField(p)).toMatch(/\.\/nope, which is not an export key/)
  })

  it('rejects experimentalSubpaths on an experimental package', () => {
    const p = pkg('@pyreon/x', { exports: { './a': {} }, pyreon: { stability: 'experimental', experimentalSubpaths: ['./a'] } })
    expect(readStabilityField(p)).toMatch(/only meaningful on a stable package/)
  })

  it('accepts a well-formed field', () => {
    const p = pkg('@pyreon/x', { exports: { './plain': {} }, pyreon: { stability: 'stable', experimentalSubpaths: ['./plain'] } })
    expect(readStabilityField(p)).toEqual({ stability: 'stable', experimentalSubpaths: ['./plain'] })
  })
})

describe('README status line', () => {
  const stable: StabilityField = { stability: 'stable', experimentalSubpaths: ['./plain'] }
  const readme = (status: string) => `# @pyreon/x\n\n${status}\n\nBody.\n`

  it('passes the generated line', () => {
    expect(readmeFailures('@pyreon/x', readme(renderStatusLine(stable)), stable)).toEqual([])
  })

  it('fails a missing line', () => {
    expect(readmeFailures('@pyreon/x', '# @pyreon/x\n\nBody.\n', stable)[0]).toMatch(/no status line/)
  })

  it('fails a line that disagrees with the tier', () => {
    const wrong = renderStatusLine({ stability: 'experimental' })
    expect(readmeFailures('@pyreon/x', readme(wrong), stable)[0]).toMatch(/disagrees with package.json/)
  })

  it('fails a second, older status claim in the head (the http / loom drift)', () => {
    const text = `# @pyreon/x\n\n${renderStatusLine(stable)}\n\n> **Private / pre-release.** Not published yet.\n`
    expect(readmeFailures('@pyreon/x', text, stable)[0]).toMatch(/second status claim/)
  })

  it('writes the line under the H1, and rewrites it in place', () => {
    const inserted = writeStatusLine('# @pyreon/x\n\nBody.\n', stable)
    expect(inserted).toBe(`# @pyreon/x\n\n${renderStatusLine(stable)}\n\nBody.\n`)
    const rewritten = writeStatusLine(inserted, { stability: 'experimental' })
    expect(rewritten).toBe(`# @pyreon/x\n\n${renderStatusLine({ stability: 'experimental' })}\n\nBody.\n`)
  })
})

describe('dependencyFailures', () => {
  let dir: string
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const setup = (files: Record<string, string>) => {
    dir = mkdtempSync(join(tmpdir(), 'stability-tier-'))
    for (const [rel, body] of Object.entries(files)) {
      mkdirSync(join(dir, rel, '..'), { recursive: true })
      writeFileSync(join(dir, rel), body)
    }
  }
  const fields = new Map<string, StabilityField>([
    ['@pyreon/stable', { stability: 'stable', experimentalSubpaths: ['./webview'] }],
    ['@pyreon/exp', { stability: 'experimental' }],
  ])
  const stablePkg = (extra: Partial<PublishedPackage['pkg']>) =>
    pkg('@pyreon/stable', { exports: { '.': { bun: './src/index.ts' }, './webview': { bun: './src/webview.ts' } }, ...extra }, dir)

  it('fails a required dependency imported from the stable surface', () => {
    setup({ 'src/index.ts': "import { x } from '@pyreon/exp'\n", 'src/webview.ts': '' })
    const out = dependencyFailures([stablePkg({ dependencies: { '@pyreon/exp': '^1' } })], fields, {})
    expect(out[0]).toMatch(/Imported outside the package's experimental subpaths by: src\/index\.ts/)
  })

  it('allows it when only an experimental subpath imports it', () => {
    setup({ 'src/index.ts': '', 'src/webview.ts': "import { WebView } from '@pyreon/exp'\n" })
    expect(dependencyFailures([stablePkg({ dependencies: { '@pyreon/exp': '^1' } })], fields, {})).toEqual([])
  })

  it('fails a required dependency nothing imports', () => {
    setup({ 'src/index.ts': '' })
    expect(dependencyFailures([stablePkg({ dependencies: { '@pyreon/exp': '^1' } })], fields, {})[0]).toMatch(
      /No source file imports it/,
    )
  })

  it('accepts an allowlisted violation, and fails a stale allowlist entry', () => {
    setup({ 'src/index.ts': '' })
    const p = stablePkg({ dependencies: { '@pyreon/exp': '^1' } })
    expect(dependencyFailures([p], fields, { '@pyreon/stable -> @pyreon/exp': 'native discovery' })).toEqual([])
    expect(dependencyFailures([stablePkg({})], fields, { '@pyreon/stable -> @pyreon/exp': 'native discovery' })[0]).toMatch(
      /no longer a violation/,
    )
  })

  it('treats a non-optional peer as required, an optional peer as fine', () => {
    setup({ 'src/index.ts': "import '@pyreon/exp'\n" })
    expect(dependencyFailures([stablePkg({ peerDependencies: { '@pyreon/exp': '^1' } })], fields, {})).toHaveLength(1)
    const optional = stablePkg({
      peerDependencies: { '@pyreon/exp': '^1' },
      peerDependenciesMeta: { '@pyreon/exp': { optional: true } },
    })
    expect(dependencyFailures([optional], fields, {})).toEqual([])
  })
})

describe('metaFailures', () => {
  const fields = new Map<string, StabilityField>([
    ['@pyreon/store', { stability: 'stable' }],
    ['@pyreon/document-primitives', { stability: 'experimental' }],
  ])

  it('passes explicit re-exports of stable packages', () => {
    expect(metaFailures("export { defineStore } from '@pyreon/store'\n", fields)).toEqual([])
  })

  it('fails a re-export of an experimental package', () => {
    expect(metaFailures("export { DocText } from '@pyreon/document-primitives'\n", fields)[0]).toMatch(/Experimental package/)
  })

  it('fails a `_` name and an `export *`', () => {
    expect(metaFailures("export { _reset } from '@pyreon/store'\n", fields)[0]).toMatch(/`_reset`/)
    expect(metaFailures("export * from '@pyreon/store'\n", fields)[0]).toMatch(/list names explicitly/)
  })
})

describe('@deprecated tags', () => {
  const src = [
    'export interface ForProps {',
    '  /** @deprecated Use `by`. */',
    '  key?: never',
    '}',
    '/**',
    ' * Old.',
    ' * @deprecated Use `newThing`.',
    ' */',
    'export function oldThing() {}',
    '/** Mentions `@deprecated` in prose only. */',
    'export const fine = 1',
    "const s = '@deprecated in a string'",
  ].join('\n')

  it('finds each tag with the symbol it annotates, members qualified by their owner', () => {
    const tags = findDeprecatedTags(src, '/r/src/a.ts', '@pyreon/x')
    expect(tags.map((t) => t.symbol)).toEqual(['ForProps.key', 'oldThing'])
    expect(tags[1]?.line).toBe(7)
  })

  const tags = findDeprecatedTags(src, '/r/src/a.ts', '@pyreon/x')

  it('fails a tag with no manifest removeIn and no allowlist entry', () => {
    const out = deprecatedFailures(tags, new Map(), {}, '/r')
    expect(out).toHaveLength(2)
    expect(out[1]).toMatch(/src\/a\.ts:7: `@deprecated` on @pyreon\/x#oldThing has no manifest entry/)
  })

  it('accepts a manifest entry with removeIn (combined names split) and an allowlisted tag', () => {
    const manifest = new Map([['@pyreon/x', [{ names: ['oldThing', 'olderThing'], removeIn: '2.0.0' }]]])
    expect(deprecatedFailures(tags, manifest, { '@pyreon/x#ForProps.key': 'type guard' }, '/r')).toEqual([])
  })

  it('fails a manifest entry without removeIn, and a stale allowlist entry', () => {
    const manifest = new Map([['@pyreon/x', [{ names: ['oldThing'], removeIn: undefined }]]])
    const out = deprecatedFailures(tags, manifest, { '@pyreon/x#ForProps.key': 'guard', '@pyreon/x#gone': 'stale' }, '/r')
    expect(out.some((f) => /#oldThing has no manifest entry/.test(f))).toBe(true)
    expect(out.some((f) => /\['@pyreon\/x#gone'\] matches no `@deprecated` tag/.test(f))).toBe(true)
  })

  it('gives every allowlist entry a reason', () => {
    for (const [key, reason] of Object.entries(DEPRECATED_ALLOWLIST)) {
      expect(reason.trim().length, key).toBeGreaterThan(20)
    }
  })
})

// The test-path filter used to be ONE regex, `(^|/)(tests?|…)/|\.(test|spec|bench)\.tsx?$`,
// whose `^`/`$` bind to only one alternative each (CodeQL js/regex/missing-regexp-anchor).
// It is two regexes now; these pin the intended split. Bisect-verified: with
// `TEST_SUFFIX` unanchored (`$` removed), the `.test.tsx.snap`-style spec fails.
describe('isTestPath', () => {
  it('matches test, fixture and bench directories at any depth', () => {
    for (const p of ['tests/a.ts', 'src/tests/a.ts', 'src/__tests__/a.ts', 'src/__fixtures__/a.ts', 'src/fixtures/a.ts', 'bench/a.ts', 'src/test/a.ts']) {
      expect(isTestPath(p), p).toBe(true)
    }
  })

  it('matches test, spec and bench suffixes only at the end', () => {
    for (const p of ['src/a.test.ts', 'src/a.spec.tsx', 'src/a.bench.mts', 'src/a.test.cts']) expect(isTestPath(p), p).toBe(true)
    for (const p of ['src/a.test.ts.bak', 'src/a.test.tsx.snap', 'src/a.spec.tsx.orig']) expect(isTestPath(p), p).toBe(false)
  })

  it('does not match source whose name merely contains a test word', () => {
    for (const p of ['src/testing.ts', 'src/latest/a.ts', 'src/contests.ts', 'src/a-tests.ts', 'src/benchmark.ts']) {
      expect(isTestPath(p), p).toBe(false)
    }
  })
})

// Replaces `existsSync` then `readFileSync` (CodeQL js/file-system-race). Bisect-verified:
// with the ENOENT check dropped (every error read as "missing"), the rethrow spec fails.
describe('readTextIfExists', () => {
  let dir: string | undefined
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true })
    dir = undefined
  })

  it('returns the text, undefined for a missing file, and rethrows other errors', () => {
    dir = mkdtempSync(join(tmpdir(), 'stability-read-'))
    writeFileSync(join(dir, 'a.md'), 'hello')
    expect(readTextIfExists(join(dir, 'a.md'))).toBe('hello')
    expect(readTextIfExists(join(dir, 'missing.md'))).toBeUndefined()
    // A directory is not ENOENT: the error must surface, not read as "missing".
    expect(() => readTextIfExists(dir as string)).toThrow()
  })
})

// Rule 7. An unpublished package (`"private": true`) is outside rules 1-2,
// so a tier left on it would drift unchecked. Bisect-verified: with the field and status line
// restored on a private package, the real-repo spec fails with both messages.
describe('private packages', () => {
  const field = renderStatusLine({ stability: 'experimental' })

  it('fails a tier field and a README status line on a private package', () => {
    const failures = privatePackageFailures(
      '@pyreon/p',
      { name: '@pyreon/p', private: true, pyreon: { stability: 'experimental' } },
      `# @pyreon/p\n\n${field}\n`,
    )
    expect(failures).toHaveLength(2)
    expect(failures[0]).toMatch(/private package declares `pyreon.stability`/)
    expect(failures[1]).toMatch(/README line 3 carries a tier status line/)
    expect(
      privatePackageFailures('@pyreon/p', { name: '@pyreon/p', private: true, pyreon: { experimentalSubpaths: ['./x'] } }, undefined),
    ).toHaveLength(1)
  })

  it('passes a private package with no tier, and keeps other pyreon fields', () => {
    expect(
      privatePackageFailures('@pyreon/p', { name: '@pyreon/p', private: true, pyreon: {} }, '# @pyreon/p\n\n> **Not published to npm.**\n'),
    ).toEqual([])
  })

  it('lists the private packages and none of the published ones', () => {
    const names = listPrivatePackages(REPO).map((p) => p.name)
    expect(names).toContain('@pyreon/test-utils')
    // Published since 0.54.0: it carries a tier and is checked by rules 1-2.
    expect(names).not.toContain('@pyreon/auth')
    expect(names).not.toContain('@pyreon/core')
  })
})

describe('underscoreExportFailures (rule 8)', () => {
  let dir: string
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const setup = (files: Record<string, string>) => {
    dir = mkdtempSync(join(tmpdir(), 'stability-underscore-'))
    for (const [rel, body] of Object.entries(files)) {
      mkdirSync(join(dir, rel, '..'), { recursive: true })
      writeFileSync(join(dir, rel), body)
    }
  }
  const exportsMap = {
    '.': { bun: './src/index.ts' },
    './sub': { bun: './src/sub.ts' },
    './internal': { bun: './src/internal.ts' },
  }

  it('fails a `_` name on a public entry, through `export *` and declarations', () => {
    setup({
      'src/index.ts': "export * from './a'\nexport function _direct() {}\nexport type { _T } from './a'\n",
      'src/a.ts': 'export const _viaStar = 1\nexport const fine = 2\nexport type _T = 1\n',
      'src/sub.ts': "export { _reset as _reset } from './a'\n",
      'src/internal.ts': "export { _hidden } from './a'\n",
    })
    const out = underscoreExportFailures([pkg('@pyreon/x', { exports: exportsMap }, dir)], {})
    expect(out.map((f) => f.split(' ').slice(0, 3).join(' '))).toEqual([
      '@pyreon/x exports `_viaStar`,',
      '@pyreon/x exports `_direct`,',
      '@pyreon/x/sub exports `_reset`,',
    ])
  })

  it('allows compiler ABI on the main entry and fails a stale ABI entry', () => {
    setup({ 'src/index.ts': 'export const _tpl = 1\n', 'src/sub.ts': '', 'src/internal.ts': '' })
    const p = pkg('@pyreon/x', { exports: exportsMap }, dir)
    expect(underscoreExportFailures([p], { '@pyreon/x': ['_tpl'] })).toEqual([])
    expect(underscoreExportFailures([p], { '@pyreon/x': ['_tpl', '_gone'] })[0]).toMatch(/`_gone`.*stale/)
  })
})

describe('internalTagFailures (rule 9)', () => {
  let dir: string
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const setup = (files: Record<string, string>) => {
    dir = mkdtempSync(join(tmpdir(), 'stability-internal-tag-'))
    for (const [rel, body] of Object.entries(files)) {
      mkdirSync(join(dir, rel, '..'), { recursive: true })
      writeFileSync(join(dir, rel), body)
    }
  }
  const exportsMap = { '.': { bun: './src/index.ts' }, './internal': { bun: './src/internal.ts' } }

  it('fails an @internal-tagged declaration reached through re-exports, imports and export *', () => {
    setup({
      'src/index.ts':
        "export { seam as renamed } from './a'\nexport * from './b'\nimport { local } from './c'\nexport { local }\nexport { fine } from './a'\n",
      'src/a.ts': '/** @internal */\nexport function seam() {}\n/** Public. Mentions internal in prose only. */\nexport const fine = 1\n',
      'src/b.ts': '/**\n * Test seam.\n * @internal\n */\nexport const viaStar = 1\n',
      'src/c.ts': '/** @internal */\nexport const local = 2\n',
      'src/internal.ts': "export { seam } from './a'\n",
    })
    const out = internalTagFailures([pkg('@pyreon/x', { exports: exportsMap }, dir)], {})
    expect(out.map((f) => f.split(' ').slice(0, 3).join(' '))).toEqual([
      '@pyreon/x exports `renamed`,',
      '@pyreon/x exports `viaStar`,',
      '@pyreon/x exports `local`,',
    ])
  })

  it('closes the alias, default and namespace bypasses (rules 8 and 9)', () => {
    setup({
      'src/index.ts': [
        "import { seam } from './a'",
        'const alias = seam',
        "import * as ns from './b'",
        "export { alias, ns }",
        "export { default as viaDefault } from './c'",
        "export * as star from './d'",
        '',
      ].join('\n'),
      'src/a.ts': '/** @internal */\nexport function seam() {}\n',
      'src/b.ts': 'export const _hidden = 1\n',
      'src/c.ts': '/** @internal */\nfunction impl() {}\nexport default impl\n',
      'src/d.ts': '/** @internal */\nexport const deep = 1\n',
      'src/internal.ts': '',
    })
    const p = pkg('@pyreon/x', { exports: exportsMap }, dir)
    expect(internalTagFailures([p], {}).map((f) => f.split(' ')[2])).toEqual(['`alias`,', '`viaDefault`,', '`star.deep`,'])
    expect(underscoreExportFailures([p], {}).map((f) => f.split(' ')[2])).toEqual(['`ns._hidden`,'])
  })

  it('exempts compiler ABI on the main entry', () => {
    setup({ 'src/index.ts': '/** @internal */\nexport function _tpl() {}\n', 'src/internal.ts': '' })
    const p = pkg('@pyreon/x', { exports: exportsMap }, dir)
    expect(internalTagFailures([p], { '@pyreon/x': ['_tpl'] })).toEqual([])
    expect(internalTagFailures([p], {})).toHaveLength(1)
  })
})

describe('internalImportPinFailures (rule 10)', () => {
  let dir: string
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const setup = (files: Record<string, string>) => {
    dir = mkdtempSync(join(tmpdir(), 'stability-pins-'))
    for (const [rel, body] of Object.entries(files)) {
      mkdirSync(join(dir, rel, '..'), { recursive: true })
      writeFileSync(join(dir, rel), body)
    }
  }

  it('fails a caret or missing edge to a package whose internals are imported; tests do not count', () => {
    setup({
      'src/index.ts': "import { _x } from '@pyreon/core/internal'\nimport { y } from '@pyreon/core/compat'\nimport { z } from '@pyreon/zz/internal-server'\n",
      'src/tests/a.test.ts': "import { _t } from '@pyreon/only-in-tests/internal'\n",
    })
    const caret = pkg('@pyreon/x', { peerDependencies: { '@pyreon/core': 'workspace:^' } }, dir)
    const out = internalImportPinFailures([caret])
    expect(out).toHaveLength(2)
    expect(out[0]).toMatch(/imports @pyreon\/core\/internal .* declares @pyreon\/core as "workspace:\^"/)
    expect(out[1]).toMatch(/does not declare @pyreon\/zz/)
  })

  it('accepts workspace:* and a bare exact version, and the package importing itself', () => {
    setup({ 'src/index.ts': "import { _x } from '@pyreon/core/internal'\nimport { _s } from '@pyreon/x/internal'\n" })
    expect(internalImportPinFailures([pkg('@pyreon/x', { dependencies: { '@pyreon/core': 'workspace:*' } }, dir)])).toEqual([])
    expect(internalImportPinFailures([pkg('@pyreon/x', { peerDependencies: { '@pyreon/core': '1.0.0' } }, dir)])).toEqual([])
    expect(isExactRange('^1.0.0')).toBe(false)
    expect(isExactRange('1.0.0-rc.2')).toBe(true)
  })
})

describe('real repo', () => {
  // The gate itself, run in a child process: every published package's public
  // entries go through the TypeScript parser, and in process that parse ran
  // under V8's coverage instrumenter for nothing, because the script is not in
  // this package's coverage include (`src/**`). In `Coverage (Full)` on a
  // loaded runner it took 50.5 s of this 60 s budget. The policy functions keep
  // their in-process fixture specs above; this is the smoke test, so it asserts
  // the exit status only, and stderr (the failure list) is the message.
  it('the policy page names the helpers of the compiler ABI, and no other', () => {
    const page = readFileSync(join(REPO, 'docs/src/content/docs/stability-and-direction.md'), 'utf8')
    const lines = page.split('\n').filter((line) => /^ {2}- `@pyreon\/[\w-]+`: `_/.test(line))
    const named = lines.map((line) => [line.split('`')[1], [...line.matchAll(/`(_\w+)`/g)].map((m) => m[1]).sort()])
    expect(Object.fromEntries(named)).toEqual(Object.fromEntries(Object.entries(COMPILER_ABI).map(([name, helpers]) => [name, [...helpers].sort()])))
  })

  it('holds every rule (the gate is green on this tree)', () => {
    // Killed inside the 60 s test budget, so a hang reports as one.
    const r = spawnSync('bun', [join(REPO, 'scripts/check-stability-tier.ts')], { cwd: REPO, encoding: 'utf8', timeout: 55_000 })
    expect(r.status, `signal=${r.signal ?? 'none'} error=${r.error?.message ?? 'none'}\n${r.stderr}`).toBe(0)
  }, 60_000)
})
