/** The hint of `input-limits-hint.browser.test.ts` for a `defaultValue`. */
import { signal } from '@pyreon/reactivity'
import { expect, it } from 'vitest'
import { hintsOf } from './_input-limits-hint'

it('tells what to do for a defaultValue too, unless a value counts more', async () => {
  // The `value` fits, whichever of the two is written first.
  expect(await hintsOf({ defaultValue: 150, value: 90, type: 'range', max: 200 }).after()).toEqual(['90', 0])
  expect(await hintsOf({ value: 90, defaultValue: 150, type: 'range', max: 200 }).after()).toEqual(['90', 0])

  const max = signal(100)
  const moved = hintsOf({ type: 'range', max: () => max(), defaultValue: 150 })
  moved.field.value = '40'
  expect(await moved.after(() => max.set(200))).toEqual(['40', 0])

  const { after, warn } = hintsOf({ defaultValue: 150, type: 'range', max: () => max() })
  expect(await after()).toEqual(['100', 1])
  expect(warn.mock.calls[0]?.[0]).toContain('shows 100 instead of 150')
})
