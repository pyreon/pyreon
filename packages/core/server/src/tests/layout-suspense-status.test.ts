/**
 * The status of a streamed page whose layout gets a `<Suspense>` through its children (#5556). The layout goes out
 * without waiting for the content, and what it checks beside the children still decides the status.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h, Suspense } from '@pyreon/core'
import { NotFoundBoundary, notFound, redirect, RouterView } from '@pyreon/router'
import { _esc, _escSole, _ssr } from '@pyreon/runtime-server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createHandler } from '../handler'

/** `<main>{props.children}<aside>{props.sidebar}</aside></main>`, compiled. */
const Layout = ((props: { children?: VNodeChild; sidebar?: VNodeChild }) =>
  _ssr(['<main>', '<aside>', '</aside></main>'], _esc(props.children), _escSole(props.sidebar))) as unknown as ComponentFn<{
  sidebar: VNodeChild
}>

const after = (ms: number, then: () => VNodeChild): ComponentFn =>
  (async () => {
    await new Promise((done) => setTimeout(done, ms))

    return then()
  }) as unknown as ComponentFn

const Slow = after(20, () => h('b', null, 'content'))
const Leaves: ComponentFn = () => redirect('/login')
const Missing: ComponentFn = () => notFound()
const Side: ComponentFn = () => 'side'

async function answer(Content: ComponentFn, Sidebar: ComponentFn): Promise<{ status: number; page: string }> {
  const Page: ComponentFn = () =>
    h(
      NotFoundBoundary,
      { fallback: h('u', null, 'no such page') },
      h(Layout, { sidebar: h(Sidebar, null) }, h(Suspense, { fallback: h('i', null, 'loading') }, h(Content, null))),
    )
  const handler = createHandler({
    App: () => h(RouterView, null),
    // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- one page is asked for
    routes: [{ path: '/', component: Page }],
    mode: 'stream',
    clientEntry: '/entry.js',
  })
  const response = await handler(new Request('http://localhost/'))
  const html = await response.text()

  return { status: response.status, page: html.replace(/<script[^]*?<\/script>|<style[^]*?<\/style>|<!--[^>]*-->/g, '') }
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => void vi.restoreAllMocks())

it('the layout and the fallback, then the content', async () => {
  const { status, page } = await answer(Slow, Side)
  expect(status).toBe(200)
  expect(page).toContain('<i>loading</i><aside>side</aside></main>')
  expect(page).toContain('<template id="pyreon-t-0"><b>content</b></template>')
})

it.each([
  ['beside the content', Slow, Leaves],
  ['in the content', Leaves, Side],
])('a redirect %s is the answer', async (_where, Content, Sidebar) => {
  expect(await answer(Content, Sidebar)).toEqual({ status: 307, page: '' })
})

it.each([
  ['beside the content', Slow, Missing],
  ['in the content', Missing, Side],
])('a notFound() %s gives a 404 and nothing of the layout', async (_where, Content, Sidebar) => {
  const { status, page } = await answer(Content, Sidebar)
  expect(status).toBe(404)
  expect(page).toContain('<u>no such page</u>')
  expect(page).not.toMatch(/<main>|<b>|<i>/)
})

it('a redirect that the content comes to later leaves the page in the browser', async () => {
  const { status, page } = await answer(after(20, () => redirect('/login')), Side)
  expect(status).toBe(200)
  expect(page).toContain('<i>loading</i>')
  expect(page).toContain('<meta http-equiv="refresh" content="0;url=/login">')
})
