/** The hint of `input-limits-hint.browser.test.ts`, once without a browser: happy-dom cuts a range when it is written. */
import { signal } from '@pyreon/reactivity'
import { expect, it } from 'vitest'
import { hintsOf } from './_input-limits-hint'

it('is quiet for a value that fits, and for one that the user has changed', async () => {
  expect(await hintsOf({ type: 'range', max: 200, value: 150 }).after()).toEqual(['150', 0])
  expect(await hintsOf({ type: 'range', value: 300, max: 100 }).after()).toEqual(['100', 0])
  const max = signal(100)
  const { field, after } = hintsOf({ type: 'range', value: 150, max: () => max() })
  await after()
  field.value = '20'
  expect(await after(() => max.set(200))).toEqual(['20', 0])
})

it('tells once what to do when the limits came after the value', async () => {
  const { after, warn } = hintsOf({ type: 'range', value: 150, max: 200 })
  expect(await after()).toEqual(['100', 1])
  expect(warn.mock.calls[0]?.[0]).toContain('shows 100 instead of 150')
  expect(await hintsOf({ type: 'range', value: 150, max: 200 }).after()).toEqual(['100', 0])
})
