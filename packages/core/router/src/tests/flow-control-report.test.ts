/**
 * The real `redirect()` and `notFound()` are flow control for every package below the
 * router: a plain `<ErrorBoundary>` passes them on, and the default error handler prints
 * one that nothing takes instead of reporting it as an uncaught error of the page.
 */
import { ErrorBoundary, h } from '@pyreon/core'
import { setErrorHandler, signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getRedirectInfo, isNotFoundError, isRedirectError, NotFoundBoundary, notFound, redirect } from '../index'

const thrown = (run: () => never): unknown => {
  try {
    return run()
  } catch (err) {
    return err
  }
}

const reported: unknown[] = []
const open: (() => void)[] = []

beforeEach(() => {
  setErrorHandler(undefined as never)
  vi.stubGlobal('reportError', (err: unknown) => reported.push(err))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  for (const close of open.splice(0)) close()
  reported.length = 0
  setErrorHandler((err) => console.error('[pyreon] Unhandled effect error:', err))
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const show = (child: () => unknown): HTMLElement => {
  const host = document.createElement('div')
  open.push(mount(h(NotFoundBoundary, { fallback: h('b', null, 'none') }, h(ErrorBoundary, { fallback: () => h('i', null, 'sorry') }, h('p', null, child as never))), host))

  return host
}

describe.each([
  ['redirect()', () => redirect('/login')],
  ['notFound()', () => notFound()],
])('%s', (_name, run) => {
  it('is printed when an update throws it, and not reported', () => {
    const gone = signal(false)
    show(() => (gone() ? run() : 'fine'))
    gone.set(true)
    expect(console.error).toHaveBeenCalledTimes(1)
    expect(reported).toEqual([])
  })
})

it('an ordinary error of the same place reaches the <ErrorBoundary>; without one it is reported', () => {
  const gone = signal(false)
  const error = new Error('x')
  const child = (): string => {
    if (gone()) throw error

    return 'fine'
  }
  const host = show(child)
  gone.set(true)
  expect(host.textContent).toBe('sorry')
  expect(reported).toEqual([])
  gone.set(false)
  open.push(mount(h('p', null, child), document.createElement('div')))
  gone.set(true)
  expect(reported).toEqual([error])
})

it('a plain <ErrorBoundary> passes notFound() on to the <NotFoundBoundary>', () => {
  const Missing = (): never => notFound()
  expect(show(() => h(Missing, null)).textContent).toBe('none')
})

it('the two still tell each other apart', () => {
  const to = thrown(() => redirect('/login'))
  const none = thrown(() => notFound())
  expect([isRedirectError(to), isNotFoundError(to), getRedirectInfo(to)?.url]).toEqual([true, false, '/login'])
  expect([isRedirectError(none), isNotFoundError(none)]).toEqual([false, true])
})
