/**
 * #5114, SSG (MF5): a guard's `notFound()` keeps main's behaviour at build
 * time. The SSG entry creates its router through `createApp` WITHOUT the
 * `guardNotFound` option, so `renderPage` answers `guardNotFound` and the
 * build records the path as not prerendered, even when a not-found page sits
 * above the guard. A static file would otherwise serve that page to every
 * visitor of the path, whatever the guard decides for them at runtime. With
 * the option (zero's dev server, the runtime handler), the same app renders
 * the page above the guard.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { notFound, RouterView } from '@pyreon/router'
import { guardNotFoundPages } from '@pyreon/router/guard-not-found'
import { renderPage } from '@pyreon/server'
import { runWithRequestContext } from '@pyreon/runtime-server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createApp } from '../app'

const Layout: ComponentFn = () => h('div', { id: 'root' }, h(RouterView, null))

const routes: RouteRecord[] = [
  {
    path: '/',
    component: Layout,
    notFoundComponent: () => h('p', null, 'ROOT-NF'),
    children: [{ path: 'admin', component: () => h('p', null, 'ADMIN'), beforeEnter: () => notFound() }],
  },
]

function render(guardNotFound: boolean) {
  return runWithRequestContext(() => {
    const { App, router } = createApp({ routes, routerMode: 'history', url: '/admin', ...(guardNotFound ? { guardNotFound: guardNotFoundPages() } : {}) })

    return renderPage(App, router, '/admin')
  })
}

describe("SSG and a guard's notFound() (#5114)", () => {
  it('the router SSG builds (no guardNotFound): the path is not prerendered, as on main', async () => {
    const result = await render(false)
    expect(result.kind).toBe('guardNotFound')
  })

  it('with the option (dev server, runtime): the not-found page above the guard, 404', async () => {
    const result = await render(true)
    expect(result.kind).toBe('html')
    if (result.kind !== 'html') return
    expect(result.status).toBe(404)
    expect(result.appHtml).toContain('ROOT-NF')
    expect(result.appHtml).not.toContain('ADMIN')
  })

  it('the generated SSG entry passes no guardNotFound to createApp', () => {
    const source = readFileSync(join(__dirname, '..', 'ssg-plugin.ts'), 'utf8')
    const entry = source.slice(source.indexOf('export default async function renderPath'), source.indexOf('const result = await renderPage('))
    expect(entry).toContain('createApp({')
    // The option, not the `_guardNotFound` that the entry sets for `404.html`.
    expect(entry).not.toMatch(/\bguardNotFound\b/)
  })
})
