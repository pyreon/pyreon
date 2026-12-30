// Pure-logic unit tests for the nested-routes flattening helpers
// (`flattenRouteTree` / `joinRoutePath`). Hand-built RouteIR trees — no
// emit pipeline — so the flattening contract is verified in isolation before
// either target's dispatch consumes it.

import { madeIdentifier } from '../binding'
import { describe, expect, it } from 'vitest'
import { flattenRouteTree, joinRoutePath, planRoutes } from '../route-ir-helpers'
import type { ExprIR, RouteGuardIR, RouteIR } from '../types'

const comp = (name: string): ExprIR => madeIdentifier(name)

/** Compact view of a flattened entry for assertions. */
const view = (routes: RouteIR[]) =>
  flattenRouteTree(routes).map((e) => ({
    path: e.path,
    component: (e.component as { name: string }).name,
    layout: e.layoutChain.map((c) => (c as { name: string }).name),
    isPattern: e.isPattern,
  }))

describe('joinRoutePath', () => {
  it('concatenates a relative child onto the parent', () => {
    expect(joinRoutePath('/app', 'dashboard')).toBe('/app/dashboard')
    expect(joinRoutePath('/', 'home')).toBe('/home')
    expect(joinRoutePath('/a/b', 'c')).toBe('/a/b/c')
  })

  it('uses an already-absolute child path verbatim', () => {
    expect(joinRoutePath('/app', '/app/settings')).toBe('/app/settings')
  })

  it('collapses empty segments (slash tolerance)', () => {
    expect(joinRoutePath('/app/', 'dashboard')).toBe('/app/dashboard')
    expect(joinRoutePath('', 'x')).toBe('/x')
  })
})

describe('flattenRouteTree', () => {
  it('passes flat routes through unchanged (empty layoutChain)', () => {
    const routes: RouteIR[] = [
      { path: '/', component: comp('Home') },
      { path: '/about', component: comp('About') },
    ]
    expect(view(routes)).toEqual([
      { path: '/', component: 'Home', layout: [], isPattern: false },
      { path: '/about', component: 'About', layout: [], isPattern: false },
    ])
  })

  it('flattens a 2-level layout: index entry + each child wrapped by the layout', () => {
    const routes: RouteIR[] = [
      {
        path: '/app',
        component: comp('AppLayout'),
        children: [
          { path: 'dashboard', component: comp('Dashboard') },
          { path: 'settings', component: comp('Settings') },
        ],
      },
    ]
    expect(view(routes)).toEqual([
      { path: '/app/dashboard', component: 'Dashboard', layout: ['AppLayout'], isPattern: false },
      { path: '/app/settings', component: 'Settings', layout: ['AppLayout'], isPattern: false },
      // The layout's own path renders the layout alone (no wrap above it), after its children as on the web.
      { path: '/app', component: 'AppLayout', layout: [], isPattern: false },
    ])
  })

  it('nests 3 levels — layoutChain accumulates outermost-first', () => {
    const routes: RouteIR[] = [
      {
        path: '/app',
        component: comp('AppLayout'),
        children: [
          {
            path: 'team',
            component: comp('TeamLayout'),
            children: [{ path: 'members', component: comp('Members') }],
          },
        ],
      },
    ]
    expect(view(routes)).toEqual([
      {
        path: '/app/team/members',
        component: 'Members',
        layout: ['AppLayout', 'TeamLayout'],
        isPattern: false,
      },
      { path: '/app/team', component: 'TeamLayout', layout: ['AppLayout'], isPattern: false },
      { path: '/app', component: 'AppLayout', layout: [], isPattern: false },
    ])
  })

  it('a pure-grouping layout (no component) contributes no index + does not wrap', () => {
    const routes: RouteIR[] = [
      {
        path: '/group',
        children: [{ path: 'a', component: comp('A') }],
      },
    ]
    expect(view(routes)).toEqual([
      // No index entry for /group (it has no component); child is NOT wrapped.
      { path: '/group/a', component: 'A', layout: [], isPattern: false },
    ])
  })

  it('puts every ancestor guard before the route\'s own, at any depth, with or without a layout component', () => {
    const guard = (name: string): RouteGuardIR => ({ kind: 'fn', name })
    const names = (path: string): string[] =>
      flattenRouteTree(routes).find((e) => e.path === path)!.guards.map((g) => (g as { name: string }).name)
    const routes: RouteIR[] = [
      {
        path: '/app',
        component: comp('AppLayout'),
        guards: [guard('signedIn')],
        children: [
          { path: 'open', component: comp('Open') },
          {
            path: 'admin',
            guards: [guard('isAdmin'), guard('isActive')],
            children: [{ path: 'keys', component: comp('Keys'), guards: [guard('hasKeys')] }],
          },
        ],
      },
      { path: '/short', redirect: '/app/admin/keys' },
      { path: '/public', component: comp('Public') },
    ]
    expect(names('/app')).toEqual(['signedIn'])
    expect(names('/app/open')).toEqual(['signedIn'])
    expect(names('/app/admin/keys')).toEqual(['signedIn', 'isAdmin', 'isActive', 'hasKeys'])
    expect(names('/short')).toEqual(['signedIn', 'isAdmin', 'isActive', 'hasKeys'])
    expect(names('/public')).toEqual([])
  })

  it('carries the leaf guard through to the flattened entry', () => {
    const routes: RouteIR[] = [
      {
        path: '/app',
        component: comp('AppLayout'),
        children: [{ path: 'admin', component: comp('Admin'), guards: [{ kind: 'expr', expr: comp('isAuthed') }] }],
      },
    ]
    const flat = flattenRouteTree(routes)
    const admin = flat.find((e) => e.path === '/app/admin')!
    expect(admin.guards).toEqual([{ kind: 'expr', expr: comp('isAuthed') }])
    expect(admin.layoutChain.map((c) => (c as { name: string }).name)).toEqual(['AppLayout'])
  })

  it('keeps nested :param and redirect children; a wildcard is not a path of its own', () => {
    const routes: RouteIR[] = [
      {
        path: '/app',
        component: comp('AppLayout'),
        children: [
          { path: ':id', component: comp('Detail') },
          { path: 'old', redirect: '/app/ok' },
          { path: '*', component: comp('NF') },
          { path: 'ok', component: comp('Ok') },
        ],
      },
    ]
    expect(view(routes)).toEqual([
      { path: '/app/old', component: 'Ok', layout: ['AppLayout'], isPattern: false },
      { path: '/app/ok', component: 'Ok', layout: ['AppLayout'], isPattern: false },
      { path: '/app', component: 'AppLayout', layout: [], isPattern: false },
      { path: '/app/:id', component: 'Detail', layout: ['AppLayout'], isPattern: true },
    ])
  })

  // The web's order (`match.ts`): fixed paths, then paths with a fixed first segment, then the rest; declaration order
  // inside each group, and the first of two routes for the same path answers.
  it('orders the entries as the web matches them', () => {
    const routes: RouteIR[] = [
      { path: '/:any', component: comp('Any') },
      { path: '/docs/:slug', component: comp('Doc') },
      { path: '/docs/internal', component: comp('Internal') },
      { path: '/:any/edit', component: comp('Edit') },
      { path: '/docs/:other', component: comp('Later') },
      { path: '/docs/internal/', component: comp('Unreachable') },
      { path: '/shell', component: comp('Shell'), children: [{ path: '', component: comp('Index') }] },
    ]
    expect(flattenRouteTree(routes).map((e) => `${e.path} ${(e.component as { name: string }).name}`)).toEqual([
      '/docs/internal Internal',
      '/shell Index',
      '/docs/:slug Doc',
      '/docs/:other Later',
      '/:any Any',
      '/:any/edit Edit',
    ])
  })

  it('names a redirect that leads to no fixed path', () => {
    const { leftOut } = planRoutes([
      { path: '/', component: comp('Home') },
      { path: '/loop', redirect: '/loop' },
      { path: '/dangling', redirect: '/nowhere' },
    ])
    expect(leftOut).toHaveLength(2)
    expect(leftOut.join('\n')).toMatch(/"\/loop"[\s\S]*"\/dangling"/)
  })

  it('top-level :param route flattens with isPattern=true', () => {
    const routes: RouteIR[] = [{ path: '/users/:id', component: comp('User') }]
    expect(view(routes)).toEqual([
      { path: '/users/:id', component: 'User', layout: [], isPattern: true },
    ])
  })

  // The documented contract the nested dispatch relies on. Before, a top-level redirect was skipped ("left to the
  // emitter", which had no redirect handling on the nested path) and a top-level wildcard became a `matchPath(p, "*")`
  // branch: any router with one nested route dropped every redirect, so the path fell through to the 404 page.
  it('aliases a top-level redirect to its (nested) target, in declaration order, and omits the wildcard', () => {
    const routes: RouteIR[] = [
      { path: '/', component: comp('Home') },
      { path: '/old', redirect: '/older' },
      { path: '/older', redirect: '/mail/inbox' },
      { path: '/mail', component: comp('Shell'), children: [{ path: 'inbox', component: comp('Inbox') }] },
      { path: '/loop', redirect: '/loop2' },
      { path: '/loop2', redirect: '/loop' },
      { path: '/dangling', redirect: '/nowhere' },
      { path: '*', component: comp('NotFound') },
    ]
    expect(view(routes)).toEqual([
      { path: '/', component: 'Home', layout: [], isPattern: false },
      { path: '/old', component: 'Inbox', layout: ['Shell'], isPattern: false },
      { path: '/older', component: 'Inbox', layout: ['Shell'], isPattern: false },
      { path: '/mail/inbox', component: 'Inbox', layout: ['Shell'], isPattern: false },
      { path: '/mail', component: 'Shell', layout: [], isPattern: false },
    ])
    expect(flattenRouteTree(routes)[1]!.redirectTo).toBe('/mail/inbox')
  })

  it('carries each route\'s loader, so the nested dispatch can wrap it', () => {
    const load: ExprIR = { kind: 'literal', value: 1 } as ExprIR
    const routes: RouteIR[] = [
      { path: '/loaded', component: comp('Loaded'), loader: load },
      { path: '/u/:id', component: comp('User'), loader: load, loaderUsesParams: true },
      { path: '/mail', component: comp('Shell'), children: [{ path: 'inbox', component: comp('Inbox') }] },
    ]
    const at = (path: string) => flattenRouteTree(routes).find((e) => e.path === path)!
    expect(at('/loaded').loader).toBe(load)
    expect(at('/u/:id').loaderUsesParams).toBe(true)
    expect(at('/mail').loader).toBeUndefined()
  })
})
