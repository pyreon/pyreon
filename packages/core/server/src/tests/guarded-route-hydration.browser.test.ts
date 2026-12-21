import { describe, expect, it } from 'vitest'
import { startClient } from '../client'
import { guardedHydrationSuite } from './guarded-route-hydration.cases'
import { App, ran, routes } from './guarded-route-hydration.fixture'

// #5262 through `@pyreon/server`'s client entry: see the cases module.
guardedHydrationSuite('@pyreon/server startClient', (host) => startClient({ App, routes, container: host }))

describe('@pyreon/server startClient: an SPA (no server markup) still shows nothing before its guards approve (#5108)', () => {
  const shown = (host: HTMLElement): string => host.querySelector('[data-pyreon-router-view] > [id]')?.id ?? ''

  it('an async guard: nothing while it runs, the page once it approves', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    ran.length = 0
    window.history.replaceState(null, '', '/async')
    const dispose = startClient({ App, routes, container: host })
    await new Promise((r) => setTimeout(r, 15))
    expect(shown(host)).toBe('')
    expect(ran.filter((e) => e.startsWith('async:'))).toEqual([])
    await new Promise((r) => setTimeout(r, 80))
    expect(shown(host)).toBe('async')
    dispose()
    host.remove()
  })

  it('a refusing guard: the page never runs', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    ran.length = 0
    window.history.replaceState(null, '', '/deny')
    const dispose = startClient({ App, routes, container: host })
    await new Promise((r) => setTimeout(r, 40))
    expect(shown(host)).toBe('')
    expect(ran.filter((e) => e.startsWith('deny:'))).toEqual([])
    dispose()
    host.remove()
    window.history.replaceState(null, '', '/')
  })
})
