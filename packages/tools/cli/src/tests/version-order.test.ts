/** One order for all version questions of the CLI: which one is the lowest, the highest, and behind the target. */
import { describe, expect, it } from 'vitest'
import { rangeStart } from '../range-start'
import { cleanVersion, lowestDeclared, resolveTarget } from '../upgrade'
import { compareReleases, compareVersions } from '../version-order'

describe('compareVersions', () => {
  // The first is the order in semver.org, 11.
  it.each([
    ['1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta', '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0'],
    ['0.9.0', '0.10.0-rc.2', '0.10.0-rc.10', '0.10.0', '0.10.1'],
    ['1.0.0-0', '1.0.0-1', '1.0.0-next-2', '1.0.0-next-3'],
  ])('%s, %s, %s, …', (...ordered) => {
    for (const [i, a] of ordered.entries()) {
      for (const [j, b] of ordered.entries()) expect(compareVersions(a, b), `${a} and ${b}`).toBe(Math.sign(i - j))
    }
  })

  it('what is behind a + does not count', () => {
    expect(compareVersions('1.0.0+build-2', '1.0.0+build-1')).toBe(0)
    expect(compareVersions('1.0.0-rc.1+build', '1.0.0-rc.1')).toBe(0)
  })

  it('compareReleases leaves the prerelease out', () => {
    expect(compareReleases('0.60.0-rc.1', '0.60.0')).toBe(0)
    expect(compareReleases('0.60.0-rc.1', '0.60.1-rc.1')).toBe(-1)
  })
})

describe('the commands use it', () => {
  it('the target of an upgrade is the last candidate', () => {
    expect(resolveTarget(['1.0.0-rc.9', '1.0.0-rc.10', '1.0.0-rc.2'])).toBe('1.0.0-rc.10')
  })

  it('an upgrade starts at the first one', () => {
    expect(lowestDeclared({ '@pyreon/core': '^1.0.0-rc.10', '@pyreon/zero': '^1.0.0-rc.9' })).toBe('1.0.0-rc.9')
    expect(rangeStart('1.0.0-rc.10 || 1.0.0-rc.2')).toBe('1.0.0-rc.2')
  })

  it('a prerelease with a dash of its own stays whole', () => {
    expect(cleanVersion('^0.61.0-next-20261124')).toBe('0.61.0-next-20261124')
    expect(resolveTarget(['0.61.0-next-20261123', '0.61.0-next-20261124'])).toBe('0.61.0-next-20261124')
  })
})
