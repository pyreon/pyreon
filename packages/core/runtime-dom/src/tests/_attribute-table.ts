/**
 * How every attribute of the HTML and SVG standards is written, for every kind
 * of value (#5440, #5441, #5443): one expected text per case, for four writers.
 * `attribute-table.test.ts` holds the server to it, through `h()` and through
 * both compiler backends. `attribute-table.browser.test.tsx` holds the client to
 * it in Chromium: `h()`, compiled templates, and hydration of the server's HTML.
 */
import type { VNode } from '@pyreon/core'
import { CAMEL_CASE_SPELLING, HTML_ATTRIBUTE_VALUES, HTML_ATTRIBUTES, SVG_ATTRIBUTES } from '@pyreon/test-utils/standard-attributes'

export type Value = string | number | boolean | null | undefined

/** One attribute on one element, in one spelling. */
export interface Site {
  /** `img width`, `svg viewBox`. */
  id: string
  tag: string
  prop: string
  attr: string
  /**
   * The elements around it, outermost first. A compiler makes no template of a
   * lone element without children, and the HTML parser drops a `<td>` that is not
   * in a table.
   */
  around: string[]
  values: Value[]
}

/** What every attribute is tried with; the keywords of the standard come on top. */
const VALUES: Value[] = [true, false, null, undefined, '', 'x', '100%', 5]

/**
 * The attributes whose keywords are `true` and `false`: HTML Standard
 * (contenteditable, draggable, spellcheck, writingsuggestions), Filter Effects
 * (preserveAlpha), WAI-ARIA (every `aria-*` state and property). `value` is any
 * text, and the DOM property writes a boolean as its word.
 */
const WORDS = ['contenteditable', 'draggable', 'preserveAlpha', 'spellcheck', 'value', 'writingsuggestions']

const ARIA = {
  'aria-hidden': 'ariaHidden',
  'aria-expanded': 'ariaExpanded',
  'aria-checked': 'ariaChecked',
  'aria-haspopup': 'ariaHasPopup',
  'aria-valuenow': 'ariaValueNow',
  'aria-label': 'ariaLabel',
}

/** Not in the table, because their value is more than a text. */
const OWN_RULES: Record<string, string> = {
  class: 'takes arrays and objects',
  style: 'takes an object, and the browser drops what is no declaration',
}

/** The attribute's text, or `null` for no attribute. */
function written(attr: string, value: Value): string | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'boolean' && !attr.startsWith('aria-') && !WORDS.includes(attr)) return value ? '' : null

  return String(value)
}

/** Names that are in no standard, in a spelling with capitals: `setAttribute` and the HTML parser lowercase them. */
const OTHER_NAMES = ['acceptTypes', 'httpMethod', 'dataTestId', 'ONCE']

const ROW = ['table', 'tbody', 'tr']
const AROUND: Record<string, string[]> = { td: ROW, th: ROW, col: ['table', 'colgroup'], colgroup: ['table'], g: ['svg'] }

function* sites(): Generator<Site> {
  const camel: Record<string, string> = { ...CAMEL_CASE_SPELLING, ...ARIA, for: 'htmlFor' }
  const keywords = HTML_ATTRIBUTE_VALUES as Record<string, Record<string, readonly string[]>>
  const spelled = function* (tag: string, attr: string, values: Value[]): Generator<Site> {
    const around = AROUND[tag] ?? ['section']
    for (const prop of new Set([attr, camel[attr] ?? attr])) yield { id: `${tag} ${prop}`, tag, prop, attr, around, values }
  }
  for (const [name, attrs] of Object.entries({ ...HTML_ATTRIBUTES, '*': [...HTML_ATTRIBUTES['*'], ...Object.keys(ARIA)] })) {
    for (const attr of attrs) {
      if (attr in OWN_RULES) continue
      const words = keywords[name]?.[attr] ?? keywords['*']?.[attr] ?? []
      // A custom element has the attributes of every element, and properties of its own.
      for (const tag of name === '*' ? ['div', 'x-element'] : [name]) yield* spelled(tag, attr, [...new Set([...VALUES, ...words])])
    }
  }
  const other = (tag: string, prop: string): Site => ({ id: `${tag} ${prop}`, tag, prop, attr: prop.toLowerCase(), around: ['section'], values: VALUES })
  yield* OTHER_NAMES.flatMap((prop) => [other('div', prop), other('x-element', prop)])
  // SVG has a `stroke-width`. On a custom element the name is one of its own.
  yield other('x-element', 'strokeWidth')
  for (const attr of [...SVG_ATTRIBUTES, ...Object.keys(ARIA)]) {
    if (!(attr in OWN_RULES)) for (const tag of ['svg', 'g']) yield* spelled(tag, attr, VALUES)
  }
}

export const SITES: Site[] = [...sites()]

/** The element's text, in the elements around it. */
const inPlace = (site: Site, element: string): string =>
  site.around.reduceRight((inner, tag) => `<${tag}>${inner}</${tag}>`, element)

const VOID = /^(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/

/** The HTML that the server writes, and that the client takes over. */
export function expectedHtml(site: Site, value: Value): string {
  const text = written(site.attr, value)
  const open = `<${site.tag}${text === null ? '' : ` ${site.attr}="${text}"`}>`

  return inPlace(site, VOID.test(site.tag) ? open : `${open}</${site.tag}>`)
}

/** The site's element through `h()`. */
export function elementFor(h: typeof import('@pyreon/core').h, site: Site, value: unknown): VNode {
  return site.around.reduceRight((inner, tag) => h(tag, null, inner), h(site.tag, { [site.prop]: value } as never))
}

/** The element with a spread: one component for all sites with the same elements. */
export const spreadId = (site: Site): string => [...site.around, site.tag].join(' ')

/**
 * The components of the table. `DYNAMIC[id]` takes `value` as a prop.
 * `SPREAD[spreadId(site)]` spreads its props on the element.
 * `STATIC[id][i]` has `values[i]` written in the JSX, and the last one has the
 * attribute's name alone, which is `true`.
 */
export function attributeTableSource(): string {
  const literal = (value: Value) => (value === undefined ? 'undefined' : JSON.stringify(value))
  const dynamic = SITES.map((s) => `  ${JSON.stringify(s.id)}: (props) => ${inPlace(s, `<${s.tag} ${s.prop}={props.value} />`)},`)
  const fixed = SITES.map(
    (s) =>
      `  ${JSON.stringify(s.id)}: [${[...s.values.map((value) => `={${literal(value)}}`), '']
        .map((text) => `() => ${inPlace(s, `<${s.tag} ${s.prop}${text} />`)}`)
        .join(', ')}],`,
  )

  const spreads = [...new Map(SITES.map((s) => [spreadId(s), s])).entries()].map(
    ([id, s]) => `  ${JSON.stringify(id)}: (props) => ${inPlace(s, `<${s.tag} {...props} />`)},`,
  )

  return Object.entries({ DYNAMIC: dynamic, STATIC: fixed, SPREAD: spreads })
    .map(([name, lines]) => `export const ${name} = {\n${lines.join('\n')}\n}\n`)
    .join('')
}
