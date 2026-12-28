/**
 * @vitest-environment happy-dom
 *
 * `resetScope('user')` while a server-rendered page still waits for its
 * route's code, through the real `startClient`, router and reset: what the
 * document was given goes with that user, and the page comes back with the
 * data loaded after the reset.
 */
import { h } from '@pyreon/core'
import { resetScope } from '@pyreon/reactivity'
import { lazy, type RouteRecord, useLoaderData } from '@pyreon/router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startClient } from '../client'

let user = 'Ada'
let stop: (() => void) | null = null
/** Every text the page showed. */
let texts: string[] = []
const loader = vi.fn(async () => ({ name: user }))

/** Reads its data the moment it is built, as a page that never renders without it may. */
function Me() {
  const me = useLoaderData<{ name: string }>()

  return h('p', { title: me().name }, () => {
    texts.push(me().name)

    return me().name
  })
}

interface Page {
  container: HTMLElement
  node: Element
  start: () => void
  arrive: () => void
  fail: () => void
}

/** The page of Ada as the server wrote it. `stated`: a stored page, rendered at that query. */
function page(stated: string | null): Page {
  window.history.replaceState(null, '', '/me?tab=2')
  document.head.innerHTML = stated === null ? '' : `<meta name="pyreon-query" content="${stated}">`
  document.body.innerHTML = '<div id="app"><div data-pyreon-router-view><p title="Ada">Ada</p></div></div>'
  ;(window as unknown as Record<string, unknown>).__PYREON_LOADER_DATA__ = { '/me': { name: 'Ada' } }
  let arrive = (): void => {}
  let fail = (): void => {}
  const code = new Promise<{ default: typeof Me }>((resolve, reject) => {
    arrive = () => resolve({ default: Me })
    fail = () => reject(new Error('the code did not load'))
  })
  const container = document.getElementById('app')!
  const node = container.querySelector('p')!
  const routes: RouteRecord[] = [{ path: '/me', component: lazy(() => code), loader: loader as never }]

  return { container, node, start: () => void (stop = startClient({ routes })), arrive, fail }
}

/** That page, started, and waiting for the code of its route. */
function open(stated: string | null): Page {
  const opened = page(stated)
  opened.start()

  return opened
}

const isTakenOver = (container: HTMLElement) => vi.waitFor(() => expect(container.hasAttribute('data-pyreon-hydrated')).toBe(true))

beforeEach(() => {
  user = 'Ada'
  texts = []
  loader.mockClear()
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})

afterEach(async () => {
  stop?.()
  stop = null
  // The next test has a document of its own.
  await resetScope('test')
  vi.restoreAllMocks()
  delete (window as unknown as Record<string, unknown>).__PYREON_LOADER_DATA__
  document.cookie = 'pyreon_signed_out=; Path=/; Max-Age=-1'
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  window.history.replaceState(null, '', '/')
})

describe('startClient, reset while the page waits for its code', () => {
  it.each([
    ['a page of this address', null],
    ['a stored page of another query', ''],
  ])('%s is built again with the data of the next user', async (_, stated) => {
    const { container, node, arrive } = open(stated)
    await resetScope('user', { tabs: false })
    user = 'Grace'
    arrive()
    await isTakenOver(container)
    await vi.waitFor(() => expect(container.textContent).toBe('Grace'))

    expect(texts).not.toContain('Ada')
    expect(container.contains(node)).toBe(false)
    expect(container.querySelectorAll('p')).toHaveLength(1)
    // The reset shows the page again: the start does not load it a second time.
    expect(loader).toHaveBeenCalledTimes(1)
    expect(window.location.search).toBe('?tab=2')
  })

  it.each([null, ''])('the code may arrive while the reset still runs (stated query: %j)', async (stated) => {
    const { container, node, arrive } = open(stated)
    const reset = resetScope('user', { tabs: false })
    user = 'Grace'
    arrive()
    await reset
    await isTakenOver(container)
    await vi.waitFor(() => expect(container.textContent).toBe('Grace'))

    expect(texts).not.toContain('Ada')
    expect(container.contains(node)).toBe(false)
  })

  it.each(['during', 'after'])('a client that starts %s the reset leaves what the document came with', async (when) => {
    const { container, node, start, arrive } = page(null)
    const reset = resetScope('user', { tabs: false })
    user = 'Grace'
    if (when === 'after') await reset
    start()
    await reset
    arrive()
    await isTakenOver(container)
    await vi.waitFor(() => expect(container.textContent).toBe('Grace'))

    expect(texts).not.toContain('Ada')
    expect(container.contains(node)).toBe(false)
    expect(container.innerHTML).not.toContain('Ada')
  })

  it.each(['is over', 'runs'])('a page that loads after a sign-out starts for the next user, when a reset %s before it starts', async (when) => {
    document.cookie = 'pyreon_signed_out=1; Path=/'
    const { container, node, start, arrive } = page(null)
    const reset = resetScope('user', { tabs: false })
    user = 'Grace'
    if (when === 'is over') await reset
    start()
    await reset
    arrive()
    await isTakenOver(container)
    await vi.waitFor(() => expect(container.textContent).toBe('Grace'))

    expect(document.cookie).not.toContain('pyreon_signed_out')
    expect(texts).not.toContain('Ada')
    expect(container.contains(node)).toBe(false)
  })

  it.each([null, ''])('the markup goes too when the code fails to load (stated query: %j)', async (stated) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(window.location, 'reload').mockImplementation(() => {})
    const { container, node, fail } = open(stated)
    await resetScope('user', { tabs: false })
    fail()
    await vi.waitFor(() => expect(container.contains(node)).toBe(false))
    expect(container.textContent).not.toContain('Ada')
  })

  it('without a reset the markup is kept', async () => {
    const { container, node, arrive } = open(null)
    arrive()
    await isTakenOver(container)

    expect(container.querySelector('p')).toBe(node)
    expect(texts).toEqual(['Ada'])
    expect(loader).not.toHaveBeenCalled()
  })
})
