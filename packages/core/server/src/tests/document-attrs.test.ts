// @vitest-environment node
/**
 * #5002 — `useHead({ htmlAttrs, bodyAttrs })` reaches the served document's
 * own `<html>` / `<body>` tags, in every string-mode render: an ordinary page,
 * an islands-only page and the not-found page, through `createHandler` (the
 * production server; ISR caches its output) and through the template
 * functions custom servers call. The head's value wins per attribute and
 * `class` is merged with the template's.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { useHead } from '@pyreon/head'
import { type RouteRecord, RouterView } from '@pyreon/router'
import { createHandler } from '../handler'
import { compileTemplate, processCompiledTemplate, processTemplate } from '../html'

const TEMPLATE = `<!DOCTYPE html>
<html lang="en" class="dark">
<head><meta charset="UTF-8"><!--pyreon-head--></head>
<body class="page"><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body>
</html>`

const Czech: ComponentFn = () => {
  useHead({ title: 'Domů', htmlAttrs: { lang: 'cs', class: 'theme-cs' }, bodyAttrs: { class: 'home' } })
  return h('h1', null, 'Domů')
}

const Plain: ComponentFn = () => h('p', null, 'no head attrs')

const NotFound: ComponentFn = () => {
  useHead({ htmlAttrs: { lang: 'de' } })
  return h('p', { 'data-testid': 'not-found' }, 'Nicht gefunden')
}

const routes: RouteRecord[] = [
  {
    path: '/',
    component: RouterView,
    notFoundComponent: NotFound,
    children: [
      { path: '/cs', component: Czech },
      { path: '/plain', component: Plain },
      { path: '/islands', component: Czech, meta: { hydrate: 'islands' } },
    ],
  },
] as RouteRecord[]

async function serve(path: string): Promise<{ status: number; html: string }> {
  const handler = createHandler({ App: RouterView, routes, template: TEMPLATE, clientEntry: false })
  const res = await handler(new Request(`http://localhost${path}`))
  return { status: res.status, html: await res.text() }
}

describe('createHandler (string mode) writes htmlAttrs / bodyAttrs into the document', () => {
  test('a page: head wins per attribute, class merged with the template', async () => {
    const { html } = await serve('/cs')
    expect(html).toContain('<html lang="cs" class="dark theme-cs" data-pyreon-head-attrs="lang,class" data-pyreon-head-class="theme-cs">')
    expect(html).toContain('<body class="page home" data-pyreon-head-attrs="class" data-pyreon-head-class="home">')
    expect(html).toContain('<title>Domů</title>')
  })

  test('an islands-only page', async () => {
    const { html } = await serve('/islands')
    expect(html).toContain('<html lang="cs" class="dark theme-cs" data-pyreon-head-attrs="lang,class" data-pyreon-head-class="theme-cs">')
    expect(html).toContain('<body class="page home" data-pyreon-head-attrs="class" data-pyreon-head-class="home">')
  })

  test('the not-found page', async () => {
    const { status, html } = await serve('/nope')
    expect(status).toBe(404)
    expect(html).toContain('<html lang="de" class="dark" data-pyreon-head-attrs="lang">')
  })

  test('a page that sets none serves the template tags byte-for-byte', async () => {
    const { html } = await serve('/plain')
    expect(html).toContain('<html lang="en" class="dark">')
    expect(html).toContain('<body class="page">')
  })
})

describe('template functions', () => {
  const data = { head: '<title>t</title>', app: '<p>app <html lang="xx"></p>', scripts: '' }

  test('processTemplate and processCompiledTemplate apply the same rule, to the template only', () => {
    const withAttrs = { ...data, htmlAttrs: { lang: 'cs' }, bodyAttrs: { 'data-page': 'p' } }
    const a = processTemplate(TEMPLATE, withAttrs)
    const b = processCompiledTemplate(compileTemplate(TEMPLATE), withAttrs)
    expect(a).toBe(b)
    expect(a).toContain('<html lang="cs" class="dark" data-pyreon-head-attrs="lang">')
    expect(a).toContain('<body class="page" data-page="p" data-pyreon-head-attrs="data-page">')
    // Rendered content that happens to contain an <html> tag is not touched.
    expect(a).toContain('<p>app <html lang="xx"></p>')
  })

  test('the compiled path writes once, into the same tag as processTemplate (never one per part)', () => {
    const withAttrs = { ...data, htmlAttrs: { lang: 'cs' }, bodyAttrs: { id: 'b' } }
    const templates = [
      // an <html> candidate on both sides of the head slot
      '<html><head><!--pyreon-head--></head><html class="dup"><body><!--pyreon-app--><!--pyreon-scripts-->',
      // a script string holding <body> after the head slot
      '<html><head><!--pyreon-head--><script>var s = "<body>"</script></head><body><!--pyreon-app--><!--pyreon-scripts-->',
      // a commented-out <body> before the real one
      '<html><head><!--pyreon-head--></head><!-- <body class="old"> --><body><!--pyreon-app-->',
    ]
    for (const t of templates) {
      const a = processTemplate(t, withAttrs)
      expect(processCompiledTemplate(compileTemplate(t), withAttrs)).toBe(a)
      expect(a.match(/lang="cs"/g)).toHaveLength(1)
      expect(a.match(/id="b"/g)).toHaveLength(1)
    }
    expect(processTemplate(templates[1] as string, withAttrs)).toContain('<script>var s = "<body>"</script>')
  })

  test('no attributes: output identical to before', () => {
    const compiled = compileTemplate(TEMPLATE)
    expect(processCompiledTemplate(compiled, data)).toBe(
      compiled.parts[0] + data.head + compiled.parts[1] + data.app + compiled.parts[2] + data.scripts + compiled.parts[3],
    )
    expect(processTemplate(TEMPLATE, { ...data, htmlAttrs: {}, bodyAttrs: {} })).toBe(processTemplate(TEMPLATE, data))
  })
})
