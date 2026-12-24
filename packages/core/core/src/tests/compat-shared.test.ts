import { describe, expect, it } from 'vitest'
import { shallowEqualProps } from '../compat-shared'

describe('shallowEqualProps', () => {
  it('equal for same-key same-value objects', () => {
    expect(shallowEqualProps({ a: 1, b: 'x' }, { a: 1, b: 'x' })).toBe(true)
  })

  it('not equal when a value differs', () => {
    expect(shallowEqualProps({ a: 1 }, { a: 2 })).toBe(false)
  })

  it('not equal when key counts differ', () => {
    expect(shallowEqualProps({ a: 1 }, { a: 1, b: 2 })).toBe(false)
  })

  it('uses Object.is semantics (NaN equal, ±0 distinct)', () => {
    expect(shallowEqualProps({ n: NaN }, { n: NaN })).toBe(true)
    expect(shallowEqualProps({ z: 0 }, { z: -0 })).toBe(false)
  })

  it('empty objects are equal', () => {
    expect(shallowEqualProps({}, {})).toBe(true)
  })
})
