import type { FontMetrics } from './font-fallback'

// ─── Metric-matched fallback font ───────────────────────────────────────────
// A system font scaled so text set in it takes the same space as the web font
// it stands in for, so the swap moves nothing. The `@font-face` descriptors:
//
// - `size-adjust` scales the glyphs: the web font's average character width
//   over the fallback's, each relative to its own em.
// - `ascent-override`, `descent-override` and `line-gap-override` are the web
//   font's vertical metrics relative to its em. The browser applies them to the
//   ADJUSTED size, so each is divided by the size adjustment.
//
// An independent implementation written from those CSS definitions and the
// documented output of `createFontStack` in `@capsizecss/core` (MIT); no
// upstream source is copied. `tests/font-stack.test.ts` checks it against that
// package (a devDependency used only as the test oracle) over every font in
// `@capsizecss/metrics`.

/** A plain CSS identifier; any other family name needs quotes. */
const IDENTIFIER = /^-?[a-z_][\w-]*$/i

/** Unquoted, these mean the keyword, not a font with that name. */
const KEYWORD =
  /^(?:serif|sans-serif|monospace|cursive|fantasy|system-ui|math|emoji|fangsong|ui-serif|ui-sans-serif|ui-monospace|ui-rounded|inherit|initial|unset|revert|revert-layer|default)$/i

/** A CSS string: the name comes from a font file, so quotes and escapes in it must not end the string. */
function cssString(value: string, quote: '"' | "'"): string {
  const escaped = value.replace(/[\\"'\n\r\f]/g, (c) => {
    if (c === '\\' || c === quote) {
      return `\\${c}`
    }

    return c === '"' || c === "'" ? c : `\\${c.charCodeAt(0).toString(16)} `
  })

  return `${quote}${escaped}${quote}`
}

function familyName(name: string): string {
  return IDENTIFIER.test(name) && !KEYWORD.test(name) ? name : cssString(name, '"')
}

/** A ratio as a CSS percentage with at most four decimals. */
function percent(ratio: number): string {
  return `${Number((ratio * 100).toFixed(4))}%`
}

/** Average character width of Latin text, relative to the em. */
function averageWidth(font: FontMetrics): number {
  return (font.subsets?.latin?.xWidthAvg ?? font.xWidthAvg) / font.unitsPerEm
}

/**
 * The `@font-face` that makes `fallback` take the space of `web`, and the
 * `font-family` list that uses it: the web font, the adjusted fallback, then
 * the plain system font. A descriptor that would repeat the fallback font's own
 * value is left out.
 */
export function createFallbackFont(
  web: FontMetrics,
  fallback: FontMetrics,
): { fontFamily: string; fontFaces: string } {
  const alias = cssString(`${web.familyName} Fallback`, '"')
  // A font without width data keeps its size; the vertical metrics still apply.
  const sizeAdjust = averageWidth(web) / averageWidth(fallback) || 1
  const local = [fallback.fullName ?? fallback.familyName, fallback.postscriptName]
    .filter((name, i, names): name is string => !!name && names.indexOf(name) === i)
    .map((name) => `local(${cssString(name, "'")})`)
    .join(', ')
  const lines = [`font-family: ${alias}`, `src: ${local}`]
  const add = (descriptor: string, own: number, theirs: number): void => {
    const value = own / (web.unitsPerEm * sizeAdjust)
    if (value !== theirs / fallback.unitsPerEm) {
      lines.push(`${descriptor}: ${percent(value)}`)
    }
  }
  add('ascent-override', web.ascent, fallback.ascent)
  // Font files store the descent as a negative number, CSS takes it positive.
  add('descent-override', Math.abs(web.descent), Math.abs(fallback.descent))
  add('line-gap-override', web.lineGap, fallback.lineGap)
  if (sizeAdjust !== 1) {
    lines.push(`size-adjust: ${percent(sizeAdjust)}`)
  }

  return {
    fontFamily: [familyName(web.familyName), alias, familyName(fallback.familyName)].join(', '),
    fontFaces: `@font-face {\n${lines.map((line) => `  ${line};\n`).join('')}}`,
  }
}
