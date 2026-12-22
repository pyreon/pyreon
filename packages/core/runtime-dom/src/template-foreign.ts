// Parsing a `_tpl` string whose root is SVG or MathML content (see `_tpl`'s
// `TPL_SVG_ROOT` / `TPL_MATHML_ROOT` flags in `template.ts`).

/**
 * Dev-only: an HTML element that ends foreign content (`<mrow><div>`,
 * `<g><p>`, `<svg><a><span>`) is put after the `<svg>` / `<math>` wrapper, or
 * after a literal `<svg>` / `<math>` root, by the parser, so it is not part of
 * the template. @pyreon/compiler keeps such an element on the h() path; this
 * catches a template string written or compiled elsewhere.
 */
export function warnForeignSpill(content: DocumentFragment, html: string): void {
  // `localName` is enough: the wrapper and a literal root are `svg` / `math`.
  // Elements only: a space or a comment after a literal `</svg>` is no spill.
  const tag = (content.firstChild as Element | null)?.localName
  const ns = tag === 'svg' ? 'SVG' : tag === 'math' ? 'MathML' : ''
  if (process.env.NODE_ENV !== 'production' && ns !== '' && content.childElementCount > 1) {
    console.warn(
      `[Pyreon] _tpl: an HTML element in this ${ns} template ends foreign content, so the parser moved it out and it is dropped: ${html}. Put HTML inside <foreignObject> (SVG) or <mtext> / <annotation-xml encoding="text/html"> (MathML), or build the element with h().`,
    )
  }
}

/**
 * Parse `html` into `tpl` as children of an `<svg>` (`svg` true) or `<math>`
 * element. `innerHTML` enters foreign content only at a literal `<svg>` /
 * `<math>`, so the string is parsed inside a wrapper (the parser's foreign
 * rules then apply, integration points included) and the children are MOVED
 * into the template: moving keeps `namespaceURI`, and the clones inherit it.
 */
export function parseForeign(tpl: HTMLTemplateElement, html: string, svg: boolean): void {
  const ns = svg ? 'svg' : 'math'
  const wrapper = document.createElement('template')
  wrapper.innerHTML = `<${ns}>${html}</${ns}>`
  if (process.env.NODE_ENV !== 'production') {
    warnForeignSpill(wrapper.content, html)
  }
  const root = wrapper.content.firstElementChild
  if (root) {
    while (root.firstChild) tpl.content.appendChild(root.firstChild)
  } else {
    tpl.innerHTML = html
  }
}
