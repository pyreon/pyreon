// @vitest-environment node
/**
 * Phase 6 — SSG page enhancements (pure helpers) + ISR tag invalidation +
 * the filesystem store.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createISRHandler } from '../isr'
import { createFsStore } from '../isr-fs-store'
import {
  hashCss,
  injectSpeculationRules,
  injectViewTransitions,
  linkStylerCss,
} from '../ssg-enhance'

const PAGE = '<!doctype html><html><head><title>x</title></head><body>hi</body></html>'

const LINKS_PAGE =
  '<!doctype html><html><head><title>x</title></head><body>' +
  '<a href="/docs/about">About</a>' + // prerendered
  '<a href="/docs/blog/post/?ref=nav#top">Post</a>' + // prerendered (trailing slash, query, hash)
  '<a href="/docs/account">Account</a>' + // server-rendered: never speculated
  '<a href="/docs/logout">Sign out</a>' + // a server route with a side effect: never speculated
  '<a href="https://other.example/x">Out</a>' +
  '<a href="//evil.example/docs/about">Proto-relative</a>' +
  '<a href="/\\evil.example/docs/about">Backslash</a>' +
  '<a class="x" href="/docs/about">Again</a>' +
  '</body></html>'

const PRERENDERED = new Set(['/docs/about', '/docs/blog/post', '/docs/'])

describe('injectSpeculationRules', () => {
  it('lists only the links to prerendered pages: never a server-rendered route or another origin', () => {
    const out = injectSpeculationRules(LINKS_PAGE, 'prefetch', PRERENDERED)
    expect(out).toContain(
      '<script type="speculationrules">{"prefetch":[{"source":"list","urls":["/docs/about","/docs/blog/post/"],"eagerness":"moderate"}]}</script></head>',
    )
    // The pre-fix blanket rule matched every same-origin URL, server routes included.
    const rules = out.slice(out.indexOf('<script type="speculationrules">'), out.indexOf('</head>'))
    expect(rules).not.toContain('href_matches')
    expect(rules).not.toContain('logout')
    expect(rules).not.toContain('account')
    expect(rules).not.toContain('evil')
  })

  it('prerender mode uses the prerender key', () => {
    expect(injectSpeculationRules(LINKS_PAGE, 'prerender', PRERENDERED)).toContain('{"prerender":[{"source":"list"')
  })

  it('no link to a prerendered page → nothing injected', () => {
    expect(injectSpeculationRules(PAGE, 'prefetch', PRERENDERED)).toBe(PAGE)
  })

  it('a URL cannot break out of the script or the replacement', () => {
    const page = '<html><head></head><body><a href="/a$&amp;</script>">x</a></body></html>'
    const out = injectSpeculationRules(page, 'prefetch', new Set(['/a$&</script>']))
    // `$&` stays literal (no replacement pattern), and `<` is escaped inside the script.
    expect(out).toContain('"urls":["/a$&\\u003c/script>"],"eagerness":"moderate"}]}</script></head>')
  })

  it('reads only real <a> tags: not <abbr>/<area>, not data-href, upper-case tags too', () => {
    const page =
      '<html><head></head><body><abbr href="/docs/about">a</abbr><area href="/docs/about">' +
      '<a data-href="/docs/about">x</a><A\nclass="y" HREF = "/docs/">y</A></body></html>'
    const out = injectSpeculationRules(page, 'prefetch', PRERENDERED)
    expect(out).toContain('"urls":["/docs/"]')
  })

  it.each([
    ['double-quoted', '<a href="/docs/about">x</a>'],
    ['single-quoted', "<a href='/docs/about'>x</a>"],
    ['unquoted', '<a href=/docs/about>x</a>'],
    ['unquoted, then another attribute', '<a href=/docs/about class=b>x</a>'],
    ['no space after the previous attribute', '<a class="b"href="/docs/about">x</a>'],
    ['a slash as the separator', '<a/href=/docs/about>x</a>'],
    ['after a valueless attribute', '<a download href="/docs/about">x</a>'],
    ['after a quoted `>` and a quoted `href=`', `<a title='> href="/docs/"' href="/docs/about">x</a>`],
    ['the first of two hrefs', '<a href="/docs/about" href="/docs/">x</a>'],
    // `İ` lower-cases to two code units: positions taken from a lower-cased copy drift.
    ['after text that changes length when lower-cased', `<p>${'İ'.repeat(40)}</p><a href="/docs/about">x</a>`],
  ])('finds the link as a browser does: %s', (_name, body) => {
    const page = `<html><head></head><body>${body}</body></html>`
    expect(injectSpeculationRules(page, 'prefetch', PRERENDERED)).toContain('"urls":["/docs/about"]')
  })

  it('runs in linear time on adversarial markup (no polynomial backtracking)', () => {
    const hostile = `<html><head></head><body>${'<a '.repeat(50_000)}</body></html>`
    const started = performance.now()
    expect(injectSpeculationRules(hostile, 'prefetch', PRERENDERED)).toBe(hostile)
    const unclosed = `<html><head></head><body>${'<a x'.repeat(50_000)}`
    expect(injectSpeculationRules(`${unclosed}</head>`, 'prefetch', PRERENDERED)).toBe(`${unclosed}</head>`)
    for (const part of ['<a href="', "<a href='", '<a/', '<a href= ', '<a b=\'<a b="', '<a' + ' '.repeat(50)]) {
      const page = `<html><head></head>${part.repeat(20_000)}`
      expect(injectSpeculationRules(page, 'prefetch', PRERENDERED)).toBe(page)
    }
    expect(performance.now() - started).toBeLessThan(1000)
  })

  it('no </head> → unchanged (body-only fragments)', () => {
    expect(injectSpeculationRules('<div>x</div>', 'prefetch', PRERENDERED)).toBe('<div>x</div>')
  })
})

describe('injectViewTransitions', () => {
  it('injects the cross-document opt-in', () => {
    expect(injectViewTransitions(PAGE)).toContain('@view-transition{navigation:auto}')
  })
})

describe('linkStylerCss', () => {
  const vars = '<style data-pyreon-vars="">:root{--a: 1px}</style>'
  const rules = '<style data-pyreon-styler="x">.a{color:red}</style>'
  const rest = '\n<title>t</title>'

  const link = async (head: string, keepPlace?: boolean) => {
    const files: string[] = []

    return { head: await linkStylerCss(head, async (css) => `/${files.push(css)}.css`, keepPlace), files }
  }

  it('writes the bare CSS, and puts a link in the place of the tag', async () => {
    expect(await link(rules + rest)).toEqual({
      head: `<link rel="stylesheet" data-pyreon-styler href="/1.css">${rest}`,
      files: ['.a{color:red}'],
    })
  })

  it('the variables of the theme have a file of their own, in front of the rules', async () => {
    expect(await link(`<meta>${vars}${rules}${rest}`)).toEqual({
      head: `<meta><link rel="stylesheet" data-pyreon-vars href="/1.css"><link rel="stylesheet" data-pyreon-styler href="/2.css">${rest}`,
      files: [':root{--a: 1px}', '.a{color:red}'],
    })
  })

  it('a page can have variables and no rule', async () => {
    expect(await link(vars + rest)).toEqual({
      head: `<link rel="stylesheet" data-pyreon-vars href="/1.css">${rest}`,
      files: [':root{--a: 1px}'],
    })
  })

  it('marks the place behind the rules, where the client adds its later ones, without an inline style', async () => {
    expect((await link(vars + rules + rest, true)).head).toBe(
      `<link rel="stylesheet" data-pyreon-vars href="/1.css"><link rel="stylesheet" data-pyreon-styler href="/2.css"><meta name="pyreon-styler" content="rules">${rest}`,
    )
  })

  it.each([
    ['no styler tag', '<title>t</title>'],
    ['an empty tag', `<style data-pyreon-styler=""></style>${rest}`],
    ['another style tag', '<style>.user{}</style><title>t</title>'],
    ['a tag that is not closed', '<style data-pyreon-styler="">.a{color:red}'],
  ])('leaves a head as it is with %s', async (_, head) => {
    expect(await link(head)).toEqual({ head, files: [] })
  })

  it('hashCss is stable + content-sensitive', () => {
    expect(hashCss('.a{}')).toBe(hashCss('.a{}'))
    expect(hashCss('.a{}')).not.toBe(hashCss('.b{}'))
    expect(hashCss('.a{}')).toMatch(/^[0-9a-f]{8}$/)
  })
})

describe('ISR — revalidateTag', () => {
  function makeHandler(tags: (req: Request) => string[]) {
    let renders = 0
    const handler = createISRHandler(
      async (req: Request) => {
        renders++
        return new Response(`render ${renders} of ${new URL(req.url).pathname}`, {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        })
      },
      { revalidate: 3600, tagsForRequest: tags },
    )

    return { handler, renders: () => renders }
  }

  it('drops every entry carrying the tag; untagged entries survive', async () => {
    const { handler, renders } = makeHandler((req) => {
      const p = new URL(req.url).pathname
      return p.startsWith('/posts') ? ['posts'] : []
    })
    await handler(new Request('http://x/posts/1'))
    await handler(new Request('http://x/posts/2'))
    await handler(new Request('http://x/about'))
    expect(renders()).toBe(3)
    // All cached now.
    await handler(new Request('http://x/posts/1'))
    expect(renders()).toBe(3)

    const result = await handler.revalidateTag('posts')
    expect(result.dropped).toBe(2)

    // Tagged entries re-render; untagged stays cached.
    await handler(new Request('http://x/posts/1'))
    await handler(new Request('http://x/about'))
    expect(renders()).toBe(4)
  })

  it('throws a clear error when the store lacks tag support', async () => {
    const handler = createISRHandler(async () => new Response('x'), {
      revalidate: 60,
      store: { get: () => undefined, set: () => {} }, // no setTags/keysByTag
      tagsForRequest: () => ['t'],
    })
    await expect(handler.revalidateTag('t')).rejects.toThrow(/setTags\/keysByTag/)
  })

  it('a throwing tagsForRequest never breaks caching (entry cached untagged)', async () => {
    let renders = 0
    const handler = createISRHandler(
      async () => {
        renders++
        return new Response('ok', { status: 200, headers: { 'content-type': 'text/html' } })
      },
      {
        revalidate: 3600,
        tagsForRequest: () => {
          throw new Error('boom')
        },
      },
    )
    await handler(new Request('http://x/a'))
    await handler(new Request('http://x/a'))
    expect(renders).toBe(1) // cached despite the tagging throw
  })
})

describe('createFsStore', () => {
  let dir: string
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('round-trips entries across store instances (restart survival)', async () => {
    dir = mkdtempSync(join(tmpdir(), 'pyreon-isr-fs-'))
    const a = createFsStore(dir)
    await a.set('/posts/1?x=1', { html: '<p>hi</p>', headers: {}, timestamp: 1 })
    // A NEW instance (fresh process) reads the same entry.
    const b = createFsStore(dir)
    const entry = await b.get('/posts/1?x=1')
    expect(entry).toEqual({ html: '<p>hi</p>', headers: {}, timestamp: 1 })
    await b.delete?.('/posts/1?x=1')
    expect(await b.get('/posts/1?x=1')).toBeUndefined()
  })

  it('tag index persists across instances', async () => {
    dir = mkdtempSync(join(tmpdir(), 'pyreon-isr-fs-'))
    const a = createFsStore(dir)
    await a.set('/p/1', { html: 'a', headers: {}, timestamp: 1 })
    await a.setTags?.('/p/1', ['posts'])
    const b = createFsStore(dir)
    expect(await b.keysByTag?.('posts')).toEqual(['/p/1'])
  })

  it('reads against a missing dir degrade to miss, never throw', async () => {
    dir = mkdtempSync(join(tmpdir(), 'pyreon-isr-fs-'))
    const store = createFsStore(join(dir, 'never-created'))
    expect(await store.get('/x')).toBeUndefined()
    expect(await store.keysByTag?.('t')).toEqual([])
  })
})
