/** Where an upgrade starts from, for each way npm lets a version be written. */
import { describe, expect, it } from 'vitest'
import { rangeStart } from '../range-start'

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

  it.each(['*', 'x', '', 'latest', 'next', 'canary-1', '<0.61', '<=0.60.0', '^0.59 || *'])('%s: the installed version counts', (range) => {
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
    for (const range of ['1'.repeat(100_000), `1.${'0'.repeat(100_000)}x`, '>'.repeat(100_000), '>=1 '.repeat(20_000), ' '.repeat(100_000)]) rangeStart(range)
    expect(performance.now() - started).toBeLessThan(1_000)
  })
})
