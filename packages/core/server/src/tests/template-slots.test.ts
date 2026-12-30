// @vitest-environment node
/**
 * The three placeholders of an HTML template. One that is missing gets its place,
 * so the page always stands inside the document; a template with no place for one
 * is an error that says what to add.
 */
import { h } from '@pyreon/core'
import { useHead } from '@pyreon/head'
import { describe, expect, it } from 'vitest'
import { createHandler } from '../handler'
import { compileTemplate, DEFAULT_TEMPLATE, processCompiledTemplate, processTemplate } from '../html'
import { withTemplateSlots } from '../template-slots'

const HEAD = '<!--pyreon-head-->'
const APP = '<!--pyreon-app-->'
const SCRIPTS = '<!--pyreon-scripts-->'

const whole = (head = HEAD, app = APP, scripts = SCRIPTS) =>
  `<!DOCTYPE html>\n<html lang="en">\n<head><meta charset="UTF-8">${head}</head>\n<body><div id="app">${app}</div>${scripts}</body>\n</html>`

/** Each set of missing placeholders. */
const TEMPLATES = {
  'all three': whole(),
  'no head': whole(''),
  'no app': whole(HEAD, ''),
  'no scripts': whole(HEAD, APP, ''),
  'none of them': whole('', '', ''),
}

describe('withTemplateSlots', () => {
  it('leaves a template that has all three as it is', () => {
    expect(withTemplateSlots(whole())).toBe(whole())
    expect(withTemplateSlots(DEFAULT_TEMPLATE)).toBe(DEFAULT_TEMPLATE)
  })

  it.each(Object.entries(TEMPLATES))('completes a template with %s', (_name, template) => {
    expect(withTemplateSlots(template)).toBe(whole())
  })

  it.each([
    ['the head after the app', `<html><head></head><body>${APP}${HEAD}${SCRIPTS}</body></html>`, `<html><head>${HEAD}</head><body>${APP}${HEAD}${SCRIPTS}</body></html>`],
    ['the scripts before the app', `<html><head>${HEAD}${SCRIPTS}</head><body>${APP}</body></html>`, `<html><head>${HEAD}${SCRIPTS}</head><body>${APP}${SCRIPTS}</body></html>`],
  ])('gives a placeholder on the wrong side its place: %s', (_name, template, expected) => {
    expect(withTemplateSlots(template)).toBe(expected)
    // The one that stays behind is a comment.
    expect(processTemplate(template, { head: 'H', app: 'A', scripts: 'S' })).toBe(expected.replace(HEAD, 'H').replace(APP, 'A').replace(/<!--pyreon-scripts-->(?=<\/body>)/, 'S'))
  })

  it.each([
    ['a comment', '<!-- </head><body> -->'],
    ['a script', '<script>const s = "</head></body>"</script>'],
    ['a style', '<style>/* </head> */</style>'],
    ['a template element', '<template></head><div id="app"></div></template>'],
  ])('does not take a tag inside %s for one of the document', (_name, decoy) => {
    const page = (head: string, app: string, scripts: string) => `<html><head>${decoy}${head}</head><body><div id="app">${app}</div>${scripts}${decoy}</body></html>`

    expect(withTemplateSlots(page('', '', ''))).toBe(`<html><head>${decoy}${HEAD}</head><body><div id="app">${APP}</div>${decoy}${SCRIPTS}</body></html>`)
  })

  it('knows a document that leaves optional tags out, and tags in any case', () => {
    expect(withTemplateSlots(`<!doctype html><title>T</title><body><p id=app></p>`)).toBe(`<!doctype html><title>T</title>${HEAD}<body><p id=app>${APP}</p>${SCRIPTS}`)
    expect(withTemplateSlots(`<html><body>${APP}</html>`)).toBe(`<html>${HEAD}<body>${APP}${SCRIPTS}</html>`)
    expect(withTemplateSlots(`<HTML><HEAD></HEAD ><BODY>${APP}</BODY></HTML>`)).toBe(`<HTML><HEAD>${HEAD}</HEAD ><BODY>${APP}${SCRIPTS}</BODY></HTML>`)
  })

  it('puts the app in place of what its element shows while the scripts load', () => {
    const page = (inside: string) => `<html><head>${HEAD}</head><body><div class="root" id='app'>${inside}</div><div>after</div>${SCRIPTS}</body></html>`

    expect(withTemplateSlots(page('\n<div class="spinner"><div></div></div>\n'))).toBe(page(APP))
  })

  it.each([
    ['the app', `<html><head>${HEAD}</head><body><div id="root"></div>${SCRIPTS}</body></html>`, `has no ${APP}, and no element with id="app"`],
    ['the app, its element never closes', `<html><head>${HEAD}</head><body><div id="app">`, `has no ${APP}, and no element with id="app"`],
    ['the head', `<div id="app">${APP}</div>${SCRIPTS}`, `has no ${HEAD}, and no </head>`],
  ])('stops when there is no place for %s, and says what to add', (_name, template, message) => {
    const create = () => createHandler({ App: () => h('p', null), routes: [], template })

    for (const start of [create, () => compileTemplate(template), () => processTemplate(template, { head: '', app: '', scripts: '' })]) {
      expect(start).toThrow('[Pyreon] The HTML template (index.html in a zero app)')
      expect(start).toThrow(message)
    }
  })

  it('stops when a placeholder stands inside a tag', () => {
    expect(() => compileTemplate(`<html ${HEAD}><body>${APP}${SCRIPTS}`)).toThrow('[Pyreon] The HTML template has a placeholder inside its <html> tag')
  })
})

it('both functions write the same page for every template', () => {
  const data = { head: '<meta name="x">', app: '<p>app</p>', scripts: '<script></script>', htmlAttrs: { lang: 'cs' } }
  const page = processTemplate(whole(), data)

  expect(page).toContain('<meta name="x"></head>')
  for (const template of Object.values(TEMPLATES)) {
    expect(processTemplate(template, data)).toBe(page)
    expect(processCompiledTemplate(compileTemplate(template), data)).toBe(page)
  }
})

describe.each(['string', 'stream'] as const)('createHandler, %s mode', (mode) => {
  const App = () => {
    useHead({ title: 'Page', htmlAttrs: { lang: 'cs' }, meta: [{ name: 'description', content: 'd' }] })

    return h('main', null, 'LIVE')
  }
  const render = async (template: string) => {
    const handler = createHandler({ App, routes: [{ path: '/', component: App }], template, mode })

    return (await handler(new Request('http://x.test/'))).text()
  }

  it.each(Object.entries(TEMPLATES))('writes the page inside the document: %s', async (_name, template) => {
    const page = await render(template)

    expect(page).toMatch(/<html lang="cs"[^>]*>/)
    expect(page.indexOf('name="description"')).toBeLessThan(page.indexOf('</head>'))
    expect(page).toContain('<div id="app"><main>LIVE</main>')
    expect(page.indexOf('/src/entry-client.ts')).toBeLessThan(page.indexOf('</body>'))
    expect(page.endsWith('</body>\n</html>')).toBe(true)
    expect(page).toBe(await render(whole()))
  })
})
