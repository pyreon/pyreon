/**
 * Shared MDX-safety helpers for the docs generators (gen-reference,
 * gen-troubleshooting). The `@pyreon/zero-content` pipeline is MDX-ish:
 * bare `<`, `{`, and `:name` in FLOW text are parsed as JSX / expressions /
 * directives and either break the build or silently drop content. These
 * helpers escape that in flow text while leaving inline `code` spans raw
 * (angle brackets etc. render fine inside code), and quote frontmatter.
 */

/** A fenced code block (raw — fenced code is not MDX-parsed). */
export const fence = (lang: string, body: string): string =>
  '```' + lang + '\n' + String(body).trimEnd() + '\n```'

/**
 * An inline code span as CommonMark defines it: a run of N backticks, then
 * content, then a run of exactly N backticks. A double-backtick span is how a
 * message that itself contains backticks is quoted
 * (`` `` [Pyreon] <For> requires a `by` prop `` ``). A single-backtick-only
 * scanner treats the inner backticks as span boundaries, so it escapes the
 * span's own text and leaves the text after it raw.
 */
const CODE_SPAN = /(?<!`)(`+)(?!`)[\s\S]*?[^`]\1(?!`)/g

const escText = (s: string): string =>
  s
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\{/g, '&#123;')
    .replace(/\}/g, '&#125;')
    .replace(/:(?=[A-Za-z])/g, '&#58;')

/**
 * Escape `<` `>` `{` `}` and bare `:name` in markdown FLOW text, leaving
 * inline code spans (any backtick-run length) untouched. `: ` and `://` are
 * not escaped (no letter follows), so prose colons and URLs survive.
 */
export const escFlow = (s: string): string => {
  const str = String(s ?? '')
  let out = ''
  let last = 0
  for (const m of str.matchAll(CODE_SPAN)) {
    out += escText(str.slice(last, m.index)) + m[0]
    last = m.index + m[0].length
  }
  return out + escText(str.slice(last))
}

/**
 * One table cell: {@link escFlow} on a single line, with `|` escaped. A bare
 * `|` ends the cell, also inside a code span, where only `\|` works.
 */
export const escCell = (s: string): string =>
  escFlow(String(s ?? '').replace(/\s+/g, ' ').trim()).replace(/\|/g, '\\|')

/** YAML-safe double-quoted scalar (values may contain `:`, `@`, `"`). */
export const yaml = (s: string): string =>
  '"' + String(s ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ') + '"'

/**
 * At most `max` characters of `s`, cut at a word boundary that is not inside
 * an inline code span, with an ellipsis when it was cut. A plain `slice` could
 * end mid-span and leave one backtick, which renders literally.
 */
export const clip = (s: string, max: number): string => {
  const str = String(s ?? '')
  if (str.length <= max) return str
  let cut = max
  for (const m of str.matchAll(CODE_SPAN)) {
    const start = m.index
    const end = start + m[0].length
    if (cut > start && cut < end) cut = start
  }
  const space = str.lastIndexOf(' ', cut)
  return `${str.slice(0, space > 0 ? space : cut).trimEnd()}…`
}

/**
 * The first sentence of `s`. A full stop inside an inline code span does not
 * end it: `` `{ hours, minutes, ... }` `` is one span, and a cut in the middle
 * would leave one backtick, which turns the rest of the text into code.
 */
export const firstSentence = (s: string): string => {
  const str = String(s ?? '')
  const spans = [...str.matchAll(CODE_SPAN)].map((m) => [m.index, m.index + m[0].length] as const)
  for (const m of str.matchAll(/\.(?=\s)/g)) {
    if (!spans.some(([start, end]) => m.index > start && m.index < end)) return str.slice(0, m.index + 1)
  }
  return str
}
