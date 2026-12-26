/**
 * Back after a history write the browser refused, in real Chromium: it calls
 * the listeners of the window in the order they were added, happy-dom does not.
 */
import { createRouter, setActiveRouter } from '@pyreon/router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useUrlState } from '../index'
import { ownScope } from './helpers'

ownScope()

const start = location.href
const shown = () => location.pathname + location.search + location.hash

/** The browser refuses every write until the function it gives is called. */
function refuseHistory(): () => void {
  const refuse = () => {
    throw new DOMException('too often', 'SecurityError')
  }
  const spies = [vi.spyOn(history, 'pushState').mockImplementation(refuse), vi.spyOn(history, 'replaceState').mockImplementation(refuse)]

  return () => {
    for (const spy of spies) spy.mockRestore()
  }
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  // Two entries with one address: Back changes the entry and not the address.
  history.replaceState({ __pyreonIdx: 0 }, '', '/list?page=5#top')
  history.pushState({ __pyreonIdx: 1 }, '', '/list?page=5#top')
})

afterEach(() => {
  setActiveRouter(null)
  vi.restoreAllMocks()
  history.replaceState(null, '', start)
})

it('without a router: a cell follows Back to an entry with the same address', async () => {
  const page = useUrlState('page', 1)
  const sort = useUrlState('sort', 'name')
  const allow = refuseHistory()
  page.set(2)
  await vi.waitFor(() => expect(history.replaceState).toHaveBeenCalled())
  expect(page()).toBe(2)
  allow()
  history.back()
  await vi.waitFor(() => expect(page()).toBe(5))
  sort.set('date')
  await vi.waitFor(() => expect(shown()).toBe('/list?page=5&sort=date#top'))
})

it('a cell made after the router has started follows Back, and writes the address of the entry', async () => {
  const router = createRouter({ mode: 'history', routes: [{ path: '/list', component: () => null }] })
  setActiveRouter(router as never)
  await router.isReady()
  const page = useUrlState('page', 1)
  const sort = useUrlState('sort', 'name')
  const allow = refuseHistory()
  expect(await router.push('/list?page=2#low')).toBe('committed')
  expect(page()).toBe(2)
  allow()
  history.back()
  await vi.waitFor(() => expect(page()).toBe(5))
  // The fragment is the one of the entry, not of the refused address.
  sort.set('date')
  await vi.waitFor(() => expect(shown()).toBe('/list?page=5&sort=date#top'))
  router.destroy()
})
