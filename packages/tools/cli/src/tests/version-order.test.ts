/** The commands take their order of versions from one place: which is the lowest, the highest, and behind the target. */
import { describe, expect, it } from 'vitest'
import { rangeStart } from '../range-start'
import { cleanVersion, lowestDeclared, resolveTarget } from '../upgrade'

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
