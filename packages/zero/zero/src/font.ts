import { createHash } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve as resolvePath } from 'node:path'
import type { Plugin } from 'vite'
import {
  type AutoFallback,
  computeAutoFallbacks,
  renderApplyFontFamily,
  renderAutoFallbackFaces,
  renderFontFamilyVars,
  resolveApplyToSelector,
} from './font-fallback'
import { fontFetchBackoffMs } from './font-fetch-state'
import { withBase } from './join-base'

// ─── Font optimization ──────────────────────────────────────────────────────
//
// Zero provides automatic font optimization:
// - Downloads and self-hosts Google Fonts at build time (privacy + performance)
// - Links the Google CDN in dev mode (no download at dev startup)
// - A build that cannot self-host FAILS by default (`onFetchError`): it never
//   silently ships HTML that sends every visitor to Google
// - Injects preconnect/preload hints into the HTML
// - Sets font-display: swap to prevent FOIT (Flash of Invisible Text)
// - Generates optimized @font-face declarations
// - Size-adjusted fallback fonts to reduce CLS

export interface FontConfig {
  /**
   * Google Fonts families.
   *
   * Accepts both string shorthand and structured objects:
   * - String: "Inter:wght@400;500;700" or "Inter:wght@100..900"
   * - Object: { family: "Inter", weights: [400, 500, 700] }
   * - Variable: { family: "Inter", variable: true, weightRange: [100, 900] }
   */
  google?: GoogleFontInput[]
  /** Local font files. */
  local?: LocalFont[]
  /** Default font-display strategy. Default: "swap" */
  display?: FontDisplay
  /** Preload critical fonts. Default: true */
  preload?: boolean
  /**
   * Self-host Google Fonts at build time. The download is retried
   * (`FONT_FETCH_ATTEMPTS` attempts with backoff) inside one shared 60s
   * deadline; what happens when it still fails is `onFetchError`.
   * Default: true
   */
  selfHost?: boolean
  /**
   * What a build does when self-hosting Google Fonts fails after its retries.
   *
   * - `'error'` (default): fail the build with a `[Pyreon]` error that says
   *   how to fix it. Self-hosting is the point of this plugin: a build that
   *   cannot self-host must not quietly ship HTML that makes every visitor's
   *   browser fetch fonts from Google (their IP address goes to a third
   *   party, which a 2022 German court ruling held to breach the GDPR
   *   without consent; a CSP that does not list Google's hosts blocks it
   *   anyway).
   * - `'fallback'`: warn and link the fonts.googleapis.com CDN stylesheet
   *   instead. The build succeeds, but the site makes cross-origin font
   *   requests and the swap can shift layout. It was the default up to 0.55; opt in
   *   only if a third-party font request is acceptable for your users.
   *
   * Build only — `zero dev` never downloads and always links the CDN (see
   * the plugin docs). No effect with `selfHost: false`, which links the CDN
   * on purpose.
   */
  onFetchError?: 'fallback' | 'error'
  /**
   * Restrict self-hosted Google Font subsets to this allowlist, e.g.
   * `['latin', 'latin-ext']`. Google's css2 API returns EVERY subset a
   * family supports (latin, latin-ext, cyrillic, cyrillic-ext, greek,
   * vietnamese, …) — each a separate `@font-face` with its own
   * `unicode-range` — and it IGNORES a `&subset=` URL param, so the only
   * way to drop the unused ones is to filter the returned CSS by the
   * per-subset comment labels Google emits before each block (which this
   * does).
   *
   * Self-host only — no effect with `selfHost: false` or in dev. The
   * browser already skips unrequested subsets at runtime via
   * `unicode-range`, so this changes NOTHING visible; it only trims the
   * emitted `woff2` files (build output / deploy size), not runtime
   * behavior.
   *
   * Default: `undefined` keeps ALL subsets (no behavior change). An
   * empty array, or an allowlist that matches no subset, also keeps all
   * subsets — a smaller-but-correct build always beats a fontless one.
   */
  subsets?: string[]
  /** Fallback font metrics for reducing CLS. */
  fallbacks?: Record<string, FallbackMetrics>
  /**
   * Auto-compute size-adjusted fallback fonts to ELIMINATE the layout
   * shift (CLS) that happens when a Google Font swaps in over a system
   * font with different metrics — the Next.js `next/font` technique.
   *
   * For each Google family, the build unpacks the actual downloaded
   * `woff2` (ground-truth metrics; CDN mode falls back to capsize's
   * precomputed table) and emits a paired `@font-face` for
   * `"<Family> Fallback"` whose `size-adjust` + `ascent/descent/line-gap-
   * override` make the system fallback's box MATCH the web font — so the
   * swap moves nothing.
   *
   * To make the fallback actually reach the rendered text, the build also
   * emits a CSS variable per family: `--pyreon-font-<slug>` (e.g.
   * `--pyreon-font-ubuntu: Ubuntu, "Ubuntu Fallback", Arial`). This ONE
   * variable is the single integration point for BOTH ways a Pyreon app
   * consumes a font:
   *
   *   • plain CSS — `body { font-family: var(--pyreon-font-ubuntu) }`
   *     (or let `{ applyTo }` write it for you, below)
   *   • the @pyreon/ui-system theme — set your theme's font to the same
   *     var: `fontFamily: { base: 'var(--pyreon-font-ubuntu)' }`. styler
   *     passes `var()` through verbatim, so it reaches every rocketstyle
   *     component.
   *
   * Pass `true` (default) for metrics + the var. Pass `false` to opt out.
   * Pass an object to ALSO auto-bind the stack to a selector (zero-touch
   * for the plain-CSS path) — see `FallbackAdjustOptions.applyTo`. A
   * manual `fallbacks` entry for a family takes precedence (auto skips
   * it); fonts whose metrics can't be resolved are skipped with a dev
   * warning, never a build failure.
   */
  fallbackAdjust?: boolean | FallbackAdjustOptions
}

/** Download attempts for Google Fonts self-hosting (CSS + every font file). */
const FONT_FETCH_ATTEMPTS = 4
// Retry waits: `font-fetch-state.ts` (1 s, 3 s, 9 s).

function waitOrAbort(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason)
      return
    }
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * Run `attempt` up to `FONT_FETCH_ATTEMPTS` times. Each attempt gets its own
 * signal (tied to `deadline`) and that signal is aborted when the attempt
 * fails, so an unfinished error body never outlives it. The shared deadline
 * is never retried: once it fires, the error is final.
 */
async function withFontFetchRetries<T>(
  deadline: AbortSignal,
  attempt: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  let lastError: unknown
  for (let i = 0; i < FONT_FETCH_ATTEMPTS; i++) {
    if (i > 0) await waitOrAbort(fontFetchBackoffMs()[i - 1] ?? 0, deadline)
    const controller = new AbortController()
    const signal = AbortSignal.any([deadline, controller.signal])
    try {
      return await attempt(signal)
    } catch (err) {
      lastError = err
      controller.abort(err)
      if (deadline.aborted) throw deadline.reason
    }
  }
  throw lastError
}

/** Object form of {@link FontConfig.fallbackAdjust} — turns auto-fallback ON and adds wiring. */
export interface FallbackAdjustOptions {
  /**
   * Auto-bind the computed font stack to a CSS selector, so the plain-CSS
   * path is truly zero-touch — you don't add `var(--pyreon-font-…)` to
   * your own CSS at all. The build emits, for the FIRST configured Google
   * family (the primary):
   *
   *   <selector> { font-family: var(--pyreon-font-<primary-slug>); }
   *
   * `true` → `'body'` (the common case). A string is used verbatim as the
   * selector (`':root'`, `'html'`, `'.app'`, …). `false`/omitted → no
   * binding (var-only; you wire it yourself).
   *
   * **Opt-in by design.** Auto-writing a global `font-family` is
   * opinionated — it overrides whatever the page would otherwise inherit,
   * and "which font is primary" is ambiguous with multiple families — so
   * it's off unless you ask. If you opt in, DON'T also set the same
   * selector's `font-family` in your own CSS (it would fight this rule on
   * cascade source-order).
   *
   * **Scope.** This covers content that INHERITS `font-family` (the body
   * and anything that doesn't set its own). `@pyreon/ui-system` /
   * rocketstyle components set their font from the THEME, not the cascade
   * — for those, point your theme's font at the same var instead:
   * `fontFamily: { base: 'var(--pyreon-font-<slug>)' }`. The two are
   * complementary; a fully-themed app typically does both.
   */
  applyTo?: string | boolean
}

/** Static Google Font config. */
export interface GoogleFontStatic {
  family: string
  weights: number[]
  italic?: boolean
  variable?: false
}

/** Variable Google Font config. */
export interface GoogleFontVariable {
  family: string
  /** Weight range as [min, max] tuple. e.g. [100, 900] */
  weightRange: [number, number]
  italic?: boolean
  variable: true
}

/** Google font input: structured object or string shorthand. */
export type GoogleFontInput = GoogleFontStatic | GoogleFontVariable | string

export interface LocalFont {
  family: string
  src: string
  /** Single weight (400) or variable range ("100 900"). */
  weight?: number | `${number} ${number}`
  style?: 'normal' | 'italic'
  display?: FontDisplay
}

export type FontDisplay = 'auto' | 'block' | 'swap' | 'fallback' | 'optional'

/** Metrics for generating size-adjusted fallback fonts to reduce CLS. */
export interface FallbackMetrics {
  /** The fallback font to adjust. e.g. "Arial", "Georgia" */
  fallback: string
  /** Size adjustment factor. e.g. 1.05 */
  sizeAdjust?: number
  /** Ascent override percentage. e.g. 90 */
  ascentOverride?: number
  /** Descent override percentage. e.g. 22 */
  descentOverride?: number
  /** Line gap override percentage. e.g. 0 */
  lineGapOverride?: number
}

interface ResolvedFontBase {
  family: string
  italic: boolean
}

interface StaticFont extends ResolvedFontBase {
  variable: false
  weights: number[]
}

interface VariableFont extends ResolvedFontBase {
  variable: true
  weightRange: [number, number]
}

type ResolvedFont = StaticFont | VariableFont

/**
 * Normalize a GoogleFontInput (string or object) into a ResolvedFont.
 */
export function resolveGoogleFont(input: GoogleFontInput): ResolvedFont {
  if (typeof input === 'string') {
    return parseGoogleFamily(input)
  }

  if (input.variable) {
    return {
      family: input.family,
      italic: input.italic ?? false,
      variable: true,
      weightRange: input.weightRange,
    }
  }

  return {
    family: input.family,
    italic: input.italic ?? false,
    variable: false,
    weights: input.weights,
  }
}

/**
 * Parse Google Fonts family string shorthand.
 *
 * Static weights: "Inter:wght@400;500;700"
 * Variable range:  "Inter:wght@100..900"
 * Variable with italic: "Inter:ital,wght@100..900"
 */
export function parseGoogleFamily(input: string): ResolvedFont {
  const parts = input.split(':')
  const family = (parts[0] ?? '').trim()
  const spec = parts[1]
  let italic = false

  if (spec) {
    italic = spec.includes('ital')

    // Variable font range syntax: wght@100..900
    const rangeMatch = spec.match(/wght@(\d+)\.\.(\d+)/)
    if (rangeMatch && rangeMatch[1] && rangeMatch[2]) {
      return {
        family,
        italic,
        variable: true,
        weightRange: [Number(rangeMatch[1]), Number(rangeMatch[2])],
      }
    }

    // Static weights — two formats:
    // Simple:  "wght@400;500;700"
    // Tuples:  "ital,wght@0,300;0,500;1,300;1,500" (ital_flag,weight pairs)
    const afterAt = spec.split('@')[1]
    if (afterAt) {
      const entries = afterAt.split(';').filter(Boolean)
      const weights = new Set<number>()

      for (const entry of entries) {
        if (entry.includes(',')) {
          // Tuple format: "0,300" or "1,500" — last value is the weight
          const tuple = entry.split(',')
          const weight = Number(tuple[tuple.length - 1])
          if (weight > 0) weights.add(weight)
          // Detect italic from tuple: "1,xxx" means italic
          if (tuple[0] === '1') italic = true
        } else if (entry.includes('..')) {
          // Variable range already handled above — skip
        } else {
          // Simple weight: "400"
          const weight = Number(entry)
          if (weight > 0) weights.add(weight)
        }
      }

      if (weights.size > 0) {
        return {
          family,
          italic,
          variable: false,
          weights: [...weights].sort((a, b) => a - b),
        }
      }
    }
  }

  return { family, italic, variable: false, weights: [400] }
}

/**
 * Generate a Google Fonts CSS URL.
 */
export function googleFontsUrl(families: ResolvedFont[], display: FontDisplay = 'swap'): string {
  const params = families
    .map((f) => {
      const axes = f.italic ? 'ital,wght' : 'wght'
      const name = f.family.replace(/ /g, '+')

      if (f.variable) {
        const range = `${f.weightRange[0]}..${f.weightRange[1]}`
        const value = f.italic ? `0,${range};1,${range}` : range
        return `family=${name}:${axes}@${value}`
      }

      const values = f.weights.map((w) => (f.italic ? `0,${w};1,${w}` : String(w))).join(';')

      return `family=${name}:${axes}@${values}`
    })
    .join('&')

  return `https://fonts.googleapis.com/css2?${params}&display=${display}`
}

/**
 * Generate @font-face CSS for local fonts.
 */
function localFontFaces(fonts: LocalFont[], display: FontDisplay): string {
  return fonts
    .map(
      (f) => `@font-face {
  font-family: "${f.family}";
  src: url("${f.src}");
  font-weight: ${f.weight ?? '400'};
  font-style: ${f.style ?? 'normal'};
  font-display: ${f.display ?? display};
}`,
    )
    .join('\n\n')
}

/**
 * Generate size-adjusted fallback @font-face declarations to reduce CLS.
 */
function fallbackFontFaces(fallbacks: Record<string, FallbackMetrics>): string {
  return Object.entries(fallbacks)
    .map(([family, metrics]) => {
      const overrides: string[] = []
      if (metrics.sizeAdjust != null) overrides.push(`  size-adjust: ${metrics.sizeAdjust * 100}%;`)
      if (metrics.ascentOverride != null)
        overrides.push(`  ascent-override: ${metrics.ascentOverride}%;`)
      if (metrics.descentOverride != null)
        overrides.push(`  descent-override: ${metrics.descentOverride}%;`)
      if (metrics.lineGapOverride != null)
        overrides.push(`  line-gap-override: ${metrics.lineGapOverride}%;`)

      return `@font-face {
  font-family: "${family} Fallback";
  src: local("${metrics.fallback}");
${overrides.join('\n')}
}`
    })
    .join('\n\n')
}

/**
 * Generate preload link tags for critical font files.
 */
function preloadTags(fonts: LocalFont[]): string {
  return fonts
    .map((f) => {
      const ext = f.src.split('.').pop()
      const type =
        ext === 'woff2'
          ? 'font/woff2'
          : ext === 'woff'
            ? 'font/woff'
            : ext === 'ttf'
              ? 'font/ttf'
              : 'font/otf'

      return `<link rel="preload" href="${f.src}" as="font" type="${type}" crossorigin>`
    })
    .join('\n')
}

/**
 * Download Google Fonts CSS with woff2 user agent.
 */
async function downloadGoogleFontsCSS(url: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(url, {
    signal,
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    },
  })
  if (!response.ok) {
    throw new Error(`[Pyreon] Failed to fetch Google Fonts CSS: ${response.status}`)
  }
  // A captive portal or corporate proxy answers 200 with an HTML page; an
  // outage can answer 200 with nothing. Neither is a stylesheet.
  const type = response.headers.get('content-type') ?? ''
  if (!/^text\/css\b/i.test(type)) {
    throw new Error(`[Pyreon] Google Fonts CSS came back as ${type || 'no content type'}, not text/css`)
  }

  return response.text()
}

/**
 * Download a font file.
 */
async function downloadFontFile(url: string, signal: AbortSignal): Promise<Buffer> {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`[Pyreon] Failed to download font: ${url}`)
  const arrayBuffer = await response.arrayBuffer()
  if (arrayBuffer.byteLength === 0) throw new Error(`[Pyreon] Downloaded font is empty: ${url}`)

  return Buffer.from(arrayBuffer)
}

/**
 * Extract font file URLs from Google Fonts CSS.
 */
function extractFontUrls(css: string): string[] {
  const urls: string[] = []
  const regex = /url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g
  for (const match of css.matchAll(regex)) {
    if (match[1]) urls.push(match[1])
  }

  return urls
}

/**
 * Filter a Google Fonts css2 response down to an allowlist of subsets.
 *
 * css2 emits each subset as a comment label (`latin`, `cyrillic`, …)
 * immediately followed by its `@font-face` block, which carries that
 * subset's own `unicode-range` and its own gstatic `woff2` URL. css2
 * IGNORES a `&subset=` URL param, so post-filtering the returned CSS by
 * these labels is the only way to drop unwanted subsets before they're
 * downloaded + self-hosted.
 *
 * Fail-safe by design — returns the ORIGINAL css unchanged when either
 * (a) it has no recognizable labeled blocks (format drift / a future
 * css2 shape), or (b) the allowlist matches no subset (e.g. a typo).
 * A smaller-but-correct build always beats a fontless one.
 *
 * @example
 * filterCssBySubsets(css, ['latin', 'latin-ext'])
 */
export function filterCssBySubsets(css: string, allowed: string[]): string {
  const allow = new Set(allowed)
  if (allow.size === 0) return css

  const blocks = splitSubsetBlocks(css)
  if (blocks.length === 0) return css

  const kept = blocks.filter((b) => allow.has(b.subset)).map((b) => b.text)
  if (kept.length === 0) return css

  return `${kept.join('').trimEnd()}\n`
}

/**
 * Split a css2 response into its per-subset blocks, in order — each block is
 * led by a comment label (`latin`, `cyrillic`, …) and runs to the next label
 * (or EOF).
 *
 * Deliberately a label-INDEX scan, NOT a single lazy-body-plus-look-ahead
 * regex: that form is flagged as polynomial (ReDoS) by static analysis on
 * adversarial input with many repeated comment delimiters, and the fetched
 * CSS is untrusted. The comment-anchored label match is linear (each
 * delimiter is visited once) and slicing between consecutive label offsets
 * is linear in the input — so the whole pass is O(n) with no backtracking.
 */
function splitSubsetBlocks(css: string): Array<{ subset: string; text: string }> {
  const labelRe = /\/\*\s*([\w-]+)\s*\*\//g
  const marks: Array<{ subset: string; start: number }> = []
  for (const m of css.matchAll(labelRe)) {
    marks.push({ subset: m[1] ?? '', start: m.index ?? 0 })
  }

  return marks.map((mk, i) => ({
    subset: mk.subset,
    text: css.slice(mk.start, marks[i + 1]?.start ?? css.length),
  }))
}

/**
 * Prefix the root-relative self-hosted font URLs (`/assets/fonts/…`) in a CSS
 * string or a single href with Vite's resolved `base`. Without it a subpath
 * deploy (`base: '/docs/'`) requested every font from the host root and 404'd.
 * This is the ASSET base (Vite's resolved base): a path, `./` or a CDN URL.
 * Pure; a `/` base leaves the text unchanged.
 */
export function withFontBase(text: string, base: string): string {
  if (!base || base === '/') return text
  // `./` (a SPA's relative base) keeps the URL relative to its one index.html.
  const prefix = base.endsWith('/') ? base : `${base}/`
  return text.replaceAll(`/${FONTS_SUB_DIR}/`, `${prefix}${FONTS_SUB_DIR}/`)
}

/**
 * Choose the local font URLs to `<link rel=preload>`, preferring the
 * primary subset (the first configured `subsets` entry, else `latin`).
 *
 * Google returns subsets in a fixed order with `cyrillic-ext` FIRST, so the
 * old `slice(0, familyCount)` preloaded the cyrillic-ext file — i.e. it
 * eagerly fetched a subset the page never renders AND failed to preload the
 * latin font that it does. This picks the primary-subset file(s) instead,
 * capped at `limit` to preserve the original preload budget, and falls back
 * to the first `limit` files when no block matches (never preloads nothing).
 *
 * Operates on the rewritten self-hosted CSS (local `/assets/fonts/…` URLs),
 * so it composes with `subsets` filtering for free.
 */
export function pickPreloadHrefs(css: string, primarySubset: string, limit: number): string[] {
  if (limit <= 0) return []
  const hrefOf = (text: string): string | undefined => text.match(/url\((\/[^)]+)\)/)?.[1]
  const familyOf = (text: string): string => text.match(/font-family:\s*['"]?([^'";]+)/)?.[1]?.trim() ?? ''
  const blocks = splitSubsetBlocks(css)
  const primary = blocks.filter((b) => b.subset === primarySubset)
  const chosen = primary.some((b) => hrefOf(b.text) !== undefined) ? primary : blocks
  // One file per FAMILY. A variable font serves every weight from one file,
  // so css2 repeats the same URL for 400, 500 and 600: taking the first
  // `limit` blocks preloaded one family's file twice and never reached the
  // next family (the display font swapped in late and its headings re-wrapped).
  const seenFamily = new Set<string>()
  const seenHref = new Set<string>()
  const out: string[] = []
  for (const b of chosen) {
    const href = hrefOf(b.text)
    const family = familyOf(b.text)
    if (href === undefined || seenHref.has(href) || seenFamily.has(family)) continue
    seenFamily.add(family)
    seenHref.add(href)
    out.push(href)
    if (out.length === limit) break
  }

  return out
}

/**
 * Cache key for a self-host request. The subset allowlist is folded into the
 * identity so two configs that differ ONLY in `subsets` cannot collide on a
 * stale `node_modules/.cache/zero-fonts` entry (filtering happens AFTER the
 * download, so a `cssUrl`-only key would serve wrong-subset output on a warm
 * rebuild).
 */
export function fontCacheKey(cssUrl: string, allowedSubsets?: string[]): string {
  // `v2`: entries written before content-addressed file names (see
  // `selfHostedFontName`) can carry colliding `font` names — never reuse them.
  return Buffer.from(`v2|${cssUrl}|subsets=${allowedSubsets?.join(',') ?? ''}`).toString('base64url')
}

/** Where self-hosted Google Fonts files are emitted, relative to the output dir. */
const FONTS_SUB_DIR = 'assets/fonts'
const FONT_EXTENSIONS = new Set(['woff2', 'woff', 'ttf', 'otf'])

/**
 * The file name a downloaded font is self-hosted under.
 *
 * A normal gstatic URL ends in a unique, versioned `<id>.woff2`, kept as is.
 * But Google also serves dynamically subset files at
 * `https://fonts.gstatic.com/l/font?kit=…`, whose last segment is just
 * `font`: every such file used to land on ONE name (overwriting each other)
 * with NO extension, and a static host that maps an extensionless path to a
 * route answered `/assets/fonts/font` with a 404 — seen in CI, where the docs
 * build's charts page failed its no-console-error check. Those get a content
 * hash (unique per file, stable across builds) plus the extension read from
 * the font's own magic bytes.
 */
export function selfHostedFontName(url: string, content: Uint8Array): string {
  const path = url.split('?')[0] ?? url
  const base = path.slice(path.lastIndexOf('/') + 1)
  const dot = base.lastIndexOf('.')
  if (dot > 0 && FONT_EXTENSIONS.has(base.slice(dot + 1).toLowerCase())) return base
  const hash = createHash('sha256').update(content).digest('hex').slice(0, 16)

  return `${hash}.${sniffFontExtension(content)}`
}

function sniffFontExtension(b: Uint8Array): string {
  const tag = String.fromCharCode(b[0] ?? 0, b[1] ?? 0, b[2] ?? 0, b[3] ?? 0)
  if (tag === 'wOF2') return 'woff2'
  if (tag === 'wOFF') return 'woff'
  if (tag === 'OTTO') return 'otf'
  if (tag === '\x00\x01\x00\x00' || tag === 'true') return 'ttf'
  // The CSS is requested with a woff2-capable User-Agent.
  return 'woff2'
}

/**
 * Where downloaded fonts are cached: `PYREON_FONT_CACHE_DIR` (absolute, or
 * relative to the working directory) when set, so CI and several app roots
 * can share one cache that a fresh `bun install` does not wipe; otherwise
 * `<root>/node_modules/.cache/zero-fonts`.
 */
function fontCacheDir(root: string): string {
  const fromEnv = process.env.PYREON_FONT_CACHE_DIR
  return fromEnv ? resolvePath(fromEnv) : join(root, 'node_modules', '.cache', 'zero-fonts')
}

const GOOGLE_FONT_HOSTS: ReadonlySet<string> = new Set(['fonts.googleapis.com', 'fonts.gstatic.com'])

/**
 * Whether any absolute or protocol-relative URL in `css` points at a Google
 * Fonts host. Each URL is parsed and its HOST compared exactly: a substring
 * test would also match `fonts.gstatic.com.example.org` or a path that merely
 * contains the name.
 */
function referencesGoogleHost(css: string): boolean {
  for (const match of css.matchAll(/(?:https?:)?\/\/[^\s'"()<>]+/gi)) {
    const raw = match[0].startsWith('//') ? `https:${match[0]}` : match[0]

    let host: string
    try {
      host = new URL(raw).hostname.toLowerCase()
    } catch {
      continue
    }

    if (GOOGLE_FONT_HOSTS.has(host)) return true
  }

  return false
}

/**
 * Why a self-hosting result is unusable, or `null` when it is good: it must
 * carry an `@font-face`, at least one downloaded font file, and no URL that
 * still points at a Google host.
 */
function selfHostedProblem(css: string, fontFiles: ReadonlyArray<{ content: Uint8Array }>): string | null {
  if (!/@font-face\b/.test(css)) return 'the CSS has no @font-face rule'
  if (fontFiles.length === 0) return 'no font file URL was found in the CSS'
  if (fontFiles.some((f) => f.content.byteLength === 0)) return 'a font file is empty'
  if (referencesGoogleHost(css)) return 'the CSS still references a Google host'

  return null
}

/** `onFetchError` from `PYREON_FONT_FETCH_ERROR`, below an explicit config value. */
function fetchErrorFromEnv(): 'fallback' | 'error' | undefined {
  const raw = process.env.PYREON_FONT_FETCH_ERROR
  if (raw === undefined || raw === '') return undefined
  if (raw === 'fallback' || raw === 'error') return raw
  throw new Error(
    `[Pyreon] fontPlugin: PYREON_FONT_FETCH_ERROR must be 'fallback' or 'error', got ${JSON.stringify(raw)}.`,
  )
}

/**
 * Self-host Google Fonts: download CSS + font files, rewrite URLs to local paths.
 *
 * `allowedSubsets` (optional) narrows the emitted `@font-face` blocks —
 * and therefore the downloaded `woff2` files — to that subset allowlist
 * before extracting URLs, so one filter governs downloads, emitted
 * assets, and the inlined CSS at once.
 */
async function selfHostFonts(
  cssUrl: string,
  fontsSubDir: string,
  root: string,
  signal: AbortSignal,
  allowedSubsets?: string[],
): Promise<{
  css: string
  fontFiles: Array<{ name: string; content: Buffer }>
}> {
  // Cache fonts between builds to avoid re-downloading (~6s penalty).
  const cacheDir = fontCacheDir(root)
  const cachePath = join(cacheDir, `${fontCacheKey(cssUrl, allowedSubsets)}.json`)

  try {
    const cached = JSON.parse(await readFile(cachePath, 'utf-8'))
    const fontFiles = Array.isArray(cached.fontFiles)
      ? cached.fontFiles.map((f: { name: string; content: string }) => ({
          name: f.name,
          content: Buffer.from(f.content, 'base64'),
        }))
      : []
    if (typeof cached.css === 'string' && selfHostedProblem(cached.css, fontFiles) === null) {
      return { css: cached.css, fontFiles }
    }
    // A poisoned entry (an earlier build cached a block page or an empty
    // download): drop it and download again.
    await rm(cachePath, { force: true })
  } catch {
    // No cache — download fresh
  }

  const rawCss = await downloadGoogleFontsCSS(cssUrl, signal)
  // Filter BEFORE extracting URLs: dropped subset blocks never get
  // downloaded, never get emitted, and never appear in the inlined CSS.
  const css =
    allowedSubsets && allowedSubsets.length > 0
      ? filterCssBySubsets(rawCss, allowedSubsets)
      : rawCss
  const fontUrls = extractFontUrls(css)
  const fontFiles: Array<{ name: string; content: Buffer }> = []

  let rewrittenCss = css

  // A variable font's ONE file serves several weights, so the same URL
  // appears in several @font-face blocks: download it once, rewrite every
  // occurrence (a string `replace` rewrites only the first).
  for (const url of new Set(fontUrls)) {
    const content = await downloadFontFile(url, signal)
    const fileName = selfHostedFontName(url, content)

    fontFiles.push({ name: fileName, content })
    rewrittenCss = rewrittenCss.replaceAll(url, `/${fontsSubDir}/${fileName}`)
  }

  // Not self-hosted after all (no @font-face, nothing downloaded, a Google
  // URL left in the CSS): a failure like a network error, never cached.
  const problem = selfHostedProblem(rewrittenCss, fontFiles)
  if (problem !== null) throw new Error(`[Pyreon] Google Fonts download is unusable: ${problem}`)

  // Write cache
  try {
    await mkdir(cacheDir, { recursive: true })
    await writeFile(cachePath, JSON.stringify({
      css: rewrittenCss,
      fontFiles: fontFiles.map((f) => ({ name: f.name, content: f.content.toString('base64') })),
    }))
  } catch {
    // Cache write failure is non-fatal
  }

  return { css: rewrittenCss, fontFiles }
}

/**
 * Self-hosting failed after its retries: fail the build (`'error'`) or warn and
 * keep the CDN link (`'fallback'`).
 */
function onSelfHostFailure(cause: unknown, mode: 'fallback' | 'error'): void {
  const reason = cause instanceof Error ? cause.message : String(cause)
  if (mode === 'error') {
    throw new Error(
      `[Pyreon] fontPlugin: self-hosting Google Fonts failed after ${FONT_FETCH_ATTEMPTS} attempts (${reason}). ` +
        'The build stops instead of shipping HTML that loads the fonts from fonts.googleapis.com, which would send ' +
        "every visitor's IP address to Google. The options below go in `zero({ font: { ... } })` in vite.config.ts, " +
        'or directly in `fontPlugin({ ... })` if you use the plugin on its own. Fix it one of these ways:\n' +
        '  1. Build again with network access to fonts.googleapis.com and fonts.gstatic.com. A successful download is ' +
        'cached in node_modules/.cache/zero-fonts, which a fresh install, a new CI runner or a new Docker layer does ' +
        'not keep: set PYREON_FONT_CACHE_DIR to a directory your CI caches (or bake into the image) to reuse it offline.\n' +
        '  2. Vendor the font files: put the .woff2 files in public/fonts/ and replace `google` with ' +
        "`local: [{ family: 'Inter', src: '/fonts/inter-400.woff2', weight: 400 }]` (one entry per file). No network needed.\n" +
        "  3. Accept the Google CDN explicitly: `onFetchError: 'fallback'` (link the CDN only when the download fails), " +
        "`selfHost: false` (always), or PYREON_FONT_FETCH_ERROR=fallback in the build environment (an explicit " +
        '`onFetchError` in the config wins over it).',
      { cause },
    )
  }
  // Explicit opt-in (`onFetchError: 'fallback'` or PYREON_FONT_FETCH_ERROR):
  // keep the CDN link so the build survives a network blip. Still say so
  // LOUDLY: two cross-origin connections, Google's short-cached CSS and
  // visitors' IPs sent to Google are a perf + privacy change the developer
  // must be able to see.
  // oxlint-disable-next-line no-console
  console.warn(
    `[Pyreon] fontPlugin: self-hosting Google Fonts FAILED after ${FONT_FETCH_ATTEMPTS} attempts — falling back to the fonts.googleapis.com CDN <link> (onFetchError: 'fallback').\n` +
      '  The built site will make cross-origin font requests (slower first paint, IP shared with Google).\n' +
      `  Cause: ${reason}\n` +
      '  Fix: check network access from the build machine (set PYREON_FONT_CACHE_DIR to a cached directory to reuse downloads),\n' +
      '  vendor the fonts as `local` fonts, or remove the fallback opt-in to fail the build instead.',
  )
}

/**
 * Zero font optimization Vite plugin.
 *
 * Dev mode: injects Google Fonts CDN link for fast startup.
 * Build mode: downloads and self-hosts fonts for maximum performance + privacy;
 * a build that cannot self-host fails unless `onFetchError: 'fallback'`.
 *
 * @example
 * import { fontPlugin } from "@pyreon/zero/font"
 *
 * export default {
 *   plugins: [
 *     pyreon(),
 *     zero(),
 *     fontPlugin({
 *       google: ["Inter:wght@400;500;600;700", "JetBrains Mono:wght@400"],
 *       fallbacks: {
 *         "Inter": { fallback: "Arial", sizeAdjust: 1.07, ascentOverride: 90 },
 *       },
 *     }),
 *   ],
 * }
 */
export function fontPlugin(config: FontConfig = {}): Plugin {
  const display = config.display ?? 'swap'
  const shouldPreload = config.preload !== false
  const shouldSelfHost = config.selfHost !== false
  const shouldAdjust = config.fallbackAdjust !== false
  // Opt-in zero-touch binding: `fallbackAdjust: { applyTo: 'body' | … }`
  // emits `<selector> { font-family: var(--pyreon-font-<primary>) }`.
  const applyToSelector = resolveApplyToSelector(config.fallbackAdjust)
  const googleFamilies = (config.google ?? []).map(resolveGoogleFont)

  let isBuild = false
  let root = ''
  // Vite's resolved base (CLI `--base`, vite.config, or `zero({ base })`).
  // Self-hosted font URLs stay root-relative in the download cache and get the
  // base from `withFontBase` when they are written into the HTML.
  let base = '/'
  let selfHostedCSS = ''
  let selfHostedFontFiles: Array<{ name: string; content: Buffer }> = []
  let autoFallbacks: AutoFallback[] = []
  // Set ONLY when self-hosting failed and the app opted in to the CDN
  // (`onFetchError: 'fallback'`). Together with `selfHost: false` and dev, the
  // only states in which Google URLs may reach the HTML (#4993).
  let usedCdnFallback = false
  let onFetchError: 'fallback' | 'error' = 'error'

  return {
    name: 'pyreon-zero-fonts',

    configResolved(resolvedConfig) {
      isBuild = resolvedConfig.command === 'build'
      root = resolvedConfig.root
      base = resolvedConfig.base
      // Explicit config > PYREON_FONT_FETCH_ERROR (CI / air-gapped builders) > 'error'.
      onFetchError = config.onFetchError ?? fetchErrorFromEnv() ?? 'error'
    },

    async buildStart() {
      if (isBuild && shouldSelfHost && googleFamilies.length > 0) {
        const cssUrl = googleFontsUrl(googleFamilies, display)
        // One deadline for CSS + every font body, rather than a fresh budget
        // per file. Abort the actual requests so a stalled download cannot
        // keep CI alive after the documented CDN fallback should have run.
        const controller = new AbortController()
        const timeoutError = new Error(
          '[Pyreon] Google Fonts self-hosting exceeded its 60s download budget',
        )
        const deadline = setTimeout(() => controller.abort(timeoutError), 60_000)
        try {
          const result = await withFontFetchRetries(controller.signal, (signal) =>
            selfHostFonts(cssUrl, FONTS_SUB_DIR, root, signal, config.subsets),
          )
          selfHostedCSS = result.css
          selfHostedFontFiles = result.fontFiles
        } catch (err) {
          const cause = controller.signal.reason === timeoutError ? timeoutError : err
          // An HTTP error can arrive before an unfinished error body. Abort
          // that body too, before clearing the deadline and using the CDN.
          controller.abort(cause)
          onSelfHostFailure(cause, onFetchError)
          usedCdnFallback = true
        } finally {
          clearTimeout(deadline)
        }
      }

      // Auto size-adjusted fallbacks (CLS elimination). Runs for builds
      // even when selfHost is off (CDN mode → capsize precomputed metrics);
      // when selfHost ran, uses the GROUND-TRUTH downloaded woff2 bytes.
      // A manual `fallbacks` entry for a family wins (auto skips it). Never
      // throws — a metric-resolution miss is a dev warning, not a build break.
      if (isBuild && shouldAdjust && googleFamilies.length > 0) {
        try {
          autoFallbacks = await computeAutoFallbacks({
            families: googleFamilies.map((f) => f.family),
            fontBuffers: selfHostedFontFiles.map((f) => new Uint8Array(f.content)),
            skipFamilies: new Set(
              Object.keys(config.fallbacks ?? {}).map((k) => k.trim().toLowerCase()),
            ),
            warn: (m) => console.warn(m),
          })
        } catch {
          // Defensive: auto-fallback must never break a build.
          autoFallbacks = []
        }
      }
    },

    generateBundle() {
      // Emit self-hosted font files as assets
      for (const file of selfHostedFontFiles) {
        this.emitFile({
          type: 'asset',
          fileName: `${FONTS_SUB_DIR}/${file.name}`,
          source: file.content,
        })
      }
    },

    transformIndexHtml(html) {
      const tags: string[] = []

      collectGoogleFontTags(tags, {
        isBuild,
        cdnAllowed: !isBuild || !shouldSelfHost || usedCdnFallback,
        selfHostedCSS,
        shouldPreload,
        googleFamilies,
        display,
        subsets: config.subsets,
        base,
      })
      collectLocalFontTags(tags, config, shouldPreload, display, base)
      collectAutoFallbackTags(tags, autoFallbacks, applyToSelector)

      if (tags.length === 0) return html

      return html.replace('</head>', `${tags.join('\n')}\n</head>`)
    },
  }
}

function collectGoogleFontTags(
  tags: string[],
  opts: {
    isBuild: boolean
    cdnAllowed: boolean
    selfHostedCSS: string
    shouldPreload: boolean
    googleFamilies: ResolvedFont[]
    display: FontDisplay
    subsets?: string[] | undefined
    base: string
  },
) {
  if (opts.isBuild && opts.selfHostedCSS) {
    tags.push(`<style>${withFontBase(opts.selfHostedCSS, opts.base)}</style>`)
    if (opts.shouldPreload) {
      // Preload the PRIMARY subset's file(s) — `latin` by default, or the
      // first configured subset — never the cyrillic-ext file css2 happens
      // to return first. Budget preserved at one file per family.
      const primary = opts.subsets?.[0] ?? 'latin'
      for (const rootHref of pickPreloadHrefs(opts.selfHostedCSS, primary, opts.googleFamilies.length)) {
        const href = withFontBase(rootHref, opts.base)
        const ext = href.split('.').pop()
        const type = ext === 'woff2' ? 'font/woff2' : 'font/woff'
        tags.push(`<link rel="preload" href="${href}" as="font" type="${type}" crossorigin>`)
      }
    }
  } else if (opts.googleFamilies.length > 0) {
    // Google URLs only by choice (dev, `selfHost: false`, the explicit
    // fallback), never because self-hosting produced nothing.
    if (!opts.cdnAllowed) {
      throw new Error(
        '[Pyreon] fontPlugin: Google Fonts were not self-hosted and no CDN fallback was chosen; refusing to link fonts.googleapis.com. ' +
          'This is a bug in fontPlugin (the download step did not run or did not report a failure): please report it.',
      )
    }
    const cssUrl = googleFontsUrl(opts.googleFamilies, opts.display)
    tags.push(`<link rel="preconnect" href="https://fonts.googleapis.com">`)
    tags.push(`<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>`)
    tags.push(`<link rel="stylesheet" href="${cssUrl}">`)
  }
}

/**
 * Auto size-adjusted fallback @font-face blocks + the `--pyreon-font-<slug>`
 * vars that put the fallback INTO the cascade (the load-bearing half — without
 * the var, the @font-face is inert), plus the optional `applyTo` binding that
 * wires the var to a selector so the plain-CSS path is zero-touch.
 */
function collectAutoFallbackTags(
  tags: string[],
  autoFallbacks: Parameters<typeof renderAutoFallbackFaces>[0],
  applyToSelector: Parameters<typeof renderApplyFontFamily>[1],
) {
  if (autoFallbacks.length === 0) return
  const applyRule = renderApplyFontFamily(autoFallbacks, applyToSelector)
  tags.push(
    `<style>${renderAutoFallbackFaces(autoFallbacks)}\n${renderFontFamilyVars(autoFallbacks)}${
      applyRule ? `\n${applyRule}` : ''
    }</style>`,
  )
}

function collectLocalFontTags(
  tags: string[],
  config: FontConfig,
  shouldPreload: boolean,
  display: FontDisplay,
  base: string,
) {
  // Vite puts its base in front of a `public/` path in the HTML and CSS that it reads itself, but not in injected tags.
  const local = config.local?.map((font) => ({ ...font, src: withBase(base, font.src) })) ?? []
  if (shouldPreload && local.length > 0) {
    tags.push(preloadTags(local))
  }
  if (local.length > 0) {
    tags.push(`<style>${localFontFaces(local, display)}</style>`)
  }
  if (config.fallbacks && Object.keys(config.fallbacks).length > 0) {
    tags.push(`<style>${fallbackFontFaces(config.fallbacks)}</style>`)
  }
}

/**
 * Generate CSS variables for font families.
 */
export function fontVariables(families: Record<string, string>): string {
  const vars = Object.entries(families)
    .map(([key, value]) => `  --font-${key}: ${value};`)
    .join('\n')

  return `:root {\n${vars}\n}`
}
