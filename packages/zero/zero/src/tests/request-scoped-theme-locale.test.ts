// @vitest-environment node
//
// #5069: the theme (`colorMode`, `setColorMode`, `setSSRColorModeDefault`) and the
// fallback locale (`localeSignal`) were module signals, so a
// server-side write during one request was rendered for whichever request
// read them next. They are per request on the server now: a write inside a
// request is that request's only, and a default set outside any request (at
// startup) is every request's default and is never overwritten by one.
// Driven through real handlers with overlapping requests, string and stream.
import { type ComponentFn, h, reportError, useColorMode } from '@pyreon/core'
import { lazy, RouterView } from '@pyreon/router'
import { createHandler, currentRequest } from '@pyreon/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { localeSignal, switchLocale, useLocale } from '../i18n-routing'
import { _registerI18nConfig } from '../internal'
import { Meta } from '../meta'
import { createServer } from '../server'
import { resolvedColorMode, setSSRColorModeDefault, setColorMode, colorMode } from '../color-mode'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Sets this request's theme / SSR default / locale from its headers, then
 * awaits (so other requests run and set theirs) before reading them back.
 */
const Page: ComponentFn = (async () => {
  const req = currentRequest()
  const t = req?.headers.get('x-theme')
  if (t === 'light' || t === 'dark' || t === 'system') setColorMode(t)
  const d = req?.headers.get('x-ssr-default')
  if (d === 'light' || d === 'dark') setSSRColorModeDefault(d)
  const l = req?.headers.get('x-locale')
  if (l) localeSignal.set(l)
  await sleep(Number(req?.headers.get('x-delay') ?? 0))

  return h('p', null, `theme=${colorMode()};resolved=${resolvedColorMode()};locale=${useLocale()}`)
}) as unknown as ComponentFn

const routes = [{ path: '/', component: Page }]
const App = () => h(RouterView, null)

const ENTRIES = {
  'createHandler string': () => createHandler({ App, routes }),
  'createHandler stream': () => createHandler({ App, routes, mode: 'stream' }),
  'zero ssr string': () => createServer({ routes, config: { mode: 'ssr', ssr: { mode: 'string' } } }),
  'zero ssr stream': () => createServer({ routes, config: { mode: 'ssr', ssr: { mode: 'stream' } } }),
} as const

type Entry = keyof typeof ENTRIES

function visit(headers: Record<string, string>): Request {
  return new Request('http://x/', { headers })
}

const bodyOf = (html: string) => html.match(/<p>[^<]*<\/p>/)?.[0] ?? html.slice(0, 120)

afterEach(() => {
  vi.restoreAllMocks()
  // Outside any request: the process defaults.
  setColorMode('system')
  setSSRColorModeDefault('light')
  localeSignal.set('en')
})

it('overlapping requests: <Meta favicon> names the icon of the request’s own theme', async () => {
  const IconPage: ComponentFn = (async () => {
    const own = currentRequest()?.headers.get('x-theme')
    if (own === 'light' || own === 'dark') setColorMode(own)
    await sleep(Number(currentRequest()?.headers.get('x-delay')))

    return h(Meta, { favicon: { source: './icon.svg', darkSource: './dark.svg' } })
  }) as unknown as ComponentFn
  const handler = createHandler({ App, routes: [{ path: '/', component: IconPage }] })
  const requests = [
    visit({ 'x-theme': 'dark', 'x-delay': '30' }),
    visit({ 'x-theme': 'light', 'x-delay': '0' }),
    visit({ 'x-delay': '15' }),
  ]
  const pages = await Promise.all(requests.map(async (request) => (await handler(request)).text()))
  const mediaOf = (html: string) =>
    ['light', 'dark'].map((mode) => html.match(new RegExp(`<link[^>]*favicon-${mode}\\.svg[^>]*>`))?.[0].match(/media="([^"]*)"/)?.[1])

  expect(pages.map(mediaOf)).toEqual([
    ['not all', 'all'],
    ['all', 'not all'],
    ['(prefers-color-scheme: light)', '(prefers-color-scheme: dark)'],
  ])
})

describe.each(Object.keys(ENTRIES) as Entry[])('%s', (entry) => {
  it('overlapping requests: each renders its own theme and locale, never another’s', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const handler = ENTRIES[entry]()
    const requests = [
      visit({ 'x-theme': 'dark', 'x-locale': 'de', 'x-delay': '30' }),
      visit({ 'x-theme': 'light', 'x-locale': 'fr', 'x-delay': '0' }),
      visit({ 'x-delay': '15' }),
      visit({ 'x-ssr-default': 'dark', 'x-locale': 'cs', 'x-delay': '5' }),
      visit({ 'x-delay': '1' }),
    ]
    const bodies = await Promise.all(requests.map(async (r) => bodyOf(await (await handler(r)).text())))
    expect(bodies).toEqual([
      '<p>theme=dark;resolved=dark;locale=de</p>',
      '<p>theme=light;resolved=light;locale=fr</p>',
      '<p>theme=system;resolved=light;locale=en</p>',
      '<p>theme=system;resolved=dark;locale=cs</p>',
      '<p>theme=system;resolved=light;locale=en</p>',
    ])
    // No request wrote the process defaults.
    expect([colorMode(), resolvedColorMode(), localeSignal()]).toEqual(['system', 'light', 'en'])
  })

  it('a default set at startup is every request’s, and no request overwrites it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    setSSRColorModeDefault('dark')
    localeSignal.set('de')
    const handler = ENTRIES[entry]()
    const bodies = await Promise.all(
      [
        visit({ 'x-ssr-default': 'light', 'x-locale': 'fr', 'x-delay': '10' }),
        visit({ 'x-delay': '20' }),
        visit({ 'x-theme': 'light', 'x-delay': '0' }),
      ].map(async (r) => bodyOf(await (await handler(r)).text())),
    )
    expect(bodies).toEqual([
      '<p>theme=system;resolved=light;locale=fr</p>',
      '<p>theme=system;resolved=dark;locale=de</p>',
      '<p>theme=light;resolved=light;locale=de</p>',
    ])
    expect([colorMode(), resolvedColorMode(), localeSignal()]).toEqual(['system', 'dark', 'de'])
  })
})

/** Shows the mode of the whole framework beside the theme of zero. */
const Modes: ComponentFn = (() => {
  const own = currentRequest()?.headers.get('x-theme')
  if (own === 'light' || own === 'dark') setColorMode(own)
  const fallback = currentRequest()?.headers.get('x-ssr-default')
  if (fallback === 'light' || fallback === 'dark') setSSRColorModeDefault(fallback)

  return h('p', null, `${resolvedColorMode()} ${useColorMode()()}`)
}) as unknown as ComponentFn

it.each(['string', 'stream'] as const)('%s: a page that is not light says so in its head, and useColorMode agrees', async (mode) => {
  const handler = createHandler({ App, routes: [{ path: '/', component: Modes }], mode })
  const requests = [{ 'x-theme': 'dark' }, {}, { 'x-ssr-default': 'dark' }, { 'x-theme': 'light', 'x-ssr-default': 'dark' }]
  const pages = await Promise.all(requests.map(async (headers) => (await handler(visit(headers as never))).text()))
  expect(pages.map(bodyOf)).toEqual(['<p>dark dark</p>', '<p>light light</p>', '<p>dark dark</p>', '<p>light light</p>'])
  const tag = '<meta name="pyreon-color-mode" content="dark">'
  expect(pages.map((html) => html.slice(0, html.indexOf('</head>')).split(tag).length - 1)).toEqual([1, 0, 1, 0])
})

describe('page markup in the registry slot', () => {
  it('a non-function `__PYREON_REQUEST_REGISTRY__` (a named element in a browser) is no request: the module signals answer', () => {
    const host = globalThis as { __PYREON_REQUEST_REGISTRY__?: unknown }
    const saved = host.__PYREON_REQUEST_REGISTRY__
    host.__PYREON_REQUEST_REGISTRY__ = { id: '__PYREON_REQUEST_REGISTRY__' }
    try {
      expect(() => setColorMode('dark')).not.toThrow()
      expect(colorMode()).toBe('dark')
      expect(() => localeSignal.set('de')).not.toThrow()
      expect(localeSignal()).toBe('de')
    } finally {
      host.__PYREON_REQUEST_REGISTRY__ = saved
    }
  })
})

// A route module's top-level code is startup code, also when the first request
// that reaches the route is what loads it: on Node a module first imported
// during a request evaluates inside that request's async context, so its
// `setSSRColorModeDefault('dark')` was request 1's only, and its
// `registerErrorHandler` was removed when request 1 ended. Route modules are
// loaded outside the request (`__PYREON_LOAD_OUTSIDE_REQUEST__`).
describe('a lazily loaded route module runs its top-level code for the process', () => {
  const LAZY = {
    'createHandler string': () => {
      const routes = [{ path: '/', component: lazy(() => import('./fixture-lazy-startup/page-a')) }]
      return { handler: createHandler({ App, routes }), tag: 'a', mod: () => import('./fixture-lazy-startup/page-a') }
    },
    'zero ssr stream': () => {
      const routes = [{ path: '/', component: lazy(() => import('./fixture-lazy-startup/page-b')) }]
      return {
        handler: createServer({ routes, config: { mode: 'ssr', ssr: { mode: 'stream' } } }),
        tag: 'b',
        mod: () => import('./fixture-lazy-startup/page-b'),
      }
    },
  } as const

  it.each(Object.keys(LAZY) as (keyof typeof LAZY)[])('%s: the default and the handler outlive the first request', async (entry) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { handler, tag, mod } = LAZY[entry]()
    const hits = ((globalThis as { __lazyStartupHits__?: string[] }).__lazyStartupHits__ ??= [])
    try {
      const bodies: string[] = []
      for (let i = 0; i < 3; i++) bodies.push(bodyOf(await (await handler(visit({}))).text()))
      expect(bodies).toEqual(['<p>theme=dark</p>', '<p>theme=dark</p>', '<p>theme=dark</p>'])
      hits.length = 0
      reportError({ component: 'after', phase: 'render', error: new Error('after'), timestamp: 0 })
      expect(hits).toEqual([`${tag}:after`])
    } finally {
      ;(await mod()).off()
    }
  })
})

describe('switchLocale on the server', () => {
  it('changes nothing (the URL decides a request’s locale) and warns in development', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    _registerI18nConfig({ locales: ['en', 'de'], defaultLocale: 'en' })
    try {
      await expect(switchLocale('de')).resolves.toBeUndefined()
      expect(localeSignal()).toBe('en')
      expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^\[Pyreon\] switchLocale\(\) does nothing on the server/))
      // Nor does a bad tag reject: `i18n.locale.set(params.locale)` in a render has nobody to await it, and an
      // unhandled rejection ends a Node process.
      await expect(switchLocale('fr')).resolves.toBeUndefined()
    } finally {
      _registerI18nConfig(undefined)
    }
  })
})
