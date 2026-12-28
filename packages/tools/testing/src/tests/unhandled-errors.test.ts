import { effect, setErrorHandler, signal } from '@pyreon/reactivity'
import { afterEach, beforeEach, expect, it } from 'vitest'

// While a test listens to `error` itself, Vitest does not count the event.
const seen: unknown[] = []
const listen = (event: ErrorEvent): void => void seen.push(event.error)

beforeEach(() => {
  seen.length = 0
  // pyreon-lint-disable-next-line pyreon/no-raw-addeventlistener
  window.addEventListener('error', listen)
})

afterEach(() => {
  window.removeEventListener('error', listen)
})

it('an error that nothing handles reaches the window, once', () => {
  const s = signal(0)
  const error = new Error('unhandled')
  const e = effect(() => {
    if (s() > 0) throw error
  })
  s.set(1)
  expect(seen).toEqual([error])
  e.dispose()
})

it('an error that the test handles does not', () => {
  const told: unknown[] = []
  const s = signal(0)
  const e = effect(() => {
    if (s() > 0) throw new Error('handled')
  })
  setErrorHandler((err) => told.push(err))
  s.set(1)
  setErrorHandler((err) => reportError(err))
  expect(told).toHaveLength(1)
  expect(seen).toEqual([])
  e.dispose()
})
