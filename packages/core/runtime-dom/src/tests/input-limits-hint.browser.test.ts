/**
 * The development hint for a range whose module does not turn on
 * `trackInputLimits()`: one built with `h()`, or one whose `type` comes from a
 * spread. In Chromium. The hint is given once for a page, so each file proves
 * one way to get it: here the limits are written after the value in one step,
 * in `input-limits-hint-later` they change later, in `input-limits-hint-default`
 * the value is a `defaultValue`.
 */
import { signal } from '@pyreon/reactivity'
import { expect, it } from 'vitest'
import { hintsOf } from './_input-limits-hint'

it('is quiet for a value that the limits do not allow', async () => {
  expect(await hintsOf({ type: 'range', max: 200, value: 300 }).after()).toEqual(['200', 0])
  expect(await hintsOf({ type: 'range', value: 300, step: 5 }).after()).toEqual(['100', 0])
  expect(await hintsOf({ type: 'range', value: 1.4, min: 0 }).after()).toEqual(['1', 0])
})

it('is quiet for a value that fits, for one that is written again, and for another type', async () => {
  expect(await hintsOf({ type: 'range', max: 200, value: 150 }).after()).toEqual(['150', 0])
  const value = signal(150)
  expect(await hintsOf({ type: 'range', value: () => value(), max: 200 }).after(() => value.set(120))).toEqual(['120', 0])
  const type = signal('number')
  expect(await hintsOf({ value: 'a', type: () => type() }).after(() => type.set('text'))).toEqual(['', 0])
})

it('tells once what to do when the limits came after the value', async () => {
  const { after, warn } = hintsOf({ value: 150, type: 'range', max: 200 })
  expect(await after()).toEqual(['100', 1])
  expect(warn.mock.calls[0]?.[0]).toContain('shows 100 instead of 150')
  expect(warn.mock.calls[0]?.[0]).toContain('call trackInputLimits()')
  expect(await hintsOf({ value: 150, type: 'range', max: 200 }).after()).toEqual(['100', 0])
})
