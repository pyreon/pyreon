/**
 * Every prop of `<Link>`, and of a component built on `useLink()`, follows a value that
 * changes after mount, and so does what the route decides: the page then looks like a page
 * mounted with the new value (`@pyreon/test-utils/follows`). The package runs from source
 * with plain `jsx()`, as an app gets it from npm.
 */
import { h } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import type { Samples } from '@pyreon/test-utils/follows'
import { follows, pageOf, summary } from '@pyreon/test-utils/follows'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { LinkProps } from '../index'
import { createRouter, Link, RouterProvider, useLink } from '../index'

/** What the last mounted link asked for: navigations, code and loader data. */
const asked: string[] = []

/** IntersectionObserver whose elements come into view when the test says so. */
const watched = new Map<
  object,
  { seen: IntersectionObserverCallback; margin: string | undefined }
>()

class ManualObserver {
  constructor(
    private seen: IntersectionObserverCallback,
    private options?: IntersectionObserverInit,
  ) {}

  observe(): void {
    watched.set(this, { seen: this.seen, margin: this.options?.rootMargin })
  }

  disconnect(): void {
    watched.delete(this)
  }
}

/** Who took the last click. Nothing leaves the page: happy-dom would load the link's URL. */
let taker = ''

const stay = (event: Event): void => {
  taker = event.defaultPrevented ? 'the router goes' : 'the browser goes'
  event.preventDefault()
}

beforeAll(() => {
  vi.stubGlobal('IntersectionObserver', ManualObserver)
  window.addEventListener('click', stay)
})

afterAll(() => {
  vi.unstubAllGlobals()
  window.removeEventListener('click', stay)
})

const page = (path: string) => ({
  path,
  component: () => h('p', null, path),
  prefetchLoader: true,
  loader: () => {
    asked.push(`data ${path}`)
    return Promise.resolve(path)
  },
})

const routes = [page('/'), page('/a'), page('/a/one'), page('/b')]

/** Around a link: a router at `/a/one` that only writes down where it is sent. */
const around = (content: VNodeChild): VNodeChild => {
  asked.length = 0
  const router = createRouter({ routes, mode: 'memory', url: '/a/one' })
  const note = (what: string) => (path: string, options?: unknown) => {
    asked.push(`${what} ${path} ${JSON.stringify(options) ?? ''}`.trim())
    return Promise.resolve()
  }
  Object.assign(router, {
    push: note('push'),
    replace: note('replace'),
    preloadComponents: note('code'),
  })

  return h(RouterProvider, { router }, content)
}

const later = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5))

const send =
  (...types: string[]) =>
  async (root: HTMLElement): Promise<string> => {
    asked.length = 0
    const link = root.querySelector('a')!
    for (const type of types) {
      link.dispatchEvent(
        type === 'focus'
          ? new FocusEvent(type)
          : new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 }),
      )
      asked.push(type === 'click' ? taker : `after ${type}`)
    }
    await later()

    return asked.join('\n')
  }

const click = send('click')
const hover = send('mouseenter', 'mouseover', 'focus', 'touchstart')

const comeIntoView = async (): Promise<string> => {
  asked.length = 0
  const margins = [...watched.values()].map(({ margin }) => margin)
  for (const { seen } of [...watched.values()])
    {seen([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver)}
  await later()

  return [...margins, ...asked].join('\n')
}

const handlers = (type: string) => ({
  values: [() => asked.push('first handler'), () => asked.push('second handler')] as const,
  probe: send(...(type === 'mouseenter' ? ['mouseenter', 'mouseover'] : [type])),
})

interface Forwarded {
  style?: string
  id?: string
  title?: string
  'aria-label'?: string
  'data-kind'?: string
  onMouseEnter?: (event: MouseEvent) => void
  onFocus?: (event: FocusEvent) => void
  onTouchStart?: (event: TouchEvent) => void
}

type Named<Props> = { [Name in keyof Props as string extends Name ? never : Name]: Props[Name] }

// `ref` is not here: like that of an element it is read once (`link-dx.test.ts`).
const link: Samples<Omit<Named<LinkProps>, 'ref'> & Forwarded> = {
  to: { values: ['/a', '/b'], optional: false },
  replace: { values: [false, true], probe: click },
  scroll: { values: [true, false], probe: click },
  viewTransition: { values: [true, false], probe: click },
  activeClass: ['on', 'lit'],
  exactActiveClass: { values: ['on', 'lit'], with: { to: '/a/one' } },
  exact: [false, true],
  prefetch: { values: ['intent', 'none'], probe: hover },
  external: { values: [false, true], probe: click },
  target: ['_self', '_top'],
  rel: ['nofollow', 'author'],
  children: ['one', 'two'],
  class: ['one', 'two'],
  style: ['color: red', 'width: 2px'],
  id: ['one', 'two'],
  title: ['one', 'two'],
  'aria-label': ['one', 'two'],
  'data-kind': ['one', 'two'],
  onClick: handlers('click'),
  onMouseEnter: handlers('mouseenter'),
  onFocus: handlers('focus'),
  onTouchStart: handlers('touchstart'),
}

/** More of what one prop decides. */
const more: [string, Partial<Samples<Named<LinkProps>>>, Partial<Named<LinkProps>>][] = [
  [
    'the text of a link without children',
    { to: { values: ['/a', '/b'], optional: false } },
    { children: undefined },
  ],
  ['where a click goes', { to: { values: ['/a', '/b'], optional: false, probe: click } }, {}],
  [
    'a link that leaves the app',
    { to: { values: ['/a', 'https://other.example/x'], optional: false, probe: click } },
    {},
  ],
  [
    'a URL the guard refuses',
    { to: { values: ['/a', 'javascript:alert(1)'], optional: false, probe: click } },
    {},
  ],
  ['what a hover asks for', { to: { values: ['/a', '/b'], optional: false, probe: hover } }, {}],
  [
    'a hover over a link that leaves the app',
    { to: { values: ['/a', 'https://other.example/x'], optional: false, probe: hover } },
    {},
  ],
  [
    'what a link in view asks for',
    { to: { values: ['/a', '/b'], optional: false, probe: comeIntoView } },
    { prefetch: 'viewport' },
  ],
  [
    'a link in view that leaves the app',
    { to: { values: ['/a', 'https://other.example/x'], optional: false, probe: comeIntoView } },
    { prefetch: 'viewport' },
  ],
  [
    'prefetch: intent and viewport',
    { prefetch: { values: ['intent', 'viewport'], probe: comeIntoView } },
    {},
  ],
  [
    'prefetch: none and viewport',
    { prefetch: { values: ['none', 'viewport'], probe: comeIntoView } },
    {},
  ],
]

/** A component of an app built on `useLink()`, as compiled JSX reads it. */
const Own = (props: LinkProps & Forwarded): VNodeChild => {
  const own = useLink(props)
  const onIntent = (name: 'onMouseEnter' | 'onFocus' | 'onTouchStart') => (event: Event) => {
    ;(props[name] as ((event: Event) => void) | undefined)?.(event)
    own.prefetch()
  }

  return h(
    'a',
    {
      ref: own.ref,
      href: () => own.href(),
      class: () => own.classes(),
      target: () => own.target(),
      rel: () => own.rel(),
      style: () => props.style,
      id: () => props.id,
      title: () => props.title,
      'aria-label': () => props['aria-label'],
      'data-kind': () => props['data-kind'],
      onClick: own.navigate,
      onMouseEnter: onIntent('onMouseEnter'),
      onFocus: onIntent('onFocus'),
      onTouchStart: onIntent('onTouchStart'),
    },
    (() => props.children ?? props.to) as VNodeChild,
  )
}

describe.each([
  ['<Link>', Link],
  ['a component built on useLink()', Own],
] as const)('%s', (_name, component) => {
  it('follows every prop', async () => {
    expect(
      summary(await follows(component, link, { around, props: { to: '/a', children: 'go' } })),
    ).toEqual([])
  })

  it.each(more)('follows: %s', async (_case, samples, props) => {
    const findings = await follows(component, samples, {
      around,
      props: { to: '/a', children: 'go', ...props },
    })
    expect(summary(findings)).toEqual([])
  })

  it('follows the route', async () => {
    const show = async (from: string, to?: string): Promise<string> => {
      const router = createRouter({ routes, mode: 'memory', url: from })
      const root = document.body.appendChild(document.createElement('div'))
      const one = h(component as never, { to: '/a', activeClass: 'on' }, 'go')
      const end = mount(h(RouterProvider, { router }, one), root)
      if (to) await router.push(to)
      await later()
      const page = pageOf(root)
      end()
      root.remove()

      return page
    }
    expect(await show('/b', '/a')).toBe(await show('/a'))
    expect(await show('/a', '/b')).toBe(await show('/b'))
    expect(await show('/a', '/a/one')).toBe(await show('/a/one'))
  })
})
