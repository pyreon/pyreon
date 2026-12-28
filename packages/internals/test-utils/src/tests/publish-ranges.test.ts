/**
 * How a range between two of our packages is written into a published
 * manifest: always as the exact version (scripts/publish-ranges.ts).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { publishedManifest } from '../../../../../scripts/emulate-published-install'
import { publishedRange } from '../../../../../scripts/publish-ranges'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..')
const INSTALL_FIELDS = ['dependencies', 'peerDependencies', 'optionalDependencies'] as const

type Manifest = Parameters<typeof publishedManifest>[0]

const fixedGroup = new Set<string>(
  JSON.parse(readFileSync(join(ROOT, '.changeset', 'config.json'), 'utf8')).fixed[0],
)

/** The manifest of every folder in `packages/<group>/`, and of the compiler's platform packages. */
function allManifests(): Manifest[] {
  const packages = join(ROOT, 'packages')
  const groups = readdirSync(packages, { withFileTypes: true }).filter((entry) =>
    entry.isDirectory(),
  )
  const parents = [
    ...groups.map((group) => join(packages, group.name)),
    join(packages, 'core/compiler/npm'),
  ]

  return parents
    .flatMap((parent) => readdirSync(parent).map((name) => join(parent, name, 'package.json')))
    .filter((file) => existsSync(file))
    .map((file) => JSON.parse(readFileSync(file, 'utf8')) as Manifest)
}

interface Edge {
  from: string
  field: string
  to: string
  range: string
}

/** What an installer reads: each range on a package of ours, after the manifests are written for publishing. */
function publishedEdges(version: string): Edge[] {
  const manifests = allManifests()
  const versions = new Map(manifests.map((manifest) => [String(manifest['name']), version]))

  return manifests
    .filter((manifest) => manifest['private'] !== true)
    .map((manifest) => publishedManifest(manifest, versions))
    .flatMap((manifest) =>
      INSTALL_FIELDS.flatMap((field) =>
        Object.entries((manifest[field] ?? {}) as Record<string, string>)
          .filter(([to]) => to.startsWith('@pyreon/'))
          .map(([to, range]) => ({ from: String(manifest['name']), field, to, range })),
      ),
    )
}

describe('the manifests as they are published', () => {
  it.each(['0.60.1', '1.0.0', '1.0.0-rc.2'])(
    'name each other in the exact version (%s)',
    (version) => {
      const edges = publishedEdges(version)
      // Without these, an empty answer would say nothing.
      expect(new Set(edges.map((edge) => edge.from)).size).toBeGreaterThan(50)
      for (const field of INSTALL_FIELDS) {
        expect(
          edges.some((edge) => edge.field === field),
          field,
        ).toBe(true)
      }

      const loose = edges.filter((edge) => edge.range !== version)
      expect(loose.map(({ from, field, to, range }) => `${from} ${field} ${to} ${range}`)).toEqual(
        [],
      )
    },
  )

  it('name only packages that are published in the same version', () => {
    const published = allManifests().filter((manifest) => manifest['private'] !== true)
    const versions = new Map(
      published.map((manifest) => [String(manifest['name']), manifest['version']]),
    )
    // The fixed group keeps them on one version from release to release.
    expect([...versions.keys()].filter((name) => !fixedGroup.has(name))).toEqual([])

    const absent = publishedEdges('0.60.1').filter(
      ({ from, to }) => versions.get(to) !== versions.get(from),
    )
    expect(absent).toEqual([])
  })
})

describe('publishedRange', () => {
  it.each(['workspace:^', 'workspace:~', 'workspace:*', 'workspace:^0.59.0'])(
    '%s is the exact version',
    (range) => {
      expect(publishedRange(range, '0.60.1')).toBe('0.60.1')
    },
  )

  it('a range on a package from outside stays as written', () => {
    expect(publishedRange('^2.0.0', '0.60.1')).toBe('^2.0.0')
  })
})
