import { _bind, effect, setErrorHandler, signal } from '@pyreon/reactivity'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { expectCleanUpdate } from '../clean-update'

const told: unknown[] = []
const bridge = globalThis as { __pyreon_report_error__?: unknown }

beforeEach(() => {
  told.length = 0
  setErrorHandler((err) => told.push(err))
})

afterEach(() => {
  setErrorHandler((err) => console.error('[pyreon] Unhandled effect error:', err))
})

it('returns when every reader ran', () => {
  const s = signal(0)
  const seen: number[] = []
  effect(() => void seen.push(s()))
  expectCleanUpdate(() => s.set(1))
  expect(seen).toEqual([0, 1])
})

it.each([
  ['an effect', effect],
  ['a binding', _bind],
])('throws the error of %s, which the write does not', (_, read) => {
  const s = signal(0)
  const error = new Error('reader')
  read(() => {
    if (s() > 0) throw error
  })
  expect(() => s.set(1)).not.toThrow()
  expect(() => expectCleanUpdate(() => s.set(2))).toThrow(error)
  expect(told, 'the handler of the test is still told').toEqual([error, error])
})

it('throws what the update itself throws, and leaves the bridge as it was', () => {
  const before = bridge.__pyreon_report_error__
  expect(() =>
    expectCleanUpdate(() => {
      throw new Error('writer')
    }),
  ).toThrow('writer')
  expect(bridge.__pyreon_report_error__).toBe(before)
})
