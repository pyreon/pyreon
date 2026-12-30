// ─── font-import-helpers.ts ────────────────────────────────────────────────
//
// Internal: font metadata inference, query overrides, and the two modules
// `fontImportPlugin` makes. Split out of the public entry
// `font-import-plugin.ts`, which imports from here, so these helpers are not
// public API; their unit tests reach them through
// `@pyreon/zero/internal-server`.

import { basename, extname } from 'node:path'
import type { FontDescriptor } from './font-import-plugin'

/** ─── Pure helpers (exported for testing) ─────────────────────────────── */

/**
 * Map font file extension to its IANA MIME type. Mirrors
 * `inferFontMimeType` from `use-preload-font.ts`; duplicated here to
 * keep `font-import-plugin` server-side-only (no dep on a client
 * module). Pre-load contract is identical.
 *
 * @internal exported for testing
 */
export function fontMimeType(ext: string): string {
  switch (ext.toLowerCase().replace(/^\./, '')) {
    case 'woff2':
      return 'font/woff2'
    case 'woff':
      return 'font/woff'
    case 'ttf':
      return 'font/ttf'
    case 'otf':
      return 'font/otf'
    case 'eot':
      return 'application/vnd.ms-fontobject'
    default:
      return 'font/woff2'
  }
}

/**
 * `format()` value for the @font-face `src: url(...) format('woff2')`
 * descriptor. Browsers use this to skip unsupported formats — a
 * mismatch silently downloads the wrong file.
 *
 * @internal exported for testing
 */
export function fontFormat(ext: string): string {
  switch (ext.toLowerCase().replace(/^\./, '')) {
    case 'woff2':
      return 'woff2'
    case 'woff':
      return 'woff'
    case 'ttf':
      return 'truetype'
    case 'otf':
      return 'opentype'
    case 'eot':
      return 'embedded-opentype'
    default:
      return 'woff2'
  }
}

/**
 * Auto-extract family/weight/style from a filename. Overridden by
 * explicit query params. Encodes the convention documented in JSDoc:
 *
 *   display-bold.woff2          → { family: 'display-bold', weight: 400, style: 'normal' }
 *   inter-700.woff2             → { family: 'inter',       weight: 700, style: 'normal' }
 *   inter-italic.woff2          → { family: 'inter',       weight: 400, style: 'italic' }
 *   inter-700-italic.woff2      → { family: 'inter',       weight: 700, style: 'italic' }
 *
 * @internal exported for testing
 */
export function inferFontMeta(filename: string): { family: string; weight: number; style: 'normal' | 'italic' | 'oblique' } {
  const stem = basename(filename, extname(filename))
  // Tokens split on `-` / `_`.
  const tokens = stem.split(/[-_]/)
  let weight = 400
  let style: 'normal' | 'italic' | 'oblique' = 'normal'
  const familyTokens: string[] = []
  for (const tok of tokens) {
    const lower = tok.toLowerCase()
    // Numeric weight
    if (/^\d{3}$/.test(tok)) {
      const n = parseInt(tok, 10)
      if (n >= 100 && n <= 900) {
        weight = n
        continue
      }
    }
    // Style keywords
    if (lower === 'italic' || lower === 'oblique') {
      style = lower
      continue
    }
    // Weight name keywords (named weights map per CSS spec)
    const weightName = WEIGHT_NAMES[lower]
    if (weightName !== undefined) {
      weight = weightName
      continue
    }
    familyTokens.push(tok)
  }
  const family = familyTokens.length > 0 ? familyTokens.join('-') : stem

  return { family, weight, style }
}

const WEIGHT_NAMES: Record<string, number> = {
  thin: 100,
  hairline: 100,
  extralight: 200,
  ultralight: 200,
  light: 300,
  normal: 400,
  regular: 400,
  medium: 500,
  semibold: 600,
  demibold: 600,
  bold: 700,
  extrabold: 800,
  ultrabold: 800,
  black: 900,
  heavy: 900,
}

/**
 * Parse query-string overrides for family/weight/style. Returns
 * undefined for any key not in the query — caller falls back to
 * filename inference.
 *
 * @internal exported for testing
 */
export function parseFontQueryOverrides(query: string): {
  family?: string
  weight?: number
  style?: 'normal' | 'italic' | 'oblique'
  display?: 'auto' | 'block' | 'swap' | 'fallback' | 'optional'
} {
  const params = new URLSearchParams(query)
  const result: {
    family?: string
    weight?: number
    style?: 'normal' | 'italic' | 'oblique'
    display?: 'auto' | 'block' | 'swap' | 'fallback' | 'optional'
  } = {}
  const f = params.get('family')
  if (f) result.family = f
  const w = params.get('weight')
  if (w) {
    const n = parseInt(w, 10)
    if (Number.isFinite(n)) result.weight = n
  }
  const s = params.get('style')
  if (s === 'italic' || s === 'normal' || s === 'oblique') result.style = s
  // `?font&display=optional` — per-import font-display override (the default
  // is `swap`; display faces / decorative fonts often want `optional` so a
  // slow load skips the font entirely instead of swapping late).
  const d = params.get('display')
  if (d === 'auto' || d === 'block' || d === 'swap' || d === 'fallback' || d === 'optional') {
    result.display = d
  }

  return result
}

/** All of a descriptor but the address of the file and the rule that holds it. */
export type FontMeta = Omit<FontDescriptor, 'src' | 'fontFace'> & { format: string }

/** What the name of the file says, and the query overrides. `swap` by default: the text is never invisible. */
export function fontMetaOf(file: string, query: string): FontMeta {
  const ext = extname(file)

  return {
    display: 'swap',
    ...inferFontMeta(file),
    ...parseFontQueryOverrides(query),
    type: fontMimeType(ext),
    format: fontFormat(ext),
  }
}

/**
 * Build the `@font-face` rule string for a font. Deterministic given identical
 * inputs. `src` is an encoded address, so it holds no double quote.
 *
 * @internal exported for testing
 */
export function buildFontFace(src: string, meta: Omit<FontMeta, 'type'>): string {
  return [
    '@font-face {',
    `  font-family: '${meta.family.replace(/['\\]/g, '\\$&')}';`,
    `  src: url("${src}") format('${meta.format}');`,
    `  font-weight: ${meta.weight};`,
    `  font-style: ${meta.style};`,
    `  font-display: ${meta.display};`,
    '}',
  ].join('\n')
}

/**
 * What Vite is told about the file: write it, whatever its size. A font inside
 * the CSS or the script as `data:` leaves a preload link without a file to name.
 * A file of the `public` folder is never written into another one.
 */
const howToServe = (isPublic: boolean) => (isPublic ? '' : 'no-inline')

/** The stylesheet of a font: its rule, with the font file as an address for Vite to resolve. */
export function emitFontFaceStylesheet(file: string, isPublic: boolean, meta: FontMeta): string {
  const how = howToServe(isPublic)

  return buildFontFace(encodeURI(file) + (how && `?${how}`), meta)
}

/**
 * The module of a `?font` import: it imports the stylesheet, so that the rule is
 * part of the app's CSS, and exports a frozen descriptor. Its `toString()` gives
 * the family name, so `font-family: ${descriptor}` works.
 */
export function emitFontDescriptorModule(file: string, isPublic: boolean, meta: FontMeta): string {
  const { family, weight, style, display, type } = meta
  const rule = new URLSearchParams({ family, weight: String(weight), style, display })
  const how = howToServe(isPublic)
  const [beforeSrc, afterSrc] = buildFontFace('\0', meta).split('\0')

  return [
    `import ${JSON.stringify(`${file}?font-face&${rule}&lang.css`)}`,
    `import src from ${JSON.stringify(`${file}?url${how && `&${how}`}`)}`,
    `const fontFace = ${JSON.stringify(beforeSrc)} + src + ${JSON.stringify(afterSrc)}`,
    `const font = { ...${JSON.stringify({ family, weight, style, display, type })}, src, fontFace }`,
    `const value = () => font.family`,
    `for (const name of ['toString', 'valueOf', Symbol.toPrimitive]) Object.defineProperty(font, name, { value })`,
    `export default Object.freeze(font)`,
  ].join('\n')
}
