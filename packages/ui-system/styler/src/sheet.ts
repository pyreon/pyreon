/**
 * StyleSheet manager. Handles CSS rule injection, hash-based deduplication,
 * SSR buffering, client-side hydration, bounded cache, and @layer support.
 *
 * Media queries (@media), @supports, and @container blocks nested inside
 * component CSS are automatically extracted into separate top-level rules.
 */
import { hash } from './hash'
import { clearNormCache } from './resolve'
import { closeCSS, type LayeredRule, scan, splitAtRules } from './split-at-rules'

/**
 * The framework's cascade-layer order, lowest first:
 *
 * - `elements`: base layout of `@pyreon/elements` primitives;
 * - `rocketstyle`: a component's own `.theme()` / dimension styles;
 * - `instance`: a per-instance `css` prop (`<Grid css="…" />`), so the value
 *   passed at the call site beats the component's theme for the same property.
 *
 * Emitted exactly ONCE per stylesheet: `mount()` on the client, and the SSR
 * outputs (`getStyleTag` / `getStyles` / the streaming flush) on the server.
 * Unlayered author CSS still beats every layer.
 */
export const LAYER_ORDER = ['elements', 'rocketstyle', 'instance'] as const
// A literal, not `LAYER_ORDER.join(...)`: a module-level call is kept by
// bundlers in every import of this package (`useTheme` alone paid for it).
// `layer-order.test.ts` asserts it matches `LAYER_ORDER`.
export const LAYER_ORDER_STATEMENT = '@layer elements, rocketstyle, instance;'

/** What a name from `keyframes` starts with. */
export const KEYFRAMES = 'pyr-kf-'


/**
 * A single `@layer <name>? { <inner> }` BLOCK spanning the whole (trimmed)
 * rule. The name is optional — anonymous `@layer { … }` blocks are valid CSS
 * (each use creates a distinct unnamed layer).
 */
const LAYER_BLOCK_RE = /^@layer(?:\s+[A-Za-z0-9_.-]+)?\s*\{([\s\S]*)\}$/
/** The `@layer a, b;` layer-ORDERING statement form (no block). */
const LAYER_STATEMENT_RE = /^@layer\s[^{}]*;$/
/** Conditional group rules whose body can legally nest `@layer` blocks. */
const GROUP_RULE_RE = /^@(?:media|supports|container)[\s(]/

/**
 * Flatten every `@layer <name>?{ … }` block to its inner rules, recursively.
 * Used by `insertGlobal` when @layer is unsupported (happy-dom / older
 * engines) so pre-wrapped global CSS (e.g. a user-authored
 * `createGlobalStyle` reset written into `@layer rocketstyle{…}`) still
 * lands in the DOM via source order instead of being dropped with a
 * per-rule DOMException. Handles multiple SIBLING blocks (split at the top
 * level first), NESTED blocks (recurse into each block's inner content),
 * anonymous blocks, and `@layer` blocks nested INSIDE conditional group
 * rules (@media/@supports/@container) — the group wrapper is preserved:
 * `@media X{@layer y{RULES}}` → `@media X{RULES}`. A layer-ORDERING
 * statement (`@layer a, b;`) is meaningless once the blocks are flattened
 * (there are no layers left to order), so it is dropped WITH a dev warning
 * naming the cascade-order loss — never silently.
 * A `split` fn is injected so this reuses the sheet's own rule splitter.
 * Bounded by real CSS nesting depth (≤ a handful in practice).
 * Exported for white-box tests only — NOT part of the public API (not
 * re-exported from index.ts).
 */
export function unwrapLayers(cssText: string, split: (s: string) => string[]): string[] {
  const out: string[] = []
  for (const rule of split(cssText)) {
    const block = LAYER_BLOCK_RE.exec(rule)
    if (block) {
      out.push(...unwrapLayers(block[1]!, split))
      continue
    }
    if (LAYER_STATEMENT_RE.test(rule)) {
      if (process.env.NODE_ENV !== 'production') {
        // oxlint-disable-next-line no-console
        console.warn(
          `[styler] @layer is unsupported in this environment — dropped the layer-ordering statement "${rule}" while flattening. The cascade priority it declared is lost; flattened rules fall back to plain source order.`,
        )
      }
      continue
    }
    if (rule.includes('@layer') && GROUP_RULE_RE.test(rule)) {
      // `@layer` nested INSIDE a conditional group rule — unwrap the layer
      // blocks while keeping the group wrapper. Without this descent, the
      // group rule inserts "successfully" with an EMPTY body (the engine
      // drops the unknown @layer child) and its rules vanish silently.
      const open = rule.indexOf('{')
      const inner = unwrapLayers(rule.slice(open + 1, rule.length - 1), split)
      out.push(`${rule.slice(0, open).trim()}{${inner.join('')}}`)
      continue
    }
    out.push(rule)
  }

  return out
}


/**
 * Split CSS text into individual top-level rules.
 * `CSSStyleSheet.insertRule()` only accepts one rule at a time.
 *
 * Reads the text with `scan`, so a brace in a string, a comment, a `url(…)`
 * token, parentheses or an escape does not split a rule. Also emits
 * semicolon-terminated at-STATEMENTS (`@layer a, b;`,
 * `@import …;`, `@namespace …;`, `@charset …;`) as their own slices — a
 * brace-only splitter swallowed them everywhere, silently corrupting the
 * user's cascade order even on modern @layer-supporting browsers.
 * Unbalanced/unparseable trailing input (a missing close brace) is named
 * in a dev warning instead of vanishing.
 * Exported for white-box tests only — NOT part of the public API.
 */
export function splitTopLevelRules(cssText: string): string[] {
  const rules: string[] = []
  let start = 0

  scan(cssText, (char, i) => {
    if (char === '}') rules.push(cssText.slice(start, i + 1).trim())
    else if (char === ';') {
      // Also where a `}` closes nothing: dropped with the text in front of it.
      // Semicolon-terminated at-STATEMENT — a real rule with no braces.
      // Non-@ content before a top-level `;` is invalid CSS (a stray
      // declaration outside any block) — dropped, matching browser error
      // recovery; without the reset it would prefix (and break) the NEXT
      // rule's insertRule.
      const stmt = cssText.slice(start, i + 1).trim()
      if (stmt[0] === '@') rules.push(stmt)
    } else return
    start = i + 1
  })

  if (process.env.NODE_ENV !== 'production') {
    // Unbalanced input (`.x{` missing its close brace) leaves a non-empty
    // tail that never became a rule — previously EVERYTHING from the
    // unclosed rule on was dropped with zero signal. Name it in dev.
    // Strip comments (incl. an unterminated trailing one) before judging.
    const tail = cssText
      .slice(start)
      .replace(/\/\*[\s\S]*?(?:\*\/|$)/g, '')
      .trim()
    if (tail) {
      // oxlint-disable-next-line no-console
      console.warn(
        `[styler] splitRules: dropped unparseable trailing CSS (missing a closing brace?): "${tail.slice(0, 120)}"`,
      )
    }
  }

  return rules
}

// Dev-time counter sink — see styler/resolve.ts for the contract.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

// Dev-mode gates in this file are the bare `process.env.NODE_ENV !==
// 'production'` form — the bundler-agnostic library standard (every consumer
// bundler define-replaces it; enforced by `pyreon/no-process-dev-gate`). NOT
// `typeof process` (dead in Vite browser bundles) and NOT `import.meta.env.DEV`
// (Vite/Rolldown-only — silent in a Webpack/esbuild/Bun consumer).
const PREFIX = 'pyr'
const ATTR = 'data-pyreon-styler'
/** Where the rules go on a page from the server that has none and links stylesheets (`stylerPlace` of `@pyreon/server`). */
const PLACE = 'meta[name="pyreon-styler"]'
/** Marks the element of the root variables: see `setRootVariables`. */
const VARS_ATTR = 'data-pyreon-vars'
/** The rules of a streamed page, one element for each part that has some. */
const STREAMED = `style[data-pyreon-stream]:not([${VARS_ATTR}])`
const DEFAULT_MAX_CACHE_SIZE = 10000

/** The server writes a `<style>`. A static page can have the CSS in a file. */
type RootVarsElement = HTMLStyleElement | HTMLLinkElement

/** The sheet of an element, if its rules can be changed: the browser hides the ones of a file from another origin. */
const sheetOf = (el: RootVarsElement | null): CSSStyleSheet | null | undefined => {
  try {
    return el?.sheet?.cssRules && el.sheet
  } catch {
    return null
  }
}

export interface StyleSheetOptions {
  /**
   * Register `globalThis.__PYREON_STYLER_FLUSH__` (streaming-SSR delta flush)
   * for THIS instance. Only the package's `sheet` singleton sets it —
   * `createSheet()` per-request instances must not clobber the global.
   */
  registerSSRFlush?: boolean
  /** Maximum number of cached rules before eviction (default: 10000). */
  maxCacheSize?: number
  /** CSS @layer name to wrap scoped rules in. */
  layer?: string
  /**
   * CSP nonce. When set, the SSR `<style>` tag from `getStyleTag()` carries a
   * `nonce="…"` attribute, and the client `<style>` element created by
   * `mount()` gets the same nonce — or the one of the server's element, when
   * this is not set — so a strict `style-src 'nonce-…'` policy
   * (no `'unsafe-inline'`) does NOT block the critical CSS on first paint.
   * Per-request nonces (which rotate per response) are best passed at call time
   * via `getStyleTag(nonce)`, which overrides this default. Client-side CSSOM
   * `insertRule` is exempt from CSP regardless, so this only matters for the
   * SSR-emitted inline `<style>` and the initial client `<style>` element.
   */
  nonce?: string
}

/** Server: the rules of one key. In a request, `rules` is empty once a stream has sent them. */
interface PlacedRules {
  /** The place among the rules of a request: see `pushSSR`. */
  order: number
  rules: readonly string[]
}

/** The order of what is inserted while rendering: after every definition, first come first. */
const RENDERED = 1e9
/** The order of what has no place among the definitions, such as `keyframes`: before all of them. */
const AMBIENT = -1

/** The rules a stream has not sent yet, in their order. Equal places keep the order of their first use. */
const unsentRules = (st: StylerSSRState): string[] =>
  [...st.used.values()].sort((a, b) => a.order - b.order).flatMap((entry) => entry.rules)

/**
 * Per-request SSR accumulation state. Held behind `StyleSheet#_ssr` so it can be
 * scoped to one streaming render (see `_ssr`), preventing two CONCURRENT streams
 * from sharing one record of used and sent rules.
 */
interface StylerSSRState {
  /** The rules a stream has sent, in the order it sent them. */
  sent: string[]
  /**
   * The rules THIS request uses, by cache key (className / keyframe name /
   * global key). The className dedup (`cache`) is per-INSTANCE and lives for the
   * process, so a class an earlier request inserted has to reach this request's
   * page through its own record.
   *
   * It lives as long as the request: a request bag's map dies with it, and the
   * instance state's is cleared by `resetSSRBuffer` / `reset` / `clearAll`. It is
   * deliberately NOT pruned by `evictKeys`: the page already names the class.
   */
  used: Map<string, PlacedRules>
  /** Whether the streaming `@layer` ordering statement was emitted this request. */
  layerDeclEmitted: boolean
  /**
   * This request's root-variables block (`setRootVariables`), emitted AHEAD of
   * every other rule. One slot, replaced, never appended: a theme swap mid-
   * render leaves exactly the latest block.
   */
  rootVars: string
  /** The `rootVars` text the last `takePending()` returned (streaming). */
  rootVarsFlushed: string
}

/** Empty a request's SSR state in place (request boundary / buffer reset). */
const resetSSRState = (st: StylerSSRState): void => {
  st.sent = []
  st.layerDeclEmitted = false
  st.used.clear()
  st.rootVars = ''
  st.rootVarsFlushed = ''
}

const freshSSRState = (): StylerSSRState => ({
  sent: [],
  used: new Map(),
  layerDeclEmitted: false,
  rootVars: '',
  rootVarsFlushed: '',
})

/**
 * The text of a rule, the same for one from the server and one of the client. The
 * server writes no `<` that opens a tag (`getStyleTag`, and `styleText` of a stream),
 * and a browser gives a custom property back as it was written, escapes included.
 */
const textOf = (rule: CSSRule): string => rule.cssText.replace(/\\3c |<[ \\]/g, '<')

/**
 * What a component's rule is cached under and its class is hashed from. It holds
 * everything that changes the rule: the CSS text, the layer it is wrapped in, and
 * the class of the level `below`, which its place depends on (`insertLevels`).
 * The layer that was asked for, also where the browser does not support `@layer`:
 * the server cannot know that, and both have to name the class the same.
 */
const ruleKey = (cssText: string, layer: string | undefined, below = ''): string =>
  cssText + (layer ? `\0L:${layer}` : '') + (below ? `\0B:${below}` : '')

/**
 * The CSS of one level of `styled(styled('a'))`, the layer it asks for, and its
 * place among the definitions when no prop changes it (`nextDefinition`).
 */
export type StyledLevel = readonly [cssText: string, layer?: string | undefined, order?: number | undefined]

const classOf = (key: string): string => `${PREFIX}-${hash(key)}`

/** Starts the classes of `hold`, so that no class of a component is one of them. */
const HELD = `${PREFIX}-_`

// The `<style>` elements that have a sheet. A second sheet on the page shares the
// element, and must not remove what the first one counts on.
const taken = /* @__PURE__ */ new WeakSet<RootVarsElement>()

/**
 * A CSS sheet without an element, for a page whose policy refuses the `<style>` of a
 * script (`style-src 'self'`, no nonce). It comes after every sheet of the document.
 */
const adopt = (doc: Document): CSSStyleSheet => {
  const sheet = new CSSStyleSheet()
  doc.adoptedStyleSheets.push(sheet)

  return sheet
}

export class StyleSheet {
  // Every key that has its rules in this sheet, in the order they were written, with
  // the class of the level below (`insertLevels`): '' when there is none, `undefined`
  // for a rule of the server's page that no component of this page has asked for yet.
  private cache = new Map<string, string | undefined>()
  private insertCache = new Map<string, string>()
  // Reverse index: cache key (className / keyframe name / global key) →
  // the insertCache keys that resolve to it. Lets eviction drop the
  // (large) cssText-keyed insertCache entries in lockstep with `cache`,
  // instead of letting them grow unbounded for the process lifetime.
  private icKeysByClass = new Map<string, Set<string>>()
  // Reverse index: cache key → the top-level CSSRule objects it inserted
  // into the live sheet. Object references survive `deleteRule()`
  // reindexing (only the numeric index shifts), so eviction can locate
  // and remove the exact DOM rules without fragile index bookkeeping.
  private domRules = new Map<string, CSSRule[]>()
  // Gets the new rules. A browser always has one (`mount`), the server has none.
  private sheet: CSSStyleSheet | null = null
  // Client only: every sheet with rules of this one. The parts of a streamed
  // page, then `sheet`, which gets all new rules.
  private sheets: CSSStyleSheet[] = []
  // The `<style>` element backing `sheet` (client only) — its document is the
  // one the live-DOM eviction guard scans.
  private styleEl: HTMLStyleElement | null = null

  // Per-request SSR accumulation state, reached ONLY through `_ssr`. `used` holds
  // the rules for `getStyleTag()` (SSG / string SSR), and a stream moves them to
  // `sent` when it emits a `<style>` inline per Suspense boundary. Under a per-request styler scope (runtime-server, concurrent
  // streaming) these live on the request bag; otherwise on this instance object.
  // Inlined rather than `= freshSSRState()`. A class FIELD initializer that
  // calls a function is a call the bundler cannot prove pure, and that defeats
  // the `/* @__PURE__ */` on the `sheet` singleton below — measured under the
  // pinned bun (1.3.14), a `useTheme`-only import went 1148 -> 4412 gz because
  // the whole StyleSheet class stopped shaking away. Object and `new Set()`
  // literals are special-cased as pure, so the same state written inline costs
  // nothing. `freshSSRState()` is still used from METHOD bodies, where a call
  // is not part of the construction the annotation is about.
  private readonly _instanceSSR: StylerSSRState = {
    sent: [],
    used: new Map(),
    layerDeclEmitted: false,
    rootVars: '',
    rootVarsFlushed: '',
  }

  // Client only: the root variables that are applied (`setRootVariables`), and
  // the CSS sheet that holds them. Both are unset until the first call.
  private rootVarsCss: string | undefined
  private rootVarsSheet: CSSStyleSheet | undefined

  // SSR only: the final rule text per cache key, so a request whose render
  // references a class the instance-wide `cache` already knows can still push
  // that class's rules into ITS OWN buffer (see `StylerSSRState.used`). `order`
  // is the lowest one that a user of the key has given: see `pushSSR`.
  // Evicted in lockstep with `cache` (`evictKeys`) and cleared with it.
  private ssrRules = new Map<string, PlacedRules>()

  // SSR only: cache keys whose rules belong to EVERY request rather than to the
  // render that happened to insert them — `@keyframes` and static
  // `createGlobalStyle` CSS. Both are inserted ONCE, at module evaluation
  // (`keyframes\`…\`` / `createGlobalStyle\`…\`` at a module's top level),
  // and nothing re-inserts them per render, so a request-scoped buffer (see
  // `_ssr`) would carry them only for the request that happened to evaluate
  // the module first. A scoped read (`getStyleTag` / `getStyleRules` /
  // `getStyles` / `flushSSRPending`) therefore adds them to the request's own
  // rules, each at its order (see `pushSSR`). Bounded by the number of
  // distinct keyframes/global bodies the app declares; cleared with `cache`.
  private ambient = new Map<string, number>()

  // Client only: the rules of the server's `<style>` that belong to no component
  // and to no `keyframes`. `insertGlobal` takes its own out of it. The browser
  // builds `cssText` on every read, so the text is kept once it was needed.
  private serverRules: { rule: CSSRule; text?: string }[] = []

  // Keys eviction must never drop, with a hold count. Two owners:
  //  - DEFINITION-owned rules that nothing re-inserts: `@keyframes` and static
  //    (`ambient`) `createGlobalStyle` CSS, inserted once at module evaluation.
  //    Held forever (count never released) — bounded by the number of
  //    keyframes/global definitions the app declares.
  //  - A mounted dynamic `createGlobalStyle` (client only): held for the
  //    component's lifetime via `retain()`, released on unmount.
  // Class rules are NOT held here: what protects them is the live-DOM check in
  // `evictIfNeeded` (an element still carries the class) and the revalidation
  // every upper cache does on a hit (`isLive`). Cleared with `cache`.
  private held = new Map<string, number>()

  /**
   * Bumped whenever a key of a component LEAVES `cache` (eviction, `reset`,
   * `clearCache`, `clearAll`; no cache keeps a class of `hold`). Caches above
   * the sheet hand class names out without calling
   * `insert()`; while this is 0 nothing was ever removed, so every name they
   * hold is still live and `isLive` needs no lookup.
   */
  private removals = 0
  private evictScheduled = false

  /**
   * The active SSR state — request-scoped when a streaming render is in flight,
   * else this instance's own. runtime-server (which owns the request lifecycle
   * and can use AsyncLocalStorage — the styler is browser-safe and cannot import
   * `node:async_hooks`) exposes an OPAQUE per-request bag via
   * `globalThis.__PYREON_STYLER_REQUEST_STATE__`; the styler owns the shape and
   * stashes it under one key. With no scope active (SSG, direct callers, the
   * client — where SSR pushes never run) it returns the instance state, exactly
   * as before. This is what stops two concurrent streams from sharing one
   * record (request A's flush marking request B's rules as sent).
   */
  private get _ssr(): StylerSSRState {
    // `typeof`, not `?.()`: in a browser, markup with this `id` makes the
    // global an element (named access on Window), and `reset()` runs there.
    const requestState = (globalThis as { __PYREON_STYLER_REQUEST_STATE__?: unknown })
      .__PYREON_STYLER_REQUEST_STATE__
    const bag =
      typeof requestState === 'function'
        ? (requestState as () => Record<string, unknown> | undefined)()
        : undefined
    if (bag) {
      let s = bag.__pyreonStylerSSR as StylerSSRState | undefined
      if (!s) {
        s = freshSSRState()
        bag.__pyreonStylerSSR = s
      }

      return s
    }

    return this._instanceSSR
  }

  /** Record a key as ambient (see `ambient`) and use it. The first definition decides the order. SSR only. */
  private addAmbient(key: string, order: number): void {
    if (!this.ambient.has(key)) this.ambient.set(key, order)
    this.pushSSR(key, order)
  }

  /**
   * The active SSR state, for a READ. Unscoped (instance state — SSG legacy
   * callers, the collapse resolver, direct `renderToString` users): the rules it
   * holds. Request-scoped: every ambient rule is part of the request too.
   */
  private readSSR(): StylerSSRState {
    const st = this._ssr
    if (st !== this._instanceSSR) this.ambient.forEach((order, key) => this.pushSSR(key, order))

    return st
  }

  /** The rules of the active request in their order, behind its root variables (`setRootVariables`). */
  private collectedRules(): string[] {
    const st = this.readSSR()
    const own = [...st.sent, ...unsentRules(st)]
    if (st.rootVars) own.unshift(st.rootVars)

    return own
  }

  /**
   * Mark a cache key (className, keyframe name, global key) as USED by the
   * render in progress, so its rules land in the active request's SSR buffer.
   * It takes what `insertLevels` returns, several classes included.
   *
   * The styler's own caches above the sheet — the static-component class
   * computed once at `styled()` time, `styled`'s rocketstyle/`$element` class
   * caches, CPSE's shape cache — return a className WITHOUT calling
   * `insert()`, which is what used to push rules into the buffer. Under a
   * per-request scope that meant a request rendering an already-cached class
   * shipped the class name with no CSS; unscoped, it meant every page carried
   * every rule any earlier page had inserted (the cross-request CSS leak).
   * Every render site that hands out a cached className calls this instead.
   * A no-op on the client.
   *
   * `order` is the place of a static component among the definitions: see `pushSSR`.
   */
  markUsed(key: string, order?: number): void {
    if (this.isSSR && key) for (const name of key.split(' ')) this.pushSSR(name, order)
  }

  private isSSR: boolean
  private maxCacheSize: number
  private layer: string | undefined
  private nonce: string | undefined
  private supportsLayer = false

  constructor(options: StyleSheetOptions = {}) {
    this.maxCacheSize = options.maxCacheSize ?? DEFAULT_MAX_CACHE_SIZE
    this.layer = options.layer
    this.nonce = options.nonce
    this.isSSR = typeof document === 'undefined'
    if (!this.isSSR) this.mount()
    // Streaming-SSR flush hook, singleton-only (`registerSSRFlush` is set by
    // the `sheet` export below; `createSheet()` instances must NOT clobber the
    // global). Registration lives in the constructor — not at module top
    // level — so it exists exactly when the singleton is retained: the
    // top-level form referenced `sheet` unconditionally, which pinned the
    // whole sheet engine into every consumer bundle (a `typeof document`
    // guard is NOT statically foldable, so browser bundles paid it too; even
    // `useTheme`-only imports cost ~6.1KB gz). A styling-free app has nothing
    // to flush, so dropping the registration with the sheet is correct.
    if (options.registerSSRFlush && this.isSSR) {
      ;(
        globalThis as { __PYREON_STYLER_FLUSH__?: () => readonly [variables: string, rules: string] }
      ).__PYREON_STYLER_FLUSH__ = () => this.takePending()
      // Non-streaming (string-mode) SSR twin of the flush hook above.
      //
      // `renderPage` (@pyreon/server) is the ONE choke point every string-mode
      // SSR render passes through — the production `createHandler`, zero's dev
      // SSR middleware, and zero's SSG prerender entry all call it. Only the
      // SSG entry ever passed `collectStyles`, so the other two shipped HTML
      // carrying styler class names with NO `<style>` tag at all: correct final
      // DOM, unstyled first paint. Registering the collector here lets
      // renderPage default to it, so a consumer cannot forget to wire it —
      // which is what the per-call-site approach could not guarantee.
      //
      // Deliberately NOT used by the streaming pipeline: that path drives the
      // buffer through the hook above and emits per-boundary tags. The two are independent (`getStyleTag()` marks nothing as
      // sent), so a mixed process — a streaming app with an `isr`
      // route forced to string mode — stays correct on both paths.
      ;(
        globalThis as { __PYREON_STYLER_COLLECT__?: (nonce?: string) => string }
      ).__PYREON_STYLER_COLLECT__ = (nonce?: string) => this.getStyleTag(nonce)
    }
  }

  private mount() {
    // SSR guard: the constructor only calls mount() when !this.isSSR, but
    // keep the guard in-method so it's self-evidently SSR-safe regardless
    // of caller (matches `this.isSSR = typeof document === 'undefined'`).
    // Unreachable in practice (the only caller already gates on !isSSR), so
    // the early-return arm is never taken — ignored for coverage.
    /* v8 ignore next */
    if (this.isSSR) return
    // Reuse existing <style> tag from SSR hydration
    const served = document.querySelector<HTMLStyleElement>(`style[${ATTR}]`)
    const place = document.head.querySelector<HTMLElement>(PLACE)
    // The browser empties the attribute under a policy, so that no selector reads it. The property keeps it.
    this.nonce ??= (served ?? place)?.nonce
    const el = served ?? document.head.insertBefore(this.createStyle(document, ATTR), place)
    const mine = !taken.has(el)
    // Refused by the policy: on a page whose rules are in a file (`ssg.cssMode: 'asset'`)
    // they go there, which a script may do. It is the place that the element would have.
    const own = el.sheet ?? sheetOf(document.querySelector(`link[${ATTR}]`)) ?? adopt(document)
    this.styleEl = el
    this.sheet = own
    // The styles of a streamed page are in tags of their own, in front of this one.
    for (const { sheet } of [...document.querySelectorAll<HTMLStyleElement>(STREAMED), { sheet: own }]) {
      if (!sheet) continue
      this.sheets.push(sheet)
      for (const rule of sheet.cssRules) {
        if (!this.hydrateRule(rule, mine ? rule : null) && mine) this.serverRules.push({ rule })
      }
    }

    taken.add(el)

    // Inject CSS @layer ordering for the framework's cascade (`LAYER_ORDER`):
    // `elements` (base layout primitives) < `rocketstyle` (themed component
    // styles) < `instance` (a per-instance `css` prop). The explicit ordering
    // declaration makes each layer override the ones before it regardless of
    // source order, while media queries within each layer still work
    // correctly (media conditions are evaluated within each layer
    // independently).
    //
    // Previously this used a single `@layer pyreon` which put
    // rocketstyle and elements in the same layer, relying on source
    // order. That broke when Elements were rendered WITHOUT a layer
    // (unlayered CSS always wins over layered CSS per the cascade
    // spec), making rocketstyle themes unable to override element
    // base styles.
    try {
      if (own.cssRules[0]?.cssText !== LAYER_ORDER_STATEMENT) own.insertRule(LAYER_ORDER_STATEMENT, 0)
      this.supportsLayer = true
    } catch {
      // @layer not supported — falls back to source order
    }
  }

  private createStyle(doc: Document, attr: string): HTMLStyleElement {
    const el = doc.createElement('style')
    el.setAttribute(attr, '')
    // CSP: tag the client <style> with the nonce so a strict
    // `style-src 'nonce-…'` policy admits the element. (CSSOM insertRule
    // mutations are CSP-exempt regardless — this covers the element itself.)
    if (this.nonce) el.setAttribute('nonce', this.nonce)

    return el
  }

  /**
   * Take over a rule of the server's `<style>`: its class or keyframes are there,
   * so `insert` does not write them again. The rule can be inside any block
   * (`@layer`, `@media`, …), and the class names the layer it was asked for.
   * Only the exact selector of `insert` counts: a global rule may name a
   * generated class without being its rule. `top` is what eviction removes. It is
   * `null` when that block holds other rules too, or belongs to another sheet.
   *
   * Returns whether the rule belongs to a component or to `keyframes`.
   */
  private hydrateRule(rule: CSSRule, top: CSSRule | null): boolean {
    const { cssRules, name, selectorText } = rule as CSSStyleRule & CSSKeyframesRule
    if (name?.startsWith(KEYFRAMES)) {
      this.cache.set(name, '')
      this.held.set(name, 1)

      return true
    }
    if (selectorText) {
      const className = /^\.(pyr-\w+)$/.exec(selectorText)?.[1]
      if (className) {
        this.cache.set(className, undefined)
        this.trackDomRule(className, top)
      }

      // `.pyr-1:hover` is a rule of the component too.
      return selectorText.startsWith(`.${PREFIX}-`)
    }
    let known = false
    for (const inner of cssRules ?? []) known = this.hydrateRule(inner, cssRules.length > 1 ? null : top) || known

    return known
  }

  /** Record that `icKey` resolves to `cacheKey` (for lockstep eviction). */
  private trackIcKey(cacheKey: string, icKey: string): void {
    let s = this.icKeysByClass.get(cacheKey)
    if (!s) {
      s = new Set()
      this.icKeysByClass.set(cacheKey, s)
    }
    s.add(icKey)
  }

  /** Record a top-level CSSRule this `cacheKey` inserted into the sheet. */
  private trackDomRule(cacheKey: string, ref: CSSRule | null | undefined): void {
    if (!ref) return
    let a = this.domRules.get(cacheKey)
    if (!a) {
      a = []
      this.domRules.set(cacheKey, a)
    }
    a.push(ref)
  }

  /**
   * Evict the given cache keys across ALL three storage layers:
   * the `cache` Map, the cssText-keyed `insertCache` Map, and the live
   * DOM rules. Without the latter two, `maxCacheSize` bounded only the
   * smallest of the three — `insertCache` keys (full CSS text) and the
   * `<style>` tag's `cssRules` grew unbounded for the app's lifetime,
   * which is the actual memory leak this method exists to prevent.
   */
  private evictKeys(keys: Iterable<string>): void {
    const ruleRefs = new Set<CSSRule>()
    for (const key of keys) {
      this.cache.delete(key)
      this.ssrRules.delete(key)
      const ics = this.icKeysByClass.get(key)
      if (ics) {
        for (const ic of ics) this.insertCache.delete(ic)
        this.icKeysByClass.delete(key)
      }
      const refs = this.domRules.get(key)
      if (refs) {
        for (const r of refs) ruleRefs.add(r)
        this.domRules.delete(key)
      }
    }
    for (const sheet of this.sheets) {
      // Descending walk: deleting at i never shifts a not-yet-visited
      // lower index, so identity matching stays correct mid-loop.
      for (let i = sheet.cssRules.length - 1; i >= 0 && ruleRefs.size > 0; i--) {
        if (ruleRefs.delete(sheet.cssRules[i] as CSSRule)) {
          try {
            sheet.deleteRule(i)
          } catch {
            // Rule already gone (e.g. external clearAll) — ignore.
          }
        }
      }
    }
  }

  /**
   * Evict the oldest entries once the cache exceeds `maxCacheSize`.
   *
   * A rule is evictable only if nothing still uses it:
   *  - `held` keys (keyframes, static globals, mounted dynamic globals) never;
   *  - on the CLIENT, a class some element in the document still carries
   *    never — dropping it would unstyle a mounted element that no cache can
   *    repair. One `[class]` scan per eviction batch (a batch frees 10% of
   *    the cap, so the scan amortizes over that many inserts).
   *
   * The client pass is DEFERRED to a microtask: a render hands out cached
   * class names to elements that are still detached while the render runs,
   * and the DOM scan can only see them once the synchronous mount has
   * attached them. The server needs no deferral — a request copies a rule's
   * text into its own buffer the moment it uses the key (`pushSSR`).
   *
   * Upper caches that still map to an evicted name revalidate on their next
   * hit (`isLive`) and re-insert, so eviction never leaves a dangling name.
   *
   * A rule goes together with the ones of the levels above it (`insertLevels`):
   * written again, it would stand behind them.
   */
  private evictIfNeeded() {
    if (this.cache.size <= this.maxCacheSize) return
    if (this.isSSR) {
      this.evictNow(null)
      return
    }
    if (this.evictScheduled) return
    this.evictScheduled = true
    queueMicrotask(() => {
      this.evictScheduled = false
      if (this.cache.size > this.maxCacheSize) this.evictNow(this.liveDomClasses())
    })
  }

  /** Class names (`pyr-…`) carried by any element in this sheet's document. */
  private liveDomClasses(): Set<string> {
    const live = new Set<string>()
    // The sheet's own document (client-only path: `mount()` set the element).
    const doc = this.styleEl?.ownerDocument
    /* v8 ignore next -- defensive: only the client schedules this scan */
    if (!doc) return live
    const els = doc.querySelectorAll('[class]')
    for (let i = 0; i < els.length; i++) {
      const list = (els[i] as Element).classList
      for (let j = 0; j < list.length; j++) {
        const c = list[j] as string
        if (c.startsWith(PREFIX)) live.add(c)
      }
    }

    return live
  }

  private evictNow(live: Set<string> | null): void {
    // Map iteration order is insertion order — delete the oldest 10% that
    // nothing uses.
    // Down to 90% of the cap. Synchronously (server) the overflow is 1, so
    // this is the classic 10% batch; a deferred client pass may run after a
    // whole burst of inserts and must take the cache back under the cap.
    const toDelete = this.cache.size - this.maxCacheSize + Math.floor(this.maxCacheSize * 0.1)
    const evicted = new Set<string>()
    for (const [key, below] of this.cache) {
      if (this.held.has(key) || live?.has(key)) continue
      // Nobody has said yet which level of a component a rule of the server's page is.
      if (evicted.size < toDelete || below === undefined || evicted.has(below)) evicted.add(key)
    }
    this.removals += evicted.size
    this.evictKeys(evicted)
  }

  /**
   * Whether a class name an upper cache is about to hand out still has its
   * rule in this sheet. Every cache above the sheet (styled's rocketstyle /
   * `$element` class caches, static components, CPSE's shape cache) must ask
   * before returning a cached name — a `false` means "re-resolve and
   * re-insert". O(1); a constant `true` until the first removal ever.
   *
   * Of the classes of several levels (`insertLevels`) the last one answers: its rule
   * is there only while those below it are.
   */
  isLive(key: string): boolean {
    return this.removals === 0 || key === '' || this.cache.has(key.slice(key.lastIndexOf(' ') + 1))
  }

  /**
   * Hold `key` against eviction until the returned release is called. Used by
   * a mounted dynamic `createGlobalStyle`, whose rules no element carries (so
   * the live-DOM check cannot see them). Refcounted: two mounts of the same
   * CSS hold it twice. The release is idempotent.
   */
  retain(key: string): () => void {
    this.held.set(key, (this.held.get(key) ?? 0) + 1)
    let released = false
    return () => {
      if (released) return
      released = true
      const n = (this.held.get(key) ?? 0) - 1
      if (n > 0) this.held.set(key, n)
      else this.held.delete(key)
    }
  }

  /**
   * A class for CSS whose variants depend on the visitors and not on the code,
   * such as the variables of a theme that a visitor chooses. `insert` keeps a
   * rule for the next use. This one ends with its users:
   *
   * - in the browser, `release` drops the rule when nobody else holds the class
   *   and no element carries it any more. An element that is still there, for
   *   example in a leave animation, keeps it as a rule of `insert`, up to
   *   `maxCacheSize`.
   * - on the server, the rule belongs to the active request, and `release` does
   *   nothing. Without a request it stays until `reset`.
   *
   * Equal CSS has one class and one rule. The rule is in no layer. The class is
   * for the element of the caller: a cache must not keep it.
   *
   * @param className the class that an earlier call gave for the SAME text, so
   *   that a long text is not hashed again.
   */
  hold(cssText: string, className: string = HELD + hash(cssText)): { className: string; release: () => void } {
    if (process.env.NODE_ENV !== 'production') this.validateDevCss(cssText)
    if (this.isSSR) {
      const { used } = this._ssr
      if (!used.has(className)) used.set(className, { order: RENDERED, rules: this.rulesOf(cssText, className) })

      return { className, release: () => {} }
    }
    if (!this.cache.has(className)) {
      this.evictIfNeeded()
      this.write(className, this.rulesOf(cssText, className))
    }
    const release = this.retain(className)

    return {
      className,
      release: () => {
        release()
        // The change in progress takes the class off its element, or removes the element.
        if (!this.held.has(className)) queueMicrotask(() => this.drop(className))
      },
    }
  }

  /** Client: remove the rule of a class that `hold` gave, unless somebody uses it. */
  private drop(className: string): void {
    // `mount()` set the element.
    const { ownerDocument } = this.styleEl as HTMLStyleElement
    if (!this.held.has(className) && !ownerDocument.getElementsByClassName(className)[0]) this.evictKeys([className])
  }

  /** The final rules for `cssText` as the class `className`, in `layer`. */
  private rulesOf(cssText: string, className: string, layer?: string | undefined): string[] {
    const selector = `.${className}`
    // Split nested at-rules into separate top-level rules
    const { base, atRules, layered } = splitAtRules(cssText, selector)
    if (base) atRules.unshift(`${selector}{${base}}`)

    // Apply @layer wrapping. In SSR, always apply layers (output goes to real
    // browsers). In client, skip if @layer isn't supported (e.g. happy-dom in
    // tests). Hoisted `@layer <name>{…}` blocks from the CSS go into their own layer.
    return this.layerRules(atRules, layered, this.isSSR || this.supportsLayer ? layer : undefined)
  }

  /** Record a class that is new, and in the browser write its rules. */
  private write(className: string, rules: string[]): void {
    this.cache.set(className, '')
    if (!this.sheet) return
    for (const rule of rules) {
      try {
        const at = this.sheet.insertRule(rule, this.sheet.cssRules.length)
        this.trackDomRule(className, this.sheet.cssRules[at])
      } catch (_e) {
        if (process.env.NODE_ENV !== 'production') {
          // oxlint-disable-next-line no-console
          console.warn('[styler] Failed to insert CSS rule:', rule, _e)
        }
      }
    }
  }

  /**
   * The final rules for one class: the component's own rules wrapped in its
   * layer, then the hoisted `@layer` rules in theirs. Where `@layer` is
   * unsupported (happy-dom, pre-2022 engines) every rule is emitted unwrapped
   * and source order decides, as for the component's own rules.
   */
  private layerRules(rules: string[], layered: LayeredRule[], layerName: string | undefined): string[] {
    const own = layerName ? rules.map((r) => `@layer ${layerName}{${r}}`) : rules
    if (layered.length === 0) return own
    const layersOn = this.isSSR || this.supportsLayer
    for (const l of layered) own.push(layersOn ? `@layer ${l.name}{${l.rule}}` : l.rule)

    return own
  }

  /**
   * The class `insert(cssText, layer)` returns, without injecting anything.
   */
  getClassName(cssText: string, layer = this.layer): string {
    const key = ruleKey(cssText, layer)

    return this.insertCache.get(key) ?? classOf(key)
  }

  // Dedup set for the dev-mode resolved-CSS validator — one warning per
  // unique (finding, snippet) pair, so a hot re-render can't spam the console.
  private warnedInvalidCss = new Set<string>()
  // One warning per sheet for a call still using the removed `boost` argument.
  private warnedStaleInsertArgs = false

  /**
   * Dev-only sanity scan over resolved CSS text — the safety net for the
   * CSS-variables theming mode. Var-leaf theme tokens are plain strings, so
   * legacy JS arithmetic (`t.spacing.small * 2` → `NaN`) and string concat
   * (`t.color.x + '99'` → `var(--px-…)99`) produce silently-invalid CSS
   * that the browser drops. This scan names the offending declaration the
   * moment it reaches the sheet. It ALSO flags `content-visibility: auto`
   * resolved without `contain-intrinsic-size` — a Cumulative Layout Shift
   * footgun the static `pyreon/content-visibility-needs-intrinsic-size`
   * lint rule can't see when the CSS is computed at runtime. Tree-shaken
   * from production (call site is gated on
   * `process.env.NODE_ENV !== 'production'`).
   */
  private validateDevCss(cssText: string): void {
    if (process.env.NODE_ENV === 'production') return
    const found: string[] = []
    if (/[:\s(,]NaN(?:[a-z%]*)?[;\s)}]/.test(`:${cssText};`)) {
      found.push(
        "a 'NaN' value — JS arithmetic on a var()/string theme token? Compose with native CSS calc() instead",
      )
    }
    if (/:\s*(?:undefined|null)[;\s}]/.test(`${cssText};`)) {
      found.push("an 'undefined'/'null' value — a theme token path that does not exist?")
    }
    const malformed = /var\(--[a-zA-Z0-9-]+\)[a-zA-Z0-9#%]/.exec(cssText)
    if (malformed) {
      found.push(
        `a malformed var() concatenation ('${malformed[0]}…') — string-concat on a CSS-variable theme token? Use calc() for math or color-mix() for alpha`,
      )
    }
    // CLS footgun: `content-visibility: auto` reserves NO box without
    // `contain-intrinsic-size`, so the browser estimates the off-screen
    // height then corrects it on render, shifting content below. Linear,
    // ReDoS-safe scans (anchored on a literal property + `:`).
    if (
      /content-visibility\s*:\s*auto\b/i.test(cssText) &&
      !/contain-intrinsic-(?:size|width|height|block-size|inline-size)\s*:/i.test(cssText)
    ) {
      found.push(
        "'content-visibility: auto' without 'contain-intrinsic-size' — the browser estimates the off-screen box height then corrects it on render, shifting content below (CLS). Add 'contain-intrinsic-size: auto <height>'",
      )
    }
    // At-rules that count only at the top level of a stylesheet, at the start of a statement.
    const ignored =
      /(?:^|[;{}])\s*@((?:-\w+-)?keyframes|font-face|property|counter-style|font-feature-values|font-palette-values|position-try|view-transition|page|import|namespace)(?![\w-])/i.exec(
        cssText,
      )?.[1]
    if (ignored) {
      found.push(
        ignored.endsWith('keyframes')
          ? `'@${ignored}', which browsers ignore inside the rule of a component — make the animation with keyframes\`…\` and write its result into 'animation'`
          : `'@${ignored}', which browsers ignore inside the rule of a component — write it in createGlobalStyle\`…\``,
      )
    }
    if (found.length === 0) return
    const key = `${found.join('|')}::${cssText.slice(0, 120)}`
    if (this.warnedInvalidCss.has(key)) return
    this.warnedInvalidCss.add(key)
    // oxlint-disable-next-line no-console
    console.warn(
      `[Pyreon] styler: resolved CSS contains ${found.join(' AND ')}.\n  in: ${cssText.slice(0, 200)}`,
    )
  }

  /**
   * Insert CSS rules for a component. Returns the class name (deterministic, hash-based).
   * Deduplicates: the same CSS text in the same layer always produces the same
   * class name, and its rules are only injected once. The same text in another
   * layer is another rule, so it has its own class.
   *
   * @param cssText - CSS declarations to insert
   * @param insertLayer - CSS @layer to wrap this rule in (e.g. 'rocketstyle').
   *   Used by rocketstyle to ensure wrapper styles override inner component styles
   *   via @layer order (base < rocketstyle) instead of specificity hacks.
   */
  insert(cssText: string, insertLayer?: string, use = true): string {
    if (process.env.NODE_ENV !== 'production') {
      // The old signature was `insert(css, boost, layer, use)`. A JavaScript
      // caller still passing a boolean second argument would silently lose
      // its layer (or wrap the rule in `@layer true`).
      if ((typeof insertLayer === 'boolean' || typeof use === 'string') && !this.warnedStaleInsertArgs) {
        this.warnedStaleInsertArgs = true
        console.warn(
          `[Pyreon] sheet.insert(cssText, insertLayer?, use?) was called with the removed \`boost\` argument (a boolean second argument). The layer is now the SECOND argument: change \`sheet.insert(css, false, 'layer')\` to \`sheet.insert(css, 'layer')\`.`,
        )
      }
    }

    return this.insertLevels([[cssText, insertLayer]], use)
  }

  /**
   * The classes for the CSS of a component and of those it restyles, innermost
   * first and joined by a space: one for each level. A component has the class of
   * `Base` that way, so whatever names that class goes on applying to it.
   *
   * The class of a level is hashed from its CSS and from the class below. So its
   * rule is always written after the one it restyles, also when a level depends on
   * props or an unrelated component has the same CSS. What is written between the
   * two, such as a global style, keeps its place. No level, no class.
   *
   * @internal
   */
  insertLevels(levels: readonly StyledLevel[], use = true): string {
    // Not between two levels, or the server could drop the one that was just used.
    if (this.isSSR) this.evictIfNeeded()
    let below = ''
    let names = ''
    for (const [cssText, layer = this.layer, order] of levels) {
      below = this.insertLevel(cssText, layer, below, use, order)
      names += names ? ` ${below}` : below
    }

    return names
  }

  private insertLevel(cssText: string, layer: string | undefined, below: string, use: boolean, order = RENDERED): string {
    if (process.env.NODE_ENV !== 'production') {
      _countSink.__pyreon_count__?.('styler.sheet.insert')
      this.validateDevCss(cssText)
    }
    // Fast path: skip hash computation on repeated insertions of same CSS text
    const icKey = ruleKey(cssText, layer, below)
    const icHit = this.insertCache.get(icKey)
    const className = icHit ?? classOf(icKey)
    if (icHit) {
      if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('styler.sheet.insert.hit')
    } else {
      if (!this.cache.has(className)) {
        const rules = this.rulesOf(cssText, className, layer)
        this.write(className, rules)
        if (this.isSSR) this.ssrRules.set(className, { order, rules })
        // Only for a new rule: the browser looks for the classes of the whole page.
        else this.evictIfNeeded()
      }
      this.cache.set(className, below)
      this.insertCache.set(icKey, className)
      this.trackIcKey(className, icKey)
    }
    if (this.isSSR) this.pushSSR(className, order, use)

    return className
  }

  /**
   * Add a cache key's rules to the ACTIVE request, once per request. Every
   * SSR-side emit goes through here — the scoped insert, the cache-hit early
   * returns, keyframes and globals — so the per-request dedup is one predicate,
   * not four.
   *
   * `order` puts the rules where the client has them. The client writes the rule
   * of a static component when it is defined, so `styled(Base)` comes after
   * `Base` and wins. A server renders the outer component first, so the order of
   * the renders would let `Base` win. Components with the same CSS share the place
   * of the first definition, also in a request that renders only a later one. So a
   * definition gives its place too, but it is no `use` of the rule.
   */
  private pushSSR(key: string, order = RENDERED, use = true): void {
    const kept = this.ssrRules.get(key)
    if (kept) kept.order = Math.min(kept.order, order)
    if (!use) return
    const { used } = this._ssr
    const known = used.get(key)
    if (known) known.order = Math.min(known.order, kept?.order ?? order)
    else if (kept) used.set(key, { ...kept })
  }

  /** Insert a @keyframes rule. Deduplicates by animation name. */
  insertKeyframes(name: string, body: string): void {
    if (this.cache.has(name)) {
      if (this.isSSR) this.pushSSR(name, AMBIENT)
      return
    }

    this.evictIfNeeded()
    this.cache.set(name, '')
    // Definition-owned: `keyframes` inserts once, at module evaluation, and
    // nothing re-inserts it — so it must never be evicted (see `held`).
    this.held.set(name, 1)

    const rule = `@keyframes ${name}{${closeCSS(body)}}`

    if (!this.sheet) {
      this.ssrRules.set(name, { order: AMBIENT, rules: [rule] })
      this.addAmbient(name, AMBIENT)
    } else {
      try {
        const at = this.sheet.insertRule(rule, this.sheet.cssRules.length)
        this.trackDomRule(name, this.sheet.cssRules[at])
      } catch (_e) {
        if (process.env.NODE_ENV !== 'production') {
          // oxlint-disable-next-line no-console
          console.warn('[styler] Failed to insert @keyframes rule:', rule, _e)
        }
      }
    }
  }

  /**
   * Insert global CSS rules (no wrapper selector). Deduplicates by hash.
   *
   * `ambient` is a static global style, and `order` its place among the
   * definitions: see `pushSSR`.
   */
  insertGlobal(cssText: string, ambient = false, order = AMBIENT): string {
    const h = hash(cssText)
    const key = `global-${h}`
    // A static (`ambient`) global is definition-owned: inserted once at
    // module evaluation, never re-inserted — so it must never be evicted.
    if (ambient && !this.held.has(key)) this.held.set(key, 1)

    if (this.cache.has(key)) {
      if (this.isSSR) this.useGlobal(key, ambient, order)

      return key
    }

    this.evictIfNeeded()
    this.cache.set(key, '')

    // Closed, so the rules after it in the page's <style> stay whole. A text that
    // is not is written as the same rules the client inserts.
    const css = closeCSS(cssText)

    if (!this.sheet) {
      this.ssrRules.set(key, { order: RENDERED, rules: css === cssText ? [css] : splitTopLevelRules(css) })
      this.useGlobal(key, ambient, order)
    } else {
      // When @layer isn't supported (e.g. happy-dom in tests, pre-2022
      // engines), the init probe leaves `supportsLayer` false. The scoped
      // `insert()` path already skips the @layer wrap in that case;
      // `insertGlobal` receives PRE-wrapped content from the caller
      // (user-authored `createGlobalStyle` CSS), so flatten every
      // `@layer <name>?{…}` block — sibling, nested, anonymous, AND nested
      // inside @media/@supports/@container group rules — here too.
      // Otherwise the inner rules (e.g. a global reset) are silently
      // dropped AND every insert warns a DOMException.
      //
      // HONEST CAVEAT — flattening CHANGES cascade semantics; it does not
      // emulate @layer: (a) in a real @layer engine, UNLAYERED rules beat
      // LAYERED ones — flattened rules become unlayered, so they can now
      // WIN specificity ties they were authored to lose; (b) `@layer a, b;`
      // ordering statements are meaningless once flattened and are dropped
      // (dev-warned in unwrapLayers) — rules fall back to plain source
      // order. This is the least-bad fallback (the content lands instead
      // of vanishing), not a faithful one. Apps that must reproduce
      // layer-order inversions in pre-@layer browsers need a different
      // strategy (specificity / source order).
      const rules = this.supportsLayer
        ? splitTopLevelRules(css)
        : unwrapLayers(css, splitTopLevelRules)
      for (const rule of rules) {
        try {
          const at = this.sheet.insertRule(rule, this.sheet.cssRules.length)
          const written = this.sheet.cssRules[at] as CSSRule
          // The browser writes both the same way, so equal text is the same rule.
          // The one from the server stays, at its place among the components.
          const text = textOf(written)
          const known = this.serverRules.findIndex((sent) => (sent.text ??= textOf(sent.rule)) === text)
          if (known >= 0) this.sheet.deleteRule(at)
          this.trackDomRule(key, known < 0 ? written : this.serverRules.splice(known, 1)[0]?.rule)
        } catch (_e) {
          if (process.env.NODE_ENV !== 'production') {
            // oxlint-disable-next-line no-console
            console.warn('[styler] Failed to insert global CSS rule:', rule, _e)
          }
        }
      }
    }

    return key
  }

  /** Server: rules without a class are part of every request (`ambient`) or of the one that renders them. */
  private useGlobal(key: string, ambient: boolean, order = AMBIENT): void {
    if (ambient) this.addAmbient(key, order)
    else this.pushSSR(key)
  }

  /**
   * Returns collected CSS for SSR as a complete `<style>` tag string.
   *
   * @param nonce - CSP nonce to stamp on the `<style>` tag (overrides the
   *   instance `nonce` option). Pass the per-request nonce here so a strict
   *   `style-src 'nonce-…'` policy admits the SSR-inlined critical CSS on first
   *   paint. Omit to fall back to the instance nonce (if any). Quotes in the
   *   nonce are stripped so it can't break out of the attribute.
   */
  getStyleTag(nonce?: string): string {
    const n = nonce ?? this.nonce
    const nonceAttr = n ? ` nonce="${n.replace(/["'<>]/g, '')}"` : ''
    const tag = (attr: string, css: string) =>
      `<style ${attr}=""${nonceAttr}>${css.replace(/<\/style/gi, '<\\/style')}</style>`
    const rules = this.collectedRules()
    // In a tag of their own, which the client takes over: see `setRootVariables`.
    const vars = this._ssr.rootVars ? tag(VARS_ATTR, rules.shift() as string) : ''
    if (rules.length === 0) return vars || tag(ATTR, '')
    // Emit the layer ordering declaration for SSR output so the cascade
    // is correct when the browser parses the SSR HTML. On the client side
    // this ordering is injected via insertRule in mount().
    const layerDecl = rules.some((r) => r.startsWith('@layer '))
      ? LAYER_ORDER_STATEMENT
      : this.layer
        ? `@layer ${this.layer};`
        : ''

    return vars + tag(ATTR, layerDecl + rules.join(''))
  }

  /**
   * Returns the collected SSR rules as a raw array (one entry per
   * top-level rule, already `@layer`-wrapped + class-prefixed exactly as
   * `insert()` produced them). Used by the compile-time rocketstyle
   * collapse resolver: it renders a component under SSR, reads the rules
   * here, and the build emits an idempotent `injectRules()` call so the
   * collapsed `_tpl()` site is self-sufficient (no prior runtime mount
   * needed to populate the sheet). A copy — callers must not mutate the
   * internal buffer.
   */
  getStyleRules(): readonly string[] {
    return this.collectedRules()
  }

  // Client only: the rules of `injectRules` per key. A second injection of the
  // same bundle (the module evaluated again under HMR, or two collapsed call
  // sites that resolve to the same dimension combo) is a no-op instead of
  // duplicate live `cssRules`. The text is kept because the callers inject once
  // (a collapsed module when it is evaluated, a `mode()` pair when its theme
  // resolves), so only the sheet can put the rules back after `clearAll()`.
  // Bounded by the bundles and pairs that the app declares.
  private injectedBundles = new Map<string, readonly string[]>()

  /**
   * Inject pre-resolved CSS rule text (from `getStyleRules()` captured at
   * build time by the rocketstyle-collapse resolver) directly into the
   * live sheet. Unlike `insert()` this does NOT re-hash — the class names
   * are already baked into `rules` and into the collapsed `_tpl()` HTML;
   * re-hashing would produce a different class and break the contract.
   * Idempotent by `key` (the resolver's FNV hash of the bundle).
   */
  injectRules(rules: readonly string[], key: string, ambient = false): void {
    if (!this.sheet) {
      // Every request that renders the bundle needs its rules, also when an
      // earlier one injected them: the text is kept per instance, and `pushSSR`
      // copies it once per request. The `bundle-` prefix keeps a bundle hash
      // from colliding with a className or a user-chosen keyframe name in the
      // shared `ssrRules` map.
      const ssrKey = `bundle-${key}`
      if (!this.ssrRules.has(ssrKey)) this.ssrRules.set(ssrKey, { order: RENDERED, rules: [...rules] })
      this.useGlobal(ssrKey, ambient)

      return
    }
    if (this.injectedBundles.has(key)) return
    this.injectedBundles.set(key, rules)
    this.appendRules(this.sheet, rules)
  }

  /** Client: write whole rules at the end of a live sheet. */
  private appendRules(sheet: CSSStyleSheet, rules: readonly string[]): void {
    for (const rule of rules) {
      try {
        sheet.insertRule(rule, sheet.cssRules.length)
      } catch (_e) {
        if (process.env.NODE_ENV !== 'production') {
          // oxlint-disable-next-line no-console
          console.warn('[styler] Failed to insert rule:', rule, _e)
        }
      }
    }
  }

  /**
   * Set the document's ROOT VARIABLES block (e.g. `:root { --px-…: … }` from
   * `themeToCssVars`). One owned slot per sheet, REPLACED on every call —
   * never appended — so swapping themes A -> B -> A shows A again and the
   * page holds exactly one block however many themes were seen. An empty
   * string removes it. Server side the slot is per request (the active SSR
   * state); `reset()` clears it.
   *
   * The block comes ahead of every other rule, on the server and on the client,
   * so a global style can change a variable of the theme. It has an element of
   * its own: the client takes over the one of the server without having to tell
   * which rules in a shared one are the variables.
   *
   * Use this, not `injectRules`, for any block whose CONTENT changes under a
   * stable identity: `injectRules` is append-only and deduped by key.
   */
  setRootVariables(css: string): void {
    if (this.isSSR) {
      this._ssr.rootVars = css
      return
    }
    if (css === this.rootVarsCss) return
    this.rootVarsCss = css
    const sheet = (this.rootVarsSheet ??= this.openRootVars())
    while (sheet.cssRules.length) sheet.deleteRule(0)
    // Without an element they come after the sheets of the document. In a layer, a
    // global style in one of those still wins.
    this.appendRules(sheet, sheet.ownerNode === null ? [`@layer ${VARS_ATTR}{${css}}`] : splitTopLevelRules(css))
  }

  /**
   * Client: the sheet of the server's root variables, or the one of a new
   * `<style>` in front of the rules. A link that cannot be changed gives its
   * place to the new one.
   */
  private openRootVars(): CSSStyleSheet {
    // `mount()` set the element.
    const rules = this.styleEl as HTMLStyleElement
    const doc = rules.ownerDocument
    const found = doc.querySelector<RootVarsElement>(`[${VARS_ATTR}]`)
    // A second sheet does not take the one of the first.
    const served = found && !taken.has(found) ? found : null
    let el = served
    if (!el || !sheetOf(el)) {
      el = this.createStyle(doc, VARS_ATTR)
      // In front of the link, because a global style can be in a file right behind it.
      // Where the element of the rules was refused, this one stays out of the page.
      if (rules.sheet) (served ?? rules).before(el)
      served?.remove()
    }
    taken.add(el)

    return el.sheet ?? adopt(doc)
  }

  /**
   * Test-only: live `cssRules.length` (0 in SSR). Mirrors runtime-dom's
   * `_tplCacheSize()` test-only-accessor convention; lets injectRules /
   * eviction tests assert without reaching into the private sheet.
   */
  ruleCountForTest(): number {
    return this.sheet?.cssRules.length ?? 0
  }

  /**
   * Clear the SSR rule-capture buffer ONLY. Leaves `cache`,
   * `insertCache`, `icKeysByClass`, `domRules`, and `injectedBundles`
   * intact.
   *
   * Used by the rocketstyle-collapse build-time resolver to isolate
   * per-site rule captures between concurrent renders against the
   * shared singleton sheet (audit #8). Without resetting the buffer
   * between the resolver's render pairs, the `getStyleRules()` slice
   * for site N captures `[...site1Rules, ...site2Rules, ..., siteNRules]`
   * — every FNV key becomes unique per call order, and the cross-site
   * `injectedBundles` runtime dedup at consumer sites silently breaks
   * even when the underlying rule bundles are identical.
   *
   * The buffer is also the record of what the request has, so a className the
   * instance-wide `cache` already knows is pushed AGAIN into the fresh
   * buffer on its next `insert()` (`pushSSR`). What this can NOT do is
   * reach cache layers ABOVE the styler (styled.tsx `classCache` /
   * `elClassCache` keyed on rocketstyle's `$rocketstyle`/`$rocketstate`
   * identity, and rocketstyle's `_rsMemo`), which survive between resolves
   * within a single nested-Vite-SSR lifetime: a second resolve sharing
   * dimension props with a prior one hits the styled-component cache and
   * never calls `sheet.insert()` at all, leaving the just-reset buffer
   * empty for that className. The resolver therefore still needs
   * resolver-level isolation (fresh nested Vite SSR per build) alongside
   * this buffer-reset to keep concurrent captures from interleaving.
   *
   * Internal-use only — NEVER call this from a request-handling path
   * (the per-request `reset()` is the correct shape there, since the
   * request lifecycle is bounded and the styler caches should be
   * dropped wholesale).
   */
  resetSSRBuffer(): void {
    resetSSRState(this._ssr)
  }

  /**
   * Streaming SSR — return CSS rules added to the buffer since the last
   * `flushSSRPending()` call, joined as a raw CSS body (no `<style>`
   * wrapper). Marks them as sent, so subsequent calls return only newer
   * rules. Returns `''` when no new rules.
   *
   * Idempotent: `flushSSRPending()` immediately after
   * another `flushSSRPending()` returns `''` regardless of any prior
   * `getStyleTag()` / `reset()` calls. Everything is new again when
   * the buffer is reset (via `reset()` / `resetSSRBuffer()` /
   * `clearAll()` — request boundaries).
   *
   * NOT meant to be used WITH `getStyleTag()` on the same render —
   * `getStyleTag()` returns ALL buffered rules (SSG / non-streaming
   * SSR).
   */
  flushSSRPending(): string {
    return this.takePending().join('')
  }

  /**
   * What `flushSSRPending` returns, with the root variables apart from the rules,
   * for they have a tag of their own on the page (`setRootVariables`).
   *
   * `@pyreon/runtime-server` calls it while it streams a page, as
   * `globalThis.__PYREON_STYLER_FLUSH__` (set in the constructor on the server):
   * for the `<head>`, and in front of the content of each late boundary. So the
   * renderer does not depend on the styler, and nothing happens without it.
   */
  private takePending(): readonly [variables: string, rules: string] {
    const st = this.readSSR()
    // The root-variables slot, when it changed since the last flush. A theme
    // swapped mid-stream gives a new block, which takes the place of the one
    // that went out, exactly like the client slot's replacement.
    const rootVars = st.rootVars === st.rootVarsFlushed ? '' : st.rootVars
    st.rootVarsFlushed = st.rootVars
    const rules = unsentRules(st)
    if (rules.length === 0) return [rootVars, '']
    st.sent.push(...rules)
    for (const entry of st.used.values()) entry.rules = []
    // Emit the `@layer` ordering declaration ONCE per stream, as soon as it can
    // be decided — then never again (a second declaration is redundant).
    //
    // The bug this guards: the default framework order (`LAYER_ORDER`) used
    // to be gated on the FIRST flush only. A stream whose
    // opening Suspense boundary flushed only keyframes / global CSS (neither is
    // a layered rule) therefore emitted the ordering statement NOWHERE — and if
    // a later boundary carried the first layered rule, its cascade fell back to
    // stream first-appearance order (a `rocketstyle`-before-`elements` arrival
    // then inverts the intended `elements < rocketstyle` cascade). So defer the
    // default order to the FIRST flush that actually carries a layered rule, so
    // the statement precedes it. A CONFIGURED custom `this.layer` still decides
    // upfront on the first flush (its behaviour is unchanged).
    let prefix = ''
    if (!st.layerDeclEmitted) {
      const sliceHasLayered = rules.some((r) => r.startsWith('@layer '))
      if (this.layer) {
        prefix = sliceHasLayered ? LAYER_ORDER_STATEMENT : `@layer ${this.layer};`
        st.layerDeclEmitted = true
      } else if (sliceHasLayered) {
        prefix = LAYER_ORDER_STATEMENT
        st.layerDeclEmitted = true
      }
    }

    return [rootVars, prefix + rules.join('')]
  }

  /**
   * The collected CSS as bare text, for an e-mail or a file. A page that the
   * browser hydrates needs the tags of `getStyleTag()`, which the client takes over.
   */
  getStyles(): string {
    const rules = this.collectedRules()
    if (rules.length === 0) return ''
    const layerDecl = rules.some((r) => r.startsWith('@layer '))
      ? LAYER_ORDER_STATEMENT
      : this.layer
        ? `@layer ${this.layer};`
        : ''

    return layerDecl + rules.join('')
  }

  /**
   * Reset the SSR buffer, the caches and the registry of module-level
   * keyframes / static global styles. For tests and teardown.
   *
   * NOT for server request boundaries: keyframes and static globals are
   * inserted once, at module evaluation, so after a reset every later
   * response ships without them. Request isolation is automatic under
   * `runWithRequestContext` (a per-request styler scope).
   */
  reset(): void {
    if (this.cache.size > 0) this.removals++
    this.held.clear()
    resetSSRState(this._ssr)
    this.ssrRules.clear()
    this.cache.clear()
    this.insertCache.clear()
    this.ambient.clear()
    this.icKeysByClass.clear()
    this.domRules.clear()
  }

  /** Clear the dedup cache. Useful for HMR / dev-time reloads. */
  clearCache(): void {
    if (this.cache.size > 0) this.removals++
    this.held.clear()
    this.cache.clear()
    this.ssrRules.clear()
    this.ambient.clear()
    this.insertCache.clear()
    this.icKeysByClass.clear()
    this.domRules.clear()
    clearNormCache()
  }

  /**
   * Full cleanup: clear the caches and remove the CSS rules from the DOM.
   * Intended for HMR / dev-time reloads where stale styles must be purged.
   *
   * What is written once and cannot be out of date stays: the order of the
   * layers, `keyframes`, the classes of `hold`, the root variables and the
   * bundles of `injectRules`.
   * A static `createGlobalStyle` is written once too, but its old version would
   * go on styling the page: it comes back when its module runs again.
   *
   * Also fires `onSheetClear` subscribers so downstream caches (e.g.
   * `styled.tsx`'s static-component cache) reset alongside the sheet.
   * Without this, stale `StaticStyled` ComponentFn references survive HMR
   * and continue to apply CSS class names that were just deleted from
   * the DOM — observable as missing styles after every hot reload.
   */
  clearAll(): void {
    if (this.cache.size > 0) this.removals++
    this.held.clear()
    this.cache.clear()
    this.ssrRules.clear()
    this.ambient.clear()
    this.insertCache.clear()
    this.icKeysByClass.clear()
    this.domRules.clear()
    clearNormCache()
    resetSSRState(this._ssr)
    this.serverRules = []
    for (const sheet of this.sheets) {
      for (let i = sheet.cssRules.length - 1; i >= 0; i--) {
        const rule = sheet.cssRules[i] as CSSKeyframesRule
        // `keyframes` and `hold` insert once, and the name holds the hash of the
        // content, so the rule is never out of date. It stays, and an animation
        // goes on.
        if (rule.name?.startsWith(KEYFRAMES) || rule.cssText.includes(`.${HELD}`)) this.hydrateRule(rule, rule)
        else sheet.deleteRule(i)
      }
    }
    if (this.sheet) {
      // `mount` declares the order of the layers once.
      if (this.supportsLayer) this.sheet.insertRule(LAYER_ORDER_STATEMENT, 0)
      // Whoever injected the bundles does not do it again. (The root variables are
      // not in this sheet, and stay.)
      for (const rules of this.injectedBundles.values()) this.appendRules(this.sheet, rules)
    }
    fireSheetClearSubscribers()
  }

  /**
   * The class and the full rule text of `insert(cssText, layer)`, without injecting.
   */
  prepare(cssText: string, layer = this.layer): { className: string; rules: string } {
    const className = classOf(ruleKey(cssText, layer))
    const selector = `.${className}`
    const { base, atRules, layered } = splitAtRules(cssText, selector)

    const allRules: string[] = []
    if (base) allRules.push(`${selector}{${base}}`)
    allRules.push(...atRules)

    const finalRules = layer ? allRules.map((r) => `@layer ${layer}{${r}}`) : allRules
    for (const l of layered) finalRules.push(`@layer ${l.name}{${l.rule}}`)

    return { className, rules: finalRules.join('') }
  }

  /** Check if a className is already in the cache. O(1) Map lookup. */
  has(className: string): boolean {
    return this.cache.has(className)
  }

  /** Current number of cached rules. */
  get cacheSize(): number {
    return this.cache.size
  }
}

/** Default singleton sheet for client-side use.
 * No default layer — each consumer specifies their own:
 *   Elements use `{ layer: 'elements' }`
 *   Rocketstyle uses `{ layer: 'rocketstyle' }`
 * The layer ordering `@layer elements, rocketstyle, instance` (`LAYER_ORDER`)
 * is injected in mount() so rocketstyle overrides elements and a per-instance
 * `css` prop overrides both.
 */
// PURE: droppable exactly when NO styling API is used (then no <style> tag
// belongs in the document and no SSR flush is needed). Any real consumer of
// css/styled/keyframes references `sheet` and retains it — construction and
// mount timing are unchanged for them.
export const sheet = /* @__PURE__ */ new StyleSheet({ registerSSRFlush: true })

/**
 * Factory for creating isolated StyleSheet instances.
 * Use in SSR to get per-request isolation.
 */
export const createSheet = (options?: StyleSheetOptions): StyleSheet => new StyleSheet(options)

// ─── onSheetClear subscriber registry ─────────────────────────────────────
//
// Used by `styled.tsx` to reset its static-component cache when the
// singleton sheet is cleared via `clearAll()`. Module-level Set so the
// subscription survives between calls; ports the vitus-labs pattern from
// `connector-styler/sheet.ts:onClear`. Scoped to the singleton sheet —
// per-instance sheets created via `createSheet()` don't fire the hook.
const _sheetClearSubscribers = new Set<() => void>()

const fireSheetClearSubscribers = (): void => {
  for (const cb of _sheetClearSubscribers) cb()
}

/**
 * Subscribe to `sheet.clearAll()`. Fires after the sheet has been
 * fully cleared, so subscribers can drop downstream caches that depend
 * on the sheet's class names being live in the DOM.
 *
 * Returns a disposer for symmetry; in practice subscribers register
 * once at module load and never unsubscribe.
 */
export const onSheetClear = (callback: () => void): (() => void) => {
  _sheetClearSubscribers.add(callback)
  return () => _sheetClearSubscribers.delete(callback)
}

// ─── Streaming SSR hook ───────────────────────────────────────────────────
//
// On SSR module init, register a global flush callback so
// `@pyreon/runtime-server`'s streaming pipeline can emit collected CSS
// rules inline alongside each Suspense boundary's HTML — without a hard
// `runtime-server → styler` dependency.
//
// Same pattern as the `__pyreon_count__` perf-counter sink and the SSG
// plugin's `getStyleTag` lookup: the consumer reads the global and
// no-ops if styler isn't loaded.
//
// Client-side: `IS_SERVER === false` → registration skipped. The hook
// is server-only.
// (Flush registration moved into the StyleSheet constructor — see the
// `registerSSRFlush` option — so it is dropped together with the singleton
// when no styling API is used.)
