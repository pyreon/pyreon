import { createHighlighter, type Highlighter, isPlainLang, isSpecialLang } from 'shiki'

// ─── Shiki integration ────────────────────────────────────────────────────
//
// One shared `Highlighter` instance per build (Shiki initialization
// loads grammars + theme files — expensive enough that re-creating per
// `.md` file would dominate the build time on a docs-sized site).
//
// Themes default to `github-light` + `github-dark` — proven and well
// tested.
// Custom Pyreon-branded themes can land as a follow-up; the highlighter
// accepts arbitrary theme objects via the `themes` option.
//
// Languages: a curated default set (`DEFAULT_HIGHLIGHT_LANGS`) that the
// user's `highlighter.langs` EXTENDS — a user list never replaces the
// defaults, so adding `'rust'` cannot silently drop `tsx`. A fence that
// names a language outside the loaded set renders as plain text and is
// reported to the caller (`onUnknownLang`) so the build can warn instead
// of shipping uncoloured code without a word (#4257).

/**
 * Themes accepted by Shiki — either a string name (one of the bundled
 * themes shipped with Shiki) or a `ThemeRegistrationAny` object for
 * fully-custom themes. The pyreon docs site (the docs site) uses the
 * latter to register its own brand-matched theme alongside the bundled
 * github-light / github-dark options.
 *
 * `ThemeRegistrationAny` from Shiki is a wide union — using `unknown`
 * here as a forward-compatible type that accepts both strings and
 * theme objects. Shiki's own `createHighlighter` signature accepts
 * `BundledTheme | ThemeInput`.
 */
export type ShikiTheme = string | Record<string, unknown>

export interface HighlighterOptions {
  themes?: { light: ShikiTheme; dark: ShikiTheme }
  /**
   * Extra Shiki languages (bundled grammar ids or aliases) to load ON TOP
   * of `DEFAULT_HIGHLIGHT_LANGS`.
   */
  langs?: string[]
}

/**
 * Languages the shared highlighter always loads. `highlighter.langs` in
 * the content plugin options adds to this list. Shiki aliases of these
 * (`ts`, `js`, `sh`, `zsh`, `md`, `yml`, `kt`, …) resolve automatically;
 * `text` / `txt` / `plaintext` / an empty fence are plain text.
 */
export const DEFAULT_HIGHLIGHT_LANGS: readonly string[] = [
  'typescript',
  'tsx',
  'javascript',
  'jsx',
  'json',
  'jsonc',
  'bash',
  'shell',
  'html',
  'css',
  'scss',
  'markdown',
  'mdx',
  'yaml',
  'toml',
  'diff',
  'swift',
  'kotlin',
  'xml',
  'svelte',
  'vue',
  'nginx',
  'ini',
  'dockerfile',
]

const DEFAULT_THEMES = { light: 'github-light', dark: 'github-dark' }

let _highlighter: Highlighter | null = null
let _initPromise: Promise<Highlighter> | null = null
// Cache key — `JSON.stringify(opts)` of the call that initialised
// `_highlighter`. When the caller changes themes / langs the key
// diverges and the cached instance is disposed and rebuilt. Pre-fix
// (PR-A audit C10) the first call won FOREVER — `theme: 'pyreon-dark'`
// edits in `content.config.ts` were ignored until a full dev-server
// restart.
let _cacheKey: string | null = null

/**
 * Stable, order-independent key for `HighlighterOptions`. We do NOT
 * use `JSON.stringify(opts)` directly because the theme value can be
 * a non-trivially-stringifiable `ThemeRegistrationRaw` object (the
 * brand themes in `docs/src/styles/pyreon-syntax.ts`)
 * carrying nested `settings` arrays whose stringification is large
 * but stable. We DO stringify it — the only risk is throw on a cycle,
 * which Shiki theme shapes don't have — but we sort keys first so
 * the cache key is identical for `{ light: a, dark: b }` and
 * `{ dark: b, light: a }`. Themes referenced by name (`'github-dark'`)
 * stringify to literal strings, which is cheap.
 *
 * @internal exported for testing
 */
export function computeHighlighterCacheKey(opts: HighlighterOptions): string {
  return JSON.stringify(
    { themes: opts.themes ?? null, langs: opts.langs ?? null },
    (_, v) => {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const sorted: Record<string, unknown> = {}
        for (const k of Object.keys(v).sort()) sorted[k] = (v as Record<string, unknown>)[k]
        return sorted
      }
      return v
    },
  )
}

/**
 * Dispose a highlighter that was replaced, but only after the pages that
 * already wait for it: they use it as soon as they get it, and a disposed one
 * throws. So use a highlighter right after `await getHighlighter()`, with no
 * other `await` in between: the disposal runs right behind the waiting pages.
 */
function disposeReplaced(highlighter: Highlighter): void {
  setTimeout(() => highlighter.dispose(), 0)
}

/**
 * Get the shared highlighter, initializing it on first call. Returns a
 * Promise — Shiki's init is async because it loads grammars from the
 * filesystem (or via wasm).
 *
 * Multiple concurrent calls share one init Promise — no duplicate
 * loading. Calls with a DIFFERENT `opts` shape (e.g. swapping themes
 * from `content.config.ts` HMR) dispose the cached instance and
 * rebuild — fixes PR-A audit C10 where the first call's themes were
 * sticky for the process lifetime.
 */
export function getHighlighter(opts: HighlighterOptions = {}): Promise<Highlighter> {
  const key = computeHighlighterCacheKey(opts)
  if (_highlighter && _cacheKey === key) return Promise.resolve(_highlighter)
  if (_initPromise && _cacheKey === key) return _initPromise
  // Different opts than the cached/initializing instance — tear down
  // the old one and rebuild. The previous Promise (if any) still
  // resolves to the old instance for its existing callers; the next
  // call lands on the NEW _initPromise.
  if (_highlighter) {
    disposeReplaced(_highlighter)
    _highlighter = null
  }
  _cacheKey = key
  const themes = opts.themes ?? DEFAULT_THEMES
  const langs = [...new Set([...DEFAULT_HIGHLIGHT_LANGS, ...(opts.langs ?? [])])]
  const init = createHighlighter({
    // Cast through `never[]` because Shiki's overloaded signature wants
    // a tuple of bundled-theme names OR `ThemeInput` objects; our union
    // type isn't precise enough for the overload resolver.
    themes: [themes.light, themes.dark] as never[],
    langs,
  })
  _initPromise = init
  // Only the latest init settles the cache: one for older options that
  // finishes last must not replace it. A failed one is not kept, so the next
  // call initializes again.
  init.then(
    (h) => {
      if (_initPromise !== init) {
        disposeReplaced(h)
        return
      }
      _highlighter = h
      _initPromise = null
    },
    () => {
      if (_initPromise === init) _initPromise = null
    },
  )

  return init
}

/**
 * Get the theme NAME from a theme value — strings are returned as-is,
 * theme objects have their `name` property extracted. Shiki's
 * `codeToHtml` references themes by name from those registered in
 * `createHighlighter`, so the name lookup happens once per theme arg.
 */
function themeName(theme: ShikiTheme): string {
  if (typeof theme === 'string') return theme
  const n = (theme as { name?: unknown }).name
  return typeof n === 'string' ? n : 'unknown'
}

/**
 * Reset the shared highlighter. Test-only — production code should
 * never call this; the highlighter is supposed to live for the whole
 * build.
 *
 * @internal exported for testing
 */
export function _resetHighlighterForTesting(): void {
  if (_highlighter) {
    _highlighter.dispose()
    _highlighter = null
  }
  _initPromise = null
  _cacheKey = null
}

/**
 * Highlight a code block to HTML using the shared highlighter. Returns
 * a `<pre>...</pre>` string with both light + dark themes baked into
 * inline styles + CSS variables (the standard Shiki dual-theme output).
 *
 * Language fallback: a language that is not loaded renders as `text`
 * (Shiki throws otherwise) and is passed to `onUnknownLang` so the caller
 * can warn. Plain-text names (`text`, `txt`, `plaintext`, empty or
 * undefined) render as `text` without being reported.
 */
export async function highlightCode(
  code: string,
  lang: string | undefined,
  opts: HighlighterOptions = {},
  onUnknownLang?: (lang: string) => void,
): Promise<string> {
  const themes = opts.themes ?? DEFAULT_THEMES
  const h = await getHighlighter(opts)
  let effectiveLang = 'text'
  if (lang && !isPlainLang(lang)) {
    const id = lang.toLowerCase()
    if (isSpecialLang(id) || h.getLoadedLanguages().includes(id as never)) effectiveLang = id
    else onUnknownLang?.(lang)
  }
  return h.codeToHtml(code, {
    lang: effectiveLang,
    // codeToHtml references themes by NAME from the set registered in
    // createHighlighter. For string themes that's the same value; for
    // custom theme objects extract the .name property.
    themes: { light: themeName(themes.light), dark: themeName(themes.dark) },
  })
}

/**
 * Build-time warning for a code fence whose language is not loaded.
 * Emitted once per language per build by the content plugin.
 */
export function unknownLangWarning(lang: string): string {
  return `[Pyreon] Code fence language "${lang}" is not loaded by the @pyreon/zero-content highlighter, so the block renders as plain text. If Shiki bundles a grammar for it, add it to \`highlighter.langs\` in the content() plugin options (e.g. \`content({ highlighter: { langs: ['${lang}'] } })\`); otherwise use \`text\` as the fence language.`
}
