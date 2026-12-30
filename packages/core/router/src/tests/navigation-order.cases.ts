/**
 * The ONE order of a navigation's steps (#5372), as a table that every path runs: a `push`, Back and the first page in the
 * browser (`navigation-order.test.ts`), a page and a data request on the server (`navigation-order-ssr.test.ts`).
 *
 * `beforeLeave` of the page being left, the global `beforeEach`, then each matched record, parent first: its
 * `middleware`, then its `beforeEnter`. The first step that refuses ends the navigation: no later one runs.
 */
import { expect } from 'vitest'
import { notFound } from '../not-found'
import { redirect } from '../redirect'
import type { NavigationGuard, ResolvedRoute, RouteRecord, RouterOptions } from '../types'

const Page = () => null

/** The steps of leaving `/`: only a navigation from a page has them. */
export const LEAVE = ['home.leave1', 'home.leave2']

/** Every step of entering `/admin/users`, in the order it runs. */
export const ENTER = [
  'global.option',
  'global.added',
  'admin.middleware1',
  'admin.middleware2',
  'admin.enter1',
  'admin.enter2',
  'users.middleware1',
  'users.middleware2',
  'users.enter1',
  'users.enter2',
]

type Answer = () => false | string

/** The ways a step refuses. */
export const REFUSALS = {
  false: () => false,
  path: () => '/login',
  redirect: () => redirect('/login'),
  error: () => {
    throw new Error('refused')
  },
  notFound: () => notFound(),
} satisfies Record<string, Answer>

export type Refusal = keyof typeof REFUSALS

export interface OrderApp {
  /** The steps that ran for `/admin/users`, and its loader. */
  readonly log: string[]
  readonly options: RouterOptions
  /** The guard for `router.beforeEach()`. */
  readonly added: NavigationGuard
  /** The step that refuses, from now on. */
  refuse(step: string): void
}

/** The app. In `step`, `how` is the answer. Every step waits a moment, as one that asks a server does. */
export function orderApp(loader: 'loader' | 'serverLoader', step?: string, how?: Refusal): OrderApp {
  const log: string[] = []
  let refusing = step
  const at = (name: string) => async (first: ResolvedRoute | { to: ResolvedRoute }) => {
    if (('to' in first ? first.to : first).path !== '/admin/users') return
    log.push(name)
    await Promise.resolve()

    return name === refusing ? REFUSALS[how!]() : undefined
  }
  const two = (name: string) => [at(`${name}1`), at(`${name}2`)]
  const routes: RouteRecord[] = [
    { path: '/', component: Page, beforeLeave: two('home.leave') },
    { path: '/login', component: Page },
    {
      path: '/admin',
      component: Page,
      middleware: two('admin.middleware'),
      beforeEnter: two('admin.enter'),
      children: [
        { path: 'users', component: Page, middleware: two('users.middleware'), beforeEnter: two('users.enter'), [loader]: async () => void log.push('loader') },
      ],
    },
  ]

  return {
    log,
    options: { routes, mode: 'memory', beforeEach: [at('global.option')] },
    added: at('global.added'),
    refuse: (name) => {
      refusing = name
    },
  }
}

/**
 * One path under every refusal: `run` starts the app and answers how the navigation ended. Each of `steps` refuses once,
 * and the steps up to it are all that ran.
 */
export async function eachStepRefuses<T>(steps: string[], how: Refusal, run: (step: string) => Promise<{ log: string[]; end: T }>, end: T): Promise<void> {
  for (const [i, step] of steps.entries()) {
    const result = await run(step)
    expect(result.log, `${step} refuses`).toEqual(steps.slice(0, i + 1))
    expect(result.end, `${step} refuses`).toEqual(end)
  }
}
