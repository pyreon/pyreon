import type { NativeItem } from '@pyreon/core'
import { _intoNs, devBuiltIn, NS_HTML, NS_SVG, readChildNs } from './child-ns'
import { _hydration, type Bind } from './hydration-seam'
import type { Key } from './late-item'
import { _cloneTpl, LateItem, TPL_LATE, TPL_PLACED, TPL_SHOWN_IN_HTML } from './template'
import { _keepTpl, _parseTpl, _tplCache, _tplForeign } from './template-cache'
import { bindForeign, parseForeign } from './template-foreign'

/**
 * `_tplNs` flag: something is mounted into an `<svg>` or a `<math>` of this template (an
 * expression, a component).
 */
const TPL_MOUNTS_IN = 16

const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

/**
 * `_tpl` for a template that needs to know its namespace. The compiler calls it for a root
 * that is SVG or MathML content itself, and for one with something to mount into such
 * content. An app without either does not carry this file: nothing but `index.ts` may
 * import it.
 *
 * `flags` are those of `_tpl`, and:
 *
 * - 2: the template is rooted at a bare SVG element (`<g>`,
 *   `<path>`, `<linearGradient>`, … not enclosed in an `<svg>`). Setting
 *   `innerHTML` runs the HTML parser, which enters SVG foreign content only at a
 *   literal `<svg>`, so such a string would parse as inert HTML elements that
 *   render nothing (the `@pyreon/flow` edge bug: edges lower to `"<g><path…"`).
 *   With the flag the string is parsed inside an `<svg>`
 *   wrapper and the children are lifted back out, correctly namespaced.
 * - 4: the same for a template rooted at a bare MathML
 *   element (`<mi>`, `<mrow>`, `<annotation-xml>`, … not enclosed in a
 *   `<math>`), parsed inside a `<math>` wrapper (#5279). The parser's MathML
 *   rules then hold inside it: a text integration point (`<mi>`, `<mtext>`, …)
 *   and an HTML-encoded `<annotation-xml>` keep HTML children HTML, as the
 *   browser does for the server's markup under the document's `<math>`.
 * - `TPL_MOUNTS_IN` (16): something is mounted into an `<svg>` or `<math>` in it.
 * - `TPL_PLACED` (64): the template is rooted at a tag HTML shares with SVG
 *   (`<a>`, `<title>`, `<script>`, `<style>`, `<font>`), whose namespace is
 *   its parent's: `_intoNs` says which parent is being mounted into. The same
 *   component is HTML under a `<div>` and SVG under an `<svg>`, as the HTML
 *   parser builds the server's markup.
 *
 * The compiler decides all of this at build time from the tags (its tables
 * are every SVG and MathML element name that is not also an HTML one),
 * so the runtime carries no tag list.
 */
export function _tplNs(html: string, bind: Bind, flags = 0, key: Key | (() => Key | undefined) = null): NativeItem {
  if ((flags & TPL_LATE) !== 0) return new LateNsItem(html, bind, flags & ~TPL_LATE, key)
  if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('runtime.tpl')
  const isPlaced = (flags & TPL_PLACED) !== 0
  // Every other bit stays: the namespace takes the place of this one.
  if (isPlaced) flags = (flags & ~TPL_PLACED) | (_intoNs() << 1)
  const ns = (flags >> 1) & 3
  const tpl = ns === NS_HTML ? (_tplCache.get(html) ?? _parseTpl(html)) : findForeign(html, ns)
  if (ns !== NS_HTML || (flags & TPL_MOUNTS_IN) !== 0) bind = bindForeign(bind)
  const item = _hydration.slot === null ? _cloneTpl(tpl, bind) : _hydration.tpl(tpl, html, bind, flags)
  if (process.env.NODE_ENV !== 'production' && (isPlaced || (flags & TPL_SHOWN_IN_HTML) !== 0)) devBuiltIn(item, ns)

  return item
}

/** The template of `html` as SVG or MathML content, parsed on first use. */
function findForeign(html: string, ns: number): HTMLTemplateElement {
  const cache = _tplForeign[ns - 1] as Map<string, HTMLTemplateElement>
  const known = cache.get(html)
  if (known) return known
  const tpl = document.createElement('template')
  parseForeign(tpl, html, ns === NS_SVG)

  return _keepTpl(tpl, html, cache)
}

class LateNsItem extends LateItem {
  /** `parent` decides the namespace of a root whose tag HTML shares with SVG. */
  protected override m(flags: number, parent?: Node): NativeItem {
    return _tplNs(this.h, this.b, parent !== undefined && (flags & TPL_PLACED) !== 0 ? (flags & ~TPL_PLACED) | (readChildNs(parent) << 1) : flags)
  }
}
