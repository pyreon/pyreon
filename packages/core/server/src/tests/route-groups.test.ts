/** A route without a component on a server: the child stands in its place, and the group's own address answers 404. */
import { type ComponentFn, h } from '@pyreon/core'
import { type RouteRecord, RouterView, useLoaderData } from '@pyreon/router'
import { createHandler } from '../handler'

const Page: ComponentFn = () => {
  const data = useLoaderData()

  return h('p', null, () => String(data()))
}

it('answers with the child, and 404 for the address of the group', async () => {
  // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: an unmatched URL must stay unmatched
  const routes: RouteRecord[] = [
    { path: '/', component: () => h('h1', null, 'Home') },
    { path: '/admin', loader: async () => 'team', children: [{ path: 'users', component: Page }] },
  ]
  const handle = createHandler({ App: () => h(RouterView, null), routes })
  const page = await handle(new Request('http://x/admin/users'))
  expect(page.status).toBe(200)
  expect((await page.text()).replace(/<!--.*?-->/g, '')).toContain('<div data-pyreon-router-view><p>team</p></div>')
  expect((await handle(new Request('http://x/admin'))).status).toBe(404)
})
