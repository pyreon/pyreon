import { describe, expect, it } from 'vitest'
import { jsStringLiteral, transformJSX } from '../index'

describe('jsStringLiteral', () => {
  it.each(['plain', 'a"b\\c', "it's", '<p title="x">&</p>', '</script><!--', 'one\u2028two\u2029three', 'tab\tline\n\u0000', 'žluťoučký 🐴', ''])(
    'means the same text: %j',
    (text) => {
      const literal = jsStringLiteral(text)
      expect(JSON.parse(literal)).toBe(text)
      expect(literal).not.toMatch(/[<>\u2028\u2029]/)
    },
  )

  it('leaves a text without these characters as JSON writes it', () => {
    for (const text of ['/src/pages/a b.tsx', 'a"b', 'c:\\x', 'é']) expect(jsStringLiteral(text)).toBe(JSON.stringify(text))
  })
})

describe('the text of an attribute in the code of the client', () => {
  it('a key and the value of a select', () => {
    const code = transformJSX('const a = <li key="a<b>">x</li>; const b = <select value="1 > 0"><option>1</option></select>').code
    expect(code).toContain('"a\\u003cb\\u003e"')
    expect(code).toContain('"1 \\u003e 0"')
  })
})
