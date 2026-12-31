// @vitest-environment node
/**
 * What a key of `routeRules` is made of, and the one form in which the path of a request is compared with it and with
 * the patterns of the middleware.
 */
import { resolveRoute } from '@pyreon/router'
import { _readPath } from '@pyreon/router/internal'
import { describe, expect, it } from 'vitest'
import { cacheMiddleware } from '../cache'
import { validateZeroConfig } from '../config-validation'
import { createServer, type CreateServerOptions } from '../entry-server'
import { loggerMiddleware } from '../logger'
import { matchPattern } from '../pipeline'
import { rateLimitMiddleware } from '../rate-limit'
import { ruleSpecificity } from '../route-globs'
import { matchRouteRule, resolveRenderModeForPath, type RouteRules } from '../route-modes'
import { ruleKeyProblems } from '../rule-keys'
import type { RenderMode, ZeroConfig } from '../types'
import { zeroPlugin } from '../vite-plugin'

const page = (() => null) as unknown as CreateServerOptions['routes'][number]['component']

const says = (key: string, needed: string): string =>
  `\`routeRules["${key}"]\` has the name of a parameter or a \`*\` inside a name. A key has names, \`*\` for any one segment and \`**\` for any number. Write "${needed}".`

describe('a key has names, `*` and `**`', () => {
  it.each([
    ['/shop/:id', '/shop/*'],
    ['/shop/[id]', '/shop/*'],
    ['/shop/[id]/reviews/:page', '/shop/*/reviews/*'],
    ['/shop/item-[id]', '/shop/*'],
    ['/files/[...path]', '/files/**'],
    ['/files/[[path]]', '/files/**'],
    ['/files/:path*', '/files/**'],
    ['/files/:path?', '/files/**'],
    ['/docs-*', '/*'],
    ['/docs/*.html', '/docs/*'],
    ['/a/***', '/a/*'],
    ['/a/x%2A', '/a/*'],
  ])('%s: the build, `zero dev` and the server stop and name the key to write', (key, needed) => {
    const config = { routeRules: { '/about': { renderMode: 'spa' }, [key]: { frame: 'deny' } } } satisfies ZeroConfig
    expect(ruleKeyProblems(config.routeRules)).toEqual([says(key, needed)])
    expect(() => validateZeroConfig(config)).toThrow(says(key, needed))
    expect(() => zeroPlugin(config)).toThrow(says(key, needed))
    expect(() => createServer({ routes: [], config })).toThrow(`[Pyreon] ${says(key, needed)}`)
    // The key it names is one.
    expect(ruleKeyProblems({ [needed]: {} })).toEqual([])
  })

  it('a name has any other sign', () => {
    const names = ['about', 'v1.2', 'a b', 'café', 'caf%C3%A9', '@acme', 'a_b', 'a-b', '~me', 'Talk:Main', 'c++', 'what?', 'a[]', 'b]a[', '東京']
    const rules: RouteRules = Object.fromEntries(['/', '/*', '/**', '/**/a/*', ...names.map((name) => `/${name}`)].map((key) => [key, { renderMode: 'spa' as const }]))
    expect(ruleKeyProblems(rules)).toEqual([])
    expect(() => validateZeroConfig({ routeRules: rules })).not.toThrow()
    expect(ruleKeyProblems(undefined)).toEqual([])
  })
})

describe('the path of a request is compared as a person reads it', () => {
  // As it is written, as a browser sends it, and with every sign encoded.
  const NAMES = [
    ['café', 'caf%C3%A9', 'caf%c3%a9', '%63af%C3%A9'],
    ['a b', 'a%20b'],
    ['@acme', '%40acme'],
    ['東京', '%E6%9D%B1%E4%BA%AC'],
    ['a+b', 'a%2Bb'],
    ['about', '%61bout'],
    ['100%', '100%25'],
    ['a%2Fb', 'a%2fb'],
    ['a%2Bb%2Cc', 'a%2bb%2cc'],
  ]

  it('with a key of `routeRules`, whichever form either has', () => {
    for (const forms of NAMES) {
      for (const key of forms) {
        const rules: RouteRules = { [`/${key}/**`]: { renderMode: 'spa' }, '/**': { renderMode: 'ssg' } }
        for (const form of forms) for (const path of [`/${form}`, `/${form}/x`, `//${form}//x`]) expect([key, path, matchRouteRule(rules, path, 'renderMode')?.glob]).toEqual([key, path, `/${key}/**`])
        expect(matchRouteRule(rules, '/other', 'renderMode')?.glob).toBe('/**')
      }
      // For the same pages, so of the same rank.
      expect(new Set(forms.map((form) => ruleSpecificity(`/${form}/*`))).size).toBe(1)
    }
  })

  it('with the names in the address of a route middleware', () => {
    for (const forms of NAMES) {
      for (const pattern of forms) {
        for (const form of forms) expect([pattern, form, matchPattern(`/${pattern}/:id`, `/${form}/7`)]).toEqual([pattern, form, true])
        expect(matchPattern(`/${pattern}/:id`, '/other/7')).toBe(false)
      }
    }
  })

  it('with the patterns of the rate limit, of the cache headers and of the log', async () => {
    for (const forms of NAMES) {
      for (const pattern of forms) {
        const logged: string[] = []
        const handler = createServer({
          routes: [{ path: '/:first/:second', component: page }],
          middleware: [
            loggerMiddleware({ skip: [`/${pattern}/`], format: (entry) => (logged.push(entry.path), null) }),
            rateLimitMiddleware({ max: 100, include: [`/${pattern}/*`] }),
            cacheMiddleware({ rules: [{ match: `/${pattern}/*`, control: 'private, max-age=7' }] }),
          ],
          config: { mode: 'ssr' },
        })
        const get = (path: string): Promise<Response> => handler(new Request(`http://localhost${path}`))
        for (const form of forms) {
          const path = new URL(`http://localhost/${form}/x`).pathname
          // An address that has a canonical form leads there first.
          const first = await get(path)
          const location = first.headers.get('location')
          const answer = location === null ? first : await get(new URL(location, 'http://localhost').pathname)
          expect([pattern, path, answer.status, answer.headers.get('x-ratelimit-limit'), answer.headers.get('cache-control')]).toEqual([pattern, path, 200, '100', 'private, max-age=7'])
        }
        expect(logged).toEqual([])
        const other = await get('/other/x')
        expect([other.headers.get('x-ratelimit-limit'), other.headers.get('cache-control'), logged]).toEqual([null, expect.not.stringContaining('max-age=7'), ['/other/x']])
      }
    }
  })

  it('a letter that is written as two signs, as in the name of a file: what the app wrote has one form, an address is as it came', () => {
    const [one, two] = ['caf\u00e9', 'cafe\u0301']
    const sent = [one, two].map((name) => encodeURIComponent(name)) as [string, string]
    for (const name of [one, two, ...sent]) {
      const rules: RouteRules = { [`/${name}/*`]: { renderMode: 'spa' } }
      expect([name, ...sent.map((form) => matchRouteRule(rules, `/${form}/x`, 'renderMode')?.value)]).toEqual([name, 'spa', undefined])
      // The same text is the same name for the middleware of a route.
      expect([name, ...sent.map((form) => matchPattern(`/${name}/*`, `/${form}/x`))]).toEqual([name, true, name === sent[1]])
    }
  })

  it('two names never have the same text', () => {
    for (const [one, other] of [['a%2Fb', 'a%252Fb'], ['a%2Ab', 'a%252Ab'], ['100%25', '100%2525'], ['caf%E9', 'caf%C3%A9'], ['a', 'A']] as const) {
      expect([one, other, _readPath(one) === _readPath(other)]).toEqual([one, other, false])
      expect(matchRouteRule({ [`/${one}`]: { renderMode: 'spa' } }, `/${other}`, 'renderMode')).toBeUndefined()
    }
  })

  it('a sign of a pattern that is encoded is a part of a name', async () => {
    const handler = createServer({
      routes: [{ path: '/:first/:second', component: page }],
      middleware: [rateLimitMiddleware({ max: 100, include: ['/one/%2A'] }), cacheMiddleware({ rules: [{ match: '/one/%2A', control: 'private, max-age=7' }] })],
      config: { mode: 'ssr' },
    })
    const headersAt = async (path: string): Promise<unknown[]> => {
      const { headers } = await handler(new Request(`http://localhost${path}`))

      return [headers.get('x-ratelimit-limit'), headers.get('cache-control') === 'private, max-age=7']
    }
    expect(await headersAt('/one/%2A')).toEqual(['100', true])
    expect(await headersAt('/one/*')).toEqual(['100', true])
    expect(await headersAt('/one/two')).toEqual([null, false])
    expect(matchPattern('/%3Aid', '/7')).toBe(false)
    expect(matchPattern('/%3Aid', '/%3Aid')).toBe(true)
  })

  it('a name that does not decode counts as it is written, for the rules and for the router', () => {
    const routes: CreateServerOptions['routes'] = [{ path: '/blog/:slug', component: page }]
    for (const name of ['caf%C3%A9', 'a%20b', '%40acme', 'a%2Fb', 'a%252Fb', '100%25', 'caf%E9', '100%', '%zz', '%C3x', 'caf%E9%20b']) {
      // The text has two signs that stay encoded; the param is the name itself.
      const param = resolveRoute(`/blog/${name}`, routes).params['slug'] as string
      expect([name, _readPath(name)]).toEqual([name, param.replaceAll('%', '%25').replaceAll('/', '%2F')])
      expect(_readPath(_readPath(name))).toBe(_readPath(name))
      expect([name, matchRouteRule({ [`/blog/${name}`]: { renderMode: 'spa' } }, `/blog/${name}`, 'renderMode')?.value]).toEqual([name, 'spa'])
      expect([name, matchRouteRule({ '/blog/*': { renderMode: 'spa' } }, `/blog/${name}`, 'renderMode')?.value]).toEqual([name, 'spa'])
    }
  })

  it('the name of the file of a page is the address of the page', () => {
    const keys = ['/', '/docs', '/docs/index.html', '/docs/*', '/docs/*/*', '/docs/**', '/**', '/*', '/*/b']
    for (const one of keys) {
      for (const other of keys) {
        const rules: RouteRules = { [one]: { renderMode: 'spa' }, [other]: { renderMode: 'ssr' } }
        for (const path of ['', '/docs', '/docs/a', '/docs/a/b', '/x/b']) {
          expect([one, other, path, matchRouteRule(rules, `${path}/index.html`, 'renderMode')]).toEqual([one, other, path, matchRouteRule(rules, path || '/', 'renderMode')])
        }
      }
    }
  })
})

it('a key has the same meaning however the address is written', async () => {
  const rendered: string[] = []
  const at = (path: string): CreateServerOptions['routes'][number] => ({ path, component: page, loader: () => void rendered.push(path) })
  const handler = createServer({
    routes: ['/účet', '/@me', '/ucet', '/kept'].map(at),
    middleware: [rateLimitMiddleware({ max: 1, windowMs: 60_000, include: ['/účet'], key: () => 'one', onLimit: () => new Response('later', { status: 429 }) })],
    config: { mode: 'isr', isr: { revalidate: 60 }, routeRules: { '/účet': { renderMode: 'ssr' }, '/@me': { renderMode: 'ssr' }, '/ucet': { renderMode: 'ssr' } } },
  })
  const twice = async (path: string): Promise<unknown[]> => {
    rendered.length = 0
    const answers: unknown[] = []
    for (let i = 0; i < 2; i++) {
      const answer = await handler(new Request(`http://localhost${path}`))
      await answer.text()
      answers.push(answer.status, answer.headers.get('x-isr-cache'))
    }

    return [path, ...answers, rendered.length]
  }
  expect(await twice('/kept')).toEqual(['/kept', 200, 'MISS', 200, 'HIT', 1])
  for (const path of ['/ucet', '/@me', '/%40me']) expect(await twice(path)).toEqual([path, 200, null, 200, null, 2])
  // The rule of the limit is for the page too.
  expect(await twice('/%C3%BA%C4%8Det')).toEqual(['/%C3%BA%C4%8Det', 200, null, 429, null, 1])
})

describe('an encoded `/`', () => {
  const routes: CreateServerOptions['routes'] = [
    { path: '/files/:path*', component: page },
    { path: '/kept/:path*', component: page, meta: { renderMode: 'isr' } },
  ] as CreateServerOptions['routes']
  const modeOf = (path: string, appMode: RenderMode, routeRules: RouteRules): RenderMode => resolveRenderModeForPath(routes, path, appMode, routeRules)

  it('is no boundary for a key, and a page is only kept where it would be as one too', () => {
    const rules: RouteRules = { '/files/**': { renderMode: 'isr' }, '/files/own/**': { renderMode: 'ssr' }, '/files/own/open': { renderMode: 'isr' } }
    for (const app of ['ssr', 'isr'] as const) {
      const modes = ['/files/a', '/files/a%2Fb', '/files/own/a', '/files/own%2Fa', '/files/own%2fa', '/files/own/open', '/files/own%2Fopen'].map((path) => modeOf(path, app, rules))
      expect(modes).toEqual(['isr', 'isr', 'ssr', 'ssr', 'ssr', 'isr', 'isr'])
    }
    // With the mode of the app in place of the first rule.
    expect(modeOf('/files/own%2Fa', 'isr', { '/files/own/**': { renderMode: 'ssr' } })).toBe('ssr')
    expect(modeOf('/files/own%2Fa', 'ssr', { '/files/own/**': { renderMode: 'isr' } })).toBe('ssr')
    // What the route file says is about the route.
    expect(modeOf('/kept/own%2Fa', 'ssr', { '/kept/**': { renderMode: 'ssr' } })).toBe('isr')
  })

  it('on the server', async () => {
    const handler = createServer({ routes, config: { mode: 'ssr', isr: { revalidate: 60 }, routeRules: { '/files/**': { renderMode: 'isr' }, '/files/own/**': { renderMode: 'ssr' }, '/files/café/**': { renderMode: 'ssr' } } } })
    const twice = async (path: string): Promise<(string | null)[]> => {
      const states: (string | null)[] = []
      for (let i = 0; i < 2; i++) {
        const answer = await handler(new Request(`http://localhost${path}`))
        await answer.text()
        states.push(answer.headers.get('x-isr-cache'))
      }

      return states
    }
    expect(await twice('/files/a')).toEqual(['MISS', 'HIT'])
    expect(await twice('/files/a%2Fb')).toEqual(['MISS', 'HIT'])
    for (const path of ['/files/own/a', '/files/own%2Fa', '/files/caf%C3%A9/a', '/files/caf%C3%A9%2Fa']) expect([path, await twice(path)]).toEqual([path, [null, null]])
  })
})
