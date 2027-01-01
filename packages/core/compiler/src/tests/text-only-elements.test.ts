/**
 * A `<title>` and a `<textarea>` hold text and no element, and the parser reads a
 * comment in one as text of the page. So a template never puts a comment in there
 * to mark the place of an expression: their children are one text, or the element
 * keeps the h() path, which builds its nodes without the parser.
 *
 * Every source goes through both backends.
 */
import { transformJSX, transformJSX_JS } from '../index'

const both = (src: string, options: Record<string, unknown> = {}): string => {
  const { code } = transformJSX_JS(src, 'in.tsx', options)
  expect(transformJSX(src, 'in.tsx', options).code).toBe(code)

  return code
}

const client = (jsx: string): string => both(`const A = (props) => ${jsx}`)
const server = (jsx: string): string => both(`const A = (props) => ${jsx}`, { ssr: true, ssrTemplate: true })

/** The markup a call holds: of `_tpl("…")` or `_tplNs("…")` in the browser, of `_ssr(["…"])` on the server. */
const markup = (code: string): string => /_(?:tpl|tplNs|ssr)\((\[[^\]]*\]|"(?:[^"\\]|\\.)*")/.exec(code)?.[1] ?? ''

const ONE_TEXT: Record<string, string> = {
  'static text': '<title>About us</title>',
  'one expression': '<title>{name()}</title>',
  'text around an expression': '<title>{name()} | App</title>',
  'two expressions': '<textarea>{first()} {last()}</textarea>',
  'one expression in an element of the page': '<div><textarea>{props.text}</textarea><p>{name()}</p></div>',
  'an svg title': '<svg><title>{name()}</title><path d="M0" /></svg>',
}

const MORE: Record<string, string> = {
  'a component and text': '<title><Name /> | App</title>',
  'a component alone': '<div><textarea><Name /></textarea></div>',
  'children of the component and text': '<title>{props.children} | App</title>',
  'elements from an expression': '<div><textarea>{props.a} {show(<b />)}</textarea></div>',
  'an element': '<title>Text<b>bold</b></title>',
}

describe('the children of a <title> or a <textarea>', () => {
  for (const [name, jsx] of Object.entries(ONE_TEXT)) {
    it(`${name}: a template without a comment`, () => {
      for (const code of [client(jsx), server(jsx)]) {
        expect(markup(code)).toMatch(/<(title|textarea)>/)
        expect(markup(code)).not.toMatch(/<(title|textarea)>[^<]*<!/)
      }
    })
  }

  for (const [name, jsx] of Object.entries(MORE)) {
    it(`${name}: the element keeps the h() path`, () => {
      for (const code of [client(jsx), server(jsx)]) {
        expect(markup(code)).not.toMatch(/<(title|textarea)/)
        expect(code).toMatch(/<(title|textarea)>/)
      }
    })
  }

  it('the server is told that an expression stands in one', () => {
    expect(server('<title>{props.name}</title>')).toContain('_escSole(_ssrRows(props.name), "t")')
    expect(server('<svg><title>{props.name}</title></svg>')).toContain('_escSole(_ssrRows(props.name), "st")')
    expect(server('<p>{props.name}</p>')).toContain('_escSole(_ssrRows(props.name))')
  })

  it('and in which parts of an <svg> and a <math> the content is HTML', () => {
    expect(server('<svg><desc>{props.name}</desc></svg>')).toContain('_escSole(_ssrRows(props.name), "sd")')
    for (const tag of ['mi', 'mn', 'mo', 'ms', 'mtext']) {
      expect(server(`<math><${tag}>{props.name}</${tag}></math>`)).toContain('_escSole(_ssrRows(props.name), "mi")')
    }
    expect(server('<math><mrow>{props.name}</mrow></math>')).toContain('_escSole(_ssrRows(props.name), "m")')
  })
})
