/** The hint of `input-limits-hint.browser.test.ts` for a `max` that rises later, on its own. */
import { signal } from '@pyreon/reactivity'
import { expect, it } from 'vitest'
import { hintsOf } from './_input-limits-hint'

it('is quiet when the user moved the range, and speaks when a later max allows more of the value', async () => {
  const max = signal(100)
  const moved = hintsOf({ type: 'range', max: () => max(), value: 150 })
  expect(await moved.after()).toEqual(['100', 0])
  moved.field.value = '40'
  expect(await moved.after(() => max.set(200))).toEqual(['40', 0])

  max.set(100)
  const { after, warn } = hintsOf({ type: 'range', max: () => max(), value: 150 })
  expect(await after(() => max.set(90))).toEqual(['90', 0])
  expect(await after(() => max.set(120))).toEqual(['90', 1])
  expect(warn.mock.calls[0]?.[0]).toContain('shows 90 instead of 120')
  expect(await after(() => max.set(200))).toEqual(['90', 1])
})
