/**
 * The browser refuses a history write (Safari: 100 in 10 seconds): the cells
 * keep the value, and the address follows with the next accepted write.
 */
import { _writeHistory } from '@pyreon/reactivity/internal'
import { createRouter, setActiveRouter } from '@pyreon/router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useUrlState } from '../index'
import { ownScope, settle, tick } from './helpers'

ownScope()

/** `drop`: Chrome's way, no error and no entry. Until {@link allow} runs. */
function refuseHistory(how: 'throw' | 'drop' = 'throw'): void {
  const { pushState, replaceState } = history
  history.pushState = history.replaceState = () => {
    if (how === 'throw') throw new DOMException('Attempt to use history.pushState() more than 100 times per 10 seconds', 'SecurityError')
  }
  allow = () => Object.assign(history, { pushState, replaceState })
}

let allow = () => {}

const shown = () => location.pathname + location.search + location.hash

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  history.replaceState(null, '', '/list#top')
})

afterEach(() => {
  allow()
  allow = () => {}
  setActiveRouter(null)
  vi.restoreAllMocks()
})

// The first one of the file: the cell listens for Back before anything was refused.
it('refused, then Back, then another param: the refused value does not come back', async () => {
  const page = useUrlState('page', 1)
  const sort = useUrlState('sort', 'name')
  refuseHistory()
  page.set(2)
  await tick()
  allow()
  // Back lands on an entry with the same address as the one left on screen.
  window.dispatchEvent(new PopStateEvent('popstate'))
  expect(page()).toBe(1)
  sort.set('date')
  await tick()
  expect(page()).toBe(1)
  expect(shown()).toBe('/list?sort=date#top')
})

it.each([
  [true, 'throw'],
  [false, 'throw'],
  [true, 'drop'],
  [false, 'drop'],
] as const)('a refused write keeps the value; the next write puts the address right (replace: %s, %s)', async (replace, how) => {
  const page = useUrlState('page', 1, { replace })
  refuseHistory(how)
  page.set(2)
  await tick()
  expect(page()).toBe(2)
  expect(shown()).toBe('/list#top')
  allow()
  page.set(3)
  await tick()
  expect(page()).toBe(3)
  expect(shown()).toBe('/list?page=3#top')
})

it('a refused value is not lost when another param is written next', async () => {
  const page = useUrlState('page', 1)
  const twin = useUrlState('page', 1)
  const sort = useUrlState('sort', 'name')
  refuseHistory()
  page.set(2)
  await tick()
  expect(twin()).toBe(2)
  // A cell that is made now reads where the app is.
  expect(useUrlState('page', 1)()).toBe(2)
  allow()
  sort.set('date')
  await tick()
  expect(page()).toBe(2)
  expect(shown()).toBe('/list?page=2&sort=date#top')
})

it('writes the page the app is at, when the browser refused to show it', async () => {
  const page = useUrlState('page', 1)
  refuseHistory()
  _writeHistory('pushState', null, '/other/place?sort=date#row')
  allow()
  page.set(2)
  await tick()
  expect(shown()).toBe('/other/place?sort=date&page=2#row')
})

it.each(['history', 'hash'] as const)('through a %s router: the value stays, the next write brings both', async (mode) => {
  history.replaceState(null, '', '/')
  // happy-dom tells of the lost `#top` with a `hashchange`; a browser does not.
  await settle()
  const router = createRouter({ routes: [{ path: '/', component: () => null }], mode })
  setActiveRouter(router as never)
  const page = useUrlState('page', 1)
  const sort = useUrlState('sort', 'name')
  refuseHistory()
  page.set(2)
  await settle()
  expect(page()).toBe(2)
  expect(router.currentRoute().query).toEqual({ page: '2' })
  expect(location.href).not.toContain('page')
  allow()
  sort.set('date')
  await settle()
  expect(page()).toBe(2)
  expect(location.href).toContain('?page=2&sort=date')
  router.destroy()
})
