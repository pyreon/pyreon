/**
 * #5114 round 5: a denied navigation is ONE run, as one table the browser
 * (`guard-page-chain-client.test.ts`, a `push`) and the server
 * (`guard-page-chain-server.test.ts`, the initial navigation of a request)
 * both run. Every step runs at most once (`steps` lists each run); the page
 * renders in the state as it stands at the denial (`session`, here a per-run
 * object the steps write, as a request's stores; the denier's writes stay);
 * the global guards after one that denies run once, with the page as `to`
 * (marked `*`).
 *
 * The steps of a record run before those of its children, and the global
 * guards before all of them (#5372), so the page's layouts and the global
 * guards have approved when a record denies. The page renders only if nothing
 * else ran before the denial: no step of a record that is not one of the
 * page's layouts, no earlier step of the denying record, and no global guard
 * before one that denies. Otherwise the denial is bare.
 */
// Registers the default chrome a layout-less not-found page renders in.
import '../components'
import { notFound } from '../not-found'
import type { NavigationGuard, RouteMiddleware, RouteRecord } from '../types'

const Page = () => null
const RootNf = () => null

/** One run: the state the steps write and what ran. */
export interface Run {
  session: Record<string, string>
  steps: string[]
}

export interface Case {
  name: string
  url: string
  routes: (run: Run) => RouteRecord[]
  /** The global guards. `off(i)` removes number i. */
  globals?: (run: Run, off: (i: number) => void) => NavigationGuard[]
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

const ANf = () => null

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
    name: "V1 a root beforeEnter wrote the session; the leaf beforeEnter writes, then denies: the page sees both, nothing runs twice",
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
      session: { who: 'alice', leaf: 'LEAF-WROTE' },
      steps: ['root.enter', 'leaf.enter'],
    },
  },
  {
    name: "V2 a root middleware wrote the session and its data; the leaf middleware writes, then denies: the page keeps all of it",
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
      data: { who: 'alice', leaf: 'LEAF-WROTE' },
      session: { who: 'alice', leaf: 'LEAF-WROTE' },
      steps: ['root.mw', 'leaf.mw'],
    },
  },
  {
    name: "V4 the root's middleware, then its beforeEnter, then the leaf's middleware, which denies: each once, and the page sees the session",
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
      data: { leaf: 'LEAF-WROTE' },
      session: { user: 'alice', leaf: 'LEAF-WROTE' },
      steps: ['root.mw', 'root.enter', 'leaf.mw'],
    },
  },
  {
    name: 'the global guards approved, then a record denies: the page, and they are not asked again',
    url: '/x',
    routes: (run) => app({ beforeEnter: (to) => (run.steps.push(`root.enter${mark(to)}`), true) }, { beforeEnter: denyEnter(run, 'leaf.enter') }),
    globals: (run) => [(to) => (run.steps.push(`g0${mark(to)}`), true), (to) => (run.steps.push(`g1${mark(to)}`), true)],
    expected: { outcome: { kind: 'page', at: '/' }, session: { leaf: 'LEAF-WROTE' }, steps: ['g0', 'g1', 'root.enter', 'leaf.enter'] },
  },
  {
    // (A layout-less not-found page: a global guard's has no layout above it.)
    name: 'the first global guard denies: the ones after it run once, for the page',
    url: '/x',
    routes: () => [
      { path: '/home', component: Page },
      { path: '/x', component: Page },
      { path: '/', component: Page, notFoundComponent: RootNf },
    ],
    globals: (run) => [
      (to) => {
        run.steps.push(`g0${mark(to)}`)
        if (to.path === '/x') notFound()
        return true
      },
      (to) => (run.steps.push(`g1${mark(to)}`), true),
      (to) => (run.steps.push(`g2${mark(to)}`), true),
    ],
    expected: { outcome: { kind: 'page', at: '/' }, steps: ['g0', 'g1*', 'g2*'] },
  },
  ...[true, false].map((approves): Case => ({
    name: `the first global guard removes itself and denies: the next one is asked, and ${approves ? 'approves' : 'refuses'} the page`,
    url: '/x',
    routes: () => [
      { path: '/home', component: Page },
      { path: '/x', component: Page },
      { path: '/', component: Page, notFoundComponent: RootNf },
    ],
    globals: (run, off) => [
      (to) => {
        run.steps.push(`g0${mark(to)}`)
        if (to.path !== '/x') return true
        off(0)

        return notFound()
      },
      (to) => (run.steps.push(`g1${mark(to)}`), approves || to.path !== '/x'),
    ],
    expected: { outcome: approves ? { kind: 'page', at: '/' } : { kind: 'bare' }, steps: ['g0', 'g1*'] },
  })),
  {
    name: 'a global guard denies after another global guard ran: bare',
    url: '/x',
    routes: () => [
      { path: '/home', component: Page },
      { path: '/x', component: Page },
      { path: '/', component: Page, notFoundComponent: RootNf },
    ],
    globals: (run) => [
      (to) => (run.steps.push(`g0${mark(to)}`), true),
      (to) => (to.path === '/x' ? (run.steps.push('g1'), notFound()) : true),
    ],
    expected: { outcome: { kind: 'bare' }, steps: ['g0', 'g1'] },
  },
  {
    // The denier is the function that ran first, so only its place tells.
    name: 'beforeEnter [check, load, check]: the second check denies, so load ran: bare',
    url: '/x',
    routes: (run) => {
      const check: NavigationGuard = () => {
        run.steps.push('check')
        return run.steps.includes('load') ? notFound() : true
      }

      return app({}, { beforeEnter: [check, () => (run.steps.push('load'), true), check] })
    },
    expected: { outcome: { kind: 'bare' }, steps: ['check', 'load', 'check'] },
  },
  {
    name: 'middleware [check, load, check]: the second check denies, so load ran: bare',
    url: '/x',
    routes: (run) => {
      const check: RouteMiddleware = () => {
        run.steps.push('check')
        if (run.steps.includes('load')) notFound()
      }

      return app({}, { middleware: [check, () => void run.steps.push('load'), check] })
    },
    expected: { outcome: { kind: 'bare' }, steps: ['check', 'load', 'check'] },
  },
  {
    name: 'a layout above the denier redirects: the denier never runs',
    url: '/x',
    routes: (run) => app({ beforeEnter: (to) => (run.steps.push(`root.enter${mark(to)}`), to.path === '/x' ? '/login' : true) }, { middleware: denyMw(run, 'leaf.mw') }),
    expected: { outcome: { kind: 'redirect', target: '/login' }, session: {}, steps: ['root.enter'] },
  },
  {
    name: 'a global guard denies the route, a later one redirects the page: the redirect',
    url: '/x',
    routes: () => [
      { path: '/login', component: Page },
      { path: '/home', component: Page },
      { path: '/x', component: Page },
      { path: '/', component: Page, notFoundComponent: RootNf },
    ],
    globals: (run) => [
      (to) => (to.path === '/x' ? (run.steps.push('g0'), notFound()) : true),
      (to) => (to.path === '/x' ? (run.steps.push(`g1${mark(to)}`), '/login') : true),
    ],
    expected: { outcome: { kind: 'redirect', target: '/login' }, steps: ['g0', 'g1*'] },
  },
  {
    // A layout-less not-found page: a later global guard denies the page too;
    // no page lies further out than the root's, so the denial stays bare.
    name: 'a global guard denies the route, a later one the page: bare, each guard once',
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
    expected: { outcome: { kind: 'bare' }, steps: ['g0', 'g1*'] },
  },
  {
    name: "a parent's guard denies: the page, and its child's middleware never runs",
    url: '/a/x',
    routes: (run) => [
      { path: '/home', component: Page },
      {
        path: '/',
        component: Page,
        notFoundComponent: RootNf,
        children: [
          {
            path: 'a',
            component: Page,
            beforeEnter: denyEnter(run, 'a.enter'),
            children: [{ path: 'x', component: Page, middleware: () => void run.steps.push('x.mw') }],
          },
        ],
      },
    ],
    expected: { outcome: { kind: 'page', at: '/' }, session: { leaf: 'LEAF-WROTE' }, steps: ['a.enter'] },
  },
  {
    name: "a route's own middleware ran, then its guard denies: bare",
    url: '/x',
    routes: (run) => app({}, { middleware: () => void run.steps.push('leaf.mw'), beforeEnter: denyEnter(run, 'leaf.enter') }),
    expected: { outcome: { kind: 'bare' }, steps: ['leaf.mw', 'leaf.enter'] },
  },
  {
    name: "a route's second middleware denies after its first ran: bare",
    url: '/x',
    routes: (run) => app({}, { middleware: [() => void run.steps.push('leaf.mw0'), denyMw(run, 'leaf.mw1')] }),
    expected: { outcome: { kind: 'bare' }, steps: ['leaf.mw0', 'leaf.mw1'] },
  },
  {
    // Nothing of the refused route ran but the denial: the second middleware
    // and the beforeEnter never do.
    name: "a route's first middleware denies: the page, and the route's later steps never run",
    url: '/x',
    routes: (run) =>
      app(
        {},
        { middleware: [denyMw(run, 'leaf.mw0'), () => void run.steps.push('leaf.mw1')], beforeEnter: () => (run.steps.push('leaf.enter'), true) },
      ),
    expected: { outcome: { kind: 'page', at: '/' }, data: { leaf: 'LEAF-WROTE' }, steps: ['leaf.mw0'] },
  },
  {
    name: "a global guard denies: the page, and the route's middleware never runs",
    url: '/x',
    routes: (run) => [
      { path: '/home', component: Page },
      { path: '/x', component: Page, middleware: () => void run.steps.push('x.mw') },
      { path: '/', component: Page, notFoundComponent: RootNf },
    ],
    globals: (run) => [(to) => (to.path === '/x' ? (run.steps.push('g0'), notFound()) : true)],
    expected: { outcome: { kind: 'page', at: '/' }, steps: ['g0'] },
  },
  {
    // Its layout is not one of the page's, and what it loaded for the route could be in the page.
    name: 'a layout between the page and the denier ran: bare',
    url: '/a/x',
    routes: (run) => [
      { path: '/home', component: Page },
      {
        path: '/',
        component: Page,
        notFoundComponent: RootNf,
        children: [
          {
            path: 'a',
            component: Page,
            beforeEnter: (to) => (run.steps.push(`a.enter${mark(to)}`), true),
            children: [{ path: 'x', component: Page, middleware: denyMw(run, 'leaf.mw') }],
          },
        ],
      },
    ],
    expected: { outcome: { kind: 'bare' }, steps: ['a.enter', 'leaf.mw'] },
  },
  {
    name: 'the same layout with a not-found page of its own: that page, each step once',
    url: '/a/x',
    routes: (run) => [
      { path: '/home', component: Page },
      {
        path: '/',
        component: Page,
        notFoundComponent: RootNf,
        beforeEnter: (to) => (run.steps.push(`root.enter${mark(to)}`), true),
        children: [
          {
            path: 'a',
            component: Page,
            notFoundComponent: ANf,
            beforeEnter: (to) => (run.steps.push(`a.enter${mark(to)}`), true),
            children: [{ path: 'x', component: Page, middleware: denyMw(run, 'leaf.mw') }],
          },
        ],
      },
    ],
    expected: { outcome: { kind: 'page', at: '/a' }, data: { leaf: 'LEAF-WROTE' }, steps: ['root.enter', 'a.enter', 'leaf.mw'] },
  },
  {
    // A document load would follow it for ever.
    name: 'a global guard denies the route, a later one redirects the page to the URL being asked for: bare, not a redirect loop',
    url: '/x?tab=1',
    routes: () => [
      { path: '/home', component: Page },
      { path: '/x', component: Page },
      { path: '/', component: Page, notFoundComponent: RootNf },
    ],
    globals: (run) => [
      (to) => (to.path === '/x' ? (run.steps.push('g0'), notFound()) : true),
      (to) => (to.path === '/x' ? (run.steps.push(`g1${mark(to)}`), '/x?tab=1#top') : true),
    ],
    expected: { outcome: { kind: 'bare' }, steps: ['g0', 'g1*'] },
  },
]
