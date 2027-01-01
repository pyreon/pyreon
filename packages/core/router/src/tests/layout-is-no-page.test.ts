/**
 * A record with `layout: true`, as `@pyreon/zero` writes one for a `_layout.tsx`:
 * its component is the frame of its children, and its own address is a page only
 * when a child has it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveRoute } from '../match'
import { createRouter } from '../router'
import type { ComponentFn } from '@pyreon/core'
import type { RouteRecord } from '../types'

const names = new Map<unknown, string>()

const page = (name: string): ComponentFn => {
  const component = () => null
  names.set(component, name)

  return component
}

/** What stands on the page of an address, outermost first, and whether it is the not-found page. */
const at = (path: string, routes: RouteRecord[]): string => {
  const { matched, isNotFound } = resolveRoute(path, routes)

  return `${isNotFound ? 'not found: ' : ''}${matched.map((record) => names.get(record.component) ?? '?').join(' > ')}`
}

const layout = (path: string, name: string, children: RouteRecord[], more: Partial<RouteRecord> = {}): RouteRecord => ({ path, component: page(name), layout: true, children, ...more })

afterEach(() => {
  vi.restoreAllMocks()
})

describe('the address of a layout', () => {
  const quiet = (): unknown => vi.spyOn(console, 'warn').mockImplementation(() => {})

  it('without a page there is not found, in the nearest layout that has a not-found page', () => {
    quiet()
    const start = { path: '/docs/start', component: page('Start') }
    const routes = [layout('/', 'Root', [layout('/docs', 'Docs', [start])], { notFoundComponent: page('Nothing') })]

    expect(at('/docs', routes)).toBe('not found: Root > Nothing')
    expect(at('/docs/', routes)).toBe('not found: Root > Nothing')
    expect(at('/', routes)).toBe('not found: Root > Nothing')
    expect(at('/docs/start', routes)).toBe('Root > Docs > Start')

    const own = [layout('/', 'Root', [layout('/docs', 'Docs', [start], { notFoundComponent: page('Nothing in docs') })])]
    expect(at('/docs', own)).toBe('not found: Root > Docs > Nothing in docs')
    expect(at('/docs', own)).toBe(at('/docs/unknown', own))
  })

  it('is not found inside of it, also when the not-found page is all that it has', () => {
    quiet()
    const routes = [layout('/', 'Root', [layout('/docs', 'Docs', [], { notFoundComponent: page('Nothing in docs') })])]

    expect(at('/docs', routes)).toBe('not found: Root > Docs > Nothing in docs')
    expect(at('/docs/unknown', routes)).toBe('not found: Root > Docs > Nothing in docs')
  })

  it('without a not-found page anywhere is not found, and nothing stands there', () => {
    quiet()

    expect(resolveRoute('/docs', [layout('/docs', 'Docs', [{ path: '/docs/start', component: page('Start') }])]).matched).toEqual([])
    expect(resolveRoute('/docs', [layout('/docs', 'Docs', [])]).matched).toEqual([])
  })

  it('is the page that a child has there', () => {
    const index = { path: '/docs', component: page('Index') }

    expect(at('/docs', [layout('/docs', 'Docs', [index])])).toBe('Docs > Index')
    expect(at('/docs', [layout('/docs', 'Docs', [{ path: '/docs/:part?', component: page('Part') }])])).toBe('Docs > Part')
    expect(at('/docs', [layout('/docs', 'Docs', [layout('/docs', 'Inner', [index])])])).toBe('Docs > Inner > Index')
  })

  it('is the page of another route that has it, before the layout or after it', () => {
    const docs = layout('/docs', 'Docs', [{ path: '/docs/start', component: page('Start') }])
    const any = { path: '/:name', component: page('Any') }

    expect(at('/docs', [docs, any])).toBe('Any')
    expect(resolveRoute('/docs', [any, docs]).params).toEqual({ name: 'docs' })
    expect(at('/docs/start', [any, docs])).toBe('Docs > Start')
  })

  it('of two layouts at the same address, the one with a page there answers', () => {
    const app = layout('/', 'App', [{ path: '/board', component: page('Board') }])
    const site = layout('/', 'Site', [{ path: '/', component: page('Home') }])

    expect(at('/', [app, site])).toBe('Site > Home')
    expect(at('/board', [app, site])).toBe('App > Board')
  })

  it('with a parameter: an address that only the layout has is not found', () => {
    quiet()
    const routes = [
      layout('/', 'Root', [{ path: '/', component: page('Home') }, layout('/:lang', 'Lang', [{ path: '/:lang/team', component: page('Team') }], { notFoundComponent: page('Nothing in it') })], {
        notFoundComponent: page('Nothing'),
      }),
    ]

    expect(at('/unknown', routes)).toBe('not found: Root > Lang > Nothing in it')
    expect(resolveRoute('/unknown', routes).params).toEqual({ lang: 'unknown' })
    expect(at('/de/team', routes)).toBe('Root > Lang > Team')
  })

  it('at an alias, and with a redirect', () => {
    quiet()
    const start = { path: 'start', component: page('Start') }

    const docs = [layout('/docs', 'Docs', [start], { alias: '/help', notFoundComponent: page('Nothing') })]

    expect(at('/help', docs)).toBe('not found: Docs > Nothing')
    expect(at('/help/start', docs)).toBe('Docs > Start')
    expect(at('/docs', [layout('/docs', 'Docs', [start], { redirect: '/docs/start' })])).toBe('Docs')
  })

  it('of a record that does not say it is a layout is a page, as before', () => {
    // A list beside an empty place for the message that is open.
    const mail: RouteRecord = { path: '/mail', component: page('Mail'), children: [{ path: ':id', component: page('Message') }] }

    expect(at('/mail', [mail])).toBe('Mail')
    expect(at('/mail/7', [mail])).toBe('Mail > Message')
  })

  it('is not found for the router too, and a redirect of the layout is followed', async () => {
    quiet()
    const docs = layout('/docs', 'Docs', [{ path: '/docs/start', component: page('Start') }])
    const routes: RouteRecord[] = [{ path: '/', component: page('Home') }, docs, { path: '*', component: page('Rest') }]
    const router = createRouter({ routes, url: '/' })
    await router.push('/docs')
    expect(names.get(router.currentRoute().matched.at(-1)!.component)).toBe('Rest')

    const moved = createRouter({ routes: [routes[0]!, { ...docs, redirect: '/docs/start' }], url: '/' })
    await moved.push('/docs')
    expect(moved.currentRoute().path).toBe('/docs/start')
  })
})

it('development says once which layout has no page', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const routes = [layout('/', 'Root', [{ path: '/', component: page('Home') }, layout('/docs', 'Docs', [{ path: '/docs/:id', component: page('Page') }]), layout('/:lang/more', 'More', [])])]
  const said = (): number => warn.mock.calls.length

  resolveRoute('/unknown', routes)
  resolveRoute('/docs/a/b', routes)
  resolveRoute('/de/more/deeper', routes)
  expect(said()).toBe(0)

  resolveRoute('/docs', routes)
  resolveRoute('/docs', routes)
  expect(said()).toBe(1)
  expect(warn.mock.calls[0]![0]).toBe(
    '[Pyreon Router] "/docs" is not found: the layout at "/docs" has no page for its own address. ' +
      'Give it a child there: with @pyreon/zero an `index.tsx` beside its `_layout.tsx`. A page that returns `null` is enough.',
  )

  resolveRoute('/de/more', routes)
  expect(said()).toBe(2)
  expect(warn.mock.calls[1]![0]).toContain('"/de/more" is not found: the layout at "/:lang/more" has no page')
})
