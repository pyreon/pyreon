/**
 * @vitest-environment happy-dom
 *
 * When `<Link>` prefetches: hover, focus (keyboard) and touch start, unless
 * `prefetch="none"`. A prefetch adds nothing to `<head>`: a document prefetch
 * would make the server run the page's guards and loaders on a hover.
 */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { query } from '@pyreon/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRouter, Link, RouterProvider } from '../index'

let host: HTMLElement

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
})

afterEach(() => host.remove())

function mountLink(props: Record<string, unknown>) {
  const router = createRouter({ routes: [{ path: '/about', component: () => null }], mode: 'memory' })
  const warmed = vi.spyOn(router, 'preloadComponents').mockResolvedValue(true)
  mount(h(RouterProvider, { router }, h(Link, { to: '/about', ...props }, 'x')), host)

  return { warmed, a: query(host, 'a') }
}

describe('<Link prefetch>', () => {
  const triggers = [
    ['mouseenter', 'onMouseEnter'],
    ['focus', 'onFocus'],
    ['touchstart', 'onTouchStart'],
  ] as const

  it.each(triggers)('%s warms the code of the route, and the own handler still runs', (event, prop) => {
    const own = vi.fn<() => void>()
    const { warmed, a } = mountLink({ [prop]: own })
    a.dispatchEvent(new Event(event, { bubbles: event === 'touchstart' })) // as in a browser
    expect(warmed).toHaveBeenCalledWith('/about')
    expect(own).toHaveBeenCalledTimes(1)
    expect(document.head.querySelector('link')).toBeNull()
  })

  it.each(triggers)('prefetch="none": %s warms nothing', (event) => {
    const { warmed, a } = mountLink({ prefetch: 'none' })
    a.dispatchEvent(new Event(event, { bubbles: event === 'touchstart' })) // as in a browser
    expect(warmed).not.toHaveBeenCalled()
  })

  it('an external link is never prefetched', () => {
    const { warmed, a } = mountLink({ to: 'https://example.com/about' })
    a.dispatchEvent(new Event('mouseenter'))
    expect(warmed).not.toHaveBeenCalled()
  })
})
