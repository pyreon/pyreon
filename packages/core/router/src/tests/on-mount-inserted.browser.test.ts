/** `onMount` of a page runs when the page is in the document (#5537): the first page, a navigation, a lazy page. */
import { createRef, h, onMount } from '@pyreon/core'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { describe, expect, it } from 'vitest'
import { createRouter, lazy, RouterProvider, RouterView } from '../index'

interface Seen {
  name: string
  connected: boolean
  focused: boolean
  laidOut: boolean
}

function pages() {
  const seen: Seen[] = []
  const search = (name: string) => () => {
    const input = createRef<HTMLInputElement>()
    onMount(() => {
      const el = input.current as HTMLInputElement
      el.focus()
      seen.push({
        name,
        connected: el.isConnected,
        focused: document.activeElement === el,
        laidOut: el.offsetWidth > 0,
      })
    })

    return h('input', { ref: input })
  }
  // The hook belongs to a component INSIDE the page: the page's own root is inserted earlier.
  const page = (name: string) => () => h('section', null, h(search(name), null))
  const router = createRouter({
    url: '/',
    routes: [
      { path: '/', component: page('first') },
      { path: '/next', component: page('next') },
      { path: '/lazy', component: lazy(async () => page('lazy')) },
    ],
  })

  return { router, seen }
}

const inserted = (name: string): Seen => ({ name, connected: true, focused: true, laidOut: true })

describe('onMount of a routed page', () => {
  it('the first page, the page after a navigation, and a lazy page are in the document', async () => {
    const { router, seen } = pages()
    const { unmount } = mountInBrowser(h(RouterProvider, { router }, h('main', null, h(RouterView, null))))
    try {
      await expect.poll(() => seen.length).toBe(1)
      await router.push('/next')
      await expect.poll(() => seen.length).toBe(2)
      await router.push('/lazy')
      await expect.poll(() => seen.length).toBe(3)
      expect(seen).toEqual([inserted('first'), inserted('next'), inserted('lazy')])
    } finally {
      unmount()
      router.destroy()
    }
  })
})
