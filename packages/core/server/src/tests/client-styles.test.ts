// @vitest-environment node
/**
 * The stylesheets of the built client in a page: which ones, in which order and
 * where they stand, for a page that is sent as one string, as a stream, and for
 * the parts that zero's static build composes (`renderPage`).
 */
import type { ComponentFn } from '@pyreon/core'
import { h, Suspense } from '@pyreon/core'
import { useHead } from '@pyreon/head'
import { createRouter, lazy, notFound, redirect, type RouteRecord, RouterView } from '@pyreon/router'
import { type ClientStyles, stylesheetLinks } from '../client-styles'
import { createHandler, type HandlerOptions } from '../handler'
import { island } from '../island'
import { compileTemplate, processCompiledTemplate, processTemplate } from '../html'
import { renderPage } from '../render-page'

const page = (file: string, component: ComponentFn, options: Partial<RouteRecord> = {}): Partial<RouteRecord> => ({
  component: lazy(() => Promise.resolve({ default: component }), { hmrId: file }),
  ...options,
})

const text = (value: string): ComponentFn => () => h('main', null, value)
const layout: ComponentFn = () => h('section', null, h(RouterView, null))

const throws: ComponentFn = () => {
  throw new Error('no page')
}

const Inner = island(() => Promise.resolve({ default: text('inner') }), { name: 'Inner', hydrate: 'load' })
const Outer = island(() => Promise.resolve({ default: () => h('div', null, h(Inner, null)) }), { name: 'Outer', hydrate: 'load' })
const Still = island(() => Promise.resolve({ default: text('still') }), { name: 'Still', hydrate: 'never' })
const Bare = island(() => Promise.resolve({ default: text('bare') }), { name: 'toString', hydrate: 'load' })

const Later = (async () => {
  await new Promise((done) => setImmediate(done))

  return h(Still, null)
}) as unknown as ComponentFn

const errorPage = text('error page') as NonNullable<RouteRecord['errorComponent']>

// pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: the layout's `notFoundComponent` answers
const routes = [
  {
    path: '/',
    ...page('/src/_layout.tsx', layout),
    notFoundComponent: text('not found'),
    children: [
      { path: '/', ...page('/src/index.tsx', text('home')) },
      { path: 'about', ...page('/src/about.tsx', text('about')) },
      { path: 'plain', ...page('/src/plain.tsx', text('plain')) },
      { path: 'counts', ...page('/src/about.tsx', () => h('main', null, h(Outer, null), h(Outer, null), h(Bare, null))) },
      { path: 'waits', ...page('/src/plain.tsx', () => h('main', null, h(Suspense, { fallback: 'wait' }, h(Later, null)))) },
      { path: 'slow', ...page('/src/plain.tsx', () => h('main', null, h(Later, null))) },
      { path: 'islands', ...page('/src/islands.tsx', text('islands'), { meta: { hydrate: 'islands' } as never }) },
      { path: 'islands-fail', ...page('/src/islands.tsx', throws, { errorComponent: errorPage, meta: { hydrate: 'islands' } as never }) },
      { path: 'fails', ...page('/src/about.tsx', throws, { errorComponent: errorPage }) },
      { path: 'no-data', ...page('/src/about.tsx', text('about'), { errorComponent: errorPage, loader: () => Promise.reject(new Error('no data')) }) },
      { path: 'gone', ...page('/src/about.tsx', text('about'), { loader: () => notFound() }) },
      { path: 'moved', ...page('/src/about.tsx', text('about'), { loader: () => redirect('/') }) },
      { path: 'denied', ...page('/src/about.tsx', text('about'), { beforeEnter: () => false }) },
      { path: 'titled', ...page('/src/about.tsx', () => {
        useHead({ title: 'Titled', meta: [{ name: 'x', content: 'y' }], bodyAttrs: { class: 'dark' }, htmlAttrs: { lang: 'cs' } })

        return h('main', null, 'titled')
      }) },
      {
        path: 'shop',
        ...page('/src/shop/_layout.tsx', layout, { errorComponent: errorPage }),
        children: [
          { path: 'cart', ...page('/src/shop/cart.tsx', text('cart')) },
          { path: 'broken', ...page('/src/shop/cart.tsx', throws) },
        ],
      },
      {
        path: 'team',
        errorComponent: errorPage,
        children: [
          { path: 'people', ...page('/src/about.tsx', text('people')) },
          { path: 'broken', ...page('/src/about.tsx', throws) },
        ],
      },
    ],
  },
] as RouteRecord[]

const STYLES: ClientStyles = {
  shared: ['/assets/start.css'],
  routes: {
    '/src/_layout.tsx': ['/assets/reset.css', '/assets/layout.css'],
    '/src/index.tsx': ['/assets/home.css'],
    // Shares a file with the layout, which put it in its place already.
    '/src/about.tsx': ['/assets/card.css', '/assets/reset.css', '/assets/about.css'],
    '/src/islands.tsx': ['/assets/islands.css'],
    '/src/shop/_layout.tsx': ['/assets/shop.css'],
    '/src/shop/cart.tsx': ['/assets/cart.css'],
  },
  islands: {
    Outer: ['/assets/card.css', '/assets/outer.css'],
    Inner: ['/assets/inner.css'],
    Still: ['/assets/still.css'],
    Other: ['/assets/other.css'],
  },
  lazy: {
    shared: ['/assets/menu.css'],
    routes: {
      '/src/about.tsx': ['/assets/map.css'],
      '/src/islands.tsx': ['/assets/reset.css', '/assets/quote.css'],
    },
  },
}

const LAYOUT = ['start', 'reset', 'layout']

const TEMPLATE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><!--pyreon-head--><link rel="stylesheet" crossorigin href="/assets/entry.css">
</head><body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>`

const App: ComponentFn = () => h(RouterView, null)

const namesIn = (html: string): string[] => [...html.matchAll(/<link rel="stylesheet" crossorigin href="\/assets\/([\w-]+)\.css">/g)].map((m) => m[1]!)

async function get(path: string, options: Partial<HandlerOptions> = {}): Promise<{ html: string; status: number; styles: string[] }> {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const answer = await createHandler({ App, routes, template: TEMPLATE, clientEntry: false, clientStyles: STYLES, ...options })(new Request(`http://localhost${path}`))
  const html = await answer.text()

  return { html, status: answer.status, styles: namesIn(html) }
}

afterEach(() => vi.restoreAllMocks())

describe.each(['string', 'stream'] as const)('a page links the stylesheets of what it shows (%s)', (mode) => {
  it.each([
    ['the page', '/', 200, ['home']],
    ['another page, a shared file where its layout put it', '/about', 200, ['card', 'about']],
    ['a page without styles', '/plain', 200, []],
    ['a page inside two layouts', '/shop/cart', 200, ['shop', 'cart']],
    ['a page in a group, a route without a component', '/team/people', 200, ['card', 'about']],
    ['a page that hydrates only its islands, with what `lazy()` loads', '/islands', 200, ['islands', 'menu', 'quote']],
    ['the error page of a page that hydrates only its islands', '/islands-fail', 500, ['menu']],
    ['the not-found page of an address without a route', '/nope', 404, []],
    ['the not-found page of a loader', '/gone', 404, []],
    ['the error page of a page that threw', '/fails', 500, []],
    ['the error page of a group, for a page in it', '/team/broken', 500, []],
  ])('%s', async (_what, path, status, own) => {
    const answer = await get(path, { mode })

    expect(answer.status).toBe(status)
    expect(answer.styles).toEqual(['entry', ...LAYOUT, ...own])
  })

  it.each(['/nope', '/gone'])('%s: a not-found page that hydrates only its islands has what `lazy()` loads', async (path) => {
    const { html, status, styles } = await get(path, { mode, routes: routes.map((route) => ({ ...route, notFoundMeta: { hydrate: 'islands' } as never })) })

    expect(status).toBe(404)
    expect(html).toContain('<meta name="pyreon-hydrate" content="islands">')
    expect(styles).toEqual(['entry', ...LAYOUT, 'menu'])
  })

  it('the error page of a layout has not the styles of what was in it', async () => {
    const { html, styles } = await get('/shop/broken', { mode })

    expect(html).toContain('error page')
    expect(styles).toEqual(['entry', ...LAYOUT])
  })

  it('a refused page has none of its routes', async () => {
    const { status, styles } = await get('/denied', { mode })

    expect(status).toBe(403)
    expect(styles).toEqual(['entry', 'start'])
  })

  it.each([
    ['a redirect', '/moved', 307, ''],
    ['a loader that failed', '/no-data', 500, 'Internal Server Error'],
  ])('%s is no page', async (_what, path, status, body) => {
    expect(await get(path, { mode })).toEqual({ status, html: body, styles: [] })
  })

  it('they are the last thing in the head, also with head tags and attributes of the page', async () => {
    const { html } = await get('/titled', { mode })
    const head = html.slice(html.indexOf('<head>'), html.indexOf('</head>'))

    expect(head.indexOf('Titled')).toBeGreaterThan(0)
    expect(head.indexOf('Titled')).toBeLessThan(head.indexOf('entry.css'))
    expect(head).toMatch(/entry\.css">\n(<link rel="stylesheet" crossorigin href="\/assets\/\w+\.css">\n){5}$/)
    expect(html).toContain('<html lang="cs"')
    expect(html).toContain('</head><body class="dark"')
  })

  it('without stylesheets the document is what it is without the option', async () => {
    const without = await get('/about', { mode, clientStyles: undefined })
    const empty = await get('/about', { mode, clientStyles: { shared: [], routes: {} } })

    expect(empty.html).toBe(without.html)
  })

  it('carry the nonce of the client build, as its own links do', async () => {
    const { html } = await get('/', { mode, clientStyles: { ...STYLES, nonce: 'NONCE' } })

    expect(html).toContain('<link rel="stylesheet" crossorigin href="/assets/home.css" nonce="NONCE">')
  })

})

describe('the place of the rules that the styler adds in the browser', () => {
  const PLACE = '<meta name="pyreon-styler" content="rules">'
  const EMPTY = '<style data-pyreon-styler=""></style>'
  const RULES = '<style data-pyreon-styler="">.a{color:red}</style>'
  const VARS = '<style data-pyreon-vars="">:root{--a: 1px}</style>'

  // An empty `<style>` is an inline style too: `style-src 'self'` refuses it.
  it.each([
    ['no rules', EMPTY, PLACE],
    ['the variables of the theme, no rules', VARS, `${VARS}${PLACE}`],
    ['rules, whose own tag is the place', RULES, RULES],
    ['variables and rules', VARS + RULES, VARS + RULES],
    ['no styler', '', ''],
  ])('%s', async (_, collected, expected) => {
    const { html } = await get('/', { collectStyles: () => collected })

    expect(html.slice(0, html.indexOf('<link'))).toBe(`<!doctype html>\n<html lang="en"><head><meta charset="utf-8">${expected && `${expected}\n`}`)
    expect(html.indexOf('start.css')).toBeGreaterThan(0)
  })

  // `script-src 'nonce-…'` alone: `style-src 'self'` refuses an empty `<style>` that carries the nonce.
  it.each([
    ['no rules', EMPTY, ''],
    ['the variables of the theme, no rules', VARS, VARS],
  ])('carries the nonce of the request and is no style: %s', async (_, collected, before) => {
    const { html } = await get('/', { collectStyles: () => collected, middleware: [(ctx) => void (ctx.locals.cspNonce = 'n0nce')] })

    expect(html).toContain(`<meta charset="utf-8">${before}<meta name="pyreon-styler" content="rules" nonce="n0nce">\n`)
    expect(html).not.toContain('<style data-pyreon-styler')
  })

  it('is not marked on a page that links no stylesheet', async () => {
    const { html } = await get('/', { clientStyles: undefined, collectStyles: () => EMPTY })

    expect(html).not.toContain('pyreon-styler')
  })
})

describe('the islands that render after the head of a stream went out', () => {
  const LATE = /<script([^>]*)>(\(function[^<]*)<\/script>((?:<link[^>]* data-pyreon-late>)+)<script([^>]*)>[^<]*<\/script>/g
  const lateIn = (html: string) =>
    [...html.matchAll(LATE)].map(([all, nonce, code, links, nonceBehind]) => ({
      nonce,
      nonceBehind,
      code: code!,
      links: links!,
      styles: [...links!.matchAll(/\/assets\/([\w-]+)\.css/g)].map((m) => m[1]),
      behind: html.slice(html.indexOf(all) + all.length),
    }))

  it.each([
    ['inside another island', '/counts', ['outer'], ['inner'], '<pyreon-island data-component="Inner"'],
    ['in a part that waits', '/waits', [], ['still'], '<template id="pyreon-t-0">'],
    ['behind a component that waits', '/slow', [], ['still'], '<pyreon-island data-component="Still"'],
  ])('%s: its links stand in front of it', async (_what, path, inHead, late, part) => {
    const { html } = await get(path, { mode: 'stream' })
    const head = html.slice(0, html.indexOf('</head>'))
    const [found, ...others] = lateIn(html)

    expect(namesIn(head)).toEqual(expect.arrayContaining(['entry', ...LAYOUT, ...inHead]))
    expect(namesIn(html)).toEqual(namesIn(head))
    expect(found!.styles).toEqual(late)
    expect(found!.behind.startsWith(part)).toBe(true)
    expect(others).toEqual([])
  })

  it('nothing is written when the head had them all', async () => {
    const { html } = await get('/about', { mode: 'stream' })

    expect(lateIn(html)).toEqual([])
    expect(html).not.toContain('data-pyreon-late')
  })

  it('the scripts and the links have the nonces of the page', async () => {
    const { html } = await get('/waits', {
      mode: 'stream',
      clientStyles: { ...STYLES, nonce: 'BUILD' },
      middleware: [(ctx) => void (ctx.locals.cspNonce = 'REQUEST')],
    })
    const [late] = lateIn(html)

    expect(late!.links).toBe('<link rel="stylesheet" crossorigin href="/assets/still.css" nonce="BUILD" data-pyreon-late>')
    expect([late!.nonce, late!.nonceBehind]).toEqual([' nonce="REQUEST"', ' nonce="REQUEST"'])
    expect(late!.code).toContain('(["/assets/still.css"],"BUILD")')
  })

  it('an address cannot end the script or the attribute', async () => {
    const { html } = await get('/waits', { mode: 'stream', clientStyles: { islands: { Still: ['/a"b</script>.css'] } } })

    expect(html).toContain(String.raw`(["/a\"b\u003C/script>.css"],null)</script>`)
    expect(html).toContain('<link rel="stylesheet" crossorigin href="/a&quot;b</script>.css" data-pyreon-late>')
  })
})

it('a page that is sent as one string has the links of all its islands in the head', async () => {
  expect((await get('/counts')).styles).toEqual(['entry', ...LAYOUT, 'card', 'about', 'outer', 'inner'])
  expect((await get('/waits')).styles).toEqual(['entry', ...LAYOUT, 'still'])
})

describe('renderPage', () => {
  const parts = async (path: string, clientStyles?: ClientStyles) => {
    const result = await renderPage(App, createRouter({ routes, mode: 'history', url: path }), path, { clientStyles })
    if (result.kind !== 'html') throw new Error(result.kind)

    return result
  }

  it('names the stylesheets of the page', async () => {
    expect((await parts('/about', STYLES)).stylesheets).toEqual(['start', 'reset', 'layout', 'card', 'about'].map((name) => `/assets/${name}.css`))
  })

  it('names those of its islands last', async () => {
    expect((await parts('/counts', STYLES)).stylesheets.slice(3)).toEqual(['card', 'about', 'outer', 'inner'].map((name) => `/assets/${name}.css`))
  })

  it('names none for an app that gives none', async () => {
    expect((await parts('/about')).stylesheets).toEqual([])
  })
})

describe('the place in the template', () => {
  const styles = stylesheetLinks(['/a.css'])
  const data = { head: '<title>T</title>', app: 'app', scripts: '', styles }

  it.each([
    ['</head>', '<html><head><!--pyreon-head--></head><body><div id="app"><!--pyreon-app--></div></body></html>', '</title><link rel="stylesheet" crossorigin href="/a.css">\n</head>'],
    ['<body>, without </head>', '<html><!--pyreon-head--><body><div id="app"><!--pyreon-app--></div></body></html>', '</title><link rel="stylesheet" crossorigin href="/a.css">\n<body>'],
    ['the head slot, without either', '<!--pyreon-head--><div id="app"><!--pyreon-app--></div>', '</title><link rel="stylesheet" crossorigin href="/a.css">\n<div id="app">'],
    ['the real </head>', '<html><head><!-- </head> --><script>"</head>"</script><!--pyreon-head--></head><body><!--pyreon-app--></body></html>', '</title><link rel="stylesheet" crossorigin href="/a.css">\n</head><body>'],
  ])('is in front of %s', (_place, template, expected) => {
    expect(processTemplate(template, data)).toContain(expected)
  })

  it('is behind the head tags of a template that was compiled by hand', () => {
    const { parts } = compileTemplate(TEMPLATE)

    expect(processCompiledTemplate({ parts }, data)).toContain('</title>\n<link rel="stylesheet" crossorigin href="/a.css">\n')
  })

  it('an address is written as an attribute', () => {
    expect(stylesheetLinks(['/a.css?x=1&y="'])).toBe('<link rel="stylesheet" crossorigin href="/a.css?x=1&amp;y=&quot;">\n')
  })
})
