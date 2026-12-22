import type { Signal } from '@pyreon/reactivity'
import { computed, effect, requestScopedSignal, runUntracked, signal } from '@pyreon/reactivity'
import { localeDirection } from './direction'
import { createFormatters, type ParsedSpec, parseSpec } from './formatters'
import {
  type CompiledTemplate,
  compileTemplate,
  interpolate,
  type Placeholder,
  renderTemplate,
} from './interpolation'
import { resolvePluralCategory } from './pluralization'
import type { TypedTranslationKey } from './type-helpers'
import type {
  I18nInstance,
  I18nLocaleSource,
  I18nOptions,
  InterpolationValues,
  TranslationDictionary,
} from './types'

const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

/**
 * Resolve a dot-separated key path in a nested dictionary.
 * E.g. "user.greeting" → dictionary.user.greeting
 */
function resolveKey(dict: TranslationDictionary, keyPath: string): string | undefined {
  const parts = keyPath.split('.')
  let current: TranslationDictionary | string = dict

  for (const part of parts) {
    if (current == null || typeof current === 'string') return undefined
    // OWN keys only: `a.constructor.name` otherwise walked into
    // Object.prototype and resolved to the string 'Object'.
    if (!Object.hasOwn(current, part)) return undefined
    current = current[part] as TranslationDictionary | string
  }

  return typeof current === 'string' ? current : undefined
}

/** Segments that would walk into / write onto a shared prototype. */
function isUnsafeI18nKey(key: string): boolean {
  return key === '__proto__' || key === 'constructor' || key === 'prototype'
}

/**
 * Build the ordered list of key candidates to try, most-specific first,
 * combining `context` (gender/variant) and pluralization (i18next semantics).
 *
 * - count === 0 tries an explicit `_zero` form before the CLDR category, so
 *   English can say "No items" even though CLDR has no `zero` category for `en`.
 * - the BARE key is the singular form (i18next convention), so
 *   `{ item, item_other }` is a complete English pair.
 * - category `one`: every singular form (`key_one`, bare `key`) is tried
 *   before any `_other`; `_other` is a last resort only when no singular
 *   exists at all.
 * - any other category: a missing category form falls back to `key_other`
 *   BEFORE the bare singular (an untranslated Czech `few` shows the plural).
 * - context is the major axis: `key_ctx_*` forms, then plain `key_*` forms.
 *
 * Concretely (`?` = only when count === 0):
 *   one:   [ctx_zero?, ctx_one, ctx, zero?, one, key, ctx_other, other]
 *   other: [ctx_zero?, ctx_C, ctx_other, ctx, zero?, C, other, key]
 *
 * The native runtimes (no context) resolve the same order:
 *   `key_zero?`, `key_C`, then `key` before `key_other` iff C is `one`.
 *
 * Returns `[keyPath]` unchanged when neither context nor count is present.
 */
function buildKeyCandidates(
  keyPath: string,
  context: string | undefined,
  hasCount: boolean,
  count: number | undefined,
  category: string,
): string[] {
  if (!context && !hasCount) return [keyPath]

  // Tails appended to each prefix ('' = the bare, singular form). `lastResort`
  // tails are tried only after every prefix has exhausted `tails`.
  const tails: string[] = []
  const lastResort: string[] = []
  if (hasCount) {
    if (count === 0) tails.push('_zero')
    if (category !== 'zero') tails.push(`_${category}`)
    if (category === 'one') {
      // Singular: the bare key IS the `one` form; `_other` only as a last resort.
      tails.push('')
      lastResort.push('_other')
    } else {
      if (category !== 'other') tails.push('_other')
      tails.push('')
    }
  } else {
    tails.push('')
  }

  const prefixes = context ? [`${keyPath}_${context}`, keyPath] : [keyPath]
  const cands: string[] = []
  for (const p of prefixes) for (const t of tails) cands.push(p + t)
  for (const p of prefixes) for (const t of lastResort) cands.push(p + t)

  // At this point context||count held, so there are always ≥2 candidates;
  // dedupe (a CLDR category that equals an explicit suffix, etc.).
  return [...new Set(cands)]
}

// `$t(key)` / `$t(key, {"count": 2})` — inline reference to another key.
// Linear, ReDoS-safe: capture the inner text with a single non-paren class,
// then split key from optional JSON options in code (no lazy/`\s*` backtracking
// on untrusted translation strings).
const NESTING_RE = /\$t\(([^()]*)\)/g
const MAX_NESTING_DEPTH = 4

/** Per-instance bound on dev missing-key warnings (each is one Set entry). */
const MISSING_WARN_CAP = 200

/** Per-instance bound on the (locale, namespace, key) resolution cache. */
const RESOLUTION_CACHE_CAP = 2000

/**
 * Compiled-message cache bounds (leak-class C). Per instance: at most
 * `COMPILED_LOCALE_CAP` active locales (FIFO), each a two-generation cache of
 * at most `2 × COMPILED_GENERATION_CAP` keys, each key at most
 * `COMPILED_VARIANT_CAP` plural/context variants (cleared on overflow).
 */
const COMPILED_LOCALE_CAP = 8
const COMPILED_GENERATION_CAP = 1000
const COMPILED_VARIANT_CAP = 32

/**
 * A resolved message, compiled once per (active locale, key, variant):
 *  - `STATIC`: no `{{…}}` and no `$t(` — the template is the result for any values.
 *  - `PARTS`: `{{…}}` placeholders pre-split into `parts` (no regex per render).
 *  - `NESTED`: contains `$t(` — resolved through `finalize` per call.
 */
const STATIC = 0
const PARTS = 1
const NESTED = 2
interface Compiled {
  kind: typeof STATIC | typeof PARTS | typeof NESTED
  template: string
  parts: CompiledTemplate | null
}

/** A compiled placeholder carries its spec pre-split (see `parseSpec`). */
interface CompiledPlaceholder extends Placeholder {
  fmt?: ParsedSpec
}

function compileMessage(template: string): Compiled {
  if (template.includes('$t(')) return { kind: NESTED, template, parts: null }
  if (!template.includes('{{')) return { kind: STATIC, template, parts: null }
  const parts = compileTemplate(template)
  for (const p of parts.phs) {
    if (p.spec) {
      ;(p as CompiledPlaceholder).fmt = parseSpec(p.spec)
    }
  }
  return { kind: PARTS, template, parts }
}

/**
 * Per-key state in the compiled cache. `base` is the variant with neither a
 * `count` nor a `context`; `plural` holds count-only (non-zero) variants keyed
 * by plural category; `variants` every other count/context combination, keyed
 * by everything the candidate list depends on. `null` = resolved to not-found;
 * `undefined` = not compiled yet.
 */
interface KeyEntry {
  namespace: string
  keyPath: string
  base: Compiled | null | undefined
  plural: Map<string, Compiled | null> | undefined
  variants: Map<string, Compiled | null> | undefined
}

/**
 * Two-generation cache: O(1) hits with no write on a young hit (a strict LRU
 * pays a delete + set per hit). When `young` fills it becomes `old` and the
 * previous `old` is dropped; an `old` hit is promoted. Holds at most
 * `2 × COMPILED_GENERATION_CAP` entries; a key used at least once per
 * generation is never evicted.
 *
 * Generations are null-prototype dictionaries rather than Maps — the same
 * shape a message catalog lookup has (`messages[id]`), and on JavaScriptCore
 * a keyed read on one is no slower than `Map#get` and faster at a call site
 * that sees few keys. Null prototype: no key (`__proto__`, `constructor`, …)
 * can hit an inherited member, so a read is an own-entry read.
 */
type Generation = Record<string, KeyEntry | undefined>
class GenerationCache {
  young: Generation = Object.create(null) as Generation
  old: Generation = Object.create(null) as Generation
  youngSize = 0
  get(key: string): KeyEntry | undefined {
    const hit = this.young[key]
    if (hit !== undefined) return hit
    const aged = this.old[key]
    if (aged !== undefined) this.set(key, aged)
    return aged
  }
  set(key: string, entry: KeyEntry): void {
    if (this.youngSize >= COMPILED_GENERATION_CAP) {
      this.old = this.young
      this.young = Object.create(null) as Generation
      this.youngSize = 0
    }
    this.young[key] = entry
    this.youngSize++
  }
}

/**
 * Convert flat dotted keys into nested objects.
 * `{ 'section.title': 'Report' }` → `{ section: { title: 'Report' } }`
 * Keys that don't contain dots are passed through as-is.
 * Already-nested objects are preserved — only string values with dotted keys are expanded.
 */
function nestFlatKeys(messages: TranslationDictionary): TranslationDictionary {
  const result: TranslationDictionary = {}
  let hasFlatKeys = false

  for (const key of Object.keys(messages)) {
    const value = messages[key]
    if (key.includes('.') && typeof value === 'string') {
      const parts = key.split('.')
      // Prototype-pollution guard. `addMessages` runs nestFlatKeys BEFORE
      // deepMerge, so deepMerge's own __proto__/constructor/prototype
      // filter never sees the DOTTED form. A key like `__proto__.isAdmin`
      // would walk `current = current['__proto__']` (= Object.prototype,
      // since `'__proto__' in current` is always true) and then write
      // onto the shared prototype. App message JSON is routinely fetched
      // from a CDN / community-translation platform — untrusted. Skip the
      // whole key if ANY segment is dangerous.
      if (parts.some(isUnsafeI18nKey)) continue
      hasFlatKeys = true
      let current: TranslationDictionary = result
      for (let i = 0; i < parts.length - 1; i++) {
        const part = parts[i] as string
        if (!(part in current) || typeof current[part] !== 'object') {
          current[part] = {}
        }
        current = current[part] as TranslationDictionary
      }
      current[parts[parts.length - 1] as string] = value
    } else if (value !== undefined && !isUnsafeI18nKey(key)) {
      result[key] = value
    }
  }

  return hasFlatKeys ? result : messages
}

function isPlainDict(v: unknown): v is TranslationDictionary {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/**
 * Deep-merge source into target (mutates target). Nested dictionaries are
 * COPIED, never shared by reference, so the store owns every level: a caller
 * mutating its object after `addMessages`/a loader resolved cannot change
 * stored translations, and the unsafe-key filter applies at every depth (a
 * shared nested object used to carry its own `__proto__` key straight in).
 */
function deepMerge(target: TranslationDictionary, source: TranslationDictionary): void {
  for (const key of Object.keys(source)) {
    if (isUnsafeI18nKey(key)) continue
    const sourceVal = source[key]
    if (sourceVal === undefined) continue
    if (isPlainDict(sourceVal)) {
      const targetVal = Object.hasOwn(target, key) ? target[key] : undefined
      const into: TranslationDictionary = isPlainDict(targetVal) ? targetVal : {}
      deepMerge(into, sourceVal)
      target[key] = into
    } else {
      target[key] = sourceVal
    }
  }
}

/**
 * Normalize an INCOMING dictionary (static `messages`, `addMessages`, a
 * loader's result) into a store-owned copy: flat dotted keys expanded, unsafe
 * keys dropped, every level cloned. One funnel, so the three entry points can
 * never disagree about what a dictionary may contain.
 */
function normalizeDict(dict: TranslationDictionary): TranslationDictionary {
  const out: TranslationDictionary = {}
  deepMerge(out, nestFlatKeys(dict))
  return out
}

/**
 * The BCP 47 step-down chain for a tag, most specific first:
 * `zh-Hant-TW` → `zh-Hant-TW`, `zh-Hant`, `zh`. `_` is accepted as a separator
 * too (`en_US`), since it is common in message-file names.
 */
function stepDown(tag: string): string[] {
  const out = [tag]
  let cur = tag
  for (let i = cur.search(/[-_][^-_]*$/); i > 0; i = cur.search(/[-_][^-_]*$/)) {
    cur = cur.slice(0, i)
    out.push(cur)
  }
  return out
}

/**
 * A locale tag that is safe to hand to a `loader` (it usually becomes part of
 * a module path or a URL): letters, digits, `-` and `_` only. A BCP 47 tag
 * (`en`, `zh-Hant-TW`) and a message-file style name (`en_US`) pass; `..`,
 * `/`, `\`, `%`, NUL and every other path or URL syntax are refused, so a
 * locale taken from a URL, a cookie or a header can never steer what the
 * loader reads.
 */
const LOADER_SAFE_LOCALE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

/**
 * `i18n.locale` for an instance bound to a locale source: every read goes to
 * the source (never a cached copy, so a module-level instance on a server
 * reads the active request's locale), and a write switches the source.
 */
function sourceLocale(source: I18nLocaleSource): Signal<string> {
  const read = (): string => source.locale()
  const peek = (): string => runUntracked(read)
  const write = (tag: string): void => {
    if (source.switchTo === undefined) {
      throw new Error(
        `[Pyreon] i18n: this instance follows a read-only locale source, so i18n.locale.set(${JSON.stringify(tag)}) cannot switch it. Switch the locale through the source's owner, or give the source a switchTo.`,
      )
    }
    void source.switchTo(tag)
  }
  // A listener for every later change of the source's locale (not the current value).
  const onChange = (listener: () => void): (() => void) => {
    let first = true
    const e = effect(() => {
      read()
      if (first) first = false
      else runUntracked(listener)
    })
    return () => e.dispose()
  }
  const facade = read as Signal<string>
  facade.peek = peek
  facade.set = write
  facade.update = (fn) => write(fn(peek()))
  // The source owns the value: there is nothing of this facade's own to force.
  facade.trigger = () => {}
  facade.subscribe = onChange
  facade.direct = onChange
  facade.debug = () => ({ name: facade.label, value: peek(), subscriberCount: 0 })
  facade.label = undefined
  Object.defineProperty(facade, '_v', { get: peek, configurable: true })

  return facade
}

/**
 * Create a reactive i18n instance.
 *
 * @example
 * const i18n = createI18n({
 *   locale: 'en',
 *   fallbackLocale: 'en',
 *   messages: {
 *     en: { greeting: 'Hello {{name}}!' },
 *     de: { greeting: 'Hallo {{name}}!' },
 *   },
 * })
 *
 * // Reactive translation — re-evaluates on locale change
 * i18n.t('greeting', { name: 'Alice' }) // "Hello Alice!"
 * i18n.locale.set('de')
 * i18n.t('greeting', { name: 'Alice' }) // "Hallo Alice!"
 *
 * @example
 * // Async namespace loading
 * const i18n = createI18n({
 *   locale: 'en',
 *   loader: async (locale, namespace) => {
 *     const mod = await import(`./locales/${locale}/${namespace}.json`)
 *     return mod.default
 *   },
 * })
 * await i18n.loadNamespace('auth')
 * i18n.t('auth:errors.invalid') // looks up "errors.invalid" in "auth" namespace
 */
export function createI18n(options: I18nOptions): I18nInstance
/**
 * OPT-IN typed instance: pass your messages object's type explicitly and the
 * returned instance's `t` accepts only the derived {@link MessageKeys} union
 * (plus any `namespace:key` string — namespaces load at runtime). Purely
 * additive — untyped `createI18n(options)` is unchanged.
 *
 * @example
 * const en = { nav: { home: 'Home' }, items_one: '…', items_other: '…' } as const
 * const i18n = createI18n<typeof en>({ locale: 'en', messages: { en } })
 * i18n.t('nav.home')            // ✓
 * i18n.t('items', { count: 2 }) // ✓ (plural suffix collapsed)
 * // i18n.t('nav.hoem')         // ✗ compile error
 */
export function createI18n<TMessages extends TranslationDictionary>(
  options: I18nOptions,
): I18nInstance<TypedTranslationKey<TMessages>>
export function createI18n(options: I18nOptions): I18nInstance {
  const {
    fallbackLocale,
    loader,
    defaultNamespace = 'common',
    pluralRules,
    onMissingKey,
    numberFormats,
    dateFormats,
    relativeTimeFormats,
    listFormats,
    formats,
  } = options

  // Memoized Intl formatter registry (number/date/relative-time + inline specs).
  // A tag: the instance's own signal. A source: the app's one locale (see below).
  const source = typeof options.locale === 'string' ? undefined : options.locale
  // The source's zone, when it has one: `d()` and inline `{{x, date}}` format in
  // it, so a translated date agrees with `<DateTime>` from `@pyreon/format`.
  const timeZone = source?.timeZone

  const formatters = createFormatters({
    timeZone,
    fallbackLocale,
    numberFormats,
    dateFormats,
    relativeTimeFormats,
    listFormats,
    formats,
  })

  // ── Reactive state ──────────────────────────────────────────────────

  // A tag: the instance's own signal, per request on a server (a module-level
  // instance switching locale in one request never changes another's). A
  // source: reads and writes go to it, so the instance follows the app's one
  // locale (zero's routed locale, an outer provider) with no bridge code.
  const initial = options.locale
  const locale: Signal<string> =
    typeof initial === 'string' ? requestScopedSignal(signal(initial)) : sourceLocale(initial)

  // Hoisted once, not rebuilt per `t()`. `interpolate`'s `format` callback is
  // invoked ONLY synchronously inside a `t()` resolution, where the active
  // locale is `locale.peek()` (== the `locale()` read at `resolveTranslation`
  // entry). Allocating `{ format }` + its closure per call was pure garbage on
  // the dominant path — `interpolate` early-returns for a plain string without
  // `{{…}}` and never calls `format` at all.
  const interpolateOptions = {
    format: (value: unknown, spec: string): string =>
      formatters.format(value, spec, locale.peek()),
  }
  // The compiled-path equivalent: the spec was split once at compile time.
  const formatCompiled = (value: unknown, ph: Placeholder): string =>
    formatters.formatParsed(value, (ph as CompiledPlaceholder).fmt as ParsedSpec, locale.peek())

  // Internal store: locale → namespace → dictionary
  // We use a version counter to trigger reactive updates when messages change,
  // since the store is mutated in place (Object.is would skip same-reference sets).
  const store = new Map<string, Map<string, TranslationDictionary>>()
  const storeVersion = signal(0)
  // Resolution cache: (locale ∥ namespace ∥ keyPath) → resolved string (or
  // `null` for "resolved to not-found"; absent = not yet resolved). `t()` calls
  // `lookupKey` per key AND per plural/context candidate (most of which don't
  // exist), and each miss splits the keyPath + walks the dict — so a page that
  // re-renders the same translated strings paid the full split+walk every time.
  // The result is a pure function of (locale, namespace, keyPath) until the
  // messages for a namespace change, so it is cleared at the two mutation points
  // (`loadNamespace`, `addMessages`). Bounded (leak-class C).
  const resolutionCache = new Map<string, string | null>()
  // Compiled messages, per ACTIVE locale (the resolution walks that locale's
  // step-down + fallback chain), keyed by the key exactly as passed to `t()` —
  // a hit builds no string and parses nothing. Same invalidation as
  // `resolutionCache`. `lastLocale`/`lastCompiled` skip the per-locale lookup
  // while the locale does not change (the common case).
  const compiledByLocale = new Map<string, GenerationCache>()
  let lastLocale: string | undefined
  let lastCompiled: GenerationCache | undefined
  function compiledFor(loc: string): GenerationCache {
    if (loc === lastLocale) return lastCompiled as GenerationCache
    let c = compiledByLocale.get(loc)
    if (c === undefined) {
      if (compiledByLocale.size >= COMPILED_LOCALE_CAP) {
        compiledByLocale.delete(compiledByLocale.keys().next().value as string)
      }
      c = new GenerationCache()
      compiledByLocale.set(loc, c)
    }
    lastLocale = loc
    lastCompiled = c
    return c
  }
  /** Messages changed → every resolution may differ. */
  function invalidateResolutions(): void {
    resolutionCache.clear()
    compiledByLocale.clear()
    lastLocale = undefined
    lastCompiled = undefined
  }

  // Loading state
  const pendingLoads = signal(0)
  const loadedNsVersion = signal(0)

  // In-flight load promises — deduplicates concurrent loads for the same locale:namespace
  const pendingPromises = new Map<string, Promise<void>>()

  const isLoading = computed(() => pendingLoads() > 0)
  // A plain accessor, not a computed: a computed caches the value of the
  // locale it last read, and on a server one shared instance serves requests
  // in different locales.
  const loadedNamespaces = (): Set<string> => {
    loadedNsVersion()
    const nsMap = store.get(locale())
    return new Set(nsMap ? nsMap.keys() : [])
  }
  const availableLocales = computed(() => {
    storeVersion() // subscribe to store changes
    return [...store.keys()]
  })

  // Step-down chains, memoized per active locale (bounded — the locale can be
  // request-derived on a server). `fallbackLocale` is fixed per instance.
  const chainCache = new Map<string, string[]>()
  function localeChain(loc: string): string[] {
    let chain = chainCache.get(loc)
    if (chain === undefined) {
      const seen = new Set(stepDown(loc))
      if (fallbackLocale) for (const f of stepDown(fallbackLocale)) seen.add(f)
      chain = [...seen]
      if (chainCache.size >= 64) chainCache.clear()
      chainCache.set(loc, chain)
    }
    return chain
  }

  // ── Initialize static messages ──────────────────────────────────────

  if (options.messages) {
    for (const [loc, dict] of Object.entries(options.messages)) {
      const nsMap = new Map<string, TranslationDictionary>()
      // Apply the same flat-key expansion that `addMessages` uses, so
      // the initial `messages` option supports flat `'nav.top': 'top'`
      // keys consistently with later `addMessages` calls. Without this,
      // `createI18n({ messages: { en: { 'nav.top': 'top' } } })` would
      // store the dot-keyed string verbatim and `i18n.t('nav.top')`
      // would split on `.`, navigate `dict['nav']` (undefined), and
      // fall back to returning the key as-is. The bug was invisible
      // because `addMessages` does this conversion (line 315) — so any
      // user passing flat keys via the runtime API worked, but anyone
      // using the canonical `createI18n` initialization saw "key
      // returned as fallback" mystery behavior with no warning.
      nsMap.set(defaultNamespace, normalizeDict(dict))
      store.set(loc, nsMap)
    }
  }

  // ── Internal helpers ────────────────────────────────────────────────

  function getNamespaceMap(loc: string): Map<string, TranslationDictionary> {
    let nsMap = store.get(loc)
    if (!nsMap) {
      nsMap = new Map()
      store.set(loc, nsMap)
    }
    return nsMap
  }

  function lookupKey(loc: string, namespace: string, keyPath: string): string | undefined {
    // Per actual lookup invocation. In the current uncached impl this is
    // ~1:1 with `i18n.t` (plus an extra hit when the plural-suffix branch
    // probes both `key_one` and the resolved key). A future cache will
    // diverge: `i18n.lookupKey` will plateau while `i18n.t` keeps growing.
    const cacheKey = `${loc}\0${namespace}\0${keyPath}`
    const cached = resolutionCache.get(cacheKey)
    // `undefined` = not cached; a cached miss is stored as `null`. Single Map
    // lookup — `null !== undefined` distinguishes a cached not-found.
    if (cached !== undefined) {
      // LRU: refresh recency (Map iterates in insertion order).
      resolutionCache.delete(cacheKey)
      resolutionCache.set(cacheKey, cached)
      return cached ?? undefined
    }
    // Miss — resolve for real. The counter now fires per RESOLUTION (it
    // plateaus as the cache warms while `i18n.t` keeps growing), which is the
    // divergence the old comment above anticipated.
    if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('i18n.lookupKey')
    const nsMap = store.get(loc)
    const dict = nsMap?.get(namespace)
    const result = dict ? resolveKey(dict, keyPath) : undefined
    // LRU-bounded (leak-class C). The old `size < 2000` guard stopped caching
    // FOREVER once 2000 distinct keys had been seen — every later key paid the
    // full split + walk on every call for the life of the instance.
    if (resolutionCache.size >= RESOLUTION_CACHE_CAP) {
      resolutionCache.delete(resolutionCache.keys().next().value as string)
    }
    resolutionCache.set(cacheKey, result ?? null)
    return result
  }

  /**
   * Apply nesting (`$t(key)`) then interpolation (with inline format specs) to
   * a resolved template. Depth-capped to break `a → $t(b) → $t(a)` cycles.
   */
  function finalize(
    template: string,
    values: InterpolationValues | undefined,
    depth: number,
  ): string {
    if (depth < MAX_NESTING_DEPTH && template.includes('$t(')) {
      // Interpolate the TEMPLATE's own text segments and splice each nested
      // result in verbatim. Resolving `$t()` first and interpolating the whole
      // string afterwards re-interpolated the nested OUTPUT — a value that
      // merely looked like `{{secret}}` was substituted a second time.
      let out = ''
      let last = 0
      for (const m of template.matchAll(NESTING_RE)) {
        out += interpolate(template.slice(last, m.index), values, interpolateOptions)
        out += resolveNested(m[1] as string, values, depth)
        last = (m.index as number) + m[0].length
      }
      return out + interpolate(template.slice(last), values, interpolateOptions)
    }
    return interpolate(template, values, interpolateOptions)
  }

  function resolveNested(
    inner: string,
    values: InterpolationValues | undefined,
    depth: number,
  ): string {
    // inner = "key" or "key, {json}" — split on the first comma.
    const commaIdx = inner.indexOf(',')
    const innerKey = (commaIdx === -1 ? inner : inner.slice(0, commaIdx)).trim()
    const jsonOpts = commaIdx === -1 ? undefined : inner.slice(commaIdx + 1).trim()
    let innerValues = values
    if (jsonOpts) {
      try {
        innerValues = { ...values, ...(JSON.parse(jsonOpts) as InterpolationValues) }
      } catch {
        // Malformed inline options — fall back to the parent's values.
      }
    }
    return resolveTranslation(innerKey, innerValues, depth + 1)
  }

  /**
   * Resolve a key against the active locale's chain for one candidate list —
   * the uncached path, run once per (active locale, key, variant).
   */
  function resolveCandidates(
    currentLocale: string,
    namespace: string,
    candidates: string[],
  ): Compiled | null {
    // Try candidates most-specific first (context × plural × _zero). Resolve
    // ALL candidates in the ACTIVE locale before consulting the fallback — so
    // an active-locale form (even a less-specific one, e.g. `items_other`) beats
    // a fallback-ONLY more-specific form (e.g. `items_zero` present only in the
    // fallback). Per-candidate current-then-fallback (the old order) let a
    // fallback-locale plural form win over an active-locale one — a German user
    // could see the English `items_zero` when German had `items_other`. This is
    // i18next's resolution order (active locale exhausted first).
    //
    // Locales are tried along the BCP 47 step-down chain: `en-US` → `en` →
    // fallbackLocale (itself stepped down). A regional locale with only base-
    // language messages used to skip straight to the fallback.
    const chain = localeChain(currentLocale)
    for (let li = 0; li < chain.length; li++) {
      const loc = chain[li] as string
      for (const candidate of candidates) {
        // Fires when the active locale missed ALL candidates and we're consulting
        // a less specific / fallback locale. Should be ~0 in well-translated
        // apps; growing = missing translations.
        if (li > 0 && process.env.NODE_ENV !== 'production')
          _countSink.__pyreon_count__?.('i18n.lookupKey.fallback')
        const result = lookupKey(loc, namespace, candidate)
        if (result !== undefined) return compileMessage(result)
      }
    }
    return null
  }

  function render(compiled: Compiled, values: InterpolationValues | undefined, depth: number): string {
    if (compiled.kind === STATIC) return compiled.template
    if (compiled.kind === NESTED) return finalize(compiled.template, values, depth)
    // PARTS — same contract as `interpolate`: no values → the raw template.
    if (!values) return compiled.template
    if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('i18n.interpolate')
    return renderTemplate(compiled.parts as CompiledTemplate, values, formatCompiled)
  }

  /**
   * The message for `key` in the active locale chain, rendered; or the entry
   * that missed (for the caller's fallback). Reactive on the locale and the
   * store, so a later load or switch re-runs the reader.
   */
  function lookupTranslation(key: string, values: InterpolationValues | undefined, depth: number): string | KeyEntry {
    // Subscribe to reactive dependencies
    const currentLocale = locale()
    storeVersion()

    const cache = currentLocale === lastLocale ? (lastCompiled as GenerationCache) : compiledFor(currentLocale)
    let entry = cache.young[key]
    // Hot path — a compiled message with neither a `count` nor a `context`
    // (the same conditions the general path below checks).
    if (entry !== undefined) {
      const base = entry.base
      if (base != null && base.kind !== NESTED) {
        if (values === undefined) return base.template
        if (!('count' in values) && !(typeof values.context === 'string' && values.context)) {
          if (base.kind === STATIC) return base.template
          if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('i18n.interpolate')
          return renderTemplate(base.parts as CompiledTemplate, values, formatCompiled)
        }
      }
    }
    if (entry === undefined) entry = cache.get(key)
    if (entry === undefined) {
      // Parse key: "namespace:key.path" or just "key.path"
      const colonIndex = key.indexOf(':')
      entry = {
        namespace: colonIndex > 0 ? key.slice(0, colonIndex) : defaultNamespace,
        keyPath: colonIndex > 0 ? key.slice(colonIndex + 1) : key,
        base: undefined,
        plural: undefined,
        variants: undefined,
      }
      cache.set(key, entry)
    }

    // Reserved option keys (i18next-style): context (gender/variant) + count.
    let compiled: Compiled | null | undefined
    const context =
      values && typeof values.context === 'string' && values.context ? values.context : undefined
    const hasCount = !!values && 'count' in values
    if (!context && !hasCount) {
      compiled = entry.base
      if (compiled === undefined) {
        compiled = entry.base = resolveCandidates(currentLocale, entry.namespace, [entry.keyPath])
      }
    } else {
      const count = hasCount ? Number(values!.count) : undefined
      const category = hasCount
        ? resolvePluralCategory(currentLocale, count as number, pluralRules)
        : ''
      // Keyed by everything the candidate list depends on: context, count
      // presence, count === 0 and the plural category. The dominant shape — a
      // count, no context, not zero — is keyed by the category alone (no
      // string built per call); every other shape by a composed key.
      let variants: Map<string, Compiled | null> | undefined
      let variant: string
      if (!context && count !== 0) {
        variant = category
        variants = entry.plural
        if (variants === undefined) variants = entry.plural = new Map()
      } else {
        variant = `${context ?? ''}\0${hasCount ? (count === 0 ? `0${category}` : category) : '-'}`
        variants = entry.variants
        if (variants === undefined) variants = entry.variants = new Map()
      }
      compiled = variants.get(variant)
      if (compiled === undefined) {
        compiled = resolveCandidates(
          currentLocale,
          entry.namespace,
          buildKeyCandidates(entry.keyPath, context, hasCount, count, category),
        )
        if (variants.size >= COMPILED_VARIANT_CAP) variants.clear()
        variants.set(variant, compiled)
      }
    }
    if (compiled !== null) return render(compiled, values, depth)

    return entry
  }

  function resolveTranslation(key: string, values?: InterpolationValues, depth = 0): string {
    const found = lookupTranslation(key, values, depth)
    if (typeof found === 'string') return found
    const entry = found
    const currentLocale = locale.peek()

    // Explicit default value (interpolated) before the key-as-fallback.
    const defaultValue = values?.defaultValue
    if (typeof defaultValue === 'string') {
      return finalize(defaultValue, values, depth)
    }

    // Missing key handler
    if (onMissingKey) {
      const custom = onMissingKey(currentLocale, key, entry.namespace)
      if (custom !== undefined) return custom!
    } else if (process.env.NODE_ENV !== 'production') {
      warnMissingKey(currentLocale, key, entry.namespace, entry.keyPath)
    }

    // Return the key itself as a visual fallback
    return key
  }

  // Dev-only: a missing key rendered the raw key with no signal at all, so a
  // wrong key shape (`shop:title` for a key registered as `shop.title`) looked
  // like a working app with odd text. Warn once per (locale, key). A key in a
  // namespace that is not loaded YET is expected while a loader is in flight,
  // so only warn when the namespace is present (or there is no loader at all).
  // Bounded: at most MISSING_WARN_CAP distinct entries per instance.
  const warnedMissing = new Set<string>()
  function warnMissingKey(loc: string, key: string, namespace: string, keyPath: string): void {
    const nsMap = store.get(loc)
    if (loader && !nsMap?.has(namespace)) return
    const id = `${loc}\0${key}`
    if (warnedMissing.has(id) || warnedMissing.size >= MISSING_WARN_CAP) return
    warnedMissing.add(id)
    let hint = ''
    if (namespace !== defaultNamespace && !nsMap?.has(namespace)) {
      const fallbackDict = nsMap?.get(defaultNamespace)
      const asDotted = `${namespace}.${keyPath}`
      hint =
        fallbackDict && resolveKey(fallbackDict, asDotted) !== undefined
          ? ` "${key}" reads key "${keyPath}" in namespace "${namespace}", which has no messages; the default namespace has "${asDotted}" — did you mean t("${asDotted}")?`
          : ` Namespace "${namespace}" has no messages for "${loc}" (register it with addMessages(locale, messages, "${namespace}") or a loader).`
    }
    /* v8 ignore next -- the caller is already dev-gated; this inner gate is for the dev-guard lint and the production branch is never taken under test */
    if (process.env.NODE_ENV !== 'production') {
      console.warn(
        `[Pyreon] i18n: missing translation "${key}" for locale "${loc}" — rendering the key itself.${hint}` +
          ' Pass onMissingKey to createI18n to handle missing keys yourself.',
      )
    }
  }

  // ── Public API ──────────────────────────────────────────────────────

  const t = (key: string, values?: InterpolationValues): string => {
    // THE primary i18n hot counter — every `t()` invocation. Scales with
    // the density of localized text on the page. Pair with
    // `i18n.lookupKey` and `i18n.interpolate` for the per-call cost
    // breakdown.
    if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('i18n.t')
    return resolveTranslation(key, values)
  }

  // `t()` without a fallback: the message, or `undefined` when the key is
  // missing (no `defaultValue`, no `onMissingKey`, no warning). The locale
  // source's `translate`, so a reader (a form message) can keep its own text.
  const translate = (key: string, values?: InterpolationValues): string | undefined => {
    const found = lookupTranslation(key, values, 0)
    return typeof found === 'string' ? found : undefined
  }

  // Intl formatters — read locale() so they re-run reactively on locale change;
  // the underlying Intl.*Format instances are memoized per (locale, options).
  const n = (value: number | bigint, opts?: Intl.NumberFormatOptions | string): string =>
    formatters.n(locale(), value, opts)

  const d = (value: Date | number | string, opts?: Intl.DateTimeFormatOptions | string): string =>
    formatters.d(locale(), value, opts)

  const rt = (
    value: number,
    unit: Intl.RelativeTimeFormatUnit,
    opts?: Intl.RelativeTimeFormatOptions | string,
  ): string => formatters.rt(locale(), value, unit, opts)

  const l = (values: Iterable<string>, opts?: Intl.ListFormatOptions | string): string =>
    formatters.l(locale(), values, opts)

  // An explicit locale is not reactive; the no-arg form reads `locale()`.
  const dir = (loc?: string) => localeDirection(loc ?? locale())

  const loadNamespace = async (namespace: string, loc?: string): Promise<void> => {
    if (!loader) return

    const targetLocale = loc ?? locale.peek()
    if (!LOADER_SAFE_LOCALE.test(targetLocale)) {
      throw new Error(
        `[Pyreon] i18n: refusing to load namespace "${namespace}" for locale ${JSON.stringify(targetLocale)}: a locale given to the loader may contain only letters, digits, "-" and "_" (it usually becomes part of a file path or URL). Validate a locale taken from a URL, cookie or header against your supported locales before setting it (matchLocale(requested, supported, fallback)).`,
      )
    }
    const cacheKey = `${targetLocale}:${namespace}`
    const nsMap = getNamespaceMap(targetLocale)

    // Skip if already loaded
    if (nsMap.has(namespace)) return

    // Deduplicate concurrent loads for the same locale:namespace
    const existing = pendingPromises.get(cacheKey)
    if (existing) return existing

    // Post-dedup: this counts ACTUAL fetches triggered. Re-loading an already
    // -loaded namespace short-circuits at `nsMap.has(namespace)` above, and
    // a concurrent load short-circuits via `pendingPromises`. Growing across
    // route navigations to the SAME namespace = leak (something is clearing
    // the loaded set between navigations).
    if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('i18n.namespaceLoad')

    pendingLoads.update((c) => c + 1)

    const promise = loader(targetLocale, namespace)
      .then((dict) => {
        if (dict) {
          // Same normalization as `messages` / `addMessages`: flat dotted keys
          // expanded, unsafe keys dropped, a store-owned copy. Loader output
          // (often fetched from a CDN) skipped all three.
          nsMap.set(namespace, normalizeDict(dict))
          invalidateResolutions()
          storeVersion.update((c) => c + 1)
          loadedNsVersion.update((c) => c + 1)
        }
      })
      .finally(() => {
        pendingPromises.delete(cacheKey)
        pendingLoads.update((c) => c - 1)
      })

    pendingPromises.set(cacheKey, promise)
    return promise
  }

  const exists = (key: string): boolean => {
    const currentLocale = locale.peek()

    let namespace = defaultNamespace
    let keyPath = key
    const colonIndex = key.indexOf(':')
    if (colonIndex > 0) {
      namespace = key.slice(0, colonIndex)
      keyPath = key.slice(colonIndex + 1)
    }

    return localeChain(currentLocale).some(
      (loc) => lookupKey(loc, namespace, keyPath) !== undefined,
    )
  }

  const addMessages = (loc: string, messages: TranslationDictionary, namespace?: string): void => {
    const ns = namespace ?? defaultNamespace
    const nsMap = getNamespaceMap(loc)
    const existing = nsMap.get(ns)

    if (existing) {
      deepMerge(existing, nestFlatKeys(messages))
    } else {
      // Store-owned copy — external mutation cannot corrupt the store.
      nsMap.set(ns, normalizeDict(messages))
    }

    invalidateResolutions()
    storeVersion.update((c) => c + 1)
    loadedNsVersion.update((c) => c + 1)
  }

  return {
    t,
    translate,
    n,
    d,
    rt,
    l,
    dir,
    locale,
    timeZone,
    loadNamespace,
    isLoading,
    loadedNamespaces,
    exists,
    addMessages,
    availableLocales,
  }
}
