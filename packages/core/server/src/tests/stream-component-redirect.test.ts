import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { ErrorBoundary, For, h, lazy, Suspense } from '@pyreon/core'
import { redirect, RouterView } from '@pyreon/router'
import { _escSole, _ssr, _ssrAttr, _ssrAttrGen, _ssrDeferred, _ssrNode } from '@pyreon/runtime-server'
import { type DefaultTreeAdapterTypes, parse } from 'parse5'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { clientRedirectMarkup, createHandler } from '../handler'
import type { Middleware } from '../middleware'

// #5209: in stream mode a component that throws `redirect()` is answered with
// the redirect. Before the headers go out that is the 3xx string mode answers
// (the page's render stops). After they went out it is a client-side redirect
// written into the document (a script and a meta refresh, the target checked
// as for a 3xx), and the document closes without the client entry.
describe('createHandler stream mode — a component redirect()', () => {
  const to = (target: string, status?: 301 | 302 | 303 | 307 | 308): ComponentFn => () =>
    status === undefined ? redirect(target) : redirect(target, status)
  /** `component` once a chunk load resolves: the stream flushes what rendered before it first. */
  const later = (component: ComponentFn) =>
    lazy(() => new Promise<{ default: ComponentFn }>((resolve) => setTimeout(() => resolve({ default: component }), 5)))
  const page =
    (...parts: ComponentFn[]): ComponentFn =>
    () =>
      h('main', null, h('h1', null, 'before'), ...parts.map((part) => h(part, null)), h('footer', null, 'AFTER_THE_REDIRECT'))
  // Built per handler: a `lazy()` that loaded once renders synchronously after.
  const routes = () => [
    { path: '/before', component: page(to('/login', 303)) },
    {
      path: '/boundary',
      component: page(() => h(ErrorBoundary, { fallback: () => h('p', null, 'caught') }, h(to('/login', 303), null))),
    },
    { path: '/after', component: page(later(to('/login', 307))) },
    { path: '/suspense', component: page(() => h(Suspense, { fallback: h('p', null, 'loading') }, h(later(to('/next')), null))) },
    { path: '/unsafe-before', component: page(to('javascript:alert(1)')) },
    { path: '/unsafe', component: page(later(to('javascript:alert(1)'))) },
    { path: '/escaped', component: page(later(to('/q?a="</script><b>&x=\u2028'))) },
  ]
  const App: ComponentFn = () => h(RouterView, null)
  const handler = (middleware: Middleware[] = []) =>
    createHandler({ App, routes: routes(), mode: 'stream', middleware, clientEntry: '/entry-client.js' })
  const get = (path: string, init?: RequestInit) => handler()(new Request(`http://localhost${path}`, init))

  let warn: ReturnType<typeof vi.spyOn>
  let error: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    error = vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    warn.mockRestore()
    error.mockRestore()
  })

  describe('before the first flush: the 3xx', () => {
    test('a component in the shell', async () => {
      const res = await get('/before')
      expect(res.status).toBe(303)
      expect(res.headers.get('location')).toBe('/login')
      expect(await res.text()).toBe('')
    })

    test('inside an <ErrorBoundary>, which passes it on', async () => {
      const res = await get('/boundary')
      expect(res.status).toBe(303)
      expect(res.headers.get('location')).toBe('/login')
    })

    test('a HEAD request', async () => {
      const res = await get('/before', { method: 'HEAD' })
      expect(res.status).toBe(303)
      expect(res.headers.get('location')).toBe('/login')
    })

    test('a target safeRedirectLocation refuses goes to /', async () => {
      const res = await get('/unsafe-before')
      expect(res.status).toBe(307)
      expect(res.headers.get('location')).toBe('/')
    })

    test('not logged as a render error', async () => {
      await (await get('/before')).text()
      expect(error).not.toHaveBeenCalled()
    })
  })

  describe('after the first flush: a client-side redirect', () => {
    test('the document leaves for the target, without the client entry or the rest of the page', async () => {
      const res = await get('/after')
      expect(res.status).toBe(200)
      const html = await res.text()
      expect(html).toContain('<h1>before</h1>')
      expect(html).toContain('<meta http-equiv="refresh" content="0;url=/login"><script>location.replace("/login")</script>')
      expect(html).not.toContain('AFTER_THE_REDIRECT')
      expect(html).not.toContain('/entry-client.js')
      expect(html).toMatch(/<\/html>\s*$/)
      expect(warn.mock.calls.flat().join(' ')).toContain("Throw it from the route's loader or a guard")
    })

    test("in a late Suspense boundary's children", async () => {
      const html = await (await get('/suspense')).text()
      expect(html).toContain('<script>location.replace("/next")</script>')
      expect(html).not.toContain('/entry-client.js')
    })

    test('a target safeRedirectLocation refuses goes to /', async () => {
      const html = await (await get('/unsafe')).text()
      expect(html).toContain('<meta http-equiv="refresh" content="0;url=/"><script>location.replace("/")</script>')
      expect(html).not.toContain('javascript:')
    })

    test('the target is escaped for the attribute and the script', async () => {
      const html = await (await get('/escaped')).text()
      expect(html).toContain('content="0;url=/q?a=&quot;&lt;/script&gt;&lt;b&gt;&amp;x=%E2%80%A8"')
      expect(html).toContain('location.replace("/q?a=\\"\\u003c/script>\\u003cb>&x=%E2%80%A8")')
      expect(html).not.toContain('</script><b>')
    })

    // `safeRedirectLocation` percent-encodes both; the script text does not rely on it.
    test.each(['2028', '2029'])('the line separator U+%s in a target is escaped in the script', (code) => {
      const html = clientRedirectMarkup(`/q?a=${String.fromCodePoint(Number.parseInt(code, 16))}b`, '')
      expect(html).toContain(`<script>location.replace("/q?a=\\u${code}b")</script>`)
    })

    test('the script carries the request CSP nonce', async () => {
      const setNonce: Middleware = (ctx) => {
        ctx.locals.cspNonce = 'n0nce42'
      }
      const html = await (await handler([setNonce])(new Request('http://localhost/after'))).text()
      expect(html).toContain('<script nonce="n0nce42">location.replace("/login")</script>')
    })
  })

  // A batch goes to the client as soon as 4 KB are there, and the redirect follows
  // the last one. The text moves that limit over every piece of the element.
  describe('a redirect behind a full batch: the browser leaves', () => {
    const Wait = (async () => {
      await new Promise((resolve) => setTimeout(resolve))

      return null
    }) as unknown as ComponentFn
    const Rest: ComponentFn = () => h('b', null, 'rest')
    /** The page whose component redirects after `content` and a little more. */
    const answer = async (content: () => VNodeChild): Promise<string> => {
      const Page: ComponentFn = () =>
        h('main', null, h(Wait, null), content(), h(Rest, null), h(Rest, null), h(Rest, null), h(to('/next'), null))
      const handle = createHandler({ App, routes: [{ path: '/', component: Page }], mode: 'stream', clientEntry: '/entry-client.js' })

      return (await handle(new Request('http://localhost/'))).text()
    }
    /** What a browser finds in `html` that leaves the page. */
    const redirectsIn = (html: string): string[] => {
      const found: string[] = []
      const walk = (node: DefaultTreeAdapterTypes.ParentNode): void => {
        for (const child of node.childNodes) {
          if (!('tagName' in child)) continue
          const text = child.childNodes[0]
          if (child.tagName === 'meta' && child.attrs.some((attr) => attr.value === 'refresh')) found.push('refresh')
          if (child.tagName === 'script' && text && 'value' in text && text.value.startsWith('location')) found.push(text.value)
          walk(child)
        }
      }
      walk(parse(html))

      return found
    }
    const leaves = ['refresh', 'location.replace("/next")']
    const elements: [string, (text: string) => VNodeChild][] = [
      [
        // `<div><p>{text}</p><section class={…} title={…}><Rest /></section></div>` as the compiler writes it.
        'a compiled tag',
        (text) =>
          _ssrDeferred(
            () =>
              _ssr(
                ['<div><p>', '</p><section', '', '>', '</section></div>'],
                _escSole(text),
                _ssrAttr('section', 'class', 'big'),
                _ssrAttrGen('title', 'T'),
                _ssrNode(h(Rest, null)),
              ) as never,
          ) as unknown as VNodeChild,
      ],
      ['a title', (text) => h('title', null, text)],
      ['a textarea', (text) => h('textarea', { defaultValue: text })],
      ['a script', (text) => h('script', { type: 'application/json', dangerouslySetInnerHTML: { __html: text } })],
    ]

    test.each(elements)('%s', async (_name, element) => {
      let sent = 0
      for (let length = 4030; length <= 4100; length++) {
        const html = await answer(() => element('x'.repeat(length)))
        if (html.includes('xxx')) sent++
        expect(redirectsIn(html), `${length} characters`).toEqual(leaves)
      }
      // Otherwise no batch went out before the redirect, and the loop proves nothing.
      expect(sent).toBeGreaterThan(0)
    })

    // The component is in an element that takes no other elements, or not all of them.
    const inside: [string, string, string][] = [
      ['colgroup', '<table><colgroup>', '</colgroup></table>'],
      ...['math', 'noscript', 'select', 'svg', 'template', 'textarea', 'title'].map(
        (tag) => [tag, `<${tag}>`, `</${tag}>`] as [string, string, string],
      ),
    ]
    test.each(inside)('a component in a <%s>', async (tag, open, close) => {
      const parts = () => [h(Rest, null), h(later(to('/next')), null)]
      const ways: (() => VNodeChild)[] = [
        () => (tag === 'colgroup' ? h('table', null, h(tag, null, ...parts())) : h(tag, null, ...parts())),
        () => _ssrDeferred(() => _ssr([open, '', close], ...parts().map((part) => _ssrNode(part))) as never) as unknown as VNodeChild,
      ]
      for (const content of ways) expect(redirectsIn(await answer(content))).toEqual(leaves)
    })

    // The closing marker of a list names the key of every row, in one comment.
    // The rows move the end of the batch over it.
    test.each([
      ['number', (i: number) => i],
      ['string', (i: number) => `row-${i}`],
    ] as [string, (i: number) => string | number][])('a list with %s keys', async (_name, keyOf) => {
      let sent = 0
      for (let rows = 100; rows <= 1000; rows += 10) {
        const each = Array.from({ length: rows }, (_, i) => keyOf(i))
        const html = await answer(() =>
          h('ul', null, h(For<string | number>, { each, by: (key) => key, children: (key) => h('li', null, key) })),
        )
        if (html.includes('<li>')) sent++
        expect(redirectsIn(html), `${rows} rows`).toEqual(leaves)
      }
      expect(sent).toBeGreaterThan(0)
    })
  })

  describe('a redirect never waits for the next chunk', () => {
    test('a late Suspense redirect next to a sibling that never settles: the redirect goes out at once, and the response ends', async () => {
      const never = lazy(() => new Promise<{ default: ComponentFn }>(() => {}))
      const Page = page(
        () => h(Suspense, { fallback: h('p', null, 'loading a') }, h(later(to('/next')), null)),
        () => h(Suspense, { fallback: h('p', null, 'loading b') }, h(never, null)),
      )
      const res = await createHandler({
        App,
        routes: [{ path: '/', component: Page }],
        mode: 'stream',
        suspenseTimeoutMs: Infinity,
        clientEntry: '/entry-client.js',
      })(new Request('http://localhost/'))
      expect(res.status).toBe(200)
      const started = Date.now()
      let timer: ReturnType<typeof setTimeout> | undefined
      const timedOut = new Promise<string>((resolve) => {
        timer = setTimeout(() => resolve('TIMED OUT'), 1000)
      })
      const html = await Promise.race([res.text(), timedOut]).finally(() => clearTimeout(timer))
      expect(html).toContain('<script>location.replace("/next")</script>')
      expect(html).not.toContain('/entry-client.js')
      expect(Date.now() - started).toBeLessThan(500)
    })
  })
})
