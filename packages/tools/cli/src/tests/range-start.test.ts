/** Where an upgrade starts from, for each way npm lets a version be written. */
import { describe, expect, it } from 'vitest'
import { rangeStart, satisfies } from '../range-start'

describe('rangeStart', () => {
  it.each([
    ['0.59.1', '0.59.1'],
    ['^0.59.1', '0.59.1'],
    ['~0.59.1', '0.59.1'],
    ['=0.59.1', '0.59.1'],
    ['v0.59.1', '0.59.1'],
    ['^0.59', '0.59.0'],
    ['~0.59', '0.59.0'],
    ['0.59', '0.59.0'],
    ['0.59.x', '0.59.0'],
    ['0.59.X', '0.59.0'],
    ['0.59.*', '0.59.0'],
    ['^0', '0.0.0'],
    ['0', '0.0.0'],
    ['0.x', '0.0.0'],
    ['0.x.x', '0.0.0'],
    ['>=0.59', '0.59.0'],
    ['>= 0.59.1', '0.59.1'],
    ['>=0.58 <0.61', '0.58.0'],
    ['<0.61.0 >=0.58.0', '0.58.0'],
    ['>=0.58.1<0.61', '0.58.1'],
    ['v0.x', '0.0.0'],
    ['0.58 - 0.60', '0.58.0'],
    ['^0.59.0 || ^0.58.2', '0.58.2'],
    ['^0.9 || ^0.10', '0.9.0'],
    [' ^0.59.1 ', '0.59.1'],
    ['^1.0.0-rc.1', '1.0.0-rc.1'],
    ['1.0.0 || 1.0.0-rc.1', '1.0.0-rc.1'],
    ['1.0.0+build.7', '1.0.0'],
  ])('%s starts at %s', (range, start) => {
    expect(rangeStart(range)).toBe(start)
  })

  it.each(['*', 'x', '', 'latest', 'next', 'canary-1', 'vnext', 'xyz', 'vX', '<0.61', '<=0.60.0', '^0.59 || *'])('%s: the installed version counts', (range) => {
    expect(rangeStart(range)).toBe('installed')
  })

  it.each(['workspace:*', 'workspace:^0.59.0', 'catalog:', 'file:../core', 'link:../core', 'npm:@pyreon/core@0.59.1', 'github:pyreon/core#v0.59.1', 'pyreon/core#v0.59.1', '../core-0.59.1', '0.59.1.2', '^0.59.1 nonsense!'])(
    '%s is no range of a version',
    (range) => {
      expect(rangeStart(range)).toBeNull()
    },
  )

  it('reads a very long one at once', () => {
    const started = performance.now()
    for (const range of ['1'.repeat(100_000), `1.${'0'.repeat(100_000)}x`, '>'.repeat(100_000), '>=1 '.repeat(20_000), ' '.repeat(100_000), `1${' '.repeat(100_000)}1`]) {
      rangeStart(range)
      satisfies('0.59.1', range)
    }
    expect(performance.now() - started).toBeLessThan(1_000)
  })
})

// Checked against npm's own `semver` on 400,000 random pairs when this was written.
describe('satisfies', () => {
  it.each([
    ['^0.59.1', '0.59.1 0.59.9', '0.59.0 0.60.0 0.60.0-rc.1 0.59.2-rc.1'],
    ['^1.2.3', '1.2.3 1.9.0', '1.2.2 2.0.0 2.0.0-rc.1'],
    ['^0.0.3', '0.0.3', '0.0.4'],
    ['~1.2.3', '1.2.9', '1.3.0'],
    ['~1', '1.9.9', '2.0.0'],
    ['0.59.1', '0.59.1 0.59.1+build', '0.59.2'],
    ['0.59', '0.59.0 0.59.7', '0.58.9 0.60.0'],
    ['0.59.x', '0.59.7', '0.60.0'],
    ['^0', '0.1.0 0.60.0', '1.0.0'],
    ['>0.59', '0.60.0', '0.59.9'],
    ['>0.59.1', '0.59.2', '0.59.1'],
    ['<=0.59', '0.59.9', '0.60.0'],
    ['<0.60', '0.59.9', '0.60.0 0.60.0-rc.1'],
    ['>= 0.58.0 <0.60.0', '0.58.0 0.59.9', '0.57.9 0.60.0'],
    ['0.58 - 0.60', '0.58.0 0.60.4', '0.57.9 0.61.0'],
    ['^0.58.0 || ^0.60.0', '0.58.1 0.60.1', '0.59.1'],
    ['^1.0.0-rc.2', '1.0.0-rc.2 1.0.0-rc.10 1.0.0', '1.0.0-rc.1 1.0.1-rc.1'],
    ['*', '0.59.1', '1.0.0-rc.1'],
    ['workspace:^', '', '0.59.1'],
  ])('%s takes %s, not %s', (range, inside, outside) => {
    for (const version of inside.split(' ').filter(Boolean)) expect(satisfies(version, range), version).toBe(true)
    for (const version of outside.split(' ')) expect(satisfies(version, range), version).toBe(false)
  })
})
