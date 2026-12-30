// @vitest-environment node
/** The order of a navigation's steps on the server: a page, and a data request (`navigation-order.cases.ts`). */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { isNotFoundError } from '../not-found'
import { getRedirectInfo } from '../redirect'
import { createRouter } from '../router'
import { preloadRoute, runServerLoaders } from '../server-loaders'
import type { RouteRecord, RouterInstance } from '../types'
import { eachStepRefuses, ENTER, orderApp, type Refusal } from './navigation-order.cases'

const URL = '/admin/users'

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}))
afterEach(() => vi.restoreAllMocks())

/** What a page request comes to. */
async function page(step?: string, how?: Refusal) {
  const { log, options, added } = orderApp('serverLoader', step, how)
  const router = createRouter({ ...options, url: URL }) as unknown as RouterInstance
  router.beforeEach(added)
  const error = await preloadRoute(router, URL).then(
    () => undefined,
    (e: unknown) => e,
  )
  const says = error === undefined ? 'nothing' : (getRedirectInfo(error)?.url ?? (isNotFoundError(error) ? 'notFound' : (error as Error).message))

  return { log, end: [says, router.currentRoute().matched.length] }
}

/** What a data request answers. */
async function data(step?: string, how?: Refusal) {
  const { log, options, added } = orderApp('serverLoader', step, how)
  const router = createRouter({ ...options, url: URL })
  router.beforeEach(added)
  const answer = await runServerLoaders(router, URL, undefined, { from: '/' })

  return { log, end: 'error' in answer ? { ...answer, error: (answer.error as Error).message } : answer }
}

describe('a page', () => {
  test('the order', async () => expect(await page()).toEqual({ log: [...ENTER, 'loader'], end: ['nothing', 2] }))

  test.each([
    ['false', 'nothing'],
    ['path', '/login'],
    ['redirect', '/login'],
    ['error', 'refused'],
    ['notFound', 'notFound'],
  ] as const)('a step that refuses (%s): nothing after it runs, and nothing of the route shows', (how, says) =>
    eachStepRefuses(ENTER, how, (step) => page(step, how), [says, 0]))
})

describe('a data request', () => {
  test.each(['/', '/admin', URL])('the page that the client comes from (%s) cannot refuse: nobody leaves it on the server', async (from) => {
    const beforeLeave = vi.fn(() => false)
    const record = (path: string, children?: RouteRecord[]): RouteRecord => ({ path, component: () => null, beforeLeave, serverLoader: async () => path, ...(children && { children }) })
    const router = createRouter({ routes: [record('/'), record('/admin', [record('users')])], mode: 'memory', url: URL })
    expect(await runServerLoaders(router, URL, undefined, { from })).toEqual({ kind: 'data', data: { 0: '/admin', 1: 'users' } })
    expect(beforeLeave).not.toHaveBeenCalled()
  })

  test('the order', async () => expect(await data()).toEqual({ log: [...ENTER, 'loader'], end: { kind: 'data', data: { 1: undefined } } }))

  test.each([
    ['false', { kind: 'denied', status: 403 }],
    ['path', { kind: 'redirect', to: '/login', status: 307 }],
    ['redirect', { kind: 'redirect', to: '/login', status: 307 }],
    ['error', { kind: 'guardError', error: 'refused' }],
    ['notFound', { kind: 'denied', status: 404 }],
  ] as const)('a step that refuses (%s): nothing after it runs', (how, answer) =>
    eachStepRefuses(ENTER, how, (step) => data(step, how), answer as Awaited<ReturnType<typeof data>>['end']))
})
