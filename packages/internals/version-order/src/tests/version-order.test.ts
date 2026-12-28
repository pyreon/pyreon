import { describe, expect, it } from 'vitest'
import { compareReleases, compareVersions, isVersion } from '../index'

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

  // Headings of a changelog and ranges of a project come in here too.
  it.each([
    ['1.0', '1.0.0', 0],
    ['1.0', '1.0.1', -1],
    ['2', '1.9.9', 1],
    ['1.x.0', '1.0.0', 0],
    ['abc.1', '0.1', 0],
    ['', '0.0.0', 0],
    ['1.0.0', 'abc.0.0', 1],
  ])('a part that is missing or no number is 0: %j and %j', (a, b, order) => {
    expect(compareVersions(a, b)).toBe(order)
  })

  it('compareReleases leaves the prerelease out', () => {
    expect(compareReleases('0.60.0-rc.1', '0.60.0')).toBe(0)
    expect(compareReleases('0.60.0-rc.1', '0.60.1-rc.1')).toBe(-1)
  })
})

describe('isVersion', () => {
  it.each(['0.60.0', '1.0.0-rc.1', '0.61.0-next-2+build.7'])('%s is one', (text) => expect(isVersion(text)).toBe(true))
  it.each(['', '0.60', '^0.60.0', 'v0.60.0', '0.60.0 ', '0.60.0;id', '0.60.0-', 'latest'])('%j is none', (text) => expect(isVersion(text)).toBe(false))
})
