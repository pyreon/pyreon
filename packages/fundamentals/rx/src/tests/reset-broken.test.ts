/** `resetScope('user')` and a signal made from another one: while its source throws it hands out the old value, so the reset fails. */
import { type Computed, resetScope, setErrorHandler, signal } from '@pyreon/reactivity'
import { _resetState } from '@pyreon/reactivity/internal'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { debounce, distinct, scan, throttle } from '../index'

const undo: (() => void)[] = []

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  setErrorHandler(() => {})
})

afterEach(() => {
  for (const fn of undo.splice(0).reverse()) fn()
  // After a reset that failed, every page that comes stays empty.
  _resetState().joins = undefined
  vi.restoreAllMocks()
})

const derive: Record<string, (name: () => string) => { (): unknown; dispose(): void }> = {
  distinct: (name) => distinct(name as Computed<string>),
  scan: (name) => scan(name as Computed<string>, (_, next) => next, ''),
  debounce: (name) => debounce(name as Computed<string>, 1),
  throttle: (name) => throttle(name as Computed<string>, 1),
}

it.each(Object.keys(derive))('%s of a user who is gone', async (how) => {
  const user = signal<{ name: string } | null>({ name: 'ada' })
  const derived = derive[how]!(() => user()!.name)
  undo.push(() => derived.dispose())
  expect(derived()).toBe('ada')
  user.set(null)
  await expect(resetScope('user')).rejects.toThrow('1 of the resets failed')
  expect(derived()).toBe('ada') // That is why.
})
