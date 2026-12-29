// ─── The parser's namespace ──────────────────────────────────────────────────
//
// How the HTML parser reads an element's CHILDREN. A few tags change it, and the
// transitions are the parser's, with every uncertain case resolved toward FOREIGN
// (over-escaping a script is a content bug; under-escaping one is an XSS):
//  - `<svg>` enters SVG — unless already in MathML, where the parser makes it
//    a MathML element (outside `annotation-xml`), so it stays MathML.
//  - `<math>` enters MathML. Inside SVG the parser makes it an SVG element;
//    calling that MathML only removes the `<foreignObject>` exit below.
//  - `<foreignObject>` returns to HTML only from SVG. A MathML `foreignobject`
//    is NOT an integration point, so its children stay foreign.
//  - `<title>` and `<textarea>` hold one text, tags and comments included. Nothing
//    in there changes it. In SVG and MathML they hold elements like any other, and
//    in the `<title>` of an SVG those are HTML. (The compiler has one letter for both.)
// Tag names compare ASCII-case-insensitively, as the tokenizer lowercases them
// (`h('SVG')` is an `<svg>`). Other integration points (`<desc>`, `<mi>`, …) and
// breakout tags (`<p>` inside SVG) stay foreign: over-escape only. But an element
// in one of those points is an HTML element, or opens its own `<svg>`, so they have
// a state of their own (`NS_POINT`) for what is parsed outside of its place
// (`foreignRoot`). `annotation-xml` is not modelled: it is one only with some values
// of its `encoding`. The compiled `_ssr` path bakes these tags into static strings,
// so the compiler passes each child hole the path of baked namespace tags above it
// (`"s"`, `"sf"`, …) and the hole helpers fold it with `stepNs`.
export const NS_HTML = 0
export const NS_SVG = 1
export const NS_MATH = 2
export const NS_POINT = 3
export const NS_TEXT = 4

/** `tag` equals the lowercase `name`, ignoring ASCII case. */
function tagIs(tag: string, name: string): boolean {
  return tag === name || (tag.length === name.length && tag.toLowerCase() === name)
}

/** The text integration points of MathML with two letters. */
const isMathPoint = (tag: string): boolean => /^m[inos]$/i.test(tag)

/** The letter of a tag that changes the namespace, else undefined. Length-gated, so ordinary tags pay one or two compares. */
export function nsCode(tag: string): string | undefined {
  const n = tag.length
  if (n === 2) return (tag[0] === 'm' || tag[0] === 'M') && isMathPoint(tag) ? 'i' : undefined
  if (n === 3) return tagIs(tag, 'svg') ? 's' : closedCode(tag)
  if (n === 4) return tagIs(tag, 'math') ? 'm' : tagIs(tag, 'desc') ? 'd' : undefined
  if (n === 5) return tagIs(tag, 'title') ? 't' : tagIs(tag, 'mtext') ? 'i' : closedCode(tag)
  if (n === 8 && tagIs(tag, 'textarea')) return 'a'
  if (n > 5 && n < 10) return closedCode(tag)
  if (n === 13) return tagIs(tag, 'foreignobject') ? 'f' : undefined

  return undefined
}

/** `c` changes no namespace: it says that nothing late finds a place in there (`CLOSED_ELEMENTS`). */
export function stepNs(code: string, parent: number): number {
  if (parent === NS_TEXT) return NS_TEXT
  if (code === 'c') return parent
  if (code === 's') return parent === NS_MATH ? NS_MATH : NS_SVG
  if (code === 'm') return NS_MATH
  if (code === 'i') return parent === NS_MATH ? NS_POINT : parent
  if (code === 'd') return parent === NS_SVG ? NS_POINT : parent
  if (code === 't' || code === 'a') {
    if (!isForeign(parent)) return NS_TEXT

    return code === 't' && parent === NS_SVG ? NS_POINT : parent
  }

  return parent === NS_SVG ? NS_HTML : parent
}

/** Every tag in there is one, also in what is a text in HTML: a `<style>`, a `<script>`. */
export const isForeign = (ns: number): boolean => ns === NS_SVG || ns === NS_MATH

/**
 * What stands in these is text to the parser, or no part of the document (`<template>`).
 * Nothing that comes later finds a place in there, so nothing late ever targets one: a
 * `<Suspense>` in it is waited for (`streamSuspenseBoundary`), and an `<ErrorBoundary>` is
 * never released.
 */
export const CLOSED_ELEMENTS: ReadonlySet<string> = new Set([
  'iframe', 'noembed', 'noframes', 'noscript', 'plaintext', 'script', 'style', 'template', 'textarea', 'title', 'xmp',
])

const closedCode = (tag: string): string | undefined => (CLOSED_ELEMENTS.has(tag.toLowerCase()) ? 'c' : undefined)
