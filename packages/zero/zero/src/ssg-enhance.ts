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
 *  - `extractStylerStyleTag` — pulls the styler's inline `<style
 *    data-pyreon-styler>` tag out of a rendered head so `cssMode: 'asset'`
 *    can write the rule set ONCE as a content-hashed file and link it from
 *    every page instead of re-shipping the full sheet inline per page.
 */

export type SpeculationMode = 'prefetch' | 'prerender'

const ANCHOR_HREF_RE = /<a\s[^>]*?\bhref\s*=\s*"([^"]*)"/gi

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
  for (const match of html.matchAll(ANCHOR_HREF_RE)) {
    const href = (match[1] ?? '').replace(/&amp;/g, '&')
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
 * Extract the styler's `<style data-pyreon-styler ...>css</style>` tag from
 * a rendered head string. Returns the bare CSS text + the head WITHOUT the
 * tag, or `null` when no styler tag is present (no styler in the project,
 * or an empty sheet — `renderPage` already skips empty tags).
 *
 * Linear `indexOf` scanning, NOT a regex — the CSS body is arbitrary user
 * content (the polynomial-ReDoS class CodeQL flags on `<style>[\s\S]*?<`
 * shapes; same rationale as `splitSubsetBlocks` in font.ts).
 */
export function extractStylerStyleTag(
  head: string,
): { css: string; head: string } | null {
  const openIdx = head.indexOf('<style data-pyreon-styler')
  if (openIdx === -1) return null
  const openEnd = head.indexOf('>', openIdx)
  if (openEnd === -1) return null
  const closeIdx = head.indexOf('</style>', openEnd)
  if (closeIdx === -1) return null
  const css = head.slice(openEnd + 1, closeIdx)
  const rest =
    head.slice(0, openIdx) + head.slice(closeIdx + '</style>'.length)
  // The styler tag is emitted as `${tag}\n${headTags}` by renderPage —
  // trim a leading newline left behind so heads stay byte-tidy.
  return { css, head: rest.startsWith('\n') ? rest.slice(1) : rest }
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
