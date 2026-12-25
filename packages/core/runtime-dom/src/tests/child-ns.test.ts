/** Which namespace an element of SVG or MathML gives its children, as the HTML parser has it. */
import { expect, it } from 'vitest'
import { childNsOfForeign, MATHML_NS, NS_HTML, NS_MATHML, NS_SVG, SVG_NS } from '../child-ns'

const childNs = (ns: string | null, name: string, encoding?: string): number => {
  const el = document.createElementNS(ns ?? 'http://www.w3.org/1999/xhtml', name)
  if (encoding) el.setAttribute('encoding', encoding)

  return childNsOfForeign(el, ns, name)
}

it('gives SVG in SVG, but HTML in a <foreignObject>', () => {
  expect(['g', 'title', 'foreignObject'].map((name) => childNs(SVG_NS, name))).toEqual([NS_SVG, NS_SVG, NS_HTML])
})

it('gives MathML in MathML, but HTML in the elements that hold text', () => {
  expect(['math', 'mrow'].map((name) => childNs(MATHML_NS, name))).toEqual([NS_MATHML, NS_MATHML])
  expect(['mi', 'mo', 'mn', 'ms', 'mtext'].map((name) => childNs(MATHML_NS, name))).toEqual(Array(5).fill(NS_HTML))
})

it.each([
  [undefined, NS_MATHML],
  ['MathML-Content', NS_MATHML],
  ['text/html', NS_HTML],
  ['Application/XHTML+XML', NS_HTML],
])('gives an <annotation-xml> with the encoding %s what that says', (encoding, ns) => {
  expect(childNs(MATHML_NS, 'annotation-xml', encoding)).toBe(ns)
})

it('gives HTML everywhere else', () => {
  expect(childNs(null, 'div')).toBe(NS_HTML)
})
