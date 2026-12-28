/**
 * @vitest-environment happy-dom
 *
 * A stored page (ISR, SSG) opened at another query than it was rendered with,
 * through the real `startClient` and router. With the hydration of such a page
 * in the build it keeps its markup; compiled out (`__ZERO_STORED_PAGES__`
 * false) it is rendered afresh. Both end at the address, with its data.
 */
import { h } from '@pyreon/core'
import { defineSearch, type RouteRecord, useLoaderData, useSearch } from '@pyreon/router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startClient } from '../client'

const flags = globalThis as { __ZERO_STORED_PAGES__?: boolean; __ZERO_HYDRATE__?: boolean }
const read = (raw: Record<string, unknown>) => ({ page: Number(raw.page ?? 1) })
const loader = vi.fn(({ search }: { search: { page: number } }) => `rows of ${search.page}`)

let stop: (() => void) | null = null
/** Every text the page showed, the server's first. */
let texts: string[] = []

function List() {
  const search = useSearch<typeof read>()
  const rows = useLoaderData<string>()

  return h('p', null, () => {
    const text = `${search().page} - ${rows()}`
    texts.push(text)

    return text
  })
}

const routes: RouteRecord[] = [{ path: '/list', component: List, search: defineSearch(read), loader: loader as never }]

/** The page stored for `/list` (page 1), opened at `address`. */
function open(address: string, stated: string, table: RouteRecord[] = routes): { container: HTMLElement; node: Element } {
  window.history.replaceState(null, '', address)
  texts = []
  document.head.innerHTML = `<meta name="pyreon-query" content="${stated}">`
  document.body.innerHTML = '<div id="app"><div data-pyreon-router-view><p>1 - rows of 1</p></div></div>'
  ;(window as unknown as Record<string, unknown>).__PYREON_LOADER_DATA__ = { '/list': 'rows of 1' }
  const container = document.getElementById('app')!
  const node = container.querySelector('p')!
  stop = startClient({ routes: table })

  return { container, node }
}

const warned = (): string[] => vi.mocked(console.warn).mock.calls.map(String).filter((text) => text.includes('rendered once for several addresses'))

beforeEach(() => {
  loader.mockClear()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})

afterEach(() => {
  stop?.()
  stop = null
  vi.restoreAllMocks()
  delete flags.__ZERO_STORED_PAGES__
  delete flags.__ZERO_HYDRATE__
  delete (window as unknown as Record<string, unknown>).__PYREON_LOADER_DATA__
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  window.history.replaceState(null, '', '/')
})

describe('startClient on a stored page', () => {
  it.each([
    ['a build with stored pages keeps the markup', true, true],
    ['outside a zero build too', undefined, true],
    ['a build without them renders it afresh', false, false],
  ])('%s, and shows the address', async (_, flag, keeps) => {
    if (flag !== undefined) flags.__ZERO_STORED_PAGES__ = flag
    const { container, node } = open('/list?page=3#row', '')
    await vi.waitFor(() => expect(container.textContent).toBe('3 - rows of 3'))

    // Page 3 is never shown with the rows of page 1, nor without its own.
    expect(texts).toEqual([...(keeps ? ['1 - rows of 1'] : []), '3 - rows of 3'])
    expect(window.location.hash).toBe('#row')
    // The browser went to it when the page opened.
    expect(window.scrollTo).not.toHaveBeenCalled()

    expect(container.querySelector('p') === node).toBe(keeps)
    expect(container.querySelectorAll('p')).toHaveLength(1)
    expect(loader).toHaveBeenCalledTimes(1)
    expect(window.location.search).toBe('?page=3')
    // The markup that goes is said once, with what to do about it.
    expect(warned()).toHaveLength(keeps ? 0 : 1)
    if (!keeps) expect(warned()[0]).toContain("`export const renderMode = 'isr'`")
  })

  it('at a query that means the same loads nothing', async () => {
    const { container, node } = open('/list?utm_source=mail', '')
    await vi.waitFor(() => expect(container.hasAttribute('data-pyreon-hydrated')).toBe(true))
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(container.querySelector('p')).toBe(node)
    expect(loader).not.toHaveBeenCalled()
    expect(window.location.search).toBe('?utm_source=mail')
  })

  it('whose search refuses the address gives way to the page of the address, with its data', async () => {
    const strict = (raw: Record<string, unknown>) => {
      if (raw.page === undefined) throw new Error('no page')

      return { page: Number(raw.page) }
    }
    const Missing = () => {
      const text = useLoaderData<string>()

      return h('b', null, () => `missing: ${text()}`)
    }
    const { container } = open('/list', '?page=1', [
      { path: '/list', component: List, search: defineSearch(strict), loader: loader as never },
      { path: '*', component: Missing, loader: (async () => 'its data') as never },
    ])
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(container.textContent).toBe('missing: its data')
  })

  it('that has no markup is mounted, and loads the data of its address', async () => {
    window.history.replaceState(null, '', '/list?page=3#row')
    texts = []
    document.head.innerHTML = '<meta name="pyreon-query" content="">'
    document.body.innerHTML = '<div id="app"></div>'
    ;(window as unknown as Record<string, unknown>).__PYREON_LOADER_DATA__ = { '/list': 'rows of 1' }
    stop = startClient({ routes })
    await vi.waitFor(() => expect(document.body.textContent).toBe('3 - rows of 3'))
    expect(texts).not.toContain('3 - rows of 1')
    expect(window.location.hash).toBe('#row')
    // The browser went to it when the page opened.
    expect(window.scrollTo).not.toHaveBeenCalled()
  })

  it.each([true, false])('at the query it states hydrates at once, and loads nothing (stored pages in the build: %s)', async (flag) => {
    flags.__ZERO_STORED_PAGES__ = flag
    const { container, node } = open('/list', '')
    await vi.waitFor(() => expect(container.hasAttribute('data-pyreon-hydrated')).toBe(true))

    expect(container.querySelector('p')).toBe(node)
    expect(container.textContent).toBe('1 - rows of 1')
    expect(loader).not.toHaveBeenCalled()
    expect(warned()).toEqual([])
  })
})
