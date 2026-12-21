/**
 * #5114 round 4: the chain of a guard's not-found page, as ONE table the
 * browser (`guard-page-chain-client.test.ts`, a `push`) and the server
 * (`guard-page-chain-server.test.ts`, the initial navigation of a request)
 * both run. At a denial the request's state starts over (`onDenial`; here a
 * per-run `session` the steps write, as a request's stores), then the page's
 * WHOLE chain runs from the start with the page as `to`: its middleware,
 * every `beforeEnter` of its records, every global guard but the one whose
 * `notFound()` it answers. So the page sees what its own chain wrote, never
 * what the denied route's steps did, and both sides agree.
 */
// Registers the default chrome a layout-less not-found page renders in.
import '../components'
import { notFound } from '../not-found'
import type { NavigationGuard, RouteMiddleware, RouteRecord } from '../types'

const Page = () => null
const RootNf = () => null

/** One run: the state the steps write (reset at a denial) and what ran. */
export interface Run {
  session: Record<string, string>
  steps: string[]
}

export interface Case {
  name: string
  url: string
  routes: (run: Run) => RouteRecord[]
  globals?: (run: Run) => NavigationGuard[]
  /** How the navigation ends, and the state the page sees. */
  expected: {
    outcome: { kind: 'page'; at: string } | { kind: 'redirect'; target: string } | { kind: 'bare' }
    /** What the page's middleware data holds (`useMiddlewareData`). */
    data?: Record<string, unknown>
    /** `run.session` once the navigation settled. */
    session?: Record<string, string>
    steps: string[]
  }
}

const mark = (to: { isNotFound?: boolean | undefined }): string => (to.isNotFound === true ? '*' : '')

/** `/` (the not-found page) > `/x` (its steps per case), `/login`, `/home`. */
function app(root: Partial<RouteRecord>, leaf: Partial<RouteRecord>): RouteRecord[] {
  return [
    { path: '/login', component: Page },
    { path: '/home', component: Page },
    { path: '/', component: Page, notFoundComponent: RootNf, ...root, children: [{ path: 'x', component: Page, ...leaf }] },
  ]
}

/** A step of the denied route: writes the session, then denies. */
const denyEnter = (run: Run, name: string): NavigationGuard => (to) => {
  run.steps.push(`${name}${mark(to)}`)
  run.session.leaf = 'LEAF-WROTE'
  return notFound()
}

const denyMw = (run: Run, name: string): RouteMiddleware => (ctx) => {
  run.steps.push(`${name}${mark(ctx.to)}`)
  run.session.leaf = 'LEAF-WROTE'
  ctx.data.leaf = 'LEAF-WROTE'

  return notFound()
}

export const CASES: Case[] = [
  {
    // V1: the root's beforeEnter writes who=alice, the leaf's beforeEnter denies.
    name: 'V1 a root beforeEnter wrote the session; the leaf beforeEnter denies: the page sees it',
    url: '/x',
    routes: (run) =>
      app(
        {
          beforeEnter: (to) => {
            run.steps.push(`root.enter${mark(to)}`)
            run.session.who = 'alice'
            return true
          },
        },
        { beforeEnter: denyEnter(run, 'leaf.enter') },
      ),
    expected: {
      outcome: { kind: 'page', at: '/' },
      session: { who: 'alice' },
      steps: ['root.enter', 'leaf.enter', 'reset', 'root.enter*'],
    },
  },
  {
    // V2: the root's middleware writes who=alice (session and its data), the leaf denies.
    name: "V2 a root middleware wrote the session and its data; the leaf's middleware denies: the page sees both",
    url: '/x',
    routes: (run) =>
      app(
        {
          middleware: (ctx) => {
            run.steps.push(`root.mw${mark(ctx.to)}`)
            run.session.who = 'alice'
            ctx.data.who = 'alice'
          },
        },
        { middleware: denyMw(run, 'leaf.mw') },
      ),
    expected: {
      outcome: { kind: 'page', at: '/' },
      data: { who: 'alice' },
      session: { who: 'alice' },
      steps: ['root.mw', 'leaf.mw', 'reset', 'root.mw*'],
    },
  },
  {
    // V4: the root's middleware opens the session, the root's beforeEnter
    // requires it, the leaf's middleware denies. A logged-in visitor gets the
    // page, never the login redirect.
    name: "V4 the root's beforeEnter requires the session its middleware opens; the leaf middleware denies: the page, no redirect",
    url: '/x',
    routes: (run) =>
      app(
        {
          middleware: (ctx) => {
            run.steps.push(`root.mw${mark(ctx.to)}`)
            run.session.user = 'alice'
          },
          beforeEnter: (to) => (run.steps.push(`root.enter${mark(to)}`), run.session.user ? true : '/login'),
        },
        { middleware: denyMw(run, 'leaf.mw') },
      ),
    expected: {
      outcome: { kind: 'page', at: '/' },
      session: { user: 'alice' },
      steps: ['root.mw', 'leaf.mw', 'reset', 'root.mw*', 'root.enter*'],
    },
  },
  {
    // Every global guard runs for the page from the start, but the one whose
    // notFound() the page answers is not asked again.
    // (A layout-less not-found page: a global guard's has no layout above it.)
    name: 'a global guard denies: the guards before it run again for the page, it does not, the ones after it run',
    url: '/x',
    routes: () => [
      { path: '/home', component: Page },
      { path: '/x', component: Page },
      { path: '/', component: Page, notFoundComponent: RootNf },
    ],
    globals: (run) => [
      (to) => (run.steps.push(`g0${mark(to)}`), (run.session.g0 = 'yes'), true),
      (to) => {
        run.steps.push(`g1${mark(to)}`)
        if (to.path === '/x') notFound()
        return true
      },
      (to) => (run.steps.push(`g2${mark(to)}`), true),
    ],
    expected: {
      outcome: { kind: 'page', at: '/' },
      session: { g0: 'yes' },
      steps: ['g0', 'g1', 'reset', 'g0*', 'g2*'],
    },
  },
  {
    // A guard of the page that denies whichever page it sees: the same page
    // again would run the same chain to the same denial, so the denial stays bare.
    name: "a page guard that denies every page: the denier moves up until no page is left, the denial stays bare",
    url: '/x',
    routes: (run) =>
      app(
        {
          beforeEnter: (to) => {
            run.steps.push(`root.enter${mark(to)}`)
            if (to.isNotFound === true) notFound()
            return true
          },
        },
        { beforeEnter: denyEnter(run, 'leaf.enter') },
      ),
    expected: { outcome: { kind: 'bare' }, steps: ['root.enter', 'leaf.enter', 'reset', 'root.enter*'] },
  },
  {
    name: "a page guard redirects: the redirect",
    url: '/x',
    routes: (run) =>
      app(
        { beforeEnter: (to) => (run.steps.push(`root.enter${mark(to)}`), to.isNotFound === true ? '/login' : true) },
        { middleware: denyMw(run, 'leaf.mw') },
      ),
    expected: { outcome: { kind: 'redirect', target: '/login' }, steps: ['leaf.mw', 'reset', 'root.enter*'] },
  },
  {
    // A layout-less not-found page: a second global guard denies the page
    // too; it joins the skipped ones and the page is looked up again.
    name: 'a global guard denies the route, another one the page: both are skipped, the page shows',
    url: '/x',
    routes: () => [
      { path: '/home', component: Page },
      { path: '/x', component: Page },
      { path: '/', component: Page, notFoundComponent: RootNf },
    ],
    globals: (run) => [
      (to) => {
        run.steps.push(`g0${mark(to)}`)
        if (to.path === '/x' && to.isNotFound !== true) notFound()
        return true
      },
      (to) => {
        run.steps.push(`g1${mark(to)}`)
        if (to.isNotFound === true) notFound()
        return true
      },
    ],
    expected: { outcome: { kind: 'page', at: '/' }, steps: ['g0', 'reset', 'g1*', 'reset'] },
  },
]
