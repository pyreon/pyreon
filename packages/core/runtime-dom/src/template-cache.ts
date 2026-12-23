// The parsed templates of `_tpl`, by their HTML string (see `template.ts`).

import { parseForeign, warnForeignSpill } from './template-foreign'

// Cache parsed <template> elements by HTML string — parse once, clone many.
//
// A plain Map with FIFO eviction on insert: get() does NOT touch ordering, so a
// cache HIT is a single Map lookup with no recency bookkeeping (see `_tpl`
// for why touch-on-read was rejected). Bounded at TPL_CACHE_MAX because an app
// that builds JSX from user input could otherwise grow this unboundedly, with
// every unique string holding a parsed <template> alive. 1024 x ~1KB parsed is
// ~1MB worst case and no real codebase approaches the cap. (This was a
// `@pyreon/sized-map` instance; the cache only ever inserts on a MISS, so the
// class's re-insert and LRU branches were dead weight — ~0.2 KB gz in every
// app bundle for one line of eviction.)
const TPL_CACHE_MAX = 1024
/** Templates of plain HTML: the only cache the hot path of `_tpl` asks. */
export const _tplCache = new Map<string, HTMLTemplateElement>()
// The strings that hold SVG or MathML content, by the namespace they are parsed
// in: 0 HTML with an `<svg>` or `<math>` in it, 1 SVG
// (the flag `TPL_SVG_ROOT`), 2 MathML (`TPL_MATHML_ROOT`). The same string can be parsed
// in more than one: a shared-tag root (`<a href="#">x</a>`) is HTML in one place
// and SVG in another (#5285), and one parse must not serve the other. Asked only
// after a miss in `_tplCache`, so a page of plain HTML pays nothing for them.
const _tplForeign: readonly Map<string, HTMLTemplateElement>[] = [new Map(), new Map(), new Map()]

/** A cached template carrying its parsed root element (see `_tpl`). */
export type CachedTemplate = HTMLTemplateElement & { _root?: Element | null }

// ─── MOUNT HOLES ─────────────────────────────────────────────────────────────
// A template element whose children are ALL absorbed COMPONENT children
// (`templatizeComponentChildren`) is emitted EMPTY and filled by trailing
// `_mountChild(vnode, el, null)` calls in source order. Its SSR counterpart
// holds the components' real output, which the adopt verifier would otherwise
// read as "extra elements" and reject — the whole reason the option is off.
//
// The compiler DECLARES such an element by baking `data-pyreon-hole` onto it,
// so the relaxation is explicit and CLOSED: only a declared hole skips its DOM
// range, and every other empty-in-the-template element keeps today's exact
// behaviour. That matters because `_setChild` and a spread `innerHTML` also
// target an empty template element and do NOT hydrate — a blanket "any empty
// element may have extra children" rule would duplicate or discard their
// content.
//
// The attribute never reaches user DOM: it is stripped from the cached
// template's content ONCE, at parse time, before any clone or signature walk.
// The stripped elements are remembered by IDENTITY (not by index — the
// positional variant is the repo's most-repeated bug class), so the runtime
// can never attribute a hole to the wrong element.
const HOLE_ATTR = 'data-pyreon-hole'
// Module-level registry, so the three questions, answered:
//  (1) EVICTION — weak keys, held only by the template caches' content, which
//      is itself a Map capped at 1024 with FIFO eviction.
//  (2) CLEANUP CONTRACT — none needed; nothing here is a strong reference.
//  (3) EXERCISED — every hole-adoption spec goes through add + lookup.
// The catalogued hazard for a weak collection is its BACKING TABLE, which never
// shrinks after growth: here it takes one entry per distinct TEMPLATE ELEMENT
// that declares a hole, bounded by the app's template count, not by workload —
// unlike the per-ROW registry that grew a 32768-slot table on a 10k list.
const _tplHoleEls = new WeakSet<Element>()

/** Is this template-content element a compiler-declared mount hole? */
export function _isTplHoleEl(el: Element): boolean {
  return _tplHoleEls.has(el)
}

/** Strip + record a compiler declaration attribute on a freshly parsed
 *  template (shared by the hole + innerHTML markers below). */
function stripMarkers(content: DocumentFragment, attr: string, into: WeakSet<Element>): void {
  const marked = content.querySelectorAll(`[${attr}]`)
  for (let i = 0; i < marked.length; i++) {
    const el = marked[i] as Element
    el.removeAttribute(attr)
    into.add(el)
  }
}

// ─── dangerouslySetInnerHTML DECLARATIONS ────────────────────────────────────
// A template element carrying a `dangerouslySetInnerHTML` binding is emitted
// EMPTY (the payload is applied by the bind's `_setHtml` line), so it is
// indistinguishable in the parsed template from a genuinely-empty element —
// and its SSR counterpart is FULL (the server rendered `__html` as inner
// content). The adopt verifier would read those children as extra elements and
// reject, cloning the whole template: the exact rebuild this declaration
// exists to prevent (measured: 9,111 of a docs page's 9,511 rebuilt body nodes
// were Shiki output under such elements).
//
// Same mechanism as HOLE_ATTR, same reasoning: the compiler DECLARES the
// element by baking `data-pyreon-html` onto it, so the verifier's relaxation
// ("this element accepts ANY server children — the binding owns them") is
// explicit and CLOSED. A blanket "empty template element accepts children"
// rule is rejected above for holes and rejected here for the same reason.
// The attribute is stripped at parse time, before any clone or signature walk,
// and elements are remembered by IDENTITY. Registry lifecycle mirrors
// `_tplHoleEls` (weak keys held by the template caches' capped Maps).
const HTML_ATTR = 'data-pyreon-html'
const _tplHtmlEls = new WeakSet<Element>()

/** Is this template-content element a compiler-declared innerHTML element? */
export function _isTplHtmlEl(el: Element): boolean {
  return _tplHtmlEls.has(el)
}

/** Parse `html` into a template, and keep it in `cache`. */
function parseTpl(html: string, ns: number, cache: Map<string, HTMLTemplateElement>): HTMLTemplateElement {
  const tpl = document.createElement('template')
  if (ns !== 0) {
    // Parse inside an `<svg>` / `<math>` wrapper so root + descendants land in
    // the foreign namespace (the parser applies that namespace's own rules,
    // integration points included), then MOVE the parsed children into the
    // cache template's content — moving preserves `namespaceURI`, and the
    // cloned root inherits it.
    parseForeign(tpl, html, ns === 1)
  } else {
    tpl.innerHTML = html
    // A literal `<svg>` / `<math>` root spills the same way (`<svg><a><span>`).
    if (process.env.NODE_ENV !== 'production') {
      warnForeignSpill(tpl.content, html)
    }
  }
  // Strip the compiler's mount-hole declarations BEFORE the template is
  // reachable by any clone or signature walk, so the attribute is invisible
  // to user DOM. Guarded by a string test: a build without
  // `templatizeComponentChildren` never contains one and pays a single
  // `includes` per newly parsed template.
  if (html.includes(HOLE_ATTR)) stripMarkers(tpl.content, HOLE_ATTR, _tplHoleEls)
  // Same guard for the dangerouslySetInnerHTML declarations. NOTE the two
  // `includes` probes cannot confuse each other: HOLE_ATTR is baked as a
  // bare valueless attribute and HTML_ATTR likewise, and neither string is
  // a substring of the other ("data-pyreon-hole" vs "data-pyreon-html").
  if (html.includes(HTML_ATTR)) stripMarkers(tpl.content, HTML_ATTR, _tplHtmlEls)
  // Remember the root to clone. `buildTpl` runs once per ROW, and reading
  // `tpl.content.firstElementChild` there costs two DOM getter calls per
  // clone for a node that never changes once parsed (markers are stripped
  // above, before this point). A JS field read replaces both.
  //
  // The clone source is a copy OWNED BY THE PAGE DOCUMENT (#4390). A clone of
  // `tpl.content` belongs to the template's inert document (no
  // `defaultView`) until it is inserted, and compiled refs and binds run on
  // the clone before that: a ref read `el.ownerDocument.defaultView` as
  // `null` (`@pyreon/virtual` never observed scroll), where an h()-built
  // element is the page document's from `createElement`. Importing the root
  // ONCE here makes every clone the page document's, with nothing added per
  // clone and no adoption walk on insertion. `tpl.content` stays as parsed:
  // the adoption verifier's signature walk reads it.
  const parsed = tpl.content.firstElementChild
  ;(tpl as CachedTemplate)._root = parsed === null ? null : (document.importNode(parsed, true) as Element)
  // FIFO eviction — drop the oldest entry once we hit the cap. Map iteration
  // order is insertion order, so `keys().next()` is the oldest.
  if (cache.size >= TPL_CACHE_MAX) cache.delete(cache.keys().next().value as string)
  cache.set(html, tpl)

  return tpl
}

/** The template of `html` in namespace `ns`, parsed on first use. For what `_tplCache` does not hold. */
export function _findTpl(html: string, ns: number): HTMLTemplateElement {
  const foreign = _tplForeign[ns] as Map<string, HTMLTemplateElement>
  const known = (ns === 0 ? _tplCache.get(html) : undefined) ?? foreign.get(html)
  if (known) return known

  return parseTpl(html, ns, ns === 0 && !/<(svg|math)\b/.test(html) ? _tplCache : foreign)
}

/**
 * Test-only: clear the template cache. Used by tests that assert on
 * cache size; never called by runtime code. Not exported from the
 * package's public index.
 */
export function _clearTplCache(): void {
  for (const cache of [_tplCache, ..._tplForeign]) cache.clear()
}

/**
 * Test-only: read current cache size. Used by tests that assert
 * eviction. Not exported from the package's public index.
 */
export function _tplCacheSize(): number {
  return _tplForeign.reduce((sum, cache) => sum + cache.size, _tplCache.size)
}
