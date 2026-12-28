/**
 * @vitest-environment happy-dom
 *
 * What `<Link>` renders and does per kind of URL, through a real `mount()`:
 * target, rel, href and whether a click reaches the router.
 */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createRouter, Link, type LinkConfig, RouterProvider } from '../index'

const routes = [
  { path: '/', component: () => h('div', { id: 'home' }, 'home') },
  { path: '/about', component: () => h('div', { id: 'about' }, 'about') },
]

let host: HTMLElement
let stopNav: ((e: MouseEvent) => void) | null = null

beforeEach(() => {
  window.location.hash = ''
  host = document.createElement('div')
  document.body.appendChild(host)
  // Prevent a real navigation only for EXTERNAL (absolute / protocol-relative)
  // anchors — internal `/about` clicks stay on-page and must reach `<Link>`'s
  // delegated handler with `defaultPrevented === false`.
  stopNav = (e: MouseEvent) => {
    const a = (e.target as Element | null)?.closest?.('a')
    const href = a?.getAttribute('href') ?? ''
    if (/^(https?:|\/\/)/i.test(href)) e.preventDefault()
  }
  document.addEventListener('click', stopNav, true)
})

afterEach(() => {
  if (stopNav) document.removeEventListener('click', stopNav, true)
  stopNav = null
  host.remove()
  window.location.hash = ''
})

function mountLink(props: Record<string, unknown>, links?: LinkConfig) {
  const router = createRouter({ routes, mode: 'hash', ...(links ? { links } : {}) })
  mount(h(RouterProvider, { router }, h(Link, { ...props }, 'go')), host)
  const anchor = () => host.querySelector<HTMLAnchorElement>('a')!

  return { router, anchor }
}

describe('<Link> external-link detection', () => {
  it('external http(s) → target=_blank + secure rel, href verbatim', () => {
    const { anchor } = mountLink({ to: 'https://example.com/docs' })
    const a = anchor()
    expect(a.getAttribute('href')).toBe('https://example.com/docs')
    expect(a.getAttribute('target')).toBe('_blank')
    expect(a.getAttribute('rel')).toBe('noopener noreferrer')
  })

  it('protocol-relative //host → external new-tab', () => {
    const a = mountLink({ to: '//cdn.example.com/x' }).anchor()
    expect(a.getAttribute('target')).toBe('_blank')
    expect(a.getAttribute('rel')).toBe('noopener noreferrer')
  })

  it('internal path → no target/rel', () => {
    const a = mountLink({ to: '/about' }).anchor()
    expect(a.getAttribute('href')).toBe('#/about') // hash mode: the URL a new tab can open
    expect(a.getAttribute('target')).toBeNull()
    expect(a.getAttribute('rel')).toBeNull()
  })

  it('mailto: → plain <a>, no target', () => {
    const a = mountLink({ to: 'mailto:hi@example.com' }).anchor()
    expect(a.getAttribute('href')).toBe('mailto:hi@example.com')
    expect(a.getAttribute('target')).toBeNull()
  })
})

describe('<Link> to a script URL', () => {
  // As the browser reads the scheme: any case, control characters dropped.
  const urls = ['javascript:alert(1)', ' JavaScript:alert(1)', 'java\nscript:alert(1)', '\u0001vbscript:x', 'data:text/html,x']

  it.each(urls)('renders no href, no target, and a click does nothing: %j', (to) => {
    const { router, anchor } = mountLink({ to, target: undefined })
    const pushed: string[] = []
    router.push = async (path: unknown) => {
      pushed.push(String(path))

      return 'committed'
    }
    expect(anchor().hasAttribute('href')).toBe(false)
    expect(anchor().hasAttribute('target')).toBe(false)
    anchor().click()
    expect(pushed).toEqual([])
  })

  it.each([true, false])('external={%s} does not bring it back', (external) => {
    expect(mountLink({ to: 'javascript:alert(1)', external }).anchor().hasAttribute('href')).toBe(false)
  })
})

describe('<Link> config + overrides', () => {
  it('externalNewTab:false → external link has no target/rel', () => {
    const a = mountLink({ to: 'https://example.com' }, { externalNewTab: false }).anchor()
    expect(a.getAttribute('target')).toBeNull()
    expect(a.getAttribute('rel')).toBeNull()
  })

  it('externalRel override applied', () => {
    const a = mountLink({ to: 'https://example.com' }, { externalRel: 'noopener' }).anchor()
    expect(a.getAttribute('rel')).toBe('noopener')
  })

  it('external={false} forces a cross-origin URL internal (no target)', () => {
    const a = mountLink({ to: 'https://other.example.com/x', external: false }).anchor()
    expect(a.getAttribute('target')).toBeNull()
  })

  it('external={true} forces an internal path into a new-tab external link', () => {
    const a = mountLink({ to: '/about', external: true }).anchor()
    expect(a.getAttribute('target')).toBe('_blank')
    expect(a.getAttribute('rel')).toBe('noopener noreferrer')
  })

  it('target override wins; rel not auto-applied for _self', () => {
    const a = mountLink({ to: 'https://example.com', target: '_self' }).anchor()
    expect(a.getAttribute('target')).toBe('_self')
    expect(a.getAttribute('rel')).toBeNull()
  })

  it('rel override wins over the secure default', () => {
    const a = mountLink({ to: 'https://example.com', rel: 'sponsored' }).anchor()
    expect(a.getAttribute('rel')).toBe('sponsored')
  })
})

describe('<Link> navigation vs full-load', () => {
  // Spy on `router.push` so the assertion is the handler's DECISION (intercept
  // vs not), independent of happy-dom's async hashchange resolution.
  function mountWithPushSpy(props: Record<string, unknown>) {
    const router = createRouter({ routes, mode: 'hash' })
    const pushed: string[] = []
    router.push = async (path: unknown) => {
      pushed.push(String(path))

      return 'committed'
    }
    mount(h(RouterProvider, { router }, h(Link, { ...props }, 'go')), host)

    return { anchor: () => host.querySelector<HTMLAnchorElement>('a')!, pushed }
  }

  it('internal click → client router push', () => {
    const { anchor, pushed } = mountWithPushSpy({ to: '/about' })
    anchor().click()
    expect(pushed).toEqual(['/about'])
  })

  it('external click → router push NOT called (browser owns it)', () => {
    const { anchor, pushed } = mountWithPushSpy({ to: 'https://example.com' })
    anchor().click()
    expect(pushed).toEqual([])
  })
})

describe('<Link> aria-current', () => {
  // A conditional spread read `isExactActive()` once at setup, so the
  // attribute never moved after a client-side navigation.
  it('follows the active route after navigation', async () => {
    const router = createRouter({ routes, mode: 'hash' })
    mount(
      h(
        RouterProvider,
        { router },
        h(Link, { to: '/' }, 'home'),
        h(Link, { to: '/about' }, 'about'),
      ),
      host,
    )
    const [home, about] = Array.from(host.querySelectorAll('a'))
    expect(home!.getAttribute('aria-current')).toBe('page')
    expect(about!.hasAttribute('aria-current')).toBe(false)
    await router.push('/about')
    expect(about!.getAttribute('aria-current')).toBe('page')
    expect(home!.hasAttribute('aria-current')).toBe(false)
  })
})
