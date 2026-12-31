/**
 * Phase 6 — per-page SSG output enhancements. Pure functions (unit-tested
 * directly) applied by the SSG plugin at page-composition time:
 *
 *  - `injectSpeculationRules` — Chrome's Speculation Rules API: a
 *    `<script type="speculationrules">` document-rules block that
 *    prefetches (or fully prerenders) same-origin links at moderate
 *    eagerness. Near-instant MPA navigations; unsupported browsers ignore
 *    the block (progressive enhancement). Complements the router's
 *    `prefetch="intent"` (which warms the SPA path).
 *  - `injectViewTransitions` — cross-document View Transitions opt-in
 *    (`@view-transition { navigation: auto }`): MPA navigations between
 *    prerendered pages animate with zero JS.
 *  - `linkStylerCss` — moves the CSS of the styler's inline `<style>` tags
 *    into content-hashed files (`cssMode: 'asset'`), so that every page links
 *    a rule set or a theme instead of re-shipping it inline.
 */
import { _stylerPlace } from '@pyreon/server/internal'

export type SpeculationMode = 'prefetch' | 'prerender'

/** The characters HTML separates attributes with. */
const isSpace = (ch: string): boolean =>
  ch === ' ' || ch === '\n' || ch === '\t' || ch === '\r' || ch === '\f'

/** The first position from `i` where `stop` holds (or the end). */
function scan(html: string, i: number, stop: (ch: string) => boolean): number {
  while (i < html.length && !stop(html[i] as string)) i++

  return i
}

/** The attribute value that starts at `i` (after `=`), and where it ends; -1: a quote that is never closed. */
function readValue(html: string, i: number): { value: string; end: number } {
  const quote = html[i]
  if (quote === '"' || quote === "'") {
    const close = html.indexOf(quote, i + 1)

    return close === -1 ? { value: '', end: -1 } : { value: html.slice(i + 1, close), end: close + 1 }
  }
  const end = scan(html, i, (ch) => isSpace(ch) || ch === '>')

  return { value: html.slice(i, end), end }
}

/**
 * Read a start tag's attributes from `from` (just after the tag name) the way
 * the HTML tokenizer does: quoted (either quote), unquoted and valueless
 * attributes, with or without space between them. Returns the first `href`
 * (as written) and where the tag ends. Every step moves forward, so a page is
 * read in linear time whatever it holds (a page-wide regex is not: CodeQL
 * js/polynomial-redos).
 */
function readHref(html: string, from: number): { href: string | undefined; end: number } {
  const skipSpace = (i: number): number => scan(html, i, (ch) => !isSpace(ch))
  let href: string | undefined
  let i = from
  for (;;) {
    i = scan(html, i, (ch) => !isSpace(ch) && ch !== '/')
    if (i >= html.length || html[i] === '>') return { href, end: i }
    const nameEnd = scan(html, i + 1, (ch) => isSpace(ch) || ch === '/' || ch === '>' || ch === '=')
    const name = html.slice(i, nameEnd).toLowerCase()
    i = skipSpace(nameEnd)
    if (html[i] !== '=') continue
    const { value, end } = readValue(html, skipSpace(i + 1))
    // Never closed: the page ends inside this tag, so there is no link.
    if (end === -1) return { href: undefined, end: html.length }
    if (name === 'href') href ??= value
    i = end
  }
}

/** The `href` values of the page's `<a>` tags. */
function anchorHrefs(html: string): string[] {
  const hrefs: string[] = []
  // `<a` then a separator: not `<abbr>`, `<area>`, `<audio>`.
  const open = /<a[\s/]/gi
  while (open.exec(html) !== null) {
    const { href, end } = readHref(html, open.lastIndex)
    if (href !== undefined) hrefs.push(href)
    open.lastIndex = end
  }

  return hrefs
}

/**
 * Inject a speculation block before `</head>` listing the page's links to
 * OTHER PRERENDERED pages (`prerendered`: their URLs, base included), with
 * `eagerness: "moderate"` (hover / pointerdown).
 *
 * Only prerendered pages: fetching one is a static file, so speculation runs
 * no middleware, guard or loader anywhere. A blanket `/*` rule (what this
 * emitted before) also matched server-rendered routes and server endpoints,
 * so a hover made the server run a route's middleware, guards and loaders
 * for a page the visitor may never open; a prefetch never runs a loader on
 * its own authority. `prerender` mode also runs the listed page's client code
 * (its hydration, including the router's guards) in a hidden tab: that is
 * what prerendering is, so choose it only for pages whose client code is safe
 * to run unseen.
 *
 * No link to another prerendered page → nothing is injected.
 */
export function injectSpeculationRules(
  html: string,
  mode: SpeculationMode,
  prerendered: ReadonlySet<string>,
): string {
  if (!html.includes('</head>')) return html
  const urls = new Set<string>()
  for (const raw of anchorHrefs(html)) {
    const href = raw.replace(/&amp;/g, '&')
    // Root-relative only: not protocol-relative (`//host`, `/\host`), not a
    // scheme, not a relative path the browser would resolve elsewhere.
    if (href[0] !== '/' || href[1] === '/' || href[1] === '\\') continue
    // The static file ignores the query and the fragment.
    const path = href.split(/[?#]/, 1)[0] as string
    const twin = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : `${path}/`
    if (prerendered.has(path) || prerendered.has(twin)) urls.add(path)
  }
  if (urls.size === 0) return html
  // `<` escaped: the JSON sits in a <script> element.
  const rules = JSON.stringify({
    [mode]: [{ source: 'list', urls: [...urls], eagerness: 'moderate' }],
  }).replace(/</g, '\\u003c')

  // A replacer function: a URL may hold `$&`-style replacement patterns.
  return html.replace('</head>', () => `<script type="speculationrules">${rules}</script></head>`)
}

/** Inject the cross-document View Transitions opt-in before `</head>`. */
export function injectViewTransitions(html: string): string {
  if (!html.includes('</head>')) return html
  return html.replace(
    '</head>',
    '<style>@view-transition{navigation:auto}</style></head>',
  )
}

/**
 * The styler's tags in a page: the variables of the theme (from
 * `init({ cssVariables: true })`), then the rules. The client looks for the
 * markers, also on a link: to replace the variables when the theme changes, and
 * to add rules to the file where a policy refuses a `<style>`.
 */
const RULES_TAG = '<style data-pyreon-styler'

const STYLER_TAGS = [
  ['<style data-pyreon-vars', '<link rel="stylesheet" data-pyreon-vars'],
  [RULES_TAG, '<link rel="stylesheet" data-pyreon-styler'],
] as const

/**
 * Move the CSS of the styler's `<style>` tags out of a rendered head string:
 * `write` stores the bare CSS text and returns the URL, and a link takes the
 * place of the tag. The head stays as it is where there is no such tag (no
 * styler in the project, or a page without rules) and where the tag is empty.
 *
 * `keepPlace`: a mark stays behind the link of the rules. The client puts its
 * later rules there; without it they would come at the end of the head, behind
 * the stylesheets that the page links for its route.
 *
 * Linear `indexOf` scanning, NOT a regex — the CSS body is arbitrary user
 * content (the polynomial-ReDoS class CodeQL flags on `<style>[\s\S]*?<`
 * shapes; same rationale as `splitSubsetBlocks` in font.ts).
 */
export async function linkStylerCss(head: string, write: (css: string) => Promise<string>, keepPlace = false): Promise<string> {
  let linked = head
  for (const [tag, link] of STYLER_TAGS) {
    const start = linked.indexOf(tag)
    const open = start < 0 ? -1 : linked.indexOf('>', start)
    const close = open < 0 ? -1 : linked.indexOf('</style>', open)
    if (close < 0 || close === open + 1) continue
    const href = await write(linked.slice(open + 1, close))
    const place = keepPlace && tag === RULES_TAG ? _stylerPlace() : ''
    linked = `${linked.slice(0, start)}${link} href="${href}">${place}${linked.slice(close + '</style>'.length)}`
  }

  return linked
}

/**
 * FNV-1a over the CSS text → 8-hex content hash for the shared asset
 * filename (`pyreon-ssg.<hash>.css`). Same hash family the styler itself
 * uses for class names; collisions are content-addressing-grade unlikely
 * at one-file-per-build scale, and a collision is harmless anyway (same
 * build, same content).
 */
export function hashCss(css: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < css.length; i++) {
    hash ^= css.charCodeAt(i)
    hash = (hash * 0x01000193) >>> 0
  }

  return hash.toString(16).padStart(8, '0')
}
