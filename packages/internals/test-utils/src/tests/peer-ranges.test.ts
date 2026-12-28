import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(import.meta.dirname, '..', '..', '..', '..', '..')

// A bump of `oxc-parser` changed every dependency on it and left two optional peer ranges behind. No version fitted both,
// so npm put a copy of @pyreon/styler into each package that uses it, and the second copy throws when it loads. Bun
// installs one copy, so nothing in this repository could show it.

interface Manifest {
  name: string
  private?: boolean
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
}

type Version = [number, number, number]
type Span = { from: Version; below: Version }

const ANY: Span = { from: [0, 0, 0], below: [Infinity, 0, 0] }

const compare = (a: Version, b: Version): number => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
const later = (a: Version, b: Version): Version => (compare(a, b) >= 0 ? a : b)
const earlier = (a: Version, b: Version): Version => (compare(a, b) <= 0 ? a : b)
const both = (a: Span, b: Span): Span => ({ from: later(a.from, b.from), below: earlier(a.below, b.below) })

/** `^1.2.3`, `>=1.2.3`, `<2.0.0` or `1.2.3`: the forms our ranges have. Another form is an error, not a pass. */
function spanOf(comparator: string): Span {
  const [, sign, ...digits] = /^(\^|>=|<|)(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(comparator) ?? []
  if (sign === undefined) throw new Error(`[Pyreon] this test does not know the version range "${comparator}"`)
  const [major = 0, minor = 0, patch = 0] = digits.map((digit) => Number(digit ?? 0))
  const from: Version = [major, minor, patch]
  if (sign === '>=') return { ...ANY, from }
  if (sign === '<') return { ...ANY, below: from }
  if (sign === '^' && major > 0) return { from, below: [major + 1, 0, 0] }
  if (sign === '^' && minor > 0) return { from, below: [0, minor + 1, 0] }

  return { from, below: [major, minor, patch + 1] }
}

const spansOf = (range: string): Span[] =>
  range.split('||').map((part) => part.trim().split(/\s+/).map(spanOf).reduce(both, ANY))

/** Is there a version inside both ranges? Without one, npm installs two copies. */
const meet = (a: string, b: string): boolean =>
  spansOf(a).some((one) =>
    spansOf(b).some((other) => {
      const { from, below } = both(one, other)

      return compare(from, below) < 0
    }),
  )

function publishedManifests(): Manifest[] {
  const out: Manifest[] = []
  for (const group of readdirSync(join(ROOT, 'packages'))) {
    for (const name of readdirSync(join(ROOT, 'packages', group))) {
      const file = join(ROOT, 'packages', group, name, 'package.json')
      if (!existsSync(file)) continue
      const manifest = JSON.parse(readFileSync(file, 'utf8')) as Manifest
      if (manifest.private !== true) out.push(manifest)
    }
  }

  return out
}

/** Each outside peer that refuses what another published package installs, or what its own tests run with. */
function gaps(manifests: Manifest[]): string[] {
  const out: string[] = []
  for (const { name, peerDependencies = {}, devDependencies = {} } of manifests) {
    for (const [peer, range] of Object.entries(peerDependencies)) {
      if (peer.startsWith('@pyreon/')) continue
      const own = devDependencies[peer]
      if (own !== undefined && !meet(range, own)) out.push(`${name}: peer ${peer} ${range}, but its own tests use ${own}`)
      for (const other of manifests) {
        const used = other.dependencies?.[peer]
        if (used !== undefined && !meet(range, used)) out.push(`${name}: peer ${peer} ${range}, but ${other.name} installs ${used}`)
      }
    }
  }

  return out
}

describe('the peer ranges of published packages', () => {
  it('accept the versions that our packages install and test with', () => {
    expect(publishedManifests().length).toBeGreaterThan(50)
    expect(gaps(publishedManifests())).toEqual([])
  })

  it('a range left behind by a bump is named', () => {
    const found = gaps([
      { name: 'a', peerDependencies: { parser: '^0.152.0' }, devDependencies: { parser: '^0.159.0' } },
      { name: 'b', dependencies: { parser: '^0.159.0' } },
    ])
    expect(found).toEqual(['a: peer parser ^0.152.0, but its own tests use ^0.159.0', 'a: peer parser ^0.152.0, but b installs ^0.159.0'])
  })

  it.each([
    ['^1.2.3', '^1.9.0', true],
    ['^1.2.3', '^2.0.0', false],
    ['^1.2.3', '1.2.2', false],
    ['^0.152.0', '0.152.4', true],
    ['^0.152.0', '^0.159.0', false],
    ['^0.0.3', '^0.0.4', false],
    ['>=8.0.0', '^10.1.0', true],
    ['>=5.9.0', '>=5.0.0 <7.0.0', true],
    ['>=7.0.0', '>=5.0.0 <7.0.0', false],
    ['^0.33.0 || ^0.35.0', '^0.35.2', true],
    ['^0.33.0 || ^0.35.0', '^0.34.0', false],
  ])('%s and %s have a version in common: %s', (a, b, expected) => {
    expect(meet(a, b)).toBe(expected)
    expect(meet(b, a)).toBe(expected)
  })
})
