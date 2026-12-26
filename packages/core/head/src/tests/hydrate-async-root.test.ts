/**
 * An async component at the root of the page, hydrated: the browser finds its
 * range by counting the components in front of it, as the server did (#5483).
 *
 * `renderWithHead` has a component of its own around the page, and an entry for
 * the browser has `<HeadProvider>` there, or nothing. Neither may be counted.
 */
import { type ComponentFn, h, type VNode } from '@pyreon/core'
import { hydrateRoot, onHydrationMismatch } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { HeadProvider } from '../index'
import { renderWithHead } from '../ssr'

const later = () => new Promise<void>((resolve) => setTimeout(resolve, 1))
const click = vi.fn()

const Button = () => h('button', { onClick: click }, 'go')

const Later = (async () => {
  await later()

  return h(Button, null)
}) as unknown as ComponentFn

const Nothing = () => null

/** Async on the server only, and without output in a browser. */
const serverText = (server: boolean): ComponentFn =>
  server ? ((async () => h('p', null, 'from the server')) as unknown as ComponentFn) : Nothing

const pages: Record<string, (server: boolean) => VNode> = {
  'the page itself': () => h(Later, null),
  'the root of a component': () => h(() => h(Later, null), null),
  'behind a component that renders nothing': () =>
    h(() => [h(Nothing, null), h(Later, null)], null),
  'one that only the server has, before a button': (server) =>
    h(() => [h(serverText(server), null), h(Button, null)], null),
}

const servers: Record<string, (page: VNode) => Promise<string>> = {
  renderWithHead: async (page) => (await renderWithHead(page)).html,
  renderToString,
}

describe('an async component at the root of the page', () => {
  const cases = Object.keys(servers).flatMap((server) =>
    [true, false].flatMap((provider) =>
      Object.keys(pages).map((page) => [server, provider, page] as const),
    ),
  )

  it.each(cases)('%s, <HeadProvider> in the browser: %s, %s', async (server, provider, name) => {
    const page = pages[name]!
    const root = document.createElement('div')
    document.body.append(root)
    root.innerHTML = await servers[server]!(page(true))
    const button = root.querySelector('button')
    const text = root.textContent
    const mismatches: unknown[] = []
    const stopReports = onHydrationMismatch((mismatch) => void mismatches.push(mismatch))

    const stop = hydrateRoot(root, provider ? h(HeadProvider, null, page(false)) : page(false))
    await later()
    await later()
    stopReports()
    click.mockClear()
    root.querySelector('button')!.click()

    expect(mismatches).toEqual([])
    expect(root.querySelector('button')).toBe(button)
    expect(root.textContent).toBe(text)
    expect(click).toHaveBeenCalledTimes(1)
    stop()
    root.remove()
  })
})
