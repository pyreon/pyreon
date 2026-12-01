// @vitest-environment node
/**
 * #5009 review — `processCompiledTemplate` used to re-join, lower-case,
 * tokenize and re-split the WHOLE template on every request that set
 * `htmlAttrs` / `bodyAttrs` (every i18n page, because of `lang`): 4 µs at a
 * 2.5 KB template, 140 µs at 200 KB. The `<html>` / `<body>` positions never
 * change for a template, so `compileTemplate` locates them once and a request
 * only renders the two start tags. Locked here: the tokenizer runs once per
 * template (not per request), and the output is byte-identical to the
 * whole-template rule (`applyDocumentAttrs` over the re-joined template, the
 * previous implementation) over a corpus of awkward templates.
 */
import { applyDocumentAttrs } from '@pyreon/head/ssr'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { compileTemplate, processCompiledTemplate, processTemplate } from '../html'

const calls = vi.hoisted(() => ({ prepare: 0 }))

vi.mock('@pyreon/head/ssr', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@pyreon/head/ssr')>()
  return {
    ...actual,
    prepareDocumentAttrs: (template: string) => {
      calls.prepare++
      return actual.prepareDocumentAttrs(template)
    },
  }
})

beforeEach(() => {
  calls.prepare = 0
})

/** The previous per-request implementation: re-join, apply, re-split. */
function previous(template: string, data: Parameters<typeof processTemplate>[1]): string {
  const [p0, p1, p2, p3] = compileTemplate(template).parts
  const doc = applyDocumentAttrs(
    `${p0}<!--pyreon-head-->${p1}<!--pyreon-app-->${p2}<!--pyreon-scripts-->${p3}`,
    data.htmlAttrs,
    data.bodyAttrs,
  )
  const [q0, q1, q2, q3] = compileTemplate(doc).parts

  return q0 + data.head + q1 + data.app + q2 + data.scripts + q3
}

const TEMPLATES = [
  '<!DOCTYPE html>\n<html lang="en" class="dark">\n<head><!--pyreon-head--></head>\n<body class="page"><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body>\n</html>',
  // <body> in a later part than <html>, both bare
  '<html><head><!--pyreon-head--></head><body><!--pyreon-app--><!--pyreon-scripts--></body></html>',
  // both tags after the head slot
  '<!--pyreon-head--><html><body><!--pyreon-app--><!--pyreon-scripts-->',
  // both tags in the last part
  '<!--pyreon-head--><!--pyreon-app--><!--pyreon-scripts--><html lang="x"><body class="b">',
  // a tag that spans a placeholder (falls back to the whole-template path)
  '<html <!--pyreon-head-->><body><!--pyreon-app--><!--pyreon-scripts-->',
  // missing head / scripts placeholders
  '<html><body><!--pyreon-app-->',
  '<html><head><!--pyreon-head--></head><body><!--pyreon-app-->',
  // decoys before the real tags
  '<html><head><!--pyreon-head--><script>var s = "<body>"</script><template><body></template></head><!-- <body> --><body class="real"><!--pyreon-app--><!--pyreon-scripts-->',
  // upper-case tags, single-quoted class holding a quote, unquoted values
  "<!doctype html><HTML LANG=en CLASS='a \"b'><HEAD><!--pyreon-head--></HEAD><BODY data-x=1><!--pyreon-app--><!--pyreon-scripts-->",
  // no <html> / <body> at all
  '<div><!--pyreon-head--><!--pyreon-app--><!--pyreon-scripts--></div>',
]

const DATA = [
  { htmlAttrs: { lang: 'cs' } },
  { bodyAttrs: { class: 'home' } },
  { htmlAttrs: { lang: 'cs', class: 'dark theme-x', dir: 'ltr' }, bodyAttrs: { class: 'docs', id: 'b' } },
  { htmlAttrs: { Class: 'Up', 'data-q': 'a"b<c' }, bodyAttrs: { hidden: '' } },
  { htmlAttrs: { onclick: 'x()' }, bodyAttrs: {} },
]

describe('processCompiledTemplate with htmlAttrs / bodyAttrs', () => {
  test('byte-identical to the whole-template rule over a corpus of templates and attributes', () => {
    for (const t of TEMPLATES) {
      const compiled = compileTemplate(t)
      for (const d of DATA) {
        const data = { head: '<title>t</title>', app: '<p>app <html lang="xx"><body></p>', scripts: '<script></script>', ...d }
        const out = processCompiledTemplate(compiled, data)
        expect(out, `${t}\n${JSON.stringify(d)}`).toBe(previous(t, data))
        // A missing placeholder, or a tag spanning one, already made the two
        // template functions differ before this change; every ordinary
        // template agrees with processTemplate too.
        const ordinary = !t.startsWith('<html <!--') && t.includes('<!--pyreon-head-->') && t.includes('<!--pyreon-scripts-->')
        if (ordinary) expect(out).toBe(processTemplate(t, data))
      }
    }
  })

  test('the template is tokenized once, by compileTemplate, not per request', () => {
    const compiled = compileTemplate(TEMPLATES[0] as string)
    expect(calls.prepare).toBe(1)
    for (let i = 0; i < 50; i++) {
      processCompiledTemplate(compiled, { head: '', app: `<p>${i}</p>`, scripts: '', htmlAttrs: { lang: i % 2 ? 'cs' : 'en' }, bodyAttrs: { class: 'b' } })
    }
    expect(calls.prepare).toBe(1)
  })

  test('per-request cost does not grow with the template size', () => {
    // A relative check, not a benchmark: before, every request re-tokenized
    // the template, so a 200 KB template cost ~35x a 2.5 KB one. Now both
    // render two start tags and concatenate. 4x leaves room for the larger
    // final concatenation and timer noise on a loaded machine.
    const small = compileTemplate(TEMPLATES[0] as string)
    const big = compileTemplate((TEMPLATES[0] as string).replace('</head>', `<style>${'p{color:red}'.repeat(17000)}</style></head>`))
    const data = { head: '', app: '<p></p>', scripts: '', htmlAttrs: { lang: 'cs' } }
    const time = (c: ReturnType<typeof compileTemplate>): number => {
      for (let i = 0; i < 200; i++) processCompiledTemplate(c, data)
      const t0 = performance.now()
      for (let i = 0; i < 2000; i++) processCompiledTemplate(c, data)

      return performance.now() - t0
    }
    const ratio = time(big) / Math.max(time(small), 0.01)
    expect(ratio).toBeLessThan(4)
  })
})
