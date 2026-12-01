/**
 * Manifest `since` versions (#4977): the release-time rewrite of the
 * `since: 'next'` sentinel (`scripts/manifest-since.ts`, run by
 * `version-packages`) and the gate that checks every `since` against the
 * release history (`scripts/check-manifest-since.ts`).
 *
 * The release-time path cannot run here for real (it needs a Version PR), so
 * the end-to-end case builds a fixture repo, applies what `changeset version`
 * does to it (changesets consumed, versions bumped, CHANGELOG headings
 * written) and runs the rewrite and the gate against that.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  checkManifestSince,
  type PackageSince,
  readRepoSinceInput,
} from '../../../../../scripts/check-manifest-since'
import type { LoadedManifest, PackageManifest } from '../../../manifest/src'
import {
  changelogVersions,
  countSinceSentinels,
  manifestPackageDirs,
  pendingChangesets,
  readReleaseHistory,
  rewriteManifests,
  rewriteSinceSentinel,
  stableBase,
} from '../../../../../scripts/manifest-since'

const REPO = resolve(__dirname, '../../../../..')

const temps: string[] = []

function tempDir(): string {
  // realpath: the module loader resolves `/var` → `/private/var` on macOS and would miss the file.
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'manifest-since-')))
  temps.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function write(root: string, rel: string, text: string): void {
  const file = join(root, rel)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
}

describe('rewriteSinceSentinel', () => {
  const SOURCE = `entry('a', 's', 'A.', 'a()', { since: 'next' }),
{ name: 'B', kind: 'type', since: "next", deprecated: { since: 'next' } },
{ name: 'old', since: '0.54.0' },
// The prose word 'next' and other keys are left alone: { label: 'next' }, { sinceWhen: 'next' }, since: 'nextGen'
`

  it('plain release: every sentinel becomes the version being cut, quotes kept', () => {
    const { text, count } = rewriteSinceSentinel(SOURCE, '0.56.0')
    expect(count).toBe(3)
    expect(text).toContain(`{ since: '0.56.0' }`)
    expect(text).toContain(`since: "0.56.0", deprecated: { since: '0.56.0' }`)
    expect(text).toContain(`{ name: 'old', since: '0.54.0' }`)
    expect(text).toContain(`{ label: 'next' }, { sinceWhen: 'next' }, since: 'nextGen'`)
  })

  it('pre-release mode: the sentinel becomes the STABLE version, not the candidate', () => {
    const { text, count } = rewriteSinceSentinel(SOURCE, '1.0.0-rc.2')
    expect(count).toBe(3)
    expect(text).toContain(`{ since: '1.0.0' }`)
    expect(text).not.toContain('rc.2')
  })

  it('is idempotent: a second pass finds nothing and changes nothing', () => {
    const once = rewriteSinceSentinel(SOURCE, '0.56.0').text
    const twice = rewriteSinceSentinel(once, '0.57.0')
    expect(twice.count).toBe(0)
    expect(twice.text).toBe(once)
  })

  it('no sentinel: the text comes back unchanged', () => {
    const plain = `{ name: 'a', since: '0.54.0' }\n`
    expect(rewriteSinceSentinel(plain, '0.56.0')).toEqual({ text: plain, count: 0 })
  })

  it('rejects a version that is not MAJOR.MINOR.PATCH', () => {
    expect(() => rewriteSinceSentinel(SOURCE, 'next')).toThrow(/\[Pyreon\]/)
  })
})

describe('release history helpers', () => {
  it('reads CHANGELOG headings, pre-releases included, as written', () => {
    expect(changelogVersions('# @pyreon/x\n\n## 1.0.0-rc.1\n\n### Minor\n\n## 0.55.0\n\n- 0.54.0 mentioned\n')).toEqual(['1.0.0-rc.1', '0.55.0'])
    expect(stableBase('1.0.0-rc.1')).toBe('1.0.0')
    expect(stableBase('0.55.0')).toBe('0.55.0')
  })

  it('pending changesets exclude README.md and the ones a pre-mode record lists as consumed', () => {
    const root = tempDir()
    write(root, '.changeset/README.md', 'x')
    write(root, '.changeset/config.json', '{}')
    write(root, '.changeset/a-fix.md', '---\n---\n')
    write(root, '.changeset/b-feat.md', '---\n---\n')
    expect(pendingChangesets(root)).toEqual(['a-fix', 'b-feat'])
    write(root, '.changeset/pre.json', JSON.stringify({ mode: 'pre', tag: 'rc', changesets: ['a-fix'] }))
    expect(pendingChangesets(root)).toEqual(['b-feat'])
  })
})

// ── the gate ─────────────────────────────────────────────────────────────

function pkg(values: Array<[string, string]>, overrides: Partial<PackageSince> = {}): PackageSince {
  return {
    name: '@pyreon/x',
    dir: 'packages/fundamentals/x',
    version: '0.55.0',
    values: values.map(([where, value]) => ({ where, value })),
    sentinelsInSource: values.some(([, v]) => v === 'next') ? 1 : 0,
    ...overrides,
  }
}

const HISTORY = {
  released: new Set(['0.52.0', '0.53.0', '0.54.0', '0.55.0']),
  perPackage: new Map([['packages/fundamentals/x', ['0.54.0', '0.55.0']]]),
}

describe('checkManifestSince', () => {
  it('accepts a release of the package, and next while a changeset is pending', () => {
    const findings = checkManifestSince({
      packages: [pkg([['api a', '0.54.0'], ['api b', '0.55.0'], ['api c', 'next'], ['manifest', '0.54.0']])],
      history: HISTORY,
      pending: ['some-change'],
    })
    expect(findings).toEqual([])
  })

  it('rejects a version that predates the package (a helper forcing the workspace version it was written at)', () => {
    const [finding, ...rest] = checkManifestSince({ packages: [pkg([['api a', '0.53.0']])], history: HISTORY, pending: [] })
    expect(rest).toEqual([])
    expect(finding).toContain(`@pyreon/x api a: since '0.53.0'`)
    expect(finding).toContain('predates @pyreon/x')
    expect(finding).toContain('0.54.0')
  })

  it('rejects a guessed upcoming version (0.55.1 / 0.56.0 while the package is at 0.55.0)', () => {
    const findings = checkManifestSince({ packages: [pkg([['api a', '0.55.1'], ['api b', '0.56.0']])], history: HISTORY, pending: ['c'] })
    expect(findings).toHaveLength(2)
    for (const f of findings) expect(f).toMatch(/newer than @pyreon\/x's version 0\.55\.0.*write 'next'/)
  })

  it('rejects a version inside the range that was never released', () => {
    const history = { released: new Set(['0.54.0', '0.56.0']), perPackage: new Map([['packages/fundamentals/x', ['0.54.0', '0.56.0']]]) }
    const findings = checkManifestSince({ packages: [pkg([['api a', '0.55.0']], { version: '0.56.0' })], history, pending: [] })
    expect(findings).toEqual([expect.stringContaining('no 0.55.0 release exists')])
  })

  it('a never-released package (no CHANGELOG) admits only next', () => {
    const findings = checkManifestSince({
      packages: [pkg([['api a', '0.55.0'], ['api b', 'next']], { dir: 'packages/fundamentals/new' })],
      history: HISTORY,
      pending: ['add-new'],
    })
    expect(findings).toEqual([expect.stringContaining('has never been released')])
  })

  it('Version PR: a next left after the changesets are consumed fails (the rewrite missed it)', () => {
    const findings = checkManifestSince({ packages: [pkg([['api c', 'next']])], history: HISTORY, pending: [] })
    expect(findings).toEqual([expect.stringContaining('no changeset is pending')])
  })

  it('a next that is not a literal in src/manifest*.ts fails (the rewrite cannot reach it)', () => {
    const findings = checkManifestSince({ packages: [pkg([['api c', 'next']], { sentinelsInSource: 0 })], history: HISTORY, pending: ['c'] })
    expect(findings).toEqual([expect.stringContaining('version-packages cannot rewrite it')])
  })

  it('pre-release mode: the stable version a candidate leads to is accepted, a pre-release since is not', () => {
    const history = {
      released: new Set(['0.55.0', '1.0.0']),
      perPackage: new Map([['packages/fundamentals/x', ['0.54.0', '0.55.0', '1.0.0']]]),
    }
    const ok = checkManifestSince({ packages: [pkg([['api a', '1.0.0']], { version: '1.0.0-rc.1' })], history, pending: [] })
    expect(ok).toEqual([])
    const bad = checkManifestSince({ packages: [pkg([['api a', '1.0.0-rc.1']], { version: '1.0.0-rc.1' })], history, pending: [] })
    expect(bad).toEqual([expect.stringContaining('not a stable MAJOR.MINOR.PATCH')])
  })
})

// ── end to end, on a fixture repo ────────────────────────────────────────

const MANIFEST = `export default {
  name: '@pyreon/x',
  tagline: 't',
  description: 'd',
  category: 'universal',
  api: [
    { name: 'shipped', kind: 'function', signature: 's', summary: 'S.', example: 'x', since: '0.54.0' },
    { name: 'fresh', kind: 'function', signature: 's', summary: 'S.', example: 'x', since: 'next' },
    { name: 'untracked', kind: 'function', signature: 's', summary: 'S.', example: 'x' },
  ],
  since: '0.54.0',
}
`

/**
 * The fixture's manifests, read as the object literal they are. The test
 * runner cannot import a module from outside the repo, so this stands in for
 * `findManifests` (which the real-repo case below exercises).
 */
async function loadFixture(root: string): Promise<LoadedManifest[]> {
  return manifestPackageDirs(root).map((dir) => {
    const path = join(dir, 'src', 'manifest.ts')
    const literal = readFileSync(path, 'utf8').replace(/^export default /, '')
    return { path, manifest: new Function(`return (${literal})`)() as PackageManifest }
  })
}

const fixtureInput = (root: string) => readRepoSinceInput(root, loadFixture)

function fixtureRepo(): string {
  const root = tempDir()
  write(root, 'package.json', JSON.stringify({ workspaces: ['packages/core/*', 'packages/fundamentals/*'] }))
  write(root, 'packages/core/core/package.json', JSON.stringify({ name: '@pyreon/core', version: '0.55.0' }))
  write(root, 'packages/core/core/CHANGELOG.md', '# @pyreon/core\n\n## 0.55.0\n\n## 0.54.0\n')
  write(root, 'packages/fundamentals/x/package.json', JSON.stringify({ name: '@pyreon/x', version: '0.55.0' }))
  write(root, 'packages/fundamentals/x/CHANGELOG.md', '# @pyreon/x\n\n## 0.55.0\n\n## 0.54.0\n')
  write(root, 'packages/fundamentals/x/src/manifest.ts', MANIFEST)
  // Only src/manifest*.ts is the rewrite's: a source file using the same words is untouched.
  write(root, 'packages/fundamentals/x/src/other.ts', `export const cursor = { since: 'next' }\n`)
  write(root, '.changeset/x-fresh.md', `---\n'@pyreon/x': minor\n---\n\nAdd fresh.\n`)

  return root
}

/** What `changeset version` does to the fixture: changesets consumed, versions and CHANGELOGs moved. */
function versionPackages(root: string, version: string): void {
  rmSync(join(root, '.changeset/x-fresh.md'))
  for (const dir of ['packages/core/core', 'packages/fundamentals/x']) {
    const pkgJson = JSON.parse(readFileSync(join(root, dir, 'package.json'), 'utf8')) as Record<string, unknown>
    writeFileSync(join(root, dir, 'package.json'), JSON.stringify({ ...pkgJson, version }))
    const log = readFileSync(join(root, dir, 'CHANGELOG.md'), 'utf8')
    writeFileSync(join(root, dir, 'CHANGELOG.md'), log.replace(/\n## /, `\n## ${version}\n\n## `))
  }
}

describe('Version PR, simulated on a fixture repo', () => {
  it('feature PR: next with its changeset passes; a guessed number fails', async () => {
    const root = fixtureRepo()
    expect(checkManifestSince(await fixtureInput(root))).toEqual([])

    const guessed = tempDir()
    cpSync(root, guessed, { recursive: true })
    const file = join(guessed, 'packages/fundamentals/x/src/manifest.ts')
    writeFileSync(file, readFileSync(file, 'utf8').replace(`'next'`, `'0.55.1'`))
    expect(checkManifestSince(await fixtureInput(guessed))).toEqual([expect.stringContaining(`since '0.55.1'`)])
  })

  it('plain release: without the rewrite the Version PR fails; with it, the real number lands and passes', async () => {
    const before = fixtureRepo()
    versionPackages(before, '0.56.0')
    expect(checkManifestSince(await fixtureInput(before))).toEqual([expect.stringContaining('no changeset is pending')])

      const after = tempDir()
    cpSync(before, after, { recursive: true })
    expect(rewriteManifests(after, '0.56.0')).toEqual([{ file: 'packages/fundamentals/x/src/manifest.ts', count: 1 }])
    expect(readFileSync(join(after, 'packages/fundamentals/x/src/manifest.ts'), 'utf8')).toContain(`name: 'fresh', kind: 'function', signature: 's', summary: 'S.', example: 'x', since: '0.56.0'`)
    expect(readFileSync(join(after, 'packages/fundamentals/x/src/other.ts'), 'utf8')).toContain(`since: 'next'`)
    expect(checkManifestSince(await fixtureInput(after))).toEqual([])
    // Idempotent: run again (as a re-run of the version job would), nothing changes.
    expect(rewriteManifests(after, '0.56.0')).toEqual([])
  })

  it('pre-release: an rc Version PR writes the stable 1.0.0, which the gate accepts at 1.0.0-rc.0', async () => {
    const root = fixtureRepo()
    versionPackages(root, '1.0.0-rc.0')
    expect(rewriteManifests(root, '1.0.0-rc.0')).toEqual([{ file: 'packages/fundamentals/x/src/manifest.ts', count: 1 }])
    const text = readFileSync(join(root, 'packages/fundamentals/x/src/manifest.ts'), 'utf8')
    expect(text).toContain(`example: 'x', since: '1.0.0' }`)
    expect(countSinceSentinels(text)).toBe(0)
    expect(readReleaseHistory(root).released.has('1.0.0')).toBe(true)
    expect(checkManifestSince(await fixtureInput(root))).toEqual([])
  })

  it('no sentinel anywhere: the rewrite is a no-op', () => {
    const root = fixtureRepo()
    const file = join(root, 'packages/fundamentals/x/src/manifest.ts')
    writeFileSync(file, readFileSync(file, 'utf8').replace(`'next'`, `'0.55.0'`))
    const before = readFileSync(file, 'utf8')
    expect(rewriteManifests(root, '0.56.0')).toEqual([])
    expect(readFileSync(file, 'utf8')).toBe(before)
  })
})

describe('the real repo', () => {
  it('every manifest since is a release of its package (or next with a pending changeset)', async () => {
    expect(checkManifestSince(await readRepoSinceInput(REPO))).toEqual([])
  })

  it('version-packages runs the rewrite after changeset version', () => {
    const scripts = (JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts
    const steps = (scripts['version-packages'] ?? '').split('&&').map((s) => s.trim())
    expect(steps[0]).toBe('changeset version')
    expect(steps).toContain('bun scripts/manifest-since.ts --rewrite')
  })
})
