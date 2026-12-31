// @vitest-environment node
/**
 * The security headers of what is served WITHOUT the request pipeline: the
 * files a CDN serves from each adapter's own config, and the answers a
 * generated runner builds itself.
 *
 * Every host file is read back by a small model of its host's documented
 * matching (Cloudflare Pages: every matching rule, repeats joined with a comma,
 * `! Name` removes; Vercel: `routes` in order while `continue` is set) and must
 * give each URL exactly what the server gives it.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { _readPath } from '@pyreon/router/internal'
import type { RawResponse } from './runner-harness'
import { raw, startRunner, which } from './runner-harness'
import { seeded } from './random'
import { bunAdapter } from '../adapters/bun'
import { cloudflareAdapter } from '../adapters/cloudflare'
import { denoAdapter } from '../adapters/deno'
import {
  cloudflareHeaders,
  cloudflarePaths,
  portableHeaders,
  serverSnippet,
  vercelHeaderRoutes,
  vercelJsonNote,
  vercelSecurityRoutes,
  writeSecurityHeadersFile,
} from '../adapters/host-headers'
import type { Parts } from '../adapters/host-paths'
import { cloudflareForms, globOf, globParts, globTail, isEverything, sourceOfParts, splatParts, splatPattern, startOf, urlKinds, vercelParts, vercelPattern } from '../adapters/host-paths'
import { netlifyAdapter } from '../adapters/netlify'
import { nodeAdapter } from '../adapters/node'
import { declaredInHeadersFile, declaredInNetlifyToml, declaredInVercelJson, headersFile, NO_OWN_HEADERS, readOwnHeaders } from '../adapters/own-host-files'
import { SECURED_ANSWERS_RUNTIME, securityRuntime } from '../adapters/security-runtime'
import { staticAdapter } from '../adapters/static'
import { vercelAdapter } from '../adapters/vercel'
import { matchesServedPath } from '../route-globs'
import type { FramePolicy, SecurityPlan } from '../security-headers'
import { addSecurityHeaders, resolveSecurity } from '../security-headers'
import type { Adapter, ZeroConfig } from '../types'

const PARTNER = 'https://partner.example'

const RULES: ZeroConfig = {
  routeRules: {
    '/embed/**': { frame: ["'self'", PARTNER] },
    '/embed/admin': { frame: 'deny' },
    '/docs/*': { frame: 'same-origin' },
    '/open': { frame: false },
  },
}

/** Exact keys inside patterns that are for their pages too. */
const EXACT: ZeroConfig = {
  routeRules: {
    '/**': { frame: false },
    '/': { frame: 'deny' },
    '/embed/**': { frame: ["'self'", PARTNER] },
    '/embed': { frame: 'deny' },
    '/docs/*': { frame: false },
    '/docs': { frame: 'same-origin' },
  },
}

/** A key for pages, and one for the pages below them. */
const BELOW: ZeroConfig = { routeRules: { '/docs/*': { frame: 'deny' }, '/docs/*/*': { frame: [PARTNER] } } }

const FILES = [
  '/index.html', '/404.html', '/robots.txt', '/open.html', '/open/index.html',
  '/embed/index.html', '/embed/a/b/index.html', '/embed/admin/index.html', '/docs/intro/index.html', '/docs/intro/deep/index.html',
]

const URLS = ['/', '/about', '/robots.txt', '/open', '/open/', '/embed', '/embed/', '/embed/a/b/', '/embed/admin', '/embed/admin/', '/docs/intro/', '/docs/intro/deep/', '/docs']

const planOf = (config: ZeroConfig): SecurityPlan => resolveSecurity(config) as SecurityPlan

<<<<<<< HEAD
/** What the server answers with for a path. */
function serverOf(config: ZeroConfig): (path: string) => Record<string, string> {
  const plan = planOf(config)
=======
/** What the server answers with for `path`. */
function served(config: ZeroConfig, path: string, plan = planOf(config)): Record<string, string> {
  const headers = new Headers()
  addSecurityHeaders(headers, plan, new URL(path, 'http://site.example'))
>>>>>>> 3a3fe0322265cbaacfb9855349b707d051a16eb2

  return (path) => {
    const headers = new Headers()
    addSecurityHeaders(headers, plan, new URL(path, 'http://site.example'))

    return Object.fromEntries(headers)
  }
}

const served = (config: ZeroConfig, path: string): Record<string, string> => serverOf(config)(path)

interface HeadersRule {
  path: string
  set: [string, string][]
  unset: string[]
}

function parseHeadersFile(text: string): HeadersRule[] {
  const rules: HeadersRule[] = []
  for (const line of text.split('\n')) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue
    if (!line.startsWith(' ')) rules.push({ path: line.trim(), set: [], unset: [] })
    else if (line.trim().startsWith('!')) rules.at(-1)?.unset.push(line.trim().slice(1).trim().toLowerCase())
    else {
      const colon = line.indexOf(':')
      rules.at(-1)?.set.push([line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim()])
    }
  }

  return rules
}

const PATTERNS = new Map<string, RegExp>()

/** The path of a `_headers` rule as an expression. The random runs ask for a few thousand paths, many times each. */
function rulePattern(path: string): RegExp {
  const known = PATTERNS.get(path)
  if (known !== undefined) return known
  const pattern = new RegExp(`^${path.split('*').map((part) => part.split(/:\w+/).map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]+')).join('.*')}$`)
  PATTERNS.set(path, pattern)

  return pattern
}

/** Cloudflare Pages: https://developers.cloudflare.com/pages/configuration/headers/. It reads the path of a rule as a URL. */
function readByCloudflare(text: string): (path: string) => Record<string, string> {
  const rules = parseHeadersFile(text).map((rule) => ({ ...rule, on: rulePattern(new URL(`http://a.example${rule.path}`).pathname) }))

  return (path) => {
    const headers = new Headers()
    for (const rule of rules.filter(({ on }) => on.test(path))) {
      for (const name of rule.unset) headers.delete(name)
      for (const [name, value] of rule.set) headers.append(name, value)
    }

    return Object.fromEntries(headers)
  }
}

const onCloudflare = (text: string, path: string): Record<string, string> => readByCloudflare(text)(path)

/** A host that documents nothing about overlaps: two different values for one header fail the test. */
function onUnknownHost(text: string, path: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const rule of parseHeadersFile(text).filter((r) => rulePattern(r.path).test(path))) {
    expect(rule.unset).toEqual([])
    for (const [name, value] of rule.set) {
      expect(out[name] ?? value, `${path} gets two values for ${name}`).toBe(value)
      out[name] = value
    }
  }

  return out
}

interface Route {
  src?: string
  headers?: Record<string, string>
  continue?: boolean
  dest?: string
}

function onVercel(routes: Route[], path: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const route of routes) {
    const src = route.src ?? ''
    if (!new RegExp(src.startsWith('^') ? src : `^${src}$`).test(path)) continue
    for (const [name, value] of Object.entries(route.headers ?? {})) {
      expect(out[name.toLowerCase()], `${path} gets ${name} from two routes`).toBeUndefined()
      out[name.toLowerCase()] = value
    }
    if (route.continue !== true) break
  }

  return out
}

describe('globTail is the language of matchesServedPath', () => {
  it.each(['/', '/**', '/a', '/a/*', '/a/*/*', '/a/*/**', '/a/**', '/a/**/b', '/a/**/*', '/**/b', '/a/*/c', '/a.b', '/*', '/*/**', '/**/a/**', '/**/**'])('%s', (glob) => {
    const pattern = new RegExp(`^/(?:${globTail('', glob)})$`)
    const underBase = new RegExp(`^/(?:${globTail('/app', glob)})$`)
    for (const path of ['/', '/a', '/a/', '/b', '/a/b', '/a/b/', '/a/x/b', '/a/b/c', '/a/x/y/b', '/ab', '/a.b', '/axb', '/x/a/y']) {
      const page = path.replace(/\/$/, '')
      // The files a host may name the page by, too.
      for (const served of [path, `${page}/index.html`, ...(page === '' ? [] : [`${page}.html`])]) {
        expect([served, pattern.test(served)]).toEqual([served, matchesServedPath(glob, served)])
        expect([served, underBase.test(`/app${served}`)]).toEqual([served, matchesServedPath(glob, served)])
      }
      expect([path, matchesServedPath(glob, `${page}/index.html`)]).toEqual([path, matchesServedPath(glob, path)])
    }
  })
})

describe('an exact key of `routeRules` wins over a pattern', () => {
  it('on the server', () => {
    const xfo = (path: string): string | undefined => served(EXACT, path)['x-frame-options']
    for (const path of ['/', '/index.html', '/embed', '/embed/', '/embed.html', '/embed/index.html']) expect([path, xfo(path)]).toEqual([path, 'DENY'])
    for (const path of ['/docs', '/docs/', '/docs.html', '/docs/index.html']) expect([path, xfo(path)]).toEqual([path, 'SAMEORIGIN'])
    for (const path of ['/about', '/embed/a', '/docs/intro', '/docs/intro/index.html']) expect([path, xfo(path)]).toEqual([path, undefined])
    expect(served(EXACT, '/embed/a')['content-security-policy']).toContain(`frame-ancestors 'self' ${PARTNER}`)
  })

  it.each(URLS)('in the files of the hosts: %s', (path) => {
    const answer = served(EXACT, path)
    expect(onCloudflare(cloudflareHeaders(planOf(EXACT), NO_OWN_HEADERS), path)).toEqual(answer)
    expect(onVercel(vercelHeaderRoutes(planOf(EXACT), NO_OWN_HEADERS), path)).toEqual(answer)
  })

  it('where a host serves a page by the name of its file too', () => {
    const routes = vercelHeaderRoutes(planOf(EXACT), NO_OWN_HEADERS)
    const text = portableHeaders(planOf(EXACT), NO_OWN_HEADERS, [...FILES, '/docs/index.html'])
    for (const path of ['/index.html', '/embed/index.html', '/docs/index.html', '/docs/intro/index.html', '/embed/a/b/index.html']) {
      expect([path, onVercel(routes, path)]).toEqual([path, served(EXACT, path)])
      expect([path, onUnknownHost(text, path)]).toEqual([path, served(EXACT, path)])
    }
  })
})

describe('Cloudflare Pages `_headers`', () => {
  it.each(URLS)('%s gets what the server gives it', (path) => {
    expect(onCloudflare(cloudflareHeaders(planOf(RULES), NO_OWN_HEADERS), path)).toEqual(served(RULES, path))
  })

  it('writes globs as its own patterns, and refuses one it has no pattern for', () => {
    expect(cloudflarePaths('', '/a/**')).toEqual(['/a/*', '/a', '/a/'])
    expect(cloudflarePaths('/app', '/')).toEqual(['/app', '/app/'])
    expect(cloudflarePaths('', '/a/*')).toEqual(['/a/:s1', '/a/:s1/'])
    expect(cloudflarePaths('', '/**')).toEqual(['/*', '/'])
    expect(() => cloudflarePaths('', '/**/a/**')).toThrow(/\[Pyreon\] routeRules\["\/\*\*\/a\/\*\*"\].*one `\*\*`/)
  })
})

describe('`_headers` for any other host', () => {
  it('every file gets what the server gives it, and no URL two values for one header', () => {
    const text = portableHeaders(planOf(RULES), NO_OWN_HEADERS, FILES)
    for (const url of ['/', '/index.html', '/404.html', '/robots.txt', '/open', '/embed/', '/embed', '/embed/a/b/', '/embed/admin/', '/docs/intro', '/docs/intro/deep/']) {
      expect([url, onUnknownHost(text, url)]).toEqual([url, served(RULES, url)])
    }
    // The rest of the headers reach a path that is no file.
    expect(onUnknownHost(text, '/assets/x.js')['x-content-type-options']).toBe('nosniff')
  })

  it('is one block when every file gets the same', () => {
    const one = (config: ZeroConfig, files = FILES) => parseHeadersFile(portableHeaders(planOf(config), NO_OWN_HEADERS, files)).map((r) => r.path)
    expect(one({})).toEqual(['/*'])
    expect(one({ routeRules: { '/nowhere/**': { frame: false } } })).toEqual(['/*'])
    expect(one({ ...RULES, base: '/app/' })).toContain('/app/embed/')
  })
})

describe('Vercel routes', () => {
  it.each(URLS)('%s gets what the server gives it', (path) => {
    expect(onVercel(vercelHeaderRoutes(planOf(RULES), NO_OWN_HEADERS), path)).toEqual(served(RULES, path))
  })

  it('names only the files when a function serves the rest', () => {
    const only = ['/robots.txt', '/embed/logo.svg'].map((url) => ({ url, src: url.replace('.', '\\.') }))
    const routes = vercelHeaderRoutes(planOf(RULES), NO_OWN_HEADERS, only)
    expect(onVercel(routes, '/robots.txt')).toEqual(served(RULES, '/robots.txt'))
    expect(onVercel(routes, '/embed/logo.svg')).toEqual(served(RULES, '/embed/logo.svg'))
    expect(onVercel(routes, '/about')).toEqual({})
  })
})

describe('the file of a page has the rule of the page', () => {
  it('beside a key for the pages below it, on the server and on each host that has the file under its name', () => {
    const keys = ['/', '/docs', '/docs/a', '/docs/*', '/docs/*/*', '/docs/**', '/*', '/*/**', '/**/a']
    const pages = ['', '/docs', '/docs/a', '/docs/a/b', '/x', '/x/a']
    for (const one of keys) {
      for (const other of keys) {
        const config: ZeroConfig = { base: '/app/', routeRules: { [one]: { frame: 'deny' }, [other]: { frame: [PARTNER] } } }
        const routes = vercelHeaderRoutes(planOf(config), NO_OWN_HEADERS)
        const text = portableHeaders(planOf(config), NO_OWN_HEADERS, pages.map((page) => `${page}/index.html`))
        for (const page of pages) {
          const [answer, file] = [served(config, `/app${page}/`), `/app${page}/index.html`]
          expect([one, other, file, served(config, file)]).toEqual([one, other, file, answer])
          expect([one, other, file, onVercel(routes, file)]).toEqual([one, other, file, answer])
          expect([one, other, file, onUnknownHost(text, file)]).toEqual([one, other, file, answer])
        }
      }
    }
    expect(served(BELOW, '/docs/a/index.html')['x-frame-options']).toBe('DENY')
    expect(served(BELOW, '/docs/a/b/index.html')['content-security-policy']).toContain(PARTNER)
  })
})

describe('names with signs that a URL has encoded', () => {
  const NAMES = ['café', 'a b', '@acme', '東京', 'c++', 'Talk:Main', '(old)', '100%', 'plain']
  /** As browsers send it, and with every sign encoded. */
  const formsOf = (name: string): string[] => [new URL(`http://a.example/${name}`).pathname.slice(1), encodeURIComponent(name)]
  const configFor = (key: string, base = '/'): ZeroConfig => ({ base, routeRules: { [`/${key}/**`]: { frame: [PARTNER] }, [`/${key}/own`]: { frame: 'deny' }, [`/*/${key}`]: { frame: 'same-origin' } } })
  const PAGES = ['', '/', '/a/b', '/own', '/own/']

  it.each(NAMES)('%s: every form of the address has the headers that the server gives it, on each host', (name) => {
    for (const base of ['', '/app', '/größe']) {
      for (const key of new Set([name, ...formsOf(name)])) {
        const config = configFor(key, `${base}/`)
        const plan = planOf(config)
        const pages = [...PAGES.map((page) => [name, page] as const), ['x', `/${name}`] as const]
        const files = pages.filter(([, page]) => !page.endsWith('/')).map(([first, page]) => `/${first}${page}/index.html`)
        const texts = { cloudflare: cloudflareHeaders(plan, NO_OWN_HEADERS), any: portableHeaders(plan, NO_OWN_HEADERS, files) }
        for (const [first, page] of pages) {
          const written = `${base}/${first}${page}`
          const encoded = written.split('/').map((part) => encodeURIComponent(part)).join('/')
          const sent = new URL(`http://a.example${written}`).pathname
          const answer = served(config, sent)
          expect([key, encoded, served(config, encoded)]).toEqual([key, encoded, answer])
          // A `:` is the start of a placeholder there, so it is only there as `%3A`, which is how the host has the file. So is a `%`.
          for (const path of /[:%]/.test(name) ? [encoded] : [sent, encoded]) expect([key, path, onCloudflare(texts.cloudflare, path)]).toEqual([key, path, answer])
          for (const path of [written, sent, encoded]) expect([key, path, onVercel(vercelHeaderRoutes(plan, NO_OWN_HEADERS), path)]).toEqual([key, path, answer])
          // A `%` of the name itself is `%25` in an address.
          for (const path of [written, name.includes('%') ? encoded : sent]) expect([key, path, onUnknownHost(texts.any, path)]).toEqual([key, path, answer])
        }
        expect(served(config, `${base}/${name}/a`)['content-security-policy']).toContain(PARTNER)
        expect(served(config, `${base}/x/${name}`)['x-frame-options']).toBe('SAMEORIGIN')
      }
    }
  })

  it('a header that no browser reads as a list has one form of the address', () => {
    const own = { ...configFor('café'), security: { headers: { 'Cross-Origin-Resource-Policy': 'same-site' } } } satisfies ZeroConfig
    // A page with a value of its own, so that the others are written for each address.
    const text = portableHeaders(planOf(own), readOwnHeaders(planOf(own), [headersFile('/x\n  Cross-Origin-Resource-Policy: same-origin\n  Referrer-Policy: no-referrer\n', 'portable')]), ['/café/index.html', '/x/index.html'])
    const both = parseHeadersFile(text)
    const names = (path: string): string[] => both.filter((rule) => rule.path === path).flatMap((rule) => rule.set.map(([name]) => name))
    expect(names('/caf%C3%A9')).toEqual(expect.arrayContaining(['referrer-policy', 'cross-origin-resource-policy']))
    expect(names('/café')).toContain('referrer-policy')
    expect(names('/café')).not.toContain('cross-origin-resource-policy')
  })

  it.each([['/caf%C3%A9/*'], ['/café/*']])('a value the file has for %s is the one of the page in both forms', (path) => {
    const config: ZeroConfig = { security: { frame: 'deny' } }
    const own = `${path}\n  Referrer-Policy: no-referrer\n  Content-Security-Policy: img-src 'self'\n`
    const text = portableHeaders(planOf(config), readOwnHeaders(planOf(config), [headersFile(own, 'portable')]), ['/café/a/index.html', '/x/index.html'])
    for (const url of ['/café/a', '/caf%C3%A9/a']) {
      expect([url, onUnknownHost(`${text}${own}`, url)]).toEqual([url, expect.objectContaining({ 'referrer-policy': 'no-referrer', 'content-security-policy': "img-src 'self'", 'x-frame-options': 'DENY' })])
    }
    expect(onUnknownHost(`${text}${own}`, '/x')).toEqual(served(config, '/x'))
  })

  it('zero reads its own expressions back', () => {
    for (const name of NAMES.map((name) => _readPath(name))) {
      for (const glob of [`/${name}`, `/${name}/**`, `/*/${name}`, `/**/${name}/*`]) {
        const source = `/(${globTail('', glob)})`
        expect([source, vercelParts(source)]).toEqual([source, globParts(glob, true)])
        const parts = globParts(glob, false)[0] as Parts
        expect([glob, vercelParts(sourceOfParts(parts))]).toEqual([glob, [parts]])
        // The same in the paths of `_headers`, where Cloudflare has a `:` only as `%3A`.
        for (const path of cloudflareForms(globOf(parts))) {
          if (glob.includes('**')) continue
          const names = splatParts(path)?.map((part) => (part === '/rest' ? '/one' : _readPath(part)))
          expect([path, names]).toEqual([path, parts])
        }
      }
    }
    // One of two names is still an expression of the app.
    expect(vercelParts('/(café|cafe)')).toBeNull()
    // The text a path starts with that cannot be read.
    expect(['/caf%C3%A9/*.html', '^/caf%C3%A9/(a|b)$', '/caf%C3%A9/(a|b)'].map((path) => startOf(path, _readPath).start)).toEqual(['/café/', '', '/café/'])
  })
})

interface VercelRule {
  source: string
  headers: { key: string; value: string }[]
}

/**
 * What `path-to-regexp`, Vercel's reader of `source`, takes: a regular
 * expression only in parentheses that do not start with `?`, and no capture
 * group inside them.
 */
function expectVercelSource(source: string): void {
  const path = source.replaceAll(String.raw`((?!index\.html$)[^/]+)`, '')
  expect(path).toMatch(/^(?:\/(?:[\w.-]+|:\w+\*?|\((?!\?)[^()]*\)))*\/?(?:\((?!\?).*\))?$/)
  // The names in front of the last expression have none in their parentheses.
  const last = /^(?:\/(?:[^/()]+|\([^()]*\)))*\/?\((.*)\)$/.exec(path)?.[1] ?? ''
  expect(last.replace(/\\./g, '')).not.toMatch(/\((?!\?)/)
}

/** A `source` as the regular expression it stands for, by the documentation of `path-to-regexp`. A name can have an expression of its own. */
const sourcePattern = (source: string): RegExp =>
  new RegExp(`^${source.replace(/\/:\w+(?=\()/g, '/').replace(/\/:\w+\*/g, '(?:/[^/]+)*').replace(/\/:\w+/g, '/[^/]+')}$`)

/** The value `headers` of a `vercel.json` give a path: the last matching rule's. */
function inVercelJson(rules: readonly VercelRule[], path: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const rule of rules.filter(({ source }) => sourcePattern(source).test(path))) {
    for (const { key, value } of rule.headers) out[key.toLowerCase()] = value
  }

  return out
}

describe('a host without a file of ours', () => {
  it('the vercel.json entry of a SPA goes in front of the own rules, which still win', async () => {
    const project = await mkdtemp(join(tmpdir(), 'zero-vercel-note-'))
    const own: VercelRule[] = [{ source: '/embed/(.*)', headers: [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }] }]
    const save = (headers: readonly VercelRule[]): Promise<void> => writeFile(join(project, 'vercel.json'), JSON.stringify({ headers }))
    await save(own)
    const note = (await vercelJsonNote({}, project)) as string
    expect(note).toContain('Add them at the start of `headers` in vercel.json')
    const all = [...(JSON.parse(note.slice(note.indexOf('{'))) as { headers: VercelRule[] }).headers, ...own]
    expect(inVercelJson(all, '/')).toMatchObject({ 'x-frame-options': 'DENY', 'referrer-policy': 'strict-origin-when-cross-origin' })
    expect(inVercelJson(all, '/embed/a')['x-frame-options']).toBe('SAMEORIGIN')
    expect(inVercelJson(all, '/embed/a')['content-security-policy']).not.toContain('frame-ancestors')
    await save(all)
    expect(await vercelJsonNote({}, project)).toBeNull()
    // A header that is there for some requests only is missing for the others.
    await save([{ source: '/(.*)', has: [{ type: 'host', value: 'a.example' }], headers: [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }] } as VercelRule])
    expect(await vercelJsonNote({}, project)).toContain('"value": "DENY"')
    await rm(project, { recursive: true, force: true })
  })

  it('nginx and Caddy directives, and the vercel.json entry of a SPA', async () => {
    const snippet = serverSnippet(RULES) as string
    expect(snippet).toContain('add_header X-Frame-Options "DENY" always;')
    expect(snippet).toContain(`X-Content-Type-Options "nosniff"`)
    expect(snippet).toMatch(/# \/open: Content-Security-Policy: object-src 'none'; form-action 'self'; base-uri 'self'$/m)
    expect(serverSnippet({ security: false })).toBeNull()
    const note = (await vercelJsonNote({}, join(tmpdir(), 'no-such-project'))) as string
    const { headers } = JSON.parse(note.slice(note.indexOf('{'))) as { headers: VercelRule[] }
    expect(headers.map((h) => h.source)).toEqual(['/(.*)'])
    expect(headers[0]?.headers).toContainEqual({ key: 'X-Frame-Options', value: 'DENY' })
  })

  it.each([RULES, { ...RULES, base: '/app/' }, { routeRules: { '/**/a/**': { frame: false }, '/': { frame: 'same-origin' } } }] as ZeroConfig[])(
    'the vercel.json entry is one Vercel can read, and complete (%#)',
    async (config) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const project = await mkdtemp(join(tmpdir(), 'zero-vercel-note-'))
      const note = (await vercelJsonNote(config, project)) as string
      const json = note.slice(note.indexOf('{'))
      const { headers } = JSON.parse(json) as { headers: VercelRule[] }
      for (const { source } of headers) expectVercelSource(source)
      for (const url of [...URLS, '/b/a/c'].map((path) => `${config.base?.slice(0, -1) ?? ''}${path}`)) {
        expect([url, inVercelJson(headers, url)]).toEqual([url, served(config, url)])
      }
      // Pasted, it is all there: the next build has nothing to add and nothing to say.
      await writeFile(join(project, 'vercel.json'), json)
      expect(await vercelJsonNote(config, project)).toBeNull()
      expect(warn.mock.calls).toEqual([])
      await rm(project, { recursive: true, force: true })
      warn.mockRestore()
    },
  )
})

describe('reading the app\'s own host files', () => {
  it('_headers', () => {
    expect(declaredInHeadersFile('# note\n/a\n  X-A: 1\n  ! X-B\n\n/b/*\n\tX-C : two: 2\n')).toEqual([
      { path: '/a', name: 'X-A', value: '1' },
      { path: '/a', name: 'X-B', value: null },
      { path: '/b/*', name: 'X-C', value: 'two: 2' },
    ])
  })

  it('netlify.toml: tables, inline tables, quoted keys, comments; other sections are not headers', () => {
    const toml = `[build]
  publish = "dist"
[[headers]]
  for = "/*"
  [headers.values]
    # X-Commented = "no"
    X-Frame-Options = "SAMEORIGIN"
    "Referrer-Policy" = 'no-referrer'
    Content-Security-Policy = '''
      default-src 'self';
      frame-ancestors 'self'
    '''
[[headers]]
  for = "/api/*"
  values = { X-One = "1", X-Two = "a, b = c" }
[context.production]
  command = "x"
`
    expect(declaredInNetlifyToml(toml)).toEqual([
      { path: '/*', name: 'X-Frame-Options', value: 'SAMEORIGIN' },
      { path: '/*', name: 'Referrer-Policy', value: 'no-referrer' },
      { path: '/*', name: 'Content-Security-Policy', value: "default-src 'self'; frame-ancestors 'self'" },
      { path: '/api/*', name: 'X-One', value: '1' },
      { path: '/api/*', name: 'X-Two', value: 'a, b = c' },
    ])
  })

  it('vercel.json: `headers` and `routes`; a rule with a condition is marked', () => {
    const headers = [{ key: 'X-A', value: '1' }]
    const text = JSON.stringify({
      headers: [{ source: '/a/(.*)', headers }, { source: '/b', has: [{ type: 'host', value: 'b.example' }], headers }],
      routes: [{ src: '/c/.*', headers: { 'X-B': '2' } }, { src: '^/d$', headers: { 'X-B': '3' } }],
    })
    const declared = declaredInVercelJson(text)
    expect(declared.map(({ name, value }) => [name, value])).toEqual([['X-A', '1'], ['X-A', '1'], ['X-B', '2'], ['X-B', '3']])
    expect(declared.map(({ path }) => ['/a/x', '/b', '/c/x', '/d'].filter((url) => vercelPattern(path).test(url)))).toEqual([['/a/x'], ['/b'], ['/c/x'], ['/d']])
    expect(declared.map(({ conditional }) => conditional)).toEqual([undefined, true, undefined, undefined])
    expect(declaredInVercelJson('{ not json')).toEqual([])
  })

  it('no file, or no path, decides nothing', () => {
    expect(NO_OWN_HEADERS.framed).toBe(false)
    expect(NO_OWN_HEADERS.framing('/')).toBe('ours')
  })

  it('a path as parts, or `null` where it has an expression of its own', () => {
    const everything = (path: string): boolean => (vercelParts(path) ?? []).some(isEverything)
    for (const all of ['/(.*)', '/:path(.*)', '^/(.*)$', '^/.*$']) expect([all, everything(all)]).toEqual([all, true])
    for (const some of ['/', '/a/(.*)', '/((?!api/).*)', '/(.*)/x', '/:page', '/:path*', '^/a/(.*)$', '/(a|b)']) expect([some, everything(some)]).toEqual([some, false])
    expect(isEverything(splatParts('/*') as Parts)).toBe(true)
    for (const unread of ['/a*', '/*.js', '/:id.html', 'a/*']) expect([unread, splatParts(unread)]).toEqual([unread, null])
    for (const unread of ['/(a|b)', '/:id(\\d+)', '/a(.*)', '^/a.b$', '^/a|/b$', '/:id?']) expect([unread, vercelParts(unread)]).toEqual([unread, null])
    // The expressions zero prints itself.
    for (const glob of ['/', '/**', '/a', '/a.b/*', '/**/a', '/a/**/b', '/*/a/**']) expect([glob, vercelParts(`/(${globTail('', glob)})`)]).toEqual([glob, glob === '/**' ? vercelParts('/(.*)') : globParts(glob, true)])
    expect(['/foo-(\\d+)', '/a/:id.html', '/(a|b)', '^/ab?$', '^/ab(c)$', '^/a|/b$'].map((path) => startOf(path, _readPath).start)).toEqual(['/foo-', '/a/', '/', '/a', '/ab', ''])
  })

  it('one URL of every kind: no other URL matches a combination of paths that none of them does', () => {
    const paths = ['/*', '/docs/*', '/:a/special', '/*/embed', '/docs/:a/x', '/docs/', '/embed', '/embed.html', '/a/b/*/c']
    const globs = ['/**/embed', '/docs/*', '/docs/**/x', '/*/special/**', '/', '/a/**/b/**']
    const names = ['docs', 'embed', 'embed.html', 'special', 'a', 'b', 'c', 'x', 'index.html', 'other']
    const matches = (url: string): string => [...paths.map((path) => splatPattern(path).test(url)), ...globs.map((glob) => matchesServedPath(glob, url))].map(Number).join('')
    const kinds = urlKinds([...paths.map((path) => splatParts(path) as Parts), ...globs.flatMap((glob) => globParts(glob, true))]) as string[]
    const known = new Set(kinds.map(matches))
    const urls = names.flatMap((a) => [`/${a}`, ...names.flatMap((b) => [`/${a}/${b}`, ...names.flatMap((c) => [`/${a}/${b}/${c}`, ...names.map((d) => `/${a}/${b}/${c}/${d}`)])])])
    const missing = ['/', ...urls, ...urls.map((url) => `${url}/`)].filter((url) => !known.has(matches(url)))
    expect(missing).toEqual([])
    expect(new Set(kinds).size).toBe(kinds.length)
    expect(urlKinds([['a', 'b'], ['c']], 3)).toBeNull()
    // `/embed/` is a kind of its own, also where no path is written with that slash.
    const [any, page] = ['/embed/*', '/embed/:page'].map((path) => splatParts(path) as Parts) as [Parts, Parts]
    expect(urlKinds([any, page])?.filter((url) => splatPattern('/embed/*').test(url) && !splatPattern('/embed/:page').test(url))).toContain('/embed/')
  })

  it('a `source` of vercel.json', () => {
    const matches = (source: string, ...urls: string[]): string[] => urls.filter((url) => vercelPattern(source).test(url))
    expect(matches('/(.*)', '/', '/a', '/a/b')).toEqual(['/', '/a', '/a/b'])
    expect(matches('/a/:path*', '/', '/a', '/a/', '/a/b/c', '/ab')).toEqual(['/a', '/a/b/c'])
    expect(matches('/a/:x/b', '/a/1/b', '/a/1/2/b')).toEqual(['/a/1/b'])
    expect(matches('/:id(\\d+)?', '/', '/12', '/ab')).toEqual(['/12'])
    expect(matches('/((?!api/).*)', '/api/x', '/apix', '/')).toEqual(['/apix', '/'])
    expect(matches('/a.b\\(c', '/a.b(c', '/axb(c')).toEqual(['/a.b(c'])
    // Not readable: it covers nothing.
    expect(matches('/(a', '/a', '/(a')).toEqual([])
    expect(matches('/([)', '/[')).toEqual([])
  })
})

// ─── Whole adapter builds ───────────────────────────────────────────────────

let root: string
let dist: string

async function write(files: Record<string, string>): Promise<void> {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true })
    await writeFile(join(root, path), text)
  }
}

const read = (path: string): Promise<string> => readFile(join(root, path), 'utf-8')
const vercelRoutes = async (): Promise<Route[]> => (JSON.parse(await read('.vercel/output/config.json')) as { routes: Route[] }).routes

const ssg = (adapter: Adapter, config: ZeroConfig = {}): Promise<void> =>
  adapter.build({ kind: 'ssg', outDir: dist, projectRoot: root, config })

const ssr = (adapter: Adapter, config: ZeroConfig = {}): Promise<void> =>
  adapter.build({
    kind: 'ssr',
    outDir: dist,
    clientOutDir: dist,
    serverEntry: join(dist, 'server', 'entry-server.js'),
    projectRoot: root,
    config,
  })

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'zero-security-static-'))
  dist = join(root, 'dist')
  await write({
    'dist/index.html': '<p>home</p>',
    'dist/embed/index.html': '<p>embed</p>',
    'dist/humans.txt': 'us',
    'dist/assets/a-1.js': 'x',
    'dist/server/entry-server.js': 'export default () => new Response("app")',
  })
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(async () => {
  vi.restoreAllMocks()
  await rm(root, { recursive: true, force: true })
})

const EMBED: ZeroConfig = { routeRules: { '/embed/**': { frame: 'same-origin' } } }

describe('adapter output', () => {
  it.each([
    ['static', () => staticAdapter()],
    ['node', () => nodeAdapter()],
    ['bun', () => bunAdapter()],
    ['deno', () => denoAdapter()],
    ['netlify', () => netlifyAdapter()],
  ])('%s, prerendered: `_headers` in the dist', async (_name, adapter) => {
    await ssg(adapter(), EMBED)
    const text = await read('dist/_headers')
    expect(onUnknownHost(text, '/')).toEqual(served(EMBED, '/'))
    expect(onUnknownHost(text, '/embed/')).toEqual(served(EMBED, '/embed/'))
    expect(text).not.toMatch(/Strict-Transport-Security/i)
  })

  it('static, with a server build: the same file and the same lines', async () => {
    const outputOf = async (build: typeof ssg): Promise<unknown> => {
      vi.mocked(console.log).mockClear()
      await build(staticAdapter(), EMBED)

      return [await read('dist/_headers'), vi.mocked(console.log).mock.calls]
    }
    const prerendered = await outputOf(ssg)
    expect(prerendered).toEqual([expect.stringContaining('X-Frame-Options'), [[expect.stringContaining('add_header X-Frame-Options "DENY" always;')]]])
    await rm(join(dist, '_headers'))
    expect(await outputOf(ssr)).toEqual(prerendered)
  })

  it('cloudflare, prerendered and with a worker, beside the asset cache rule', async () => {
    for (const build of [ssg, ssr]) {
      await build(cloudflareAdapter(), EMBED)
      const text = await read('dist/_headers')
      expect(onCloudflare(text, '/')).toEqual(served(EMBED, '/'))
      expect(onCloudflare(text, '/embed/')).toEqual(served(EMBED, '/embed/'))
      expect(onCloudflare(text, '/assets/a-1.js')['cache-control']).toBe('public, max-age=31536000, immutable')
      // Built again into the same directory: the file stays as it is.
      await build(cloudflareAdapter(), EMBED)
      expect(await read('dist/_headers')).toBe(text)
    }
  })

  it('a section of an earlier build goes when there is nothing to write any more', async () => {
    await write({ 'dist/_headers': '/x\n  X-Own: 1\n' })
    await ssg(staticAdapter())
    expect(await read('dist/_headers')).toContain('X-Frame-Options')
    await ssg(staticAdapter(), { security: false })
    expect(await read('dist/_headers')).toBe('/x\n  X-Own: 1\n')
  })

  it('netlify with functions: `_headers` in the published directory', async () => {
    await ssr(netlifyAdapter(), EMBED)
    expect(onUnknownHost(await read('dist/publish/_headers'), '/humans.txt')).toEqual(served(EMBED, '/humans.txt'))
  })

  it('vercel, prerendered: every path; with a function: the files only', async () => {
    await ssg(vercelAdapter(), EMBED)
    expect(onVercel(await vercelRoutes(), '/embed/')).toEqual(served(EMBED, '/embed/'))
    expect(onVercel(await vercelRoutes(), '/assets/a-1.js')).toEqual({
      ...served(EMBED, '/assets/a-1.js'),
      'cache-control': 'public, max-age=31536000, immutable',
    })
    await ssr(vercelAdapter(), EMBED)
    expect(onVercel(await vercelRoutes(), '/humans.txt')).toEqual(served(EMBED, '/humans.txt'))
    expect(onVercel(await vercelRoutes(), '/assets/a-1.js')['x-content-type-options']).toBe('nosniff')
    expect(onVercel(await vercelRoutes(), '/about')).toEqual({})
  })

  it('`security: false` writes none of it', async () => {
    const off: ZeroConfig = { security: false }
    for (const adapter of [staticAdapter(), nodeAdapter(), netlifyAdapter()]) await ssg(adapter, off)
    await expect(read('dist/_headers')).rejects.toThrow(/ENOENT/)
    expect(console.log).not.toHaveBeenCalled()
    await ssg(cloudflareAdapter(), off)
    expect(await read('dist/_headers')).toBe('/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n')
    await ssg(vercelAdapter(), off)
    expect(await vercelRoutes()).toEqual([
      { src: '/assets/(.*)', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' } },
    ])
  })
})

describe("the app's own host file wins", () => {
  beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}))
  const warned = (): string => vi.mocked(console.warn).mock.calls.flat().join('\n')

  it('a header `_headers` sets for every path is left to it, without a word', async () => {
    const own = "/*\n  X-Frame-Options: SAMEORIGIN\n  Referrer-Policy: no-referrer\n"
    await write({ 'dist/_headers': own })
    await ssg(cloudflareAdapter())
    const headers = onCloudflare(await read('dist/_headers'), '/')
    expect(headers['x-frame-options']).toBe('SAMEORIGIN')
    expect(headers['referrer-policy']).toBe('no-referrer')
    // Its framing choice is not contradicted by ours.
    expect(headers['content-security-policy']).toBe("object-src 'none'; form-action 'self'; base-uri 'self'")
    expect(headers['x-content-type-options']).toBe('nosniff')
    expect(await read('dist/_headers')).toContain(own)
    expect(warned()).toBe('')
  })

  it('one it sets for some paths is its own there, and ours on the others', async () => {
    const own = '/embed/*\n  X-Frame-Options: SAMEORIGIN\n  Referrer-Policy: no-referrer\n'
    for (const [adapter, on] of [[staticAdapter(), onUnknownHost], [cloudflareAdapter(), onCloudflare]] as const) {
      await write({ 'dist/_headers': own })
      await ssg(adapter)
      const text = await read('dist/_headers')
      expect(on(text, '/embed/')).toMatchObject({ 'x-frame-options': 'SAMEORIGIN', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' })
      // A `frame-ancestors` of ours would overrule it.
      expect(on(text, '/embed/')['content-security-policy']).toBe("object-src 'none'; form-action 'self'; base-uri 'self'")
      expect(on(text, '/')).toMatchObject({ 'x-frame-options': 'DENY', 'referrer-policy': 'strict-origin-when-cross-origin' })
      expect(text).toContain(own)
    }
    expect(warned()).toBe('')
  })

  it('a header it sets for a path that is no file has one value there too', async () => {
    await write({ 'dist/_headers': '/old/*\n  Referrer-Policy: no-referrer\n' })
    await ssg(staticAdapter())
    const text = await read('dist/_headers')
    expect(onUnknownHost(text, '/old/a')['referrer-policy']).toBe('no-referrer')
    expect(onUnknownHost(text, '/embed')['referrer-policy']).toBe('strict-origin-when-cross-origin')
  })

  it('a host with one page for every path: the build says what its rule for some paths does', async () => {
    const spa = (text: string, config: ZeroConfig = {}): Promise<void> =>
      write({ 'dist/_headers': text }).then(() => writeSecurityHeadersFile({ dir: dist, config, dialect: 'portable', singlePage: true }))
    await spa('/a/*\n  Referrer-Policy: no-referrer\n/b/*\n  X-Frame-Options: SAMEORIGIN\n')
    const lines = (await read('dist/_headers')).split('/a/*')[0]
    expect(lines).toContain('X-Frame-Options: DENY')
    expect(lines).not.toContain('Referrer-Policy')
    expect(warned()).toMatch(/_headers sets referrer-policy for \/a\/\* only\..* your other paths go out without it/)
    expect(warned()).toMatch(/_headers sets x-frame-options for \/b\/\* only\..* use `security\.frame`/)
    // A list has no second header: an own policy for some paths has to become one for all.
    await expect(spa("/a/*\n  Content-Security-Policy: frame-ancestors 'self'\n", { security: { frame: [PARTNER] } })).rejects.toThrow(
      `/*\n  Content-Security-Policy: object-src 'none'; form-action 'self'; base-uri 'self'; frame-ancestors ${PARTNER}`,
    )
  })

  it('on Cloudflare the app can still remove one for a path', async () => {
    await write({ 'dist/_headers': '/widget/*\n  ! X-Frame-Options\n' })
    await ssg(cloudflareAdapter())
    const text = await read('dist/_headers')
    expect(onCloudflare(text, '/widget/a')['x-frame-options']).toBeUndefined()
    expect(onCloudflare(text, '/')['x-frame-options']).toBe('DENY')
  })

  it('netlify.toml and vercel.json at the project root', async () => {
    await write({
      'netlify.toml': '[[headers]]\n  for = "/*"\n  [headers.values]\n    Content-Security-Policy = "frame-ancestors \'self\'"\n',
      'vercel.json': JSON.stringify({ headers: [{ source: '/(.*)', headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }] }] }),
    })
    await ssg(netlifyAdapter())
    const netlify = onUnknownHost(await read('dist/_headers'), '/')
    expect(netlify['content-security-policy']).toBeUndefined()
    expect(netlify['x-frame-options']).toBeUndefined()
    expect(netlify['referrer-policy']).toBe('strict-origin-when-cross-origin')
    await ssg(vercelAdapter())
    const vercel = onVercel(await vercelRoutes(), '/')
    expect(vercel['referrer-policy']).toBeUndefined()
    expect(vercel['x-frame-options']).toBe('DENY')
    expect(warned()).toBe('')
  })
})

// ─── A frame policy beside the app's own headers ────────────────────────────

interface OwnRule {
  /** A path with one `*` at most. */
  path: string
  name: 'Content-Security-Policy' | 'X-Frame-Options' | 'Referrer-Policy'
  /** `null`: `! Name`, which only Cloudflare has. */
  value: string | null
}

interface Host {
  name: string
  file: string
  /** The app's file with these rules. */
  text: (rules: readonly OwnRule[]) => string
  /** The file with the rules the build printed. */
  pasted: (text: string, printed: string) => string
  build: (config: ZeroConfig) => Promise<void>
  /**
   * Reads the files as they are now: every value a URL gets for a header, from the app's file and ours. A host that does not
   * say how it compares names may do it as they are written, or as `read` gives them.
   */
  answers: (read?: (path: string) => string) => Promise<(url: string) => Record<string, string>>
  sent: (url: string) => Promise<Record<string, string>>
}

const headersText = (rules: readonly OwnRule[]): string =>
  rules.map(({ path, name, value }) => `${path}\n  ${value === null ? `! ${name}` : `${name}: ${value}`}\n`).join('')

const asItIs = (path: string): string => path

/**
 * The headers of every matching rule, joined: what is not in it is on no reading of the file. With `read` a rule in each form
 * of a name is there twice, and browsers read two equal values of these headers like one.
 */
function readByAny(rules: readonly HeadersRule[], read = asItIs): (url: string) => Record<string, string> {
  const known = rules.map(({ path, set }) => ({ on: rulePattern(read(path)), set }))

  return (url) => {
    const address = read(url)
    const values = new Map<string, string[]>()
    for (const { set } of known.filter(({ on }) => on.test(address))) {
      for (const [name, value] of set) values.set(name, [...(values.get(name) ?? []).filter((other) => read === asItIs || other !== value), value])
    }

    return Object.fromEntries([...values].map(([name, all]) => [name, all.join(', ')]))
  }
}

const tomlRules = (text: string): HeadersRule[] =>
  declaredInNetlifyToml(text).map(({ path, name, value }) => ({ path, set: [[name.toLowerCase(), value as string]], unset: [] }))

/** Pages of the app, so every URL below is a file. */
const PAGES = ['/about', '/blog/x', '/docs', '/docs/intro', '/embed', '/embed/a/b', '/embed/admin', '/embed/special', '/embed/widget/x']

const ownFile = (path: string): Promise<string> => read(path).catch(() => '')

const HOSTS = ([
  {
    name: 'Cloudflare, _headers',
    file: 'dist/_headers',
    text: headersText,
    pasted: (text, printed) => `${text}${printed}`,
    build: (config) => writeSecurityHeadersFile({ dir: dist, config, dialect: 'cloudflare' }),
    answers: async () => readByCloudflare(await ownFile('dist/_headers')),
  },
  {
    name: 'any host, _headers',
    file: 'dist/_headers',
    text: (rules) => headersText(rules.filter(({ value }) => value !== null)),
    pasted: (text, printed) => `${text}${printed}`,
    build: (config) => writeSecurityHeadersFile({ dir: dist, config, dialect: 'portable' }),
    answers: async (read) => readByAny(parseHeadersFile(await ownFile('dist/_headers')), read),
  },
  {
    name: 'Netlify, netlify.toml',
    file: 'netlify.toml',
    text: (rules) =>
      rules
        .filter(({ value }) => value !== null)
        .map(({ path, name, value }) => `[[headers]]\n  for = "${path}"\n  [headers.values]\n    ${name} = "${value}"\n`)
        .join(''),
    pasted: (text, printed) => `${text}${printed}`,
    build: (config) => writeSecurityHeadersFile({ dir: dist, config, dialect: 'portable', projectRoot: root }),
    answers: async (read) => {
      const ours = parseHeadersFile(await ownFile('dist/_headers'))

      return readByAny([...ours, ...tomlRules(await ownFile('netlify.toml'))], read)
    },
  },
  {
    name: 'Vercel, vercel.json',
    file: 'vercel.json',
    text: (rules) =>
      JSON.stringify({
        headers: rules
          .filter(({ value }) => value !== null)
          // A `+` is a part of an expression there.
          .map(({ path, name, value }) => ({ source: path.replaceAll('+', String.raw`\+`).replace('*', '(.*)'), headers: [{ key: name, value }] })),
      }),
    pasted: (text, printed) => {
      const added = JSON.parse(`[${printed}]`) as VercelRule[]
      const { headers } = JSON.parse(text) as { headers: VercelRule[] }
      for (const { source } of added) if (!headers.some((rule) => rule.source === source)) expectVercelSource(source)

      return JSON.stringify({ headers: [...headers, ...added] })
    },
    build: async (config) => write({ 'routes.json': JSON.stringify(await vercelSecurityRoutes(config, root)) }),
    answers: async () => {
      const routes = JSON.parse(await read('routes.json')) as Route[]
      const { headers } = JSON.parse(await ownFile('vercel.json')) as { headers: VercelRule[] }

      return (url) => ({ ...onVercel(routes, url), ...inVercelJson(headers, url) })
    },
  },
] satisfies Omit<Host, 'sent'>[]).map((host): Host => ({ ...host, sent: async (url) => (await host.answers())(url) }))

describe.each(HOSTS)('a frame policy beside the own headers of the app: $name', (host) => {
  let warn: ReturnType<typeof vi.spyOn>
  beforeEach(() => void (warn = vi.spyOn(console, 'warn').mockImplementation(() => {})))
  const CSP = "default-src 'self'"
  const own = (path: string, value: string | null, name: OwnRule['name'] = 'Content-Security-Policy'): OwnRule => ({ path, name, value })
  const start = async (rules: readonly OwnRule[]): Promise<void> =>
    write({
      ...Object.fromEntries(PAGES.map((page) => [`dist${page}/index.html`, page])),
      [host.file]: host.text(rules),
    })
  const printedBy = async (config: ZeroConfig): Promise<string> => {
    const error = await host.build(config).then(() => null, (e: Error) => e)
    expect(error?.message).toMatch(/^\[Pyreon\] /)

    return (error as Error).message.split('\n\n').slice(1).join('\n\n')
  }
  const LISTS: [string, ZeroConfig][] = [
    ['for the app', { security: { frame: ["'self'", PARTNER] } }],
    ['for some paths', { routeRules: { '/embed/**': { frame: ["'self'", PARTNER] } } }],
    ['with stricter and open paths inside', { routeRules: { '/embed/**': { frame: ["'self'", PARTNER] }, '/embed/admin': { frame: 'deny' }, '/embed/open/*': { frame: false } } }],
    ['under a base', { base: '/app/', routeRules: { '/embed/**': { frame: ["'self'", PARTNER] } } }],
  ]

  it.each(LISTS)('a list %s and a policy without `frame-ancestors`: the build stops, and the lines it prints are enough', async (_name, config) => {
    const base = config.base?.slice(0, -1) ?? ''
    await start([own('/*', CSP)])
    const printed = await printedBy(config)
    expect(printed).toContain(`${CSP}; frame-ancestors 'self' ${PARTNER}`)
    // Not one byte is written before it stops.
    if (host.file === 'dist/_headers') expect(await read(host.file)).toBe(host.text([own('/*', CSP)]))
    await write({ [host.file]: host.pasted(await read(host.file), printed) })
    await host.build(config)
    expect(warn.mock.calls.flat().filter((line) => !String(line).includes("does not reach this mode"))).toEqual([])
    const wanted = planOf(config)
    for (const path of ['/', '/about', '/embed', '/embed/', '/embed/a/b/', '/embed/admin', '/embed/admin/']) {
      const headers = await host.sent(`${base}${path}`)
      const frame = served(config, `${base}${path}`)
      const list = config.security !== undefined || (path.startsWith('/embed') && !(path.startsWith('/embed/admin') && '/embed/admin' in (config.routeRules ?? {})))
      const csp = headers['content-security-policy'] ?? ''
      expect([path, csp.startsWith(CSP)]).toEqual([path, true])
      if (list) {
        expect([path, csp]).toEqual([path, expect.stringContaining(`frame-ancestors 'self' ${PARTNER}`)])
        expect([path, headers['x-frame-options']]).toEqual([path, undefined])
      } else {
        expect(frame['x-frame-options']).toBe('DENY')
        expect([path, headers['x-frame-options'] === 'DENY' || csp.includes("frame-ancestors 'none'")]).toEqual([path, true])
      }
    }
    expect(wanted.common.length).toBeGreaterThan(0)
  })

  it('the file of a page has the rule of the page, beside a list for the pages below it', async () => {
    const files = host.name.startsWith('Cloudflare') ? [] : ['/embed/index.html', '/embed/admin/index.html', '/embed/a/b/index.html']
    for (const frame of ['deny', 'same-origin', ["'self'"]] as const) {
      const config = { routeRules: { '/embed/*': { frame: frame as FramePolicy }, '/embed/*/*': { frame: [PARTNER] } } } satisfies ZeroConfig
      await start([own('/*', CSP)])
      await write({ [host.file]: host.pasted(await read(host.file), await printedBy(config)) })
      await host.build(config)
      for (const url of ['/embed', '/embed/admin', '/embed/a/b', ...files]) {
        const [sent, zero] = [await host.sent(url), served(config, url)]
        const list = /frame-ancestors [^;,]*/.exec(sent['content-security-policy']?.split(', ').at(-1) ?? '')?.[0]
        expect([frame, url, list ?? sent['x-frame-options']]).toEqual([frame, url, list === undefined ? zero['x-frame-options'] : /frame-ancestors [^;,]*/.exec(zero['content-security-policy'] ?? '')?.[0]])
      }
    }
  })

  it('the printed lines keep every policy the file has', async () => {
    const [A, B, C, D, E] = ["default-src 'self'", "script-src 'self'", "img-src 'none'", "font-src 'self'", "style-src 'self'"] as const
    for (const config of [LISTS[0]?.[1], LISTS[1]?.[1]] as ZeroConfig[]) {
      await start([own('/*', A), own('/blog/*', B), own('/embed/widget/*', C), own('/:part/special', D), own('/embed', E)])
      await write({ [host.file]: host.pasted(await read(host.file), await printedBy(config)) })
      await host.build(config)
      for (const [url, policy] of [['/', A], ['/blog/x', B], ['/embed', E], ['/embed/a/b', A], ['/embed/widget/x', C], ['/embed/special', D]] as const) {
        const headers = await host.sent(url)
        expect([url, headers['content-security-policy']]).toEqual([url, expect.stringContaining(policy)])
        const list = config.security !== undefined || url.startsWith('/embed')
        // The last policy of the path, for a host that takes one rule only.
        const last = headers['content-security-policy']?.split(', ').at(-1)
        expect([url, last]).toEqual([url, list ? `${policy}; frame-ancestors 'self' ${PARTNER}` : policy])
        // Vercel sends the last rule's value alone, so two policies in it would be one that the file does not have.
        if (host.file === 'vercel.json') expect([url, headers['content-security-policy']]).toEqual([url, last])
      }
    }
  })

  it('a policy that has the origins already stays the policy of its page', async () => {
    const B = "script-src 'self'"
    await start([own('/*', CSP), own('/embed/widget/*', `${B}; frame-ancestors 'self' ${PARTNER}`)])
    await write({ [host.file]: host.pasted(await read(host.file), await printedBy(LISTS[1]?.[1] as ZeroConfig)) })
    await host.build(LISTS[1]?.[1] as ZeroConfig)
    expect((await host.sent('/embed/widget/x'))['content-security-policy']).toContain(B)
    expect((await host.sent('/embed/other'))['content-security-policy']).not.toContain(B)
  })

  it('a rule for one page inside a stricter path does not count for the pages beside it', async () => {
    const B = "script-src 'self'"
    const config: ZeroConfig = { routeRules: { '/embed/**': { frame: [PARTNER] }, '/embed/admin/**': { frame: 'deny' } } }
    await start([own('/*', CSP), own('/embed/admin/one', B)])
    await write({ [host.file]: host.pasted(await read(host.file), await printedBy(config)) })
    await host.build(config)
    expect((await host.sent('/embed/admin/one'))['content-security-policy']).toContain(B)
    expect((await host.sent('/embed/admin/two'))['content-security-policy']).not.toContain(B)
  })

  it.each<[string, string, string[]]>([
    ['one for a page, inside the pages below it', '/docs/**', ['/docs/']],
    ['one for every first part of an address, inside all pages below them', '/*/**', ['/:any/']],
    ['two that cross at one page', '/*/**', ['/docs/:page', '/:any/embed']],
    ['two that cross, with the pages below them', '/*/**', ['/docs/:page/*', '/:any/embed/*']],
    ['three that cross', '/**/x', ['/docs/*', '/:any/embed/*', '/:any/:page/x']],
  ])('own rules in the printed lines of a rule inside a list: %s', async (_name, glob, paths) => {
    const policies = ["script-src 'self'", "img-src 'none'", "font-src 'self'"]
    const rules = [own('/*', CSP), ...paths.map((path, i) => own(path, policies[i] as string))]
    const config: ZeroConfig = { security: { frame: [PARTNER] }, routeRules: { [glob]: { frame: ["'self'"] } } }
    await start(rules)
    await write({ [host.file]: host.pasted(await read(host.file), await printedBy(config)) })
    await host.build(config)
    const names = ['docs', 'embed', 'x']
    const two = names.flatMap((a) => names.map((b) => `/${a}/${b}`))
    const pages = [...names.map((a) => `/${a}`), ...two, ...two.flatMap((path) => names.map((c) => `${path}/${c}`))]
    for (const url of ['/', ...pages, ...pages.map((page) => `${page}/`)]) {
      const csp = (await host.sent(url))['content-security-policy'] ?? ''
      const theirs = rules.filter(({ path }) => rulePattern(path).test(url)).map(({ value }) => value as string)
      // Vercel sends the last one only.
      const wanted = host.file === 'vercel.json' ? theirs.slice(-1) : theirs
      expect([url, [CSP, ...policies].filter((policy) => csp.includes(policy))]).toEqual([url, [CSP, ...policies].filter((policy) => wanted.includes(policy))])
      // Every policy of the page has its list, or the last one alone would be open.
      const list = /frame-ancestors [^;,]*/.exec(served(config, url)['content-security-policy'] ?? '')?.[0]
      expect([url, csp.split(', ').at(-1)]).toEqual([url, expect.stringContaining(list as string)])
    }
  })

  it('the printed lines are enough: with them the build passes, every list is on its pages, and no policy of the file is lost', async () => {
    const B = "script-src 'self'"
    const paths = ['/', '/embed', '/embed/', '/docs', '/*', '/docs/*', '/embed/*', '/:any/embed', '/:any/*', '/docs/:page', '/*/embed', '/docs/*/embed']
    const lists: ZeroConfig[] = [
      { security: { frame: [PARTNER] } },
      { security: { frame: [PARTNER] }, routeRules: { '/docs/**': { frame: ["'self'"] }, '/docs/embed': { frame: 'deny' } } },
      { routeRules: { '/**/embed': { frame: [PARTNER] }, '/docs/*': { frame: 'deny' } } },
      { routeRules: { '/': { frame: [PARTNER] }, '/embed/**': { frame: [PARTNER] }, '/embed/*': { frame: false } } },
      { routeRules: { '/docs/**/embed': { frame: [PARTNER] }, '/*/x/**': { frame: ["'self'"] }, '/docs/**': { frame: 'same-origin' } } },
      { routeRules: { '/*/embed': { frame: [PARTNER] }, '/docs/**': { frame: ["'self'"] } } },
    ]
    const names = ['docs', 'embed', 'x']
    const two = names.flatMap((a) => names.map((b) => `/${a}/${b}`))
    const pages = [...names.map((a) => `/${a}`), ...two, ...two.flatMap((path) => names.map((c) => `${path}/${c}`)), '/docs/x/x/embed', '/embed/x/x/x']
    const urls = ['/', ...pages, ...pages.map((page) => `${page}/`), ...(host.name.startsWith('Cloudflare') ? [] : ['/embed.html', '/docs/embed.html', '/docs/x/embed/index.html'])]
    await write(Object.fromEntries([...pages.map((page) => `${page}/index.html`), '/embed.html', '/docs/embed.html'].map((file) => [`dist${file}`, file])))
    const splitPolicy = (csp: string): string[] => csp.split(', ').map((policy) => policy.replace(/;? ?frame-ancestors .*$/, ''))
    const wrong: unknown[] = []
    let stops = 0
    for (const first of paths) {
      for (const second of [null, ...paths.filter((_, i) => i % 3 === paths.indexOf(first) % 3)]) {
        const rules = [own(first, CSP), ...(second === null ? [] : [own(second, B)])]
        for (const config of lists) {
          await start(rules)
          const error = await host.build(config).then(() => null, (e: Error) => e.message)
          if (error !== null) {
            stops++
            const text = await read(host.file)
            const printed = error.split('\n\n').slice(1).join('\n\n')
            if (!error.includes('Add at the end of') || printed.trim() === '') { wrong.push({ rules, config, error }); continue }
            await write({ [host.file]: host.pasted(text, printed) })
            const again = await host.build(config).then(() => null, (e: Error) => e.message)
            if (again !== null) { wrong.push({ rules, config, printed, again }); continue }
          }
          const sent = await host.answers()
          for (const url of urls) {
            const headers = sent(url)
            const csp = headers['content-security-policy'] ?? ''
            const wanted = served(config, url)['content-security-policy'] ?? ''
            const list = /frame-ancestors (?!'none')/.test(wanted) && served(config, url)['x-frame-options'] === undefined ? /frame-ancestors [^;,]*/.exec(wanted)?.[0] : undefined
            if (list !== undefined && !csp.includes(list)) wrong.push({ url, rules, config, error, csp, list })
            const theirs = rules.filter(({ path }) => rulePattern(path).test(url)).map(({ value }) => value as string)
            // Vercel sends the last one only.
            const kept = host.file === 'vercel.json' ? theirs.slice(-1) : theirs
            if (kept.some((policy) => !splitPolicy(csp).includes(policy))) wrong.push({ url, rules, config, error, csp, kept })
          }
        }
      }
    }
    expect(wrong.slice(0, 2)).toEqual([])
    expect(stops).toBeGreaterThan(100)
  }, 60_000)

  it('a list and an own X-Frame-Options: the build stops and names the setting', async () => {
    await start([own('/*', 'SAMEORIGIN', 'X-Frame-Options')])
    await expect(host.build({ routeRules: { '/embed/**': { frame: [PARTNER] } } })).rejects.toThrow(
      /^\[Pyreon\] \S+ sets X-Frame-Options, .*`routeRules\["\/embed\/\*\*"\]\.frame` lists origins.*security: \{ frame: 'same-origin' \}/,
    )
  })

  it('no rule removes X-Frame-Options without something in its place', async () => {
    const FA = `${CSP}; frame-ancestors 'self'`
    const files: OwnRule[][] = [
      [],
      [own('/*', CSP)],
      [own('/*', FA)],
      [own('/embed/*', CSP)],
      [own('/embed/*', FA)],
      [own('/docs/*', FA)],
      [own('/*', CSP), own('/embed/*', FA)],
      [own('/*', FA), own('/embed/*', CSP)],
      [own('/*', FA), own('/embed/*', null)],
      [own('/*', 'SAMEORIGIN', 'X-Frame-Options')],
      [own('/*', 'SAMEORIGIN', 'X-Frame-Options'), own('/*', CSP)],
      [own('/embed/*', 'SAMEORIGIN', 'X-Frame-Options')],
      [own('/docs/*', 'SAMEORIGIN', 'X-Frame-Options'), own('/embed/*', CSP)],
      [own('/docs/*', 'SAMEORIGIN', 'X-Frame-Options'), own('/embed/*', FA)],
      [own('/docs/*', FA), own('/docs/*', CSP)],
    ]
    const policies = ['deny', 'same-origin', [PARTNER]] as const
    let built = 0
    for (const rules of files) {
      for (const frame of policies) {
        for (const inside of [undefined, ...policies]) {
          const config: ZeroConfig = { security: { frame }, ...(inside === undefined ? {} : { routeRules: { '/embed/**': { frame: inside }, '/docs/*': { frame: 'deny' } } }) }
          await start(rules)
          const stopped = await host.build(config).then(() => false, () => true)
          // Only a list can stop it.
          if (stopped) expect(Array.isArray(frame) || Array.isArray(inside)).toBe(true)
          if (stopped) continue
          built++
          for (const url of ['/', '/about', '/embed', '/embed/', '/embed/a/b/', '/docs', '/docs/intro', '/docs/intro/']) {
            const headers = await host.sent(url)
            const closed = headers['x-frame-options'] !== undefined || (headers['content-security-policy'] ?? '').includes('frame-ancestors')
            expect({ rules, frame, inside, url, closed }).toEqual({ rules, frame, inside, url, closed: true })
            // Where the file sets X-Frame-Options and no policy, that is the one that counts.
            const theirs = rules.filter(({ path }) => new RegExp(`^${path.replace('*', '.*')}$`).test(url))
            if (theirs.some(({ name }) => name === 'X-Frame-Options') && !theirs.some(({ name }) => name === 'Content-Security-Policy')) {
              expect({ rules, frame, inside, url, xfo: headers['x-frame-options'] }).toEqual({ rules, frame, inside, url, xfo: 'SAMEORIGIN' })
              expect(headers['content-security-policy']).not.toContain('frame-ancestors')
            }
          }
        }
      }
    }
    expect(built).toBeGreaterThan(60)
  })

  it('says when the own headers overrule a rule', async () => {
    await start([own('/*', `${CSP}; frame-ancestors 'self'`)])
    await host.build({ routeRules: { '/embed/**': { frame: 'deny' }, '/docs/*': { frame: 'same-origin' } } })
    const lines = warn.mock.calls.flat().join('\n')
    expect(lines).toMatch(/\[Pyreon\] \S+ has framing headers of its own, so `routeRules\["\/embed\/\*\*"\]\.frame` does not decide/)
    expect(lines).not.toContain('/docs/')
  })
})

type HeaderSet = Record<string, string>

describe.each(HOSTS)('the lines of any own file and any `routeRules`: $name', (host) => {
  beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}))
  const isCloudflare = host.name.startsWith('Cloudflare')
  const isVercel = host.file === 'vercel.json'
  const ANCESTORS = /frame-ancestors [^;,]*/g
  const listsOf = (csp = ''): string[] => [...new Set(csp.match(ANCESTORS))].sort()
  // Where a host may send one rule only, it is the last. `isOneValue`: it is one line, and a browser takes each policy in it.
  const deciding = (csp = '', isOneValue = isCloudflare): string => listsOf(isOneValue ? csp : csp.split(', ').at(-1)).join()
  const policiesOf = (csp = ''): string[] => [...new Set(csp.split(', ').map((policy) => policy.replace(/;? ?frame-ancestors .*$/, '')).filter(Boolean))].sort()

  /** The frame lists that `routeRules` and `security` can bring, as they stand in a policy. */
  const listsOfKeys = ({ security, routeRules = {} }: ZeroConfig): string[] => {
    const frames = [...Object.values(routeRules), ...(security === false ? [] : [security])].map((rule) => rule?.frame)
    const words: Record<string, string> = { deny: "'none'", 'same-origin': "'self'" }

    return frames.map((frame) => `frame-ancestors ${Array.isArray(frame) ? frame.join(' ') : words[String(frame)]}`)
  }

  /** What a page is compared with: the lines of the app, its config, and the headers of the server. */
  interface Compared {
    rules: readonly OwnRule[]
    config: ZeroConfig
    zero: HeaderSet
  }

  /** What is wrong with the headers `sent`, for a file that sends one of `theirs` alone. */
  function differences(it: Compared, url: string, theirs: readonly HeaderSet[], sent: HeaderSet): string[] {
    const { zero } = it
    const others = Object.keys(zero).filter((name) => name !== 'content-security-policy' && name !== 'x-frame-options')
    // Without a line of the file for it, a URL has one from zero.
    const isOneValue = isCloudflare || theirs[0]?.['content-security-policy'] === undefined
    const policies = theirs.map((own) => policyDifferences(it, url, own, sent, isOneValue))

    return [
      ...others.filter((name) => theirs.every((own) => sent[name] !== (own[name] ?? zero[name]))),
      ...(policies.some((wrong) => wrong.length === 0) ? [] : (policies[0] ?? [])),
    ]
  }

  function policyDifferences({ rules, config, zero }: Compared, url: string, theirs: HeaderSet, sent: HeaderSet, isOneValue: boolean): string[] {
    const [policy, want, has] = [theirs, zero, sent].map((headers) => headers['content-security-policy'])
    const isRemoved = isCloudflare && rules.some(({ path, name, value }) => value === null && name === 'Content-Security-Policy' && rulePattern(path).test(url))
    const isSame = policiesOf(has).join() === policiesOf(policy ?? want).join()
    const isRight = isSame || (policy === undefined && isRemoved && has === undefined)
    const isRule = deciding(has, isOneValue) === deciding(want)
    const isFrameLeft = (policy !== undefined || isRemoved) && isRule

    return [
      ...(isRight ? [] : [policy === undefined ? 'the policy of zero' : 'the policies']),
      ...(isOneValue && !isCloudflare && listsOf(policy).length > 0
        ? copyDifferences(policy, sent, isRule ? listsOfKeys(config) : [])
        : frameDifferences(theirs, sent, { isRule, isFrameLeft, xfo: zero['x-frame-options'] })),
    ]
  }

  /** The same for a page with the `policy` of its other form: one list, the last of the app. One of `orRule` can be a printed one. */
  function copyDifferences(policy: string | undefined, sent: HeaderSet, orRule: readonly string[]): string[] {
    const [last, lists] = [policy?.match(ANCESTORS)?.at(-1) ?? '', listsOf(sent['content-security-policy'])]

    return lists.length < 2 && (lists[0] === last || orRule.includes(last)) ? [] : ['the last list of the file']
  }

  function frameDifferences(theirs: HeaderSet, sent: HeaderSet, { isRule, isFrameLeft, xfo }: { isRule: boolean; isFrameLeft: boolean; xfo: string | undefined }): string[] {
    const [own, lists] = [listsOf(theirs['content-security-policy']), listsOf(sent['content-security-policy'])]
    const said = (kind: string, isRight: boolean): string[] => (isRight ? [] : [kind])
    if (own.length > 0) return said('the frame of the file', own.every((list) => lists.includes(list)))
    // Where the file sets or removes a policy, a printed line says the frame of the rule.
    if (theirs['x-frame-options'] !== undefined) {
      return said('the X-Frame-Options of the file', sent['x-frame-options'] === theirs['x-frame-options'] && (lists.length === 0 || isFrameLeft))
    }
    if (xfo === undefined) return said('the list', isRule && sent['x-frame-options'] === undefined)

    return said('the frame', isRule || (lists.length === 0 && sent['x-frame-options'] === xfo))
  }

<<<<<<< HEAD
  /** The forms of a name: as it is written, as a browser sends it, and with every sign encoded. */
  const asSent = (name: string): string => new URL(`http://a.example/${name}`).pathname.slice(1)
  const [one, other] = isCloudflare ? [asSent, encodeURIComponent] : [asItIs, asSent]
  // An expression for Vercel is for both forms of a name. For the others a line is for the form it is written in.
  const FORMS = isVercel ? [[one], [other]] : [[one], [other], [one, other]]
  // One path is in one form there. Another spelling of a name is no form of an address at all.
  const isMixed = isCloudflare

  it.each([
    ['docs', 'embed', 300],
    ['@acme', 'c++', 150],
    ['a b', 'café', 150],
    ['café', 'embed', 150],
  ] as const)('pages under %s and %s: every URL has the headers of the file, and the ones of zero for what the file leaves out', async (docs, embed, runs) => {
    const { random, pick } = seeded(5510)
=======
  // 800 random files, in four parts: under coverage on a busy runner they take more than a minute together.
  it.each([5510, 5511, 5512, 5513])('every URL has the headers of the file, and the ones of zero for what the file leaves out (seed %i)', async (seed) => {
    const { random, pick } = seeded(seed)
>>>>>>> 3a3fe0322265cbaacfb9855349b707d051a16eb2
    const some = <T>(most: number, make: (i: number) => T): T[] => Array.from({ length: Math.floor(random() * (most + 1)) }, (_, i) => make(i))
    let forms = [one]
    const own = (name: string): string => (name.startsWith(':') ? name : pick(forms)(name))
    const path = (): string => {
      const form = pick(forms)
      const names = [pick([docs, embed, ':p0']), ...some(2, (i) => pick([docs, embed, `:p${i + 1}`]))]

      return `/${names.map((name) => (isMixed || name.startsWith(':') ? own(name) : form(name))).join('/')}${pick(['', '', '/', '/*'])}`
    }
    const rule = (path: string): OwnRule => {
      const kind = random()
      if (kind < 0.1) return { path, name: 'Referrer-Policy', value: pick(['no-referrer', 'origin']) }
      if (kind < 0.13) return { path, name: 'X-Frame-Options', value: 'SAMEORIGIN' }
      // Few texts, so that lines repeat each other's policy.
      const policy = `${pick(['default', 'img'])}-src 'self'`

      return { path, name: 'Content-Security-Policy', value: kind < 0.2 ? null : kind < 0.35 ? `${policy}; frame-ancestors ${pick(["'self'", "'none'", 'https://own.example'])}` : policy }
    }
    const frame = (): FramePolicy => pick([[PARTNER], ["'self'"], [PARTNER], ["'self'", PARTNER], 'deny', 'same-origin', false] as const) as FramePolicy
    const glob = (): string => {
      const segments = some(3, () => pick([docs, embed, '*']))
      if (random() < 0.5) segments.splice(pick([0, segments.length, segments.length]), 0, '**')
      // Cloudflare takes one in a rule.
      if (!isCloudflare && random() < 0.2) segments.splice(pick([0, segments.length]), 0, '**')

      return `/${segments.join('/')}`
    }
    const pages = [docs, embed, 'x'].flatMap((a) => [`/${a}`, ...[docs, embed, 'x'].map((b) => `/${a}/${b}`)])
    pages.push(`/${docs}/${embed}/x`, `/${docs}/x/${embed}`, `/x/${embed}/${docs}`, `/${embed}/${docs}/${embed}`, '/x/x/x', `/${docs}/${docs}/x`)
    const urlsIn = (form: (name: string) => string): string[] => {
      const all = pages.map((page) => page.split('/').map(form).join('/'))

      return ['/', ...all, ...all.map((page) => `${page}/`), ...(isCloudflare ? [] : all.map((page) => `${page}/index.html`))]
    }
    const [oneUrls, otherUrls] = [urlsIn(one), urlsIn(other)]
    // Each URL with its other form.
    const both = [...new Map([...oneUrls.map((url, i) => [url, otherUrls[i] as string] as const), ...otherUrls.map((url, i) => [url, oneUrls[i] as string] as const)])]
    // Names that have one form are the same for every reader.
    const readings = isCloudflare || isVercel || both.every(([url, twin]) => url === twin) ? [asItIs] : [asItIs, _readPath]
    await write(Object.fromEntries(pages.map((page) => [`dist${page}/index.html`, page])))
    const wrong: Record<string, unknown[]> = {}
    const cases = new Set<string>()
    let printed = 0
<<<<<<< HEAD
    for (let run = 0; run < runs; run++) {
      forms = pick(FORMS)
      const urls = isVercel ? both.filter(([url]) => (forms[0] === one ? oneUrls : otherUrls).includes(url)) : both
      const rules = [rule(pick(['/*', '/*', '/', `/*/${own(embed)}`])), ...some(4, () => rule(path()))]
=======
    for (let run = 0; run < 200; run++) {
      const rules = [rule(pick(['/*', '/*', '/', '/*/embed']), 0), ...some(4, (i) => rule(path(), i + 1))]
>>>>>>> 3a3fe0322265cbaacfb9855349b707d051a16eb2
      const config: ZeroConfig = { security: { frame: frame() }, routeRules: Object.fromEntries(some(3, () => [glob(), { frame: frame() }])) }
      cases.add(JSON.stringify([rules, config]))
      const note = (kind: string, more: object): void => void (wrong[kind] ??= []).push({ rules, config, ...more })
      await write({ 'dist/_headers': '', 'routes.json': '[]', [host.file]: host.text(rules) })
      const alone = await Promise.all(readings.map((read) => host.answers(read)))
      const error = await host.build(config).then(() => null, (e: Error) => e.message)
      if (error !== null && !error.includes('Add at the end of')) {
        if (!/sets X-Frame-Options|zero does not print it|cannot tell which pages/.test(error)) note('stops without a reason', { error })
        continue
      }
      if (error !== null) {
        printed++
        await write({ [host.file]: host.pasted(await read(host.file), error.split('\n\n').slice(1).join('\n\n')) })
        const again = await host.build(config).then(() => null, (e: Error) => e.message)
        // An own `X-Frame-Options` on a page that has no own policy stops it on its own.
        if (again !== null && !again.includes('sets X-Frame-Options')) note('stops with its own lines', { error, again })
        if (again !== null) continue
      }
<<<<<<< HEAD
      const all = await Promise.all(readings.map((read) => host.answers(read)))
      const server = serverOf(config)
      for (const [url, twin] of urls) {
        const zero = server(url)
        for (const [i, own] of alone.entries()) {
          const [theirs, sent] = [own(url), all[i]?.(url) ?? {}]
          // Where nobody says which form counts, a page may have what the file has for the other one.
          const allowed = isCloudflare || isVercel ? [theirs] : [theirs, { ...own(twin), ...theirs }]
          for (const kind of differences({ rules, config, zero }, url, allowed, sent)) note(kind, { url, theirs, sent, zero, error, i })
        }
      }
    }
    expect(Object.fromEntries(Object.entries(wrong).map(([kind, cases]) => [kind, [cases.length, cases[0]]]))).toEqual({})
    expect(printed).toBeGreaterThan(runs / 8)
    expect(cases.size).toBeGreaterThan(runs * 0.95)
=======
      const all = await host.answers()
      const plan = planOf(config)
      for (const url of urls) {
        const [theirs, sent, zero] = [alone(url), all(url), served(config, url, plan)]
        for (const kind of differences(rules, url, theirs, sent, zero)) note(kind, { url, theirs, sent, zero, error })
      }
    }
    expect(Object.fromEntries(Object.entries(wrong).map(([kind, cases]) => [kind, [cases.length, cases[0]]]))).toEqual({})
    expect(printed).toBeGreaterThan(25)
>>>>>>> 3a3fe0322265cbaacfb9855349b707d051a16eb2
  }, 60_000)
})

describe('every pair of own rules ends in their policy or ours, never in neither', () => {
  beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}))
  const CSP = "default-src 'self'"
  const FA = `${CSP}; frame-ancestors 'self'`
  const LIST = [PARTNER]
  const CONFIGS: ZeroConfig[] = [
    {},
    { security: { frame: LIST } },
    { routeRules: { '/embed/**': { frame: LIST }, '/embed/admin': { frame: 'deny' } } },
    { security: { frame: LIST }, routeRules: { '/embed/**': { frame: 'same-origin' } } },
  ]
  const PATHS = ['/', '/about', '/foo-1', '/docs/a', '/docs/a/b', '/embed', '/embed/', '/embed/admin', '/embed/special', '/embed/a', '/embed/a/b', '/embed/a/b/c']
  const isClosed = (headers: Record<string, string>): boolean =>
    headers['x-frame-options'] !== undefined || (headers['content-security-policy'] ?? '').includes('frame-ancestors')
  const hasList = (config: ZeroConfig): boolean => JSON.stringify(config).includes(PARTNER)

  it('vercel.json: wildcards, parameters, expressions and conditions', async () => {
    interface Rule extends VercelRule {
      has?: { type: string; key: string }[]
    }
    const sources = ['/(.*)', '/:path*', '/embed/(.*)', '/embed/:id', '/embed/:a/:b', '/:any/special', '/((?!api/).*)', '/foo-(\\d+)', '/(docs|embed)/(.*)', '/embed/(a|b)/(.*)']
    const values: [string, string][] = [['Content-Security-Policy', CSP], ['Content-Security-Policy', FA], ['X-Frame-Options', 'SAMEORIGIN']]
    const pool = sources.flatMap((source) =>
      values.flatMap(([key, value]) => [{ source, headers: [{ key, value }] }, { source, headers: [{ key, value }], has: [{ type: 'header', key: 'x-some' }] }] as Rule[]),
    )
    const files = [...pool.map((rule) => [rule]), ...pool.flatMap((a) => pool.filter((_, i) => i % 7 === pool.indexOf(a) % 7).map((b) => [a, b]))]
    const open: unknown[] = []
    let built = 0
    for (const headers of files) {
      await write({ 'vercel.json': JSON.stringify({ headers }) })
      for (const config of CONFIGS) {
        const routes = await vercelSecurityRoutes(config, root).catch((error: Error) => error)
        if (routes instanceof Error) {
          // Only a list stops a build, and only beside a rule that has no `frame-ancestors`.
          const reason = hasList(config) && JSON.stringify(headers).replaceAll(FA, '').match(/default-src|SAMEORIGIN/) !== null
          expect({ headers, config, reason, message: routes.message }).toEqual({ headers, config, reason: true, message: expect.stringMatching(/^\[Pyreon\] vercel\.json sets /) })
          continue
        }
        built++
        for (const path of PATHS) {
          for (const met of [false, true]) {
            const sent = onVercel(routes, path)
            const theirs = headers.filter((rule) => sourcePattern(rule.source).test(path) && (rule.has === undefined || met)).flatMap((rule) => rule.headers)
            for (const { key, value } of theirs) sent[key.toLowerCase()] = value
            if (!isClosed(sent)) open.push({ headers, config, path, met })
            // Their X-Frame-Options is not overruled by a policy of ours.
            const own = theirs.map(({ key }) => key)
            if (own.includes('X-Frame-Options') && !own.includes('Content-Security-Policy') && (sent['content-security-policy'] ?? '').includes('frame-ancestors')) {
              open.push({ overruled: true, headers, config, path, met })
            }
          }
        }
      }
    }
    expect(open.slice(0, 3)).toEqual([])
    expect(built).toBeGreaterThan(files.length)
  })

  it.each(HOSTS.slice(0, 2))('$name: wildcards, placeholders and `!`', async (host) => {
    const paths = ['/*', '/embed/*', '/embed', '/embed/', '/:any/special', '/embed/:id', '/embed/:a/:b', '/docs/*']
    const values: [OwnRule['name'], string | null][] = [
      ['Content-Security-Policy', CSP],
      ['Content-Security-Policy', FA],
      ['X-Frame-Options', 'SAMEORIGIN'],
      ...(host.name.startsWith('Cloudflare') ? ([['Content-Security-Policy', null]] as [OwnRule['name'], null][]) : []),
    ]
    const pool = paths.flatMap((path) => values.map(([name, value]): OwnRule => ({ path, name, value })))
    const pages = PATHS.filter((path) => path.length > 1 && !path.endsWith('/'))
    await write(Object.fromEntries(pages.map((page) => [`dist${page}/index.html`, page])))
    const open: unknown[] = []
    let built = 0
    for (const rules of [...pool.map((rule) => [rule]), ...pool.flatMap((a, i) => pool.filter((_, k) => k % 5 === i % 5).map((b) => [a, b]))]) {
      for (const config of CONFIGS) {
        await write({ [host.file]: host.text(rules) })
        const stopped = await host.build(config).then(() => false, () => true)
        if (stopped) expect(hasList(config)).toBe(true)
        if (stopped) continue
        built++
        const text = await read(host.file)
        for (const path of [...pages, '/', '/embed/']) {
          const sent = host.name.startsWith('Cloudflare') ? onCloudflare(text, path) : readByAny(parseHeadersFile(text))(path)
          if (!isClosed(sent)) open.push({ rules, config, path })
        }
      }
    }
    expect(open.slice(0, 3)).toEqual([])
    expect(built).toBeGreaterThan(200)
  })
})

describe('a build passes only when it is proven that a frame list is on every page', () => {
  beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}))
  const CSP = "default-src 'self'"
  const cloudflare = async (text: string, config: ZeroConfig, dialect: 'cloudflare' | 'portable' = 'cloudflare'): Promise<string> => {
    await write({ 'dist/_headers': text })

    return writeSecurityHeadersFile({ dir: dist, config, dialect }).then(() => 'built', (error: Error) => error.message)
  }
  const vercel = async (headers: unknown[], config: ZeroConfig): Promise<string> => {
    await write({ 'vercel.json': JSON.stringify({ headers }) })

    return vercelSecurityRoutes(config, root).then(() => 'built', (error: Error) => error.message)
  }
  const csp = (value: string): { key: string; value: string }[] => [{ key: 'Content-Security-Policy', value }]

  it('Cloudflare: a key with two `**` is the first thing the build says', async () => {
    const config: ZeroConfig = { routeRules: { '/**/docs/**': { frame: [PARTNER] } } }
    for (const text of ['', `/*\n  Content-Security-Policy: ${CSP}\n`]) expect(await cloudflare(text, config)).toMatch(/^\[Pyreon\] routeRules\["\/\*\*\/docs\/\*\*"\]\.frame cannot be written .* Split it into several globs\.$/)
    // Elsewhere the lines have both.
    const message = await cloudflare(`/*\n  Content-Security-Policy: ${CSP}\n`, config, 'portable')
    for (const path of ['/docs/*', '/docs', '/:s0/docs/*', '/:s0/docs', '/:s0/*/docs/*', '/:s0/*/docs']) expect(message).toContain(`\n${path}\n  Content-Security-Policy: ${CSP}; frame-ancestors ${PARTNER}`)
  })

  it('Cloudflare: a policy, and below it `!` for pages that zero cannot tell', async () => {
    const text = `/:page\n  Content-Security-Policy: ${CSP}\n/docs*\n  ! Content-Security-Policy\n`
    const message = await cloudflare(text, { security: { frame: [PARTNER] } })
    expect(message).toContain('because it takes the place of the rule for /docs*, and zero cannot tell which pages that one is for.')
    // Not where the rule is for none of the pages.
    expect(await cloudflare(text.replace('/:page', '/embed/:page'), { routeRules: { '/embed/**': { frame: [PARTNER] } } })).toContain('Add at the end of _headers')
  })
  const EMBED_LIST: ZeroConfig = { routeRules: { '/embed/**': { frame: [PARTNER] } } }

  it('at any depth: the first URL of a policy belongs to one rule, a deeper one to the list', async () => {
    const config: ZeroConfig = { routeRules: { '/**/embed': { frame: [PARTNER] }, '/docs/*': { frame: 'deny' } } }
    expect(await cloudflare(`/docs/*\n  Content-Security-Policy: ${CSP}\n`, config)).toContain(`/docs/:s1/embed\n  Content-Security-Policy: ${CSP}; frame-ancestors ${PARTNER}\n`)
    expect(await vercel([{ source: '/docs/(.*)', headers: csp(CSP) }], config)).toContain(`${CSP}; frame-ancestors ${PARTNER}`)
    // And only for a policy that is on such a page.
    expect(await cloudflare(`/docs/:page\n  Content-Security-Policy: ${CSP}\n`, config)).toBe('built')
  })

  it('a key inside the pages of a printed line has a line of its own', async () => {
    const config: ZeroConfig = { routeRules: { '/docs/**': { frame: [PARTNER] }, '/*/new/**': { frame: 'same-origin' }, '/embed/new/*': { frame: 'deny' } } }
    const lines = (await vercel([{ source: '/(.*)', headers: csp(CSP) }], config)).split('\n').filter((line) => line.startsWith('{'))
    expect(lines.map((line) => /frame-ancestors [^"]*/.exec(line)?.[0])).toEqual([`frame-ancestors ${PARTNER}`, "frame-ancestors 'self'", "frame-ancestors 'none'"])
  })

  it('the file of the page above a printed line has a line of its own', async () => {
    const message = await cloudflare(`/*\n  Content-Security-Policy: ${CSP}\n`, { routeRules: { '/embed/*': { frame: [PARTNER] } } }, 'portable')
    // `:s1` is for `index.html` too.
    expect(message.split('\n').filter((line) => line.startsWith('/'))).toEqual(['/embed/:s1', '/embed/:s1/', '/embed/:s1/index.html', '/embed/index.html'])
    expect(message).toContain(`\n/embed/index.html\n  Content-Security-Policy: ${CSP}; frame-ancestors 'none'\n`)
  })

  it('a path that cannot be read stops it, unless it starts elsewhere or its policy has the origins', async () => {
    const at = (source: string, policy = CSP): Promise<string> => vercel([{ source, headers: csp(policy) }], EMBED_LIST)
    for (const source of ['/(docs|embed)/(.*)', '/embed-?(.*)', '/((?!api/).*)', '/embed/:id(\\d+)', '/:lang(en|de)/embed', '^/.+$']) expect([source, await at(source)]).toEqual([source, expect.stringContaining(`cannot tell which pages the rule is for`)])
    for (const source of ['/foo-(\\d+)', '/docs/:id(\\d+)', '/embedded/(a|b)', '/embeds:id?', '^/docs/a.b$']) expect([source, await at(source)]).toEqual([source, 'built'])
    expect(await at('/(docs|embed)/(.*)', `${CSP}; frame-ancestors 'self'`)).toBe('built')
    // A policy with the origins behind a path that cannot be read proves nothing for the one in front of it.
    const both = [{ source: '/(.*)', headers: csp(CSP) }, { source: '/((?!api/).*)', headers: csp(`frame-ancestors ${PARTNER}`) }]
    expect(await vercel(both, EMBED_LIST)).toContain('Add a rule for these pages')
    // One that is read, and counts last, does.
    expect(await vercel([both[1], { source: '/((?!api/).*)', headers: csp(CSP) }, { source: '/(.*)', headers: csp(`frame-ancestors ${PARTNER}`) }], EMBED_LIST)).toBe('built')
    expect(await cloudflare(`/emb*\n  Content-Security-Policy: ${CSP}\n`, EMBED_LIST)).toContain('for /emb*,')
    for (const path of ['/docs*', '/embe/*.pdf']) expect([path, await cloudflare(`${path}\n  Content-Security-Policy: ${CSP}\n`, EMBED_LIST)]).toEqual([path, 'built'])
  })

  it('a slash that is missing with an optional group: the path is for the page above it too', async () => {
    const list = { source: '/embed/(.*)', headers: csp(`frame-ancestors ${PARTNER}`) }
    for (const group of [':x?', ':x*(a|b)', ':x(\\d+)?', ':x(\\d+)*', '(a|b)?', '(\\d+)*']) {
      expect([group, await vercel([{ source: `/embed/${group}`, headers: csp(CSP) }, list], EMBED_LIST)]).toEqual([group, expect.stringContaining(`cannot tell which pages the rule is for`)])
    }
    // With `+`, or without any of the three, the slash is there.
    for (const group of [':x(\\d+)', '(a|b)', ':x(\\d+)+', '(a|b)+']) expect([group, await vercel([{ source: `/embed/${group}`, headers: csp(CSP) }, list], EMBED_LIST)]).toEqual([group, 'built'])
  })

  it('prints no rules where they would take the place of a policy whose pages it cannot tell', async () => {
    const everywhere = { source: '/(.*)', headers: csp(CSP) }
    const unclear = (source: string, extra = {}) => ({ source, headers: csp(`script-src 'self'; frame-ancestors ${PARTNER}`), ...extra })
    const LIST: ZeroConfig = { security: { frame: [PARTNER] } }
    const message = await vercel([everywhere, unclear('/((?!embed).*)')], LIST)
    expect(message).toBe(
      '[Pyreon] vercel.json sets a Content-Security-Policy, which leaves that header to the file, and `security.frame` lists origins, which only `frame-ancestors` in that header can do. ' +
        `Add a rule for these pages at the end of \`headers\` in vercel.json, with the whole policy they need and this at its end: \`; frame-ancestors ${PARTNER}\` for the pages of \`security.frame\`. ` +
        'zero does not print it, because it takes the place of the rule for /((?!embed).*), and zero cannot tell which pages that one is for.',
    )
    expect(await vercel([everywhere, unclear('/(.*)', { has: [{ type: 'header', key: 'x-a' }] })], LIST)).toContain('the rule for /(.*) (for some requests only), and')
    // What the message says is enough.
    expect(await vercel([everywhere, unclear('/((?!embed).*)'), { source: '/(.*)', headers: csp(`${CSP}; frame-ancestors ${PARTNER}`) }], LIST)).toBe('built')
    // A later rule takes the place of that policy anyway, or its pages are others.
    expect(await vercel([unclear('/((?!embed).*)'), everywhere], LIST)).toContain('Add at the end of `headers`')
    expect(await vercel([everywhere, unclear('/docs/(a|b)')], EMBED_LIST)).toContain('Add at the end of `headers`')
    // The rule inside the list is printed too, and takes the place of the policy there.
    const inside: ZeroConfig = { routeRules: { '/embed/*': { frame: [PARTNER] }, '/embed/admin/**': { frame: 'deny' } } }
    expect(await vercel([everywhere, { source: '/embed/admin/x(\\d+)', headers: csp("script-src 'self'") }], inside)).toContain('the rule for /embed/admin/x(\\d+), and')
    // Cloudflare adds a printed rule to the others, unless one inside a list has to take them back.
    const text = `/*\n  Content-Security-Policy: ${CSP}\n/emb*\n  Content-Security-Policy: frame-ancestors ${PARTNER}\n`
    expect(await cloudflare(text, EMBED_LIST)).toContain('Add at the end of _headers')
    expect(await cloudflare(text, inside)).toContain('the rule for /emb*, and')
  })

  it('an own X-Frame-Options stops it, unless a policy with the origins is proven to be on each of the pages', async () => {
    const sameOrigin = { source: '/(.*)', headers: [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }] }
    const withOrigins = (source: string): Promise<string> => vercel([sameOrigin, { source, headers: csp(`frame-ancestors ${PARTNER}`) }], EMBED_LIST)
    // Only the first rule is for /embed/private.
    expect(await withOrigins('/((?!embed/private).*)')).toContain('vercel.json sets X-Frame-Options')
    expect(await withOrigins('/(.*)')).toBe('built')
  })

  it('a `_headers` rule for one host name is one for some requests', async () => {
    const rule = `https://:project.pages.dev/embed/*\n  Content-Security-Policy: ${CSP}\n`
    expect(await cloudflare(rule, EMBED_LIST)).toContain('https://:project.pages.dev/embed/* (for some requests only)')
    expect(await cloudflare(rule.replace('/embed/*', '/docs/*'), EMBED_LIST)).toBe('built')
    expect(await cloudflare(`https://a.example/*\n  X-Robots-Tag: noindex\n  Content-Security-Policy: ${CSP}\n`, {})).toBe('built')
    expect(onCloudflare(await read('dist/_headers'), '/')['x-frame-options']).toBe('DENY')
  })

  it('names with encoded letters are the same names', async () => {
    const config: ZeroConfig = { routeRules: { '/café/**': { frame: [PARTNER] } } }
    expect(await cloudflare(`/caf%C3%A9/*\n  Content-Security-Policy: ${CSP}\n`, config)).toContain(`/caf%C3%A9/*\n  Content-Security-Policy: ${CSP}; frame-ancestors ${PARTNER}\n`)
    // Also where only the file has the name.
    expect(await cloudflare(`/embed/caf%C3%A9\n  Content-Security-Policy: ${CSP}\n`, EMBED_LIST)).toContain(`/embed/caf%C3%A9\n  Content-Security-Policy: ${CSP}; frame-ancestors ${PARTNER}\n`)
  })

  it.each([
    ['cloudflare', '@acme', ['', '/*']],
    ['cloudflare', 'Talk:Main', ['', '/*']],
    ['portable', 'café', ['', '/*', '.html']],
    ['portable', 'a b', ['', '/*', '.html']],
  ] as const)('a line of `_headers` (%s) is for the form of %s it is written in, and the others are printed', async (dialect, name, ends) => {
    const config: ZeroConfig = { routeRules: { [`/${name}/**`]: { frame: [PARTNER] } } }
    const sentAs = new URL(`http://a.example/${name}`).pathname.slice(1)
    // Cloudflare reads the path of a rule as a URL, where a `:` in a name is `%3A`.
    const forms = dialect === 'portable' ? [name, sentAs] : [...new Set([sentAs.replace(':', '%3A'), encodeURIComponent(name)])]
    const LISTED = `${CSP}; frame-ancestors ${PARTNER}`
    const IMAGES = "img-src 'self'"
    const all = `/*\n  Content-Security-Policy: ${CSP}\n`
    const pathsOf = (form: string): string[] => ends.map((end) => `/${form}${end}`)
    const everyPath = forms.flatMap(pathsOf)
    for (const form of forms) {
      const listed = pathsOf(form).map((path) => `${path}\n  Content-Security-Policy: ${LISTED}\n`).join('')
      for (const [own, printedPaths] of [
        [`/${form}/*\n  Content-Security-Policy: ${IMAGES}\n`, everyPath],
        [listed, everyPath.filter((path) => !pathsOf(form).includes(path))],
      ] as const) {
        const message = await cloudflare(`${all}${own}`, config, dialect)
        const printed = message.split('\n\n').slice(1).join('\n\n')
        expect([own, [...new Set(parseHeadersFile(printed).map(({ path }) => path))].sort()]).toEqual([own, [...printedPaths].sort()])
        expect([own, await cloudflare(`${all}${own}${printed}`, config, dialect)]).toEqual([own, 'built'])
        const text = await read('dist/_headers')
        for (const url of forms.flatMap((one) => [`/${one}`, `/${one}/`, `/${one}/a`])) {
          const policy = (dialect === 'portable' ? readByAny(parseHeadersFile(text))(url) : onCloudflare(text, url))['content-security-policy'] ?? ''
          const isOwn = own.includes(IMAGES) && url.startsWith(`/${form}/`)
          expect([own, url, policy.includes(`frame-ancestors ${PARTNER}`), policy.includes(CSP), policy.includes(IMAGES)]).toEqual([own, url, true, true, isOwn])
        }
      }
    }
  })

  it('a line of `_headers` with a name in another spelling: the build says how to write it when a list may be lost there', async () => {
    const config: ZeroConfig = { routeRules: { '/café/**': { frame: [PARTNER] } } }
    const own = `/caf%c3%a9/*\n  Content-Security-Policy: ${CSP}`
    for (const wider of ['', `/*\n  Content-Security-Policy: ${CSP}\n`]) {
      expect(await cloudflare(`${wider}${own}\n`, config, 'portable')).toMatch(/for \/caf%c3%a9\/\* \(write \/café\/\*\), and `routeRules\["\/café\/\*\*"\]\.frame` lists origins/)
    }
    // With the list in it, the page has it whichever way the host reads the name.
    await write({ 'dist/café/a/index.html': '' })
    expect(await cloudflare(`${own}; frame-ancestors ${PARTNER}\n`, config, 'portable')).toBe('built')
    const rules = parseHeadersFile(await read('dist/_headers'))
    for (const url of ['/café/a', '/caf%C3%A9/a']) for (const as of [asItIs, _readPath]) expect(readByAny(rules, as)(url)['content-security-policy']).toContain(`frame-ancestors ${PARTNER}`)
    // It is no other page where the host says how it reads a path, and nothing to say without a list.
    expect(await cloudflare(`${own}\n`, { routeRules: { '/café/**': { frame: 'deny' } } }, 'portable')).toBe('built')
  })

  it('an address has each of its names in the same form, and so have the printed lines', async () => {
    const config: ZeroConfig = { routeRules: { '/café/**': { frame: [PARTNER] } } }
    for (const [own, path] of [['/:page/a b', '/café/a b'], ['/:page/a%20b', '/caf%C3%A9/a%20b']]) {
      const text = `${own}\n  Content-Security-Policy: ${CSP}\n`
      const printed = (await cloudflare(text, config, 'portable')).split('\n\n').slice(1).join('\n\n')
      expect(parseHeadersFile(printed)).toEqual([{ path, set: [['content-security-policy', `${CSP}; frame-ancestors ${PARTNER}`]], unset: [] }])
      expect(await cloudflare(`${text}${printed}`, config, 'portable')).toBe('built')
    }
  })

  const listing = (list: string): string => `${CSP}; frame-ancestors ${list}`
  it.each<[name: string, own: [path: string, policy: string][], frames: Record<string, FramePolicy>, list: string | null, page?: string]>([
    ['the last list of the app', [['*', CSP], ['embed', listing("'none'")]], { '/**': ["'self'"] }, "'none'"],
    ['the last list of the app, with a policy below it that has none', [['embed', listing("'none'")], [':page', CSP]], { '/café/embed': false }, "'none'"],
    ['the last list of the app, which a key has too', [['embed', listing("'self'")], ['embed', CSP]], { '/café/**': ["'self'"], '/café/embed': false }, "'self'"],
    ['the last list of the app, not the one that the build prints', [['*', CSP], [':page', "img-src 'self'; frame-ancestors 'self'"]], { '/**': ["'self'", PARTNER] }, "'self'"],
    ['none with `frame: false`', [['*', CSP]], { '/café/**': [PARTNER], '/café/embed/**': false }, null],
    ['the last printed list', [['*', CSP]], { '/café/**': [PARTNER], '/café/embed/**': ["'self'"] }, "'self'"],
    ['the last printed list, below one for fewer pages', [['*', CSP]], { '/**': [PARTNER], '/café/*': 'deny', '/café/embed': ["'self'"] }, "'self'"],
    ['the last printed list, for the file of a page', [[':page/:part', CSP]], { '/café/*/*': [PARTNER], '/café/embed': ["'self'"] }, "'self'", 'embed/index.html'],
  ])('a page whose policy the file has for one form of its address has one list in the other form: %s', async (_name, own, frames, list, page = 'embed') => {
    const config: ZeroConfig = { routeRules: Object.fromEntries(Object.entries(frames).map(([key, frame]) => [key, { frame }])) }
    await write({ 'dist/café/embed/index.html': '' })
    for (const [form, other] of [['/café', '/caf%C3%A9'], ['/caf%C3%A9', '/café']] as const) {
      const text = own.map(([path, policy]) => `${form}/${path}\n  Content-Security-Policy: ${policy}\n`).join('')
      const answer = await cloudflare(text, config, 'portable')
      if (answer !== 'built') expect(await cloudflare(`${text}${answer.split('\n\n').slice(1).join('\n\n')}`, config, 'portable')).toBe('built')
      const { set } = parseHeadersFile(await read('dist/_headers')).findLast(({ path }) => path === `${other}/${page}`) as HeadersRule
      const policy = Object.fromEntries(set)['content-security-policy']
      expect([form, policy?.match(/frame-ancestors [^;,]*/g) ?? []]).toEqual([form, list === null ? [] : [`frame-ancestors ${list}`]])
      expect(policy).toContain(CSP)
    }
  })

  it('Cloudflare: a name that has one form is one address, however the line has it', async () => {
    const config: ZeroConfig = { routeRules: { '/café/**': { frame: [PARTNER] } } }
    const LISTED = `${CSP}; frame-ancestors ${PARTNER}`
    for (const path of ['/café/*', '/caf%C3%A9/*']) {
      const text = `${path.slice(0, -2)}\n  Content-Security-Policy: ${LISTED}\n${path}\n  Content-Security-Policy: ${LISTED}\n`
      expect([path, await cloudflare(text, config)]).toEqual([path, 'built'])
      expect(await cloudflare(`${path}\n  Content-Security-Policy: ${CSP}\n`, config)).toContain(`/caf%C3%A9/*\n  Content-Security-Policy: ${LISTED}`)
    }
  })

  it('the printed lines have each form of a name that a host may compare, and are enough', async () => {
    const list: ZeroConfig = { routeRules: { '/@acme/**': { frame: [PARTNER] }, '/@acme/a b': { frame: 'deny' } } }
    const linesOf = (message: string): string => message.split('\n\n').slice(1).join('\n\n')
    const file = `/*\n  Content-Security-Policy: ${CSP}\n`
    for (const [dialect, forms, others] of [['cloudflare', ['/@acme/*', '/%40acme/*', '/@acme/a%20b', '/%40acme/a%20b'], ['/@acme/a b']], ['portable', ['/@acme/*', '/@acme/a b', '/@acme/a%20b'], ['/%40acme/*']]] as const) {
      const printed = linesOf(await cloudflare(file, list, dialect))
      const paths = parseHeadersFile(printed).map(({ path }) => path)
      expect(paths).toEqual(expect.arrayContaining([...forms]))
      for (const path of others) expect(paths).not.toContain(path)
      expect(await cloudflare(`${file}${printed}`, list, dialect)).toBe('built')
    }
    const source = { source: '/(.*)', headers: csp(CSP) }
    const printed = JSON.parse(`[${linesOf(await vercel([source], list))}]`) as VercelRule[]
    expect(printed.map(({ source: path }) => path)).toContain(`/(${globTail('', '/@acme/**')})`)
    expect(await vercel([source, ...printed], list)).toBe('built')
  })

  it('a page under the name of its file, where the host has it', async () => {
    const config: ZeroConfig = { routeRules: { '/embed': { frame: [PARTNER] } } }
    const text = `/embed.html\n  Content-Security-Policy: ${CSP}\n`
    expect(await cloudflare(text, config, 'portable')).toContain(`/embed.html\n  Content-Security-Policy: ${CSP}; frame-ancestors ${PARTNER}\n`)
  })

  it('own rules that share more pages than it prints lines for: it names them', async () => {
    const names = ['a', 'b', 'c', 'd', 'e', 'f']
    const paths = names.map((name, i) => `/${names.map((_, k) => (k === i ? name : `:p${k}`)).join('/')}`)
    const config: ZeroConfig = { security: { frame: [PARTNER] }, routeRules: { '/*/**': { frame: ["'self'"] } } }
    const text = (of: string[]): string => ['/*', ...of].map((path, i) => `${path}\n  Content-Security-Policy: ${CSP}; report-uri /${i}\n`).join('')
    expect(await cloudflare(text(paths), config)).toContain(
      `zero does not print it, because the rules for ${paths.join(', ')} have too many pages in common, and what two of them share needs a rule of its own. Use fewer of them.`,
    )
    const message = await cloudflare(text(paths.slice(0, 5)), config)
    expect(message).toContain('Add at the end of _headers')
    expect(message).toContain('/a/b/c/d/e/:s5\n  ! Content-Security-Policy\n')
  })

  it('more rules than can be compared: it says so', async () => {
    const rules = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`/**/a${i}/**`, { frame: 'deny' as const }]))
    const message = await vercel([{ source: '/(.*)', headers: csp(CSP) }], { security: { frame: [PARTNER] }, routeRules: rules })
    expect(message).toMatch(/^\[Pyreon\] vercel\.json sets a Content-Security-Policy, .*too many rules/)
    // With `frame-ancestors` in every policy there is nothing to compare.
    const safe = [{ source: '/docs/(.*)', headers: csp(`${CSP}; frame-ancestors 'self'`) }]
    expect(await vercel(safe, { security: { frame: [PARTNER] }, routeRules: rules })).toBe('built')
  })
})

describe('the lines the build prints for each file', () => {
  const LIST: ZeroConfig = { routeRules: { '/embed/**': { frame: [PARTNER] }, '/embed/admin': { frame: 'deny' } } }
  const policy = (path: string, value: string | null): OwnRule => ({ path, name: 'Content-Security-Policy', value })
  const messageOf = async (host: Host, rules = [policy('/*', "default-src 'self';")], config = LIST): Promise<string> => {
    await write({ [host.file]: host.text(rules) })

    return host.build(config).then(() => 'built', (error: Error) => error.message)
  }

  const [cloudflare, portable, netlify, vercel] = HOSTS as [Host, Host, Host, Host]

  it('_headers on Cloudflare', async () => {
    expect(await messageOf(cloudflare)).toBe(`[Pyreon] _headers sets a Content-Security-Policy, which leaves that header to the file, and \`routeRules["/embed/**"].frame\` lists origins, which only \`frame-ancestors\` in that header can do. Add at the end of _headers:

/embed/*
  Content-Security-Policy: default-src 'self'; frame-ancestors https://partner.example
/embed
  Content-Security-Policy: default-src 'self'; frame-ancestors https://partner.example
/embed/admin
  ! Content-Security-Policy
  Content-Security-Policy: default-src 'self'; frame-ancestors 'none'
/embed/admin/
  ! Content-Security-Policy
  Content-Security-Policy: default-src 'self'; frame-ancestors 'none'
`)
  })

  it('_headers on Cloudflare: where the file removes its policy, the one of `security` with the list', async () => {
    const rules = [policy('/*', "default-src 'self'"), policy('/embed/*', null)]
    expect(await messageOf(cloudflare, rules, { routeRules: { '/embed/**': { frame: [PARTNER] } } })).toContain(`Add at the end of _headers:

/embed
  Content-Security-Policy: default-src 'self'; frame-ancestors https://partner.example
/embed/*
  ! Content-Security-Policy
  Content-Security-Policy: object-src 'none'; form-action 'self'; base-uri 'self'; frame-ancestors https://partner.example
`)
  })

  it('_headers on Cloudflare: where the file removes a policy and sets others below, the page has all of those', async () => {
    const rules = [policy('/*', null), policy('/docs/*', "img-src 'self'"), policy('/:page', null), policy('/docs', "script-src 'self'")]
    const lines = (await messageOf(cloudflare, rules, { security: { frame: [PARTNER] } })).split('Add at the end of _headers:\n\n')[1] ?? ''
    const text = `${headersText(rules)}${lines}`
    const sent = (url: string): string | undefined => onCloudflare(text, url)['content-security-policy']
    expect(sent('/docs/a')).toBe(`img-src 'self'; frame-ancestors ${PARTNER}`)
    expect(sent('/docs')).toBe(`script-src 'self'; frame-ancestors ${PARTNER}`)
    expect(sent('/about')).toContain(`form-action 'self'; base-uri 'self'; frame-ancestors ${PARTNER}`)
  })

  it('_headers elsewhere: without `!`, which only Cloudflare reads', async () => {
    const message = await messageOf(portable)
    expect(message).toContain("/embed/admin\n  Content-Security-Policy: default-src 'self'; frame-ancestors 'none'\n")
    expect(message).not.toContain('!')
  })

  it('netlify.toml', async () => {
    expect(await messageOf(netlify)).toContain(`Add at the end of netlify.toml:

[[headers]]
  for = "/embed/*"
  [headers.values]
    Content-Security-Policy = "default-src 'self'; frame-ancestors https://partner.example"
[[headers]]
  for = "/embed"
`)
  })

  it('vercel.json', async () => {
    const message = await messageOf(vercel)
    expect(message).toContain('Add at the end of `headers` in vercel.json:\n\n{"source":"/(embed(?:/[^/]+)*(?:/(?:index')
    expect(message).toContain(
      '"headers":[{"key":"Content-Security-Policy","value":"default-src \'self\'; frame-ancestors https://partner.example"}]},\n{"source":"/(embed/admin',
    )
  })

  it('vercel.json: a rule after one with `frame-ancestors` takes its place', async () => {
    const rules = [policy('/*', "frame-ancestors 'self'"), policy('/embed/*', "default-src 'self'")]
    expect(await messageOf(vercel, rules)).toContain(
      '{"source":"/embed/(.*)","headers":[{"key":"Content-Security-Policy","value":"default-src \'self\'; frame-ancestors https://partner.example"}]}',
    )
  })
})

// ─── Generated entries ──────────────────────────────────────────────────────

type HeadersOf = (url: URL | null) => Record<string, string>

const evaluate = (config: ZeroConfig): HeadersOf =>
  new Function(`${securityRuntime(config)}\nreturn __pyreonSecurityHeaders`)() as HeadersOf

describe('securityRuntime', () => {
  const CONFIGS: ZeroConfig[] = [{}, RULES, EXACT, BELOW, { ...RULES, base: '/app/' }, { ...RULES, base: '/café/' }, { security: { hsts: false, frame: 'same-origin' } }]
  const PATHS = [
    ...URLS, '/app', '/app/embed/x', '/%65mbed/x', '//embed//x', '/%zz', '/%65mbed/%zz', '/embed/%2561', '/embed/index.html', '/embed.html', '/embed/admin.html',
    '/docs/index.html', '/docs/intro/index.html', '/docs/intro/deep/index.html', '/index.html', '/app/index.html', '/app/embed/admin/index.html', '/embed%2Findex.html',
    '/embed%2Fx', '/embed%2Fadmin', '/embed%2fadmin', '/docs/a%2Fb', '/app/embed%2Fadmin', '/caf%C3%A9', '/caf%c3%a9/embed/x', '/caf%C3%A9/embed/%zz', '/café/embed/admin', '/cafe\u0301/embed/admin', '/embed%252Fadmin', '/embed/100%25',
  ]

  it('gives what the request pipeline gives in production', () => {
    vi.stubEnv('NODE_ENV', 'production')
    try {
      for (const config of CONFIGS) {
        const headersOf = evaluate(config)
        for (const origin of ['http://a.example', 'https://a.example', 'https://localhost', 'https://10.0.0.1', 'https://[::1]', 'https://x.local']) {
          for (const path of PATHS) {
            const url = new URL(origin + path)
            const expected = new Headers()
            addSecurityHeaders(expected, planOf(config), url)
            expect([url.href, headersOf(url)]).toEqual([url.href, Object.fromEntries(expected)])
          }
        }
      }
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('the time a frame rule takes grows with the path only, in the pipeline and in a runner', () => {
    const config: ZeroConfig = { routeRules: { '/**/a/**/a/**/a/**/b': { frame: false } } }
    const url = new URL(`https://a.example${'/a'.repeat(1500)}`)
    const headersOf = evaluate(config)
    const started = performance.now()
    expect(served(config, url.pathname)['x-frame-options']).toBe('DENY')
    expect(headersOf(url)['x-frame-options']).toBe('DENY')
    expect(performance.now() - started).toBeLessThan(500)
    expect(headersOf(new URL(`${url.href}/b`))['x-frame-options']).toBeUndefined()
  })

  it('a request without a URL gets the app-wide ones; `security: false` gives none', () => {
    expect(evaluate(RULES)(null)).toEqual(served({}, '/'))
    expect(evaluate({ security: false })(new URL('https://a.example/'))).toEqual({})
  })

  it("secured answers: the runner's own get the headers, the app's are left alone", async () => {
    const source = `${securityRuntime({})}
function __pyreonRequestUrl(path, origin) { return new URL(path, origin) }
${SECURED_ANSWERS_RUNTIME}
return { secured: __pyreonSecured, fromApp: __pyreonFromApp }`
    const { secured, fromApp } = new Function(source)() as {
      secured: (answer: (req: Request) => Response, origin: string | null) => (req: Request) => Promise<Response>
      fromApp: (res: Response) => Response
    }
    const own = await secured(() => new Response('x', { status: 400 }), null)(new Request('http://a.example/'))
    expect(own.headers.get('x-frame-options')).toBe('DENY')
    expect(own.headers.get('strict-transport-security')).toBeNull()
    const fixed = await secured(() => new Response('x'), 'https://a.example')(new Request('http://10.0.0.1/'))
    expect(fixed.headers.get('strict-transport-security')).toBe('max-age=31536000')
    const app = await secured(() => fromApp(new Response('x')), null)(new Request('http://a.example/'))
    expect([...app.headers.keys()]).toEqual(['content-type'])
  })
})

const TMP = join(import.meta.dirname, '..', '..', '.test-security-runners')

const ENTRY = `export default async (request) => {
  const { pathname } = new URL(request.url)
  if (pathname === "/boom") throw new Error("app failed")
  if (pathname === "/control") return new Response("app", { headers: { "x-note": "a\\u0001b", "x-frame-options": "SAMEORIGIN" } })
  return new Response("app", { headers: { "content-type": "text/plain", "content-security-policy": "frame-ancestors 'self'" } })
}
`

const RUNNERS = [
  { name: 'node', bin: which('node'), adapter: nodeAdapter, entry: 'index.js', args: [] as string[] },
  { name: 'bun', bin: which('bun'), adapter: bunAdapter, entry: 'index.ts', args: ['run'] },
]

describe.each(RUNNERS)('the $name runner', ({ name, bin, adapter, entry, args }) => {
  const out = join(TMP, name)
  let runner: Awaited<ReturnType<typeof startRunner>> | undefined
  const get = (path: string): Promise<RawResponse> => raw(runner?.port ?? 0, path)

  beforeAll(async () => {
    if (!bin) return
    await rm(out, { recursive: true, force: true })
    const files: Record<string, string> = {
      'server/entry-server.js': ENTRY,
      'robots.txt': 'User-agent: *',
      'embed/logo.svg': '<svg/>',
      'about/index.html': '<p>about</p>',
      '_pyreon-ssg-paths.json': JSON.stringify({ paths: ['/about'] }),
    }
    for (const [path, text] of Object.entries(files)) {
      await mkdir(dirname(join(out, path)), { recursive: true })
      await writeFile(join(out, path), text)
    }
    await adapter().build({
      kind: 'ssr',
      outDir: out,
      clientOutDir: out,
      serverEntry: join(out, 'server', 'entry-server.js'),
      projectRoot: out,
      config: EMBED,
    })
    runner = await startRunner(bin, [...args, join(out, entry)], { ORIGIN: 'https://site.example' })
  }, 60_000)

  afterAll(async () => {
    await runner?.stop()
    await rm(out, { recursive: true, force: true })
  })

  it.skipIf(!bin)('puts them on files, prerendered pages and its own errors, HSTS by the public origin', async () => {
    const https = { 'strict-transport-security': 'max-age=31536000' }
    const cases: [string, number][] = [['/robots.txt', 200], ['/embed/logo.svg', 200], ['/about', 200], ['/boom', 500]]
    for (const [path, status] of cases) {
      const res = await get(path)
      expect([path, res.status]).toEqual([path, status])
      expect(res.headers).toMatchObject({ ...served(EMBED, path), ...https })
    }
    // Files keep their own headers beside them.
    expect((await get('/embed/logo.svg')).headers).toMatchObject({ 'content-type': expect.stringContaining('image/svg'), 'x-frame-options': 'SAMEORIGIN' })
  })

  it.skipIf(!bin)('puts them on the answer to a method no handler gets', async () => {
    const res = await raw(runner?.port ?? 0, '/embed/x', undefined, 'TRACE')
    expect(res.status).toBe(501)
    expect(res.headers).toMatchObject(served(EMBED, '/embed/x'))
  })

  it.skipIf(!bin || name !== 'node')('an answer node refuses to send becomes a 500 of its own, with them', async () => {
    const res = await get('/control')
    expect(res.status).toBe(500)
    expect(res.headers).toMatchObject(served(EMBED, '/control'))
    expect(res.headers['x-note']).toBeUndefined()
  })

  it.skipIf(!bin)("leaves the app's own answers as the app made them", async () => {
    const res = await get('/')
    expect(res.body.toString()).toBe('app')
    expect(res.headers['content-security-policy']).toBe("frame-ancestors 'self'")
    expect(res.headers['x-frame-options']).toBeUndefined()
    expect(res.headers['x-content-type-options']).toBeUndefined()
  })
})
