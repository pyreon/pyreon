/**
 * Manifest `since` versions (#4977): the release-time rewrite of the
 * `since: 'next'` sentinel (`scripts/manifest-since.ts`, run by
 * `version-packages`), the first-published record and the bootstrap step
 * (`scripts/first-published.ts`, `publish.ts --only`), and the gate that
 * checks every `since` (`scripts/check-manifest-since.ts`).
 *
 * The release-time path cannot run here for real (it needs a Version PR), so
 * the end-to-end cases build a fixture repo, apply what `changeset version`
 * does to it (changesets consumed, versions bumped, CHANGELOG headings
 * written) and run the rewrite and the gate against that.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LoadedManifest, PackageManifest } from '../../../manifest/src'
import {
  checkManifestSince,
  type PackageSince,
  pickReleaseTag,
  readRepoSinceInput,
} from '../../../../../scripts/check-manifest-since'
import { firstPublishedFromTimes, readFirstPublished, recordBootstrap } from '../../../../../scripts/first-published'
import {
  changelogVersions,
  findSinceSentinels,
  manifestPackageDirs,
  pendingChangesets,
  regenerateDocs,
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
  const SOURCE = `const api = [
entry('a', 's', 'A.', 'a()', { since: 'next' }),
{ name: 'B', kind: 'type', since: "next", deprecated: { since: 'next' } },
{ name: 'old', since: '0.54.0' },
{ label: 'next', sinceWhen: 'next', 'since': 'next', since: 'nextGen' },
]
`

  it('plain release: every since sentinel becomes the version being cut, quotes kept', () => {
    const { text, count } = rewriteSinceSentinel(SOURCE, '0.56.0')
    expect(count).toBe(4)
    expect(text).toContain(`{ since: '0.56.0' }`)
    expect(text).toContain(`since: "0.56.0", deprecated: { since: '0.56.0' }`)
    expect(text).toContain(`{ name: 'old', since: '0.54.0' }`)
    expect(text).toContain(`{ label: 'next', sinceWhen: 'next', 'since': '0.56.0', since: 'nextGen' }`)
  })

  it('skips comments, example strings and template literals: only a parsed `since` property counts', () => {
    const source = `// A new API takes since: 'next'.
/* since: 'next' */
const e = { name: 'x', example: "entry({ since: 'next' })", longExample: \`({ since: 'next' })\`, since: 'next' }
`
    const { text, count } = rewriteSinceSentinel(source, '0.56.0')
    expect(count).toBe(1)
    expect(text).toBe(source.replace(`, since: 'next' }`, `, since: '0.56.0' }`))
  })

  it('offsets are right after non-ASCII text (UTF-16, as the source is sliced)', () => {
    const source = `const e = { summary: 'Résumé, ユーザー × 2 😀', since: 'next' }\n`
    expect(rewriteSinceSentinel(source, '0.56.0').text).toBe(source.replace(`'next'`, `'0.56.0'`))
  })

  it('pre-release mode: the sentinel becomes the STABLE version, not the candidate', () => {
    const { text, count } = rewriteSinceSentinel(SOURCE, '1.0.0-rc.2')
    expect(count).toBe(4)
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
    const plain = `const e = { name: 'a', since: '0.54.0' }\n`
    expect(rewriteSinceSentinel(plain, '0.56.0')).toEqual({ text: plain, count: 0 })
  })

  it('refuses a file that does not parse, and a version that is not MAJOR.MINOR.PATCH', () => {
    expect(() => findSinceSentinels(`const e = { since: 'next' `)).toThrow(/\[Pyreon\].*does not parse/)
    expect(() => rewriteSinceSentinel(SOURCE, 'next')).toThrow(/\[Pyreon\]/)
  })
})

describe('release history helpers', () => {
  it('reads CHANGELOG headings, pre-releases included, as written', () => {
    expect(changelogVersions('# @pyreon/x\n\n## 1.0.0-rc.1\n\n### Minor\n\n## 0.55.0\n\n- 0.54.0 mentioned\n')).toEqual(['1.0.0-rc.1', '0.55.0'])
    expect(stableBase('1.0.0-rc.1')).toBe('1.0.0')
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

  it('first published version from `npm view <pkg> time`: placeholders and snapshots are not releases', () => {
    const times = {
      created: '2026-11-23T16:09:42.636Z',
      modified: '2026-12-01T14:52:04.527Z',
      '0.0.0-stage': '2026-11-23T16:09:42.636Z',
      '0.15.1-alpha-20260514': '2026-11-23T16:10:00.000Z',
      '0.54.0': '2026-11-24T06:31:04.828Z',
      '0.53.0': '2026-11-23T16:10:59.117Z',
    }
    expect(firstPublishedFromTimes(times)).toBe('0.53.0')
    expect(firstPublishedFromTimes({ created: 'x', '1.0.0-rc.0': 'y', '1.0.0-rc.1': 'z' })).toBe('1.0.0')
    expect(firstPublishedFromTimes({ created: 'x', '0.0.0-stage': 'y' })).toBeNull()
  })

  it('picks the last release tag at or below the version (a Version PR is not tagged yet)', () => {
    const tags = ['v0.53.0', 'v0.54.0', 'v0.55.0', 'v1.0.0-rc.0', '@pyreon/x@0.56.0', 'v0.9.0']
    expect(pickReleaseTag(tags, '0.55.0')).toBe('v0.55.0')
    expect(pickReleaseTag(tags, '0.56.0')).toBe('v0.55.0')
    expect(pickReleaseTag(tags, '0.52.0')).toBe('v0.9.0')
    expect(pickReleaseTag([], '0.55.0')).toBeNull()
  })

  it('gen-docs failing after the rewrite warns and does not fail the version step', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(regenerateDocs('/nowhere', () => 1)).toBe(false)
    expect(regenerateDocs('/nowhere', () => {
      throw new Error('spawn failed')
    })).toBe(false)
    expect(regenerateDocs('/nowhere', () => 0)).toBe(true)
    expect(warn).toHaveBeenCalledTimes(2)
    expect(String(warn.mock.calls[0]?.[0])).toContain('Docs Sync')
    warn.mockRestore()
  })
})

// ── the gate ─────────────────────────────────────────────────────────────

function pkg(values: Array<[string, string]>, overrides: Partial<PackageSince> = {}): PackageSince {
  return {
    name: '@pyreon/x',
    dir: 'packages/fundamentals/x',
    version: '0.55.0',
    values: values.map(([where, value]) => {
      const [kind, entry] = where.split(' ') as ['api' | 'deprecated' | 'manifest', string | undefined]
      return { where, value, kind, ...(entry ? { entry } : {}) }
    }),
    // Bootstrapped at 0.53.0 by hand, so the CHANGELOG starts one release later (as @pyreon/time did).
    changelog: ['0.54.0', '0.55.0'],
    firstPublished: '0.53.0',
    unreachedNext: [],
    releasedNames: new Set(['shipped']),
    ...overrides,
  }
}

describe('checkManifestSince', () => {
  it('accepts the bootstrap version, CHANGELOG versions, and next while a changeset is pending', () => {
    const findings = checkManifestSince({
      packages: [pkg([['api a', '0.53.0'], ['api b', '0.55.0'], ['api c', 'next'], ['deprecated shipped', 'next'], ['manifest', '0.53.0']])],
      pending: ['some-change'],
    })
    expect(findings).toEqual([])
  })

  it('rejects a version before the first PUBLISHED version (npm), not before the first CHANGELOG heading', () => {
    const findings = checkManifestSince({ packages: [pkg([['api a', '0.52.0']])], pending: [] })
    expect(findings).toEqual([expect.stringContaining("predates @pyreon/x's first published version, 0.53.0")])
  })

  it('rejects a guessed upcoming version (0.55.1 / 0.56.0 while the package is at 0.55.0)', () => {
    const findings = checkManifestSince({ packages: [pkg([['api a', '0.55.1'], ['api b', '0.56.0']])], pending: ['c'] })
    expect(findings).toHaveLength(2)
    for (const f of findings) expect(f).toMatch(/newer than @pyreon\/x's version 0\.55\.0.*write 'next'/)
  })

  it('rejects a version inside the range the package was never published at', () => {
    const findings = checkManifestSince({
      packages: [pkg([['api a', '0.55.0']], { version: '0.56.0', changelog: ['0.54.0', '0.56.0'] })],
      pending: [],
    })
    expect(findings).toEqual([expect.stringContaining('was never published at 0.55.0')])
  })

  it('a package with a CHANGELOG but no first-published record fails: its floor is unknown', () => {
    const findings = checkManifestSince({ packages: [pkg([['api a', '0.54.0']], { firstPublished: null })], pending: [] })
    expect(findings).toEqual([expect.stringContaining('no entry in scripts/first-published.json')])
  })

  it('a bootstrapped package with no Version PR yet: the record alone is its history', () => {
    const findings = checkManifestSince({
      packages: [pkg([['api a', '0.55.0'], ['api b', 'next']], { changelog: [], firstPublished: '0.55.0' })],
      pending: ['c'],
    })
    expect(findings).toEqual([])
  })

  it('a never-published package (no CHANGELOG, no record) admits only next', () => {
    const findings = checkManifestSince({
      packages: [pkg([['api a', '0.55.0'], ['api b', 'next']], { changelog: [], firstPublished: null })],
      pending: ['add-new'],
    })
    expect(findings).toEqual([expect.stringContaining('has never been published')])
  })

  it('Version PR: a next left after the changesets are consumed fails (the rewrite missed it)', () => {
    const findings = checkManifestSince({ packages: [pkg([['api c', 'next']])], pending: [] })
    expect(findings).toEqual([expect.stringContaining('no changeset is pending')])
  })

  it('a next the rewrite does not reach fails for THAT entry, even when the package has other literals', () => {
    const findings = checkManifestSince({
      packages: [pkg([['api literal', 'next'], ['api fromHelper', 'next']], { unreachedNext: ['api fromHelper'] })],
      pending: ['c'],
    })
    expect(findings).toEqual([expect.stringMatching(/^@pyreon\/x api fromHelper: .*does not reach this value/)])
  })

  it('next on an API that already shipped fails; unknown release history skips the check', () => {
    const findings = checkManifestSince({ packages: [pkg([['api shipped', 'next']])], pending: ['c'] })
    expect(findings).toEqual([expect.stringContaining('shipped already shipped')])
    expect(checkManifestSince({ packages: [pkg([['api shipped', 'next']], { releasedNames: null })], pending: ['c'] })).toEqual([])
  })

  it('pre-release mode: the stable version a candidate leads to is accepted, a pre-release since is not', () => {
    const rc = { version: '1.0.0-rc.1', changelog: ['0.54.0', '0.55.0', '1.0.0'] }
    expect(checkManifestSince({ packages: [pkg([['api a', '1.0.0']], rc)], pending: [] })).toEqual([])
    expect(checkManifestSince({ packages: [pkg([['api a', '1.0.0-rc.1']], rc)], pending: [] })).toEqual([
      expect.stringContaining('not a stable MAJOR.MINOR.PATCH'),
    ])
  })
})

// ── end to end, on a fixture repo ────────────────────────────────────────

const MANIFEST = `export default {
  name: '@pyreon/x',
  tagline: 't',
  description: 'd',
  category: 'universal',
  api: [
    { name: 'shipped', kind: 'function', signature: 's', summary: 'S.', example: 'x', since: '0.53.0' },
    { name: 'fresh', kind: 'function', signature: 's', summary: 'S.', example: 'x', since: 'next' },
    { name: 'untracked', kind: 'function', signature: 's', summary: 'S.', example: 'x' },
  ],
  since: '0.53.0',
}
`

/**
 * The fixture's manifests, evaluated from their text. The test runner cannot
 * import a module from outside the repo, so this stands in for
 * `findManifests` (which the real-repo case below exercises).
 */
async function loadFixture(root: string): Promise<LoadedManifest[]> {
  return manifestPackageDirs(root).map((dir) => {
    const path = join(dir, 'src', 'manifest.ts')
    const body = readFileSync(path, 'utf8').replace(/^export default /m, 'return ')
    return { path, manifest: new Function(body)() as PackageManifest }
  })
}

const fixtureInput = (root: string, released: Set<string> | null = new Set(['shipped'])) =>
  readRepoSinceInput(root, { load: loadFixture, releasedNames: async () => released })

function fixtureRepo(manifest = MANIFEST): string {
  const root = tempDir()
  write(root, 'package.json', JSON.stringify({ workspaces: ['packages/core/*', 'packages/fundamentals/*'] }))
  write(root, 'packages/core/core/package.json', JSON.stringify({ name: '@pyreon/core', version: '0.55.0' }))
  write(root, 'packages/core/core/CHANGELOG.md', '# @pyreon/core\n\n## 0.55.0\n\n## 0.54.0\n')
  write(root, 'packages/fundamentals/x/package.json', JSON.stringify({ name: '@pyreon/x', version: '0.55.0' }))
  write(root, 'packages/fundamentals/x/CHANGELOG.md', '# @pyreon/x\n\n## 0.55.0\n\n## 0.54.0\n')
  write(root, 'packages/fundamentals/x/src/manifest.ts', manifest)
  // Only src/manifest*.ts is the rewrite's: a source file using the same words is untouched.
  write(root, 'packages/fundamentals/x/src/other.ts', `export const cursor = { since: 'next' }\n`)
  write(root, 'scripts/first-published.json', JSON.stringify({ packages: { '@pyreon/core': '0.1.0', '@pyreon/x': '0.53.0' } }))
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

    const guessed = fixtureRepo(MANIFEST.replace(`'next'`, `'0.55.1'`))
    expect(checkManifestSince(await fixtureInput(guessed))).toEqual([expect.stringContaining(`since '0.55.1'`)])
  })

  it('a helper-made next is caught per entry, although the same manifest has a literal one', async () => {
    const withHelper = `const helper = (name, since = 'next') => ({ name, kind: 'function', signature: 's', summary: 'S.', example: 'x', since })
${MANIFEST.replace(`    { name: 'untracked', kind: 'function', signature: 's', summary: 'S.', example: 'x' },`, `    helper('viaHelper'),`)}`
    const root = fixtureRepo(withHelper)
    expect(checkManifestSince(await fixtureInput(root))).toEqual([expect.stringMatching(/^@pyreon\/x api viaHelper: .*does not reach this value/)])
  })

  it('plain release: without the rewrite the Version PR fails; with it, the real number lands and passes', async () => {
    const before = fixtureRepo()
    versionPackages(before, '0.56.0')
    expect(checkManifestSince(await fixtureInput(before))).toEqual([expect.stringContaining('no changeset is pending')])

    const after = tempDir()
    cpSync(before, after, { recursive: true })
    expect(rewriteManifests(after, '0.56.0')).toEqual([{ file: 'packages/fundamentals/x/src/manifest.ts', count: 1 }])
    expect(readFileSync(join(after, 'packages/fundamentals/x/src/manifest.ts'), 'utf8')).toContain(`example: 'x', since: '0.56.0' }`)
    expect(readFileSync(join(after, 'packages/fundamentals/x/src/other.ts'), 'utf8')).toContain(`since: 'next'`)
    expect(checkManifestSince(await fixtureInput(after))).toEqual([])
    // Idempotent: run again (as a re-run of the version job would), nothing changes.
    expect(rewriteManifests(after, '0.56.0')).toEqual([])
  })

  it('pre-release: an rc Version PR writes the stable 1.0.0, which the gate accepts at 1.0.0-rc.0', async () => {
    const root = fixtureRepo()
    versionPackages(root, '1.0.0-rc.0')
    expect(rewriteManifests(root, '1.0.0-rc.0')).toEqual([{ file: 'packages/fundamentals/x/src/manifest.ts', count: 1 }])
    expect(readFileSync(join(root, 'packages/fundamentals/x/src/manifest.ts'), 'utf8')).toContain(`example: 'x', since: '1.0.0' }`)
    expect(checkManifestSince(await fixtureInput(root))).toEqual([])
  })

  it('no sentinel anywhere: the rewrite is a no-op', () => {
    const root = fixtureRepo(MANIFEST.replace(`'next'`, `'0.55.0'`))
    const file = join(root, 'packages/fundamentals/x/src/manifest.ts')
    const before = readFileSync(file, 'utf8')
    expect(rewriteManifests(root, '0.56.0')).toEqual([])
    expect(readFileSync(file, 'utf8')).toBe(before)
  })

  it('bootstrap (publish.ts --only): records the first version and resolves next to it, once', async () => {
    const root = fixtureRepo()
    write(root, 'scripts/first-published.json', JSON.stringify({ packages: { '@pyreon/core': '0.1.0' } }))
    rmSync(join(root, 'packages/fundamentals/x/CHANGELOG.md'))
    const pkgDir = join(root, 'packages/fundamentals/x')
    expect(recordBootstrap(root, '@pyreon/x', '0.55.0', pkgDir)).toEqual({
      recorded: '0.55.0',
      rewritten: [{ file: 'packages/fundamentals/x/src/manifest.ts', count: 1 }],
    })
    expect(readFirstPublished(root)['@pyreon/x']).toBe('0.55.0')
    expect(readFileSync(join(pkgDir, 'src/manifest.ts'), 'utf8')).toContain(`example: 'x', since: '0.55.0' }`)
    // Not a first publish any more: a later `--only` run changes nothing.
    write(root, 'packages/fundamentals/x/src/manifest.ts', MANIFEST)
    expect(recordBootstrap(root, '@pyreon/x', '0.56.0', pkgDir)).toEqual({ recorded: null, rewritten: [] })
    expect(readFirstPublished(root)['@pyreon/x']).toBe('0.55.0')
  })
})

describe('the real repo', () => {
  it('every manifest since is a version its package was published at (or next with a pending changeset)', async () => {
    expect(checkManifestSince(await readRepoSinceInput(REPO))).toEqual([])
  })

  it('every package with a manifest that has a CHANGELOG has a first-published record', () => {
    const record = readFirstPublished(REPO)
    for (const dir of manifestPackageDirs(REPO)) {
      const { name } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name: string }
      let hasChangelog = true
      try {
        readFileSync(join(dir, 'CHANGELOG.md'))
      } catch {
        hasChangelog = false
      }
      if (hasChangelog) expect(record[name], name).toMatch(/^\d+\.\d+\.\d+$/)
    }
  })

  it('version-packages runs the rewrite after changeset version', () => {
    const scripts = (JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts
    const steps = (scripts['version-packages'] ?? '').split('&&').map((s) => s.trim())
    expect(steps[0]).toBe('changeset version')
    expect(steps).toContain('bun scripts/manifest-since.ts --rewrite')
  })

  it('the bootstrap (publish.ts --only) records the first version', () => {
    const publish = readFileSync(join(REPO, 'scripts/publish.ts'), 'utf8')
    expect(publish).toMatch(/if \(only && !dryRun\) await recordFirstPublish\(/)
    expect(publish).toMatch(/async function recordFirstPublish[\s\S]*?recordBootstrap\(/)
  })
})
