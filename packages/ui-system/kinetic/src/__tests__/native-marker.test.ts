import { isNativeCompat } from '@pyreon/core/compat'
import { expect, it } from 'vitest'
import { kinetic } from '../index'

it('a kinetic component is marked, also after a chained call', () => {
  expect(isNativeCompat(kinetic('div'))).toBe(true)
  expect(isNativeCompat(kinetic('div').enter({ opacity: 0 }).collapse())).toBe(true)
})
