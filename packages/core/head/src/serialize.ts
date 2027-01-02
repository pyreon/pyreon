// The string half of head rendering, kept apart from `ssr.ts` so it carries no
// `@pyreon/runtime-server` (and so no `node:async_hooks`) dependency. The
// client's adoption contract lives here too: every keyed tag is stamped with
// `data-pyreon-head="<key>"`, the attribute `dom.ts` seeds from on the first
// sync, so a hydrating client patches the server's tags instead of appending a
// second copy of each.
import { escapeJsonForScript } from '@pyreon/core'
import { headAttrText } from './attr-guard'
import { documentAttrName, HEAD_ATTR, type HeadTag } from './context'
import { applyTitleTemplate } from './title'

const VOID_TAGS = new Set(['meta', 'link', 'base'])

/**
 * Serialize an array of resolved head tags into an HTML `<head>` fragment
 * string (the string-producing half of {@link renderWithHead}).
 *
 * Exposed for pipelines that resolve the head separately from the app render
 * (streaming SSR, custom templating, framework adapters) and for
 * apples-to-apples comparison against other head managers' `render()`.
 *
 * Uses a direct concat loop rather than `tags.map(…).join('\n  ')` — it avoids
 * the intermediate array + per-tag closure allocation, and modern engines
 * build the result as a rope (no O(n²) copying).
 *
 * @example
 * const head = serializeHead(ctx.resolve(), ctx.resolveTitleTemplate())
 * // → '<title>…</title>\n  <meta name="…" content="…" />'
 */
export function serializeHead(
  tags: HeadTag[],
  titleTemplate?: string | ((title: string) => string),
  nonce?: string,
): string {
  let out = ''
  for (let i = 0; i < tags.length; i++) {
    if (i > 0) out += '\n  '
    out += serializeTag(tags[i] as HeadTag, titleTemplate, nonce)
  }

  return out
}

function serializeTag(
  tag: HeadTag,
  titleTemplate?: string | ((title: string) => string),
  nonce?: string,
): string {
  if (tag.tag === 'title') {
    return `<title>${esc(applyTitleTemplate(tag.children || '', titleTemplate, tag.route))}</title>`
  }
  // Direct concat loop over own props — avoids the `Object.entries(props)`
  // pairs-array + per-tag `.map()` closure + intermediate strings-array + join
  // that dominated per-tag serialization cost (the hot path is N <meta> tags).
  const props = tag.props as Record<string, string> | undefined
  let open = `<${tag.tag}`
  if (props) {
    for (const k in props) {
      // `<head>` is a SERIALIZER like any other, and it was the one with no
      // guards at all. Every check here is the one `@pyreon/runtime-server`'s
      // `renderProp` already ran for the same markup rendered as an element —
      // sharing the predicates from `@pyreon/core` rather than re-deriving them,
      // since two serializers with private copies is how the element renderer
      // acquired its own gaps.
      const v = headAttrText(k, props[k], tag.tag)
      if (v !== null) open += ` ${k}="${esc(v)}"`
    }
  }
  // CSP: stamp the request nonce on inline/executable tags so a strict
  // `script-src`/`style-src 'nonce-…'` policy admits them. Only `<script>` and
  // `<style>` are nonce-eligible; a user-supplied `nonce` prop wins (skip).
  if (nonce && (tag.tag === 'script' || tag.tag === 'style') && !(props && 'nonce' in props)) {
    open += ` nonce="${esc(nonce)}"`
  }
  // The client seeds its managed set from this marker (`dom.ts`); without it,
  // hydration appended a second copy of every tag next to the server's. Last,
  // so the tag still reads as its own attributes first.
  if (typeof tag.key === 'string' && tag.key !== '') open += ` ${HEAD_ATTR}="${esc(tag.key)}"`
  if (VOID_TAGS.has(tag.tag)) return `${open} />`
  const content = tag.children || ''
  // A JSON data block (JSON-LD, speculation rules, import map, any `+json` /
  // `/json` type) is read back with `JSON.parse`, so it takes the JSON recipe:
  // every `<` becomes `\u003C`, a valid JSON escape. The generic rewrite below
  // produced `<\!--`, and `\!` is not a JSON escape — a JSON-LD block whose
  // data contained `<!--` became unparseable and its structured data was
  // silently dropped.
  if (tag.tag === 'script' && isJsonScriptType(props?.type)) {
    return `${open}>${escapeJsonForScript(content)}</${tag.tag}>`
  }
  // Script code, CSS and noscript markup: break the closing-tag and
  // comment-opener sequences without changing what the body means (`\/` and
  // `\!` are identity escapes inside JS strings and CSS).
  const body = content.replace(/<\/(script|style|noscript)/gi, '<\\/$1').replace(/<!--/g, '<\\!--')

  return `${open}>${body}</${tag.tag}>`
}

/**
 * Is this `<script type>` a JSON data block? `importmap` and
 * `speculationrules` are JSON-bodied; otherwise any MIME type whose subtype is
 * `json` or ends in `+json` (`application/ld+json`, `application/json`),
 * ignoring case and parameters.
 */
function isJsonScriptType(type: string | undefined): boolean {
  if (!type) return false
  const semi = type.indexOf(';')
  const t = (semi === -1 ? type : type.slice(0, semi)).trim().toLowerCase()

  return t === 'importmap' || t === 'speculationrules' || t.endsWith('/json') || t.endsWith('+json')
}

/** The characters `esc` rewrites. */
const ESC_RE = /[&<>"]/

/**
 * HTML-escape `&`, `<`, `>`, `"`.
 *
 * The regex `search` finds the first special character natively, then the
 * charCode loop runs only from there. A pure charCode loop from index 0 paid
 * a JS step for every character of a clean string, which is the common case
 * for head content: measured on Node 26 / Bun 1.4, 2.8x / 1.8x faster on short
 * clean strings, ~15x / ~9x on long ones, and 1.36x / 1.28x on strings that do
 * need escaping (the loop skips the clean prefix). Clean strings are returned
 * as-is, with no allocation.
 */
function esc(s: string): string {
  const first = s.search(ESC_RE)
  if (first < 0) return s
  let result = s.slice(0, first)
  let start = first
  for (let i = first; i < s.length; i++) {
    let rep: string
    switch (s.charCodeAt(i)) {
      case 38: // &
        rep = '&amp;'
        break
      case 60: // <
        rep = '&lt;'
        break
      case 62: // >
        rep = '&gt;'
        break
      case 34: // "
        rep = '&quot;'
        break
      default:
        continue
    }
    if (i > start) result += s.slice(start, i)
    result += rep
    start = i + 1
  }

  return start < s.length ? result + s.slice(start) : result
}

/** One attribute of a parsed start tag: its name and its source text (`lang="en"`). */
interface SourceAttr {
  name: string
  raw: string
  value: string
}

/** A parsed start tag: its source range, attributes and `<name` as written. */
interface SourceTag {
  start: number
  end: number
  attrs: SourceAttr[]
  open: string
}

const SPACE = /\s/

/** Skip whitespace from `i`. */
function skipSpace(html: string, i: number): number {
  let j = i
  while (j < html.length && SPACE.test(html.charAt(j))) j++
  return j
}

/**
 * Read an attribute value starting at `i` (just after `=` and whitespace):
 * quoted or unquoted. Returns the value and the index after it, or `null`
 * for an unterminated quote.
 */
function readValue(html: string, i: number): { value: string; next: number } | null {
  const quote = html.charAt(i)
  if (quote === '"' || quote === "'") {
    const close = html.indexOf(quote, i + 1)
    return close < 0 ? null : { value: html.slice(i + 1, close), next: close + 1 }
  }
  let j = i
  while (j < html.length && !/[\s>]/.test(html.charAt(j))) j++

  return { value: html.slice(i, j), next: j }
}

/**
 * Read one attribute (`name`, `name=value`, `name="value"`) starting at `i`.
 * Returns it with the index after it, or `null` for an unterminated quote.
 */
function readAttr(html: string, i: number): { attr: SourceAttr; next: number } | null {
  let j = i
  while (j < html.length && !/[\s=>/]/.test(html.charAt(j))) j++
  const name = html.slice(i, j)
  const eq = skipSpace(html, j)
  if (html.charAt(eq) !== '=') return { attr: { name, raw: name, value: '' }, next: j }
  const read = readValue(html, skipSpace(html, eq + 1))
  if (read === null) return null

  return { attr: { name, raw: html.slice(i, read.next), value: read.value }, next: read.next }
}

/**
 * Parse the attribute list of a start tag from `i` (just after the tag name)
 * to its closing `>`. Quote-aware, so a `>` inside a quoted value does not end
 * the tag. `null` when the tag never closes.
 */
function readAttrs(html: string, i: number): { attrs: SourceAttr[]; end: number } | null {
  const attrs: SourceAttr[] = []
  let at = i
  while (at < html.length) {
    while (at < html.length && /[\s/]/.test(html.charAt(at))) at++
    if (at >= html.length) return null
    if (html.charAt(at) === '>') return { attrs, end: at + 1 }
    const read = readAttr(html, at)
    if (read === null) return null
    attrs.push(read.attr)
    at = read.next
  }

  return null
}

/**
 * Elements whose content is text, not markup: a `<body>` inside a script string
 * or a title is not a tag. (`<plaintext>` never closes, so it ends the scan.)
 */
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript', 'plaintext'])

const TAG_NAME_START = /[a-z]/i

/** Index of the end tag `</name` (case-insensitive, name-bounded) from `i`, or -1. */
function findEndTag(html: string, lower: string, name: string, i: number): number {
  const needle = `</${name}`
  let at = lower.indexOf(needle, i)
  while (at >= 0) {
    const after = html.charAt(at + needle.length)
    if (after === '' || after === '>' || after === '/' || SPACE.test(after)) return at
    at = lower.indexOf(needle, at + needle.length)
  }

  return -1
}

/** A tag that {@link scanDocumentTags} found: a start tag, or an end tag (`closing`, no attributes). */
export interface DocumentTag extends SourceTag {
  /** In lower case. */
  name: string
  closing: boolean
}

/**
 * Walk the real tags of a document in one pass, until `visit` returns `true`: a
 * small tokenizer that skips comments (`<!-- … -->`, including the IE
 * conditional-comment forms), `<!doctype>` / `<?…>` declarations, the TEXT
 * content of raw-text elements (`<script>`, `<style>`, `<textarea>`, `<title>`,
 * …) and the content of `<template>` elements (inert for a browser, nested
 * templates included), so a `<body>` inside a commented-out block, a script
 * string or a template is never taken for the real one. An unterminated comment
 * or raw-text element hides everything after it (as it does for a browser).
 *
 * @internal shared with `@pyreon/server`, which finds the places in a template.
 */
export function scanDocumentTags(html: string, visit: (tag: DocumentTag) => boolean): void {
  const lower = html.toLowerCase()
  let templateDepth = 0
  let i = 0
  while (i >= 0 && i < html.length) {
    const lt = html.indexOf('<', i)
    if (lt < 0) return
    const closing = html.charAt(lt + 1) === '/'
    const from = closing ? lt + 2 : lt + 1
    if (!TAG_NAME_START.test(html.charAt(from))) {
      i = skipNonElement(html, lt) ?? lt + 1
      continue
    }
    let j = from
    while (j < html.length && !/[\s/>]/.test(html.charAt(j))) j++
    const name = lower.slice(from, j)
    const parsed = closing ? endTag(html, j) : readAttrs(html, j)
    if (parsed === null) return
    if (closing && name === 'template' && templateDepth > 0) templateDepth--
    if (templateDepth === 0 && visit({ name, closing, start: lt, end: parsed.end, attrs: parsed.attrs, open: html.slice(lt, j) })) return
    if (!closing && name === 'template') templateDepth++
    i = !closing && RAW_TEXT.has(name) ? skipRawText(html, lower, name, parsed.end) : parsed.end
  }
}

/** The rest of an end tag from `i` (just after its name); `null` when it never closes. */
function endTag(html: string, i: number): { attrs: SourceAttr[]; end: number } | null {
  const close = html.indexOf('>', i)

  return close < 0 ? null : { attrs: [], end: close + 1 }
}

/** The document's real `<html …>` and `<body …>` start tags. The first of each name wins. */
function findDocumentTags(html: string): { html: SourceTag | null; body: SourceTag | null } {
  const found: { html: SourceTag | null; body: SourceTag | null } = { html: null, body: null }
  scanDocumentTags(html, (tag) => {
    if (!tag.closing && (tag.name === 'html' || tag.name === 'body')) found[tag.name] ??= tag

    return found.html !== null && found.body !== null
  })

  return found
}

/**
 * For a `<` at `lt` that opens a comment, declaration, processing instruction
 * or end tag: the index after it (-1 when it never closes, which ends the
 * scan). `null` for anything else.
 */
function skipNonElement(html: string, lt: number): number | null {
  if (html.startsWith('<!--', lt)) {
    // `<!-->` and `<!--->` are complete (empty) comments, so search from `<!` + 2.
    const close = html.indexOf('-->', lt + 2)
    return close < 0 ? -1 : close + 3
  }
  const next = html.charAt(lt + 1)
  if (next !== '!' && next !== '?' && next !== '/') return null
  const close = html.indexOf('>', lt + 2)

  return close < 0 ? -1 : close + 1
}

/** Index of a raw-text element's end tag (its text is not markup), or -1 when it never closes. */
function skipRawText(html: string, lower: string, name: string, from: number): number {
  return name === 'plaintext' ? -1 : findEndTag(html, lower, name, from)
}

/** Render one attribute: `name` for an empty value, `name="value"` otherwise. */
function attrText(name: string, value: string): string {
  return value === '' ? name : `${name}="${value}"`
}

/**
 * The start tag `tag` rewritten with `attrs` merged in, plus the ownership
 * markers the client reads (`data-pyreon-head-attrs`: the names head set;
 * `data-pyreon-head-class`: the class tokens head ADDED), so the client's first
 * sync starts from exactly the server's ownership. `null` when no attribute
 * survives the value rule and the guard (the tag stays as written).
 */
function renderStartTag(tag: SourceTag, tagName: string, attrs: Record<string, unknown>): string | null {
  const writes: Array<[string, string]> = []
  for (const key in attrs) {
    const k = documentAttrName(key)
    const v = headAttrText(k, attrs[key], tagName)
    if (v !== null) writes.push([k, v])
  }
  if (writes.length === 0) return null
  const parts = tag.attrs.map((a) => a.raw)
  const indexOf = new Map<string, number>()
  tag.attrs.forEach((a, i) => {
    const key = a.name.toLowerCase()
    if (!indexOf.has(key)) indexOf.set(key, i)
  })
  const set = (name: string, raw: string): void => {
    const at = indexOf.get(name)
    if (at === undefined) {
      indexOf.set(name, parts.length)
      parts.push(raw)
    } else {
      parts[at] = raw
    }
  }
  const owned: string[] = []
  for (const [k, v] of writes) {
    if (k !== 'class') {
      set(k, attrText(k, esc(v)))
      continue
    }
    // `class` is a token list: the template's classes stay (as written), the
    // head's are appended once, and head owns only the tokens it ADDED — the
    // client's rule (`dom.ts` `syncClassTokens`).
    const at = indexOf.get('class')
    // A single-quoted source value may hold `"`; the result is double-quoted.
    const tokens = at === undefined
      ? []
      : (tag.attrs[at] as SourceAttr).value.split(/\s+/).filter(Boolean).map((t) => t.replace(/"/g, '&quot;'))
    for (const t of v.split(/\s+/)) {
      const escaped = esc(t)
      if (!escaped || tokens.includes(escaped)) continue
      tokens.push(escaped)
      owned.push(escaped)
    }
    if (tokens.length > 0) set(k, `${k}="${tokens.join(' ')}"`)
  }
  set(`${HEAD_ATTR}-attrs`, `${HEAD_ATTR}-attrs="${esc(writes.map(([k]) => k).join(','))}"`)
  if (owned.length > 0) set(`${HEAD_ATTR}-class`, `${HEAD_ATTR}-class="${owned.join(' ')}"`)

  return tag.open + parts.map((p) => ` ${p}`).join('') + '>'
}

/** Where a prepared document's `<html>` or `<body>` start tag sits in its template. */
export interface DocumentTagSite {
  /** Index of the tag's `<` in the template. */
  start: number
  /** Index just after the tag's `>`. */
  end: number
  /**
   * The start tag with `attrs` merged in (same rule as
   * {@link applyDocumentAttrs}), or `null` when nothing applies and the tag
   * stays as written.
   */
  render(attrs: Record<string, unknown> | undefined): string | null
}

/** A template whose document tags were located once; see {@link prepareDocumentAttrs}. */
export interface PreparedDocumentAttrs {
  /** The real `<html …>` start tag, or `null` when the template has none. */
  html: DocumentTagSite | null
  /** The real `<body …>` start tag, or `null` when the template has none. */
  body: DocumentTagSite | null
}

function tagSite(tag: SourceTag | null, tagName: 'html' | 'body'): DocumentTagSite | null {
  if (tag === null) return null

  return {
    start: tag.start,
    end: tag.end,
    render: (attrs) => (attrs ? renderStartTag(tag, tagName, attrs) : null),
  }
}

/**
 * Locate a template's real `<html>` and `<body>` start tags ONCE, for a server
 * that writes `htmlAttrs` / `bodyAttrs` into the same template on every
 * request: each request then only renders the two start tags
 * (`site.render(attrs)`) and splices them in at `start` / `end`, instead of
 * tokenizing the whole template again. Same tags, same output as
 * {@link applyDocumentAttrs}, which is this plus the splice.
 *
 * @example
 * const doc = prepareDocumentAttrs(template) // at startup
 * // per request:
 * const tag = doc.html?.render(htmlAttrs)
 * const page = tag == null ? template : template.slice(0, doc.html.start) + tag + template.slice(doc.html.end)
 */
export function prepareDocumentAttrs(template: string): PreparedDocumentAttrs {
  const found = findDocumentTags(template)

  return { html: tagSite(found.html, 'html'), body: tagSite(found.body, 'body') }
}

/**
 * Write `useHead({ htmlAttrs, bodyAttrs })` into a document TEMPLATE: the
 * real `<html …>` start tag gets `htmlAttrs`, the real `<body …>` start tag
 * gets `bodyAttrs` (tags inside comments, scripts, styles, textareas and
 * titles are skipped; the first real one wins).
 *
 * Merge rule: the head's value wins per attribute; `class` is merged (the
 * template's tokens stay, the head's are appended once). Values follow the
 * element renderer's rule (`null` / `undefined` / `false` skipped, `true` a
 * bare attribute, anything else `String()`-ed), are escaped, and every name
 * goes through the same guard as head tags (no event handlers, nothing that
 * breaks the attribute list). The tag also gets the ownership markers the
 * client reads (`data-pyreon-head-attrs`, `data-pyreon-head-class`), so
 * hydration removes exactly what the server's head wrote and nothing the
 * template or the app owns. Attributes the head does not set keep their
 * source text byte-for-byte; with nothing to apply the input is returned
 * unchanged.
 *
 * Apply it to the template BEFORE the rendered head and app are inserted, so
 * page content can never be mistaken for the document's own tags.
 *
 * @example
 * const { html, head, htmlAttrs, bodyAttrs } = await renderWithHead(h(App, null))
 * const page = applyDocumentAttrs(template, htmlAttrs, bodyAttrs)
 *   .replace('<!--pyreon-head-->', () => head)
 *   .replace('<!--pyreon-app-->', () => html)
 */
export function applyDocumentAttrs(
  html: string,
  htmlAttrs: Record<string, unknown> | undefined,
  bodyAttrs: Record<string, unknown> | undefined,
): string {
  if (!htmlAttrs && !bodyAttrs) return html
  const doc = prepareDocumentAttrs(html)
  // Splice the later tag first, so the earlier one's indexes stay valid.
  const edits: Array<[DocumentTagSite, string]> = []
  const htmlTag = doc.html?.render(htmlAttrs)
  const bodyTag = doc.body?.render(bodyAttrs)
  if (doc.html && htmlTag != null) edits.push([doc.html, htmlTag])
  if (doc.body && bodyTag != null) edits.push([doc.body, bodyTag])
  edits.sort((a, b) => b[0].start - a[0].start)
  let out = html
  for (const [site, tag] of edits) out = out.slice(0, site.start) + tag + out.slice(site.end)

  return out
}
