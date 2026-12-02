/**
 * #5002 — `useHead({ htmlAttrs, bodyAttrs })` in zero's other render paths:
 * an ISR cache HIT serves the document its MISS rendered (attributes
 * included), and the dev SSR template fill and the SSG template injection
 * write them into the template's own tags (SSG end to end:
 * `integration/ssg-html-attrs.test.ts`).
 */
import { h } from '@pyreon/core'
import { useHead } from '@pyreon/head'
import { RouterView, type RouteRecord } from '@pyreon/router'
import { createHandler } from '@pyreon/server'
import { describe, expect, it } from 'vitest'
import { createISRHandler } from '../isr'
import { injectIntoTemplate } from '../ssr-build-shared'
import { fillDevTemplate } from '../vite-plugin'

const TEMPLATE =
  '<!doctype html><html class="dark"><head><!--pyreon-head--></head>' +
  '<body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>'

const Page = () => {
  useHead({ htmlAttrs: { lang: 'cs' }, bodyAttrs: { class: 'home' } })
  return h('h1', null, 'Domů')
}

const routes: RouteRecord[] = [{ path: '/', component: Page }]

describe('ISR', () => {
  it('a HIT serves the <html lang> its MISS rendered', async () => {
    const isr = createISRHandler(
      createHandler({ App: () => h(RouterView, null), routes, template: TEMPLATE, clientEntry: false }),
      { revalidate: 60 },
    )
    for (const expected of ['MISS', 'HIT']) {
      const res = await isr(new Request('http://localhost/'))
      expect(res.headers.get('x-isr-cache')).toBe(expected)
      const html = await res.text()
      expect(html).toContain('<html class="dark" lang="cs" data-pyreon-head-attrs="lang">')
      expect(html).toContain('<body class="home" data-pyreon-head-attrs="class" data-pyreon-head-class="home">')
    }
  })
})

describe('template fills', () => {
  const result = {
    head: '<title>t</title>',
    appHtml: '<h1>x</h1>',
    loaderScript: '',
    htmlAttrs: { lang: 'cs' },
    bodyAttrs: { 'data-page': 'p' },
  }

  it('dev SSR (fillDevTemplate) and SSG (injectIntoTemplate) write the same document', () => {
    const dev = fillDevTemplate(TEMPLATE, result)
    expect(dev).toContain('<html class="dark" lang="cs" data-pyreon-head-attrs="lang">')
    expect(dev).toContain('<body data-page="p" data-pyreon-head-attrs="data-page">')
    expect(injectIntoTemplate(TEMPLATE, result)).toBe(dev)
  })

  it('a template without placeholders still gets the attributes', () => {
    const bare = '<!doctype html><html><head></head><body><div id="app"></div></body></html>'
    const out = injectIntoTemplate(bare, result)
    expect(out).toContain('<html lang="cs" data-pyreon-head-attrs="lang">')
    expect(out).toContain('<body data-page="p" data-pyreon-head-attrs="data-page">')
    expect(out).toContain('<div id="app"><h1>x</h1></div>')
  })

  it('a result without attributes leaves the template as it was', () => {
    const plain = { head: '', appHtml: '', loaderScript: '' }
    expect(fillDevTemplate(TEMPLATE, plain)).toBe(
      TEMPLATE.replace('<!--pyreon-head-->', '').replace('<!--pyreon-app-->', '').replace('<!--pyreon-scripts-->', ''),
    )
  })
})
