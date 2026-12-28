/**
 * @vitest-environment happy-dom
 *
 * Image, Script and Link do what they do at mount also in a page that is an async
 * component, opened by a navigation in the browser: the hooks of an async component
 * itself never run, those of the components inside it do.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { HeadProvider } from '@pyreon/head'
import { createRouter, Link, RouterProvider, RouterView } from '@pyreon/router'
import { mount } from '@pyreon/runtime-dom'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { Image } from '../image'
import { Script } from '../script'

/** Every element that is watched comes into view at once. */
class SimpleObserver {
  constructor(private seen: IntersectionObserverCallback) {}

  observe(): void {
    queueMicrotask(() =>
      this.seen([{ isIntersecting: true } as IntersectionObserverEntry], this as never),
    )
  }

  disconnect(): void {}
}

beforeAll(() => vi.stubGlobal('IntersectionObserver', SimpleObserver))
afterAll(() => vi.unstubAllGlobals())

const later = (ms = 0) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const content = () =>
  h(
    'main',
    null,
    h(Image, { src: '/lazy.jpg', alt: '', width: 4, height: 3 }),
    h(Image, {
      src: '/first.jpg',
      alt: '',
      width: 4,
      height: 3,
      priority: true,
      srcset: '/first-640.jpg 640w',
    }),
    h(Script, { src: '/after.js' }),
    h(Script, { src: '/in-view.js', strategy: 'onViewport' }),
    h(Link, { to: '/b', prefetch: 'viewport' }, 'b'),
  )

const pages: Record<string, ComponentFn> = {
  'a page': content,
  'an async page': (async () => {
    await later()
    return content()
  }) as unknown as ComponentFn,
}

it.each(Object.keys(pages))('%s that a navigation opens', async (name) => {
  document.head.replaceChildren()
  const prefetched = vi.fn(() => Promise.resolve(null))
  const router = createRouter({
    mode: 'memory',
    url: '/',
    routes: [
      { path: '/', component: () => h('p', null, 'start') },
      { path: '/a', component: pages[name]! },
      {
        path: '/b',
        component: () => h('p', null, 'b'),
        prefetchLoader: true,
        loader: prefetched,
      },
    ],
  })
  const root = document.body.appendChild(document.createElement('div'))
  const app = h(HeadProvider, null, h(RouterView, null))
  const end = mount(h(RouterProvider, { router }, app), root)
  await router.push('/a')
  await vi.waitFor(() => expect(root.querySelector('main')).not.toBeNull())
  await later(20)

  expect([...root.querySelectorAll('img')].map((el) => el.getAttribute('src'))).toEqual([
    '/lazy.jpg',
    '/first.jpg',
  ])
  expect([...document.head.querySelectorAll('script')].map((el) => el.getAttribute('src'))).toEqual(
    ['/after.js', '/in-view.js'],
  )
  expect(document.head.querySelector('link[rel=preload]')?.getAttribute('href')).toBe('/first.jpg')
  expect(prefetched).toHaveBeenCalledTimes(1)
  end()
  root.remove()
})
