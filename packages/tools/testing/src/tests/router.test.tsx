/**
 * `@pyreon/testing/router` — happy-dom suite.
 *
 * withRouter settles the INITIAL route before mount (lazy components
 * resolved + loaders run — the SSR-handler contract), `navigate()` resolves
 * after the pipeline commits, expectRouter matches concrete paths AND
 * matched-record patterns.
 */
import type { VNodeChild } from '@pyreon/core'
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { createRouter, lazy, useLoaderData, useParams } from '@pyreon/router'
import { describe, expect, it } from 'vitest'
import { render, type Wrapper } from '../index'
import { expectRouter, withRouter, type WithRouterOptions } from '../router'

const Home = () => <div>Home Page</div>
const About = () => <div>About Page</div>

function Post() {
  const params = useParams()
  const data = useLoaderData<{ title: string }>()
  return (
    <div>
      Post {params.id}: {data().title}
    </div>
  )
}

const routes: RouteRecord[] = [
  { path: '/', component: Home },
  { path: '/about', component: About },
  {
    path: '/posts/:id',
    component: Post,
    loader: ({ params }) => Promise.resolve({ title: `Title ${params.id}` }),
  },
]

/** `ui` under a settled router: what `render` returns, plus the router's handles. */
async function renderAt(ui: VNodeChild, options: WithRouterOptions, outer: Wrapper[] = []) {
  const app = await withRouter(options)

  return { ...render(ui, { wrap: [...outer, app] }), router: app.router, navigate: app.navigate }
}

describe('withRouter', () => {
  it('mounts a bare <RouterView/> (ui = null) settled at the initial route', async () => {
    const { container, unmount } = await renderAt(null, { routes, route: '/about' })
    expect(container.textContent).toContain('About Page')
    unmount()
  })

  it('runs the initial route loaders BEFORE mount — useLoaderData populated on first render', async () => {
    const { container, unmount } = await renderAt(null, { routes, route: '/posts/7' })
    expect(container.textContent).toContain('Post 7: Title 7')
    unmount()
  })

  it('resolves lazy route components before the synchronous mount', async () => {
    const lazyRoutes: RouteRecord[] = [
      { path: '/lazy', component: lazy(() => Promise.resolve({ default: About })) },
    ]
    const { container, unmount } = await renderAt(null, { routes: lazyRoutes, route: '/lazy' })
    // No loading fallback — the component was preloaded into the cache.
    expect(container.textContent).toContain('About Page')
    unmount()
  })

  it('navigate() settles guards + loaders + DOM before resolving', async () => {
    const { container, navigate, unmount } = await renderAt(null, { routes, route: '/' })
    expect(container.textContent).toContain('Home Page')
    const result = await navigate('/posts/3')
    expect(result).toBe('committed')
    expect(container.textContent).toContain('Post 3: Title 3')
    unmount()
  })

  it('mounts custom ui inside the provider (app-shell shape)', async () => {
    const { RouterView } = await import('@pyreon/router')
    const Shell = () => (
      <main>
        <nav>Shell Nav</nav>
        {h(RouterView, {})}
      </main>
    )
    const { container, unmount } = await renderAt(<Shell />, { routes, route: '/about' })
    expect(container.textContent).toContain('Shell Nav')
    expect(container.textContent).toContain('About Page')
    unmount()
  })

  it('accepts a pre-built router', async () => {
    const router = createRouter({ routes, url: '/about' })
    const { container, router: returned, unmount } = await renderAt(null, { router, route: '/about' })
    expect(returned).toBe(router)
    expect(container.textContent).toContain('About Page')
    unmount()
  })

  it('a pre-built router settles at its own URL when no `route` is given; another one throws', async () => {
    const { container, unmount } = await renderAt(null, { router: createRouter({ routes, url: '/posts/3' }) })
    expect(container.textContent).toContain('Post 3: Title 3')
    unmount()
    const elsewhere = createRouter({ routes, url: '/about' })
    await expect(withRouter({ router: elsewhere, route: '/posts/3' })).rejects.toThrow('created at a different URL')
  })

  it('sits inside what is listed before it', async () => {
    const { container, unmount } = await renderAt(null, { routes, route: '/' }, [(children) => <section data-outer="1">{children}</section>])
    expect(container.querySelector('[data-outer="1"]')!.textContent).toContain('Home Page')
    unmount()
  })

  it('defaults to a memory router started at `route`: navigating never touches the page URL', async () => {
    const before = window.location.href
    const { router, navigate, unmount } = await renderAt(null, { routes, route: '/posts/7' })
    expect(router.mode).toBe('memory')
    expectRouter(router).toBeAt('/posts/7')
    await navigate('/about')
    expectRouter(router).toBeAt('/about')
    expect(window.location.href).toBe(before)
    unmount()
    const explicit = await renderAt(null, { routes, route: '/about', mode: 'memory' })
    expect(explicit.router.mode).toBe('memory')
    expect(explicit.container.textContent).toContain('About Page')
    explicit.unmount()
  })

  it('an explicit hash mode drives the page URL', async () => {
    const { router, navigate, unmount } = await renderAt(null, { routes, route: '/', mode: 'hash' })
    expect(router.mode).toBe('hash')
    await navigate('/about')
    expect(window.location.hash).toBe('#/about')
    unmount()
    window.location.hash = ''
  })

  it('throws an actionable error when neither routes nor router is given', async () => {
    await expect(withRouter({})).rejects.toThrow(
      /pass `routes` \(or a pre-built `router`\)/,
    )
  })
})

describe('expectRouter', () => {
  it('toBeAt matches the concrete path AND the matched pattern', async () => {
    const { router, unmount } = await renderAt(null, { routes, route: '/posts/7' })
    expectRouter(router).toBeAt('/posts/7')
    expectRouter(router).toBeAt('/posts/:id')
    expectRouter(router).notToBeAt('/about')
    unmount()
  })

  it('failure messages name the current path + matched patterns', async () => {
    const { router, unmount } = await renderAt(null, { routes, route: '/posts/7' })
    expect(() => expectRouter(router).toBeAt('/about')).toThrow(
      /expected router to be at "\/about", but it is at path "\/posts\/7" \(matched: \/posts\/:id\)/,
    )
    expect(() => expectRouter(router).notToBeAt('/posts/:id')).toThrow(
      /expected router NOT to be at "\/posts\/:id"/,
    )
    unmount()
  })

  it('tracks navigation', async () => {
    const { router, navigate, unmount } = await renderAt(null, { routes, route: '/' })
    expectRouter(router).toBeAt('/')
    await navigate('/about')
    expectRouter(router).toBeAt('/about')
    unmount()
  })
})
