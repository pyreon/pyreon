// The string half of head rendering, kept apart from `ssr.ts` so it carries no
// `@pyreon/runtime-server` (and so no `node:async_hooks`) dependency. The
// client's adoption contract lives here too: every keyed tag is stamped with
// `data-pyreon-head="<key>"`, the attribute `dom.ts` seeds from on the first
// sync, so a hydrating client patches the server's tags instead of appending a
// second copy of each.
import { escapeJsonForScript, isEventHandlerAttr } from '@pyreon/core'
import { isHeadAttrSafe } from './attr-guard'
import { HEAD_ATTR, type HeadTag } from './context'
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
    return `<title>${esc(applyTitleTemplate(tag.children || '', titleTemplate))}</title>`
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
      const v = props[k] as string
      if (!isHeadAttrSafe(k, v, tag.tag, isEventHandlerAttr)) continue
      open += ` ${k}="${esc(v)}"`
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
 * Locate the first `<tagName …>` start tag in `html` and split its attribute
 * list. `<!doctype html>` and `<htmlx>` are not matches. `null` when the
 * fragment has no such tag.
 */
function findStartTag(
  html: string,
  tagName: string,
): { start: number; end: number; attrs: SourceAttr[] } | null {
  const lower = html.toLowerCase()
  const needle = `<${tagName}`
  let start = lower.indexOf(needle)
  while (start >= 0) {
    const after = html.charAt(start + needle.length)
    if (after === '>' || after === '/' || SPACE.test(after)) {
      const parsed = readAttrs(html, start + needle.length)

      return parsed === null ? null : { start, end: parsed.end, attrs: parsed.attrs }
    }
    start = lower.indexOf(needle, start + needle.length)
  }

  return null
}

/** Merge `attrs` into the first `<tagName>` start tag of `html`. */
function mergeIntoStartTag(html: string, tagName: string, attrs: Record<string, string>): string {
  const keys = Object.keys(attrs)
  if (keys.length === 0) return html
  const tag = findStartTag(html, tagName)
  if (tag === null) return html
  const parts = tag.attrs.map((a) => a.raw)
  const indexOf = new Map<string, number>()
  tag.attrs.forEach((a, i) => {
    const key = a.name.toLowerCase()
    if (!indexOf.has(key)) indexOf.set(key, i)
  })
  for (const k of keys) {
    const v = attrs[k] as string
    if (!isHeadAttrSafe(k, v, tagName, isEventHandlerAttr)) continue
    const at = indexOf.get(k.toLowerCase())
    let value = esc(v)
    // `class` is a token list: the template's classes stay (as written), the
    // head's are appended once (a theme class on `<html>` must survive
    // `htmlAttrs: { class }`). Every other attribute: the head's value wins.
    if (k.toLowerCase() === 'class' && at !== undefined) {
      // A single-quoted source value may hold `"`; the result is double-quoted.
      const tokens = (tag.attrs[at] as SourceAttr).value
        .split(/\s+/)
        .filter(Boolean)
        .map((t) => t.replace(/"/g, '&quot;'))
      for (const t of v.split(/\s+/)) {
        const escaped = esc(t)
        if (escaped && !tokens.includes(escaped)) tokens.push(escaped)
      }
      value = tokens.join(' ')
    }
    const raw = `${k}="${value}"`
    if (at === undefined) {
      indexOf.set(k.toLowerCase(), parts.length)
      parts.push(raw)
    } else {
      parts[at] = raw
    }
  }
  const open = `<${html.slice(tag.start + 1, tag.start + 1 + tagName.length)}`

  return html.slice(0, tag.start) + open + parts.map((p) => ` ${p}`).join('') + '>' + html.slice(tag.end)
}

/**
 * Write `useHead({ htmlAttrs, bodyAttrs })` into a document TEMPLATE (or a
 * fragment of one): the first `<html …>` start tag gets `htmlAttrs`, the
 * first `<body …>` start tag gets `bodyAttrs`.
 *
 * Merge rule: the head's value wins per attribute; `class` is merged (the
 * template's tokens stay, the head's are appended once). Values are escaped
 * and every name goes through the same guard as head tags (no event
 * handlers, nothing that breaks the attribute list). Attributes the head does
 * not set keep their source text byte-for-byte; with nothing to apply the
 * input is returned unchanged.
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
  htmlAttrs: Record<string, string> | undefined,
  bodyAttrs: Record<string, string> | undefined,
): string {
  let out = html
  if (htmlAttrs) out = mergeIntoStartTag(out, 'html', htmlAttrs)
  if (bodyAttrs) out = mergeIntoStartTag(out, 'body', bodyAttrs)

  return out
}
