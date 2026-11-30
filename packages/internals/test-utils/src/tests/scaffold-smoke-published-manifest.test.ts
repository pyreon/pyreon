/**
 * The isolated scaffold-smoke cell installs this checkout's packages packed
 * AS PUBLISHED (#4892). It used to install `@pyreon/*` from npm, so it tested
 * the last publish instead of the PR and went red on every PR when vite 8.4
 * broke zero 0.54. A plain `bun pm pack` is not a stand-in: it keeps the `bun`
 * export condition and `src/`, which the release strips, and the packed zero
 * then compiled its source and failed on a private `@pyreon/ansi` import that
 * no install of the real tarball can reach.
 */
import { describe, expect, it } from 'vitest'
import { publishedManifest } from '../../../../../scripts/emulate-published-install'

const versions = new Map([
  ['@pyreon/core', '1.2.3'],
  ['@pyreon/sized-map', '1.2.3'],
])

const manifest = {
  name: '@pyreon/zero',
  version: '1.2.3',
  files: ['lib', 'src', '!src/tests'],
  exports: {
    '.': { bun: './src/index.ts', import: './lib/index.js', types: './lib/types/index.d.ts' },
  },
  dependencies: {
    '@pyreon/core': 'workspace:^',
    '@pyreon/sized-map': 'workspace:*',
    vite: '^8.4.0',
  },
  devDependencies: { '@pyreon/core': 'workspace:^' },
}

describe('publishedManifest — the manifest scripts/publish.ts ships', () => {
  it('strips the bun condition, so consumers resolve lib/', () => {
    const out = publishedManifest(manifest, versions) as {
      exports: Record<string, Record<string, string>>
    }
    expect(out.exports['.']).toEqual({ import: './lib/index.js', types: './lib/types/index.d.ts' })
  })

  it('drops src from files for a package that builds to lib/', () => {
    const out = publishedManifest(manifest, versions) as { files: string[] }
    expect(out.files).not.toContain('src')
  })

  it('resolves workspace ranges the way publish.ts does', () => {
    const out = publishedManifest(manifest, versions) as { dependencies: Record<string, string> }
    expect(out.dependencies).toEqual({
      '@pyreon/core': '^1.2.3',
      '@pyreon/sized-map': '1.2.3',
      vite: '^8.4.0',
    })
  })

  it('throws on a workspace range it cannot resolve', () => {
    expect(() =>
      publishedManifest({ ...manifest, dependencies: { '@pyreon/nope': 'workspace:^' } }, versions),
    ).toThrow(/no workspace version for @pyreon\/nope/)
  })

  it('leaves workspace ranges alone when no versions are given (installPublished)', () => {
    const out = publishedManifest(manifest) as { dependencies: Record<string, string> }
    expect(out.dependencies['@pyreon/core']).toBe('workspace:^')
  })
})
