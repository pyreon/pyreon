/**
 * A URL constant the guard has to decide on, or an event-handler attribute, is
 * left to the runtime guard and not baked into the client template, so the
 * client and the server give one answer. Constants are not only hand-written:
 * markdown links and generated clients become JSX literals too.
 *
 * What the elements end up with is checked in a browser and on the server by
 * runtime-dom's `url-guard` tests; the two backends' bytes by
 * `native-equivalence.test.ts`.
 */
import { describe, expect, it } from 'vitest'
import { transformJSX, transformJSX_JS } from '../jsx'

describe.each([
  ['JS backend', transformJSX_JS],
  ['default backend', transformJSX],
])('guarded constants in the client template (%s)', (_name, transform) => {
  const compile = (jsx: string): string => transform(`const N = ${jsx}`, 'n.tsx').code
  /** The markup of the emitted `_tpl("…")`. */
  const markup = (code: string): string => (/_tpl\("((?:[^"\\]|\\.)*)"/.exec(code)?.[1] ?? '').replaceAll('\\"', '"')

  it.each([
    ['a string attribute', '<a href="javascript:void 0">x</a>', 'href'],
    ['a string expression', "<a href={'javascript:void 0'}>x</a>", 'href'],
    ['a template literal', '<a href={`javascript:void 0`}>x</a>', 'href'],
    ['upper case', '<a href="JavaScript:void 0">x</a>', 'href'],
    ['vbscript', '<a href="vbscript:x">x</a>', 'href'],
    ['a control character in the scheme', "<a href={'java\\tscript:void 0'}>x</a>", 'href'],
    ['a data document', '<div><iframe src="data:text/html,x" /></div>', 'src'],
    ['the camelCase prop', '<button formAction="javascript:void 0">x</button>', 'formAction'],
    ['a handler name', '<button onclick="void 0">x</button>', 'onclick'],
    ['a handler name in upper case', "<button ONCLICK={'void 0'}>x</button>", 'ONCLICK'],
    ['a child element', '<div><p>a</p><a href="javascript:void 0">x</a></div>', 'href'],
  ])('%s is written by the runtime guard', (_case, jsx, prop) => {
    const code = compile(jsx)
    expect(markup(code)).not.toBe('')
    expect(markup(code)).not.toMatch(/(?:href|src|formaction|onclick)=/i)
    expect(code).toMatch(new RegExp(`_setAttr\\([^,]+, "${prop}", `))
  })

  it.each([
    ['a path', '<a href="/ok">x</a>', 'href="/ok"'],
    ['an absolute URL', '<a href="https://a.test/x">x</a>', 'href="https://a.test/x"'],
    ['an entity after the scheme part', '<a href="/ok?a=1&amp;b=2">x</a>', 'href="/ok?a=1&amp;b=2"'],
    ['a string expression', "<a href={'/ok'}>x</a>", 'href="/ok"'],
    ['a name that only starts like a handler', '<a once="x">x</a>', 'once="x"'],
    ['the same text on another attribute', '<a title="javascript:void 0">x</a>', 'title="javascript:void 0"'],
  ])('%s is still baked', (_case, jsx, attr) => {
    const code = compile(jsx)
    expect(markup(code)).toContain(attr)
    expect(code).not.toContain('_setAttr')
  })

  it('an entity inside the scheme part keeps the element out of the template', () => {
    expect(compile('<a href="java&#115;cript:void 0">x</a>')).not.toContain('_tpl(')
  })
})
