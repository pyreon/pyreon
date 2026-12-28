/**
 * JSX transform — wraps dynamic JSX expressions in `() =>` so the Pyreon runtime
 * receives reactive getters instead of eagerly-evaluated snapshot values.
 *
 * Rules:
 *  - `<div>{expr}</div>`          → `<div>{() => expr}</div>`   (child)
 *  - `<div class={expr}>`         → `<div class={() => expr}>`  (prop)
 *  - `<button onClick={fn}>`      → unchanged                   (event handler)
 *  - `<div>{() => expr}</div>`    → unchanged                   (already wrapped)
 *  - `<div>{"literal"}</div>`     → unchanged                   (static)
 *
 * Static VNode hoisting:
 *  - Fully static DOM JSX in expression containers is hoisted to module scope
 *    (never a component: its name is bound where the element is written):
 *    `{<span>Hello</span>}` → `const _$h0 = <span>Hello</span>` + `{_$h0}`
 *  - Hoisted nodes are created ONCE at module initialisation, not per-instance.
 *  - A JSX node is static if: all props are string literals / booleans / static
 *    values, and all children are text nodes or other static JSX nodes.
 *
 * Template emission:
 *  - JSX element trees with ≥ 1 DOM elements (no components, no spread attrs on
 *    inner elements) are compiled to `_tpl(html, bindFn)` calls instead of nested
 *    `h()` calls.
 *  - The HTML string is parsed once via <template>.innerHTML, then cloneNode(true)
 *    for each instance (~5-10x faster than sequential createElement calls).
 *  - Static attributes are baked into the HTML string; dynamic attributes and
 *    text content use renderEffect in the bind function.
 *
 * Implementation: Rust native binary (napi-rs) when available, JS fallback via oxc-parser.
 */

import MagicString, { SourceMap } from 'magic-string'
import {
  accessorValue,
  collectPatternNames,
  eachWriteTarget,
  FUNCTION_NODE_TYPES,
  NAMED_DECLARATIONS,
  isComponentElement,
  isComponentTag,
  isLowerCase,
  isNamePosition,
  TYPE_LAYERS,
  unwrapTypeLayers,
} from './ast'
import { BuiltHere } from './built-here'
import { BuiltInCalls } from './built-in-calls'
import { detectPlain, SIGNAL_OF_MARK, transformPlain, type PlainTransformResult } from './plain'
import { parseSync } from 'oxc-parser'
import { REACT_EVENT_REMAP } from './event-names'
import { loadNativeBinding } from './load-native'
import { findReadOnce, type ReadOnce, readOnceMessage } from './read-once'
import { ShownInHtml } from './shown-in-html'
import { parts, type TakeAs, TakenValues } from './taken-values'
import { composeMappings } from './source-map-compose'

/**
 * V3 source map shape returned by the JS backend. Structurally exactly
 * magic-string's `SourceMap` (a valid V3 map plus `.toString()`/`.toUrl()`),
 * declared locally so `TransformResult` carries no hard type dependency on
 * magic-string's exported types.
 */
export interface GeneratedSourceMap {
  version: number
  file?: string
  sources: string[]
  sourcesContent?: (string | null)[]
  names: string[]
  mappings: string
  toString(): string
  toUrl(): string
}

// ─── Native binary auto-detection ────────────────────────────────────────────
// Two-path resolution: in-tree binary first (dev mode), then per-platform
// npm package (production install via optionalDependencies). Falls through
// to the JS implementation below when both paths fail (wrong platform, CI
// environment, WASM runtime like StackBlitz, missing per-platform package).
//
// See `load-native.ts` for the resolution logic.
/** The napi `CollapseConfig` shape — the JS `collapseRocketstyle` config
 * lowered from `Set`/`Map` to the array/Record form napi reads (camelCase
 * site fields auto-map to the Rust struct's snake_case). Built by
 * {@link toNativeCollapse} and threaded as `transformJsx`'s 6th arg. */
interface NativeCollapseSite {
  templateHtml: string
  lightClass: string
  darkClass: string
  rules: string[]
  ruleKey: string
}

interface NativeCollapseConfig {
  candidates: string[]
  sites: Record<string, NativeCollapseSite>
  modeContext: { name: string; source: string }
  runtimeDomSource?: string
  stylerSource?: string
}

type NativeTransformFn = (
  code: string,
  filename: string,
  ssr: boolean,
  knownSignals: string[] | null,
  reactivityLens: boolean,
  collapse?: NativeCollapseConfig,
  ssrTemplate?: boolean,
  templatizeComponentChildren?: boolean,
) => NativeTransformResult

/** What the napi `transformJsx` returns: the JS result shape, except that the
 * source map arrives as its bare `mappings` string (see `wrapNativeMap`). */
type NativeTransformResult = Omit<TransformResult, 'map'> & { mapMappings?: string | null }

type NativeTransformPlainFn = (
  code: string,
  filename: string,
  knownSignals: string[] | null,
) => (Omit<PlainTransformResult, 'map'> & { mapMappings?: string | null }) | null

const nativeBinding = loadNativeBinding(import.meta.url)

const nativeTransformJsx: NativeTransformFn | null = nativeBinding
  ? (nativeBinding.transformJsx as NativeTransformFn)
  : null

// The native plain pre-pass shipped AFTER transformJsx — an older binary
// (per-platform npm package lagging a release) simply lacks the export, so
// the typeof gate keeps the JS pre-pass as the fallback AND the oracle.
const nativeTransformPlain: NativeTransformPlainFn | null =
  nativeBinding && typeof nativeBinding.transformPlain === 'function'
    ? (nativeBinding.transformPlain as NativeTransformPlainFn)
    : null

export interface CompilerWarning {
  /** Warning message */
  message: string
  /** Source file line number (1-based) */
  line: number
  /** Source file column number (0-based) */
  column: number
  /** Warning code for filtering */
  code:
    | 'signal-call-in-jsx'
    | 'missing-key-on-for'
    | 'signal-in-static-prop'
    | 'circular-prop-derived'
    | 'duplicate-jsx-attr'
    | 'plain-mode'
    | 'variable-read-once'
    | 'variable-read-late'
}

/**
 * Reactivity-lens kinds. Each is a RECORD of a codegen decision the compiler
 * already made — never an approximation. Positive claims (`reactive*`) are
 * emitted ONLY where the compiler provably wrapped/tracked the span; absence
 * of a span is "not asserted", never an implicit static claim. `static-text`
 * is the high-precision negative: the literal `else` branch of the
 * reactive-vs-static text decision (the "this `{x}` is baked once / dead"
 * footgun signal when the author expected reactivity).
 */
export type ReactivityKind =
  | 'reactive' // expression re-evaluates on signal change (_bind/_bindText/`() =>` wrap)
  | 'reactive-prop' // component prop tracked into the child (_rp(() => …))
  | 'reactive-attr' // DOM attribute re-applied on signal change
  | 'static-text' // text expression baked once into the DOM, never re-renders
  | 'hoisted-static' // JSX hoisted to module scope, never re-evaluated

export interface ReactivitySpan {
  /** Source byte offset (start) of the spanned expression in the INPUT. */
  start: number
  /** Source byte offset (end). */
  end: number
  /** 1-based start line. */
  line: number
  /** 0-based start column. */
  column: number
  /** 1-based end line. */
  endLine: number
  /** 0-based end column. */
  endColumn: number
  /** Which codegen decision this span records. */
  kind: ReactivityKind
  /** Human-readable, editor-facing one-liner explaining the decision. */
  detail: string
}

export interface TransformResult {
  /** Transformed source code (JSX preserved, only expression containers modified) */
  code: string
  /** Whether the output uses _tpl/_re template helpers (needs auto-import) */
  usesTemplates?: boolean
  /** Compiler warnings for common mistakes */
  warnings: CompilerWarning[]
  /**
   * Source map (V3) for the transform — present on the JS backend whenever a
   * transformation actually occurred. `undefined` when nothing changed (the
   * emitted code is byte-identical to the input, so no remapping is needed).
   * Both backends produce it, and their maps are identical. The
   * object is magic-string's `SourceMap`: it is a valid V3 map AND has
   * `.toString()` / `.toUrl()`, so Vite/Rollup consume it directly.
   */
  map?: GeneratedSourceMap
  /**
   * Reactivity-lens spans — populated ONLY when `TransformOptions.reactivityLens`
   * is `true`. Additive: codegen output is byte-identical whether or not this is
   * collected. Each span is a faithful record of a reactivity decision the
   * compiler made for that source range. See {@link ReactivitySpan}.
   */
  reactivityLens?: ReactivitySpan[]
}

// Event handler pattern: onClick, onInput, onMouseEnter, …
const EVENT_RE = /^on[A-Z]/
// Hoisted so the literal isn't re-allocated per call on the SSR attr / template
// child classification paths (a regex literal is a fresh RegExp per evaluation).
const UPPER_RE = /[A-Z]/
const IDENT_RE = /^[A-Za-z_$][\w$]*$/
/**
 * Marks a template element as a MOUNT HOLE — emitted empty, filled at mount by
 * trailing `_mountChild` calls for its absorbed COMPONENT children
 * (`templatizeComponentChildren`). Hydration reads it to skip the element's
 * server range instead of rejecting it as extra elements.
 *
 * `_tpl` strips it from the cached template before any clone, so it never
 * reaches user DOM. Exported so the runtime's stripper can be locked against
 * this spelling by a test rather than by a comment — the two live in packages
 * that cannot import each other.
 */
export const TPL_HOLE_ATTR = 'data-pyreon-hole'
/**
 * Declares a template element carrying a `dangerouslySetInnerHTML` binding.
 * The element is emitted EMPTY (the payload arrives via the bind's `_setHtml`
 * line) while its SSR counterpart is FULL — the server renders `__html` as
 * inner content — so without a declaration the hydration adopt verifier reads
 * those children as extra elements and rejects the whole template. Stripped by
 * the runtime at template-parse time, before any clone; never reaches user
 * DOM. See runtime-dom `template.ts` (dangerouslySetInnerHTML DECLARATIONS)
 * for the consuming half. Emitted only for an element whose template body is
 * empty (no baked children, not a mount hole), mirroring the runtime's
 * defensive re-check.
 */
export const TPL_HTML_ATTR = 'data-pyreon-html'

// Events delegated to the container — must match runtime DELEGATED_EVENTS set
const DELEGATED_EVENTS = new Set([
  'click',
  'dblclick',
  'contextmenu',
  'focusin',
  'focusout',
  'input',
  'change',
  'keydown',
  'keyup',
  'mousedown',
  'mouseup',
  'mousemove',
  'mouseover',
  'mouseout',
  'pointerdown',
  'pointerup',
  'pointermove',
  'pointerover',
  'pointerout',
  'touchstart',
  'touchend',
  'touchmove',
  'submit',
])

export interface TransformOptions {
  /**
   * Compile for server-side rendering. When true, the compiler skips the
   * `_tpl()` template optimization and falls back to plain `h()` calls so
   * `@pyreon/runtime-server` can walk the VNode tree. Default: false.
   */
  ssr?: boolean

  /**
   * Compile-to-string SSR fast path (opt-in; requires `ssr: true`). When
   * enabled, an eligible static-skeleton JSX subtree is lowered to an `_ssr`
   * string template (`_ssr(["<li>…","</li>"], hole0, …)`) instead of a `h()`
   * VNode tree — the SSR analog of the DOM `_tpl()` cloneNode fast path. The
   * runtime `_ssr`/`_ssrChildren` resolve every dynamic hole through the SAME
   * `renderNode` the h() path uses, so the produced HTML is BYTE-IDENTICAL to
   * the h() walk it replaces (hydration is unaffected). Eligibility is
   * deliberately conservative — the compiler bails to `h()` on ANY shape it
   * can't prove renders byte-identically (`<select>`, spreads, component
   * children, void-with-content, …; dynamic attrs DO compile via `_ssrAttr*`
   * holes). Default `false` at this API — but the vite-plugin enables it BY
   * DEFAULT for SSR transforms (#2302, with a runtime-server resolvability
   * safety net), so vite-plugin apps ship this path. The native (Rust)
   * backend implements `ssr_template` parity.
   */
  ssrTemplate?: boolean

  /**
   * Absorb COMPONENT children into the enclosing `_tpl()` template instead of
   * bailing the whole element to `h()` (opt-in; client emit only).
   *
   * `<div class="branch"><Node/><Node/></div>` bails today — one component
   * child makes `templateElementCount` return −1 for the element and every
   * ancestor, so an app's whole composition skeleton lowers to `h()` +
   * `mountElement`. With this on, the element's static skeleton bakes into the
   * template HTML and each component child is APPENDED into the clone
   * (`_mountChild`) — byte-for-byte the shape Solid's compiler emits.
   *
   * **Absorbs exactly `[element*][component+]`**: at least one component, every
   * component in one contiguous TRAILING run, and nothing but baked ELEMENTS
   * before it. Every other arrangement BAILS the element to `h()`, byte-
   * identically to this option being off.
   *
   * That restriction is what makes it safe rather than a trade. A hole is
   * marker-free because it runs to the element's own closing tag, so hydration
   * can adopt it (`data-pyreon-hole`; see runtime-dom `template.ts`) — 3/4 → 4/4
   * node retention on a 3-level SSR layout, with no SSR bytes added. Static
   * content AFTER a component would need a real extent marker, so rather than
   * emit a `<!>` + `_mountSlot` placeholder — correct, but a template containing
   * a comment is refused by the adopt verifier, which cost more retention than
   * the absorb bought — those shapes are simply not absorbed.
   *
   * Default OFF here and ON in `@pyreon/vite-plugin`, the same split
   * `ssrTemplate` uses: the emit injects an `import { _mountChild }`, so a bare
   * compiler consumer opts in.
   *
   * The order is right in every position: an element that is a value is built
   * where it is mounted (`isMountedAtOnce`), so its components mount after the
   * component around it has run its setup and its `provide()`.
   */
  templatizeComponentChildren?: boolean

  /**
   * Known signal variable names from resolved imports.
   * The Vite plugin maintains a cross-module signal export registry and
   * passes imported signal names here so the compiler can auto-call them
   * in JSX even though the `signal()` declaration is in another file.
   *
   * @example
   * // store.ts: export const count = signal(0)
   * // component.tsx: import { count } from './store'
   * transformJSX(code, 'component.tsx', { knownSignals: ['count'] })
   * // {count} in JSX → {() => count()}
   */
  knownSignals?: string[]

  /**
   * Project-wide Plain Mode: run the plain pre-pass on this module even
   * without a `'use plain'` directive or a marker import (a `'use classic'`
   * directive still opts the module out). Set by `pyreon({ plain: true })`.
   */
  plain?: boolean

  /**
   * Collect the {@link ReactivitySpan} sidecar (`TransformResult.reactivityLens`).
   * Default `false`. Purely additive — the emitted `code` is byte-identical
   * whether this is on or off (asserted by the compiler equivalence tests).
   * The lens records reactivity decisions the compiler ALREADY makes for
   * codegen; it never runs a second analysis pass.
   */
  reactivityLens?: boolean

  /**
   * P0 — compile-time rocketstyle wrapper collapse. OFF unless the Vite
   * plugin supplies this (opt-in `pyreon({ collapse: true })`). The plugin
   * scans the module's imports for collapsible component candidates,
   * SSR-resolves each literal-prop call site once (real component, light
   * + dark), and passes the resolved `sites` map keyed by
   * {@link rocketstyleCollapseKey}. The compiler only DETECTS the
   * collapsible shape (bail catalogue — every dimension prop a string
   * literal, no spread, static-text children) and EMITS the collapsed
   * `_rsCollapse` call + the once-per-module rule injection; it never
   * runs the rocketstyle chain itself (RFC decision 2).
   */
  collapseRocketstyle?: {
    /** Component names imported into this module that MAY collapse. */
    candidates: Set<string>
    /** key → resolved emission data (absent ⇒ bail, keep normal mount). */
    sites: Map<
      string,
      {
        templateHtml: string
        lightClass: string
        darkClass: string
        rules: string[]
        ruleKey: string
      }
    >
    /**
     * The context whose `mode` a collapsed site follows, as an import. The
     * caller names it: the compiler knows no library.
     */
    modeContext: { name: string; source: string }
    /** Module specifier for `_rsCollapse`. Default `@pyreon/runtime-dom`. */
    runtimeDomSource?: string
    /** Module specifier for the styler `sheet`. Default `@pyreon/styler`. */
    stylerSource?: string
  }
}

/**
 * Canonical key for a collapsible rocketstyle call site. The Vite plugin
 * computes this when it resolves a site; the compiler recomputes the
 * IDENTICAL key from the JSX node to look the resolution up. Stable
 * ordering of props so attribute order in source doesn't change the key.
 */
export function rocketstyleCollapseKey(
  componentName: string,
  props: Record<string, string>,
  childrenText: string,
): string {
  const propStr = Object.keys(props)
    .sort()
    .map((k) => `${k}=${props[k]}`)
    .join('\u0001')
  const src = `${componentName}\u0000${propStr}\u0000${childrenText}`
  let h = 2166136261
  for (let i = 0; i < src.length; i++) {
    h ^= src.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }

  return (h >>> 0).toString(36)
}

// ─── oxc ESTree helpers ───────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any // ESTree node — untyped for speed, matches the lint package approach

// Type references are not value reads. Traversing `typeof count` in a cast
// would turn its type into `typeof count()` during signal auto-calling.
const TYPE_ONLY_CHILD_KEYS = new Set([
  'typeAnnotation',
  'typeArguments',
  'typeParameters',
  'returnType',
  'superTypeArguments',
  'superTypeParameters',
  'implements',
  'predicate',
])

/** Functions without a body: an overload, `abstract` or `declare`. Nothing in one runs. */
const SIGNATURES = new Set(['TSDeclareFunction', 'TSEmptyBodyFunctionExpression'])

/** Nodes that open a scope of names (`scopeBindingNames`). */
const SCOPES = new Set([
  ...FUNCTION_NODE_TYPES,
  ...SIGNATURES,
  'ClassDeclaration',
  'ClassExpression',
  'CatchClause',
  'StaticBlock',
  'BlockStatement',
  'TSModuleBlock',
  'SwitchStatement',
  'TSEnumBody',
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
])

/** Declarations that hold types only. */
const TYPE_ONLY_STATEMENTS = new Set(['TSInterfaceDeclaration', 'TSTypeAliasDeclaration'])

/**
 * The block-comment closes and line terminators of a source, found once (each
 * a sorted list of positions) so that skipping any number of comments costs a
 * binary search each, not a rescan to the next close: a source with thousands
 * of `function /*` and no close stays linear. Built lazily, per transform.
 */
export interface GapIndex {
  src: string
  closes: number[] | null
  eols: number[] | null
}

export function createGapIndex(src: string): GapIndex {
  return { src, closes: null, eols: null }
}

/** The first entry of `sorted` that is `>= i`, or -1. */
function firstAtOrAfter(sorted: number[], i: number): number {
  let lo = 0
  let hi = sorted.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (sorted[mid]! < i) lo = mid + 1
    else hi = mid
  }

  return lo < sorted.length ? sorted[lo]! : -1
}

function blockCloses(g: GapIndex): number[] {
  if (g.closes === null) {
    const out: number[] = []
    for (let p = g.src.indexOf('*/'); p !== -1; p = g.src.indexOf('*/', p + 2)) out.push(p)
    g.closes = out
  }

  return g.closes
}

function lineEnds(g: GapIndex): number[] {
  if (g.eols === null) {
    const out: number[] = []
    for (let p = 0; p < g.src.length; p++) {
      const c = g.src.charCodeAt(p)
      if (c === 10 || c === 13 || c === 0x2028 || c === 0x2029) out.push(p)
    }
    g.eols = out
  }

  return g.eols
}

/** JS regex `\s`: the tokenizer's whitespace and line terminators (Rust: `is_js_regex_space`). */
function isJsSpace(c: number): boolean {
  return (
    (c >= 9 && c <= 13) ||
    c === 32 ||
    c === 0xa0 ||
    c === 0x1680 ||
    (c >= 0x2000 && c <= 0x200a) ||
    c === 0x2028 ||
    c === 0x2029 ||
    c === 0x202f ||
    c === 0x205f ||
    c === 0x3000 ||
    c === 0xfeff
  )
}

function isIdentCode(c: number): boolean {
  return (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36
}

/**
 * Skip JS whitespace and comments from `i`: a block comment up to its first
 * close, a line comment up to (not including) its line terminator. An
 * unclosed block comment is not skipped. Mirrors Rust `skip_js_gap`.
 */
export function skipJsGap(g: GapIndex, i: number): number {
  const src = g.src
  for (;;) {
    while (i < src.length && isJsSpace(src.charCodeAt(i))) i++
    if (src.startsWith('/*', i)) {
      const close = firstAtOrAfter(blockCloses(g), i + 2)
      if (close === -1) return i
      i = close + 2
    } else if (src.startsWith('//', i)) {
      const end = firstAtOrAfter(lineEnds(g), i + 2)
      i = end === -1 ? src.length : end
    } else {
      return i
    }
  }
}

/**
 * Does the source declare `function name`, `function* name` or `class name`,
 * with whitespace or comments in the gaps? A forward scan over keyword
 * occurrences (each gap skipped once, comments by binary search), linear in
 * the source. Mirrors Rust `declares_global` exactly.
 */
export function declaresGlobal(g: GapIndex, name: string): boolean {
  const src = g.src
  for (const kw of ['function', 'class']) {
    for (let at = src.indexOf(kw); at !== -1; at = src.indexOf(kw, at + kw.length)) {
      if (at > 0 && isIdentCode(src.charCodeAt(at - 1))) continue
      let p = skipJsGap(g, at + kw.length)
      if (kw === 'function' && src.charCodeAt(p) === 42 /* * */) p = skipJsGap(g, p + 1)
      if (src.startsWith(name, p) && !isIdentCode(src.charCodeAt(p + name.length))) return true
    }
  }

  return false
}

function getLang(filename: string): 'tsx' | 'jsx' {
  if (filename.endsWith('.jsx')) return 'jsx'
  // Default to tsx so JSX is always parsed — matches the original TypeScript
  // parser behavior which forced ScriptKind.TSX for all files.
  return 'tsx'
}

/** Binary search for line/column from byte offset. */
function makeLineIndex(code: string): (offset: number) => { line: number; column: number } {
  const lineStarts = [0]
  for (let i = 0; i < code.length; i++) {
    if (code[i] === '\n') lineStarts.push(i + 1)
  }

  return (offset: number) => {
    let lo = 0
    let hi = lineStarts.length - 1
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1
      if (lineStarts[mid]! <= offset) lo = mid + 1
      else hi = mid - 1
    }

    return { line: lo, column: offset - lineStarts[lo - 1]! }
  }
}

/** Iterate all direct children of an ESTree node via known property keys. */
function forEachChild(node: N, cb: (child: N) => void): void {
  if (!node || typeof node !== 'object') return
  const keys = Object.keys(node)
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]!
    // Skip metadata fields for speed
    if (key === 'type' || key === 'start' || key === 'end' || key === 'loc' || key === 'range' || TYPE_ONLY_CHILD_KEYS.has(key))
      continue
    const val = node[key]
    if (Array.isArray(val)) {
      for (let j = 0; j < val.length; j++) {
        const item = val[j]
        if (item && typeof item === 'object' && item.type) cb(item)
      }
    } else if (val && typeof val === 'object' && val.type) {
      cb(val)
    }
  }
}

// ─── JSX element helpers ────────────────────────────────────────────────────

/**
 * Sentinel marking a PRESERVED HOLE inside a generated template body — the
 * source range of an absorbed COMPONENT child, spliced back out by
 * `tryTemplateEmit` so the walk can transform that child in place. A NUL can
 * never occur in the generated body, and building it with `fromCharCode`
 * keeps the byte out of this file (a literal NUL breaks grep, formatters and
 * diff tooling).
 */
const HOLE_SENTINEL = String.fromCharCode(0)
/** Marks a value a late template may take early (`takeEarly`), as `HOLE_SENTINEL` marks a hole. */
const VALUE_SENTINEL = String.fromCharCode(1)
const VALUE_TOKEN = new RegExp(`${VALUE_SENTINEL}(\\d+)${VALUE_SENTINEL}`, 'g')

function jsxTagName(node: N): string {
  const opening = node.openingElement
  if (!opening) return ''
  const name = opening.name

  return name?.type === 'JSXIdentifier' ? name.name : ''
}

/**
 * The QUALIFIED name of a JSX attribute — the ONE reader for the whole emitter.
 *
 * `xlink:href` parses as a `JSXNamespacedName`, not a `JSXIdentifier`, and every
 * name reader here used to be spelled `name?.type === 'JSXIdentifier' ? … : ''`.
 * A namespaced name therefore arrived as the EMPTY STRING at ~10 independent
 * sites, and each one then did something different and silently wrong with it:
 * the static bake wrote `<use ="/static">` into the template HTML, the dynamic
 * setter emitted `_setAttr(el, "", u)`, and the dup-detection / prescan simply
 * did not see the attribute. `<use xlink:href="#icon">` — the SVG sprite idiom —
 * rendered nothing in every compiled app.
 *
 * A per-site fix would close it one reader at a time and leave the class open for
 * the next reader anyone adds, so the name is read HERE and nowhere else. A site
 * that must treat a namespaced attribute differently asks
 * `isNamespacedAttrName` explicitly, which keeps the decision visible instead of
 * hiding it in a `''` fallthrough.
 *
 * Returns `''` only when there is genuinely no name to read (a spread attribute,
 * or a malformed node) — the one case every caller already handles.
 *
 * Mirrored by `jsx_attr_name` in `native/src/lib.rs`; byte-identity of the two
 * emits is asserted by the native-equivalence suite.
 */
function jsxAttrName(attr: N): string {
  const name = attr?.name
  if (!name) return ''
  if (name.type === 'JSXIdentifier') return name.name as string
  if (name.type === 'JSXNamespacedName')
    return `${name.namespace?.name ?? ''}:${name.name?.name ?? ''}`

  return ''
}

/** Is this attribute's name namespaced (`xlink:href`) rather than a plain identifier? */
function isNamespacedAttrName(attr: N): boolean {
  return attr?.name?.type === 'JSXNamespacedName'
}

function isSelfClosing(node: N): boolean {
  return node.type === 'JSXElement' && node.openingElement?.selfClosing === true
}

function jsxAttrs(node: N): N[] {
  return node.openingElement?.attributes ?? []
}

function jsxChildren(node: N): N[] {
  return node.children ?? []
}

/** Every `@pyreon/runtime-dom` helper the client emit can call, in import order. */
const DOM_HELPERS = [
  '_tpl',
  '_tplNs',
  '_liveSpread',
  '_customSpread',
  '_afterContent',
  '_lateNode',
  '_bindDirect',
  '_bindText',
  '_bindProp',
  '_applyProps',
  '_mountSlot',
  '_cond',
  '_textSlot',
  '_mountChild',
  'bindPolymorphicText',
  '_setChild',
  '_setChildAt',
  '_setStyle',
  '_setStyleOnce',
  '_setClass',
  '_setAttr',
  '_setValue',
  '_setProp',
  '_setPropStatic',
  '_setAttrStatic',
  '_setClassStatic',
  '_setHtmlStatic',
  '_setHtml',
  '_setText',
  '_ref',
  '_dispose2',
  '_dispose3',
  '_dispose4',
  '_disposeN',
]

/** The children JSX keeps: text that `cleanJsxText` reduces to nothing is not one. */
function meaningfulChildren(node: N): N[] {
  return jsxChildren(node).filter((c) => c.type !== 'JSXText' || cleanJsxText(c.value ?? c.raw ?? ''))
}

/** Is `child` all that JSX gives `parent` as children? A comment (`{/* … *\/}`) is not a child. */
function isOnlyChild(child: N, parent: N): boolean {
  return meaningfulChildren(parent).every((c) => c === child || c.expression?.type === 'JSXEmptyExpression')
}

/**
 * A collapsible call site found by {@link scanCollapsibleSites}.
 * `componentName` is the LOCAL JSX tag (post-import-alias) — it MUST be
 * what `rocketstyleCollapseKey` is computed from on BOTH sides so the
 * plugin's resolved `sites` map keys match the compiler's lookups.
 */
export interface CollapsibleSite {
  /** Local JSX tag name (the key + the compiler's detection use this). */
  componentName: string
  /** Module specifier the component was imported from (for the resolver). */
  source: string
  /** Imported binding name at `source` (may differ from local if aliased). */
  importedName: string
  /** Literal string-valued props (the only shape the slice collapses). */
  props: Record<string, string>
  /** Static text children (trimmed; empty ⇒ none). For element-child
   * sites this is the `serializeStaticChildren` key-string (carries C0
   * structure markers) — the resolver renders `childTree`, NOT this. */
  childrenText: string
  /** Element-child sites only: the recursively-static child subtree the
   * resolver rebuilds via `h()` to bake the full HTML. Absent for
   * full / dynamic sites (they use `childrenText` as a plain string). */
  childTree?: StaticChild[]
  /** `rocketstyleCollapseKey(componentName, props, childrenText)`. */
  key: string
}

/**
 * Build a `localName → { imported, source }` table from a module's
 * import declarations. Only named imports (`import { X as Y }`) are
 * relevant — the collapsible components are always named exports.
 */
function collectImportTable(program: N): Map<string, { imported: string; source: string }> {
  const table = new Map<string, { imported: string; source: string }>()
  for (const stmt of program.body ?? []) {
    if (stmt.type !== 'ImportDeclaration') continue
    const source = stmt.source?.value
    if (typeof source !== 'string') continue
    for (const spec of stmt.specifiers ?? []) {
      if (spec.type !== 'ImportSpecifier') continue
      const local = spec.local?.name
      const imported = spec.imported?.name ?? local
      if (typeof local === 'string') table.set(local, { imported, source })
    }
  }

  return table
}

/**
 * Pure detector — finds every collapsible rocketstyle call site in a
 * module. Used by `@pyreon/vite-plugin` to know which (component, props,
 * text) tuples to SSR-resolve. The bail catalogue here MUST stay
 * byte-identical to `tryRocketstyleCollapse`'s (RFC decision 3): a
 * candidate PascalCase tag whose import source is in `collapsibleSources`,
 * every attr a plain string literal (no spread, no `{expr}`, no boolean
 * attr), children empty or static text only. A consistency test asserts
 * the keys this produces equal the keys the compiler looks up.
 */
export function scanCollapsibleSites(
  code: string,
  filename: string,
  collapsibleSources: Set<string>,
): CollapsibleSite[] {
  let program: N
  try {
    program = parseSync(filename, code, { sourceType: 'module', lang: getLang(filename) }).program
  } catch {
    return []
  }
  const imports = collectImportTable(program)
  const out: CollapsibleSite[] = []
  const visit = (node: N): void => {
    if (!node || typeof node !== 'object') return
    if (node.type === 'JSXElement') {
      const tag = jsxTagName(node)
      const imp = tag ? imports.get(tag) : undefined
      if (
        isComponentTag(tag) &&
        imp &&
        collapsibleSources.has(imp.source)
      ) {
        const site = detectCollapsibleShape(node, tag)
        if (site) {
          out.push({
            componentName: tag,
            source: imp.source,
            importedName: imp.imported,
            props: site.props,
            childrenText: site.childrenText,
            key: rocketstyleCollapseKey(tag, site.props, site.childrenText),
          })
        } else {
          // Dynamic-prop fallthrough: if the full detector bailed but the site
          // matches the ternary-of-two-literals shape, expand into TWO
          // CollapsibleSite entries, one per literal value. Each is
          // byte-identical to a static-collapse site for that value, so the
          // resolver pre-renders both and the emit looks both up to build the
          // dispatcher. Handler-bearing sites route to `__rsCollapseDynH` rather
          // than `__rsCollapseDyn`; the scan doesn't distinguish, because the
          // resolver only cares about (componentName, props, text).
          const dyn = detectDynamicCollapsibleShape(node, tag)
          if (dyn) {
            for (const value of [dyn.dynamicProp.valueTruthy, dyn.dynamicProp.valueFalsy]) {
              const expandedProps = { ...dyn.props, [dyn.dynamicProp.name]: value }
              out.push({
                componentName: tag,
                source: imp.source,
                importedName: imp.imported,
                props: expandedProps,
                childrenText: dyn.childrenText,
                key: rocketstyleCollapseKey(tag, expandedProps, dyn.childrenText),
              })
            }
          } else {
            // Element-child fallthrough (PR 2): literal root props +
            // recursively-static element children. The resolver renders
            // the real `childTree` via `h()` and bakes the full subtree
            // HTML; the emit is the unchanged `__rsCollapse`. Key uses
            // the serialized child subtree so distinct subtrees resolve
            // to distinct templates.
            const elem = detectElementChildCollapsibleShape(node, tag)
            if (elem) {
              out.push({
                componentName: tag,
                source: imp.source,
                importedName: imp.imported,
                props: elem.props,
                childrenText: elem.childrenKey,
                childTree: elem.childTree,
                key: rocketstyleCollapseKey(tag, elem.props, elem.childrenKey),
              })
            }
          }
        }
      }
    }
    for (const k in node) {
      const v = node[k]
      if (Array.isArray(v)) for (const c of v) visit(c)
      else if (v && typeof v === 'object' && typeof v.type === 'string') visit(v)
    }
  }
  visit(program)

  return out
}

/**
 * The shared bail catalogue — every attr a string literal (no spread, no
 * `{expr}`, no boolean attr), children empty or static text. Returns the
 * extracted {props, childrenText} or null (bail). `tryRocketstyleCollapse`
 * inlines the identical checks; a consistency test locks them together.
 */
function detectCollapsibleShape(
  node: N,
  _tag: string,
): { props: Record<string, string>; childrenText: string } | null {
  const props: Record<string, string> = {}
  for (const attr of jsxAttrs(node)) {
    if (attr.type !== 'JSXAttribute') return null // spread → bail
    // Namespaced (`xlink:href`) → bail. The collapse path bakes props into an
    // HTML blob captured from a nested SSR render of the REAL component; a
    // qualified name there is unverified, so it declines DELIBERATELY rather
    // than by the old `''` accident. Read via the one helper regardless.
    if (isNamespacedAttrName(attr)) return null
    const nm = jsxAttrName(attr)
    if (!nm) return null
    const v = attr.value
    if (!v) return null // boolean attr → bail
    const isStr = isStringLiteral(v)
    if (!isStr) return null // `{expr}` / dynamic → bail
    props[nm] = String(v.value)
  }
  let childrenText = ''
  for (const c of jsxChildren(node)) {
    if (c.type === 'JSXText') childrenText += (c.value ?? '') as string
    else return null // element / expression child → bail
  }

  return { props, childrenText: childrenText.trim() }
}

// ─── Element-child collapse — recursively-static child detection ─────────────
//
// `detectCollapsibleShape` bails on ANY element child. This detector recognises
// the SAFE subset: element children whose ENTIRE subtree is provably static, so
// the SSR resolver can bake the full subtree into the `_rsCollapse` template
// with nothing reactive lost. Conservative by construction — a child carrying
// ANY reactivity (component tag, `{expr}` prop, `on*` handler, `{expr}` child)
// is a hard bail.

/** A statically-bakeable child element subtree. */
export interface StaticChildNode {
  /** Lowercase DOM tag (component children are never static). */
  tag: string
  /** String-literal attributes only. */
  props: Record<string, string>
  /** Child text segments + nested static elements, in source order. */
  children: StaticChild[]
}

export type StaticChild = string | StaticChildNode

/**
 * Recursively check a single JSX child element for static-bakeability.
 * Returns a `StaticChildNode` tree or `null` (bail).
 *
 * Accepts iff ALL hold, recursively:
 *   - lowercase (DOM) tag — NOT a component
 *   - every attribute is a string literal (no spread, boolean, `{expr}`,
 *     or `on*` handler — a child handler can't survive baking)
 *   - children are static text OR recursively-static elements
 */
export function detectStaticElementChild(node: N): StaticChildNode | null {
  if (node?.type !== 'JSXElement') return null
  const tag = jsxTagName(node)
  // Component (uppercase first char) → has its own reactivity → bail.
  if (!tag || !isLowerCase(tag)) return null

  const props: Record<string, string> = {}
  for (const attr of jsxAttrs(node)) {
    if (attr.type !== 'JSXAttribute') return null // spread → bail
    // Namespaced (`xlink:href`) → bail. The collapse path bakes props into an
    // HTML blob captured from a nested SSR render of the REAL component; a
    // qualified name there is unverified, so it declines DELIBERATELY rather
    // than by the old `''` accident. Read via the one helper regardless.
    if (isNamespacedAttrName(attr)) return null
    const nm = jsxAttrName(attr)
    if (!nm) return null
    // No handlers on a baked child — a static clone can't carry them.
    if (EVENT_RE.test(nm)) return null
    const v = attr.value
    if (!v) return null // boolean attr → bail
    const isStr = isStringLiteral(v)
    if (!isStr) return null // `{expr}` / dynamic → bail
    props[nm] = String(v.value)
  }

  const children = collectStaticChildren(node)
  if (children === null) return null

  return { tag, props, children }
}

/**
 * Process a parent element's children into a `StaticChild[]` list, or
 * `null` if ANY child is non-static. Text segments are normalized via
 * the SAME `cleanJsxText` the compiler applies to its own JSX text emit
 * — inline spaces preserved (`"Press "` keeps its trailing space before
 * a sibling `<kbd>`), newline-adjacent / whitespace-only lines dropped.
 * This keeps the tree FAITHFUL so a later pass (PR 2) reconstructing via
 * `h()` renders byte-identically to a real mount. Element children
 * recurse via `detectStaticElementChild`.
 */
export function collectStaticChildren(parent: N): StaticChild[] | null {
  const out: StaticChild[] = []
  for (const c of jsxChildren(parent)) {
    if (c.type === 'JSXText') {
      const t = cleanJsxText((c.value ?? '') as string)
      if (t) out.push(t)
      continue
    }
    if (c.type === 'JSXElement') {
      const child = detectStaticElementChild(c)
      if (!child) return null
      out.push(child)
      continue
    }
    // JSXExpressionContainer / JSXFragment / JSXSpreadChild → bail.
    return null
  }

  return out
}

/**
 * Deterministic serialization of a static child list — used as the
 * `childrenText` argument to {@link rocketstyleCollapseKey} for
 * element-child sites. Two structurally-different subtrees MUST produce
 * different strings so collapse keys never collide. Uses control-char
 * delimiters (matching `rocketstyleCollapseKey`'s own `\u0000` / `\u0001`
 * convention) that can't appear in JSX source.
 */
export function serializeStaticChildren(children: StaticChild[]): string {
  const parts: string[] = []
  for (const c of children) {
    if (typeof c === 'string') {
      parts.push(`t\u0002${c}`)
    } else {
      const propStr = Object.keys(c.props)
        .sort()
        .map((k) => `${k}=${c.props[k]}`)
        .join('\u0001')
      parts.push(`e\u0002${c.tag}\u0003${propStr}\u0004${serializeStaticChildren(c.children)}`)
    }
  }

  return parts.join('\u0005')
}

/**
 * Element-child collapse detector (PR 2). The EXACT `detectCollapsibleShape`
 * root-prop bail catalogue (every attr a string literal — no spread,
 * boolean, `{expr}`, or handler) with ONE relaxation: element children
 * are allowed WHEN the whole child list is recursively static
 * (`collectStaticChildren` succeeds). Returns `null` for the text-only
 * case (no element child) so the FULL-collapse path stays byte-unchanged
 * and the two detectors never both claim a site.
 *
 * The `childrenKey` is `serializeStaticChildren(childTree)` — fed to
 * `rocketstyleCollapseKey` as the `childrenText` arg so the collapse key
 * incorporates the subtree (distinct subtrees → distinct keys, never
 * colliding with a text-only full-collapse key whose `childrenText` is
 * plain text without the C0 structure markers). The resolver renders the
 * real `childTree` via `h()` and bakes the full subtree HTML; the emit
 * is the UNCHANGED `__rsCollapse(...)` (no new runtime helper — the
 * baked template already contains the children).
 */
export function detectElementChildCollapsibleShape(
  node: N,
  _tag: string,
): { props: Record<string, string>; childTree: StaticChild[]; childrenKey: string } | null {
  const props: Record<string, string> = {}
  for (const attr of jsxAttrs(node)) {
    if (attr.type !== 'JSXAttribute') return null // spread → bail
    // Namespaced (`xlink:href`) → bail. The collapse path bakes props into an
    // HTML blob captured from a nested SSR render of the REAL component; a
    // qualified name there is unverified, so it declines DELIBERATELY rather
    // than by the old `''` accident. Read via the one helper regardless.
    if (isNamespacedAttrName(attr)) return null
    const nm = jsxAttrName(attr)
    if (!nm) return null
    const v = attr.value
    if (!v) return null // boolean attr → bail
    const isStr = isStringLiteral(v)
    if (!isStr) return null // `{expr}` / handler / dynamic → bail
    props[nm] = String(v.value)
  }
  const childTree = collectStaticChildren(node)
  if (childTree === null) return null // any non-static child → bail
  // Must contain ≥1 element child — a text-only list is the FULL-collapse
  // shape; defer to `detectCollapsibleShape` so that path stays unchanged.
  if (!childTree.some((c) => typeof c !== 'string')) return null

  return { props, childTree, childrenKey: serializeStaticChildren(childTree) }
}

/** A residual event handler peeled off a partially-collapsible site. */
export interface CollapsibleHandler {
  /** JSX attribute name, e.g. `onClick`. */
  name: string
  /** Source span of the handler expression (the `{...}` contents). */
  exprStart: number
  exprEnd: number
}

/**
 * Partial-collapse detector — PR 1 of the partial-collapse spec
 * (`.agents/guides/internals/README.md` "Rocketstyle collapse" collapse-tail). The `on*`-handler-only
 * subset the bail-reason census measured at 7.8% of all
 * `@pyreon/ui-components` call sites (`collapse-bail-census.test.ts`).
 *
 * It is the EXACT `detectCollapsibleShape` bail catalogue with ONE
 * relaxation: a `{expr}`-valued attribute whose name matches `on[A-Z]…`
 * (an event handler) does NOT bail — it is peeled into `handlers[]`
 * instead. Handlers are orthogonal to the SSR-resolved styler class (an
 * event binding never changes rendered CSS), so the literal-prop subset
 * still feeds the UNCHANGED `rocketstyleCollapseKey` and the resolver's
 * pre-resolved `templateHtml` / `lightClass` / `darkClass` are
 * byte-identical to a full-collapse site's. The collapsed runtime node
 * just re-attaches the residual handlers (PR 2 — `_rsCollapseH`).
 *
 * Every OTHER non-literal shape still bails (spread, non-handler
 * `{expr}` prop, boolean attr, element/expression child) — conservative
 * by construction, exactly like the full detector. Returns `null` when
 * there are ZERO handlers so the full-collapse path stays byte-unchanged
 * and the two detectors never both claim the same site (full-collapse
 * sites have no handlers; partial sites have ≥1). A consistency test
 * will lock this catalogue against the plugin scan in PR 3, mirroring
 * the existing `detectCollapsibleShape` ↔ `scanCollapsibleSites`
 * invariant — keys cannot drift.
 */
export function detectPartialCollapsibleShape(
  node: N,
  _tag: string,
): { props: Record<string, string>; childrenText: string; handlers: CollapsibleHandler[] } | null {
  const props: Record<string, string> = {}
  const handlers: CollapsibleHandler[] = []
  for (const attr of jsxAttrs(node)) {
    if (attr.type !== 'JSXAttribute') return null // spread → bail
    // Namespaced (`xlink:href`) → bail. The collapse path bakes props into an
    // HTML blob captured from a nested SSR render of the REAL component; a
    // qualified name there is unverified, so it declines DELIBERATELY rather
    // than by the old `''` accident. Read via the one helper regardless.
    if (isNamespacedAttrName(attr)) return null
    const nm = jsxAttrName(attr)
    if (!nm) return null
    const v = attr.value
    if (!v) return null // boolean attr → bail
    const isStr = isStringLiteral(v)
    if (isStr) {
      props[nm] = String(v.value)
      continue
    }
    // Non-literal: ONLY an `on[A-Z]…` handler in a `{expr}` container is
    // peelable. Everything else (non-handler dynamic prop, shorthand
    // `onClick` without a container, etc.) is a hard bail — same
    // conservatism as the full detector.
    if (
      EVENT_RE.test(nm) &&
      v.type === 'JSXExpressionContainer' &&
      v.expression &&
      typeof v.expression.start === 'number' &&
      typeof v.expression.end === 'number'
    ) {
      handlers.push({ name: nm, exprStart: v.expression.start, exprEnd: v.expression.end })
      continue
    }

    return null // `{expr}` non-handler / dynamic → bail
  }
  let childrenText = ''
  for (const c of jsxChildren(node)) {
    if (c.type === 'JSXText') childrenText += (c.value ?? '') as string
    else return null // element / expression child → bail
  }
  // Zero handlers ⇒ this is the FULL-collapse shape; defer to
  // `detectCollapsibleShape` so the existing path stays byte-unchanged.
  if (handlers.length === 0) return null

  return { props, childrenText: childrenText.trim(), handlers }
}

/**
 * A dynamic dimension prop on a collapsible call site. A ConditionalExpression
 * (ternary) where both branches are string literals — `state={cond ? 'a' : 'b'}`
 * is the canonical shape. Pre-resolution: the prop's value belongs to the
 * enumerable set `[valueA, valueB]`. The compiler emits one collapsed
 * variant per literal value + a dispatcher on the original `cond`.
 */
export interface DynamicCollapsibleProp {
  /** JSX attribute name, e.g. `state`. */
  name: string
  /** Source span of the ternary condition (the `cond` part), re-emitted into the runtime dispatcher. */
  condStart: number
  condEnd: number
  /** Literal value for the `cond === truthy` branch (consequent). */
  valueTruthy: string
  /** Literal value for the `cond === falsy` branch (alternate). */
  valueFalsy: string
}

/**
 * Dynamic-prop partial-collapse detector — PR 2 of the dynamic-prop
 * partial-collapse build (`.agents/guides/internals/README.md` "Rocketstyle collapse";
 * dynamic-prop bucket = 15.3% of all real-corpus sites; the next-bigger
 * bite after the `on*`-handler partial-collapse).
 *
 * Mirrors `detectPartialCollapsibleShape`'s "extend the bail catalogue
 * with ONE relaxation" pattern (see that detector's docstring +
 * `_rsCollapseDyn` runtime helper). The single relaxation: a
 * `JSXExpressionContainer` wrapping a `ConditionalExpression` whose
 * `consequent` AND `alternate` are BOTH `StringLiteral` is acceptable as
 * a "ternary-of-two-literals" dynamic prop — captured as a {@link DynamicCollapsibleProp}
 * with the cond source span + the two literal values.
 *
 * Constraint: **AT MOST ONE** such dynamic prop per site. Multiple
 * ternaries would compound into a 2^N value-set per site at build time
 * and an N-axis dispatcher at runtime — that's a separable scope
 * (potential PR 5+), NOT this PR. Sites with 2+ ternaries bail (return
 * null), keeping the normal mount; same conservative shape as the rest
 * of the detector family.
 *
 * Constraint: the FULL `on*`-handler relaxation is also folded in — a
 * site can have ONE ternary AND `on*` handlers in the same call. This
 * matches the real-corpus shape (a Button with `state={cond ? 'a' : 'b'}`
 * almost always also has an `onClick`). The two relaxations compose
 * cleanly because they're orthogonal at the resolver layer (handlers
 * don't change rendered CSS; the ternary picks among pre-resolved
 * classes). PR 3's emit will use `_rsCollapseDyn` when handlers are
 * absent and a future combined helper when both are present — for THIS
 * PR (detector-only) the structure carries both so PR 3 can dispatch.
 *
 * Every OTHER non-literal shape still bails (spread, non-handler
 * non-ternary `{expr}` prop, multi-literal ternary anywhere, computed-
 * expression ternary, element/expression child, boolean attr) —
 * conservative by construction, exactly like the rest of the family.
 * Returns `null` when there are ZERO ternaries so the on*-only path
 * (`detectPartialCollapsibleShape`) and the full-collapse path
 * (`detectCollapsibleShape`) stay byte-unchanged and no detector both
 * claims the same site.
 *
 * A consistency test (PR 3) will lock this catalogue against the
 * plugin scan, mirroring the `detectCollapsibleShape` ↔ `scanCollapsibleSites`
 * + `detectPartialCollapsibleShape` ↔ scan invariants — keys cannot drift.
 */
export function detectDynamicCollapsibleShape(
  node: N,
  _tag: string,
): {
  props: Record<string, string>
  childrenText: string
  handlers: CollapsibleHandler[]
  dynamicProp: DynamicCollapsibleProp
} | null {
  const props: Record<string, string> = {}
  const handlers: CollapsibleHandler[] = []
  const dynamicProps: DynamicCollapsibleProp[] = []
  for (const attr of jsxAttrs(node)) {
    if (attr.type !== 'JSXAttribute') return null // spread → bail
    // Namespaced (`xlink:href`) → bail. The collapse path bakes props into an
    // HTML blob captured from a nested SSR render of the REAL component; a
    // qualified name there is unverified, so it declines DELIBERATELY rather
    // than by the old `''` accident. Read via the one helper regardless.
    if (isNamespacedAttrName(attr)) return null
    const nm = jsxAttrName(attr)
    if (!nm) return null
    const v = attr.value
    if (!v) return null // boolean attr → bail
    const isStr = isStringLiteral(v)
    if (isStr) {
      props[nm] = String(v.value)
      continue
    }
    // Non-literal in a `{expr}` container — three possible relaxations:
    //   (a) `on[A-Z]…` handler with any expression → peeled
    //   (b) any other prop whose expression is a ternary of two string
    //       literals → peeled as a DynamicCollapsibleProp
    //   (c) anything else → bail
    if (
      v.type === 'JSXExpressionContainer' &&
      v.expression &&
      typeof v.expression.start === 'number' &&
      typeof v.expression.end === 'number'
    ) {
      if (EVENT_RE.test(nm)) {
        handlers.push({ name: nm, exprStart: v.expression.start, exprEnd: v.expression.end })
        continue
      }
      const expr = v.expression
      if (
        expr.type === 'ConditionalExpression' &&
        expr.test &&
        typeof expr.test.start === 'number' &&
        typeof expr.test.end === 'number' &&
        expr.consequent &&
        expr.alternate
      ) {
        // Both branches must be StringLiteral. We deliberately do NOT
        // accept TemplateLiteral / `as`-casted literals / any other
        // shape — keep the static-resolvable set narrow + provable.
        if (isStringLiteral(expr.consequent) && isStringLiteral(expr.alternate)) {
          dynamicProps.push({
            name: nm,
            condStart: expr.test.start,
            condEnd: expr.test.end,
            valueTruthy: String((expr.consequent as { value: string }).value),
            valueFalsy: String((expr.alternate as { value: string }).value),
          })
          continue
        }
      }
    }

    return null // `{expr}` non-handler non-ternary, or non-literal ternary branch → bail
  }
  let childrenText = ''
  for (const c of jsxChildren(node)) {
    if (c.type === 'JSXText') childrenText += (c.value ?? '') as string
    else return null // element / expression child → bail
  }
  // Exactly ONE dynamic prop is the scope of this PR. Zero ⇒ defer to
  // the existing detectors (full / on*-handler partial); 2+ ⇒ bail
  // (multi-axis combinatorics is a separable scope).
  if (dynamicProps.length !== 1) return null

  return {
    props,
    childrenText: childrenText.trim(),
    handlers,
    dynamicProp: dynamicProps[0]!,
  }
}

// ─── Main transform ─────────────────────────────────────────────────────────

export function transformJSX(
  code: string,
  filename = 'input.tsx',
  options: TransformOptions = {},
): TransformResult {
  assertModeContext(options.collapseRocketstyle)
  // ── Plain Mode pre-pass ───────────────────────────────────────────────────
  // A module carrying the `'use plain'` directive (or importing from
  // `@pyreon/core/plain`) is rewritten to classic Pyreon code FIRST, so both
  // backends — the Rust native binary included — see ordinary input and need
  // zero plain-mode awareness. The pre-pass strips its own markers, so it is
  // idempotent: `transformJSX_JS` runs it again defensively and no-ops.
  let plainWarnings: CompilerWarning[] | null = null
  // The text the CALLER passed, and the pre-pass's map from it, so the
  // returned map describes the caller's text even when the pre-pass rewrote it.
  const callerCode = code
  let plainMap: GeneratedSourceMap | undefined
  {
    // Native pre-pass when the binary ships it (byte-identical by contract —
    // locked by plain-native-equivalence.test.ts); `null` from the native fn
    // is a VERDICT (not a plain file), never a failure — only a THROW falls
    // back to the JS implementation.
    let plained: PlainTransformResult | null = null
    let decided = false
    // A FORCED module with no plain marker of its own goes to the JS pre-pass
    // (the oracle): activation is not part of the byte-parity dialect, and an
    // older per-platform native binary would not know the flag and return a
    // `null` verdict — silently skipping the project-wide mode.
    if (options.plain === true && !detectPlain(code)) {
      plained = transformPlain(code, filename, { knownSignals: options.knownSignals, force: true })
      decided = true
    }
    if (!decided && nativeTransformPlain) {
      try {
        const native = nativeTransformPlain(code, filename, options.knownSignals ?? null)
        if (native) {
          const { mapMappings, ...rest } = native
          plained = rest
          if (typeof mapMappings === 'string') {
            plained.map = buildSourceMap(mapMappings, code, filename) as unknown as SourceMap
          }
        } else {
          plained = null
        }
        decided = true
      } catch {
        decided = false
      }
    }
    if (!decided) {
      plained = transformPlain(code, filename, { knownSignals: options.knownSignals })
    }
    if (plained) {
      code = plained.code
      plainWarnings = plained.warnings
      if (code !== callerCode) plainMap = plained.map as unknown as GeneratedSourceMap | undefined
    }
  }
  const mergePlain = (result: TransformResult): TransformResult =>
    withPrepass(result, plainWarnings, plainMap, callerCode, filename)
  // Try Rust native binary first (3.7-8.2x faster). The native backend now
  // implements ALL FOUR rocketstyle-collapse variants byte-identically (locked
  // by the cross-backend equivalence suite), so `collapseRocketstyle` is lowered
  // to the napi shape and threaded as the 6th arg instead of forcing the JS path.
  // The compile-to-string SSR fast path (`ssrTemplate`) is ALSO implemented
  // byte-identically in the native backend (threaded as the 7th arg + locked by
  // native-equivalence / fuzz-equivalence), so it no longer forces the JS path.
  // `templatizeComponentChildren` is ALSO implemented byte-identically in the
  // native backend (threaded as the 8th arg + locked by native-equivalence /
  // fuzz-equivalence), so it no longer forces the JS path either.
  // Per-call try/catch: if the native binary panics on an edge case (bad UTF-8,
  // unexpected AST shape), fall back gracefully instead of crashing the dev server.
  if (nativeTransformJsx) {
    try {
      return mergePlain(wrapNativeMap(nativeTransformJsx(
        code,
        filename,
        options.ssr === true,
        options.knownSignals ?? null,
        options.reactivityLens === true,
        options.collapseRocketstyle ? toNativeCollapse(options.collapseRocketstyle) : undefined,
        options.ssrTemplate === true,
        options.templatizeComponentChildren === true,
      ), code, filename))
    } catch {
      // Native transform failed — fall through to JS implementation
    }
  }

  return mergePlain(transformJSX_JS(code, filename, options))
}

/** Checked before either backend runs: the native one refuses it without a reason, and the fallback would import `undefined`. */
function assertModeContext(collapse: TransformOptions['collapseRocketstyle']): void {
  if (!collapse || (collapse.modeContext?.name && collapse.modeContext.source)) return
  throw new Error(
    '[Pyreon] `collapseRocketstyle` needs `modeContext: { name, source }`: the context to read the color mode from, and the module that exports it.',
  )
}

/**
 * Lay a pre-pass (Plain Mode) under a JSX transform result: its warnings go
 * first, and its map is composed under the JSX map so the result maps to the
 * text the CALLER passed. Without the composition a plain module mapped to
 * the REWRITTEN text (wrong columns wherever a read became a call), and one
 * whose JSX pass changed nothing returned rewritten code with no map at all,
 * which Vite reads as "nothing moved".
 */
function withPrepass(
  result: TransformResult,
  warnings: CompilerWarning[] | null,
  map: GeneratedSourceMap | undefined,
  callerCode: string,
  filename: string,
): TransformResult {
  if (warnings && warnings.length > 0) result.warnings = [...warnings, ...result.warnings]
  if (map) result.map = result.map ? composeSourceMaps(result.map, map, callerCode, filename) : map
  return result
}

/**
 * Turn the native result's bare `mappings` into the same map object the JS
 * backend returns. The Rust side encodes `mappings` exactly as magic-string's
 * `generateMap({ source: filename, includeContent: true, hires: 'boundary' })` does
 * (`native/src/sourcemap.rs`); the remaining fields are built here the way
 * magic-string builds them, as a real magic-string `SourceMap`, so the two
 * backends' maps are equal field for field (locked by native-equivalence).
 */
function wrapNativeMap(
  native: NativeTransformResult,
  code: string,
  filename: string,
): TransformResult {
  const { mapMappings, ...rest } = native
  const result: TransformResult = rest
  if (typeof mapMappings === 'string') result.map = buildSourceMap(mapMappings, code, filename)

  return result
}

/** The map object magic-string's `generateMap({ source: filename,
 * includeContent: true, hires: 'boundary' })` returns, around native `mappings`. */
function buildSourceMap(mappings: string, code: string, filename: string): GeneratedSourceMap {
  return new SourceMap({
    // magic-string's `getRelativePath('', filename)`: the path with every
    // separator normalised to `/`.
    sources: [filename.replace(/\\/g, '/')],
    sourcesContent: [code],
    names: [],
    mappings,
  }) as unknown as GeneratedSourceMap
}

/**
 * `outer` maps the JSX output to the pre-pass output, `inner` maps that to
 * the caller's text; the result maps the JSX output straight to the caller's
 * text, in the same `SourceMap` shape the single-step transform returns.
 */
function composeSourceMaps(
  outer: GeneratedSourceMap,
  inner: GeneratedSourceMap,
  callerCode: string,
  filename: string,
): GeneratedSourceMap {
  return buildSourceMap(composeMappings(outer.mappings, inner.mappings), callerCode, filename)
}

/** Lower the JS `collapseRocketstyle` config (`Set`/`Map`) to the napi
 * array/Record shape. Site objects keep their camelCase keys (napi maps them to
 * the Rust struct's snake_case fields). Optional source overrides are only
 * included when present (exactOptionalPropertyTypes — never assigned `undefined`). */
function toNativeCollapse(
  c: NonNullable<TransformOptions['collapseRocketstyle']>,
): NativeCollapseConfig {
  const out: NativeCollapseConfig = {
    candidates: [...c.candidates],
    sites: Object.fromEntries(c.sites),
    modeContext: c.modeContext,
  }
  if (c.runtimeDomSource !== undefined) out.runtimeDomSource = c.runtimeDomSource
  if (c.stylerSource !== undefined) out.stylerSource = c.stylerSource

  return out
}

/** JS fallback implementation — used when the native binary isn't available. */
/**
 * `<select … value=…>` or `<select {...spread}>` (a plain `select` tag with a
 * `value` attribute, or a spread that may carry one — the compiler cannot see
 * inside it). Mirrors Rust `is_select_with_value`.
 */
function isSelectWithValue(opening: N): boolean {
  if (opening.name?.type !== 'JSXIdentifier' || opening.name.name !== 'select') return false
  for (const a of opening.attributes ?? []) {
    if (a.type === 'JSXSpreadAttribute') return true
    if (a.type === 'JSXAttribute' && a.name?.type === 'JSXIdentifier' && a.name.name === 'value') return true
  }

  return false
}

/**
 * The text of a string literal, `''` for a number, `null` for anything that can
 * change. Mirrors Rust `literal_input_text`.
 */
function literalInputText(attr: N): string | null {
  if (!attr.value) return ''
  if (attr.value.type !== 'JSXExpressionContainer') return typeof attr.value.value === 'string' ? attr.value.value : null
  const expr = unwrapTypeLayers(attr.value.expression)
  if (typeof expr.value === 'string') return expr.value
  if (expr.type === 'TemplateLiteral' && expr.expressions.length === 0) return expr.quasis[0].value.cooked ?? ''
  const number = expr.type === 'UnaryExpression' ? unwrapTypeLayers(expr.argument) : expr

  return typeof number.value === 'number' ? '' : null
}

/** `visible() ? 'text' : 'password'`: both take any text. Mirrors Rust `is_password_toggle`. */
function isPasswordToggle(attr: N): boolean {
  if (attr.value?.type !== 'JSXExpressionContainer') return false
  const expr = unwrapTypeLayers(attr.value.expression)
  const takesAnyText = (side: N) => /^(text|password)$/.test(unwrapTypeLayers(side).value)

  return expr.type === 'ConditionalExpression' && takesAnyText(expr.consequent) && takesAnyText(expr.alternate)
}

/** The attributes of an `<input>` by which the browser changes its value. */
const INPUT_LIMITS = new Set(['type', 'min', 'max', 'step'])

/**
 * An `<input>` whose value the browser may change when another attribute is
 * written: its `type` is an expression, or it is a range with a limit that is an
 * expression or stands behind the value. A spread may carry the value and the
 * limits. It does not count as a `type`: `{...form.register('email')}` is how
 * most fields are written, so every app with a form would pay for a range.
 * Mirrors Rust `is_input_with_limits`.
 */
function isInputWithLimits(opening: N): boolean {
  if (opening.name?.type !== 'JSXIdentifier' || opening.name.name !== 'input') return false
  let hasValue = false
  let isRange = false
  let isTypeOpen = false
  let isLimitOpen = false
  for (const a of opening.attributes ?? []) {
    if (a.type === 'JSXSpreadAttribute') {
      hasValue = isLimitOpen = true
      continue
    }
    const { name } = a.name
    if (name === 'value' || name === 'defaultValue') hasValue = true
    if (!INPUT_LIMITS.has(name)) continue
    const text = literalInputText(a)
    if (text === null || hasValue) isLimitOpen = true
    if (name !== 'type') continue
    isRange = text?.toLowerCase() === 'range'
    isTypeOpen = text === null && !isPasswordToggle(a)
  }

  return hasValue && (isTypeOpen || (isRange && isLimitOpen))
}

/** `<input>`, `<textarea>`, `<select>`: their `value` goes through the runtime `_setValue`. Mirrors Rust `is_value_control_tag`. */
function isValueControlTag(tag: string): boolean {
  return tag === 'input' || tag === 'textarea' || tag === 'select'
}

export function transformJSX_JS(
  code: string,
  filename = 'input.tsx',
  options: TransformOptions = {},
): TransformResult {
  // Plain Mode pre-pass for DIRECT callers (the public `transformJSX` already
  // ran it and stripped the markers, so this is a no-op on that path). The
  // rewritten module is compiled by a nested call, whose own pre-pass finds
  // no marker left; its warnings and map are then laid over the pre-pass's.
  const plained = transformPlain(code, filename, { knownSignals: options.knownSignals })
  if (plained) {
    return withPrepass(
      transformJSX_JS(plained.code, filename, options),
      plained.warnings,
      plained.code === code ? undefined : (plained.map as unknown as GeneratedSourceMap | undefined),
      code,
      filename,
    )
  }
  const ssr = options.ssr === true
  const ssrTemplate = ssr && options.ssrTemplate === true
  // Client emit only — the SSR paths render components through `renderNode`
  // already, so there is nothing to absorb there (and `_ssr`'s preserved-hole
  // machinery has its own component-child bail).
  const tplComponentChildren = !ssr && options.templatizeComponentChildren === true
  // > 0 while walking JSX inside an accessor the emit WRAPS (`wrapWalked`).
  // That JSX keeps the h() path: no client template, no `_ssr` string, no
  // rocketstyle collapse — only the reactivity rules every JSX element gets.
  let wrappedJsxDepth = 0
  // True while `sliceHandlerValue` slices an `on*` / `ref` value: the
  // exactly-bare skip (`isBareDomBinding`) then covers component props and
  // children too.
  let inHandlerSlice = false
  // Preserved template holes in SVG/MathML content (`inForeignContent`) that
  // build JSX. They are walked like every other hole, but under
  // `wrappedJsxDepth`: the JSX keeps the h() path, which mounts each element
  // in its parent's namespace (a `_tpl` root is namespaced by its own tag).
  const hPathHoles = new Set<N>()
  // The CLIENT compile's value of the option, read by the SSR emit to work out
  // which elements the client lowers to templates (see `ssrEnterElement`).
  const clientTplComponents = options.templatizeComponentChildren === true

  let program: N
  try {
    const result = parseSync(filename, code, {
      sourceType: 'module',
      lang: getLang(filename),
    })
    program = result.program
  } catch {
    return { code, warnings: [] }
  }

  const locate = makeLineIndex(code)

  type Replacement = { start: number; end: number; text: string }
  const replacements: Replacement[] = []
  /**
   * Nodes whose emitted text is RELOCATED into a call-argument position — the
   * preserved holes of a `_tpl` bracketed emission (`_mountChild(<Comp/>, …)`).
   *
   * Every "does this replacement need JSX braces?" decision in this file reads
   * the AST PARENT, which for such a node is still the enclosing JSXElement and
   * so answers YES. That was right while a component child was emitted where it
   * was written; it is wrong once the template pass moves it into an argument,
   * where `{expr}` is not an expression at all. The mismatch produced
   * `_mountChild({__rsCollapse(…)}, __root, null)` — a syntax error, and only
   * for a source that used BOTH `templatizeComponentChildren` and
   * `collapseRocketstyle`, which is why it surfaced when the first defaulted on.
   *
   * Populated before the holes are walked, so any pass that rewrites a node
   * inside one can consult it.
   */
  const argPositionNodes = new Set<N>()
  /** Arms of a `_cond`, which the runtime builds at the mount. */
  const condArms = new Set<N>()
  /** Braces are for a JSX child slot; a relocated hole is not in one. */
  const bracesForParent = (node: N, parent: N | null | undefined): boolean =>
    !argPositionNodes.has(node) &&
    !!parent &&
    (parent.type === 'JSXElement' || parent.type === 'JSXFragment')
  const warnings: CompilerWarning[] = []

  function warn(node: N, message: string, warnCode: CompilerWarning['code']): void {
    const { line, column } = locate(node.start as number)
    warnings.push({ message, line, column, code: warnCode })
  }

  // ── Reactivity lens (opt-in, additive — never affects `result`) ───────────
  const collectLens = options.reactivityLens === true
  const reactivityLens: ReactivitySpan[] = []
  function lens(start: number, end: number, kind: ReactivityKind, detail: string): void {
    if (!collectLens) return
    const a = locate(start)
    const b = locate(end)
    reactivityLens.push({
      start,
      end,
      line: a.line,
      column: a.column,
      endLine: b.line,
      endColumn: b.column,
      kind,
      detail,
    })
  }

  // ── Parent + children maps (built once, eliminates repeated Object.keys) ──
  const parentMap = new WeakMap<object, N>()
  /** Without the word nothing is hoisted, so no body has to be searched for a `var`. */
  const hasVars = /\bvar\b/.test(code)
  const childrenMap = new WeakMap<object, N[]>()

  // A `<select value>` (or `<select {...spread}>`) anywhere in the module: the client emit turns on the
  // runtime's late-option handling (`trackSelectOptions()`, #4820), so apps without
  // one never ship it. The same for an `<input>` whose limits can change its
  // value (`trackInputLimits()`). Mirrors Rust `find_controls`.
  let hasSelectValue = false
  let hasInputLimits = false

  /** Build parent pointers + cached children arrays for the entire AST. */
  function buildMaps(node: N): void {
    if (node.type === 'JSXOpeningElement') {
      hasSelectValue ||= isSelectWithValue(node)
      hasInputLimits ||= isInputWithLimits(node)
    }
    const kids: N[] = []
    const keys = Object.keys(node)
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i]!
      if (key === 'type' || key === 'start' || key === 'end' || key === 'loc' || key === 'range' || TYPE_ONLY_CHILD_KEYS.has(key))
        continue
      const val = node[key]
      if (Array.isArray(val)) {
        for (let j = 0; j < val.length; j++) {
          const item = val[j]
          if (item && typeof item === 'object' && item.type && !TYPE_ONLY_STATEMENTS.has(item.type)) kids.push(item)
        }
      } else if (val && typeof val === 'object' && val.type) {
        kids.push(val)
      }
    }
    childrenMap.set(node, kids)
    for (let i = 0; i < kids.length; i++) {
      parentMap.set(kids[i]!, node)
      buildMaps(kids[i]!)
    }
  }
  buildMaps(program)

  function findParent(node: N): N | undefined {
    return parentMap.get(node)
  }

  /** Fast child iteration using pre-computed children array. */
  function forEachChildFast(node: N, cb: (child: N) => void): void {
    const kids = childrenMap.get(node)
    if (!kids) return
    for (let i = 0; i < kids.length; i++) cb(kids[i]!)
  }

  // ── Static hoisting state ─────────────────────────────────────────────────
  type Hoist = { name: string; text: string }
  const hoists: Hoist[] = []
  let hoistIdx = 0
  // Runtime helpers (`DOM_HELPERS`) this module's output calls.
  const domHelpers = new Set<string>()
  let needsRpImport = false
  let needsRpdImport = false
  let needsPkImport = false
  let needsPpImport = false
  let needsChildImport = false
  let needsFuseImport = false
  // `_slot` (`@pyreon/core`): the SSR emit's range for a fixed child the client
  // lowers to a `<!>` placeholder (see `ssrEnterElement`).
  let needsSlotImport = false
  let needsWrapSpreadImport = false
  let needsBindImportGlobal = false
  let needsRenderEffectImportGlobal = false
  let needsCxImportGlobal = false
  // Compile-to-string SSR fast path (`options.ssrTemplate`): which
  // `@pyreon/runtime-server` helpers this module used.
  let needsSsrImport = false
  let needsSsrChildrenImport = false
  let needsSsrItemImport = false
  let needsSsrNodeImport = false
  let needsSsrDeferredImport = false
  /** Set by `ssrLowerNestedElements`: its non-null result still contains JSX
   * in an operand it kept as source. */
  let ssrLowerResidualJsx = false
  let needsSsrForKeyedImport = false
  let needsEscImport = false
  let needsEscSoleImport = false
  /**
   * The baked namespace-changing ancestors of the element being serialized
   * (`s` = `<svg>`, `m` = `<math>`, `f` = `<foreignObject>`), outermost first.
   * `i` is an element of MathML whose content is HTML (`<mtext>`), `d` a `<desc>`.
   * A `t` is a `<title>` or a `<textarea>` (`TEXT_ONLY_ELEMENTS`): the runtime
   * leaves the comments out of what a hole in there renders.
   *
   * A baked `<svg>` is static TEXT, so the runtime renderer never sees it: a
   * child hole under it (`<svg>{p.child}</svg>` → `_escSole(p.child)`) renders
   * a `<script>`/`<style>` VNode as if it were in HTML, where its text is raw —
   * but the parser is in foreign content there, where the same text is markup.
   * Every CHILD hole under one of these tags therefore carries the path as a
   * trailing argument (`_escSole(p.child, "s")`), and the runtime folds it onto
   * its own namespace (`nsAfterPath` in @pyreon/runtime-server) to render the
   * hole in the parser's namespace. Attribute holes do not need it. Mirrored by
   * `Ctx::ssr_ns_path` in native/src/lib.rs.
   */
  let ssrNsPath = ''
  let needsSsrAttrImport = false
  let needsSsrAttrGenImport = false
  let needsSsrAttrUrlImport = false

  // ── P0 rocketstyle-collapse state ─────────────────────────────────────────
  let needsCollapse = false
  let needsCollapseH = false
  let needsCollapseDyn = false
  let needsCollapseDynH = false
  let needsCollapseNs = false
  /** The last arguments of an `__rsCollapse*` call whose root goes into HTML or SVG: no binder, then what makes it. */
  const collapseMake = (html: string): string => {
    if (!isPlacedHtml(html)) return ''
    needsCollapseNs = true

    return ', null, __tplNs'
  }
  const collapseRuleKeys = new Set<string>()
  const collapseRules: Array<{ ruleKey: string; rules: string[] }> = []

  /**
   * Detect + collapse a literal-prop rocketstyle call site. Conservative
   * bail catalogue (RFC decision 3): PascalCase candidate, every attr a
   * StringLiteral (no spread, no `{expr}`, no boolean attr), children
   * empty or a single static JSXText. The plugin must already have
   * SSR-resolved this exact (component, props, text) tuple — an absent
   * `sites` entry is a hard bail (covers resolver-bailed shapes,
   * cross-package-without-data, anything uncertain). Emits ONE
   * `_rsCollapse(tpl, light, dark, () => mode()==='dark')` (dual-emit)
   * plus a once-per-module idempotent `injectRules`. A false negative is
   * correct-but-slow; a false positive is wrong output — so every
   * uncertain signal returns false.
   */
  function tryRocketstyleCollapse(node: N): boolean {
    const cfg = options.collapseRocketstyle
    if (!cfg || wrappedJsxDepth > 0) return false
    const tag = jsxTagName(node)
    if (!isComponentTag(tag)) return false
    if (!cfg.candidates.has(tag)) return false
    // Shared bail catalogue — IDENTICAL to scanCollapsibleSites (the
    // plugin scans with the same predicate, so its resolved `sites`
    // keys match these lookups exactly; no drift possible).
    const shape = detectCollapsibleShape(node, tag)
    // Fallthrough chain — same conservative discipline at each layer:
    //   1. on*-handler-only partial (literal dim props + handlers)
    //   2. dynamic-prop partial (ternary-of-two-literals on ≤1 dim prop,
    //      no handlers — handler-combined dynamic is a future PR's scope)
    if (!shape)
      return (
        tryPartialCollapse(node, tag) ||
        tryDynamicCollapse(node, tag) ||
        tryElementChildCollapse(node, tag)
      )
    const { props, childrenText } = shape
    const key = rocketstyleCollapseKey(tag, props, childrenText)
    const site = cfg.sites.get(key)
    if (!site) return false // not resolved → keep normal rocketstyle mount
    const call =
      `__rsCollapse(${JSON.stringify(site.templateHtml)}, ` +
      `${JSON.stringify(site.lightClass)}, ${JSON.stringify(site.darkClass)}, ` +
      `() => __pyrCtx(__pyrUi)().mode === "dark"${collapseMake(site.templateHtml)})`
    const start = node.start as number
    const end = node.end as number
    const parent = findParent(node)
    const needsBraces = bracesForParent(node, parent)
    replacements.push({ start, end, text: needsBraces ? `{${call}}` : call })
    needsCollapse = true
    if (!collapseRuleKeys.has(site.ruleKey)) {
      collapseRuleKeys.add(site.ruleKey)
      collapseRules.push({ ruleKey: site.ruleKey, rules: site.rules })
    }

    return true
  }

  /**
   * PR 3 of the partial-collapse build (open-work #1). The `on*`-handler-
   * only fallback `tryRocketstyleCollapse` defers to when the FULL
   * `detectCollapsibleShape` bails. Identical site-resolution contract as
   * the full path — handlers are orthogonal to the SSR-resolved styler
   * class, so the literal-prop subset feeds the UNCHANGED
   * `rocketstyleCollapseKey` and the resolver's pre-resolved
   * `templateHtml`/`lightClass`/`darkClass` are byte-identical to a
   * full-collapse site's. The ONLY difference vs the full emit is
   * `__rsCollapseH(...)` with a handlers object literal built from the
   * sliced source spans `detectPartialCollapsibleShape` (PR 1) returned;
   * the runtime helper (`_rsCollapseH`, PR 2 / #681) re-attaches them
   * through the canonical event path. Same conservative discipline: an
   * unresolved key, the option absent, or any non-handler non-literal
   * shape ⇒ keep the normal mount (return false).
   */
  /**
   * Re-emit a collapse site's peeled attribute expression as the component's
   * normal (h()-path) mount would: an `on*` handler the `sliceExpr` of
   * `sliceUnwrappedAttrValue`, a dynamic prop's ternary test the full
   * `sliceExpr` its `_rp(() => …)` wrap would get. A verbatim source slice left
   * `count + 1` in a handler and `() => (active) ? 0 : 1` in the dispatcher
   * (always the truthy variant). The span always names a node of `node`'s own
   * attributes (the detectors took it from there); the source slice is only a
   * defensive fallback.
   */
  function collapseAttrExprText(node: N, start: number, end: number): string {
    for (const attr of jsxAttrs(node)) {
      if (attr.type !== 'JSXAttribute' || attr.value?.type !== 'JSXExpressionContainer') continue
      const e = attr.value.expression
      if (!e || e.type === 'JSXEmptyExpression') continue
      // The whole value is a peeled `on*` handler.
      if (e.start === start && e.end === end) return sliceListener(e)
      if (e.type === 'ConditionalExpression' && e.test.start === start && e.test.end === end) {
        return sliceExpr(e.test)
      }
    }

    return code.slice(start, end)
  }

  /**
   * `valueIndex` of a `__rsCollapseDyn` call. The element is built where it is
   * mounted, so a plain condition is taken where the JSX stands, like the plain
   * values of every other late element.
   */
  function collapseIndex(node: N, start: number, end: number): string {
    const text = collapseAttrExprText(node, start, end)
    const test = jsxAttrs(node)
      .map((attr) => attr.value?.expression?.test)
      .find((t) => t?.start === start && t.end === end)
    if (!test || isDynamic(test) || !canChange(test) || isMountedAtOnce(node)) return `() => (${text}) ? 0 : 1`

    return handOver('() => __v0 ? 0 : 1', [text])
  }

  function tryPartialCollapse(node: N, tag: string): boolean {
    const cfg = options.collapseRocketstyle
    if (!cfg) return false
    const partial = detectPartialCollapsibleShape(node, tag)
    if (!partial) return false
    const { props, childrenText, handlers } = partial
    const key = rocketstyleCollapseKey(tag, props, childrenText)
    const site = cfg.sites.get(key)
    if (!site) return false // not resolved → keep normal rocketstyle mount
    // `{ "onClick": (<sliced expr>), … }` — each handler expression is
    // re-emitted verbatim from its source span (paren-wrapped so an
    // arrow / sequence expr stays a single argument).
    const handlerObj = `{ ${handlers
      .map((h) => `${JSON.stringify(h.name)}: (${collapseAttrExprText(node, h.exprStart, h.exprEnd)})`)
      .join(', ')} }`
    const call =
      `__rsCollapseH(${JSON.stringify(site.templateHtml)}, ` +
      `${JSON.stringify(site.lightClass)}, ${JSON.stringify(site.darkClass)}, ` +
      `() => __pyrCtx(__pyrUi)().mode === "dark", ${handlerObj}${collapseMake(site.templateHtml)})`
    const start = node.start as number
    const end = node.end as number
    const parent = findParent(node)
    const needsBraces = bracesForParent(node, parent)
    replacements.push({ start, end, text: needsBraces ? `{${call}}` : call })
    needsCollapse = true
    needsCollapseH = true
    if (!collapseRuleKeys.has(site.ruleKey)) {
      collapseRuleKeys.add(site.ruleKey)
      collapseRules.push({ ruleKey: site.ruleKey, rules: site.rules })
    }

    return true
  }

  /**
   * PR 3 of the dynamic-prop partial-collapse build (open-work #1
   * dynamic-prop bucket = 15.3% of all real-corpus sites; the
   * next-bigger bite after the just-shipped `on*`-handler partial).
   * The dynamic-prop fallback `tryRocketstyleCollapse` defers to when
   * BOTH the full and the on*-handler-partial paths bail.
   *
   * Same site-resolution contract as the full path — the dynamic prop
   * is replaced with EACH literal value to compute TWO keys; the
   * resolver pre-renders both via the existing SSR pipeline; if both
   * lookups succeed AND the structural template is byte-identical
   * across values, emit `__rsCollapseDyn(html, [classes...], () =>
   * cond ? 0 : 1, () => __pyrCtx(__pyrUi)().mode === "dark")` — the runtime helper
   * dispatches across `(value × mode)` with a stride-2
   * value-major class layout.
   *
   * Conservative discipline:
   *   - Either expanded key missing from sites map ⇒ bail (an
   *     intermittent resolver failure on one value mustn't half-collapse)
   *   - Divergent template HTML across values ⇒ bail (the dispatcher
   *     assumes a shared template; deriveCollapseDyn cannot be done
   *     across values that produce structurally different markup —
   *     this is the cross-value parallel of `deriveCollapse`'s
   *     light↔dark template-divergence bail)
   *
   * Handler-combined sites: when the detected dynamic site has `on*`
   * handlers (the most common real-corpus shape — bail-census measured
   * the no-handler subset at 0.2% of all sites; handler-combined is
   * the bulk of the 15.4% dynamic-prop bucket), emit
   * `__rsCollapseDynH(...)` (PR A: runtime helper) instead of
   * `__rsCollapseDyn(...)`. Handlers are orthogonal to the SSR-
   * resolved styler class (the resolver pre-renders both values
   * identically regardless of handlers); the union helper just
   * re-attaches them through the same canonical `_bindEvent` path
   * `tryPartialCollapse` uses.
   *
   * Rule injection unions the rule sets across both values (each value
   * may inject distinct CSS rules — e.g. `state="primary"` and
   * `state="secondary"` produce different background-color rules); the
   * union is the byte-set the dispatcher will need at runtime regardless
   * of which value the cond resolves to. Idempotent by per-value
   * `ruleKey` so a re-resolve / HMR is a no-op.
   */
  function tryDynamicCollapse(node: N, tag: string): boolean {
    const cfg = options.collapseRocketstyle
    if (!cfg) return false
    const dyn = detectDynamicCollapsibleShape(node, tag)
    if (!dyn) return false
    const { props, childrenText, dynamicProp, handlers } = dyn
    // Look up BOTH expanded sites (one per literal value). The scan's
    // dynamic-prop fallthrough (above in this file) emits a CollapsibleSite
    // for each value with identical key construction, so these lookups
    // must succeed iff both resolved.
    const truthyProps = { ...props, [dynamicProp.name]: dynamicProp.valueTruthy }
    const falsyProps = { ...props, [dynamicProp.name]: dynamicProp.valueFalsy }
    const truthyKey = rocketstyleCollapseKey(tag, truthyProps, childrenText)
    const falsyKey = rocketstyleCollapseKey(tag, falsyProps, childrenText)
    const truthySite = cfg.sites.get(truthyKey)
    const falsySite = cfg.sites.get(falsyKey)
    if (!truthySite || !falsySite) return false // half-resolved ⇒ keep normal mount
    // Cross-value template parity — the dispatcher reuses ONE `_tpl`
    // across both values; divergent markup means we'd silently pick
    // the truthy variant's HTML for falsy too. Bail conservatively.
    if (truthySite.templateHtml !== falsySite.templateHtml) return false

    // Build the stride-2 value-major class array (consumed by
    // `_rsCollapseDyn`): `[v0_light, v0_dark, v1_light, v1_dark]` where
    // v0 = truthy (cond → 0), v1 = falsy (cond → 1).
    const classes = [
      truthySite.lightClass,
      truthySite.darkClass,
      falsySite.lightClass,
      falsySite.darkClass,
    ]
    const index = collapseIndex(node, dynamicProp.condStart, dynamicProp.condEnd)

    // Handler-combined sites route to `__rsCollapseDynH(...)` (PR A
    // runtime helper) — handlers re-attached after the class dispatcher
    // via the canonical `_bindEvent` path, byte-identical to how
    // `tryPartialCollapse` re-emits handlers via `__rsCollapseH`.
    // No-handler sites stay on `__rsCollapseDyn(...)` (lighter — no
    // handlers parameter, no loop allocation).
    let call: string
    if (handlers.length > 0) {
      const handlerObj = `{ ${handlers
        .map((h) => `${JSON.stringify(h.name)}: (${collapseAttrExprText(node, h.exprStart, h.exprEnd)})`)
        .join(', ')} }`
      call =
        `__rsCollapseDynH(${JSON.stringify(truthySite.templateHtml)}, ` +
        `${JSON.stringify(classes)}, ` +
        `${index}, ` +
        `() => __pyrCtx(__pyrUi)().mode === "dark", ` +
        `${handlerObj}${collapseMake(truthySite.templateHtml)})`
      needsCollapseDynH = true
    } else {
      call =
        `__rsCollapseDyn(${JSON.stringify(truthySite.templateHtml)}, ` +
        `${JSON.stringify(classes)}, ` +
        `${index}, ` +
        `() => __pyrCtx(__pyrUi)().mode === "dark"${collapseMake(truthySite.templateHtml)})`
      needsCollapseDyn = true
    }
    const start = node.start as number
    const end = node.end as number
    const parent = findParent(node)
    const needsBraces = bracesForParent(node, parent)
    replacements.push({ start, end, text: needsBraces ? `{${call}}` : call })
    // Union BOTH value's rule bundles into the per-module injection.
    // De-dupe by ruleKey (the FNV-1a hash from the resolver) so two
    // dynamic sites sharing a value pay one injection.
    for (const site of [truthySite, falsySite]) {
      if (!collapseRuleKeys.has(site.ruleKey)) {
        collapseRuleKeys.add(site.ruleKey)
        collapseRules.push({ ruleKey: site.ruleKey, rules: site.rules })
      }
    }

    return true
  }

  /**
   * Element-child collapse (PR 2). The fallback `tryRocketstyleCollapse`
   * reaches LAST (after full / partial / dynamic all bail). Literal root
   * props + recursively-static element children. Because the resolver
   * SSR-renders the REAL component WITH its child subtree and bakes the
   * full output HTML, the emit is the UNCHANGED `__rsCollapse(...)` — no
   * new runtime helper (the cloned template already contains the
   * children). The key uses `serializeStaticChildren` so the lookup
   * matches the scan's element-child entry. Conservative: an unresolved
   * key (resolver bailed) keeps the normal mount.
   */
  function tryElementChildCollapse(node: N, tag: string): boolean {
    const cfg = options.collapseRocketstyle
    if (!cfg) return false
    const elem = detectElementChildCollapsibleShape(node, tag)
    if (!elem) return false
    const key = rocketstyleCollapseKey(tag, elem.props, elem.childrenKey)
    const site = cfg.sites.get(key)
    if (!site) return false // not resolved → keep normal mount
    const call =
      `__rsCollapse(${JSON.stringify(site.templateHtml)}, ` +
      `${JSON.stringify(site.lightClass)}, ${JSON.stringify(site.darkClass)}, ` +
      `() => __pyrCtx(__pyrUi)().mode === "dark"${collapseMake(site.templateHtml)})`
    const start = node.start as number
    const end = node.end as number
    const parent = findParent(node)
    const needsBraces = bracesForParent(node, parent)
    replacements.push({ start, end, text: needsBraces ? `{${call}}` : call })
    needsCollapse = true
    if (!collapseRuleKeys.has(site.ruleKey)) {
      collapseRuleKeys.add(site.ruleKey)
      collapseRules.push({ ruleKey: site.ruleKey, rules: site.rules })
    }

    return true
  }

  function maybeHoist(node: N): string | null {
    if ((node.type === 'JSXElement' || node.type === 'JSXFragment') && isStaticJSXNode(node)) {
      const name = `_$h${hoistIdx++}`
      const text = code.slice(node.start as number, node.end as number)
      hoists.push({ name, text })
      lens(
        node.start as number,
        node.end as number,
        'hoisted-static',
        'static — hoisted once to module scope, never re-evaluated',
      )

      return name
    }

    return null
  }

  function wrap(expr: N, [before, after]: readonly [string, string] = ['', '']): void {
    const start = expr.start as number
    const end = expr.end as number
    if (containsJsx(expr)) {
      wrapWalked(expr, `${before}() => (`, `)${after}`)
      lens(start, end, 'reactive', 'live — re-evaluates whenever its signals change')

      return
    }
    const sliced = sliceExpr(expr)
    // An expression that STARTS with `{` (a literal, or `{…}.key` / `{…}[k]`)
    // must be parenthesized: `() => { a: s() }.a` parses as a block. Keyed on
    // the emitted text, which is exact: the leading token is `{` iff the
    // expression starts with an object literal (a leading `(` is user parens).
    const text = sliced.startsWith('{') ? `() => (${sliced})` : `() => ${sliced}`
    replacements.push({ start, end, text: `${before}${text}${after}` })
    lens(start, end, 'reactive', 'live — re-evaluates whenever its signals change')
  }

  /**
   * What goes around the accessor of a component's child: nothing, or `_child(…)`
   * when it is the only child and can be a function. The component may call that
   * function with arguments (`<Async>{props.children}</Async>`), and a bare
   * accessor would drop them. Several children are a list, which nobody calls.
   * Mirrored by `child_accessor` in `native/src/lib.rs`.
   */
  function childAccessor(child: N, parent: N, expr: N): readonly [string, string] {
    if (!isComponentElement(parent) || !canBeFunction(expr) || !isOnlyChild(child, parent)) return ['', '']
    needsChildImport = true

    return ['_child(', ')']
  }

  /**
   * Can the value be a function without a call that made it? A name, a member, a
   * written function, or a condition with such a branch. A CALL is not one, on
   * purpose: nearly every child that changes is a call that gives text
   * (`{count()}`, `{t('title')}`), and each would carry the helper. A component
   * hands on what a call returns with `children={render()}`. Mirrored by
   * `can_be_function` in `native/src/lib.rs`.
   */
  function canBeFunction(node: N): boolean {
    const n = unwrapTypeLayers(node)
    switch (n.type) {
      case 'Identifier':
        // A signal's name is written as its call.
        return n.name !== 'undefined' && !isSignalRead(n)
      case 'MemberExpression':
      case 'ArrowFunctionExpression':
      case 'FunctionExpression':
        return true
      case 'ChainExpression':
        return canBeFunction(n.expression)
      case 'ConditionalExpression':
        return canBeFunction(n.consequent) || canBeFunction(n.alternate)
      case 'LogicalExpression':
        // What `&&` gives from its left side is falsy, so it is no function.
        return canBeFunction(n.right) || (n.operator !== '&&' && canBeFunction(n.left))
      default:
        return false
    }
  }

  /**
   * Wrap an accessor around an expression that BUILDS JSX, walking it in place
   * instead of slicing it.
   *
   * A slice is raw source, so JSX inside it never received the rules every
   * other JSX element gets: `{row.label()}` was not made an accessor, a
   * component's `label={row.label()}` got no `_rp`. In a list that keeps rows by
   * key (`{rows().map((row) => <li key={row.id}>{row.label()}</li>)}` under a
   * component or another h()-path parent), the read ran in the LIST's accessor
   * instead, the reconciler kept the row for the unchanged key, and the cell
   * never updated. Walked, the row reads its own signal, exactly as a `<For>`
   * row does. The JSX stays on the h() path (`wrappedJsxDepth`): whether a
   * component that receives these children can take template items is a
   * separate question, and this keeps every value it receives a vnode.
   *
   * Zero-width edits around the untouched range, as the `marks` placeholder
   * does; the closer goes after the walk so an edit the walk inserts at the end
   * offset lands inside it. Mirrored by `wrap_walked` in the Rust backend.
   */
  function wrapWalked(expr: N, open: string, close: string): void {
    replacements.push({ start: expr.start as number, end: expr.start as number, text: open })
    walkHPath(expr)
    replacements.push({ start: expr.end as number, end: expr.end as number, text: close })
  }

  /**
   * Walk an expression in place with its JSX kept on the h() path
   * (`wrappedJsxDepth`) — the walk `wrapWalked` runs, with no accessor around
   * it. Used for a value that BUILDS JSX and is not itself an accessor: a
   * render prop (`render={() => <Show when={open} />}`), a handler or ref that
   * builds JSX. Mirrored by `walk_h_path` in the Rust backend.
   */
  function walkHPath(expr: N): void {
    wrappedJsxDepth++
    try {
      walkUnslicedExpr(expr)
    } finally {
      wrappedJsxDepth--
    }
  }

  /** A component prop value that builds JSX: walked, not sliced (see `wrapWalked`). */
  function wrapWalkedProp(expr: N): void {
    needsRpImport = true
    wrapWalked(expr, '_rp(() => (', '))')
    lens(
      expr.start as number,
      expr.end as number,
      'reactive-prop',
      'live prop — signal reads here are tracked into the component',
    )
  }

  // ── Late templates ────────────────────────────────────────────────────────

  /**
   * Is this element mounted as soon as it is made, with nothing in between? Two
   * places are: the root a component returns, also inside a fragment, and a `<For>`
   * row. Everywhere else the element is a value (a `const`, a prop, an entry of an
   * array, what a helper returns), so its template is LATE: it is built where it is
   * mounted, and again if it is mounted again (`TPL_LATE` in runtime-dom). An arm
   * of `_cond` is a function the runtime calls at the mount.
   *
   * Those are not late ON PURPOSE. Late would show the same values, because no code
   * of the user runs in between. But a hook in the JSX (`href={useHref()}`) would
   * leave the setup of its component, and its `onMount()` would never run.
   *
   * In a fragment it waits behind something that runs code at its mount, as in 0.59:
   * `<><Load /><p>{format(store.user)}</p></>`.
   */
  function isMountedAtOnce(node: N): boolean {
    return condArms.has(node) || (isRootPart(node) && !partsInFront(node).some(runsAtItsMount))
  }

  /** The root of a component or a `<For>` row, or a part of the fragment that is the root. */
  function isRootPart(node: N): boolean {
    const fn = functionReturning(withFragments(node))
    if (!fn || fn.async || fn.generator) return false
    const holder = findParent(fn)
    if (isCapitalizedComponent(fn, holder)) return true
    const row = holder?.type === 'JSXExpressionContainer' ? findParent(holder) : undefined

    return row?.type === 'JSXElement' && jsxTagName(row) === 'For'
  }

  /** What stands in front of this part of a fragment, and of the fragments around that. */
  function partsInFront(node: N): N[] {
    const whole = wholeValue(node)
    const p = findParent(whole)
    const isInBraces = p?.type === 'JSXExpressionContainer'
    const fragment = isInBraces ? findParent(p) : p
    if (fragment?.type !== 'JSXFragment') return []
    const parts = jsxChildren(fragment)

    return [...partsInFront(fragment), ...parts.slice(0, parts.indexOf(isInBraces ? p : whole))]
  }

  /**
   * Does this child of a fragment run code when it is mounted? A template has run by then. An
   * element with a spread may be none (`isLiveSpread`), so it counts as one that runs, as in 0.59,
   * and so does one with a mix in a `<title>` or a `<textarea>`: whether it fuses is asked later.
   * Mirrors `runs_at_its_mount` in lib.rs.
   */
  function runsAtItsMount(child: N): boolean {
    if (child.type === 'JSXFragment') return jsxChildren(child).some(runsAtItsMount)
    if (child.type === 'JSXExpressionContainer') return child.expression.type !== 'JSXEmptyExpression' && child.expression.type !== 'Literal'
    if (child.type !== 'JSXElement') return child.type !== 'JSXText'
    if (jsxAttrs(child).some((a) => a.type === 'JSXSpreadAttribute')) return true
    if (!isSelfClosing(child)) return templateElementCount(child, true, clientTplComponents, false, false) < 1

    return isComponentElement(child) || jsxAttrs(child).some((a) => a.value && a.value.type !== 'Literal')
  }

  /** Can this child of a fragment be a node of the page? Not a blank text, and no comment. */
  function showsSomething(child: N): boolean {
    if (child.type === 'JSXText') return /[^ \t\r\n]/.test(child.value)

    return child.type !== 'JSXExpressionContainer' || child.expression.type !== 'JSXEmptyExpression'
  }

  /** The function that returns `value`: by a `return`, or as the body of an arrow. */
  function functionReturning(value: N): N | undefined {
    let p = findParent(value)
    if (p?.type === 'ArrowFunctionExpression') return p.body === value ? p : undefined
    if (p?.type !== 'ReturnStatement') return undefined
    while (p && !FUNCTION_NODE_TYPES.has(p.type)) p = findParent(p)

    return p
  }

  /** `wholeValue`, and out of every fragment around it: `<>{x && node}</>`. */
  function withFragments(node: N): N {
    const whole = wholeValue(node)
    const p = findParent(whole)
    const fragment = p?.type === 'JSXExpressionContainer' ? findParent(p) : p

    return fragment?.type === 'JSXFragment' ? withFragments(fragment) : whole
  }

  /** The largest expression that `node` can be the value of: `x as T`, `a && x`, `t ? x : y`. */
  function wholeValue(node: N): N {
    let whole = node
    for (let p = findParent(node); p; p = findParent(p)) {
      if (!TYPE_LAYERS.has(p.type) && p.type !== 'LogicalExpression' && (p.type !== 'ConditionalExpression' || p.test === whole)) break
      whole = p
    }

    return whole
  }

  /**
   * Names the file declares, and names that can get another value: written
   * somewhere, or a `var`, which can be declared again. By name, for the whole
   * file: a shared name only takes a value early that did not have to be.
   */
  let bindingNames: { declared: Set<string>; written: Set<string> } | null = null
  function allBindingNames(): { declared: Set<string>; written: Set<string> } {
    if (bindingNames !== null) return bindingNames
    const declared = new Set<string>()
    const written = new Set<string>()
    forEachBindingAndWrite(
      program,
      forEachChildFast,
      (name, isVar) => (isVar ? written : declared).add(name),
      (name) => written.add(name),
    )
    bindingNames = { declared, written }

    return bindingNames
  }

  /**
   * Can this expression have another value at the mount than where the JSX
   * stands? A literal, a function and a name that is never written again cannot.
   * A property can, and so can a name written elsewhere or not declared here. A
   * live expression inside nested JSX (a call, a prop, a signal) is a binding,
   * which reads at the mount by design.
   */
  function canChange(raw: N): boolean {
    const node = unwrapTypeLayers(raw)
    switch (node.type) {
      case 'Identifier': {
        const { declared, written } = allBindingNames()
        return node.name !== 'undefined' && (written.has(node.name) || !declared.has(node.name))
      }
      // Reads or does something that can be different, or not done yet, later.
      case 'MemberExpression':
      case 'ThisExpression':
      case 'SpreadElement':
      case 'NewExpression':
      case 'TaggedTemplateExpression':
      case 'AssignmentExpression':
      case 'UpdateExpression':
      case 'AwaitExpression':
      case 'YieldExpression':
      case 'ImportExpression':
        return true
      case 'ArrowFunctionExpression':
      case 'FunctionExpression':
      case 'ClassExpression':
        return false
      case 'CallExpression':
        return isGlobalPureStaticCall(node) ? false : !isPureCoercionCall(node) || (node.arguments ?? []).some(canChange)
      case 'Property':
      case 'ObjectProperty':
        return (node.computed && canChange(node.key)) || canChange(node.value)
      case 'JSXElement': {
        const tag = jsxTagName(node)
        const name = node.openingElement.name
        if (name.type === 'JSXMemberExpression' || (isComponentTag(tag) && allBindingNames().written.has(tag))) return true
        return [...jsxAttrs(node), ...jsxChildren(node)].some(canChange)
      }
      case 'JSXAttribute':
        return !!node.value && canChange(node.value)
      case 'JSXSpreadAttribute':
        return !isDynamic(node.argument) && canChange(node.argument)
      case 'JSXExpressionContainer':
        return node.expression.type !== 'JSXEmptyExpression' && !isDynamic(node.expression) && canChange(node.expression)
      default: {
        let found = false
        forEachChildFast(node, (c) => {
          found ||= canChange(c)
        })

        return found
      }
    }
  }

  let takenValues: TakenValues | null = null

  /** The variables of the file, found once. */
  function variables(): TakenValues {
    return (takenValues ??= new TakenValues(program, forEachChildFast, isDynamic))
  }

  /**
   * How `expr`, a plain value of the late element `node`, gets to it (see
   * `taken-values.ts`): `[]` where the JSX stands, `null` with the element.
   *
   * A child of another element waits like one that calls something: a component in front of
   * it may set what it shows, `<main><Load /><p>{store.user}</p></main>`, and the server
   * reads it behind that component too. In braces, `{open && <p>{store.user}</p>}`, it is a
   * value like any other.
   */
  function takeAs(expr: N, node: N, isKeyed = rootKeyArg(node) !== ''): TakeAs {
    if (!canChange(expr)) return null
    if (!isKeyed && !isGivenAsChild(node)) {
      return findParent(node)?.type === 'JSXElement' || expr.end > (fileDoings().firstCall(node) ?? Infinity) ? null : []
    }

    return variables().takeAs(expr, node, isKeyed)
  }

  let builtHere: BuiltHere | null = null

  /** Is a template with this root built where the JSX stands, though it is a value? See `built-here.ts`. */
  function isBuiltHere(node: N): boolean {
    return !waitsForMount(node) && !fileDoings().isKnown(node)
  }

  let shownInHtml: ShownInHtml | null = null

  /** Is it in a variable that is shown in HTML only, as in a `<foreignObject>`? See `shown-in-html.ts`. */
  function isShownInHtml(node: N): boolean {
    shownInHtml ??= new ShownInHtml(program, forEachChildFast, variables(), (el, isForeign) => {
      const tag = jsxTagName(el)
      // A `<div>` is HTML wherever it stands. A `<font>` goes with its place.
      const isHtml = BREAKOUT_TAGS.has(tag) && !SHARED_TAGS.has(tag)

      return childrenForeign(el, tag, isForeign && !isHtml)
    })

    return shownInHtml.has(node)
  }

  /** The same for the warning in `read-once.ts`, which asks about an element that reads a variable. */
  function templateBuiltAt(node: N): 'jsx' | 'mount' | null {
    if (!clientTemplatesRoot(node)) return null

    return waitsForMount(node) ? 'mount' : 'jsx'
  }

  /** As in 0.59: an element with a key, and a child of an element, a fragment or a component. */
  function waitsForMount(node: N): boolean {
    const place = findParent(node)?.type
    if (rootKeyArg(node) !== '' || place === 'JSXElement' || place === 'JSXFragment') return true

    return place === 'JSXExpressionContainer' && hasComponent(node)
  }

  /**
   * A child of a component, or of a fragment or an element in its children or props. A
   * component can hide them until there is something to read:
   * `<Show when={user}><div><Icon /><p>{format(user.name)}</p></div></Show>`.
   */
  function isContentOfComponent(node: N): boolean {
    let p = findParent(node)
    if (p?.type !== 'JSXElement' && p?.type !== 'JSXFragment') return false
    while (p && !FUNCTION_NODE_TYPES.has(p.type)) {
      if (p.type === 'JSXElement' && isComponentElement(p)) return true
      p = findParent(p)
    }

    return false
  }

  function fileDoings(): BuiltHere {
    return (builtHere ??= new BuiltHere(program, forEachChildFast, variables(), { isDynamic, isPlainCall }))
  }

  function hasComponent(n: N): boolean {
    if (n.type === 'JSXElement' && isComponentElement(n)) return true
    let found = false
    forEachChildFast(n, (child) => {
      found ||= hasComponent(child)
    })

    return found
  }

  /** Is `node` the only child of `parent`, a component? */
  function isOnlyContent(node: N, parent: N): boolean {
    const shows = (child: N): boolean => child.type !== 'JSXText' || cleanJsxText(child.value ?? child.raw ?? '') !== ''

    return isComponentElement(parent) && jsxChildren(parent).filter(shows).length === 1
  }

  /** Is it a child of a fragment, or the content of a component? */
  function isGivenAsChild(node: N): boolean {
    return findParent(node)?.type === 'JSXFragment' || isContentOfComponent(node)
  }

  /** Does this element read its plain values when it is built? */
  function isReadWhenBuilt(node: N): boolean {
    if (isLateNode(node)) return true

    return (
      clientTemplatesRoot(node) &&
      (isGivenAsChild(node) || rootKeyArg(node) !== '') &&
      !isMountedAtOnce(node)
    )
  }

  /**
   * An element with a spread that has no template now and had one in 0.59, as the content of a
   * component: it is still made at its mount (`_lateNode`).
   */
  function isLateNode(node: N): boolean {
    return jsxAttrs(node).some((attr) => attr.type === 'JSXSpreadAttribute') && isContentOfComponent(node) && wasLateIn059(node)
  }

  /**
   * Did 0.59 make this element, which has a spread and is a child in JSX, at its mount? It
   * did for a template; everything else was read where the JSX stands. Pages count on both:
   * `<Show when={user}><p {...attrsOf(user())}>x</p></Show>` has no user before the mount, and
   * the hook in `<Card><input {...useField()} /></Card>` needs the setup around it. What a
   * call, a getter or a prop does is not known here, so nothing is guessed.
   *
   * These are the conditions 0.59 had, written out. They are not those of today's templates
   * (`hasBailAttr`) and must not follow them: what gets a template may change, when a
   * spread is read may not. `spread-timing.test.ts` holds the table.
   */
  function wasLateIn059(node: N): boolean {
    if (isSelfClosing(node) || elementContainsSuspension(node, true)) return false
    const attrs = jsxAttrs(node)
    const first = attrs.findIndex((attr) => attr.type === 'JSXSpreadAttribute')

    return (
      attrs.slice(first).every((attr) => attr.type === 'JSXSpreadAttribute' && !containsJsx(attr.argument)) &&
      !attrs.some((attr) => jsxAttrName(attr) === 'key') &&
      wasTemplateIn059(node, attrs.slice(0, first), tplComponentChildren && couldHoldComponentIn059(node))
    )
  }

  /** A template with a component in it: only as the child of an element or the only child of a component. */
  function couldHoldComponentIn059(node: N): boolean {
    const parent = findParent(node)
    if (parent?.type !== 'JSXElement') return false

    return isComponentElement(parent) ? meaningfulChildren(parent).length === 1 : jsxTagName(parent) !== ''
  }

  /**
   * Is it the content of a component and holds a component that 0.59 did not put in a
   * template? A component can read its children (`extractDocumentTree` does), and does not see
   * one in a template: `<Doc><Txt>a</Txt><div><Txt>b</Txt></div></Doc>`.
   */
  function holdsSeenComponent(node: N): boolean {
    return holdsComponent(node) && isContentOfComponent(node) && !couldHoldComponentIn059(node)
  }

  function holdsComponent(node: N): boolean {
    return jsxChildren(node).some(
      (child) =>
        (child.type === 'JSXElement' && (isAbsorbableComponentChild(child) || holdsComponent(child))) ||
        (child.type === 'JSXFragment' && holdsComponent(child)),
    )
  }

  /** Without a spread: the element and what is in it. `canHold`: components too. */
  function wasTemplateIn059(node: N, attrs: N[], canHold: boolean): boolean {
    const tag = jsxTagName(node)
    const kids = jsxChildren(node)
    if (!tag || !isLowerCase(tag) || !attrs.every(wasAttrIn059)) return false
    if (isSelfClosing(node)) return true
    if ((RAW_TEXT_ELEMENTS.has(tag) || VOID_ELEMENTS.has(tag)) && kids.length > 0) return false
    // 0.59 looked at the tag alone: `<svg><a><span>` was a template (`false`: not in SVG as far as it knew).
    if (foreignChildrenBreakOut(node, tag, childrenForeign(node, tag, false))) return false

    return wereChildrenIn059(kids, canHold && absorbsComponentChildren(kids), canHold)
  }

  function wasAttrIn059(attr: N): boolean {
    if (attr.type !== 'JSXAttribute') return false
    const name = jsxAttrName(attr)

    return name === 'key' || !(TPL_PROPERTY_ONLY_ATTRS.has(name) || runtimeOnlyAttr(attr, name) || buildsDeclarativeJsx(attr, name))
  }

  function wereChildrenIn059(children: N[], absorb: boolean, canHold: boolean): boolean {
    return children.every((child) => {
      switch (child.type) {
        case 'JSXText':
          return true
        case 'JSXElement':
          return (absorb && isAbsorbableComponentChild(child)) || wasTemplateIn059(child, jsxAttrs(child), canHold)
        case 'JSXExpressionContainer':
          return child.expression.type !== 'JSXElement' && child.expression.type !== 'JSXFragment'
        case 'JSXFragment':
          return wereChildrenIn059(jsxChildren(child), absorb, canHold)
        default:
          return false
      }
    })
  }

  /** What a late element without a template takes where the JSX stands, `null` for one that is made there. */
  function lateNodeTakes(node: N): string[] | null {
    if (ssr || !isLateNode(node)) return null
    // As with a key: a counter that cannot be handed over alone keeps the element where it stands.
    const names = variables().takeAs(node, node, true)

    return names?.length === 0 ? null : (names ?? [])
  }

  /** One value that is handed over: the argument, and what the element has in its place. */
  interface Handed {
    arg: string
    use: string
  }

  /** `as`: see `takeAs`. `i`: its number among the values. */
  function handed(text: string, as: TakeAs, i: number): Handed {
    if (as?.length === 0) return { arg: text, use: `__v${i}` }
    // Read when the element is built, by a function: only `as`, if there are any, are taken.
    const read = `() => (${text})`

    return { arg: as === null ? read : `((${as.join(', ')}) => ${read})(${as.join(', ')})`, use: `__v${i}()` }
  }

  /**
   * `inner`, a function that is called later, gets values from the place where the JSX
   * stands: `((__v0, __v1) => () => …)(n, sum.hours)`.
   */
  function handOver(inner: string, args: string[]): string {
    return `((${args.map((_, i) => `__v${i}`).join(', ')}) => ${inner})(${args.join(', ')})`
  }

  // ── Template emit ─────────────────────────────────────────────────────────

  function tryTemplateEmit(node: N): boolean {
    if (ssr || wrappedJsxDepth > 0) return false
    if (isSelfClosing(node) || holdsSeenComponent(node)) return false
    const elemCount = templateElementCount(node, true)
    if (elemCount < 1) return false
    const holes: N[] = []
    const parent = findParent(node)
    const needsBraces = parent && (parent.type === 'JSXElement' || parent.type === 'JSXFragment')
    const tplCall = buildTemplateCall(node, holes, !isMountedAtOnce(node))
    if (!tplCall) return false
    const start = node.start as number
    const end = node.end as number
    const braced = needsBraces ? `{${tplCall.text}}` : tplCall.text
    domHelpers.add(tplCall.helper)

    if (holes.length === 0) {
      replacements.push({ start, end, text: braced })
      return true
    }

    // BRACKETED emission — the same preserved-hole shape the `_ssrDeferred`
    // path uses. An absorbed COMPONENT child keeps its OWN source range, so the
    // walk still transforms it in place: `_rp` on its props, nested
    // `_tpl`. Emitting sliced text instead silently froze
    // every signal-driven prop under a templatized skeleton (6/26 on
    // `ui-showcase-regression`), because a slice is taken before those
    // transformations exist and the walk never revisits the subtree.
    const parts = braced.split(HOLE_SENTINEL)
    // parts = [seg0, idx0, seg1, idx1, …, segN] — odd entries are hole indices.
    // Holes must appear in source order, each exactly once, for the bracketing
    // to be well-formed. Checked BEFORE any edit is pushed, so a bail leaves
    // no half-emitted template behind.
    let cursor = start
    for (let i = 1; i < parts.length; i += 2) {
      const hole = holes[Number(parts[i])]
      if (!hole || (hole.start as number) < cursor) return false
      cursor = hole.end as number
    }
    cursor = start
    for (let i = 1; i < parts.length; i += 2) {
      const hole = holes[Number(parts[i])]!
      replacements.push({ start: cursor, end: hole.start as number, text: parts[i - 1] as string })
      cursor = hole.end as number
    }
    replacements.push({ start: cursor, end, text: parts[parts.length - 1] as string })

    // Walk each preserved child so it receives the transformations the
    // template's own replacement no longer covers. Mark them FIRST: a pass that
    // rewrites one of these nodes wholesale (rocketstyle collapse) must know the
    // text is headed for an argument, not a JSX child slot.
    for (const hole of holes) argPositionNodes.add(hole)
    for (const hole of holes) {
      if (!hPathHoles.has(hole)) {
        walkUnslicedExpr(hole)
        continue
      }
      wrappedJsxDepth++
      try {
        walkUnslicedExpr(hole)
      } finally {
        wrappedJsxDepth--
      }
    }

    return true
  }

  // ── Compile-to-string SSR fast path (`options.ssrTemplate`) ────────────────
  //
  // Lowers an eligible static-skeleton element tree to a single
  // `_ssr(["<li>…","</li>"], hole0, …)` string template — the SSR analog of the
  // DOM `_tpl()` cloneNode path. Correctness rests entirely on the runtime
  // resolving each hole through the SAME `renderNode` the h() path uses.
  //
  // Eligibility is CONSERVATIVE: `buildSsrBuf` returns null (bail to h()) on ANY
  // shape it can't prove renders byte-identically. A false negative is fine; a
  // false positive is a hydration bug.
  //
  // TWO serialization modes: elements the compiler WOULD recurse into wrap
  // dynamic children in `() =>` accessors, producing `<!--$-->…<!--/$-->`
  // markers. A `.map` CALLBACK BODY is never compiler-recursed, so inside it
  // every expression child is a PLAIN VALUE child — 'mapitem' mode emits bare
  // holes throughout.

  // 'foritem': recursed CHILD semantics (wrap markers on shouldWrap exprs)
  // but a PLAIN-STRING return (`_ssrItem`) — used for the `_ssrForKeyed`
  // item callback, where the per-row `RawHtml` wrap of `_ssr` is a pure
  // alloc (the fused loop appends the string directly; bytes identical).
  type SsrMode = 'recursed' | 'mapitem' | 'foritem'

  interface SsrSourceHole {
    start: number
    end: number
    node: N
    open: string
    close: string
    ns: string
    /** `ssrClient` for the later walk of the preserved range. */
    client: number
  }

  /** Text of an emitted call, or a source range that stays where it is. */
  type SsrPiece = string | SsrSourceHole

  interface SsrBuf {
    statics: string[]
    holes: string[]
    /**
     * Per-hole: is the emitted helper's return type PROVABLY `string`?
     *
     * `_ssrAttr` / `_ssrAttrGen` / `_ssrAttrUrl` are declared `: string`, so a
     * fused concat can interpolate them with no runtime check. `_esc` is
     * `MaybeAsync` (a VNode child delegates to `renderNode`, which can go
     * async) and `_ssrChildren` / `_ssrForKeyed` return `RawHtml`, so those
     * need a `typeof === 'string'` guard before they may be concatenated —
     * see `buildSsrForItemBody`.
     */
    holeStr: boolean[]
    /**
     * Per-hole: a PRESERVED source range, or null for a generated-text hole.
     *
     * Non-null means "this hole's text is the child's own source, left where it
     * is" — see `ssrEmitSourceHole`. The emitter then brackets the range with
     * replacements instead of replacing across it.
     */
    holeSrc: (SsrSourceHole | null)[]
    /**
     * A GENERATED hole's text contains JSX — a VNode built and rendered by
     * `_esc`/`_escSole` the moment the `_ssr(...)` arguments evaluate. Like a
     * preserved component hole, that render must happen at the h() path's
     * render position (context), so the call is wrapped in `_ssrDeferred`.
     * Propagates from `.map` / `<For>` item buffers to the enclosing call.
     */
    deferJsx: boolean
  }

  function ssrEmitStatic(buf: SsrBuf, s: string): void {
    buf.statics[buf.statics.length - 1] += s
  }
  function ssrEmitHole(buf: SsrBuf, exprText: string, provablyString = false): void {
    buf.holes.push(exprText)
    buf.holeStr.push(provablyString)
    buf.holeSrc.push(null)
    buf.statics.push('')
  }

  /**
   * A hole whose text is the child's OWN source range, left in place.
   *
   * Component children cannot be serialized (their output is only known at
   * runtime) and cannot be re-emitted as generated text either: building the
   * `h()` call ourselves would mean duplicating the reactive-prop machinery
   * (`_rp(() => …)` wrapping, hoisting, nested-JSX props) — a reimplementation,
   * which is exactly how these two backends drift apart.
   *
   * So we do not generate the text at all. The element's source range is
   * PRESERVED: `trySsrTemplateEmit` emits its replacements AROUND the range
   * rather than one spanning it, and `walkNode` still visits the child so its
   * props get their normal transformations in place. Replacements stay
   * disjoint (MagicString's `update` throws on overlap), and the component
   * keeps the one code path it already had.
   *
   * Recursed (top-level `_ssr`) mode ONLY — the `mapitem`/`foritem` bodies are
   * built as generated text, so a preserved range has nowhere to live there.
   */
  /**
   * Which component children may become preserved holes.
   *
   * Deliberately conservative on `key`: JSX extracts `key` specially (it is why
   * `<For>` takes `by` and not `key`), so the two paths could disagree on
   * whether it reaches props. Unverified, therefore bailed rather than guessed.
   * Everything else is safe by construction — the source is preserved verbatim,
   * so esbuild lowers it exactly as it would have on the h() path.
   */
  function ssrComponentChildEligible(el: N): boolean {
    for (const a of jsxAttrs(el)) {
      if (a.type === 'JSXAttribute' && jsxAttrName(a) === 'key') {
        return false
      }
    }

    return true
  }

  function ssrEmitSourceHole(
    buf: SsrBuf,
    el: N,
    open = '_ssrNode(',
    close = ')',
    client = ssrClient === SSR_CLIENT_RAW ? SSR_CLIENT_RAW : SSR_CLIENT_NONE,
  ): void {
    buf.holes.push('')
    buf.holeStr.push(false)
    buf.holeSrc.push({
      start: el.start as number,
      end: el.end as number,
      node: el,
      open,
      close,
      ns: ssrNsPath,
      client,
    })
    buf.statics.push('')
  }

  /** A generic attribute (`_ssrAttrGen` fast path is byte-identical): lowercase
   * name, not class/style, not aria-*, not URL-bearing. Everything else needs
   * `renderProp`'s full logic (`_ssrAttr`). */
  function ssrAttrIsGeneric(name: string): boolean {
    if (UPPER_RE.test(name)) return false
    if (name === 'class' || name === 'style') return false
    if (name.charCodeAt(0) === 97 && name.startsWith('aria-')) return false
    if (SSR_URL_ATTRS.has(name)) return false

    return true
  }

  // ── Proven-non-null-non-boolean dynamic-attr baking ────────────────────────
  // When a dynamic attr's value EXPRESSION is syntactically provably a
  // string/number (never null/undefined/false/true), `renderProp`'s null-omit +
  // boolean branches are DEAD, so ` name="` + `_esc(value)` + `"` is byte-
  // identical to `renderProp` — and matches Solid's template baking (name +
  // quotes static, only the value escaped at runtime). Anything not provable
  // keeps the runtime `_ssrAttr*` (null-omit safety preserved).

  /**
   * Is the global `name` provably NOT rebound anywhere in the module? Used for
   * the roots of `PURE_CALLS` names (`parseInt`, `Math`, `JSON`, …): a
   * file-local `parseInt` or `Math` that returns an accessor must bind live
   * (#5244); by the SSR emit's `ssrProvablyString` / number checks for
   * `String` / `Number`; and by the pure-coercion rule (`String(x)` returns
   * data, #5217): a file-local `String` that returns an accessor must bind
   * live. A call (`parseInt(x)`) or a member read
   * (`Math.max`) is a use of the global. Any other occurrence of the
   * identifier (a declaration, a parameter, a rest element `...Math`, an
   * import specifier, an object key, a word in a string or comment) counts as
   * a rebinding, as does a `function` / `class` declaration of the name. A
   * conservative false only forgoes a shortcut (the value is bound like any
   * other call; the SSR runtime helper renders byte-identically), never
   * correctness. Memoised per module: one regex scan per name, made only once
   * a caller asks.
   *
   * "Whitespace" is JS's `\s` set throughout (the tokenizer's whitespace and
   * line terminators: NBSP, `\v`, U+FEFF, U+2028, …), and between `function`
   * (or `function*`) / `class` and the name a block or line comment counts as
   * whitespace too. The Rust twin (`global_intact`) uses the same set and the
   * same comment rule. Declarations are found by a forward scan
   * (`declaresGlobal`), not a regex: a regex over long gaps backtracks
   * quadratically, and a scan treats each comment as one unit.
   */
  const globalIntactMemo = new Map<string, boolean>()
  let gapIndex: GapIndex | undefined
  function globalIntact(name: string): boolean {
    let v = globalIntactMemo.get(name)
    if (v === undefined) {
      v =
        !new RegExp(`(?<![\\w$])(?<!(?<!\\.\\.)\\.)${name}(?![\\w$])(?!\\s*[(.])`).test(code) &&
        !declaresGlobal((gapIndex ??= createGapIndex(code)), name)
      globalIntactMemo.set(name, v)
    }

    return v
  }

  /** `isPureStaticCall` whose callee root is the global (`globalIntact`). */
  function isGlobalPureStaticCall(node: N): boolean {
    if (!isPureStaticCall(node)) return false
    const callee = node.callee

    return globalIntact(callee.type === 'Identifier' ? callee.name : callee.object.name)
  }

  /** The expression provably evaluates to a STRING (never null/bool). */
  function ssrProvablyString(node: N): boolean {
    node = unwrapTypeLayers(node)
    if (isStringLiteral(node) || node.type === 'TemplateLiteral') return true
    if (node.type === 'CallExpression') {
      const callee = node.callee
      // `String(x)` global coercion → always a string — when `String` IS the
      // global. A module that binds the name (a param, an import, a local)
      // makes the call whatever that binding returns, so a shadowed name
      // proves nothing and keeps the runtime helper (null-omit safety).
      // A method call (`x.join()`, `n.toFixed(2)`) proves NOTHING: the
      // receiver is untyped, so the name says only what a built-in of that
      // name returns — a user object's `join()` returning null baked
      // `name="null"` where the h() path omits the attribute.
      if (callee?.type === 'Identifier' && callee.name === 'String') return globalIntact('String')
      return false
    }
    // `a + b` where EITHER operand is provably a string → string concat coerces
    // the other side, so the whole expression is a string regardless of it.
    if (node.type === 'BinaryExpression' && node.operator === '+') {
      return ssrProvablyString(node.left) || ssrProvablyString(node.right)
    }
    if (node.type === 'ConditionalExpression') {
      return ssrProvablyString(node.consequent) && ssrProvablyString(node.alternate)
    }

    return false
  }

  /** The expression provably evaluates to a string OR number (never null/bool). */
  function ssrProvablyNonNullNonBoolean(node: N): boolean {
    node = unwrapTypeLayers(node)
    if (ssrProvablyString(node)) return true
    if (
      node.type === 'NumericLiteral' ||
      (node.type === 'Literal' && typeof node.value === 'number')
    ) {
      return true
    }
    // `Number(x)` → always a number (NaN is still a number) — same global
    // caveat as `String` above.
    if (node.type === 'CallExpression' && node.callee?.type === 'Identifier' && node.callee.name === 'Number') {
      return globalIntact('Number')
    }
    // `a + b` with both operands non-null-non-boolean → number-or-string.
    if (node.type === 'BinaryExpression' && node.operator === '+') {
      return ssrProvablyNonNullNonBoolean(node.left) && ssrProvablyNonNullNonBoolean(node.right)
    }
    if (node.type === 'ConditionalExpression') {
      return (
        ssrProvablyNonNullNonBoolean(node.consequent) &&
        ssrProvablyNonNullNonBoolean(node.alternate)
      )
    }

    return false
  }

  /** The URL value provably starts with a safe char (so `isUnsafeUrl` is always
   * false → the guard branch of `renderProp`/`_ssrAttrUrl` is dead). */
  function ssrProvablySafeUrl(node: N): boolean {
    node = unwrapTypeLayers(node)
    if (isStringLiteral(node)) return SSR_SAFE_URL_START_RE.test(node.value)
    // Template literal: the first quasi's first char determines the start.
    if (node.type === 'TemplateLiteral') {
      const first = node.quasis?.[0]
      const raw = (first?.value?.cooked ?? first?.value?.raw ?? '') as string
      return SSR_SAFE_URL_START_RE.test(raw)
    }
    // `left + right`: the start is `left`'s start.
    if (node.type === 'BinaryExpression' && node.operator === '+') {
      return ssrProvablySafeUrl(node.left)
    }
    if (node.type === 'ConditionalExpression') {
      return ssrProvablySafeUrl(node.consequent) && ssrProvablySafeUrl(node.alternate)
    }

    return false
  }

  /** Bake a proven-non-null(-safe-for-url) dynamic attr as ` name="` + `_esc(v)`
   * + `"` — byte-identical to renderProp with dead null/omit/guard branches.
   * Returns false when not provable (caller keeps the runtime `_ssrAttr*`). */
  function ssrTryBakeDynamicAttr(buf: SsrBuf, name: string, valueText: string, expr: N): boolean {
    const generic = ssrAttrIsGeneric(name)
    const url = !generic && SSR_URL_ATTRS.has(name)
    if (!generic && !url) return false // class/style/aria/camelCase → renderProp
    if (!ssrProvablyNonNullNonBoolean(expr)) return false
    if (url && !ssrProvablySafeUrl(expr)) return false
    ssrEmitStatic(buf, ` ${name}="`)
    emitEscHole(buf, valueText, false)
    ssrEmitStatic(buf, '"')

    return true
  }

  /** Emit a dynamic attribute — byte-identical to the h() element path.
   * Generic names take the lean `_ssrAttrGen(name, value)`; URL / class / style
   * / aria / camelCase names take `_ssrAttr(tag, name, value)` (renderProp). */
  function emitSsrAttr(buf: SsrBuf, tag: string, name: string, valueText: string): void {
    if (ssrAttrIsGeneric(name)) {
      ssrEmitHole(buf, `_ssrAttrGen(${JSON.stringify(name)}, ${valueText})`, true)
      needsSsrAttrGenImport = true
    } else if (SSR_URL_ATTRS.has(name)) {
      // Lowercase URL attr — lean url-guard helper (byte-identical to renderProp).
      ssrEmitHole(buf, `_ssrAttrUrl(${JSON.stringify(tag)}, ${JSON.stringify(name)}, ${valueText})`, true)
      needsSsrAttrUrlImport = true
    } else {
      ssrEmitHole(buf, `_ssrAttr(${JSON.stringify(tag)}, ${JSON.stringify(name)}, ${valueText})`, true)
      needsSsrAttrImport = true
    }
  }

  /**
   * Serialize one attribute. Provable-static, lowercase-safe values BAKE into
   * the open tag (fast); everything else — DYNAMIC values, object class/style,
   * camelCase/renamed names, URL-unsafe literals — emits `_ssrAttr(tag, name,
   * expr)`, which reuses `renderProp` VERBATIM and is therefore byte-identical.
   * Returns false to BAIL the whole element (spread, innerHTML content, or a
   * raw JSX-string value carrying `&` — an oxc↔esbuild entity-decode divergence
   * the compiler can't reproduce).
   */
  function ssrSerializeAttr(buf: SsrBuf, attr: N, tag: string): boolean {
    if (attr.type === 'JSXSpreadAttribute') return false // spread → bail
    if (attr.type !== 'JSXAttribute') return false
    const name = jsxAttrName(attr)
    if (!name) return false
    // renderPropSkipped: key/ref/on* render NOTHING server-side — safe to omit.
    if (name === 'key' || name === 'ref') return true
    if (EVENT_RE.test(name)) return true
    // LOWERCASE handler names (`onclick`) are skipped by `renderPropSkipped`
    // too — by the SAME rule the runtime uses (core's `isEventHandlerAttr`,
    // identity-locked). The fast path skipped only the camelCase spelling, so
    // `onclick={handler}` reached `_ssrAttrGen`, which INVOKED the handler
    // during render and wrote its return into the HTML — a server-side call of
    // a client handler plus a divergence from the h() path (and, for a string
    // value, a live inline handler the h() path refuses to emit).
    if (SSR_HANDLER_NAME_RE.test(name)) return true
    // children / innerHTML / dangerouslySetInnerHTML / textContent / innerText are
    // INNER CONTENT, not attrs → bail (the h() path renders the content).
    if (
      name === 'children' ||
      name === 'innerHTML' ||
      name === 'dangerouslySetInnerHTML' ||
      name === 'textContent' ||
      name === 'innerText'
    )
      return false
    // `<textarea value>` is the other half of the PZ-09 concern that bails
    // `select`/`option` in `ssrSerializeElement`: <textarea> has NO `value`
    // CONTENT attribute — the value IS the element's text content, which
    // `renderProp` skips and `contentFromProps` emits as the child. Serializing it
    // here produced a dead `value="…"` attribute AND an EMPTY textarea, so
    // every server-rendered prefilled textarea came back blank (the exact bug
    // the h() path's skip fixed) plus a hydration mismatch. The fast path
    // cannot move an attribute into child position mid-stream — and the lean
    // `_ssrAttrGen` is not even given the tag — so bail to the h() path, which
    // already handles it. Placed here rather than at the element level so it
    // costs nothing for a `<textarea>` without a `value`, and it covers the
    // static-bake arm as well as the runtime helper.
    if (tag === 'textarea' && name === 'value') return false
    // `<textarea defaultValue>` is the same: on a textarea the default IS the
    // text content, which `contentFromProps` emits from the h() path.
    if (tag === 'textarea' && name === 'defaultValue') return false
    // Property-only props have no content attribute, and `renderProp` drops
    // them (`PROPERTY_ONLY_PROPS` in runtime-server). The lowercase ones would
    // otherwise be BAKED here as an attribute no browser reads; the camelCase
    // ones already reach `_ssrAttr`, i.e. `renderProp`.
    if (name === 'indeterminate' || name === 'volume') return true
    const isWord = isWordAttr(name)
    // `toAttrName` maps camelCase/SVG/renamed names via a runtime table we don't
    // replicate at BAKE time — so an uppercase-named attr can only go through
    // `_ssrAttr` (renderProp does the mapping), never a compile-time bake.
    const hasUpper = UPPER_RE.test(name)

    // No value: `<x disabled>` → props.x = true.
    if (!attr.value) {
      if (hasUpper) {
        emitSsrAttr(buf, tag, name, 'true')
        return true
      }
      ssrEmitStatic(buf, isWord ? ` ${name}="true"` : ` ${name}`)
      return true
    }
    // Raw JSX string-literal value (`title="…"`). Entity-safety bail: oxc keeps
    // `&amp;` LITERAL here but the h() path (esbuild) may decode it — a raw JSX
    // string carrying `&` can't be reproduced from the compiler → bail. (A JS
    // string, `title={'a & b'}`, is unaffected — JS literals never HTML-decode.)
    if (isStringLiteral(attr.value)) {
      const v = attr.value.value as string
      if (v.includes('&')) return false
      // Bake the lowercase-safe case; URL-unsafe / uppercase → _ssrAttr (which
      // runs the SAME url-guard / name-map renderProp does).
      if (!hasUpper && ssrBakeStringAttr(buf, name, v)) return true
      emitSsrAttr(buf, tag, name, escapeJsString(v))

      return true
    }
    // Expression container.
    if (attr.value.type === 'JSXExpressionContainer') {
      const raw = attr.value.expression
      if (!raw || raw.type === 'JSXEmptyExpression') return false
      const expr = unwrapTypeLayers(raw)
      // `false` is a word on `aria-*`, `draggable`, … (`booleanAttr` in core),
      // not the absence of the attribute; the `true` arm below mirrors it.
      if (
        isWord &&
        (expr.type === 'BooleanLiteral' || expr.type === 'Literal') &&
        expr.value === false
      ) {
        if (hasUpper) emitSsrAttr(buf, tag, name, 'false')
        else ssrEmitStatic(buf, ` ${name}="false"`)

        return true
      }
      // false / null / undefined → omit (compile-time; renderProp would too).
      if (
        ((expr.type === 'BooleanLiteral' || expr.type === 'Literal') && expr.value === false) ||
        expr.type === 'NullLiteral' ||
        (expr.type === 'Literal' && expr.value === null) ||
        (expr.type === 'Identifier' && expr.name === 'undefined')
      ) {
        return true
      }
      // Provable static literals bake (lowercase-safe); else fall to _ssrAttr.
      if (!hasUpper) {
        if (isStringLiteral(expr)) {
          if (ssrBakeStringAttr(buf, name, expr.value)) return true
        } else if (
          (expr.type === 'NumericLiteral' || expr.type === 'Literal') &&
          typeof expr.value === 'number'
        ) {
          if (name !== 'class' && name !== 'style' && !SSR_URL_ATTRS.has(name)) {
            ssrEmitStatic(buf, ` ${name}="${expr.value}"`)
            return true
          }
        } else if ((expr.type === 'BooleanLiteral' || expr.type === 'Literal') && expr.value === true) {
          ssrEmitStatic(buf, isWord ? ` ${name}="true"` : ` ${name}`)
          return true
        }
      }
      // A conditional between two string literals (`class={on ? 'a' : 'b'}`):
      // both possible attributes are known at compile time, so bake both and
      // let the test pick one. Each branch goes through the same static bake as
      // a lone literal, so the bytes match `renderProp` exactly; a branch that
      // cannot bake (an unsafe URL) keeps the runtime path for the whole attr.
      if (!hasUpper && expr.type === 'ConditionalExpression') {
        const a = ssrStaticStringValue(expr.consequent)
        const b = ssrStaticStringValue(expr.alternate)
        if (a !== null && b !== null) {
          const ta = ssrBakeStringAttrText(name, a)
          const tb = ssrBakeStringAttrText(name, b)
          if (ta !== null && tb !== null) {
            const test = sliceExpr(expr.test)
            ssrEmitHole(buf, `(${test} ? ${JSON.stringify(ta)} : ${JSON.stringify(tb)})`, true)
            return true
          }
        }
      }
      // DYNAMIC value. A syntactically-proven non-null-non-boolean (and, for a
      // url attr, proven-safe) value BAKES ` name="` + `_esc(v)` + `"` — Solid-
      // style template baking, byte-identical because renderProp's null-omit /
      // boolean / url-guard branches are provably dead. Otherwise the runtime
      // `_ssrAttr*` (renderProp verbatim → null-omit safety) is kept.
      const valueText = sliceExpr(expr)
      if (ssrTryBakeDynamicAttr(buf, name, valueText, expr)) return true
      emitSsrAttr(buf, tag, name, valueText)

      return true
    }

    return false
  }

  /** The value of a string literal (through type layers), else `null`. */
  function ssrStaticStringValue(node: N): string | null {
    const n = unwrapTypeLayers(node)
    return isStringLiteral(n) ? n.value : null
  }

  /** Bake a static string-valued attribute, mirroring `renderPropValue`. */
  function ssrBakeStringAttr(buf: SsrBuf, name: string, value: string): boolean {
    const text = ssrBakeStringAttrText(name, value)
    if (text === null) return false
    if (text !== '') ssrEmitStatic(buf, text)

    return true
  }

  /**
   * The baked text of a static string attribute (` name="…"`), `''` when the
   * runtime would omit it, or `null` when it cannot be baked at compile time.
   */
  function ssrBakeStringAttrText(name: string, value: string): string | null {
    if (name === 'class') {
      // cx(string) === string. Empty string EMITS class="" (CSR parity — the
      // client materializes it; renderPropValue mirrors this).
      return ` class="${escapeHtmlSsr(value)}"`
    }
    if (name === 'style') {
      // normalizeStyle(string) === string; empty → omit.
      if (value === '') return ''
      return ` style="${escapeHtmlSsr(value)}"`
    }
    if (literalNeedsGuard(name, value)) return null

    return ` ${name}="${escapeHtmlSsr(value)}"`
  }

  /**
   * `.map(item => <eligibleEl>)` fast path (recursed mode only). Bakes the
   * accessor markers the h() wrap adds and emits
   * `_ssrChildren(recv.map(param => <item _ssr>))`. Returns false to fall back
   * to the general wrapped-hole delegation (still byte-identical, just not
   * item-fast).
   */
  function ssrTryMap(buf: SsrBuf, expr: N, sole: boolean, walked = false): boolean {
    if (expr.type !== 'CallExpression') return false
    const callee = expr.callee
    if (!callee || callee.type !== 'MemberExpression' || callee.computed) return false
    if (callee.property?.type !== 'Identifier' || callee.property.name !== 'map') return false
    const args = expr.arguments ?? []
    if (args.length !== 1) return false
    const cb = args[0]
    // The row is written again without its head: an `async` callback keeps its source.
    if (!cb || cb.type !== 'ArrowFunctionExpression' || cb.async) return false
    if (cb.body?.type === 'BlockStatement') return false // only concise arrows
    const body = unwrapTypeLayers(cb.body)
    if (body.type !== 'JSXElement') return false
    // A self-closing item body is eligible — `items.map(i => <img src={i.src}/>)`
    // is an image gallery, not an exotic shape, and bailing dropped the whole
    // list onto the h() path.
    // A WALKED `.map` (`clientWalksHole`: the client compiles its callback like
    // the h() path) builds its item with recursed child semantics and a plain
    // string return — a `<For>` row's `foritem` mode, under the same reset of
    // the client-template state `ssrTryForKeyed` does. An unwalked one keeps
    // `mapitem`: its item is a slice on the client, so every child is a value.
    const itemMode: SsrMode = walked ? 'foritem' : 'mapitem'
    const outerClient = ssrClient
    const outerOwner = ssrOwner
    if (walked) {
      ssrClient = SSR_CLIENT_NONE
      ssrOwner = null
    }
    let itemBuf: SsrBuf | null
    try {
      itemBuf = inCallbackScope(cb, () => buildSsrBuf(body, itemMode))
    } finally {
      ssrClient = outerClient
      ssrOwner = outerOwner
    }
    if (itemBuf === null) return false
    if (itemBuf.deferJsx) buf.deferJsx = true
    const recv = sliceExpr(callee.object)
    const params = cb.params ?? []
    const paramText =
      params.length === 0
        ? ''
        : code.slice(params[0]!.start as number, params[params.length - 1]!.end as number)
    // The compiler re-emits this whole `.map` call, so it owns the item arrow's
    // body — fuse it exactly like a `<For>` row (see `buildSsrForItemBody`).
    // `.map` lists are the other per-item hot path (a plain `{items.map(…)}`
    // list is at least as common in SSR as `<For>`).
    const fusedItem = buildSsrForItemBody(itemBuf, paramText)
    const itemBody = fusedItem ?? ssrCallText(itemBuf, itemMode)
    // A SOLE `.map` child needs no markers — the element's tag boundary is the
    // extent (h() wraps the call, so `renderElement` elides it there too).
    if (!sole) ssrEmitStatic(buf, '<!--$-->')
    ssrEmitHole(buf, `_ssrChildren(${recv}.map((${paramText}) => ${itemBody}))`)
    if (!sole) ssrEmitStatic(buf, '<!--/$-->')
    needsSsrChildrenImport = true

    return true
  }

  /** Emit a text/expression child as `_esc(expr)` — byte-identical to
   * `renderNode(value)` (primitive → escaped, VNode → mounted). */
  function emitEscHole(buf: SsrBuf, exprText: string, child = true): void {
    ssrEmitHole(buf, `_esc(${exprText}${child ? ssrNsArg(ssrNsPath) : ''})`)
    needsEscImport = true
  }

  /** `, "<path>"` for a child hole under baked foreign-namespace tags, else ''. */
  function ssrNsArg(path: string): string {
    return path === '' ? '' : `, ${JSON.stringify(path)}`
  }

  /** The `ssrNsPath` code for a namespace-changing tag (ASCII case-insensitive, as the tokenizer is). */
  function ssrNsCode(tag: string): string {
    return SSR_NS_CODES.get(tag.toLowerCase()) ?? ''
  }

  /** Emit a SOLE expression child as `_escSole(expr)` — `_esc` minus the
   * accessor range markers, matching `renderElement`'s sole-child elision. */
  function emitEscSoleHole(buf: SsrBuf, exprText: string): void {
    ssrEmitHole(buf, `_escSole(${exprText}${ssrNsArg(ssrNsPath)})`)
    needsEscSoleImport = true
  }

  /**
   * The element's ONE meaningful child, or null. "Meaningful" is exactly what
   * the h() emission keeps (`classifyJsxChild`): whitespace-only JSXText and
   * empty `{}` / `{/* … *\/}` containers are dropped, so neither can make an
   * otherwise-sole accessor non-sole. Deriving it from the SAME rule is what
   * keeps the `_ssr` bytes equal to `renderNode(<el>)` — the h() path decides
   * elision from `vnode.children.length === 1`, which is this list's length.
   */
  function ssrSoleChild(el: N): N | null {
    let only: N | null = null
    for (const c of jsxChildren(el)) {
      if (c.type === 'JSXText') {
        if (!cleanJsxText((c.value ?? c.raw ?? '') as string)) continue
      } else if (c.type === 'JSXExpressionContainer') {
        const e = c.expression
        if (!e || e.type === 'JSXEmptyExpression') continue
      }
      if (only !== null) return null
      only = c
    }

    return only
  }

  /**
   * TEXT FUSION — Vue's compile-time trick, in Pyreon's polymorphic form.
   *
   * An element whose children are ONLY text and text-position expressions —
   * `<p>Hello {name}!</p>`, `<td>{a}{b}</td>`, `<li>{n} items</li>` — lowers
   * to ONE accessor child: `() => _fuse("Hello ", name(), "!")`. Every emit
   * path then sees a SOLE accessor child, which is the one shape already
   * proven marker-free end to end: the `_tpl` path bakes its `' '` placeholder
   * and binds `.firstChild`; the `_ssr` path emits `_escSole(...)`; the h()
   * path renders through `renderElement`'s sole-child elision; and hydration
   * adopts the server's single text node in place. Before this the same
   * element carried one `<!--$-->…<!--/$-->` range PER interpolation, and the
   * `$`-marker normalization those ranges force was measured as ~20% of the
   * hydration walk (see the benchmarks skill, "Hydration walk decomposition") —
   * the one cost Vue never pays, because `{{a}}{{b}}` is one text child there.
   *
   * `_fuse` (in `@pyreon/core`) keeps Pyreon's semantics where Vue has none to
   * keep: a part that is a VNode / array / function at runtime makes it return
   * the PARTS ARRAY instead of a string, and both consumers (`bindPolymorphicText`
   * on the client, `_escSole`/`renderNode` on the server) already mount an
   * array in that position. So a `{sig()}` that later holds a VNode still
   * upgrades to a subtree — nothing stringifies to "[object Object]".
   *
   * Scope is deliberately EXACT and identical in both backends: every child is
   * JSXText or an expression container; no element, fragment, component or
   * spread child; no expression the template path would route to `_mountSlot`
   * (a `children` read, an element-valued const, an in-file JSX helper call,
   * inline JSX); at least TWO parts after literal folding and at least ONE
   * reactive one. A static-only mix keeps its baked shape (it adopts already),
   * and a lone expression keeps its single-signal direct-tier fast path.
   * Applies to DOM elements only — a component's children are its props, and
   * their shape is the component's contract.
   *
   * `allowStatic` (template path only) also fuses an ALL-STATIC mix such as a
   * `<For>` row's `Row {it.index}`. Unfused, that bakes `Row <!>` and swaps the
   * placeholder for a fresh text node per row (`_setChildAt` — a createTextNode
   * plus a replaceChild); fused, it is one `_setChild(el, _fuse("Row ", it.index))`
   * into an empty element — the same single text node the sole static `{x}`
   * child already gets, and the same `.data` adoption on hydration. Measured on
   * the virtual-list `jump` (23 rows remounted): 1.14–1.39× behind react-virtual
   * → tie / 1.21× ahead. The SSR and h() emits are unchanged: a static mix
   * already serializes to one marker-free text run there.
   *
   * `take` gets each PLAIN part: the accessor of a late element runs after the code
   * that follows the JSX, so a plain value is handed to it, like one that is a child
   * of its own. A live part, also one that mixes both, is read in the accessor.
   */
  function fuseTextChildren(
    el: N,
    allowStatic = false,
    probe = false,
    take: (text: string, expr: N) => string = (text) => text,
  ): string | null {
    const kids = jsxChildren(el)
    if (kids.length < 2) return null
    type Part = { lit: string } | { expr: string; plain: N | null }
    const parts: Part[] = []
    const pushLit = (t: string): void => {
      if (t === '') return
      const last = parts[parts.length - 1]
      if (last !== undefined && 'lit' in last) last.lit += t
      else parts.push({ lit: t })
    }
    const spans: { start: number; end: number; reactive: boolean }[] = []
    let anyReactive = false
    for (const c of kids) {
      if (c.type === 'JSXText') {
        const cleaned = cleanJsxText((c.value ?? c.raw ?? '') as string)
        // JSXText is HTML source: the parser decodes `&nbsp;` / `&amp;` /
        // `&mdash;` before it ever reaches a DOM text node. Fusion moves that
        // text into a JS STRING LITERAL handed to `bindPolymorphicText`, which
        // assigns `Text.data` — an assignment that parses nothing. So a fused
        // `<span>{n()}&nbsp;items</span>` renders the literal characters
        // `&nbsp;items`, while the unfused `<span>&nbsp;items</span>` bakes into
        // the `_tpl` HTML string and decodes correctly. Same divergence on the
        // SSR arm, where `_escSole` escapes the `&` into `&amp;nbsp;`.
        //
        // Bail so the shape falls back to the pre-fusion path, which was
        // correct. The bail is on ANY `&` rather than an entity-shaped regex:
        // a bare `&` is harmless either way, HTML decodes some entities without
        // the trailing semicolon, and being conservative here can only cost a
        // fusion opportunity — never correctness. `ssrSerializeChild` already
        // bails on the same character for the same reason.
        //
        // NOTE this covers JSXText only. `{'&nbsp;'}` is a JS string literal
        // whose characters are already final; JSX does not decode it, so it is
        // correctly fused as-is.
        if (cleaned.includes('&')) return null
        pushLit(cleaned)
        continue
      }
      if (c.type !== 'JSXExpressionContainer') return null
      const raw = c.expression
      if (!raw || raw.type === 'JSXEmptyExpression') continue
      const u = unwrapTypeLayers(raw)
      const lit = literalChildText(u)
      if (lit !== null) {
        pushLit(lit)
        continue
      }
      // `_fuse` runs inside an accessor: an awaited part keeps its own child.
      if (containsSuspension(u)) return null
      let text: string
      let reactive: boolean
      const value = accessorValue(u)
      if (value) {
        text = sliceExpr(value)
        reactive = true
      } else if (u.type === 'ArrowFunctionExpression' || u.type === 'FunctionExpression') {
        text = `(${sliceExpr(u)})()`
        reactive = true
      } else {
        text = sliceExpr(u)
        reactive = isDynamic(u)
      }
      // The `_mountSlot` shapes of `processOneChild`, verbatim — a fused part
      // must be something the text path would have bound as text.
      if (isChildrenExpression(u, text)) return null
      if (u.type === 'Identifier' && elementVars.has(u.name)) return null
      if (!reactive && IDENT_RE.test(text) && elementVars.has(text)) return null
      if (isJsxHelperCall(u)) return null
      if (containsJSXInExpr(u)) return null
      parts.push({ expr: text, plain: reactive ? null : u })
      spans.push({ start: u.start as number, end: u.end as number, reactive })
      if (reactive) anyReactive = true
    }
    if ((!anyReactive && !allowStatic) || parts.length < 2) return null
    // `probe`: the caller only asks WHETHER the element fuses (the SSR emit's
    // `ssrEnterElement`), so no lens span and no import.
    if (probe) return ''
    for (const sp of spans) {
      if (sp.reactive)
        lens(sp.start, sp.end, 'reactive', 'live — this text re-renders whenever its signals change')
      else
        lens(sp.start, sp.end, 'static-text', 'baked once into the DOM — never re-renders (no signal read here)')
    }
    needsFuseImport = true

    const text = (p: Part) => ('lit' in p ? ssrStaticLit(p.lit) : p.plain === null ? p.expr : take(p.expr, p.plain))

    return `_fuse(${parts.map(text).join(', ')})`
  }

  /** Serialize one expression child. Returns false to bail the element. */
  /**
   * SSR: lower an eligible DOM `JSXElement` to its `_ssr(...)` string form (the
   * SAME text a top-level element produces, see `trySsrTemplateEmit`), or null
   * when it cannot be a self-contained string. Only elements whose holes are
   * ALL generated (no preserved component child) qualify: a component child
   * needs the `_ssrDeferred` range-bracketing that edits fixed source ranges in
   * place, which an element sitting inside a hole has no range for — those keep
   * the VNode path. Byte-identity is the `trySsrTemplateEmit` invariant
   * `_ssr(el) ≡ renderNode(<el>)`.
   */
  function ssrLowerElementText(el: N): string | null {
    const eb = buildSsrBuf(el, 'recursed')
    if (eb === null) return null
    if (eb.holeSrc.some((h) => h !== null)) return null
    // Generated text that still builds JSX must render at the h() position —
    // which only a whole-call `_ssrDeferred` gives, not an operand string.
    if (eb.deferJsx) return null
    needsSsrImport = true

    return ssrCallText(eb, 'recursed')
  }

  /**
   * SSR: lower the eligible DOM-element operand(s) of a conditional expression
   * child — `cond && <el>`, `cond ? <el> : <el|null>`, or a bare `{<el>}` — to
   * `_ssr(...)` so the TAKEN branch builds a string directly instead of
   * allocating a VNode and walking `renderNode`. Returns the reconstructed
   * expression source, or null when nothing lowered (caller keeps `sliceExpr`).
   *
   * Byte-identity across EVERY value: the `&&` / `?:` short-circuit is
   * untouched (only an element OPERAND's value changes from VNode → RawHtml),
   * each lowered element satisfies `_ssr(el) ≡ renderNode(<el>)`, and the
   * runtime `_esc` / `_escSole` route a RawHtml through `renderNode` exactly as
   * they route a VNode (a falsy left operand — `false`/null/0/''/NaN — is
   * returned verbatim by both). The caller's `sole` / `shouldWrap` marker
   * decision reads the ORIGINAL `expr`, so it is unchanged. Conditions are
   * EXACT (mirroring `ssrTryMap`): any non-element operand keeps its slice, and
   * an all-unlowerable expression returns null so the emit is byte-for-byte the
   * pre-existing VNode path.
   */
  function ssrLowerNestedElements(expr: N): string | null {
    ssrLowerResidualJsx = false
    if (expr.type === 'JSXElement') {
      const whole = ssrLowerElementText(expr)
      ssrLowerResidualJsx = false
      return whole
    }
    if (expr.type === 'LogicalExpression' && expr.operator === '&&') {
      const right = unwrapTypeLayers(expr.right)
      if (right.type !== 'JSXElement') return null
      const lowered = ssrLowerElementText(right)
      if (lowered === null) return null
      ssrLowerResidualJsx = containsJsx(expr.left)

      return `${sliceExpr(expr.left)} && ${lowered}`
    }
    if (expr.type === 'ConditionalExpression') {
      const cons = unwrapTypeLayers(expr.consequent)
      const alt = unwrapTypeLayers(expr.alternate)
      const loweredCons = cons.type === 'JSXElement' ? ssrLowerElementText(cons) : null
      const loweredAlt = alt.type === 'JSXElement' ? ssrLowerElementText(alt) : null
      if (loweredCons === null && loweredAlt === null) return null
      // An arm left as source (`cond ? <div/> : <Comp/>`) still builds JSX.
      ssrLowerResidualJsx =
        containsJsx(expr.test) ||
        (loweredCons === null && containsJsx(expr.consequent)) ||
        (loweredAlt === null && containsJsx(expr.alternate))
      const consText = loweredCons ?? sliceExpr(expr.consequent)
      const altText = loweredAlt ?? sliceExpr(expr.alternate)

      return `${sliceExpr(expr.test)} ? ${consText} : ${altText}`
    }

    return null
  }

  function ssrSerializeExprChild(buf: SsrBuf, child: N, mode: SsrMode, sole: boolean): boolean {
    const raw = child.expression
    if (!raw || raw.type === 'JSXEmptyExpression') return true // {} / {/* */} → nothing
    const expr = unwrapTypeLayers(raw)
    // mapitem mode: every expression child is a PLAIN VALUE child (the compiler
    // never recursed into the map callback) → no markers baked. The SOLE rule
    // still applies: the value can BE a function at runtime (`{r.render}`), and
    // h() would then elide that accessor's markers because it is the item
    // element's only child — so `_esc` (which adds them) would diverge.
    if (mode === 'mapitem') {
      if (containsJsx(expr)) buf.deferJsx = true
      if (sole) emitEscSoleHole(buf, sliceExpr(expr))
      else emitEscHole(buf, sliceExpr(expr))

      return true
    }
    // A client `<!>` placeholder whose value is not an accessor: bracket it
    // (see `ssrEnterElement`). Byte-identical to the h() path's `_slot(x)`.
    const marks = ssrSlotNeedsMarkers(child, expr)
    // A client-templated element PRESERVES an expression child that builds JSX
    // and walks it (`clientWalksHole`), so its JSX compiles like the h() path's:
    // a `.map` item takes a `<For>` row's semantics, and anything else lowers
    // or is kept as a range and walked under no template, like a component hole.
    if (ssrClient === SSR_CLIENT_IN && clientWalksHole(child)) {
      return ssrSerializeWalkedHole(buf, expr, mode, sole, marks)
    }
    // What the client does with the JSX inside this expression: an accessor
    // child is sliced, so it is not walked (RAW); anything else is walked
    // like the h() path.
    const inner =
      ssrClient === SSR_CLIENT_NONE && !shouldWrap(expr) ? SSR_CLIENT_NONE : SSR_CLIENT_RAW
    // recursed mode: matches handleJsxExpression's wrap decision.
    if (ssrTryMap(buf, expr, sole)) return true
    // Lower an eligible DOM element nested in a conditional (`cond && <el>`,
    // `cond ? <el> : …`) so the taken branch builds a string, not a VNode. The
    // reconstructed text is byte-identical through `_esc`/`_escSole` (see
    // `ssrLowerNestedElements`); null keeps the pre-existing `sliceExpr` path.
    const lowered = ssrLowerNestedIn(expr, inner)
    if (lowered === null && containsJsx(expr)) {
      // JSX the two lowerings above could not turn into a string — a `.map`
      // whose item holds a COMPONENT (`items.map(i => <li><Link/></li>)`), a
      // ternary arm that is a component, a block-bodied callback. As generated
      // `sliceExpr` text, that JSX is invisible to the walker, so every element
      // in it fell to `jsx()`/`h()` at runtime: a list of 100 `<li><Link/></li>`
      // cost ~400 VNode allocations per request instead of 100.
      //
      // When the expression needs no rewrite of its own (`sliceExpr` returns
      // the source verbatim), PRESERVE it like a component
      // child: `_esc(` / `_escSole(` around the untouched range, and `walkNode`
      // then visits it exactly as the client compile does — so the item's root
      // element becomes its own `_ssr` template (deferred, holding the
      // component as an `_ssrNode` hole). `renderNode` resolves an array of
      // those to the same bytes as the array of VNodes. Recursed mode only:
      // map/for item bodies are generated text with nowhere to keep a range.
      if (
        mode === 'recursed' &&
        sliceExpr(expr) === code.slice(expr.start as number, expr.end as number)
      ) {
        ssrEmitPreservedExprHole(buf, expr, sole, marks, inner)
        return true
      }
      // Kept as generated text: the hole RENDERS whatever VNodes it builds as
      // soon as it is evaluated, so the call must be deferred like a
      // component hole (see `DeferredHtml`). Without this a module-level
      // `const frag = <ul>{xs.map(x => <Row/>)}</ul>` rendered `Row` before
      // any provider ran, reading context defaults.
      buf.deferJsx = true
    } else if (lowered !== null && ssrLowerResidualJsx) {
      buf.deferJsx = true
    }
    ssrEmitExprHole(buf, lowered ?? sliceExpr(expr), expr, sole, marks)

    return true
  }

  /**
   * An expression child the client walks (`clientWalksHole`), serialized the
   * way the h() walk of it renders: a `.map` as a `<For>`-row item, else the
   * conditional lowering when it leaves nothing as source, else a preserved
   * range walked under no template. False = bail.
   */
  function ssrSerializeWalkedHole(buf: SsrBuf, expr: N, mode: SsrMode, sole: boolean, marks: boolean): boolean {
    if (ssrTryMap(buf, expr, sole, true)) return true
    const lowered = ssrLowerNestedIn(expr, SSR_CLIENT_NONE)
    if (lowered !== null && !ssrLowerResidualJsx) {
      ssrEmitExprHole(buf, lowered, expr, sole, marks)

      return true
    }
    // Generated item bodies (`foritem`) have nowhere to keep a range, and a
    // preserved hole's own templates are built when this call's arguments
    // evaluate — BEFORE `_esc(…, ns)` enters a baked foreign namespace, so
    // under one they would escape for HTML. Bail in both cases; the h() walk
    // keeps the range and evaluates the hole inside the element's render.
    if (mode !== 'recursed' || ssrNsPath !== '') return false
    ssrEmitPreservedExprHole(buf, expr, sole, marks, SSR_CLIENT_NONE)

    return true
  }

  /** `ssrLowerNestedElements` under the client-template state of the JSX inside. */
  function ssrLowerNestedIn(expr: N, inner: number): string | null {
    const outerClient = ssrClient
    const outerOwner = ssrOwner
    ssrClient = inner
    ssrOwner = null
    try {
      return ssrLowerNestedElements(expr)
    } finally {
      ssrClient = outerClient
      ssrOwner = outerOwner
    }
  }

  /** A PRESERVED expression hole (see `ssrSerializeExprChild`), bracketed like the generated one. */
  function ssrEmitPreservedExprHole(buf: SsrBuf, expr: N, sole: boolean, marks: boolean, inner: number): void {
    if (sole || marks) {
      needsEscSoleImport = true
      if (marks) ssrEmitStatic(buf, '<!--$-->')
      ssrEmitSourceHole(buf, expr, '_escSole(', ')', inner)
      if (marks) ssrEmitStatic(buf, '<!--/$-->')

      return
    }
    // Same marker decision as the generated path.
    const wrapped = shouldWrap(expr)
    needsEscImport = true
    if (wrapped) ssrEmitStatic(buf, '<!--$-->')
    ssrEmitSourceHole(buf, expr, '_esc(', ')', inner)
    if (wrapped) ssrEmitStatic(buf, '<!--/$-->')
  }

  /** A GENERATED expression hole and the range markers its position takes. */
  function ssrEmitExprHole(buf: SsrBuf, exprText: string, expr: N, sole: boolean, marks: boolean): void {
    // SOLE child of this element → no markers on EITHER side, whatever the
    // expression's static shape; `_escSole` decides from the runtime value
    // kind, which is the only thing that determines whether `_esc` would have
    // added them. See `soleAccessorChild` in @pyreon/runtime-server.
    if (sole) {
      emitEscSoleHole(buf, exprText)

      return
    }
    if (shouldWrap(expr)) {
      // The h() path wraps a dynamic child in `() => expr` → renderNode adds
      // `<!--$-->…<!--/$-->` markers. Bake the markers into the statics + emit
      // `_esc(expr)`: byte-identical, since renderNode(() => v) === `<!--$-->` +
      // renderNode(v) + `<!--/$-->` and `_esc(v)` === renderNode(v).
      ssrEmitStatic(buf, '<!--$-->')
      emitEscHole(buf, exprText)
      ssrEmitStatic(buf, '<!--/$-->')
    } else if (marks) {
      // `_escSole` unwraps a function value WITHOUT its own range, so the
      // value renders inside exactly one range whatever it is, as `_slot`'s
      // accessor does on the h() path.
      ssrEmitStatic(buf, '<!--$-->')
      emitEscSoleHole(buf, exprText)
      ssrEmitStatic(buf, '<!--/$-->')
    } else {
      emitEscHole(buf, exprText)
    }
  }

  /**
   * Fused keyed-`<For>` child fast path (recursed mode). A `<For each={E}
   * by={B}>{(p) => <eligible-el>}</For>` child previously bailed the WHOLE
   * parent template to the h() walk (component child). It now emits ONE hole:
   * `_ssrForKeyed(E, B, (p) => <item _ssr>)` — the runtime helper produces the
   * SAME `<!--pyreon-for-->` … `<!--/pyreon-for:KEYS-->` bytes as
   * `renderForItems` (every fused row is a single element, so all keys ride
   * on the closing marker), and the item call is built by the SAME
   * serializer (`buildSsrBuf`, recursed mode so wrapped exprs keep their
   * `<!--$-->` markers) that guarantees `_ssr(...)` ≡ `renderNode(<el>)`.
   * Conditions are EXACT — any other prop (`fallback`, spreads), a non-arrow
   * or block-bodied child, or an ineligible item element bails to h(), whose
   * semantics stay authoritative. `sliceExpr` on `each`/`by` keeps
   * prop-inlining + signal auto-call. Manual recursion (ssrTryMap's pattern) —
   * the walker never descends into an emitted subtree, so no nested
   * replacement can target this span.
   */
  function ssrTryForKeyed(buf: SsrBuf, el: N): boolean {
    if (jsxTagName(el) !== 'For') return false
    let eachExpr: N | null = null
    let byExpr: N | null = null
    for (const a of jsxAttrs(el)) {
      if (a.type !== 'JSXAttribute') return false
      const nm = jsxAttrName(a)
      if (!nm) return false
      if (!a.value || a.value.type !== 'JSXExpressionContainer') return false
      const v = a.value.expression
      if (!v || v.type === 'JSXEmptyExpression') return false
      if (nm === 'each') eachExpr = unwrapTypeLayers(v)
      else if (nm === 'by') byExpr = unwrapTypeLayers(v)
      else return false
    }
    if (!eachExpr || !byExpr) return false
    const kids = meaningfulChildren(el)
    if (kids.length !== 1) return false
    const holder = kids[0]!
    if (holder.type !== 'JSXExpressionContainer') return false
    const rawCb = holder.expression
    if (!rawCb || rawCb.type === 'JSXEmptyExpression') return false
    const cb = unwrapTypeLayers(rawCb)
    if (cb.type !== 'ArrowFunctionExpression' || cb.async) return false // as in a `.map`
    if (cb.body?.type === 'BlockStatement') return false
    const body = unwrapTypeLayers(cb.body)
    if (body.type !== 'JSXElement') return false
    // Self-closing `<For>` item bodies are eligible for the same reason as the
    // `.map` case above. The client walks a component's render callback
    // unsliced, so the row is a template root of its own when it qualifies.
    const outerClient = ssrClient
    const outerOwner = ssrOwner
    if (ssrClient !== SSR_CLIENT_RAW) ssrClient = SSR_CLIENT_NONE
    ssrOwner = null
    let itemBuf: SsrBuf | null
    try {
      itemBuf = inCallbackScope(cb, () => buildSsrBuf(body, 'foritem'))
    } finally {
      ssrClient = outerClient
      ssrOwner = outerOwner
    }
    if (itemBuf === null) return false
    if (itemBuf.deferJsx) buf.deferJsx = true
    const params = cb.params ?? []
    const paramText =
      params.length === 0
        ? ''
        : code.slice(params[0]!.start as number, params[params.length - 1]!.end as number)
    // Prefer the fused concat body (see `buildSsrForItemBody`); fall back to
    // the plain `_ssrItem` call when it declines.
    const fused = buildSsrForItemBody(itemBuf, paramText)
    const itemBody = fused ?? ssrCallText(itemBuf, 'foritem')
    ssrEmitHole(
      buf,
      `_ssrForKeyed(${sliceExpr(eachExpr)}, ${sliceExpr(byExpr)}, (${paramText}) => ${itemBody})`,
    )
    needsSsrForKeyedImport = true

    return true
  }

  /** Serialize one child (text / element / expression). Returns false to bail. */
  function ssrSerializeChild(buf: SsrBuf, child: N, mode: SsrMode, sole: boolean): boolean {
    if (child.type === 'JSXText') {
      const cleaned = cleanJsxText(child.value ?? child.raw ?? '')
      // Entity-safety bail: oxc keeps HTML entities (`&amp;`) LITERAL in
      // JSXText, but the h() path's JSX runtime (esbuild) may DECODE them — so
      // any `&` in baked text risks diverging from the current SSR bytes. Bail
      // to h() (which owns the decode). `<`/`>` can't occur in JSXText (parse
      // error); a JS-string child (`{'a & b'}`) is a hole, unaffected.
      if (cleaned.includes('&')) return false
      if (cleaned) ssrEmitStatic(buf, escapeHtmlSsr(cleaned))

      return true
    }
    if (child.type === 'JSXElement') {
      if (mode !== 'mapitem' && ssrTryForKeyed(buf, child)) return true
      // A COMPONENT child becomes a preserved-source hole rather than a bail.
      // Its output is only knowable at runtime, but that is what holes are for
      // — and `_ssrNode` delegates to the SAME `renderNode` the h() path uses,
      // so the bytes (including a sync child's absence of markers and an async
      // child's `<!--$pas-->`/`<!--$pae-->` sentinels) are identical by
      // construction rather than by re-derivation.
      if (mode === 'recursed' && isComponentElement(child)) {
        if (!ssrComponentChildEligible(child)) return false
        ssrEmitSourceHole(buf, child)
        needsSsrNodeImport = true

        return true
      }

      return ssrSerializeElement(buf, child, mode)
    }
    if (child.type === 'JSXExpressionContainer')
      return ssrSerializeExprChild(buf, child, mode, sole)
    // JSXFragment / JSXSpreadChild → bail.
    return false
  }

  /** Serialize an element (open tag + attrs + children + close). False = bail. */
  function ssrSerializeElement(buf: SsrBuf, el: N, mode: SsrMode): boolean {
    // The same client-template state the h() walk keeps (`ssrEnterElement`).
    // A `.map` item is sliced on the client (into the slot's or the wrapped
    // accessor's source), so it is never a template.
    const prevClient = ssrClient
    const prevOwner = ssrOwner
    if (mode === 'mapitem') ssrClient = SSR_CLIENT_RAW
    ssrEnterElement(el)
    try {
      return ssrSerializeElementBody(buf, el, mode)
    } finally {
      ssrClient = prevClient
      ssrOwner = prevOwner
    }
  }

  function ssrSerializeElementBody(buf: SsrBuf, el: N, mode: SsrMode): boolean {
    const tag = jsxTagName(el)
    if (!tag || !isLowerCase(tag)) return false // component / empty → bail
    // Self-closing is NOT a bail. It used to be ("rare"), but `<img/>`,
    // `<input/>`, `<br/>` and `<hr/>` are in most real markup and the bail
    // PROPAGATES — one `<img/>` dropped its whole enclosing component onto the
    // slow h() path. Both forms serialize trivially, so handle them here.
    const selfClosing = isSelfClosing(el)
    const isVoid = SSR_VOID_TAGS.has(tag)
    // A void tag written with an explicit children list (`<img>x</img>`) is
    // ambiguous — the runtime drops the children. Still bail rather than guess.
    if (isVoid && !selfClosing) return false
    if (tag === 'select' || tag === 'option') return false // PZ-09 complexity → bail
    // Raw-text content (`<style>`/`<script>`) is serialized by the runtime with
    // a raw-text-safe escape, not `escapeHtml` — bail so the bake can't drift.
    if (!selfClosing && contentNeedsH(tag, el)) return false
    // Duplicate plain attrs (JSX last-wins) — baking both is parser-first-wins.
    // Rare; bail to let the h() path dedupe.
    const seen = new Set<string>()
    for (const a of jsxAttrs(el)) {
      if (a.type !== 'JSXAttribute') continue
      const nm = jsxAttrName(a)
      if (!nm) continue
      if (seen.has(nm)) return false
      seen.add(nm)
    }
    // A live prop and its default share ONE content attribute (`value` /
    // `defaultValue` → `value=""`, likewise `checked`, `muted`). Which wins
    // depends on the live prop's RUNTIME value (it wins when non-nullish), so
    // the bake cannot decide it — and emitting both is parser-first-wins.
    // Bail to the h() path, which resolves it (`isShadowedDefault`).
    if (
      ((tag === 'input' &&
        ((seen.has('value') && seen.has('defaultValue')) ||
          (seen.has('checked') && seen.has('defaultChecked')))) ||
        ((tag === 'video' || tag === 'audio') && seen.has('muted') && seen.has('defaultMuted')))
    ) {
      return false
    }
    ssrEmitStatic(buf, `<${tag}`)
    for (const attr of jsxAttrs(el)) {
      if (!ssrSerializeAttr(buf, attr, tag)) return false
    }
    // Void elements close as ` />` — byte-identical to the runtime's
    // `enqueue(\`${open} />\`)` (runtime-server renderElement). The space is
    // load-bearing: any other spelling is a hydration-visible divergence.
    if (isVoid) {
      ssrEmitStatic(buf, ' />')
      return true
    }
    ssrEmitStatic(buf, '>')
    // A self-closing non-void tag (`<div />`) has no children to walk; it
    // still gets its closing tag, matching the h() path's `<div></div>`.
    if (!selfClosing) {
      // Children are parsed in this element's namespace (see `ssrNsPath`).
      const outerNs = ssrNsPath
      ssrNsPath += ssrNsCode(tag)
      try {
        // Text fusion (see `fuseTextChildren`): the children become ONE sole
        // accessor child, so this is exactly the `_escSole` shape — no markers
        // on either side, byte-identical to the h() path's fused emit.
        const fused = fuseTextChildren(el)
        if (fused !== null) {
          emitEscSoleHole(buf, fused)
        } else {
          const sole = ssrSoleChild(el)
          for (const child of jsxChildren(el)) {
            if (!ssrSerializeChild(buf, child, mode, child === sole)) return false
          }
        }
      } finally {
        ssrNsPath = outerNs
      }
    }
    ssrEmitStatic(buf, `</${tag}>`)

    return true
  }

  /** Build the `_ssr([...statics], ...holes)` call text, or null to bail. A
   * `.map` ITEM (mapitem mode) uses `_ssrItem` — a plain-string variant that
   * `_ssrChildren` concatenates without a per-item `RawHtml` wrap. */
  function buildSsrBuf(el: N, mode: SsrMode): SsrBuf | null {
    const buf: SsrBuf = { statics: [''], holes: [], holeStr: [], holeSrc: [], deferJsx: false }
    if (!ssrSerializeElement(buf, el, mode)) return null
    return buf
  }

  /**
   * One static HTML run as a JS string literal for the emitted module.
   *
   * `JSON.stringify` alone cannot break OUT of the literal — it escapes `"`,
   * `\` and every control character — so the emitted code is well-formed for
   * any static. Two things it does NOT escape are worth handling anyway:
   *
   *   - `</script`. Harmless in a `.js` module, but these statics are baked
   *     HTML, so a user's own `<script>` element puts a literal `</script` in
   *     the string — and if a bundler ever INLINES the chunk into an HTML
   *     `<script>` block, the HTML tokenizer ends the element there. Escaping
   *     the slash is invisible to JS (`"<\/script"` === `"</script"`) and is
   *     the same defence `stringifyLoaderData` already applies to SSR data.
   *   - U+2028 / U+2029. Legal inside a string literal since ES2019, but still
   *     mishandled by some downstream tooling, and free to escape.
   *
   * Shared by every statics-literal site so there is ONE escaping contract
   * rather than four copies of `JSON.stringify` drifting apart — the Rust
   * backend mirrors this exactly (`ssr_static_lit`).
   */
  function ssrStaticLit(s: string): string {
    return JSON.stringify(s)
      .replace(/<\/(script)/gi, '<\\/$1')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029')
  }

  function ssrCallText(buf: SsrBuf, mode: SsrMode): string {
    const staticsArr = buf.statics.map(ssrStaticLit).join(', ')
    const holesArr = buf.holes.map((h) => `, ${h}`).join('')
    const fn = mode === 'recursed' ? '_ssr' : '_ssrItem'
    if (fn === '_ssrItem') needsSsrItemImport = true

    return `${fn}([${staticsArr}]${holesArr})`
  }

  /**
   * Fused per-ITEM body (`<For>` rows AND `.map` items): bind each hole to a
   * temp, then CONCAT the statics and temps inline instead of calling
   * `_ssrItem` — vue's emitted shape (one fused string build per item, no
   * per-item call, no per-item statics array, no per-hole dispatch). Measured
   * on the 1000-row cross-framework SSR bench: **+29% off the whole render**
   * (198.2 → 140.4 µs, 6/6 paired passes), which is what takes Pyreon from
   * ~1.24x behind vue at 1000 rows to ahead of it. The outer `_ssr` keeps the
   * plain call — it runs once per template, not once per item.
   *
   * Only holes whose helper is not provably `string` (`buf.holeStr`) are
   * guarded; `_ssrAttr*` are declared `: string`. When ANY guard fails at
   * runtime — an async `_esc` (a VNode child that mounts async), or a `RawHtml`
   * from a nested `_ssrChildren`/`_ssrForKeyed` — the row falls back to the
   * UNCHANGED `_ssrItem` call with the same temps, so byte-identity holds by
   * construction and the async/promotion path is untouched.
   *
   * Uses `+` concat of ordinary string literals rather than a template literal:
   * measured a tie (+1.4%, within noise), and it reuses the existing
   * `JSON.stringify` static quoting instead of introducing a second escaping
   * path (backtick / `${` / backslash) that could drift from it.
   *
   * Returns null to decline (caller keeps the plain call): no holes to fuse, or
   * a `_h`-prefixed user param that the temps could shadow.
   */
  function buildSsrForItemBody(buf: SsrBuf, paramText: string): string | null {
    if (buf.holes.length === 0) return null
    // The temps are injected into the USER's arrow scope; a `_h`-named param
    // would be shadowed. Vanishingly rare — decline rather than rename.
    if (/\b_h\d/.test(paramText)) return null
    const temps = buf.holes.map((h, i) => `_h${i} = ${h}`).join(', ')
    const parts: string[] = []
    for (let i = 0; i < buf.statics.length; i++) {
      if (buf.statics[i] !== '') parts.push(ssrStaticLit(buf.statics[i]!))
      if (i < buf.holes.length) parts.push(`_h${i}`)
    }
    const concat = parts.length > 0 ? parts.join(' + ') : '""'
    const guards = buf.holes
      .map((_, i) => (buf.holeStr[i] ? null : `typeof _h${i} === "string"`))
      .filter((g): g is string => g !== null)
    const fallbackHoles = buf.holes.map((_, i) => `_h${i}`).join(', ')
    const staticsArr = buf.statics.map(ssrStaticLit).join(', ')
    const fallback = `_ssrItem([${staticsArr}], ${fallbackHoles})`
    // Every hole provably string → no guard, no fallback branch needed.
    const body =
      guards.length === 0 ? concat : `${guards.join(' && ')} ? ${concat} : ${fallback}`
    // Request the import ONLY when the fallback is actually emitted. Setting it
    // unconditionally (as this did) shipped a DEAD `_ssrItem` import whenever
    // every hole was provably a string — the `guards.length === 0` branch
    // discards `fallback` entirely. Harmless at runtime (bundlers drop it) but
    // it is dead code in user output and, more importantly, a real JS↔Rust
    // divergence: the native backend never had the bug. Latent until
    // self-closing item bodies became eligible, because those carry attr holes
    // (all `: string`-typed helpers) and no text children, so they land on the
    // no-guard branch essentially every time.
    if (guards.length > 0) needsSsrItemImport = true

    return `{ const ${temps}; return ${body} }`
  }

  function isInJsx(parent: N | null): boolean {
    return parent?.type === 'JSXElement' || parent?.type === 'JSXFragment'
  }

  function trySsrTemplateEmit(node: N): boolean {
    if (wrappedJsxDepth > 0) return false
    // A KEYED root stays a JSX element, as the client compile keeps it on the
    // h() path (`hasBailAttr` bails on `key`). The root is the value a parent
    // component receives as a child, and `_ssr` returns raw HTML with no key:
    // a component reading child keys (kinetic's group) saw keyed children on the
    // client and unkeyed ones on the server (#4382). Nested elements are not
    // affected: no component receives them, and the server never reads their keys.
    if (!ssrComponentChildEligible(node)) return false
    // `_ssrDeferred(() => …)` is a plain arrow: an `await`/`yield` anywhere in
    // the tree keeps the h() path (see `containsSuspension`).
    if (elementContainsSuspension(node, false)) return false
    // Self-closing roots are eligible. `ssrSerializeElement` already emits both
    // forms correctly (void → `<img …  />`, non-void → `<div …></div>`), so the
    // only thing that kept `<Icon> = () => <img …/>`, `<Divider> = () => <hr/>`
    // and `<Input> = () => <input …/>` on the slow h() path was this gate.
    // A top-level template has no baked ancestors: its holes inherit the
    // runtime namespace it renders in.
    const outerNs = ssrNsPath
    ssrNsPath = ''
    let buf: SsrBuf | null
    try {
      buf = buildSsrBuf(node, 'recursed')
    } finally {
      ssrNsPath = outerNs
    }
    if (buf === null) return false
    const parent = findParent(node)
    const needsBraces = isInJsx(parent)

    // As in 0.59: an element that holds a component is rendered where it is placed, and the
    // only child of a component when that component shows it. Everything else is read where
    // the JSX stands.
    const preserved = buf.holeSrc.filter((h): h is SsrSourceHole => h !== null)
    const isWhole = !buf.deferJsx && preserved.length === 0
    const deferred = !isWhole || (needsBraces && buf.holes.length > 0 && isOnlyContent(node, parent!))
    if (deferred) needsSsrDeferredImport = true
    needsSsrImport = true

    // The call as pieces of text and the preserved ranges between them. All of it
    // is one `_ssrDeferred(() => …)`: a hole is an argument, so it is evaluated
    // where the call stands, which is too soon for one that renders a component
    // (rendering pushes context). Deferring the CALL, not the hole, composes: a
    // nested `_ssr` collapses into this one, so one function covers the subtree.
    // See `DeferredHtml` in runtime-server.
    let pieces: SsrPiece[] = [`_ssr([${buf.statics.map(ssrStaticLit).join(', ')}]`]
    buf.holes.forEach((hole, i) => {
      const src = buf.holeSrc[i]
      if (src) pieces.push(`, ${src.open}`, src, ssrNsArg(src.ns) + src.close)
      else pieces.push(`, ${hole}`)
    })
    pieces.push(')')
    if (deferred) pieces = ['_ssrDeferred(() => ', ...pieces, ')']
    if (needsBraces) pieces = ['{', ...pieces, '}']

    // One replacement over the element would lie ON TOP of a preserved range, and
    // replacements must be disjoint (MagicString's `update` throws on overlap). So
    // the text goes around each range.
    let text = ''
    let from = node.start as number
    for (const piece of pieces) {
      if (typeof piece === 'string') text += piece
      else {
        // The range is an argument, so a comma expression gets its brackets back (see `sliceExpr`).
        const [open, close] = piece.node.type === 'SequenceExpression' ? ['(', ')'] : ['', '']
        replacements.push({ start: from, end: piece.start, text: text + open })
        text = close
        from = piece.end
      }
    }
    replacements.push({ start: from, end: node.end as number, text })

    walkPreservedHoles(preserved)

    return true
  }

  /**
   * The preserved subtrees still need their normal visit: reactive props, nested
   * templates, signal auto-call. That is the point of preserving the source.
   */
  function walkPreservedHoles(preserved: SsrSourceHole[]): void {
    for (const src of preserved) {
      const prevClient = ssrClient
      const prevOwner = ssrOwner
      ssrClient = src.client
      ssrOwner = null
      try {
        walkUnslicedExpr(src.node)
      } finally {
        ssrClient = prevClient
        ssrOwner = prevOwner
      }
    }
  }

  function checkForWarnings(node: N): void {
    const tagName = jsxTagName(node)
    if (tagName !== 'For') return
    const hasBy = jsxAttrs(node).some(
      (p: N) =>
        p.type === 'JSXAttribute' && jsxAttrName(p) === 'by',
    )
    if (!hasBy) {
      warn(
        node.openingElement?.name ?? node,
        `<For> without a "by" prop throws when it mounts: "by" is required to key the rows. Add by={(item) => item.id} (or by={(item) => item} for unique strings or numbers).`,
        'missing-key-on-for',
      )
    }
  }

  /**
   * A spread whose ARGUMENT reads something live (`{...getInputProps()}`): the
   * object it yields can change its names, not only its values.
   */
  function isLiveSpread(attr: N): boolean {
    return attr.type === 'JSXSpreadAttribute' && !!attr.argument && !isWrapped(attr.argument) && isDynamic(attr.argument)
  }

  /** Is a spread argument the output of an earlier compile already? */
  function isWrapped(arg: N): boolean {
    return arg.type === 'CallExpression' && arg.callee?.type === 'Identifier' && arg.callee.name === '_wrapSpread'
  }

  /**
   * Wrap a spread argument with `_wrapSpread(...)` so getter-shaped reactive
   * props survive esbuild's JS-level spread emit, on a component and on an
   * element that keeps the h() path alike.
   *
   * esbuild compiles `<Comp {...source}>` to `jsx(Comp, { ...source })`.
   * The JS spread fires every getter on `source` and stores the resolved
   * values — collapsing compiler-emitted reactive props (`_rp` thunks
   * later converted to getters by `makeReactiveProps`) to static values
   * before the receiving component sees them.
   *
   * `_wrapSpread` replaces getter descriptors with `_rp`-branded thunks,
   * so the JS-level spread carries function values instead. The runtime
   * `makeReactiveProps` step converts them back to getters on the
   * component's props object — preserving the live signal subscription.
   *
   * An element takes plain accessors instead of branded ones, so its spread
   * passes `1` (see `_wrapSpread`): an attribute that reaches it through a
   * spread is live exactly as the same attribute written by name. A template
   * root's spread does not come here (`_applyProps` reads the getters).
   */
  function handleJsxSpreadAttribute(attr: N, parentElement: N, live: number): void {
    const arg = attr.argument
    if (!arg) return
    // Skip already-wrapped sources (idempotent compilation guard).
    const wrap = !isWrapped(arg)
    if (wrap && live < 0) needsWrapSpreadImport = true
    const start = (live < 0 ? arg : attr).start as number
    const end = (live < 0 ? arg : attr).end as number
    const open = live < 0 ? '_wrapSpread(' : `_spread${live}={() => (`
    const wrapEnd = isComponentElement(parentElement) ? ')' : ', 1)'
    const close = live < 0 ? wrapEnd : ')}'
    // A spread argument that BUILDS JSX (`{...{ render: () => <For each={items}
    // />}}`) gets the attribute rules per property (`walkSpreadArg`) instead
    // of one slice, on a component and a DOM element alike (#4797).
    if (containsJsx(arg)) {
      if (wrap) replacements.push({ start, end: arg.start as number, text: open })
      walkSpreadArg(arg)
      if (wrap) replacements.push({ start: arg.end as number, end, text: close })
    } else if (wrap) {
      // Sliced as the template path slices it (`_applyProps(el, sliceExpr(arg))`):
      // signals auto-called (a bare signal property of an element's spread stays
      // bare, `isBareDomSpreadValue`), prop-derived consts inlined. Left
      // verbatim, a handler in it set the signal to its own source text
      // (`count.set(count + 1)`) and a prop-derived const read its setup value.
      replacements.push({ start, end, text: open + sliceExpr(arg) + close })
    }
  }

  /**
   * Slice an h()-path attribute value the walk does NOT wrap or hoist — an
   * `on*` handler, a `ref`, a function-valued prop (`render={() => …}`), or a
   * static value holding one — through `sliceExpr`, exactly as the template
   * path slices the identical attribute (`emitEventListener` / `emitRef`): bare
   * signals are auto-called and prop-derived consts inlined. Before #4536 the
   * h() path left the value verbatim, so `onClick={() => count.set(count + 1)}`
   * auto-called `count` on `<button>x</button>` and set the signal to its own
   * source text plus "1" on `<Button/>`, a childless `<div/>`, a
   * spread-carrying element and every SSR render; until the stateful-initializer
   * rule (`initMintsState`) a handler there also read a prop-derived const's
   * SETUP value (`const label = props.label`) where the template element read
   * the live prop. One function for every element path, so they cannot drift.
   *
   * A non-handler value that BUILDS JSX (a render prop,
   * `render={() => <For each={items}>…</For>}`) is DECLARATIVE: it is walked
   * instead of sliced (`walkHPath`), so its JSX gets the rules every other JSX
   * element gets — the auto-call over a slice turned `each={items}` into a
   * one-time `items()` with no `_rp` (#4797). A template element never
   * reaches this with such a value (`hasBailAttr`). A handler or `ref` is
   * IMPERATIVE code that builds JSX at event time; it stays a slice
   * (`sliceHandlerValue`). Pushes nothing when the slice is the source text.
   */
  function sliceUnwrappedAttrValue(expr: N): void {
    if (containsJsx(expr)) {
      walkHPath(expr)

      return
    }
    pushSlice(expr, sliceExpr(expr))
  }

  /**
   * A spread argument that builds JSX, property by property: an `on*` / `ref`
   * property's value is a handler (`sliceHandlerValue`), every other part is
   * walked like a render prop (`walkHPath`). A non-object argument is walked
   * whole. Mirrored by `walk_spread_arg` in the Rust backend.
   */
  function walkSpreadArg(arg: N): void {
    if (arg.type !== 'ObjectExpression') {
      walkHPath(arg)

      return
    }
    for (const prop of arg.properties as N[]) {
      if (prop.type !== 'Property') {
        walkHPath(prop.argument)
        continue
      }
      // `{ items }` keeps the binding: a shorthand value is never auto-called.
      if (prop.shorthand) continue
      if (prop.computed) walkHPath(prop.key)
      const key = prop.key
      const keyName =
        prop.computed
          ? ''
          : key.type === 'Identifier'
            ? (key.name as string)
            : typeof key.value === 'string'
              ? (key.value as string)
              : ''
      if (keyName === 'ref' || EVENT_RE.test(keyName)) pushSlice(prop.value, sliceHandlerValue(prop.value))
      else walkHPath(prop.value)
    }
  }

  function pushSlice(expr: N, sliced: string): void {
    const start = expr.start as number
    const end = expr.end as number
    if (sliced !== code.slice(start, end)) replacements.push({ start, end, text: sliced })
  }

  /**
   * `sliceExpr` for an `on*` handler or a `ref` value, on every path (h(),
   * template bind, rocketstyle collapse). Handlers are imperative: JSX they
   * build is built at event time, so an explicit read there (`row={sel()}`)
   * is the click-time value, as written. The one difference from a plain
   * slice: an EXACTLY-BARE signal that is a prop value or child of an element
   * in that JSX — component or DOM — stays bare (`isBareDomBinding`), so
   * `show(<For each={items}>…</For>)` passes the signal, as 0.53 did, instead
   * of a one-time `items()` (#4797). Mirrored by `slice_handler_value` in the
   * Rust backend.
   */
  function sliceHandlerValue(expr: N): string {
    const prev = inHandlerSlice
    inHandlerSlice = true
    try {
      return sliceExpr(expr)
    } finally {
      inHandlerSlice = prev
    }
  }

  /**
   * Where a handler comes from: MADE by the expression (`debounce(save)`, or
   * anything this does not know), a FIXED function (written here, or a plain
   * name), or READ from something that can change (`props.onSave`, `on() ? save :
   * undefined`). Mirrored by `handler_source` in the Rust backend.
   */
  function handlerSource(expr: N): HandlerSource {
    const source = sourceOf(expr)

    return source === READ && readsVariable(expr) ? MADE : source
  }

  function sourceOf(expr: N): HandlerSource {
    const node = unwrapTypeLayers(expr)
    switch (node.type) {
      case 'ChainExpression':
        return handlerSource(node.expression)
      case 'ArrowFunctionExpression':
      case 'FunctionExpression':
      case 'Literal':
        return FIXED
      case 'Identifier': {
        const init = propDerivedVars.get(node.name)
        if (init) return constHandlerSources.get(init.start) ?? MADE

        return isSignalRead(node) ? READ : FIXED
      }
      case 'CallExpression':
        return bareSignalCallee(node) === null ? MADE : READ
      case 'MemberExpression':
        return isPropsRead(node) ? READ : handlerSource(node.object)
      case 'ConditionalExpression':
        return chosenSource(node.test, handlerSource(node.consequent), handlerSource(node.alternate))
      case 'LogicalExpression':
        // Of `on() && save` the left side is only the condition.
        return node.operator === '&&'
          ? chosenSource(node.left, FIXED, handlerSource(node.right))
          : chosenSource(null, handlerSource(node.left), handlerSource(node.right))
    }

    return MADE
  }

  /**
   * Does it read a variable that gets other values, such as the counter of a loop?
   * The event would find the last one. A function in it reads when it runs anyway.
   */
  function readsVariable(node: N): boolean {
    if (FUNCTION_NODE_TYPES.has(node.type)) return false
    if (node.type === 'Identifier') return !isNamePosition(node, findParent(node)) && allBindingNames().written.has(node.name)

    return (childrenMap.get(node) ?? []).some(readsVariable)
  }

  function chosenSource(test: N | null, a: HandlerSource, b: HandlerSource): HandlerSource {
    if (a === MADE || b === MADE) return MADE

    return a === READ || b === READ || (test && isDynamic(test)) ? READ : FIXED
  }

  /**
   * A handler that is read from something that can change is read when the event
   * fires, so the next event runs the one of then. One that the expression makes
   * keeps its one function: `onClick={debounce(save)}`.
   */
  function isReadHandler(expr: N): boolean {
    return handlerSource(expr) === READ && isDynamic(expr)
  }

  /** A handler of an ELEMENT as the listener that is attached. A component gets a live prop. */
  function sliceListener(expr: N): string {
    const handler = sliceHandlerValue(expr)

    return isReadHandler(expr) ? `(__ev) => ((${handler}) || undefined)?.(__ev)` : handler
  }

  function handleJsxAttribute(node: N, parentElement: N): void {
    const name = jsxAttrName(node)
    if (name === 'key') return
    if (!node.value || node.value.type !== 'JSXExpressionContainer') return
    const expr = node.value.expression
    if (!expr || expr.type === 'JSXEmptyExpression') return
    const isComponent = isComponentElement(parentElement)
    const isHandler = EVENT_RE.test(name)
    if (name === 'ref' || (isHandler && !(isComponent && isReadHandler(expr)))) {
      pushSlice(expr, isHandler ? sliceListener(expr) : sliceHandlerValue(expr))

      return
    }

    if (isComponent && (expr.type === 'JSXElement' || expr.type === 'JSXFragment')) {
      walkNode(expr)
      return
    }
    const hoistName = maybeHoist(expr)
    if (hoistName) {
      replacements.push({ start: expr.start as number, end: expr.end as number, text: hoistName })
    } else if (!shouldWrap(expr)) {
      sliceUnwrappedAttrValue(expr)
    } else if (isComponent) {
      emitLiveProp(expr, isHandler)
    } else {
      wrap(expr)
    }
  }

  /** The value of a component's prop that can change: the component reads it anew each time. */
  function emitLiveProp(expr: N, isHandler: boolean): void {
    if (!isHandler && containsJsx(expr)) {
      wrapWalkedProp(expr)
      return
    }
    const start = expr.start as number
    const end = expr.end as number
    const sliced = isHandler ? sliceHandlerValue(expr) : sliceExpr(expr)
    const inner = sliced.startsWith('{') ? `(${sliced})` : sliced
    // A bare signal/computed call — `value={sig()}` — wraps with `_rpd`,
    // which carries the signal's direct-tier surface so a `_bindProp`
    // consumer can skip the tracked effect (see core `_rpd`). Same
    // value semantics as `_rp(() => sig())`; both backends agree.
    const bareSig = bareSignalCallee(expr)
    const folded = bareSig === null ? foldPropEmit(expr, inner) : null
    if (bareSig !== null) {
      replacements.push({ start, end, text: `_rpd(${bareSig})` })
      needsRpdImport = true
    } else if (folded !== null) {
      replacements.push({ start, end, text: folded })
    } else {
      replacements.push({ start, end, text: `_rp(() => ${inner})` })
      needsRpImport = true
    }
    lens(start, end, 'reactive-prop', 'live prop — signal reads here are tracked into the component')
  }

  // ── SSR range markers for client placeholders (#4385 case D) ───────────────
  //
  // The contract: every child the CLIENT template lowers to a `<!>` placeholder
  // is a `<!--$-->…<!--/$-->` range in the server HTML, or its element's SOLE
  // child, whose markers both sides elide. Hydration finds a placeholder's
  // server content by its range, so a placeholder with no range cannot be
  // adopted (the verifier refuses the template and swaps in a clone), and
  // guessing where unmarked content ends is unsound.
  //
  // A reactive child already gets its range (it is an accessor on the server).
  // A FIXED child (`{flag ? <b/> : null}`, `{row.label}`, `{children}`) did not:
  // the server rendered it as a plain child. So the SSR emit works out, for
  // each element, whether the client lowers it to a template, and brackets the
  // fixed children that become placeholders there: `_slot(x)` on the h() path,
  // `<!--$-->` + `_escSole(x)` + `<!--/$-->` on the `_ssr` path (byte-identical:
  // `_slot` returns an accessor, so `renderNode` adds exactly one range, and a
  // value that is ALREADY a function keeps its one range on both).
  //
  // Where the client does NOT template (an `h()` element, JSX the client slices
  // into a template bind as raw source), the server must NOT add a range: the
  // h() hydration walk of a fixed child does not expect one. So the state below
  // errs only one way: anything not provably inside a client template is
  // `NONE` or `RAW`, which keeps today's bytes.
  //
  //   NONE: the client walks this code unsliced and outside any template;
  //   IN:   inside a client template (its root and its DOM descendants through
  //         element and fragment children);
  //   RAW:  the client never walks it (an expression or attribute inside a
  //         template, a sliced accessor), so no element in it is a template.
  const SSR_CLIENT_NONE = 0
  const SSR_CLIENT_IN = 1
  const SSR_CLIENT_RAW = 2
  let ssrClient = SSR_CLIENT_NONE
  /** The element whose expression children are being emitted, when it is IN a
   *  client template and not text-fused; `sole` is its SSR sole child. */
  let ssrOwner: { sole: N | null } | null = null

  /** Would the client's `tryTemplateEmit` lower this element to a template root? */
  function clientTemplatesRoot(el: N): boolean {
    if (isSelfClosing(el) || wrappedJsxDepth > 0 || holdsSeenComponent(el)) return false
    return templateElementCount(el, true, clientTplComponents) >= 1
  }

  /** Enter a JSX element on the SSR walk (caller saves and restores the state). */
  function ssrEnterElement(el: N): void {
    if (ssrClient === SSR_CLIENT_RAW) {
      ssrOwner = null
      return
    }
    const tag = jsxTagName(el)
    if (tag === '' || !isLowerCase(tag)) {
      ssrClient = SSR_CLIENT_NONE
      ssrOwner = null
      return
    }
    if (ssrClient !== SSR_CLIENT_IN && clientTemplatesRoot(el)) ssrClient = SSR_CLIENT_IN
    // A text-fused element has no placeholders: the client binds one text
    // node (or `_setChild`s the static mix into the empty element).
    ssrOwner =
      ssrClient === SSR_CLIENT_IN && !isSelfClosing(el) && fuseTextChildren(el, true, true) === null
        ? { sole: ssrSoleChild(el) }
        : null
  }

  /**
   * Does this expression child of the current owner take a client `<!>`
   * placeholder that its server output does not already bracket? Every
   * non-sole, non-literal expression child of a templated element is a
   * placeholder (`processOneChild`); an accessor (`shouldWrap`, a function)
   * already renders as a range. `wrapNode` is the node the caller's own wrap
   * decision reads.
   */
  function ssrSlotNeedsMarkers(container: N, wrapNode: N): boolean {
    if (ssrClient !== SSR_CLIENT_IN || ssrOwner === null || container === ssrOwner.sole) return false
    const expr = container.expression
    if (!expr || expr.type === 'JSXEmptyExpression') return false
    const u = unwrapTypeLayers(expr)
    if (literalChildText(u) !== null) return false
    if (u.type === 'ArrowFunctionExpression' || u.type === 'FunctionExpression') return false

    return !shouldWrap(wrapNode)
  }

  function handleJsxExpression(node: N, parentJsx?: N): void {
    if (ssr && ssrClient === SSR_CLIENT_IN) {
      const marks = ssrSlotNeedsMarkers(node, node.expression)
      // The client slices a template's expression children into the bind as
      // raw source, so nothing inside one is a template — EXCEPT a child that
      // builds JSX, which the client preserves and walks like the h() path
      // (`clientWalksHole`). Mirror that: walk it, under no template.
      const walked = clientWalksHole(node)
      ssrClient = walked ? SSR_CLIENT_NONE : SSR_CLIENT_RAW
      try {
        handleJsxExpressionChild(node, parentJsx, marks, walked)
      } finally {
        ssrClient = SSR_CLIENT_IN
      }

      return
    }
    handleJsxExpressionChild(node, parentJsx, false)
  }

  /**
   * Does the client PRESERVE this expression child of a templated element as a
   * hole and walk it (`processOneChild`), rather than slice it into the bind?
   * True exactly when the expression builds JSX. Caller guarantees the child's
   * element is client-templated (`ssrClient === SSR_CLIENT_IN`). The one
   * predicate the client emit, the SSR h()-path emit and the `_ssr` emit share,
   * so the three cannot disagree on which JSX is compiled. Mirrored by
   * `client_walks_hole` in the Rust backend.
   */
  function clientWalksHole(container: N): boolean {
    const expr = container.expression
    if (!expr || expr.type === 'JSXEmptyExpression') return false
    if (!containsJSXInExpr(unwrapTypeLayers(expr))) return false

    return !inForeignContent(findParent(container))
  }

  /**
   * The namespace bits of a template rooted at `node`. A tag HTML shares with
   * SVG gets its namespace from the parent it is inserted into, which the
   * compiler does not guess: the template is placed (`TPL_PLACED`). Content the
   * parser moves out of SVG (`<a><span>`) makes it HTML: the count, taken as if
   * the root were in SVG content, refuses exactly that. Mirrors `root_flag` in
   * lib.rs.
   */
  function rootFlag(node: N): number {
    const tag = jsxTagName(node)
    if (!SHARED_TAGS.has(tag)) return foreignRootFlag(tag)

    return templateElementCount(node, true, tplComponentChildren, true) < 0 ? 0 : TPL_PLACED
  }

  /**
   * Is `el` (the element or fragment holding a hole) inside SVG or MathML
   * content, as far as its JSX ancestry shows? A walked hole turns each element
   * it builds into a template ROOT, which `_tpl` parses standalone and
   * namespaces by its own tag alone — so `<svg>{on && <a href={u}>…</a>}</svg>`
   * would build an HTML `<a>`, where `h()` mounts it in its parent's namespace.
   * Such a hole is still walked (never sliced), but with its JSX kept on the
   * h() path (`hPathHoles`), until a template can carry its namespace. `svg`,
   * `math` and every SVG-only or MathML-only tag (`SVG_ROOT_TAGS`,
   * `MATHML_ROOT_TAGS`) enter foreign content. The chain runs through elements
   * (components included) and fragments up to the first non-JSX parent;
   * `foreignObject` returns to HTML. Mirrored by
   * `collect_foreign_content` in the Rust backend.
   */
  function inForeignContent(el: N | undefined): boolean {
    for (let n = el; n; n = findParent(n)) {
      if (n.type === 'JSXFragment') continue
      if (n.type !== 'JSXElement') return false
      const tag = jsxTagName(n)
      if (tag === 'foreignObject') return false
      if (tag === 'svg' || tag === 'math' || SVG_ROOT_TAGS.has(tag) || MATHML_ROOT_TAGS.has(tag)) return true
    }

    return false
  }

  function handleJsxExpressionChild(
    node: N,
    parentJsx: N | undefined,
    marks: boolean,
    walked = false,
  ): void {
    const expr = node.expression
    if (!expr || expr.type === 'JSXEmptyExpression') return
    const hoistName = maybeHoist(expr)
    if (hoistName) {
      if (marks) needsSlotImport = true
      replacements.push({
        start: expr.start as number,
        end: expr.end as number,
        text: marks ? `_slot(${hoistName})` : hoistName,
      })

      return
    }
    if (shouldWrap(expr)) {
      // Skip the accessor wrap for stable references passed as JSX children of a
      // COMPONENT parent (uppercase tag). The prop-inlining pass replaces
      // `{children}` with `() => h.children` for component parents too; most
      // consumer libraries route children through `mountChild` (which handles
      // function children), but libraries that iterate children at the VNode level
      // or `cloneVNode` them directly are silently broken — the function spread
      // produces `{type: undefined}` and the DOM renders `<undefined>` tags.
      //
      // Narrow contract — only stable references are emitted bare: a bare
      // Identifier, or a simple MemberExpression chain. These evaluate the same
      // way whether called once at JSX-emit time or repeatedly in a
      // `mountReactive` effect, because the underlying value is just a property
      // read. Other dynamic shapes keep the wrap so `<Comp>{count()}</Comp>` stays
      // reactive end-to-end.
      if (
        parentJsx &&
        isComponentElement(parentJsx) &&
        isStableReference(expr) &&
        !referencesSignalVar(expr)
      ) {
        // A stable reference whose root is the component's PROPS param
        // (`{props.title}`) — or a prop-derived const the inlining pass rewrites
        // into one — is GETTER-BACKED: reading it once at jsx() time fires the
        // `_rp` getter eagerly and FREEZES the value, while the IDENTICAL
        // expression as a component attr gets `_rp(() => …)` and under a DOM
        // element gets `bindPolymorphicText` — both live. The "reading once
        // captures the same value" justification below only holds for
        // non-reactive sources, so props-backed refs get the `() => expr`
        // accessor. Plain stable refs keep the bare carve-out. Both branches
        // operate on the type-UNWRAPPED expression.
        if (accessesProps(unwrapTypeLayers(expr))) {
          const start = expr.start as number
          const end = expr.end as number
          const unwrapped = unwrapTypeLayers(expr)
          const sliced = sliceExpr(unwrapped)
          const [open, close] = childAccessor(node, parentJsx, expr)
          replacements.push({ start, end, text: `${open}() => ${sliced}${close}` })
          lens(start, end, 'reactive', 'live — re-evaluates whenever its signals change')

          return
        }
        // Skip the carve-out for signal references — `<Comp>{count}</Comp>` (bare
        // signal identifier) is the user's deliberate "make this reactive at the
        // call site" pattern, so auto-call + wrap converts it to `() => count()`
        // and the receiving component re-evaluates inside its mountChild scope.
        //
        // Slice the UNWRAPPED expression: TS type-only layers are stripped
        // because the receiving component doesn't care about the static type and
        // esbuild strips casts at the next stage. Also keeps cross-backend
        // equivalence with the Rust path.
        const start = expr.start as number
        const end = expr.end as number
        const unwrapped = unwrapTypeLayers(expr)
        const sliced = sliceExpr(unwrapped)
        replacements.push({ start, end, text: sliced })

        return
      }
      if (walked) {
        // `wrap` would slice the JSX away from the walk. Bracket the untouched
        // range instead (the same `() => (…)` the client's `_mountSlot` takes),
        // so the walk below compiles what is inside it. The closer is pushed
        // after the walk so an edit the walk inserts at the end lands inside.
        replacements.push({ start: expr.start as number, end: expr.start as number, text: '() => (' })
        walkUnslicedExpr(expr)
        replacements.push({ start: expr.end as number, end: expr.end as number, text: ')' })
        lens(expr.start as number, expr.end as number, 'reactive', 'live — re-evaluates whenever its signals change')

        return
      }
      wrap(expr, parentJsx && childAccessor(node, parentJsx, expr))
      return
    }
    if (marks) {
      // Zero-width edits around the untouched range, so the walk below still
      // transforms the inside. The closer is pushed AFTER the walk: an edit the
      // walk inserts at the same offset (a signal auto-call's `()`) must land
      // inside it.
      needsSlotImport = true
      replacements.push({ start: expr.start as number, end: expr.start as number, text: '_slot(' })
      walkUnslicedExpr(expr)
      replacements.push({ start: expr.end as number, end: expr.end as number, text: ')' })

      return
    }
    walkUnslicedExpr(expr)
  }

  /**
   * Walk a JSX expression the emit does NOT slice (a function child —
   * `<Comp>{() => count + 1}</Comp>`, `<For>{(r) => …}</For>` — or any other
   * unwrapped value), applying `sliceExpr`'s identifier edits first.
   *
   * A sliced expression gets the signal auto-call and prop-derived inlining
   * over its whole span, nested functions included. An unsliced one is WALKED
   * instead (so its nested JSX still compiles to templates), and the walk
   * itself never rewrites an identifier — so a bare signal (or a prop-derived
   * const) inside a function child was rewritten on a template element and
   * left as written on every other path. `sliceUnsliced` makes the same
   * identifier edits, leaving those inside nested JSX to that JSX's own emit,
   * which the walk reaches next.
   */
  function walkUnslicedExpr(expr: N): void {
    sliceUnsliced(expr)
    walkNode(expr)
  }

  /**
   * The identifier edits `sliceExpr` would make, applied to a WALKED
   * expression: bare signals get a zero-width `()`, and — under the same
   * `accessesProps` gate `sliceExpr` uses — prop-derived consts are inlined, so
   * `<Comp>{() => label}</Comp>` reads the live prop exactly as
   * `<div>{() => label}</div>` does. Edits inside nested JSX are left to that
   * JSX's own emit, which the walk reaches next; the rest cover identifiers
   * only, disjoint from the walk's edits (those cover JSX only). Mirrored by
   * `slice_unsliced` in the Rust backend.
   */
  function sliceUnsliced(expr: N): void {
    if (expr.type === 'JSXElement' || expr.type === 'JSXFragment') return
    const callSignals = signalVars.size > 0 && signalVars.size > shadowedSignals.size
    const inline = propDerivedVars.size > 0 && accessesProps(expr)
    if (!callSignals && !inline) return
    const idents = callSignals ? collectSignalCallIdents(expr) : []
    const pdEdits = inline ? propDerivedEdits(expr.start as number, expr.end as number, expr) : []
    if (idents.length === 0 && pdEdits.length === 0) return
    const jsxSpans: { start: number; end: number }[] = []
    const findJsx = (n: N): void => {
      if (n.type === 'JSXElement' || n.type === 'JSXFragment') {
        jsxSpans.push({ start: n.start as number, end: n.end as number })

        return
      }
      forEachChildFast(n, findJsx)
    }
    findJsx(expr)
    const inJsx = (start: number, end: number): boolean =>
      jsxSpans.some((sp) => start >= sp.start && end <= sp.end)
    for (const id of idents) {
      if (inJsx(id.start, id.end)) continue
      const [before, after] = signalEdit(id.start, id.end)
      if (before) replacements.push({ start: id.start, end: id.start, text: before })
      replacements.push({ start: id.end, end: id.end, text: after })
    }
    for (const e of pdEdits) {
      if (inJsx(e.start, e.end)) continue
      replacements.push(e)
    }
  }

  /**
   * A JSX child this template may ABSORB as a mounted component
   * (`templatizeComponentChildren`) rather than bail on.
   *
   * Deliberately NOT name-filtered: `<For>` / `<Show>` are ordinary components
   * here. Excluding control-flow by name would only paper over the shapes the
   * repo happens to gate and leave the general one — the hydration caveat that
   * governs this option applies to every component child uniformly.
   */
  function isAbsorbableComponentChild(child: N): boolean {
    if (child.type !== 'JSXElement') return false
    const name = child.openingElement?.name
    if (!name) return false
    // A member / namespaced tag (`<Ctx.Provider/>`, `<svg:a/>`) is never a DOM
    // element — `jsxTagName` reports '' for it, so the uppercase test alone
    // would misread it as "not a component".
    if (name.type !== 'JSXIdentifier') return true

    return isComponentTag(name.name as string)
  }

  /**
   * Stable reference — an expression whose value is a bare property read.
   * Bare Identifier (`children`) or a non-computed MemberExpression chain
   * (`obj.x.y`) terminating in an Identifier or `this`. These are the
   * shapes that survive the no-wrap path without losing reactivity:
   * reading them once captures the same value as reading them N times,
   * because the underlying getter (if any) is the source of truth either
   * way. Excludes CallExpression / TaggedTemplateExpression / BinaryExpression
   * / LogicalExpression / ConditionalExpression / etc. — those keep the
   * wrap so consumers can re-evaluate inside reactive scopes.
   *
   * TS type-only layers (`as T` / `satisfies T` / non-null `!`) and
   * parentheses are transparent — they don't change runtime semantics
   * so we unwrap to look at the underlying expression. Reproducer:
   * `<Comp>{children as VNode[]}</Comp>` in `createKineticComponent.tsx`
   * — the TS cast wraps the Identifier as a `TSAsExpression`; without
   * unwrap the carve-out misses the very pattern it was written for.
   */
  function isStableReference(expr: N): boolean {
    const u = unwrapTypeLayers(expr)
    if (u.type === 'Identifier') return true
    if (u.type === 'MemberExpression') {
      let cur: N = u
      while (cur.type === 'MemberExpression') {
        if (cur.computed) return false
        if (cur.property?.type !== 'Identifier') return false
        cur = cur.object
      }

      return cur.type === 'Identifier' || cur.type === 'ThisExpression'
    }

    return false
  }

  /** Strip TS type-only layers + parens that don't affect runtime value. */
  /** A primitive literal (string/number/boolean/null, a substitution-free
   *  template, a signed number) — a value that can never be a function. */
  function isPrimitiveLiteralNode(node: N): boolean {
    const n = unwrapTypeLayers(node)
    switch (n.type) {
      case 'Literal':
      case 'StringLiteral':
      case 'NumericLiteral':
      case 'BooleanLiteral':
      case 'NullLiteral':
        return true
      case 'TemplateLiteral':
        return (n.expressions?.length ?? 0) === 0
      case 'UnaryExpression':
        return (
          (n.operator === '-' || n.operator === '+') &&
          (n.argument.type === 'NumericLiteral' ||
            (n.argument.type === 'Literal' && typeof n.argument.value === 'number'))
        )
      default:
        return false
    }
  }

  /** An expression whose value can never be a FUNCTION: a literal, a
   *  template, `undefined`, an object or array literal, a unary or binary
   *  operation, a pure coercion or allow-listed pure call, or a conditional
   *  whose branches are all of these. Everything else (a name, a member read,
   *  another call, `a || b`) may hold an accessor, which a static-position
   *  attribute sink must bind live (#5182). Mirrored by `is_never_function_expr` in
   *  `native/src/lib.rs`. */
  function isNeverFunctionNode(node: N): boolean {
    const n = unwrapTypeLayers(node)
    switch (n.type) {
      case 'TemplateLiteral':
      case 'ObjectExpression':
      case 'ArrayExpression':
      case 'BinaryExpression':
      case 'UnaryExpression':
        return true
      case 'ConditionalExpression':
        return isNeverFunctionNode(n.consequent) && isNeverFunctionNode(n.alternate)
      case 'Identifier':
        // `cond ? 'true' : undefined` — the attribute-removal idiom.
        return n.name === 'undefined'
      case 'CallExpression':
        // `String(x)` / `Number(x)` / `Boolean(x)` and the allow-listed pure
        // calls over literal arguments (`Math.max(1, 2)`) return data.
        return isPureCoercionCall(n) || isPureStaticCall(n)
      default:
        return isPrimitiveLiteralNode(n)
    }
  }

  /** A static CHILD value that can never be a function OR mount anything (a
   *  VNode, an array of them): `isNeverFunctionNode` minus object and array
   *  literals, through conditionals. `_setChild` / `_setChildAt` on such a
   *  value only write text, so the compiler drops their (no-op) disposer.
   *  Mirrored by `is_plain_child_expr` in `native/src/lib.rs`. */
  function isPlainChildNode(node: N): boolean {
    const n = unwrapTypeLayers(node)
    if (n.type === 'ObjectExpression' || n.type === 'ArrayExpression') return false
    if (n.type === 'ConditionalExpression') return isPlainChildNode(n.consequent) && isPlainChildNode(n.alternate)
    return isNeverFunctionNode(n)
  }

  // ── Prop-derived variable tracking (collected during the single walk) ─────
  const propsNames = new Set<string>()
  const propDerivedVars = new Map<string, { start: number; end: number }>()
  /** For a const made from props, by the start of its initializer: is it a handler that can change? */
  const constHandlerSources = new Map<number, HandlerSource>()
  /**
   * Hygiene for the inliner: every identifier name an alias's INLINED text
   * mentions (its initializer's identifiers plus, transitively, those of the
   * aliases it references), keyed by the initializer's start (per binding,
   * never per name). Inlining splices that text at a use site, so a binding
   * between the declaration and the use that re-binds one of these names would
   * CAPTURE it: `const lbl = props.l + tag` inlined into
   * `items.map((tag) => <li title={lbl}/>)` read the map parameter. Such a use
   * keeps the const (the value captured at setup) — see `enterPropDerivedScope`
   * and `propDerivedEdits`. Written once per binding at registration.
   */
  const aliasFreeNames = new Map<number, Set<string>>()
  function collectAliasFreeNames(init: N): Set<string> {
    const out = new Set<string>()
    for (const id of freeNames(init, init.start as number, init.end as number).free) {
      out.add(id.node.name)
      const alias = propDerivedVars.get(id.node.name)
      const transitive = alias ? aliasFreeNames.get(alias.start) : undefined
      if (transitive) for (const x of transitive) out.add(x)
    }

    return out
  }
  /** Does a binding of any of `names` capture a name `alias`'s inlined text mentions? */
  function aliasCapturedBy(span: { start: number }, names: Iterable<string>): boolean {
    const free = aliasFreeNames.get(span.start)
    if (!free) return false
    for (const n of names) if (free.has(n)) return true

    return false
  }
  // Lexical scoping of the registry above (issue #3815). The map is keyed by
  // NAME, but a prop-derived const is only in scope inside the block that
  // declares it — without scoping, `function A(props){ const label = props.label }`
  // leaked into every later `label` in the module (a sibling's own local, an
  // import, a module const) and inlined `props.label` where no `props` exists.
  // The single walk is lexically ordered, so scoping is a push/undo log: each
  // registration records the entry it displaced, and leaving the declaring
  // block (walkNode frame) restores the registry to its state on entry.
  const propDerivedLog: {
    name: string
    prev: { start: number; end: number } | undefined
    /** Entry registers a member of this name-set (undo = delete), not an alias. For `shadowedSignals`: `hidden`, `shown` (undo = add). */
    set?: 'props' | 'fold' | 'signal' | 'hidden' | 'shown' | 'selector' | 'fn'
    /** `set: 'fn'` — whether `propDerivedFnInits` held the name BEFORE this registration. */
    fnPrev?: boolean
  }[] = []
  /**
   * The subset of `propsNames` the STATIC-PROP FOLD may read through `_pk` /
   * `_pp` (see core `props.ts`): the first parameter of a CAPITALIZED
   * component (`function Card(props)`, `const Card = (props) => …`) that is
   * never re-bound or assigned anywhere inside it. Other props roots (a
   * lowercase helper's parameter, `splitProps` results) can hold a store
   * PROXY, whose descriptor reports a frozen data property while its `get`
   * trap tracks, so they keep the `_rp` thunk. Scoped like `propsNames`.
   */
  const foldPropsNames = new Set<string>()
  function registerFoldPropsName(name: string): void {
    if (foldPropsNames.has(name)) return
    foldPropsNames.add(name)
    propDerivedLog.push({ name, prev: undefined, set: 'fold' })
  }
  /** `propsNames` is lexically scoped by the same frames (see above). */
  function registerPropsName(name: string): void {
    if (propsNames.has(name)) return
    propsNames.add(name)
    propDerivedLog.push({ name, prev: undefined, set: 'props' })
  }
  /**
   * Prop-derived consts whose initializer is itself a function expression
   * (`const f = () => props.x`). Inlining one yields a FRESH function that
   * reads the props getter when CALLED, so a binding that captures the inlined
   * value once is still live. Any other prop-derived initializer
   * (`foo(props.n)`) evaluates to a value that goes stale if captured once.
   *
   * Name-keyed like `propDerivedVars`, so it is scoped by the SAME undo log
   * (`set: 'fn'` restores the previous membership): without that, a function
   * initializer in one function would let a same-named VALUE initializer in a
   * sibling skip the staleness bail (issue #3815's leak class).
   */
  const propDerivedFnInits = new Set<string>()
  // Round 9 fix: names of const/let bindings whose initializer is a JSX
  // element (`const x = <El/>`). A bare `{x}` child of such a binding must be
  // MOUNTED, not text-coerced — pre-fix it emitted `createTextNode(x)` which
  // stringifies the NativeItem to "[object Object]". Routing through
  // `_mountSlot` (the general child-insert `props.children` already uses) is
  // safe even if a same-named binding is later shadowed by a string/number:
  // `_mountSlot` renders those correctly too — the only cost of imprecision
  // is skipping the createTextNode fast path, never a correctness regression.
  const elementVars = new Set<string>()

  // Names of in-file function bindings that RETURN JSX (`const cell = (v) =>
  // <b>{v}</b>`). A call child of such a binding under a DOM-element parent
  // (`<td>{cell(x)}</td>`, incl. the accessor form) must be MOUNTED via
  // `_mountSlot`, not bound as reactive TEXT — that emitted
  // `_bind(() => { __t0.data = cell(x) })`, stringifying the returned VNode to
  // "[object Object]" (and since SSR mounted it correctly, a guaranteed
  // SSR<->client mismatch). Scope-aware via `shadowedJsxFns`. CROSS-FILE callees
  // are out of scope (no type info here) and keep the reactive-text path.
  // `_mountSlot` renders string/number returns correctly too, so a helper that
  // conditionally returns non-VNodes stays correct.
  const jsxFnVars = new Set<string>()
  const shadowedJsxFns = new Set<string>()

  /** Check if an identifier name is an active (non-shadowed) JSX-returning fn. */
  function isActiveJsxFn(name: string): boolean {
    return jsxFnVars.has(name) && !shadowedJsxFns.has(name)
  }

  /**
   * Value shape that IS JSX after unwrapping value-transparent layers —
   * a direct element/fragment, or a conditional/logical whose branch is
   * (`cond ? <b/> : v`, `flag && <b/>`). Deliberately narrow (mirrored 1:1
   * in the Rust backend's `returns_jsx_value`) — anything else returns
   * false and the binding keeps its existing classification.
   */
  function returnsJsxValue(expr: N): boolean {
    const u = unwrapTypeLayers(expr)
    if (u.type === 'JSXElement' || u.type === 'JSXFragment') return true
    if (u.type === 'ConditionalExpression')
      return returnsJsxValue(u.consequent) || returnsJsxValue(u.alternate)
    if (u.type === 'LogicalExpression') return returnsJsxValue(u.left) || returnsJsxValue(u.right)

    return false
  }

  /**
   * Does this function VALUE return JSX on any path? Concise arrow body, or
   * any `return` statement in the block body (statement-recursive, does NOT
   * descend into nested functions — an inner closure's return is not this
   * function's return). Conservative: if ANY return path returns JSX, the
   * binding classifies as JSX-returning.
   */
  function fnReturnsJsx(fn: N): boolean {
    if (fn.type === 'ArrowFunctionExpression' && fn.body && fn.body.type !== 'BlockStatement') {
      return returnsJsxValue(fn.body)
    }
    const body = fn.body
    if (!body) return false
    let found = false
    function visitStmt(n: N): void {
      if (found) return
      if (
        n.type === 'FunctionDeclaration' ||
        n.type === 'FunctionExpression' ||
        n.type === 'ArrowFunctionExpression'
      )
        return
      if (n.type === 'ReturnStatement' && n.argument && returnsJsxValue(n.argument)) {
        found = true
        return
      }
      forEachChildFast(n, visitStmt)
    }
    visitStmt(body)

    return found
  }

  /** Is this declarator init (parens-unwrapped) a JSX-returning fn value? */
  function isJsxFnInit(init: N | undefined | null): boolean {
    let node = init
    while (node?.type === 'ParenthesizedExpression') node = node.expression
    if (!node) return false
    if (node.type !== 'ArrowFunctionExpression' && node.type !== 'FunctionExpression') return false

    return fnReturnsJsx(node)
  }

  /**
   * Is this init a JSX COLLECTION — an array literal with ≥1 JSX element
   * (`[<a/>, <b/>]`) or a `.map()` whose callback returns JSX
   * (`items.map(i => <li/>)`)? A bare `{x}` child of such a binding must be
   * MOUNTED (`_mountSlot` → `mountChild`, which renders arrays element-by-
   * element), not text-coerced — pre-fix the compiler baked
   * `textContent = arr` / `.data = arr`, stringifying a VNode[] to
   * "[object Object],[object Object]". Same imprecision trade-off as
   * `elementVars`/`jsxFnVars`: `mountChild` renders string/number elements
   * correctly too, so a mixed/primitive array stays correct — the only cost
   * is skipping the text fast path. Mirrored 1:1 in the Rust backend's
   * `is_jsx_collection_init`.
   */
  function isJsxCollectionInit(init: N | undefined | null): boolean {
    let node = init
    while (node?.type === 'ParenthesizedExpression') node = node.expression
    if (!node) return false
    if (node.type === 'ArrayExpression') {
      return (node.elements ?? []).some(
        (el: N | null) => el != null && el.type !== 'SpreadElement' && returnsJsxValue(el),
      )
    }
    if (node.type === 'CallExpression') {
      const callee = node.callee
      if (
        (callee?.type === 'MemberExpression' || callee?.type === 'StaticMemberExpression') &&
        callee.property?.type === 'Identifier' &&
        callee.property.name === 'map'
      ) {
        const args = node.arguments ?? []
        const fn = args[args.length - 1]
        if (fn && (fn.type === 'ArrowFunctionExpression' || fn.type === 'FunctionExpression')) {
          return fnReturnsJsx(fn)
        }
      }
    }

    return false
  }

  /**
   * Find declarations/params in a function that shadow JSX-returning fn
   * names (a same-named re-decl that is ITSELF a JSX-returning fn is not a
   * shadow, like a signal declared again in `scopeBoundSignals`).
   */
  function findShadowingJsxFnNames(node: N): string[] {
    const shadows: string[] = []
    for (const { name, init } of collectFunctionBindings(node)) {
      if (isActiveJsxFn(name) && !(init && isJsxFnInit(init))) shadows.push(name)
    }

    return shadows
  }

  /**
   * PZ-02: is this (type-layer-unwrapped) child expression a call to an
   * in-file JSX-returning helper? Accepts the bare call (`{cell(x)}`) and
   * the concise-arrow accessor form (`{() => cell(x)}`, body type-layer
   * transparent). Member calls (`utils.cell(x)`) and block-body arrows bail
   * — they keep their existing classification.
   */
  function isJsxHelperCall(node: N): boolean {
    const value = accessorValue(node)
    const inner = value ? unwrapTypeLayers(value) : node
    if (inner.type !== 'CallExpression') return false
    const callee = inner.callee

    return callee?.type === 'Identifier' && isActiveJsxFn(callee.name)
  }

  // ── Signal variable tracking (for auto-call in JSX) ──────────────────────
  // Tracks `const x = signal(...)` declarations. In JSX expressions, bare
  // references to these identifiers are auto-called: `{x}` → `{x()}`.
  // This makes signals look like plain JS variables in templates while
  // maintaining fine-grained reactivity.
  const signalVars = new Set<string>(options.knownSignals)

  // ── createSelector tracking (parallel to signalVars) ──────────────────────
  // Identifiers initialized from `createSelector(...)` are tracked so the
  // compiler can auto-promote the `<For>` + selector className pattern from a
  // per-row `renderEffect` into the effect-free `selector.subscribe` fast path:
  //   _bind(() => __el.className = isSelected(row.id) ? 'a' : 'b')
  //   → isSelected.subscribe(row.id, (m) => { __el.className = m ? 'a' : 'b' })
  // Per-row allocations drop from ~5 to ~2 (-0.8ms on create-1k, -5ms on
  // create-10k). See `tryDirectSelectorTernary` for the detection shape.
  const selectorVars = new Set<string>()
  const shadowedSelectors = new Set<string>()

  // ── Scope-aware signal shadowing ──────────────────────────────────────────
  // When a function/block declares a variable with the same name as a signal
  // (e.g. `const show = 'text'` shadowing module-scope `const show = signal(false)`),
  // that name is NOT a signal within that scope. The shadowedSignals set tracks
  // names that are currently shadowed by a closer non-signal declaration. It
  // follows the scopes of the consts from the props (`enterPropDerivedScope`).
  const shadowedSignals = new Set<string>()

  /** Check if an identifier name is an active (non-shadowed) signal variable. */
  function isActiveSignal(name: string): boolean {
    return signalVars.has(name) && !shadowedSignals.has(name)
  }

  /**
   * A bare identifier the Plain Mode pre-pass wrote for `signalOf(x)`
   * (`/*@pyreon:signal*\/x`, see `SIGNAL_OF_MARK`): the signal ITSELF, never a
   * read. Every place that treats a bare known signal as a read — the
   * auto-call collector, the dynamic / fixed-deps classifiers, the bare
   * `_bindText` / `_bindDirect` fast path, the component-child carve-out —
   * goes through `isSignalRead`, so identity survives on every element path.
   * Mirrored by `is_identity_ref` in the Rust backend.
   */
  function isIdentityRef(node: N): boolean {
    const start = node.start as number
    return start >= SIGNAL_OF_MARK.length && code.startsWith(SIGNAL_OF_MARK, start - SIGNAL_OF_MARK.length)
  }

  /** A bare identifier that READS an active signal (not a `signalOf` identity). */
  function isSignalRead(node: N): boolean {
    return node.type === 'Identifier' && isActiveSignal(node.name) && !isIdentityRef(node)
  }

  /** `sig()` — a zero-arg call of an active signal/computed — returns the callee name, else null. */
  function bareSignalCallee(node: N): string | null {
    if (node.type !== 'CallExpression' || (node.arguments?.length ?? 0) !== 0) return null
    const callee = node.callee
    if (!callee || callee.type !== 'Identifier' || !isActiveSignal(callee.name)) return null

    return callee.name
  }

  /** Check if an identifier name is an active (non-shadowed) selector variable. */
  function isActiveSelector(name: string): boolean {
    return selectorVars.has(name) && !shadowedSelectors.has(name)
  }

  /**
   * `props.key` (or `() => props.key`) where `props` is a component's props
   * param and `key` a plain identifier — the shape `_bindProp` binds by
   * descriptor. Deeper chains and computed keys return null.
   */
  function propMemberRead(node: N): { obj: string; key: string } | null {
    const inner = unwrapTypeLayers(accessorValue(node) ?? node)
    if (inner.type !== 'MemberExpression' || inner.computed) return null
    if (inner.object?.type !== 'Identifier' || !propsNames.has(inner.object.name)) return null
    if (inner.property?.type !== 'Identifier') return null

    return { obj: inner.object.name, key: inner.property.name }
  }

  /**
   * `props.x`, `props['data-x']`, `props[key]`, `(props as Props).x`: a read of
   * whatever holds live props, however the key and the object are written. Every
   * question about such a read asks here. Mirrored by `is_props_read` in Rust.
   */
  function isPropsRead(node: N): boolean {
    return node.type === 'MemberExpression' && isPropsObject(node.object)
  }

  function isPropsObject(node: N | undefined): boolean {
    const object = node && unwrapTypeLayers(node)

    return object?.type === 'Identifier' && propsNames.has(object.name)
  }

  function readsFromProps(node: N): boolean {
    if (isPropsRead(node)) return true
    const kids = childrenMap.get(node)
    if (kids) for (let i = 0; i < kids.length; i++) {
      if (readsFromProps(kids[i]!)) return true
    }

    return false
  }

  /**
   * Does this subtree contain JSX?
   *
   * A prop-derived const is inlined at its use sites by SLICING THE ORIGINAL
   * SOURCE for its initializer. That is fine for a plain expression and wrong
   * for anything containing JSX: the sliced text is PRE-transform, so the JSX
   * inside is re-emitted verbatim and never lowered — and under the `_ssr`
   * compile-to-string path it lands inside a hole, where the raw text drifts
   * against the offsets the emit has already shifted. The observed shape was
   * two sibling `.map()` callbacks whose holes swapped expressions: an axis
   * label came out carrying the edge map's path literal, referencing a binding
   * (`p1`) that does not exist in that scope, so the page failed to render
   * with `ReferenceError: p1 is not defined`.
   *
   * Applied on EVERY path (#4300). On the DOM path the inlined copy is not
   * lowered either: `const el = <img alt={props.alt}/>` used as `{el}` became
   * `_mountSlot((<img alt={props.alt}/>), …)`, a plain `h()` that reads
   * `props.alt` once, while the const's own JSX compiles to the reactive
   * `alt={() => props.alt}`. And each read re-creates the element (and any
   * component in it, with its state). So the const keeps its one element,
   * whose own bindings are live. JSX anywhere counts, a function body
   * included: `const row = () => <b>{props.x}</b>` keeps `row`, whose JSX
   * compiles with its own accessor. Native mirrors this with
   * `contains_jsx_in_expr` (a full walk, like this one).
   */
  function containsJsx(node: N): boolean {
    if (node.type === 'JSXElement' || node.type === 'JSXFragment') return true
    const kids = childrenMap.get(node)
    if (kids) for (let i = 0; i < kids.length; i++) {
      if (containsJsx(kids[i]!)) return true
    }

    return false
  }

  /**
   * Would evaluating this initializer TWICE be observable — does it mint
   * state anywhere, not only at its root?
   *
   * Prop-derived inlining re-evaluates the initializer at every JSX use site.
   * `isStatefulCall` keeps a ROOT factory call (`const m = createModel(props.x)`)
   * out of it, but a factory one level down was still inlined:
   * `const count = props.shared ?? signal(0)` became `(props.shared ?? signal(0))`
   * at each use, so with no `shared` prop the click updated one fresh signal and
   * the text read another (the documented standalone `<Example>` counter never
   * updated). The rule is "anywhere in the expression": either side of
   * `??`/`||`/`&&`, ternary branches, call arguments and callees, object/array
   * and template literals, and the body of a function the evaluation can
   * invoke — one passed to a call or used as its callee
   * (`Array.from({ length: props.n }, () => signal(0))`, an IIFE). Stateful means a call `isStatefulCall` classifies (STATEFUL_CALLS
   * and the `useX`/`createX` convention, identifier or member callee) or a
   * `new` (each evaluation constructs a distinct object: `new Map()`,
   * `new AbortController()`, `new IntersectionObserver(…)`) other than a
   * value constructor (`isValueConstructor`: `Date`, `URL`, `RegExp`,
   * `Intl.*`, whose results are used as values — `new Date(props.ts)` stays
   * inlined and live), and so does a
   * class expression (a new constructor identity, static blocks run). A write in the
   * initializer (`=`, `+=`, `++`, `delete`) is observable the same way, and
   * `await` / `yield` cannot move into the synchronous accessor the use site
   * becomes, so those keep the const too.
   *
   * Two things stay inlinable, as before: a call to an unrecognised callee
   * (`cx(props.a)`, see `isFactoryConventionName`), and a function that is
   * only created, never invoked, by the evaluation — the initializer itself
   * (`const f = () => signal(props.x)`) or an object-literal method:
   * evaluating a function expression runs nothing, so inlining it is
   * equivalent to reading the const. Native mirrors this in
   * `init_mints_state` (`native/src/lib.rs`).
   */
  function initMintsState(init: N): boolean {
    // `invocable`: can evaluating the initializer run this node's function
    // body? Only as a call/`new` callee or argument (through parentheses and
    // type layers). A function anywhere else — the initializer itself, an
    // object-literal method, a `??` fallback — is only CREATED by evaluation.
    const visit = (node: N, invocable: boolean): boolean => {
      const t = node.type
      if (FUNCTION_NODE_TYPES.has(t)) {
        if (!invocable) return false
      } else if (mintsStateHere(node)) {
        return true
      }
      const kidsInvocable = TYPE_LAYERS.has(t) ? invocable : t === 'CallExpression'
      for (const kid of childrenMap.get(node) ?? []) {
        if (visit(kid, kidsInvocable)) return true
      }

      return false
    }

    return visit(init, false)
  }

  /** Does an expression use a variable made from the props? */
  function referencesPropDerived(node: N): boolean {
    if (propDerivedVars.size === 0) return false

    return freeNames(node, node.start as number, node.end as number).free.some((id) => propDerivedVars.has(id.node.name))
  }

  /**
   * Is this the props themselves, under another name? `props`, `mergeProps({ size: 's' }, props)`,
   * `splitProps(props, ['id'])` (`parts[0].id`). A call that reads a prop for an argument is put in
   * where its result is read, like every other const made from props: that read has to stay live too.
   */
  function holdsProps(init: N | null | undefined, callbackDepth: number): boolean {
    if (!init) return false
    if (isPropsObject(init)) return true
    const call = unwrapTypeLayers(init)
    if (call.type !== 'CallExpression' || call.callee?.type !== 'Identifier') return false
    if (call.callee.name !== 'mergeProps' && call.callee.name !== 'splitProps') return false

    return callbackDepth > 0 || !accessesProps(call)
  }

  /** Collect prop-derived variable info from a VariableDeclaration node.
   *  Called inline during the single-pass walk when we encounter a declaration. */
  function collectPropDerivedFromDecl(node: N, callbackDepth: number): void {
    if (node.type !== 'VariableDeclaration') return
    for (const decl of node.declarations ?? []) {
      // splitProps: const [own, rest] = splitProps(props, [...])
      if (decl.id?.type === 'ArrayPattern' && decl.init?.type === 'CallExpression') {
        const callee = decl.init.callee
        if (callee?.type === 'Identifier' && callee.name === 'splitProps') {
          for (const el of decl.id.elements ?? []) {
            if (el?.type === 'Identifier') registerPropsName(el.name)
          }
        }
      }
      if (node.kind === 'const' && decl.id?.type === 'Identifier' && holdsProps(decl.init, callbackDepth)) {
        registerPropsName(decl.id.name)
        continue
      }
      // Track element-valued bindings (every kind of declaration, any depth)
      // so a bare `{x}` child routes to _mountSlot instead of createTextNode.
      // Tight: only a DIRECT JSX element/fragment initializer (optionally
      // parenthesized) — conditionals/calls go the existing reactive/text
      // paths and must not be reclassified here.
      if (decl.id?.type === 'Identifier' && decl.init) {
        let initNode = decl.init
        while (initNode?.type === 'ParenthesizedExpression') initNode = initNode.expression
        if (initNode?.type === 'JSXElement' || initNode?.type === 'JSXFragment') {
          elementVars.add(decl.id.name)
        } else if (isJsxCollectionInit(initNode)) {
          // Array-of-JSX or map-of-JSX const — mount it (renders arrays)
          // instead of text-coercing the VNode[] to "[object Object]".
          elementVars.add(decl.id.name)
        }
      }
      // PZ-02: track JSX-returning function bindings (const-only — a `let`
      // can be reassigned to a non-JSX fn). See `jsxFnVars`.
      if (node.kind === 'const' && decl.id?.type === 'Identifier' && isJsxFnInit(decl.init)) {
        jsxFnVars.add(decl.id.name)
      }
      if (node.kind !== 'const') continue
      if (callbackDepth > 0) continue
      if (decl.id?.type === 'Identifier' && decl.init) {
        if (isStatefulCall(decl.init)) {
          // Track signal() declarations for auto-call in JSX
          if (isSignalCall(decl.init) && !isActiveSignal(decl.id.name)) {
            // Lexically scoped (see `propDerivedLog`): a FUNCTION-local signal
            // must not auto-call a same-named import / module const / free
            // reference in a sibling function (`s is not a function`).
            const hidden = shadowedSignals.delete(decl.id.name)
            signalVars.add(decl.id.name)
            propDerivedLog.push({ name: decl.id.name, prev: undefined, set: hidden ? 'shown' : 'signal' })
          }
          // Track createSelector() declarations for .subscribe auto-promotion
          // in className/attr bindings (see tryDirectSelectorTernary).
          if (isSelectorCall(decl.init) && !selectorVars.has(decl.id.name)) {
            selectorVars.add(decl.id.name)
            propDerivedLog.push({ name: decl.id.name, prev: undefined, set: 'selector' })
          }
          continue
        }
        // A JSX-bearing initializer is never inlinable, on any path — see
        // containsJsx. Its own JSX compiles with live bindings; an inlined
        // copy would be raw, un-lowered JSX re-created per read (#4300).
        if (containsJsx(decl.init)) continue
        // A factory call or `new` ANYWHERE in the initializer (not only at
        // its root, checked above): inlining would mint fresh state per use
        // site. The const keeps the value it captured at setup.
        if (initMintsState(decl.init)) continue
        // Direct prop read OR transitive (references another prop-derived var).
        // A function that reads the props itself reads them when it is called: it
        // stays one function, and no copy of it is put in where it is used.
        const isFunction = FUNCTION_NODE_TYPES.has(unwrapTypeLayers(decl.init).type)
        if (referencesPropDerived(decl.init) || (!isFunction && readsFromProps(decl.init))) {
          const isOnce = doesWork(decl.init) && isReadInRows(node, decl.id.name)
          aliasFreeNames.set(decl.init.start as number, isOnce ? new Set() : collectAliasFreeNames(decl.init))
          if (isOnce) computeOnce(decl)
          propDerivedLog.push({ name: decl.id.name, prev: propDerivedVars.get(decl.id.name) })
          constHandlerSources.set(decl.init.start as number, handlerSource(decl.init))
          propDerivedVars.set(decl.id.name, {
            start: decl.init.start as number,
            end: decl.init.end as number,
          })
          const isFnInit =
            decl.init.type === 'ArrowFunctionExpression' || decl.init.type === 'FunctionExpression'
          const wasFnInit = propDerivedFnInits.has(decl.id.name)
          if (isFnInit !== wasFnInit) {
            propDerivedLog.push({ name: decl.id.name, prev: undefined, set: 'fn', fnPrev: wasFnInit })
            if (isFnInit) propDerivedFnInits.add(decl.id.name)
            else propDerivedFnInits.delete(decl.id.name)
          }
        }
      }
    }
  }

  // ── A const that is computed once ─────────────────────────────────────────
  //
  // Put in where it is read, `const ranked = rank(props.items)` runs again at every read, and in a function that JSX calls
  // for each row that is once per row. Such a const is one `computed` of its component: `__const0 = _propConst(() => rank(…))`.
  // The const takes its value from it, and every read in JSX reads it. Mirrored by `compute_once` in Rust.

  /** What such a const is read by, by the start of its initializer. */
  const onceReads = new Map<number, string>()
  /** The components of the file that have props. */
  const componentFns = new Set<N>()
  /** By component: the names that its rows read, and where its first `await` stands. */
  const componentRows = new Map<N, { names: Set<string>; firstAwait: number }>()

  /** Is there more to it than reading: a call, a `new`, a tagged template? A signal, a prop that is a function and `String(…)` are read. */
  function doesWork(node: N): boolean {
    if (FUNCTION_NODE_TYPES.has(node.type)) return false
    if (node.type === 'NewExpression' || node.type === 'TaggedTemplateExpression' || node.type === 'ImportExpression') return true
    if (node.type === 'CallExpression') {
      const callee = unwrapTypeLayers(node.callee)
      const isRead =
        node.arguments.length === 0 &&
        (isPropsRead(callee.type === 'ChainExpression' ? callee.expression : callee) || bareSignalCallee(node) !== null)
      if (!isRead && !isPureCoercionCall(node)) return true
    }

    return (childrenMap.get(node) ?? []).some(doesWork)
  }

  function isReadInRows(declaration: N, name: string): boolean {
    let fn = findParent(declaration)
    while (fn && !FUNCTION_NODE_TYPES.has(fn.type)) fn = findParent(fn)
    if (!fn || !componentFns.has(fn) || fn.generator) return false
    let rows = componentRows.get(fn)
    if (rows === undefined) componentRows.set(fn, (rows = rowsOf(fn)))
    // What is computed behind an `await` has no owner that would end it.
    if (fn.async && (findParent(declaration) !== fn.body || declaration.start > rows.firstAwait)) return false

    return rows.names.has(name)
  }

  /**
   * The names that this component reads for JSX more than once per change: in a function that JSX calls, like a row callback, a
   * render prop or a helper that returns an element. A handler does not count, and `{() => …}` itself runs once.
   */
  function rowsOf(component: N): { names: Set<string>; firstAwait: number } {
    const names = new Set<string>()
    const shown = new Set<string>()
    const consts: N[] = []
    let firstAwait = Infinity
    const visit = (node: N, inJsx: boolean): void => {
      if (FUNCTION_NODE_TYPES.has(node.type)) return readsForJsx(node, inJsx, names)
      if (isHandlerAttribute(node)) return
      if (!inJsx && isElement(node)) readsForJsx(node, true, shown)
      if (node.type === 'VariableDeclaration' && node.kind === 'const') {
        consts.push(...node.declarations.filter((d: N) => d.id.type === 'Identifier' && d.init))
      }
      if (node.type === 'AwaitExpression' || node.await === true || node.kind === 'await using') firstAwait = Math.min(firstAwait, node.start)
      const value = node.type === 'JSXExpressionContainer' ? accessorOf(node.expression) : null
      forEachChildFast(value ?? node, (child) => visit(child, inJsx || node.type.startsWith('JSX')))
    }
    forEachChildFast(component, (child) => visit(child, false))
    // A const is put in where it is read, with what it is made from.
    for (const { id, init } of consts.toReversed()) {
      if (!names.has(id.name) && !shown.has(id.name)) continue
      const functions: N[] = []
      const find = (node: N): void => void (FUNCTION_NODE_TYPES.has(node.type) ? functions.push(node) : forEachChildFast(node, find))
      const accessor = accessorOf(init)
      if (accessor) forEachChildFast(accessor, find)
      else find(init)
      for (const { node } of freeNames(init, init.start, init.end).free) {
        (names.has(id.name) || functions.some(contains(node)) ? names : shown).add(node.name)
      }
    }

    return { names, firstAwait }
  }

  /** Adds the names that `root` reads in its elements (or all of it, `inJsx`) and in no handler. */
  function readsForJsx(root: N, inJsx: boolean, names: Set<string>): void {
    const elements: N[] = inJsx ? [root] : []
    const handlers: N[] = []
    const visit = (node: N, inElement: boolean): void => {
      if (isElement(node) && !inElement) elements.push(node)
      if (isHandlerAttribute(node)) handlers.push(node)
      else forEachChildFast(node, (child) => visit(child, inElement || isElement(node)))
    }
    visit(root, inJsx)
    for (const { node } of freeNames(root, root.start as number, root.end as number).free) {
      if (elements.some(contains(node)) && !handlers.some(contains(node))) names.add(node.name)
    }
  }

  const contains = (inner: N) => (node: N): boolean => inner.start >= node.start && inner.end <= node.end
  const isElement = (node: N): boolean => node.type === 'JSXElement' || node.type === 'JSXFragment'
  const isHandlerAttribute = (node: N): boolean => node.type === 'JSXAttribute' && EVENT_RE.test(node.name.name)

  /** The function `() => …` that `node` is, if it is one without parameters. */
  function accessorOf(node: N): N | null {
    const value = unwrapTypeLayers(node)

    return FUNCTION_NODE_TYPES.has(value.type) && value.params.length === 0 ? value : null
  }

  /** `ranked = rank(props.items)` becomes `__const0 = _propConst(() => (rank(props.items))), ranked = __const0()`. */
  function computeOnce(decl: N): void {
    const { start, end } = decl.init as { start: number; end: number }
    const name = `__const${onceReads.size}`
    const text = resolveIdentifiersInText(code.slice(start, end), start, decl)
    onceReads.set(start, `${name}()`)
    replacements.push({ start: decl.start as number, end: decl.start as number, text: `${name} = _propConst(() => (${text})), ` })
    replacements.push({ start, end, text: `${name}()` })
  }

  /**
   * A component by what stands around it: `export default (props) => …`,
   * `const Card = ((props) => …) as ComponentFn`, and inside a call `defineComponent((props) => …)`,
   * `const Row = memo((props) => …)`, `export default wrap(function (props) {…})`. In a call
   * it is the first argument, and what the calls around it give is a component: the
   * call is `defineComponent`, or the result gets a capitalized name or is the
   * default export. A function that `map()` and the like call with an item is none.
   * Mirrored by `ComponentsByPlace` in Rust.
   */
  function isComponentByPlace(fn: N): boolean {
    let node = fn
    let parent = findParent(node)
    while (parent) {
      if (parent.type === 'CallExpression' && parent.arguments?.[0] === node) {
        const callee = unwrapTypeLayers(parent.callee)
        if (callee.type === 'Identifier' && callee.name === 'defineComponent') return true
        if (callee.type === 'MemberExpression' && !callee.computed && ITEM_METHODS.has(callee.property.name)) return false
      } else if (!TYPE_LAYERS.has(parent.type)) {
        break
      }
      node = parent
      parent = findParent(node)
    }

    return !!parent && (parent.type === 'ExportDefaultDeclaration' || isNamedComponent(node, parent))
  }

  /** `const Card = <node>`. */
  function isNamedComponent(node: N, parent: N): boolean {
    return (
      parent.type === 'VariableDeclarator' &&
      parent.init === node &&
      parent.id?.type === 'Identifier' &&
      isCapitalized(parent.id.name)
    )
  }

  /** `function Card(…)` / `const Card = (…) => …` / `const Card = function (…) {…}`. */
  function isCapitalizedComponent(node: N, parent: N | undefined): boolean {
    if (node.type === 'FunctionDeclaration') return !!node.id && isCapitalized(node.id.name)

    return !!parent && isNamedComponent(node, parent)
  }

  /** `_pp(props, "k")` for an exact pass-through, `_pk(…) ? e : _rp(() => e)` for a foldable expression. */
  function foldPropEmit(expr: N, inner: string): string | null {
    if (foldPropsNames.size === 0) return null
    const reads: string[] = []
    const seen = new Set<string>()
    const memberKey = (n: N): string | null =>
      n.type === 'MemberExpression' &&
      !n.computed &&
      !n.optional &&
      n.object?.type === 'Identifier' &&
      foldPropsNames.has(n.object.name) &&
      n.property?.type === 'Identifier'
        ? `${n.object.name}, "${n.property.name}"`
        : null
    const top = unwrapTypeLayers(expr)
    const pass = memberKey(top)
    if (pass !== null) {
      needsPpImport = true
      return `_pp(${pass})`
    }
    const ok = (n0: N): boolean => {
      const n = unwrapTypeLayers(n0)
      switch (n.type) {
        case 'Literal':
          return (
            n.regex === undefined &&
            n.bigint === undefined &&
            (n.value === null || typeof n.value === 'string' || typeof n.value === 'number' || typeof n.value === 'boolean')
          )
        case 'MemberExpression': {
          const k = memberKey(n)
          if (k === null) return false
          if (!seen.has(k)) {
            seen.add(k)
            reads.push(k)
          }

          return true
        }
        case 'TemplateLiteral':
          return (n.expressions ?? []).every(ok)
        case 'UnaryExpression':
          return n.operator !== 'delete' && ok(n.argument)
        case 'BinaryExpression':
          return n.operator !== 'in' && n.operator !== 'instanceof' && ok(n.left) && ok(n.right)
        case 'LogicalExpression':
          return ok(n.left) && ok(n.right)
        case 'ConditionalExpression':
          return ok(n.test) && ok(n.consequent) && ok(n.alternate)
        default:
          return false
      }
    }
    if (!ok(top) || reads.length === 0) return null
    needsPkImport = true
    needsRpImport = true

    return `${reads.map((r) => `_pk(${r})`).join(' && ')} ? (${inner}) : _rp(() => ${inner})`
  }

  /** A function given to a call, `items.map((item) => …)`, that is not a component written there. */
  function isCallbackArg(node: N, parent: N | undefined): boolean {
    return parent?.type === 'CallExpression' && (parent.arguments ?? []).includes(node) && !isComponentByPlace(node)
  }

  /** Detect component functions and register their first param as a props name.
   *  Called inline during the walk when entering a function. */
  /** Is `prop` a property of an object literal that is a JSX spread argument? */
  function isSpreadObjectProperty(prop: N): boolean {
    const obj = findParent(prop)

    return obj?.type === 'ObjectExpression' && findParent(obj)?.type === 'JSXSpreadAttribute'
  }

  function maybeRegisterComponentProps(node: N): void {
    if (
      (node.type === 'FunctionDeclaration' ||
        node.type === 'ArrowFunctionExpression' ||
        node.type === 'FunctionExpression') &&
      (node.params?.length ?? 0) > 0
    ) {
      const parent = findParent(node)
      // Skip callback functions (arguments to calls like .map, .filter)
      if (isCallbackArg(node, parent)) return
      // Skip JSX-child render callbacks (`<For>{(row) => <tr>…}</For>`,
      // `<Show>{() => …}</Show>`, `<Index>`, `<Switch>`). The parameter is a
      // runtime ITEM the framework passes in — NOT reactive component props.
      // Registering it as props makes bare property reads (`row.id`) look
      // reactive, so `{String(row.id)}` gets a wasteful per-row `_bind()`
      // renderEffect instead of a static `textContent` assignment. Signal
      // reads (`row.label()`, `() => row.x`) stay reactive via their own
      // paths. The same holds for a function that IS an attribute value
      // (`children={(item) => …}`, `render={(row) => …}`, `component={(p) =>
      // …}`) or a property value of a spread object: the receiving component
      // calls it, so its parameter is whatever that component passes, and the
      // attribute spelling must compile like the child spelling (#4797).
      // Parentheses and type layers around it change nothing.
      let value = node
      let place = parent
      while (place && TYPE_LAYERS.has(place.type)) {
        value = place
        place = findParent(place)
      }
      if (place && place.type === 'JSXExpressionContainer') {
        const grandparent = findParent(place)
        if (
          grandparent &&
          (grandparent.type === 'JSXElement' ||
            grandparent.type === 'JSXFragment' ||
            grandparent.type === 'JSXAttribute')
        )
          return
      }
      if (place && place.type === 'Property' && place.value === value && isSpreadObjectProperty(place)) return
      // A defaulted props param (`function C(props = {})`) is an
      // AssignmentPattern in ESTree; the identifier is its `.left`. The Rust
      // backend (oxc) keeps the BindingIdentifier and an initializer, so the
      // two backends agree only if both unwrap here.
      const rawFirstParam = node.params[0]
      const firstParam =
        rawFirstParam?.type === 'AssignmentPattern' ? rawFirstParam.left : rawFirstParam
      if (firstParam?.type === 'Identifier') {
        let hasJSX = false
        function checkJSX(n: N): void {
          if (hasJSX) return
          if (n.type === 'JSXElement' || n.type === 'JSXFragment') {
            hasJSX = true
            return
          }
          forEachChildFast(n, checkJSX)
        }
        forEachChildFast(node, checkJSX)
        if (hasJSX) {
          registerPropsName(firstParam.name)
          if (isCapitalizedComponent(node, parent) || isComponentByPlace(node)) componentFns.add(node)
          if (isCapitalizedComponent(node, parent) && countBindingsAndWrites(node, firstParam.name, forEachChildFast) === 1)
            registerFoldPropsName(firstParam.name)
        }
      }
    }
  }

  // ── String-based transitive resolution ─────────────────────────────────────
  const resolvedCache = new Map<number, string>()
  const resolving = new Set<string>()
  const warnedCycles = new Set<string>()

  function resolveVarToString(varName: string, sourceNode?: N): string {
    // Cache by the entry's init span, NOT the name: two lexically distinct
    // prop-derived consts can share a name (sibling components / blocks).
    const cacheKey = propDerivedVars.get(varName)!.start
    const once = onceReads.get(cacheKey)
    if (once !== undefined) return once
    if (resolvedCache.has(cacheKey)) return resolvedCache.get(cacheKey)!
    if (resolving.has(varName)) {
      const cycleKey = [...resolving, varName].sort().join(',')
      if (!warnedCycles.has(cycleKey)) {
        warnedCycles.add(cycleKey)
        const chain = [...resolving, varName].join(' → ')
        warn(
          sourceNode ?? program,
          `[Pyreon] Circular prop-derived const reference: ${chain}. ` +
            `The cyclic identifier \`${varName}\` will use its captured value ` +
            `instead of being reactively inlined. Break the cycle by reading ` +
            `from \`props.*\` directly or restructuring the derivation chain.`,
          'circular-prop-derived',
        )
      }

      return varName
    }
    resolving.add(varName)
    const span = propDerivedVars.get(varName)!
    const rawText = code.slice(span.start, span.end)
    const resolved = resolveIdentifiersInText(rawText, span.start, sourceNode)
    resolving.delete(varName)
    resolvedCache.set(cacheKey, resolved)

    return resolved
  }

  // ── ASI hazard: an inlined name at the START of a statement ──────────────
  //
  // Inlining replaces a prop-derived name with `(<its initializer>)`. In a
  // function body written WITHOUT semicolons, a statement that begins with such a
  // name now begins with `(`, and ASI does not insert a `;` before a `(`: the
  // previous line absorbs it (`start.set(x)\n(() => {…})()` parses as
  // `start.set(x)(() => {…})()` — a runtime TypeError — and `++counter\n(props.x)`
  // as a call of `counter`, a parse error). Valid source, run un-compiled, was fine.
  //
  // So a statement start needs a leading `;` exactly when (a) it is an expression
  // statement in a statement LIST (a body, a case, the program), (b) it has a
  // preceding sibling, and (c) that sibling does not already end a statement
  // (`;` or a closing block). A sole-child position (`if (c) api.x()`) is never
  // affected — its previous token is `)`/`else`/`do`, which cannot join — and a
  // `;` there would end the `if` with an empty statement, so it is not added.
  // Checked against the SOURCE node's end character, so semicolon-style code is
  // byte-identical to before.
  function endsWithBlock(st: N | null | undefined): boolean {
    if (!st) return false
    switch (st.type) {
      case 'BlockStatement':
      case 'FunctionDeclaration':
      case 'ClassDeclaration':
      case 'TryStatement':
      case 'SwitchStatement':
        return true
      case 'IfStatement':
        return endsWithBlock(st.alternate ?? st.consequent)
      case 'ForStatement':
      case 'ForInStatement':
      case 'ForOfStatement':
      case 'WhileStatement':
      case 'LabeledStatement':
      case 'WithStatement':
        return endsWithBlock(st.body)
      default:
        return false
    }
  }

  let asiHazardStarts: Set<number> | null = null
  /** Does the expression statement starting at `start` need a leading `;` once its first token is parenthesized? */
  function needsLeadingSemicolon(start: number): boolean {
    if (asiHazardStarts === null) {
      const found = new Set<number>()
      const visit = (node: N): void => {
        const list: N[] | null =
          node.type === 'Program' ||
          node.type === 'BlockStatement' ||
          node.type === 'StaticBlock' ||
          node.type === 'TSModuleBlock'
            ? node.body
            : node.type === 'SwitchCase'
              ? node.consequent
              : null
        if (Array.isArray(list)) {
          for (let i = 1; i < list.length; i++) {
            const st = list[i] as N
            const prev = list[i - 1] as N
            if (
              st.type === 'ExpressionStatement' &&
              !endsWithBlock(prev) &&
              code.charCodeAt((prev.end as number) - 1) !== 59 /* ; */
            ) {
              found.add(st.start as number)
            }
          }
        }
        forEachChildFast(node, visit)
      }
      visit(program)
      asiHazardStarts = found
    }

    return asiHazardStarts.has(start)
  }

  /**
   * The inlining edits for every prop-derived reference in `[baseOffset,
   * endOffset)` — scope-aware (a same-named inner binding is never inlined),
   * each in ORIGINAL source positions. `resolveIdentifiersInText` splices them
   * into a sliced expression; `inlineUnsliced` pushes the ones outside nested
   * JSX as replacements of a walked expression.
   */
  function propDerivedEdits(
    baseOffset: number,
    endOffset: number,
    sourceNode?: N,
  ): { start: number; end: number; text: string }[] {
    if (propDerivedVars.size === 0) return []
    const { free, bound } = freeNames(program, baseOffset, endOffset)
    const edits: { start: number; end: number; text: string }[] = []
    for (const { node, written } of free) {
      const alias = propDerivedVars.get(node.name)
      // Hygiene (see `aliasFreeNames`): an alias whose inlined text mentions a
      // name bound anywhere inside this span is not inlined here. Coarser than
      // per-scope on purpose — the native backend applies the identical rule.
      if (!alias || written || aliasCapturedBy(alias, bound)) continue
      const value = `(${resolveVarToString(node.name, sourceNode)})`
      const start = node.start as number
      const parent = findParent(node)
      // `{ color }` is key and value in one: `{ color: (props.color) }`.
      const prefix =
        parent?.type === 'Property' && parent.shorthand ? `${node.name}: ` : needsLeadingSemicolon(start) ? ';' : ''
      edits.push({ start, end: node.end as number, text: prefix + value })
    }

    return edits
  }

  function resolveIdentifiersInText(
    text: string,
    baseOffset: number,
    sourceNode?: N,
    signalIdents: { start: number; end: number }[] = [],
  ): string {
    const endOffset = baseOffset + text.length
    const edits = propDerivedEdits(baseOffset, endOffset, sourceNode)
    if (edits.length === 0 && signalIdents.length === 0) return text

    // Both rewrites use ORIGINAL AST positions. Applying signal edits after
    // prop expansion loses the expansion and can slice past the expression.
    for (const id of signalIdents) {
      const [before, after] = signalEdit(id.start, id.end)
      edits.push({ start: id.start, end: id.end, text: `${before}${code.slice(id.start, id.end)}${after}` })
    }
    edits.sort((a, b) => a.start - b.start)
    const parts: string[] = []
    let lastPos = baseOffset
    for (const edit of edits) {
      parts.push(code.slice(lastPos, edit.start), edit.text)
      lastPos = edit.end
    }
    parts.push(code.slice(lastPos, endOffset))

    return parts.join('')
  }

  // ── Analysis helpers with memoization (Phase 3) ────────────────────────────
  // Cache results keyed by NODE IDENTITY. A start offset is not unique: a
  // conditional and its test, a member and its object, a call and its callee
  // all start at the same offset, so a start-keyed cache handed a child its
  // parent's verdict (review of #5041: `sig.set && <X/>` read `sig.set` as
  // dynamic). Mirrors `is_dynamic_cache` (keyed by node address) in lib.rs.
  const _isDynamicCache = new WeakMap<object, boolean>()

  const _suspensionCache = new WeakMap<object, boolean>()

  /**
   * Does evaluating this expression SUSPEND the function it sits in — an
   * `await` or `yield` at the expression's own function level? Nested function
   * bodies are skipped (`async () => await x` suspends only itself); JSX is
   * walked, since its attribute values and children evaluate where it does.
   *
   * Such an expression is a VALUE, evaluated once when the enclosing (async or
   * generator) function runs: it cannot move into any accessor the compiler
   * builds (`_rp(() => …)`, `() => …` children and attributes, `_tpl` bind
   * callbacks, `_fuse`, `_ssrDeferred`), because a non-async arrow cannot hold
   * an `await` and re-running it would repeat the side effect. `isDynamic` says
   * "not reactive" for it, and the template / text-fusion / SSR-template /
   * `_liveSpread` paths bail on it (#5006). Signal reads inside it are read once. Mirrors
   * `contains_suspension` in native/src/lib.rs.
   */
  function containsSuspension(node: N): boolean {
    const t = node.type
    if (FUNCTION_NODE_TYPES.has(t)) return false
    if (t === 'AwaitExpression' || t === 'YieldExpression') return true
    const cached = _suspensionCache.get(node)
    if (cached !== undefined) return cached
    let found = false
    forEachChildFast(node, (child) => {
      if (!found && containsSuspension(child)) found = true
    })
    _suspensionCache.set(node, found)

    return found
  }

  /**
   * `containsSuspension` over a JSX element's attributes and children. A
   * template ROOT's `key` is skipped: it is emitted verbatim as `_tpl`'s fourth
   * argument, evaluated at the call site, outside the bind callback.
   */
  function elementContainsSuspension(el: N, isRoot: boolean): boolean {
    for (const attr of jsxAttrs(el)) {
      if (isRoot && attr.type === 'JSXAttribute' && jsxAttrName(attr) === 'key') continue
      if (containsSuspension(attr)) return true
    }
    for (const child of jsxChildren(el)) {
      if (containsSuspension(child)) return true
    }

    return false
  }

  /** Fused isDynamic: checks both containsCall and accessesProps in one traversal. */
  function isDynamic(node: N): boolean {
    // An `await`/`yield` expression is a value evaluated once, never wrapped
    // (see `containsSuspension`). Checked before the cache.
    if (containsSuspension(node)) return false
    const cached = _isDynamicCache.get(node)
    if (cached !== undefined) return cached
    const result = _isDynamicImpl(node)
    _isDynamicCache.set(node, result)

    return result
  }

  let builtInCalls: BuiltInCalls | null = null

  /**
   * `trail.join('/')` on an array of the file, in an attribute or a child of a DOM
   * element: a plain value (see `built-in-calls.ts`). A prop or a child of a
   * component stays an accessor, which the component may read later. On the server a call is
   * read when the page is rendered, so one that is read earlier would miss what a function
   * in front of it changes: `{add()} {names.join()}`.
   */
  function isPlainMethodCall(node: N): boolean {
    let p = findParent(node)
    while (p && p.type !== 'JSXExpressionContainer') {
      if (FUNCTION_NODE_TYPES.has(p.type) || p.type === 'JSXSpreadAttribute') return false
      p = findParent(p)
    }
    let holder = p && findParent(p)
    if (holder?.type === 'JSXAttribute') holder = findParent(findParent(holder)!)
    const name = holder?.type === 'JSXElement' ? holder.openingElement.name : null
    if (name?.type !== 'JSXIdentifier' || isComponentTag(name.name)) return false

    if (!(builtInCalls ??= new BuiltInCalls(program, forEachChildFast)).has(node)) return false

    return !ssr || !variables().isChangedElsewhere(node)
  }

  /** A call that makes no binding, whatever is around it. */
  function isPlainCall(node: N): boolean {
    return isGlobalPureStaticCall(node) || (isPureCoercionCall(node) && globalIntact(node.callee.name)) || isPlainMethodCall(node)
  }

  /** Is there a call in `n` that was a live one in 0.59, `title={names.join()}`? */
  function callsPlainMethod(n: N): boolean {
    return (n.type === 'CallExpression' && isPlainMethodCall(n)) || parts(n, forEachChildFast).some(callsPlainMethod)
  }

  function _isDynamicImpl(node: N): boolean {
    // An update (`x++`) is always dynamic, and a class expression runs user
    // code where it is written (static blocks, initializers, computed keys):
    // mirrors `is_dynamic` in lib.rs, so both backends wrap the same values.
    if (node.type === 'UpdateExpression' || node.type === 'ClassExpression') return true
    // Call expression (non-pure)
    if (node.type === 'CallExpression') {
      if (isGlobalPureStaticCall(node)) {
        // Pure static (all args are literals) — entire call is static, no recurse needed.
      } else if (isPureCoercionCall(node) && globalIntact(node.callee.name)) {
        // Pure coercion (String/Number/Boolean as global — `globalIntact`
        // proves the file never rebinds the name, #5217) — the FUNCTION is
        // referentially transparent. Whether the CALL is dynamic depends on
        // its arguments. Fall through to the recurse-into-children logic:
        //   String(row.id)        → arg is a captured ref → not dynamic
        //   String(count())       → arg contains a signal call → dynamic
        //   String(props.x)       → arg accesses props → dynamic
        // No early `return true` here.
      } else if (!isPlainMethodCall(node)) {
        return true
      }
    }
    if (node.type === 'TaggedTemplateExpression') return true
    // Props access
    if (isPropsRead(node)) return true
    // Prop-derived variable reference
    if (node.type === 'Identifier' && propDerivedVars.has(node.name) && !isNamePosition(node, findParent(node))) return true
    // Signal variable reference — treated as dynamic (will be auto-called)
    if (isSignalRead(node)) {
      const parent = findParent(node)
      if (isNamePosition(node, parent)) {
        // `{ source: 1 }`, `o.source` — a name, not a read
      } else if (parent && parent.type === 'CallExpression' && parent.callee === node) {
        // Already being called: signal() — don't double-flag
      } else if (isSignalMethodRef(node)) {
        // `sig.set` by reference — a stable function, not a reactive read
      } else {
        return true
      }
    }
    // Don't recurse into nested functions
    if (node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression') return false
    // Recurse into children
    let found = false
    forEachChildFast(node, (child) => {
      if (found) return
      if (isDynamic(child)) found = true
    })

    return found
  }

  /**
   * Does the text of this expression need `resolveIdentifiersInText`? Asked of
   * all of it, nested functions included: a const made from props is put in
   * wherever it is read, also inside `items.filter((item) => item.tag === tag)`.
   */
  function accessesProps(node: N): boolean {
    return readsFromProps(node) || referencesPropDerived(node)
  }

  function shouldWrap(node: N): boolean {
    if (node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression') return false
    if (isStatic(node)) return false
    if (node.type === 'CallExpression' && isGlobalPureStaticCall(node)) return false

    return isDynamic(node)
  }

  /**
   * Is the DEPENDENCY SET of this expression provably the same on every run?
   * (#3782) The combined template `_bind` is the FIXED-dependency path: it
   * tracks only on its FIRST run, so any read that run did not reach — behind
   * a short-circuit (`a() && b()`, `?:`, `??`, `?.`), inside a user function
   * that reads conditionally, or through a props getter whose own body does —
   * never subscribes, and the DOM goes stale. Only expressions that pass this
   * check may use `_bind`; the rest take `renderEffect` (verify-mode dep
   * re-collection). Conservative by construction: a false "no" costs a
   * verify-mode re-run, a false "yes" ships a stale UI.
   *
   * Stable = every tracked read is UNCONDITIONAL (`cond` = we are inside a
   * branch that may be skipped) and its source is a known signal/computed
   * call (one dep that never changes). Unknown calls (`fn()`, `obj.m()`),
   * props reads / prop-derived consts (getter bodies are opaque) and tagged
   * templates are never provable. A ternary/logical arm containing NO tracked
   * read (`a() ? 'x' : 'y'`) is still stable. Mirrors `has_fixed_deps` in
   * native/src/lib.rs — keep byte-identical in verdict.
   */
  function hasFixedDeps(node: N, cond: boolean): boolean {
    switch (node.type) {
      case 'ArrowFunctionExpression':
      case 'FunctionExpression':
        // Not evaluated here — a callee/IIFE is rejected at the CallExpression.
        return true
      case 'TaggedTemplateExpression':
      case 'AwaitExpression':
      case 'YieldExpression':
      case 'NewExpression':
        return false
      case 'CallExpression': {
        const callee = node.callee
        const args: N[] = node.arguments ?? []
        if (callee?.type === 'Identifier' && isActiveSignal(callee.name) && args.length === 0) {
          return !cond
        }
        if (isGlobalPureStaticCall(node)) return true
        if (isPureCoercionCall(node) && globalIntact(callee.name)) return args.every((a) => hasFixedDeps(a, cond))

        return false
      }
      case 'Identifier': {
        if (!isDynamic(node)) return true
        // A bare known signal is auto-called (one stable dep); a prop-derived
        // const is an opaque getter chain.
        if (isSignalRead(node) && !propDerivedVars.has(node.name)) return !cond
        return false
      }
      case 'MemberExpression': {
        if (isPropsRead(node)) return false
        if (!hasFixedDeps(node.object, cond)) return false
        // `x?.[k()]` evaluates the key only when `x` is non-nullish.
        return node.computed ? hasFixedDeps(node.property, cond || node.optional === true) : true
      }
      case 'ConditionalExpression':
        return (
          hasFixedDeps(node.test, cond) &&
          hasFixedDeps(node.consequent, true) &&
          hasFixedDeps(node.alternate, true)
        )
      case 'LogicalExpression':
        return hasFixedDeps(node.left, cond) && hasFixedDeps(node.right, true)
      case 'Property':
        // `{ k: v }` — a computed key is evaluated; a plain key is a name.
        return (!node.computed || hasFixedDeps(node.key, cond)) && hasFixedDeps(node.value, cond)
      case 'Literal':
      case 'ThisExpression':
      case 'TemplateElement':
        return true
      case 'ParenthesizedExpression':
      case 'ChainExpression':
      case 'TSAsExpression':
      case 'TSSatisfiesExpression':
      case 'TSNonNullExpression':
      case 'TSTypeAssertion':
        return hasFixedDeps(node.expression, cond)
      case 'UnaryExpression':
        return hasFixedDeps(node.argument, cond)
      case 'SpreadElement':
        return hasFixedDeps(node.argument, cond)
      case 'BinaryExpression':
        return hasFixedDeps(node.left, cond) && hasFixedDeps(node.right, cond)
      case 'SequenceExpression':
        return (node.expressions ?? []).every((e: N) => hasFixedDeps(e, cond))
      case 'TemplateLiteral':
        return (node.expressions ?? []).every((e: N) => hasFixedDeps(e, cond))
      case 'ArrayExpression':
        return (node.elements ?? []).every((e: N | null) => e === null || hasFixedDeps(e, cond))
      case 'ObjectExpression':
        return (node.properties ?? []).every((e: N) => hasFixedDeps(e, cond))
      default:
        // Assignments, updates, classes, JSX, anything unlisted: not provable.
        return false
    }
  }

  /** Entry point: classify the attr value the way `unwrapAccessor` slices it. */
  function attrHasFixedDeps(exprNode: N): boolean {
    const value = accessorValue(exprNode)
    if (value) return hasFixedDeps(value, false)
    if (exprNode.type === 'ArrowFunctionExpression' || exprNode.type === 'FunctionExpression') {
      return false // emitted as an IIFE — an opaque call
    }

    return hasFixedDeps(exprNode, false)
  }

  // ── Single unified walk (Phase 2) ─────────────────────────────────────────
  // Merges the old 3-pass architecture (scanForPropDerivedVars + transitive
  // resolution + JSX walk) into one top-down traversal. Works because `const`
  // declarations have a temporal dead zone — they're always before their use.
  let _callbackDepth = 0

  /**
   * Lexical scope entry for the prop-derived registry. Any binding this node
   * introduces for its subtree (params, block-level declarations, catch param,
   * for-head declarations) HIDES a same-named alias for the duration — the
   * single rule that makes a shadowing local, a sibling component's local and
   * a module/imported name all resolve to themselves. Un-done by the caller
   * via `propDerivedLog` on exit. Returns whether the node is a scope boundary.
   */
  function scopeBindingNames(node: N, withVars = true, isIgnored?: (decl: N) => boolean): string[] | null {
    if (!SCOPES.has(node.type)) return null
    const names: string[] = []
    const declNames = (d: N): void => {
      for (const decl of d.declarations ?? []) if (!isIgnored?.(decl)) collectPatternNames(decl.id, names)
    }
    const stmtNames = (stmts: N[] | undefined): void => {
      for (const st of stmts ?? []) {
        if (st.type === 'VariableDeclaration') declNames(st)
        else if (NAMED_DECLARATIONS.has(st.type)) collectPatternNames(st.id, names)
      }
    }
    switch (node.type) {
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
      case 'TSDeclareFunction':
      case 'TSEmptyBodyFunctionExpression':
        collectPatternNames(node.id, names)
        for (const p of node.params ?? []) collectPatternNames(p, names)
        break
      case 'ClassDeclaration':
      case 'ClassExpression':
        collectPatternNames(node.id, names)
        break
      case 'CatchClause':
        collectPatternNames(node.param, names)
        break
      case 'StaticBlock':
      case 'BlockStatement':
        // A `var` belongs to the whole body, however deep it stands.
        if (withVars && hasVars && (node.type === 'StaticBlock' || FUNCTION_NODE_TYPES.has(findParent(node)?.type)))
          collectHoistedVarNames(node, names)
        stmtNames(node.body)
        break
      // A `namespace` / `module` body is a lexical scope: a `const s =
      // signal()` declared in it is not in scope after it (Rust: the
      // `visit_ts_module_block` override).
      case 'TSModuleBlock':
        stmtNames(node.body)
        break
      case 'SwitchStatement':
        for (const c of node.cases ?? []) stmtNames(c.consequent)
        break
      // `enum E { a = 1, b = a }`: a member is a name for the members after it.
      case 'TSEnumBody':
        for (const { id } of node.members ?? []) names.push(id.name ?? id.value ?? id.quasis[0].value.cooked)
        break
      case 'ForStatement':
        if (node.init?.type === 'VariableDeclaration') declNames(node.init)
        break
      case 'ForInStatement':
      case 'ForOfStatement':
        if (node.left?.type === 'VariableDeclaration') declNames(node.left)
        break
    }

    return names
  }

  /** The part of `node` that is read outside of the scope it opens: the value that a `switch` compares. */
  function outsideOwnScope(node: N): N | null {
    return node.type === 'SwitchStatement' ? node.discriminant : null
  }

  /**
   * The variables that the code in `[start, end)` under `root` uses and that no
   * scope inside of it binds, and every name those scopes bind (`bound`). A name
   * that is `written` (`x = 1`, `x++`, `[x] = list`, `for (x of list)`) is in the
   * list too. What a scope binds is `scopeBindingNames`; mirrored by `free_names`
   * in Rust.
   */
  function freeNames(root: N, start: number, end: number): { free: { node: N; written: boolean }[]; bound: Set<string> } {
    const free: { node: N; written: boolean }[] = []
    const bound = new Set<string>()
    const shadowed = new Set<string>()
    const targets = new Set<N>()
    const addTarget = (id: N): void => void targets.add(id)
    const visit = (node: N): void => {
      if ((node.start as number) >= end || (node.end as number) <= start) return
      // A scope around the code is the registry's matter (`enterPropDerivedScope`).
      const inside = (node.start as number) >= start && (node.end as number) <= end
      if (inside && SIGNATURES.has(node.type)) return
      if (inside && node.type === 'Identifier' && !shadowed.has(node.name) && !isNamePosition(node, findParent(node)))
        free.push({ node, written: targets.has(node) })
      eachWriteTarget(node, addTarget)
      const outside = outsideOwnScope(node)
      if (outside) visit(outside)
      const names = inside ? scopeBindingNames(node)?.filter((name) => !shadowed.has(name)) : undefined
      if (names) {
        for (const name of names) {
          bound.add(name)
          shadowed.add(name)
        }
      }
      forEachChildFast(node, outside ? (child) => child !== outside && visit(child) : visit)
      if (names) for (const name of names) shadowed.delete(name)
    }
    visit(root)

    return { free, bound }
  }

  function enterPropDerivedScope(node: N): boolean {
    const names = scopeBindingNames(node, propDerivedVars.size > 0 || signalVars.size > 0)
    if (names === null) return false
    if (names.some(isActiveSignal)) {
      for (const name of scopeBoundSignals(node)) {
        if (!isActiveSignal(name)) continue
        shadowedSignals.add(name)
        propDerivedLog.push({ name, prev: undefined, set: 'hidden' })
      }
    }
    for (const name of names) {
      const prev = propDerivedVars.get(name)
      if (prev) {
        propDerivedLog.push({ name, prev })
        propDerivedVars.delete(name)
      }
    }
    // Hygiene: an alias whose inlined text mentions a name this scope re-binds
    // would be captured by that binding here — hide it for the scope too.
    if (names.length > 0 && propDerivedVars.size > 0) {
      for (const [name, prev] of [...propDerivedVars]) {
        if (aliasCapturedBy(prev, names)) {
          propDerivedLog.push({ name, prev })
          propDerivedVars.delete(name)
        }
      }
    }

    return true
  }

  /** Undo every registry change logged since `mark` (see `propDerivedLog`). */
  function leavePropDerivedScope(mark: number): void {
    while (propDerivedLog.length > mark) {
      const e = propDerivedLog.pop()!
      if (e.set === 'props') propsNames.delete(e.name)
      else if (e.set === 'fold') foldPropsNames.delete(e.name)
      else if (e.set === 'signal') signalVars.delete(e.name)
      else if (e.set === 'hidden') shadowedSignals.delete(e.name)
      else if (e.set === 'shown') shadowedSignals.add(e.name)
      else if (e.set === 'selector') selectorVars.delete(e.name)
      else if (e.set === 'fn') {
        if (e.fnPrev) propDerivedFnInits.add(e.name)
        else propDerivedFnInits.delete(e.name)
      } else if (e.prev) propDerivedVars.set(e.name, e.prev)
      else propDerivedVars.delete(e.name)
    }
  }

  /**
   * Run `fn` with a callback's parameters in scope, as `walkNode` has them on
   * entering the function: a parameter shadows a signal of its name (no
   * auto-call) and hides a prop-derived alias it re-binds (no inlining). For
   * the `_ssr` item builders, which slice the callback body's holes without
   * walking the callback itself. Mirrored by `in_callback_scope` in Rust.
   */
  function inCallbackScope<T>(cb: N, fn: () => T): T {
    const mark = propDerivedLog.length
    enterPropDerivedScope(cb)
    if (cb.body.type === 'BlockStatement') enterPropDerivedScope(cb.body)
    try {
      return fn()
    } finally {
      leavePropDerivedScope(mark)
    }
  }

  function walkNode(node: N): void {
    // ── Component function detection (was pass 1) ──
    const isFunction =
      node.type === 'FunctionDeclaration' ||
      node.type === 'ArrowFunctionExpression' ||
      node.type === 'FunctionExpression'
    let scopeJsxFnShadows: string[] | null = null
    // Callback depth to restore on leaving a component nested in a callback.
    let outerCallbackDepth = -1
    let isCallback = false
    const outside = outsideOwnScope(node)
    if (outside) walkNode(outside)
    // Block-scope frame for the prop-derived registry (see `propDerivedLog`).
    // A `const` is scoped to its enclosing block / for-head / switch body.
    const propDerivedMark = propDerivedLog.length
    const opensPropDerivedScope = enterPropDerivedScope(node)
    if (isFunction) {
      // Track callback nesting for prop-derived var exclusion
      const parent = findParent(node)
      isCallback = isCallbackArg(node, parent)
      if (isCallback) _callbackDepth++
      else if (_callbackDepth > 0 && (isCapitalizedComponent(node, parent) || isComponentByPlace(node))) {
        // A component declared inside a callback (`test('…', () => { function
        // Page() {…} })`, a factory passed to a call) is a component body like
        // any other: its `const s = signal()` / prop-derived consts are tracked
        // exactly as at module level, so the same component compiles the same
        // wherever it is declared. Mirrored by `enter_component_body` in Rust.
        outerCallbackDepth = _callbackDepth
        _callbackDepth = 0
      }
      // Register component props (only for non-callback functions with JSX)
      maybeRegisterComponentProps(node)
      // PZ-02: a named function DECLARATION returning JSX is a JSX-returning
      // helper binding (registered at its statement position — a helper
      // hoisted-above-use, i.e. declared AFTER the JSX that calls it, is NOT
      // tracked; both backends agree on this source-order boundary).
      if (node.type === 'FunctionDeclaration' && node.id?.type === 'Identifier' && fnReturnsJsx(node)) {
        jsxFnVars.add(node.id.name)
      }
      // PZ-02: parallel shadow tracking for JSX-returning fn names
      if (jsxFnVars.size > 0) {
        scopeJsxFnShadows = findShadowingJsxFnNames(node)
        for (const name of scopeJsxFnShadows) shadowedJsxFns.add(name)
      }
    }

    // ── Variable declaration collection (was pass 1 + 2) ──
    if (node.type === 'VariableDeclaration') {
      collectPropDerivedFromDecl(node, _callbackDepth)
    }

    // ── JSX processing (was pass 3) ──
    if (node.type === 'JSXElement') {
      if (!ssr) {
        walkJsxElement(node)
        return
      }
      const prevClient = ssrClient
      const prevOwner = ssrOwner
      ssrEnterElement(node)
      try {
        walkJsxElement(node)
      } finally {
        ssrClient = prevClient
        ssrOwner = prevOwner
      }

      return
    }
    if (node.type === 'JSXExpressionContainer') {
      handleJsxExpression(node)
      // Note: JSXExpressionContainer is never a function, no scope cleanup needed
      return
    }

    // Generic descent
    forEachChildFast(node, outside ? (child) => child !== outside && walkNode(child) : walkNode)

    // Leave the block: un-register every prop-derived const it declared.
    if (opensPropDerivedScope) leavePropDerivedScope(propDerivedMark)
    // Restore callback depth after leaving function
    if (isFunction) {
      if (isCallback) _callbackDepth--
      else if (outerCallbackDepth >= 0) _callbackDepth = outerCallbackDepth
    }
    // Restore JSX-returning fn shadowing
    if (scopeJsxFnShadows) for (const name of scopeJsxFnShadows) shadowedJsxFns.delete(name)
  }

  /** Hand the element to what makes it: `_lateNode` at its mount, `_liveSpread` with its live spreads. */
  function wrapMade(node: N, live: boolean): void {
    const takes = lateNodeTakes(node)
    if (!live && !takes) return

    const braces = bracesForParent(node, findParent(node))
    let open = braces ? '{' : ''
    let close = ''
    if (takes) {
      domHelpers.add('_lateNode')
      const names = takes.join(', ')
      open += `${names && `((${names}) => `}_lateNode(() => `
      close = `)${names && `)(${names})`}`
    }
    if (live) {
      const helper = jsxTagName(node).includes('-') ? '_customSpread' : '_liveSpread'
      domHelpers.add(helper)
      open += `${helper}(`
      close = `)${close}`
    }
    const start = node.start as number
    const end = node.end as number
    replacements.push({ start, end: start, text: open })
    replacements.push({ start: end, end, text: braces ? `${close}}` : close })
  }

  function walkJsxElement(node: N): void {
    if (tryRocketstyleCollapse(node)) {
      // Collapsed to _rsCollapse — children are baked into the SSR-
      // resolved template; do not recurse into the subtree.
      return
    }
    // Compile-to-string SSR fast path (opt-in via `options.ssrTemplate`).
    // Emits `_ssr(...)` for eligible static-skeleton subtrees; falls through
    // to the h() path on any non-eligible shape.
    if (ssrTemplate && trySsrTemplateEmit(node)) {
      return
    }
    if (!isSelfClosing(node) && tryTemplateEmit(node)) {
      // Template emitted — don't recurse into this subtree (JSXElement is never a function)
      return
    }
    checkForWarnings(node)
    // An element with a live spread is handed to `_liveSpread`, which reads
    // every spread again when a source changes. A spread keeps its place among
    // the attributes under the name `_spreadN`, so the last write of a name
    // still decides; of a name written twice only the last is kept. The server
    // renders once and wraps the object it gets. So does an element that holds an
    // `await` or `yield`: `_liveSpread` reads the spreads when the element is
    // made, which is after it, and a hook in them (`{...useField()}`) would have
    // lost its component.
    const attrs = jsxAttrs(node)
    const live =
      !ssr && !isComponentElement(node) && attrs.some(isLiveSpread) && !elementContainsSuspension(node, false)
    wrapMade(node, live)
    // A templated element's attributes are sliced into the client bind as
    // raw source: nothing inside them is a client template.
    const attrClient = ssrClient
    if (ssrClient === SSR_CLIENT_IN) ssrClient = SSR_CLIENT_RAW
    try {
      attrs.forEach((attr, i) => {
        if (attr.type === 'JSXSpreadAttribute') handleJsxSpreadAttribute(attr, node, live ? i : -1)
        else if (
          live && attrs.some((later, j) => j > i && later.name && jsxAttrName(later) === jsxAttrName(attr))
        )
          replacements.push({ start: attr.start as number, end: attr.end as number, text: '' })
        else handleJsxAttribute(attr, node)
      })
    } finally {
      ssrClient = attrClient
    }
    // Text fusion on the h() path (see `fuseTextChildren`): the whole child
    // span becomes ONE accessor child, so `renderElement` elides its markers
    // (byte-identical to the `_ssr` emit) and hydration adopts the one text.
    // DOM elements only — a component's children are its props.
    const hTag = jsxTagName(node)
    // In the browser, plain parts can be taken where the JSX stands. The server reads all of
    // them when it renders the element.
    const args: string[] = []
    const take = (text: string, expr: N): string => {
      const as = ssr || isMountedAtOnce(node) ? null : takeAs(expr, node)
      if (as === null) return text
      const { arg, use } = handed(text, as, args.length)
      args.push(arg)

      return use
    }
    const fusedH =
      hTag !== '' && isLowerCase(hTag) && !isSelfClosing(node) ? fuseTextChildren(node, false, false, take) : null
    if (fusedH !== null) {
      replacements.push({
        start: node.openingElement.end as number,
        end: node.closingElement.start as number,
        text: `{${args.length === 0 ? `() => ${fusedH}` : handOver(`() => ${fusedH}`, args)}}`,
      })

      return
    }
    for (const child of jsxChildren(node)) {
      if (child.type === 'JSXExpressionContainer') handleJsxExpression(child, node)
      else walkNode(child)
    }
    // Note: JSXElement is never a function, so no callback depth or scope cleanup needed here
  }

  walkNode(program)

  // After the walk: it asks what is live, and before the walk no props or signals are
  // known. `isDynamic` would keep that wrong answer for the walk.
  if (/\b(?:let|var|const)\s/.test(code)) {
    const found: ReadOnce[] = []
    const search = (node: N): void => {
      if (FUNCTION_NODE_TYPES.has(node.type) && isCapitalizedComponent(node, findParent(node) ?? undefined)) {
        found.push(...findReadOnce(node, forEachChildFast, isPlainCall, isReadWhenBuilt, templateBuiltAt))
      }
      forEachChildFast(node, search)
    }
    search(program)
    found.sort((a, b) => (a.read.start as number) - (b.read.start as number))
    for (const it of found) warn(it.read, readOnceMessage(it, locate(it.write).line), it.code)
  }

  const controlHooks = ssr ? [] : [...(hasSelectValue ? ['trackSelectOptions'] : []), ...(hasInputLimits ? ['trackInputLimits'] : [])]
  if (replacements.length === 0 && hoists.length === 0 && controlHooks.length === 0) {
    return collectLens ? { code, warnings, reactivityLens } : { code, warnings }
  }

  replacements.sort((a, b) => a.start - b.start)
  // R12 fix: apply the disjoint, sorted {start,end,text} edits through
  // MagicString instead of manual slice/join. `toString()` is byte-identical
  // to the old concatenation (the full 1200-test suite + native-equivalence
  // assert exact emitted strings), but `generateMap()` now yields a correct
  // V3 source map — the previous transform emitted none AND shifted line
  // counts (template emission expands one-line JSX into a multi-line _tpl
  // factory), so every stack frame / breakpoint in a Pyreon component
  // mislocated app-wide.
  const s = new MagicString(code)
  for (const r of replacements) {
    if (r.start === r.end) s.appendLeft(r.start, r.text)
    else s.update(r.start, r.end, r.text)
  }

  // Build the generated preamble (hoists + auto-imports + collapse prologue)
  // in the SAME final top-to-bottom order the previous chained `X + output`
  // produced, then `prepend` it ONCE. magic-string's prepend shifts every
  // source mapping down by the preamble's line count, so original positions
  // resolve to the correct OUTPUT lines despite the inserted preamble — the
  // exact line-shift R12 measured. Innermost (closest to code) first.
  let preamble = ''

  if (hoists.length > 0) {
    preamble = hoists.map((h) => `const ${h.name} = /*@__PURE__*/ ${h.text};\n`).join('') + preamble
  }

  // Under a name of their own: an app may import the public one itself.
  for (const hook of controlHooks) {
    preamble = `import { ${hook} as _$${hook} } from "@pyreon/runtime-dom";\n_$${hook}();\n` + preamble
  }

  if (domHelpers.size > 0) {
    const reactivitySpecs = [
      ...(needsBindImportGlobal ? ['_bind'] : []),
      ...(needsRenderEffectImportGlobal ? ['renderEffect'] : []),
    ]
    const reactivityImports =
      reactivitySpecs.length > 0
        ? `\nimport { ${reactivitySpecs.join(', ')} } from "@pyreon/reactivity";`
        : ''
    preamble =
      `import { ${DOM_HELPERS.filter((name) => domHelpers.has(name)).join(', ')} } from "@pyreon/runtime-dom";${reactivityImports}\n` +
      preamble
  }

  // Compile-to-string SSR fast path helpers (`options.ssrTemplate`). Mutually
  // exclusive with the `_tpl` DOM path (that only fires for `ssr: false`).
  if (needsSsrImport) {
    const ssrImports = ['_ssr']
    if (needsSsrChildrenImport) ssrImports.push('_ssrChildren')
    if (needsSsrItemImport) ssrImports.push('_ssrItem')
    if (needsSsrNodeImport) ssrImports.push('_ssrNode', '_ssrDeferred')
    else if (needsSsrDeferredImport) ssrImports.push('_ssrDeferred')
    if (needsSsrForKeyedImport) ssrImports.push('_ssrForKeyed')
    if (needsEscImport) ssrImports.push('_esc')
    if (needsEscSoleImport) ssrImports.push('_escSole')
    if (needsSsrAttrImport) ssrImports.push('_ssrAttr')
    if (needsSsrAttrGenImport) ssrImports.push('_ssrAttrGen')
    if (needsSsrAttrUrlImport) ssrImports.push('_ssrAttrUrl')
    preamble = `import { ${ssrImports.join(', ')} } from "@pyreon/runtime-server";\n` + preamble
  }

  if (needsRpImport || needsRpdImport || needsPkImport || needsPpImport || needsChildImport || needsFuseImport || needsSlotImport || needsWrapSpreadImport || needsCxImportGlobal) {
    const coreImports: string[] = []
    // Alias to an internal name — `cx` is a PUBLIC export users import
    // directly (e.g. a hand-written component that also uses `class={…}`),
    // so injecting a bare `cx` import would collide ("already declared").
    if (needsCxImportGlobal) coreImports.push('cx as _cx')
    if (needsChildImport) coreImports.push('_child')
    if (needsFuseImport) coreImports.push('_fuse')
    if (needsPkImport) coreImports.push('_pk')
    if (needsPpImport) coreImports.push('_pp')
    if (needsRpImport) coreImports.push('_rp')
    if (needsRpdImport) coreImports.push('_rpd')
    if (needsSlotImport) coreImports.push('_slot')
    if (needsWrapSpreadImport) coreImports.push('_wrapSpread')
    preamble = `import { ${coreImports.join(', ')} } from "@pyreon/core";\n` + preamble
  }

  if (onceReads.size > 0) preamble = `import { _propConst } from "@pyreon/reactivity";\n` + preamble

  if (needsCollapse || needsCollapseDyn || needsCollapseDynH) {
    const cfg = options.collapseRocketstyle!
    const rd = cfg.runtimeDomSource ?? '@pyreon/runtime-dom'
    const st = cfg.stylerSource ?? '@pyreon/styler'
    // One idempotent injectRules per distinct rule bundle — keyed by the
    // resolver's FNV so a re-eval (HMR) or another module's identical
    // bundle is a no-op (styler dedupes by key). Runs at module-eval,
    // before any collapsed site mounts, so the sheet is populated
    // without a prior runtime mount of the real component.
    const inj = collapseRules
      .map((r) => `__rsSheet.injectRules(${JSON.stringify(r.rules)},${JSON.stringify(r.ruleKey)});`)
      .join('')
    // Only import the helpers actually emitted into this module — keeps
    // the bundle bytes per-feature and tree-shakable. needsCollapse
    // (full) gates `_rsCollapse`; the partial / dynamic flags gate
    // their respective helpers independently.
    const rdImports: string[] = []
    if (needsCollapseNs) rdImports.push('_tplNs as __tplNs')
    if (needsCollapse) rdImports.push('_rsCollapse as __rsCollapse')
    if (needsCollapseH) rdImports.push('_rsCollapseH as __rsCollapseH')
    if (needsCollapseDyn) rdImports.push('_rsCollapseDyn as __rsCollapseDyn')
    if (needsCollapseDynH) rdImports.push('_rsCollapseDynH as __rsCollapseDynH')
    preamble =
      `import { ${rdImports.join(', ')} } from "${rd}";\n` +
      `import { sheet as __rsSheet } from "${st}";\n` +
      `import { useContext as __pyrCtx } from "@pyreon/core";\n` +
      `import { ${cfg.modeContext.name} as __pyrUi } from "${cfg.modeContext.source}";\n` +
      `${inj}\n` +
      preamble
  }

  if (preamble) s.prepend(preamble)

  const output = s.toString()
  const map = s.generateMap({
    source: filename,
    includeContent: true,
    hires: 'boundary',
  }) as unknown as GeneratedSourceMap

  const usesTemplates = domHelpers.has('_tpl') || domHelpers.has('_tplNs')

  return collectLens
    ? { code: output, usesTemplates, warnings, map, reactivityLens }
    : { code: output, usesTemplates, warnings, map }

  // ── Template emission helpers ─────────────────────────────────────────────

  /**
   * A non-handler, non-ref attribute value that BUILDS JSX (a render prop on a
   * DOM element, `title={c() ? <b/> : 'x'}`): the template emit slices the
   * value into its bind code, where JSX gets no JSX rules (#4797), so the
   * element bails to the h() path, which walks it (`sliceUnwrappedAttrValue` /
   * `wrap`). Handlers and refs stay sliced on every path (`sliceHandlerValue`).
   */
  function buildsDeclarativeJsx(attr: N, attrName: string): boolean {
    if (attrName === 'ref' || EVENT_RE.test(attrName) || attr.value?.type !== 'JSXExpressionContainer') return false
    const e = attr.value.expression

    return !!e && e.type !== 'JSXEmptyExpression' && containsJsx(e)
  }

  /** Does this attribute, whatever is around it, keep the element on the h() path? */
  function isBailAttr(attr: N, isRoot: boolean): boolean {
    // A NAMESPACED name (`xlink:href`) is NOT a bail any more: every reader in
    // this emitter goes through `jsxAttrName`, so the qualified name reaches
    // the static bake, the dynamic `_setAttr` call and the prescan alike. The
    // bail that stood here shipped as the safe half of the fix; it cost the
    // element its template AND landed on an `h()` path that was itself wrong
    // for the dynamic case (`setAttribute('xlink:href')` writes a NULL-namespace
    // attribute, which an SVG `<use>` ignores — measured `bbox.width === 0` in
    // Chromium). The namespace is now resolved in the runtime, so both paths
    // agree; see `foreignAttrNamespace` in runtime-dom's props.ts.
    const attrName = jsxAttrName(attr)
    // An element that an earlier compile handed to `_liveSpread`.
    if (attrName.startsWith('_spread')) return true
    // KEYED ELEMENTS (see `templateKeyText`). A nested element's key has no
    // reader — its parent is a DOM element, which never reconciles its
    // children — so it is dropped, as SSR already drops it. A root's key
    // rides on the item (`_tpl`'s fourth argument) when it can be emitted
    // exactly; otherwise the element keeps the h() path.
    if (attrName === 'key') return isRoot && templateKeyText(attr) === null

    return TPL_PROPERTY_ONLY_ATTRS.has(attrName) || runtimeOnlyAttr(attr, attrName) || buildsDeclarativeJsx(attr, attrName)
  }

  /**
   * Can a spread after this attribute not simply overwrite it? A `key` too: a spread
   * may carry its own, and the JSX runtime's precedence between the two is not
   * something a template reproduces.
   */
  function mayBind(attr: N): boolean {
    const attrName = jsxAttrName(attr)

    return attr.value?.type === 'JSXExpressionContainer' || attrName === 'style' || attrName === 'key'
  }

  function hasBailAttr(node: N, isRoot = false): boolean {
    let sawSpread = false
    // Something before the spread that the spread cannot simply overwrite.
    let sawBinding = false
    for (const attr of jsxAttrs(node)) {
      // JSX object semantics: the LAST write of a name is the only one
      // (`<a {...p} rel="noopener">` ≡ `{...p, rel}`). A template bakes plain
      // values into the HTML, then applies the spread, and a binding re-applies
      // on every change. So an attribute AFTER a spread lost to a
      // caller-controlled `p.rel`, and an attribute BEFORE it won on its next
      // change (`title={s()}`, another spread), fired as well (a handler, a
      // `ref`) or merged (`style`). The h() path spreads into one object and is
      // correct by construction: bail to it. Only plain values may precede a
      // spread; an expression can hold an accessor, which binds.
      if (sawSpread) return true
      if (attr.type === 'JSXSpreadAttribute') {
        // A spread that builds JSX is walked on the h() path (#4797).
        if (!isRoot || sawBinding || isLiveSpread(attr) || (attr.argument && containsJsx(attr.argument))) return true
        sawSpread = true
        continue
      }
      if (attr.type !== 'JSXAttribute') continue
      if (isBailAttr(attr, isRoot)) return true
      if (mayBind(attr)) sawBinding = true
    }
    // A spread's own `children` fill an element written without any.

    return sawSpread && meaningfulChildren(node).length === 0
  }

  /**
   * The source text of a template ROOT's `key`, emitted as `_tpl`'s fourth
   * argument, or `null` when the key cannot be emitted exactly (the element
   * then keeps the h() path).
   *
   * Evaluated where the h() path evaluates it — when the item is created — and
   * copied VERBATIM, as the h() path leaves it (`handleJsxAttribute` skips
   * `key`: no signal auto-call, no prop inlining). A JSX string keeps the h()
   * path when it carries `&` (oxc keeps entities literal, esbuild decodes
   * them), and an expression holding JSX would need the walk the slice skips.
   * A valueless `key` is `true`, which no list uses as a key.
   */
  function templateKeyText(attr: N): string | null {
    const v = attr.value
    if (!v) return null
    if (isStringLiteral(v)) {
      const s = v.value as string
      return s.includes('&') ? null : escapeJsString(s)
    }
    if (v.type !== 'JSXExpressionContainer') return null
    const expr = v.expression
    if (!expr || expr.type === 'JSXEmptyExpression' || containsJSXInExpr(expr)) return null

    return code.slice(expr.start as number, expr.end as number)
  }

  /**
   * A template root's key argument (`, <key>`), or `''` for an unkeyed root.
   * The LAST `key` wins, as in a JSX props object. `hasBailAttr` has already
   * refused a root whose key `templateKeyText` cannot emit.
   */
  function rootKeyArg(node: N): string {
    let text: string | null = null
    for (const attr of jsxAttrs(node)) {
      if (attr.type === 'JSXAttribute' && jsxAttrName(attr) === 'key') text = templateKeyText(attr)
    }

    return text === null ? '' : `, ${text}`
  }

  /**
   * `rootKeyArg` for a late element. The content of a component can be hidden until there is
   * something to read, `<Show when={user}><p key={user().id}>`, so its key is a function that
   * the item calls when somebody asks for the key. A counter is taken where the JSX stands.
   */
  function lateKeyArg(node: N): string {
    const text = rootKeyArg(node)
    const attr = jsxAttrs(node).findLast((a) => a.type === 'JSXAttribute' && jsxAttrName(a) === 'key')
    const expr = attr?.value?.type === 'JSXExpressionContainer' ? attr.value.expression : null
    if (!expr || expr.type === 'Identifier' || expr.type === 'Literal' || !isContentOfComponent(node)) return text
    const names = changesVariable(expr) ? [] : variables().takeAs(expr, node, true)

    return names?.length === 0 ? text : `, ${handed(text.slice(2), names, 0).arg}`
  }

  /** `key={n++}` */
  function changesVariable(n: N): boolean {
    if (n.type === 'UpdateExpression' || n.type === 'AssignmentExpression') return true
    let found = false
    forEachChildFast(n, (child) => {
      found ||= changesVariable(child)
    })

    return found
  }

  /**
   * Does this child list absorb its COMPONENT children into the enclosing
   * template?
   *
   * The absorbable shape is `[element*][component+]`: at least one component,
   * every component in one contiguous TRAILING run, and nothing but baked
   * ELEMENTS before it. That is exactly the set whose components can be
   * appended (`_mountChild(vnode, el, null)`) in source order — appending puts
   * them after all baked content, which is where source order already wants
   * them.
   *
   * Any other shape BAILS the whole element to `h()`, which is what the option
   * did with `templatizeComponentChildren` off. The alternative — the `<!>` +
   * `_mountSlot` placeholder variant this replaces — rendered correctly but
   * emitted a template containing a comment, and `templateSignature` refuses
   * every one of those, so the subtree cloned and swapped instead of hydrating.
   * That made the mixed shape measurably WORSE with the option on (3 of 4 nodes
   * retained → 0 of 4), which is the reason the option shipped opt-in. Bailing
   * costs those shapes a template; absorbing them cost the page its nodes.
   *
   * Mirrors `classifyJsxChild`'s classification exactly, including its fragment
   * recursion and its skipping of whitespace-only text and empty expression
   * containers. Both the prescan and the emit call THIS function on THIS input,
   * so the two cannot drift.
   */
  function absorbsComponentChildren(children: N[]): boolean {
    // 'element' | 'component' | 'other' — 'other' is text/expression, which is
    // anything that occupies a position the append would have to jump over.
    const kinds: string[] = []
    const collect = (kids: N[]): void => {
      for (const child of kids) {
        if (child.type === 'JSXText') {
          if (cleanJsxText(child.value ?? child.raw ?? '')) kinds.push('other')
        } else if (child.type === 'JSXElement') {
          kinds.push(isAbsorbableComponentChild(child) ? 'component' : 'element')
        } else if (child.type === 'JSXExpressionContainer') {
          const expr = child.expression
          if (expr && expr.type !== 'JSXEmptyExpression') kinds.push('other')
        } else if (child.type === 'JSXFragment') {
          collect(jsxChildren(child))
        }
      }
    }
    collect(children)
    const first = kinds.indexOf('component')
    if (first === -1) return false
    // Nothing but baked elements before the run …
    for (let i = 0; i < first; i++) if (kinds[i] !== 'element') return false
    // … and nothing but components from it to the end.
    for (let i = first; i < kinds.length; i++) if (kinds[i] !== 'component') return false

    return true
  }

  function countChildForTemplate(
    child: N,
    absorbComponents: boolean,
    tplComp: boolean,
    foreign: boolean,
    fuses: boolean,
  ): number {
    if (child.type === 'JSXText') return 0
    if (child.type === 'JSXElement') {
      // A COMPONENT child no longer bails the whole element: it is mounted into
      // the clone by the bind, contributing no baked elements of its own.
      // `absorbComponents` is the ENCLOSING ELEMENT's verdict, not this child's
      // — absorption is a property of the whole child list (see
      // `absorbsComponentChildren`), so it cannot be decided per child.
      if (absorbComponents && isAbsorbableComponentChild(child)) return 0
      return templateElementCount(child, false, tplComp, foreign, fuses)
    }
    if (child.type === 'JSXExpressionContainer') {
      const expr = child.expression
      if (!expr || expr.type === 'JSXEmptyExpression') return 0
      // A DIRECT static JSX element/fragment child (`{<span/>}`) keeps its
      // existing static-hoist path — bail so the parent isn't wrapped in a
      // `_mountSlot` around it (static hoisting is cheaper than a runtime
      // slot mount for a static child).
      if (expr.type === 'JSXElement' || expr.type === 'JSXFragment') return -1
      // An expression that CONTAINS JSX but isn't directly one (element-
      // conditional `{cond() ? <A/> : <B/>}`, `{n() && <List/>}`, or a
      // `.map(x => <li/>)` child) is templatable: it routes through
      // `_mountSlot` — the same path `.map`-returning children already take —
      // so the wrapper keeps the `_tpl` fast path instead of bailing to the
      // jsx runtime. (Previously this whole branch returned -1 → bail.)
      return 0
    }
    if (child.type === 'JSXFragment') return templateFragmentCount(child, absorbComponents, tplComp, foreign, fuses)

    return -1
  }

  /**
   * Whether the children of a `<title>` or a `<textarea>` need no comment to mark
   * a place between them: the browser reads one in there as text. They are text,
   * one expression, or a mix that fuses. Anything else keeps the h() path, which
   * builds the nodes without the parser. Without `fuses` a mix does, too.
   */
  function holdsOneText(el: N, fuses = true): boolean {
    let expressions = 0
    let texts = 0
    for (const child of jsxChildren(el)) {
      if (child.type === 'JSXText') {
        if (cleanJsxText((child.value ?? child.raw ?? '') as string)) texts++
      } else if (child.type !== 'JSXExpressionContainer') {
        return false
      } else if (child.expression && child.expression.type !== 'JSXEmptyExpression') {
        if (containsJSXInExpr(child.expression)) return false
        expressions++
      }
    }

    return expressions === 0 || expressions + texts === 1 || (fuses && fuseTextChildren(el, true, true) !== null)
  }

  /** Does the content of `el` need the h() path: raw text, or a `<title>` or a `<textarea>` with more than one text? */
  function contentNeedsH(tag: string, el: N, fuses = true): boolean {
    return RAW_TEXT_ELEMENTS.has(tag) || (TEXT_ONLY_ELEMENTS.has(tag) && !holdsOneText(el, fuses))
  }

  /**
   * `tplComp` is the `templatizeComponentChildren` option the count is taken
   * for: the client's own value when the client emit asks, and the CLIENT's
   * value (not `false`) when the SSR emit asks which elements the client
   * templates (`ssrEnterElement`). `fuses`: see `holdsOneText`.
   */
  function templateElementCount(
    node: N,
    isRoot = false,
    tplComp: boolean = tplComponentChildren,
    foreign = false,
    fuses = true,
  ): number {
    const tag = jsxTagName(node)
    if (!tag || !isLowerCase(tag)) return -1
    if (hasBailAttr(node, isRoot)) return -1
    // Below an h() SVG host, breakout content keeps the h() path too.
    if (isRoot) foreign ||= inForeignContent(node)
    // The bind callback is a plain arrow: an `await`/`yield` anywhere in the
    // tree keeps it on the h() path, where it evaluates in the component body.
    // Checked at the root only: the root's walk covers every descendant.
    if (isRoot && elementContainsSuspension(node, true)) return -1
    if (isSelfClosing(node)) return 1
    // A raw-text element never decodes the entities a bake would carry, and
    // a void element written with children (`<br>x</br>`) parses them as
    // SIBLINGS of the template root and silently drops them — both keep the
    // h() path (see `RAW_TEXT_ELEMENTS`).
    if ((VOID_ELEMENTS.has(tag) || contentNeedsH(tag, node, fuses)) && jsxChildren(node).length > 0)
      return -1
    // A child the parser would move out of SVG/MathML content (see
    // `foreignChildrenBreakOut`) keeps the h() path, which builds it in place.
    const inner = childrenForeign(node, tag, foreign)
    if (foreignChildrenBreakOut(node, tag, inner)) return -1
    let count = 1
    // Decided ONCE per element and threaded down, including through fragment
    // children — a fragment flattens into its enclosing element's child list,
    // so the enclosing element's verdict is the one that governs it. The emit
    // re-derives this from the same predicate over the same flattened list and
    // bails if it disagrees, so a prescan/emit drift costs a template rather
    // than correctness (the repo's documented misaligned-prescan bug class).
    const absorb = tplComp && absorbsComponentChildren(jsxChildren(node))
    for (const child of jsxChildren(node)) {
      const c = countChildForTemplate(child, absorb, tplComp, inner, fuses)
      if (c === -1) return -1
      count += c
    }

    return count
  }

  function templateFragmentCount(
    frag: N,
    absorbComponents: boolean,
    tplComp: boolean,
    foreign: boolean,
    fuses: boolean,
  ): number {
    let count = 0
    for (const child of jsxChildren(frag)) {
      const c = countChildForTemplate(child, absorbComponents, tplComp, foreign, fuses)
      if (c === -1) return -1
      count += c
    }

    return count
  }

  /**
   * A `_cond` arm (see `emitCondChild`): its encoded text, the JSX node to
   * preserve as a walked hole (emitted as a thunk), or null when evaluating it
   * could make an eager reactive read. A nullish/boolean literal renders
   * nothing; a string/number literal is a thunk over its source; JSX
   * qualifies when `condJsxPure` holds, and a fully static single-root element
   * is its template HTML. Mirrors `cond_arm` in native/src/lib.rs.
   */
  function condArm(raw: N): string | N | null {
    const b = unwrapTypeLayers(raw)
    if (b.type === 'Identifier') return b.name === 'undefined' ? 'null' : null
    if (b.type === 'Literal') {
      const t = typeof b.value
      if (b.regex || t === 'bigint') return null
      return b.value === null || t === 'boolean' ? 'null' : `() => ${code.slice(b.start, b.end)}`
    }
    if (b.type !== 'JSXElement' && b.type !== 'JSXFragment') return null
    if (!condJsxPure(b)) return null
    return (b.type === 'JSXElement' && staticBranchHtml(b)) || b
  }

  /**
   * Does evaluating this JSX make no eager reactive read? Each attribute value
   * and child expression goes through `condValuePure`, which asks the same
   * question the emitter answers when it decides to defer; a spread is refused
   * (its argument is evaluated as written). Mirrors `cond_el_pure` /
   * `cond_children_pure` in native/src/lib.rs.
   */
  function condJsxPure(node: N): boolean {
    if (node.type === 'JSXElement') {
      // A member tag (`<ui.Panel/>`) is a property read made while building.
      if (node.openingElement.name.type === 'JSXMemberExpression' || !jsxAttrs(node).every(condAttrPure)) return false
    }
    for (const c of jsxChildren(node)) {
      const e = c.type === 'JSXExpressionContainer' ? c.expression : c
      if (e.type === 'JSXSpreadChild' || (e.type !== 'JSXText' && e.type !== 'JSXEmptyExpression' && !condValuePure(e, false))) return false
    }

    return true
  }

  /** One attribute of a `condJsxPure` element (a spread refuses). */
  function condAttrPure(a: N): boolean {
    if (a.type !== 'JSXAttribute') return false
    const e = a.value?.type === 'JSXExpressionContainer' ? a.value.expression : a.value
    if (!e || e.type === 'JSXEmptyExpression') return true
    const nm = jsxAttrName(a)

    return condValuePure(e, nm === 'key' || nm === 'ref' || (EVENT_RE.test(nm) && !isReadHandler(e)))
  }

  /**
   * Is a value written in a branch (an attribute value, a child expression)
   * free of reactive reads when the branch is BUILT? The emitter defers
   * exactly what `shouldWrap` wraps (an `_rp` prop, a `() =>` child or h()
   * attribute, a template binding or slot), so such a value is read later, in
   * its own binding. Everything else is evaluated as written — a value written
   * as JSX (walked in place), `key` / `ref` / `on*` (never wrapped:
   * `alwaysEager`) and whatever `shouldWrap` leaves bare — and must pass
   * `condStaticExpr`. Mirrors `cond_value_pure` in native/src/lib.rs.
   */
  function condValuePure(e: N, alwaysEager: boolean): boolean {
    if (!alwaysEager && e.type !== 'JSXElement' && e.type !== 'JSXFragment' && shouldWrap(e)) return true

    return condStaticExpr(e)
  }

  /**
   * The conservative eager rule: an expression evaluated while a branch is
   * built PROVABLY reads nothing reactive. Allowed: literals, template literals
   * and operators over allowed operands (not `in` / `instanceof` / `delete`,
   * which reach into an object), identifiers the compiler does not classify as
   * reactive (locals, params, imports used as values), function literals (their
   * body is not evaluated), array and object literals of allowed parts, and JSX
   * that is itself `condJsxPure`. Anything else — a member access (a store
   * proxy or a getter can read a signal), a call, `new`, `await`, a tagged
   * template, an optional chain, a spread — makes the branch impure, so it
   * keeps the `_mountSlot` emit. `isDynamic` alone is not enough: it cannot
   * see a read behind `store.label`. Mirrors `cond_static_expr` in lib.rs.
   */
  function condStaticExpr(raw: N): boolean {
    const n = unwrapTypeLayers(raw)
    // Leaves (oxc's ESTree): any `Literal` (string, number, boolean, null,
    // bigint, regex) and a function literal, whose body is not run.
    if (n.type === 'Literal' || n.type.endsWith('FunctionExpression')) return true
    if (n.type === 'Identifier') return !isDynamic(n)
    if (n.type === 'JSXElement' || n.type === 'JSXFragment') return condJsxPure(n)

    return condStaticCompound(n)
  }

  /** `condStaticExpr` for the composite shapes: every operand must pass. */
  function condStaticCompound(n: N): boolean {
    switch (n.type) {
      case 'TemplateLiteral':
        return n.expressions.every(condStaticExpr)
      case 'UnaryExpression':
        return n.operator !== 'delete' && condStaticExpr(n.argument)
      case 'BinaryExpression':
      case 'LogicalExpression':
        return n.operator !== 'in' && n.operator !== 'instanceof' && condStaticExpr(n.left) && condStaticExpr(n.right)
      case 'ConditionalExpression':
        return condStaticExpr(n.test) && condStaticExpr(n.consequent) && condStaticExpr(n.alternate)
      case 'ArrayExpression':
        return n.elements.every((el: N | null) => el === null || (el.type !== 'SpreadElement' && condStaticExpr(el)))
      case 'ObjectExpression':
        return n.properties.every(condStaticProp)
      default:
        return false
    }
  }

  /** One property of an object literal under `condStaticExpr` (a spread refuses). */
  function condStaticProp(p: N): boolean {
    return p.type === 'Property' && (!p.computed || condStaticExpr(p.key)) && condStaticExpr(p.value)
  }

  /** Fully static DOM subtree: literal/valueless attributes, text, static elements. */
  function isStaticDomJsx(node: N): boolean {
    if (isComponentElement(node)) return false
    for (const a of jsxAttrs(node)) {
      if (a.type !== 'JSXAttribute') return false
      if (a.value && a.value.type !== 'Literal') return false
      const nm = jsxAttrName(a)
      if (nm === 'key' || nm === 'ref' || nm === 'dangerouslySetInnerHTML' || EVENT_RE.test(nm)) return false
    }
    for (const c of jsxChildren(node)) {
      if (c.type === 'JSXText') continue
      if (c.type !== 'JSXElement' || !isStaticDomJsx(c)) return false
    }

    return true
  }

  /**
   * The template HTML of a branch that templates with NO binding (`_tpl(html,
   * () => null)`), as a string literal — or null. Same gates as
   * `tryTemplateEmit` (`templateElementCount`; a self-closing element stays on
   * h()), no SVG or MathML root (its
   * HTML parses only inside an `<svg>` / `<math>` wrapper, which a baked arm,
   * built with no flags, does not get). `buildTemplateCall` on a fully
   * static subtree registers nothing and sets no import flag.
   */
  function staticBranchHtml(node: N): string | null {
    if (wrappedJsxDepth > 0 || isSelfClosing(node) || rootFlag(node) !== 0 || !isStaticDomJsx(node)) return null
    // The template emitter's OWN eligibility (`tryTemplateEmit`): raw-text
    // elements, void elements written with children and property-only
    // attributes (`defaultValue`, `textContent`, …) are refused there, so they
    // are not baked here either (review of #5041: a `<style>` arm kept its CSS
    // entity-escaped, a `<textarea defaultValue>` arm lost its value).
    if (templateElementCount(node, true) < 1) return null
    const call = buildTemplateCall(node, [], false)?.text
    if (call === undefined || !call.startsWith('_tpl("') || !call.endsWith('", () => null)')) return null

    return call.slice(5, -13)
  }

  function buildTemplateCall(node: N, holesOut?: N[], late = false): TemplateCall | null {
    // Two-phase emission (PZ-08 fix). `refLines` (phase 1) holds every
    // PRISTINE-CLONE node capture: element ref walks (`const __eN = …`),
    // sole-text captures (`const __tN = X.firstChild`), and hoisted
    // placeholder consts (`const __pN = <walk>`) for `_mountSlot`
    // placeholder args + `replaceChild` targets. `bindLines` (phase 2)
    // holds every MUTATION/binding (`_mountSlot`, `replaceChild`, attr
    // setters, `_bind*`, listeners, refs) in source order. The body emits
    // refLines THEN bindLines, so every DOM position is captured before
    // any mutation runs — `_mountSlot` removes its `<!>` placeholder and
    // inserts content + a `<!--pyreon-->` marker (net sibling-count delta
    // ≠ 0), so a `firstChild.nextSibling…` walk evaluated AFTER it landed
    // on the wrong node (marker comment / null / a sibling slot's marker,
    // which the next `_mountSlot` then removed — losing that slot's
    // subtree on its next re-flip). Phase-2 ops are identity-based, hence
    // order-independent w.r.t. sibling structure.
    const refLines: string[] = []
    const bindLines: string[] = []
    const disposerNames: string[] = []
    // Preserved holes — absorbed COMPONENT children whose source range must
    // survive into the output so the walk can transform it in place. Each is
    // represented in the generated body by a sentinel that `tryTemplateEmit`
    // splits on; NUL can't occur in the source text the body is built from.
    const holeNodes: N[] = []
    function registerHole(node: N): string {
      holeNodes.push(node)
      return `${HOLE_SENTINEL}${holeNodes.length - 1}${HOLE_SENTINEL}`
    }
    // What a late template could take where the JSX stands: its plain values, and
    // every hole. `early` says that one of them has to be.
    const values: (Handed & { text: string })[] = []
    let early = false
    /** `isFunction`: the text is a function already, so it runs later. */
    function takeEarly(text: string, expr: N, isFunction = false): string {
      if (!late) return text
      const as = isFunction ? null : takeAs(expr, node)
      if (as === null && !text.includes(HOLE_SENTINEL)) return text
      early ||= as !== null
      const isTaken = isFunction || (as === null && !canChange(expr))
      values.push({ text, ...handed(text, isTaken ? [] : as, values.length) })

      return `${VALUE_SENTINEL}${values.length - 1}${VALUE_SENTINEL}`
    }
    let varIdx = 0
    let dispIdx = 0
    let placeholderIdx = 0
    const reactiveBindExprs: string[] = []
    // The template's REF TAIL (#4764): every ref line, in post-order (an
    // element's after its children's), emitted after every binding, so a ref sees its element's content and computed attributes, as
    // `mountElement` shows it.
    const refTail: string[] = []
    // The disposer the last spread attribute captured (its deferred ref).
    let spreadDisp = ''
    /** Lines in `bindLines` that 0.59 had below the content (see `placesCallsAbove`). */
    const attributeLines: string[] = []
    // Helpers this template calls; they count only once the template is emitted.
    const used = new Set<string>()
    let needsRenderEffect = false
    let needsCxImport = false

    function nextVar(): string {
      return `__e${varIdx++}`
    }
    function nextDisp(): string {
      const name = `__d${dispIdx++}`
      disposerNames.push(name)
      return name
    }
    /** Where a custom element's live attributes leave what is to run after its content. */
    let later: string[] | null = null
    /** `write` with `v`, held back until the element's content is in place. The value is worked out before. */
    function nextWriter(htmlAttrName: string, varName: string, tag: string, runsLater: string[]): string {
      const name = `__w${varIdx++}`
      used.add('_afterContent')
      bindLines.push(`const ${name} = _afterContent((v) => ${attrSetter(htmlAttrName, varName, 'v', tag)})`)
      runsLater.push(`${name}.r()`)

      return name
    }
    function nextTextVar(): string {
      return `__t${varIdx++}`
    }
    /** A static-position setter that may start a live binding (a function
     *  value) returns its disposer, and the template's cleanup owns it like a
     *  reactive binding's (#5182 review). Where the value can never start
     *  one, the call stays a plain statement and adds nothing to the cleanup. */
    function pushStaticSetter(call: string, mayBind: boolean): void {
      bindLines.push(mayBind ? `const ${nextDisp()} = ${call}` : call)
    }
    function nextPlaceholderVar(): string {
      return `__p${placeholderIdx++}`
    }

    // ── Phase-1 walk memoization (sibling-ref chaining) ───────────────────────
    // `childNodeAccessor` builds every child ref as an INDEPENDENT walk from its
    // parent, so K referenced children cost 1+2+…+K DOM property reads where K
    // would do — and nesting compounds it, because a non-dynamic element passes
    // its own full walk down as its children's `parentRef`. Chaining each walk
    // onto the nearest node a phase-1 const ALREADY holds makes it O(K).
    //
    // Measured, per 10,000 rows, against a FRESH CLONE per row — the cost model
    // `_tpl` actually has (`examples/benchmark/probe-refwalk.ts`; the same probe's
    // reused-warm-element table reports roughly a third of this and is the wrong
    // predictor, see anti-patterns "A ceiling probe that reuses ONE warm object"):
    // 2 referenced children 225µs · 4 children 735µs · 8 children 3.31ms.
    //
    // End-to-end on a production build, JS half only, 2,000 rows x 8 cells:
    // 4,435 -> 4,032 ns/row (-9.1%, `examples/benchmark/bench-refchain.ts`). On the
    // krausest-style 2-cell row it is a TIE — the ~22µs/1,000-rows saving there is
    // several times below the create-split harness's own drift, so no narrow-row
    // claim is made. This is a win for the wide rows a real app renders.
    //
    // SAFETY. Chaining is applied ONLY to strings emitted into `refLines`
    // (phase 1), never to an accessor passed through to `bindLines`. Every
    // phase-1 const is captured from the PRISTINE clone before any phase-2
    // mutation runs (see `buildTemplateCall`'s header), so `__e0.nextElementSibling`
    // and `__root.firstElementChild.nextElementSibling` are the same node by
    // construction. Leaving the pass-through case alone keeps every phase-2
    // expression byte-identical to before this change.
    //
    // Two maps rather than one because a walk has two identities: `canonicalOf`
    // answers "what is the full walk this name stands for?" (so a chained or
    // var-rooted parentRef still composes a stable key), and `capturedRefs`
    // answers "does a const already hold that walk?".
    /** Ref var / accessor string -> its compact walk key (see `canonicalWalk`). */
    const canonicalOf = new Map<string, string>()
    /** Compact walk key -> the phase-1 const that already holds that node. */
    const capturedRefs = new Map<string, string>()

    /** Resolve a `parentRef` (var name, chained string, or raw walk) to its full walk. */
    function canonicalBase(parentRef: string): string {
      return canonicalOf.get(parentRef) ?? parentRef
    }

    /**
     * Strength-reduce a fully-expanded walk onto the longest prefix a phase-1
     * const already holds. Returns the walk unchanged when nothing matches.
     *
     * `hops` is the number of SIBLING steps left in the shortened expression —
     * what the `idx > 8` indexed-getter cutoff is measured against. Descent
     * (`firstChild`/`firstElementChild`) is inherent and is not counted.
     */
    function chainFromCaptured(canonical: string): { expr: string; hops: number } {
      const exact = capturedRefs.get(canonical)
      if (exact !== undefined) return { expr: exact, hops: 0 }
      // `canonical` is a COMPACT walk (see `canonicalWalk`): `root/c0/e37`. The
      // candidates are its structural prefixes, longest first — the same set and
      // order the former dotted-string split produced: earlier siblings at the
      // deepest level (nearest first), then that level's parent, then up.
      // `levels` collects the walk below the scan point (outermost LAST) so the
      // shortened expression can be rendered.
      const levels: { mixed: boolean; k: number }[] = []
      let cur = canonical
      for (let slash = cur.lastIndexOf('/'); slash !== -1; slash = cur.lastIndexOf('/')) {
        const parent = cur.slice(0, slash)
        const mixed = cur.charCodeAt(slash + 1) === 99 // 'c'
        const k = Number(cur.slice(slash + 2))
        const tag = mixed ? '/c' : '/e'
        for (let j = k - 1; j >= 0; j--) {
          const held = capturedRefs.get(parent + tag + j)
          if (held !== undefined) {
            const next = mixed ? '.nextSibling' : '.nextElementSibling'
            const expr = held + next.repeat(k - j)
            const r = renderLevels(levels)

            return { expr: expr + r.text, hops: k - j + r.hops }
          }
        }
        levels.push({ mixed, k })
        const held = capturedRefs.get(parent)
        if (held !== undefined) {
          const r = renderLevels(levels)
          return { expr: held + r.text, hops: r.hops }
        }
        cur = parent
      }
      const r = renderLevels(levels)

      return { expr: cur + r.text, hops: r.hops }
    }

    /** Dotted walk for `levels` (outermost LAST), plus the sibling hops it adds. */
    function renderLevels(levels: { mixed: boolean; k: number }[]): { text: string; hops: number } {
      let text = ''
      let hops = 0
      for (let i = levels.length - 1; i >= 0; i--) {
        const { mixed, k } = levels[i]!
        text += (mixed ? '.firstChild' : '.firstElementChild') + (mixed ? '.nextSibling' : '.nextElementSibling').repeat(k)
        hops += k
      }

      return { text, hops }
    }

    /**
     * Emit a phase-1 capture: `const <var> = <expr>`, and record that the var now
     * holds `canonical` so later walks can chain from it.
     *
     * `expr` is passed in rather than re-derived here: `childNodeAccessor` is the
     * single place that decides which shortening wins (chain vs indexed getter),
     * and re-deriving it would silently drop that decision.
     */
    function captureRef(varName: string, expr: string, canonical: string): string {
      refLines.push(`const ${varName} = ${expr}`)
      canonicalOf.set(varName, canonical)
      if (!capturedRefs.has(canonical)) capturedRefs.set(canonical, varName)

      return varName
    }

    /**
     * Capture a placeholder/replace-target walk as a phase-1 const so the
     * walk resolves against the pristine clone (before any `_mountSlot`
     * mutated the child list). Returns the const name for the phase-2 op.
     */
    function hoistPlaceholderRef(parentRef: string, childNodeIdx: number): string {
      const expr = childNodeAccessor(parentRef, childNodeIdx, true)
      return captureRef(nextPlaceholderVar(), expr, canonicalBase(expr))
    }

    function resolveElementVar(accessor: string, hasDynamic: boolean): string {
      if (accessor === '__root') return '__root'
      if (hasDynamic) return captureRef(nextVar(), accessor, canonicalBase(accessor))
      return accessor
    }

    function emitRef(attr: N, varName: string): void {
      if (!attr.value || attr.value.type !== 'JSXExpressionContainer') return
      const expr = attr.value.expression
      if (!expr || expr.type === 'JSXEmptyExpression') return
      // `_ref` applies the ref as the h() path does and returns the disposer
      // that hands it `null` on unmount (#4390: a compiled ref was never
      // cleared). One shape for every ref value: callback, object, signal setter.
      used.add('_ref')
      const d = nextDisp()
      bindLines.push(`const ${d} = _ref(${varName}, ${takeEarly(sliceHandlerValue(expr), expr)})`)
    }

    function emitEventListener(attr: N, attrName: string, varName: string): void {
      // Translate the JSX-style React attribute name (e.g. `onKeyDown`,
      // `onDoubleClick`) to the canonical DOM event name (`keydown`,
      // `dblclick`).
      //
      // The default rule is "drop the `on` prefix and lowercase" —
      // covers `onKeyDown` → `keydown`, `onMouseEnter` → `mouseenter`,
      // `onPointerLeave` → `pointerleave`, `onAnimationStart` →
      // `animationstart`, etc. Most React event names follow this rule
      // because the underlying DOM event name is also the lowercased
      // multi-word form.
      //
      // The exception list lives in `REACT_EVENT_REMAP` (event-names.ts).
      // Every React event-prop in the official component-prop list was
      // audited against canonical DOM event names — see the JSDoc on
      // REACT_EVENT_REMAP for the audit. Today exactly one entry:
      //   `onDoubleClick` → `dblclick`
      // The Rust native backend (`native/src/lib.rs:emit_event_listener`)
      // mirrors the same table — keep them in sync if a new entry is added.
      const lowered = attrName.slice(2).toLowerCase()
      const eventName = REACT_EVENT_REMAP[lowered] ?? lowered
      if (!attr.value || attr.value.type !== 'JSXExpressionContainer') return
      const expr = attr.value.expression
      if (!expr || expr.type === 'JSXEmptyExpression') return
      const handler = takeEarly(sliceListener(expr), expr)
      if (DELEGATED_EVENTS.has(eventName)) {
        bindLines.push(`${varName}.__ev_${eventName} = ${handler}`)
      } else {
        bindLines.push(`${varName}.addEventListener("${eventName}", ${handler})`)
      }
    }

    function staticAttrToHtml(exprNode: N, htmlAttrName: string, tag?: string): string | null {
      // Parens + TS type layers are value-transparent: `id={("a")}` /
      // `id={"a" as const}` IS the static literal — unwrap before
      // classifying so it bakes into the template instead of paying a
      // runtime setAttribute (JS) or being dropped entirely (the historical
      // Rust behavior — silent attribute loss, fuzz-found).
      exprNode = unwrapTypeLayers(exprNode)
      // `indeterminate` is property-only even when literal: the HTML parser
      // ignores a baked attribute. Use the existing property setter at mount.
      if (tag === 'input' && htmlAttrName === 'indeterminate') return null
      // `<select value>` (PZ-09): <select> has NO `value` CONTENT attribute —
      // the HTML parser ignores `value="…"` on <select> entirely, so baking
      // it into the template HTML is a DEAD attribute (the select silently
      // shows its first option). Every value-PRODUCING static shape returns
      // null so the dynamic path emits a one-time `el.value = …` PROPERTY
      // set instead, which `processAttrs` defers until AFTER the element's
      // children lines (the matching <option> must exist before the
      // assignment can select it). The omit-semantic arms below
      // (null/undefined → '') are unchanged — they emit nothing on
      // the client either, so an option's own `selected` attribute isn't
      // clobbered. NOT a silent catch-all: null falls through to the
      // dynamic path; nothing is dropped.
      // `<textarea value>` is the same class: a textarea's value is its TEXT
      // CONTENT and the `value` content attribute is dead, so a baked
      // `value="0"` mounted an EMPTY textarea on the client (found by the
      // compiled-path parity fuzz's swap dump). Routing it to the dynamic
      // path emits the one-time `_setValue` property set the reactive form
      // already uses. Named for the select case it was written for.
      const isSelectValue =
        (tag === 'select' || tag === 'textarea') && htmlAttrName === 'value'
      // No `isStatic` pre-gate: the arms below are self-evidently-static
      // shapes, and the two backends' static classifiers disagreed on the
      // margins (JS said `-5` was dynamic → runtime setAttribute; Rust said
      // static → hit a silent-omit catch-all and DROPPED the attribute).
      // Shape-matching directly keeps the backends byte-identical by
      // construction: recognized static shape → bake; anything else →
      // `null` → the dynamic path emits a one-time setAttribute.
      // String literal, or a no-substitution template literal (`id={\`x\`}`):
      // bake the text the runtime would see, for a template its COOKED text
      // (`\`a\\tb\`` is a tab, not a backslash and a `t`). A quasi whose cooked
      // value is absent carries an invalid escape — leave it to the runtime
      // path, as `literalChildText` does.
      const text = isStringLiteral(exprNode)
        ? exprNode.value
        : exprNode.type === 'TemplateLiteral' && (exprNode.expressions?.length ?? 0) === 0
          ? exprNode.quasis?.[0]?.value?.cooked
          : null
      if (typeof text === 'string')
        return isSelectValue || literalNeedsGuard(htmlAttrName, text)
          ? null
          : ` ${htmlAttrName}="${escapeLiteralAttr(text)}"`
      // Numeric literal
      if (
        (exprNode.type === 'Literal' || exprNode.type === 'NumericLiteral') &&
        typeof exprNode.value === 'number'
      )
        return isSelectValue ? null : ` ${htmlAttrName}="${exprNode.value}"`
      // Boolean true
      if (
        (exprNode.type === 'Literal' || exprNode.type === 'BooleanLiteral') &&
        exprNode.value === true
      )
        return isSelectValue ? null : isWordAttr(htmlAttrName) ? ` ${htmlAttrName}="true"` : ` ${htmlAttrName}`
      // Signed numeric literal: `tabIndex={-1}` — trivially foldable, bake it.
      // (The Rust backend used to DROP these; JS paid a runtime setAttribute.)
      if (
        exprNode.type === 'UnaryExpression' &&
        (exprNode.operator === '-' || exprNode.operator === '+') &&
        ((exprNode.argument?.type === 'Literal' && typeof exprNode.argument.value === 'number') ||
          exprNode.argument?.type === 'NumericLiteral')
      )
        return isSelectValue
          ? null
          : ` ${htmlAttrName}="${exprNode.operator === '-' ? '-' : ''}${exprNode.argument.value}"`
      if (isWordAttr(htmlAttrName) && exprNode.value === false) return isSelectValue ? null : ` ${htmlAttrName}="false"`
      if (
        (exprNode.type === 'Literal' && (exprNode.value === false || exprNode.value === null)) ||
        exprNode.type === 'BooleanLiteral' ||
        exprNode.type === 'NullLiteral'
      )
        return '' // false/null → omit (semantic)
      if (exprNode.type === 'Identifier' && exprNode.name === 'undefined')
        return '' // undefined → omit (semantic)
      // Static-but-computed (`{1+2}`, `{!0}`) — NOT silently omitted: fall
      // through to the dynamic path, which emits a one-time setAttribute.
      return null
    }

    /**
     * Detect a zero-arg signal-like call shape suitable for the `_bindText` /
     * `_bindDirect` fast path. Returns `{ ref, isMember }` where:
     *   - `ref`: the source-text reference (e.g. `count` or `row.label`)
     *   - `isMember`: true iff the callee is a MemberExpression chain. The
     *     emitter uses this to pass an explicit `caller` 3rd arg so the
     *     runtime's slow path can preserve `this` if `source` turns out
     *     to be a method.
     *
     * Accepted shapes:
     *   - Bare identifier: `count()` — must NOT be a known active signal
     *     for the MemberExpression form (a tracked signal would suggest a
     *     method call like `count.peek()`, which is intentionally untracked
     *     and would defeat the binding).
     *   - Non-computed MemberExpression chain: `row.label()`, `data.user.name()`.
     *     Computed access (`row[k]()`) bails — the key is dynamic.
     */
    function tryDirectSignalRef(
      exprNode: N,
      allowBareSignal = false,
    ): { ref: string; isMember: boolean; receiver: string | null } | null {
      let inner = accessorValue(exprNode) ?? exprNode
      // Bare signal/computed identifier — the un-called form (e.g.
      // `class={active}`, `style={styleSig}`). Semantically identical to the
      // accessor form `class={() => active()}` (the compiler auto-calls bare
      // signals), so bind directly to its value for byte-for-byte parity
      // instead of falling through to a re-tracking `_bind`. Guarded by
      // `isActiveSignal` so ONLY signals/computeds (which expose `.direct`)
      // take this path; selectors (tracked in `selectorVars`) and arbitrary
      // identifiers stay on the general path. `_bindDirect` also falls back to
      // a `renderEffect` for any source lacking `.direct`, so this is safe at
      // the edges. Caller emits the 2-arg form (no `this` to preserve).
      // Use the raw identifier NAME, not `sliceExpr` — the signal-auto-call
      // records a source replacement (`active` → `active()`), so slicing this
      // node's range would yield `active()`; we want the bare `active`.
      // Both the attribute path and the text-child path opt in: `{count}` and
      // `{count()}` are the same read, so they emit the same `_bindText`.
      // `_bindText` is text-FIRST, not text-only (it upgrades to a subtree
      // mount on the first VNode-shaped value), so it covers every value a
      // bare signal child can hold, exactly like the general path did.
      if (allowBareSignal && isSignalRead(inner)) {
        return { ref: inner.name, isMember: false, receiver: null }
      }
      if (inner.type !== 'CallExpression') return null
      if ((inner.arguments?.length ?? 0) > 0) return null
      const callee = inner.callee
      if (!callee) return null
      // Bare identifier — the existing fast path. Caller emits 2-arg form.
      if (callee.type === 'Identifier') {
        // A prop-derived VALUE (`const f = foo(props.n)`, `{f()}`) inlines to an
        // expression the fast path would evaluate ONCE at bind time and keep —
        // stale on the next prop change. Only a function-expression initializer
        // inlines to something that is live when called. Bail to the general
        // path, which re-evaluates the whole expression on every change.
        if (propDerivedVars.has(callee.name) && !propDerivedFnInits.has(callee.name)) return null
        return { ref: sliceExpr(callee), isMember: false, receiver: null }
      }
      // MemberExpression chain — widening. Walk the chain, bail on any
      // computed access. Root identifier must NOT be a tracked active
      // signal (would imply a method call on a signal, e.g. `count.peek()`).
      if (callee.type === 'MemberExpression') {
        // The outermost link names the signal itself and stays a plain
        // property (`.elapsed`). Inner links may also be a LITERAL index
        // (`row.queries[0]`) — as stable as a named property, which this fast
        // path already assumes — and any link may sit under a TS type layer
        // (`(row.cell as Cell).elapsed()`), which is erased at runtime. Both
        // used to bail to a fully tracked `bindPolymorphicText` / `renderEffect`
        // per binding. A computed key that is not a literal (`row[k]`) still
        // bails: the key is dynamic.
        if (callee.computed || callee.property?.type !== 'Identifier') return null
        let cur: N = unwrapTypeLayers(callee.object)
        while (cur.type === 'MemberExpression') {
          if (cur.computed) {
            const k = cur.property
            const literalKey =
              k?.type === 'NumericLiteral' ||
              k?.type === 'StringLiteral' ||
              (k?.type === 'Literal' && (typeof k.value === 'number' || typeof k.value === 'string'))
            if (!literalKey) return null
          } else if (cur.property?.type !== 'Identifier') return null
          cur = unwrapTypeLayers(cur.object)
        }
        if (cur.type !== 'Identifier') return null
        if (isActiveSignal(cur.name)) return null
        // A prop-derived root (`const h = foo(props.n)`, `{h.c()}`): the fast
        // path evaluates `ref` and `receiver` once at bind time, so the inlined
        // `(foo(props.n)).c` / `(foo(props.n))` would freeze the value from
        // setup. The general path re-evaluates it per change.
        if (propDerivedVars.has(cur.name) && !propDerivedFnInits.has(cur.name)) return null
        // Depth-1 chain (`row.label()`): the RECEIVER is a plain identifier
        // already in scope, so the emitter can hand the runtime `row` instead of
        // minting a `() => row.label()` thunk the fast path throws away. Reading
        // a local binding twice is free and side-effect-free, so this is a pure
        // allocation win with no semantic delta.
        //
        // DEEPER chains (`row.data.name()`) deliberately keep the thunk: their
        // receiver (`row.data`) is itself a property read, and evaluating it a
        // second time at the call site would double-fire a getter. Rarer shape,
        // not worth the semantic risk.
        const receiver =
          callee.object?.type === 'Identifier' ? sliceExpr(callee.object) : null

        return { ref: sliceExpr(callee), isMember: true, receiver }
      }

      return null
    }

    /**
     * Detect the `selector(key) ? consequent : alternate` ternary shape for
     * effect-free promotion to `selector.subscribe(key, m => ...)`.
     *
     * Returns the components needed to emit the promoted call, or `null` if
     * the expression doesn't match the auto-promote shape.
     *
     * Conservative — bails on every shape we can't prove safe:
     *   - Selector callee must be a known `createSelector()` result (tracked
     *     in `selectorVars`)
     *   - Selector call must have exactly 1 argument (the key)
     *   - Key expression must NOT contain a reactive read (otherwise the
     *     `.subscribe` would freeze the key at the wrong moment — the
     *     existing renderEffect path re-evaluates it on each fire)
     *   - Consequent + alternate must be non-reactive (string literal,
     *     plain identifier, or other non-call non-member expressions —
     *     the promoted path doesn't re-evaluate them per fire)
     *
     * Pattern matches BOTH bare `selector(k) ? a : b` AND
     * `() => selector(k) ? a : b` (the JSX accessor form the compiler
     * normalizes through `unwrapAccessor` returns the inner conditional
     * directly).
     */
    /**
     * Conservative reactivity check for the selector-promote bail catalog.
     * Returns true iff the subtree contains a CallExpression whose callee
     * is a known active signal — i.e. an actual reactive read. Plain
     * member access (`row.id`, `obj.deep.x`) returns FALSE even though it
     * would trip the more permissive `isDynamic` (which also flags props
     * access). That distinction matters for `<For>` row keys — the
     * callback parameter is stable, and its member chain is a safe key
     * for `.subscribe`.
     */
    function containsSignalCall(node: N): boolean {
      if (!node) return false
      if (node.type === 'CallExpression') {
        const callee = node.callee
        if (callee?.type === 'Identifier' && isActiveSignal(callee.name)) return true
      }
      const kids = childrenMap.get(node)
      if (kids) for (let i = 0; i < kids.length; i++) {
        if (containsSignalCall(kids[i]!)) return true
      }

      return false
    }

    function tryDirectSelectorTernary(exprNode: N): {
      selectorRef: string
      keyExpr: string
      consequent: string
      alternate: string
    } | null {
      let inner = accessorValue(exprNode) ?? exprNode
      // Unwrap a leading parenthesized expression (e.g. `() => (sel(k) ? a : b)`)
      while (inner?.type === 'ParenthesizedExpression') inner = inner.expression
      if (inner?.type !== 'ConditionalExpression') return null
      // Test must be a single-arg call to a known selector
      const test = inner.test
      if (test?.type !== 'CallExpression') return null
      if ((test.arguments?.length ?? 0) !== 1) return null
      const callee = test.callee
      if (callee?.type !== 'Identifier') return null
      if (!isActiveSelector(callee.name)) return null
      const keyArg = test.arguments?.[0]
      if (!keyArg) return null
      // Key must not contain a signal/computed read — promoting would
      // freeze the key reference at first mount, and the rebuilt key would
      // not re-subscribe to the selector. Member access (`row.id`, `obj.x`)
      // is fine — `row` is a stable callback parameter inside `<For>`,
      // and even if the underlying object changes, the For reconciler
      // re-runs the row template + this binding fresh.
      //
      // Use containsSignalCall instead of isDynamic — the latter also flags
      // simple prop access (which is the canonical safe case here).
      if (containsSignalCall(keyArg)) return null
      // Consequent + alternate must be non-reactive (the promoted updater
      // only re-fires on selection change, not on other signal changes).
      // Apply the same conservative check: bail on signal calls only.
      if (containsSignalCall(inner.consequent)) return null
      if (containsSignalCall(inner.alternate)) return null

      return {
        selectorRef: sliceExpr(callee),
        keyExpr: sliceExpr(keyArg),
        consequent: sliceExpr(inner.consequent),
        alternate: sliceExpr(inner.alternate),
      }
    }

    /**
     * Detect `signalRef().method(...args)` where `method` is a pure
     * Number/String/Boolean prototype method and `args` contain no
     * reactive reads. Used by `emitReactiveTextChild` to promote
     * `<span>{count().toFixed(2)}</span>` to
     * `_bindDirect(count, (v) => _setText(textNode, v.toFixed(2)))` —
     * skipping the `withTracking` setup + signal lookup per fire.
     *
     * The promoted updater receives the raw signal value and calls the
     * method on it directly. If the value isn't a primitive of the
     * expected type, the runtime crashes the same way the original
     * `count().toFixed(2)` would — no NEW risk introduced.
     *
     * Conservative — bails on every shape we can't prove safe:
     *   - Receiver must be a single-arg-less call to a known signal
     *     (`signalVars` membership, scope-aware via `isActiveSignal`)
     *   - Method must be in `PURE_PRIMITIVE_METHODS` (no user-overridable
     *     methods on arbitrary objects)
     *   - All args must be non-reactive (no signal calls; safe under
     *     `containsSignalCall`)
     */
    function tryDirectSignalMethodCall(exprNode: N): {
      signalRef: string
      methodCall: string
    } | null {
      let inner = accessorValue(exprNode) ?? exprNode
      while (inner?.type === 'ParenthesizedExpression') inner = inner.expression
      if (inner?.type !== 'CallExpression') return null
      const methodCallee = inner.callee
      if (methodCallee?.type !== 'MemberExpression') return null
      if (methodCallee.computed) return null
      if (methodCallee.property?.type !== 'Identifier') return null
      const methodName = methodCallee.property.name
      if (!PURE_PRIMITIVE_METHODS.has(methodName)) return null
      // Receiver must be a zero-arg call to a known signal identifier.
      const recv = methodCallee.object
      if (recv?.type !== 'CallExpression') return null
      if ((recv.arguments?.length ?? 0) !== 0) return null
      const sigCallee = recv.callee
      if (sigCallee?.type !== 'Identifier') return null
      if (!isActiveSignal(sigCallee.name)) return null
      // Args (to the method, not the signal) must not contain reactive reads.
      for (const arg of inner.arguments ?? []) {
        if (arg.type === 'SpreadElement') return null
        if (containsSignalCall(arg)) return null
      }
      // Slice the `.method(...args)` suffix verbatim from source — prepend
      // the dot since `methodCallee.property.start` lands at the method
      // identifier itself.
      const methodCallStart = methodCallee.property.start as number
      const methodCallEnd = inner.end as number
      const methodCall = `.${code.slice(methodCallStart, methodCallEnd)}`

      return {
        signalRef: sliceExpr(sigCallee),
        methodCall,
      }
    }

    function unwrapAccessor(exprNode: N): { expr: string; isReactive: boolean } {
      const value = accessorValue(exprNode)
      if (value) return { expr: sliceExpr(value), isReactive: true }
      if (exprNode.type === 'ArrowFunctionExpression' || exprNode.type === 'FunctionExpression') {
        return { expr: `(${sliceExpr(exprNode)})()`, isReactive: true }
      }

      return { expr: sliceExpr(exprNode), isReactive: isDynamic(exprNode) }
    }

    /**
     * `resolve` — whether a DOM-property value may be a FUNCTION (an accessor)
     * and must go through `_setProp`. False only where the value is statically
     * a primitive (a literal, or the static-position fallthrough that already
     * excluded every non-literal), where the raw property assignment is exact.
     */
    function attrSetter(
      htmlAttrName: string,
      varName: string,
      expr: string,
      tag: string,
      resolve = true,
    ): string {
      // class/style mirror the runtime `applyProp` value-normalization
      // (packages/core/runtime-dom/src/props.ts): a string passes through,
      // but an array/object class goes through `cx()` and an object style is
      // applied per-property. The template fast path used to assign the raw
      // value (`className = [..]` → "a,b"; `style.cssText = {..}` →
      // "[object Object]"), so `class={[...]}` / `class={{...}}` and
      // `style={() => ({...})}` / `style={{...}}` were silently broken.
      // Block-scoped temp = single eval (safe for signal-call exprs) + no
      // collision when several bindings are combined into one `_bind` body.
      if (htmlAttrName === 'class') {
        // Delegate to the runtime `_setClass` (= applyClassProp) so a compiled
        // class binding normalizes identically to applyProp (string passes
        // through, array/object → cx) AND uses `setAttribute('class', …)`,
        // which is SVG-safe. The previous inline `.className = …` THREW on a
        // real SVGElement (read-only SVGAnimatedString) — silently breaking
        // every `<g>`/`<path>` class binding once `_tpl` gave SVG templates the
        // correct namespace (the `@pyreon/flow` edge bug). Mirrors `_setStyle`.
        used.add('_setClass')
        return `_setClass(${varName}, ${expr})`
      }
      if (htmlAttrName === 'style') {
        // Delegate to the runtime `_setStyle` (= applyStyleProp) so a compiled
        // style binding normalizes identically to applyProp: object →
        // per-property setProperty (kebab + number→px) with stale-key removal,
        // string → cssText. The previous inline `cssText = expr` set an object
        // to cssText ("[object Object]" → no styles).
        used.add('_setStyle')
        return `_setStyle(${varName}, ${expr})`
      }
      if (htmlAttrName === 'dangerouslySetInnerHTML') {
        // Delegate to the runtime `_setHtml` (= applyDangerousHtml) so a
        // compiled dangerouslySetInnerHTML binding normalizes identically to
        // the h() path (raw `{ __html }` extraction — developer owns
        // sanitization, same as React) AND shares its hydration-adoption
        // skip: during hydration the server children are already the parse of
        // `__html`, and the first (adopting) write is trusted rather than
        // re-parsed. The previous inline `innerHTML = _h.__html` assignment
        // re-parsed byte-identical Shiki HTML on every hydration — 9,111 of a
        // docs page's 9,511 rebuilt body nodes. Mirrors `_setClass`/`_setStyle`.
        used.add('_setHtml')
        return `_setHtml(${varName}, ${expr})`
      }
      // `<input>`/`<textarea>`/`<select>` `value`: delegate to the runtime
      // `_setValue` (= applyValueProp). On input/textarea it assigns the
      // property AND establishes `defaultValue` on the first application (a
      // bare `el.value = v` never creates the `value` ATTRIBUTE that
      // `form.reset()` restores from). On a select it records the controlled
      // value, which the reconcilers re-apply when the options change (#4820).
      // Scoped by TAG: every other element that owns a `value` property
      // (`<progress>`, `<option>`, custom elements) keeps the plain assignment.
      if (htmlAttrName === 'value' && isValueControlTag(tag)) {
        used.add('_setValue')
        return `_setValue(${varName}, ${expr})`
      }
      // DOM property (`checked`, `disabled`, …): delegate to the runtime
      // `_setProp` (= applyDomProp), which resolves a FUNCTION value as an
      // accessor — the h() path's semantics. A raw `el.checked = isOn` stored
      // the function itself (always truthy) when `isOn` was a named accessor,
      // a helper param or a function-valued prop (#4086). This setter runs
      // inside a reactive binding, so the resolve is tracked.
      if (DOM_PROPS.has(htmlAttrName)) {
        if (!resolve) return `${varName}.${htmlAttrName} = ${expr}`
        used.add('_setProp')
        return `_setProp(${varName}, "${htmlAttrName}", ${expr})`
      }
      // Generic attribute — delegate to the runtime `_setAttr` (= applyAttrProp)
      // so a compiled DYNAMIC attribute normalizes identically to the h() path
      // (packages/core/runtime-dom/src/props.ts:setStaticProp): null/undefined →
      // removeAttribute (NOT the literal "undefined" a raw setAttribute would
      // ToString-coerce — the invalid `aria-*="undefined"` a11y bug), boolean
      // aria → "true"/"false", boolean → presence/absence. Mirrors `_setClass`/
      // `_setStyle`. Static string/number/bool LITERALS still bake into the
      // template HTML (staticAttrToHtml) — this fires only for dynamic values.
      used.add('_setAttr')

      return `_setAttr(${varName}, "${htmlAttrName}", ${expr})`
    }

    /** A dynamic attribute in STATIC position: nothing wraps the setter in a
     *  binding, so it runs once. Split out of `emitDynamicAttr`. */
    function emitStaticAttr(
      exprNode: N,
      text: string,
      htmlAttrName: string,
      varName: string,
      tag: string,
    ): void {
      const expr = takeEarly(text, exprNode)
      // A style written outside any reactive binding runs exactly once, so it
      // goes through `_setStyleOnce`, which skips the skip-if-equal cache
      // (and the `cssText` readback that cache needs) — pure mount cost for
      // a write that can never re-run.
      if (htmlAttrName === 'style') {
        used.add('_setStyleOnce')
        pushStaticSetter(`_setStyleOnce(${varName}, ${expr})`, !isNeverFunctionNode(exprNode))
        return
      }
      // A DOM property in static position: `_setPropStatic` binds a
      // FUNCTION value live (a renderEffect, as the h() path does) since no
      // enclosing binding will re-run it — `checked={isOn}` with a named
      // accessor follows its signal (#4086). Non-functions assign once.
      // A primitive LITERAL can never be a function, so it keeps the plain
      // setter (no helper import, byte-identical to before).
      if (
        (DOM_PROPS.has(htmlAttrName) || (htmlAttrName === 'value' && (tag === 'input' || tag === 'textarea'))) &&
        !isPrimitiveLiteralNode(exprNode)
      ) {
        used.add('_setPropStatic')
        pushStaticSetter(`_setPropStatic(${varName}, "${htmlAttrName}", ${expr})`, !isNeverFunctionNode(exprNode))
        return
      }
      // Class, `dangerouslySetInnerHTML` and a generic attribute in static
      // position: a value that may be a FUNCTION goes through the sink's
      // static twin, which binds it live (a renderEffect, as the h() path
      // does) since no enclosing binding will re-run it — `title={label}`
      // with `const label = () => size()` follows `size` (#5182). A value
      // that can never be a function keeps the one-shot setter.
      if (!DOM_PROPS.has(htmlAttrName) && !isNeverFunctionNode(exprNode)) {
        if (htmlAttrName === 'class') {
          used.add('_setClassStatic')
          pushStaticSetter(`_setClassStatic(${varName}, ${expr})`, true)
        } else if (htmlAttrName === 'dangerouslySetInnerHTML') {
          used.add('_setHtmlStatic')
          pushStaticSetter(`_setHtmlStatic(${varName}, ${expr})`, true)
        } else {
          used.add('_setAttrStatic')
          pushStaticSetter(`_setAttrStatic(${varName}, "${htmlAttrName}", ${expr})`, true)
        }
        return
      }
      bindLines.push(attrSetter(htmlAttrName, varName, expr, tag, false))
    }

    function emitDynamicAttr(
      _expr: string,
      exprNode: N,
      htmlAttrName: string,
      varName: string,
      tag: string,
    ): void {
      const { expr, isReactive } = unwrapAccessor(exprNode)
      if (!isReactive) {
        emitStaticAttr(exprNode, expr, htmlAttrName, varName, tag)
        return
      }
      lens(
        exprNode.start as number,
        exprNode.end as number,
        'reactive-attr',
        `live attribute — \`${htmlAttrName}\` re-applies whenever its signals change`,
      )
      // `allowBareSignal` — an attribute value that is a bare signal
      // (`class={active}`) binds directly, matching the accessor form
      // `class={() => active()}` (byte-identical). The text-child call site
      // opts in the same way.
      const directRef = tryDirectSignalRef(exprNode, true)
      if (directRef) {
        used.add('_bindDirect')
        const d = nextDisp()
        const updater = later
          ? nextWriter(htmlAttrName, varName, tag, later)
          : htmlAttrName === 'class'
            ? (used.add('_setClass'), `(v) => _setClass(${varName}, v)`)
            : htmlAttrName === 'style'
              ? (used.add('_setStyle'), `(v) => _setStyle(${varName}, v)`)
              : htmlAttrName === 'dangerouslySetInnerHTML'
                ? (used.add('_setHtml'), `(v) => _setHtml(${varName}, v)`)
                : htmlAttrName === 'value' && isValueControlTag(tag)
                  ? (used.add('_setValue'), `(v) => _setValue(${varName}, v)`)
                  : DOM_PROPS.has(htmlAttrName)
                    ? // The same sink the tracked path uses (`attrSetter`), so
                      // both tiers write a DOM property identically and the
                      // setter reports the element to devtools (#4446).
                      (used.add('_setProp'), `(v) => _setProp(${varName}, "${htmlAttrName}", v)`)
                    : (used.add('_setAttr'), `(v) => _setAttr(${varName}, "${htmlAttrName}", v)`)
        // Receiver (depth-1 member) costs no allocation and goes in its OWN
        // 4th slot: a receiver can itself be callable (`Date.now()` passes
        // `Date`), so sharing slot 3 with the thunk would be ambiguous at
        // runtime. Deeper chains keep the slot-3 thunk. See tryDirectSignalRef.
        const callerArg = directRef.receiver
          ? `, undefined, ${directRef.receiver}`
          : directRef.isMember
            ? `, () => ${directRef.ref}()`
            : ''
        bindLines.push(`const ${d} = _bindDirect(${directRef.ref}, ${updater}${callerArg})`)

        return
      }
      // Selector-ternary auto-promotion: `selector(k) ? a : b` becomes
      // `selector.subscribe(k, m => setter(m ? a : b))` — the effect-free
      // per-key fast path. See `tryDirectSelectorTernary` for the bail
      // catalog. Real-world impact: per-row className-on-selection in
      // <For> drops from ~5 allocs (full renderEffect) to ~2 (Set.add +
      // dispose closure).
      const selTernary = tryDirectSelectorTernary(exprNode)
      if (selTernary) {
        const d = nextDisp()
        const picked = `(m ? ${selTernary.consequent} : ${selTernary.alternate})`
        const setterBody = later
          ? `${nextWriter(htmlAttrName, varName, tag, later)}${picked}`
          : attrSetter(htmlAttrName, varName, picked, tag)
        bindLines.push(
          `const ${d} = ${selTernary.selectorRef}.subscribe(${selTernary.keyExpr}, (m) => { ${setterBody} })`,
        )

        return
      }
      if (attrHasFixedDeps(exprNode)) {
        reactiveBindExprs.push(attrSetter(htmlAttrName, varName, expr, tag))

        return
      }
      const line = later
        ? `${nextWriter(htmlAttrName, varName, tag, later)}(${expr})`
        : attrSetter(htmlAttrName, varName, expr, tag)
      // Its dependencies are NOT provably stable (#3782): an effect of its own,
      // which collects them again on each run. It stands in document order, before
      // the content of the element, as `mountElement` and the server run it.
      const effect = `const ${nextDisp()} = renderEffect(() => { ${line} })`
      needsRenderEffect = true
      attributeLines.push(effect)
      bindLines.push(effect)
    }

    function emitAttrExpression(
      exprNode: N,
      htmlAttrName: string,
      varName: string,
      tag: string,
    ): string {
      // PZ-05 fix: TS type-only layers/parens are value-transparent — unwrap
      // BEFORE classification (mirrors processOneChild) so
      // `title={(() => x()) as never}` classifies (and emits) identically to
      // `title={() => x()}`. Pre-fix the wrapped accessor fell through to the
      // static arm and setAttribute'd the function SOURCE string. Also lets
      // the static object-style check + the downstream `_bindDirect` /
      // selector promotions see through casts (`style={{…} as CSSProperties}`,
      // `title={(() => x()) satisfies unknown}`). `staticAttrToHtml` already
      // unwraps internally — the double unwrap is a no-op.
      exprNode = unwrapTypeLayers(exprNode)
      const staticHtml = staticAttrToHtml(exprNode, htmlAttrName, tag)
      if (staticHtml !== null) return staticHtml
      if (
        htmlAttrName === 'style' &&
        exprNode.type === 'ObjectExpression' &&
        !isDynamic(exprNode)
      ) {
        // Static object style (no signal reads) — apply once at mount via the
        // runtime normalizer (number→px, kebab) for parity with applyProp.
        used.add('_setStyle')
        bindLines.push(`_setStyle(${varName}, ${takeEarly(sliceExpr(exprNode), exprNode)})`)
        return ''
      }
      // A dynamic object style (`style={{ color: theme() }}`) falls through to
      // emitDynamicAttr → the object-aware attrSetter → reactive `_bind`.
      const from = bindLines.length
      emitDynamicAttr(sliceExpr(exprNode), exprNode, htmlAttrName, varName, tag)
      if (!isDynamic(exprNode) && callsPlainMethod(exprNode)) attributeLines.push(...bindLines.slice(from))

      return ''
    }

    function tryEmitSpecialAttr(attr: N, attrName: string, varName: string): boolean {
      if (attrName === 'ref') {
        emitRef(attr, varName)
        return true
      }
      if (EVENT_RE.test(attrName)) {
        emitEventListener(attr, attrName, varName)
        return true
      }

      return false
    }

    function attrInitializerToHtml(
      attr: N,
      htmlAttrName: string,
      varName: string,
      tag: string,
    ): string {
      if (!attr.value) {
        if (
          (tag === 'input' && htmlAttrName === 'indeterminate') ||
          ((tag === 'select' || tag === 'textarea') && htmlAttrName === 'value')
        ) {
          bindLines.push(attrSetter(htmlAttrName, varName, 'true', tag, false))
          return ''
        }

        return isWordAttr(htmlAttrName) ? ` ${htmlAttrName}="true"` : ` ${htmlAttrName}`
      }
      // JSX string attribute: class="foo"
      if (isStringLiteral(attr.value)) {
        // `<select value="b">` (plain string form, PZ-09): never baked — the
        // value CONTENT attribute is dead on <select> (see staticAttrToHtml).
        // Emit a one-time property set instead; processAttrs defers it past
        // the element's children lines. `escapeJsString` serializes the
        // parsed `.value` as a double-quoted JS literal (quote/backslash/
        // control-safe, independent of the JSX quote style) — the same
        // `.value` the bake path reads.
        // `<textarea value="0">` is the same dead-attribute class (its value is
        // its text content): a baked attribute mounted an EMPTY textarea.
        // What the runtime guard may refuse is set through it, not baked.
        if (((tag === 'select' || tag === 'textarea') && htmlAttrName === 'value') ||
          (tag === 'input' && htmlAttrName === 'indeterminate') ||
          literalNeedsGuard(htmlAttrName, attr.value.value)) {
          bindLines.push(attrSetter(htmlAttrName, varName, escapeJsString(attr.value.value), tag, false))
          return ''
        }

        return ` ${htmlAttrName}="${escapeHtmlAttr(attr.value.value)}"`
      }
      if (attr.value.type === 'JSXExpressionContainer') {
        const expr = attr.value.expression
        if (expr && expr.type !== 'JSXEmptyExpression')
          return emitAttrExpression(expr, htmlAttrName, varName, tag)
      }

      return ''
    }

    function processOneAttr(attr: N, varName: string, tag: string): string {
      if (attr.type === 'JSXSpreadAttribute') {
        const expr = sliceExpr(attr.argument)
        // `_applyProps` RETURNS a cleanup that disposes the
        // spread's reactive bindings + nulls a spread `ref` — the compiled
        // path must thread it into the mount lifecycle or those leak on
        // unmount (the h()/hydrate paths already do; see anti-patterns "ref
        // inside a spread on a bare DOM element" + "spread reactive-prop
        // cleanups"). Capture the disposer.
        const d = nextDisp()
        // Never a live one (`{...make()}`), see `hasBailAttr`.
        used.add('_applyProps')
        bindLines.push(`const ${d} = _applyProps(${varName}, ${takeEarly(expr, attr.argument)}, 1)`)
        // The spread's `ref` is applied from the ref tail (`.r()`), #4764.
        spreadDisp = d

        return ''
      }
      if (attr.type !== 'JSXAttribute') return ''
      const attrName = jsxAttrName(attr)
      if (attrName === 'key') return ''
      if (tryEmitSpecialAttr(attr, attrName, varName)) return ''

      return attrInitializerToHtml(attr, jsxToHtmlAttr(attrName), varName, tag)
    }

    /**
     * An attribute that is written after the element's content. With `isHeld` a live value is
     * worked out where it stands, as on the server (`id={createUniqueId()}`), and only written
     * later. Any other line moves as a whole, but not with JSX in it: that is a hole, and holes
     * keep their source order.
     */
    function processLateAttr(a: N, varName: string, tag: string, isHeld: boolean, deferredLines: string[]): string {
      const before = bindLines.length
      const released: string[] = []
      later = isHeld ? released : null
      const html = processOneAttr(a, varName, tag)
      later = null
      if (released.length > 0) deferredLines.push(...released)
      else if (!bindLines.slice(before).some((line) => line.includes(HOLE_SENTINEL))) deferredLines.push(...bindLines.splice(before))

      return html
    }

    function processAttrs(
      el: N,
      varName: string,
      tag: string,
      deferredLines: string[],
      refOut: string[],
    ): string {
      // Duplicate plain attributes: JSX object semantics — the LAST value
      // wins (`<p id="a" id="b">` ≡ props `{id:"a", id:"b"}` → "b"). The
      // template path must dedupe explicitly: baking both into the HTML
      // string hands the decision to the HTML parser, which is FIRST-wins —
      // the opposite semantic. Earlier duplicates are dropped with a
      // warning. Spread attributes are untouched (a later plain attr wins
      // over an earlier spread's key by the same object semantics).
      const attrs = jsxAttrs(el)
      const lastPlainIdx = new Map<string, number>()
      for (let i = 0; i < attrs.length; i++) {
        const a = attrs[i]!
        if (a.type !== 'JSXAttribute') continue
        const nm = jsxAttrName(a)
        if (nm) lastPlainIdx.set(nm, i)
      }
      let htmlAttrs = ''
      // `ref` lines (a literal `ref` and a spread's `.r()`) go to `refOut`,
      // which joins the template's ref tail after this element's children
      // (#4764). The h() path calls a ref once the element's children are
      // mounted (`mountElement`), so a ref that clears or fills its element
      // runs over the same content in both renderers. Run first, it removed
      // the `<!>` / `' '` placeholders the children lines then wrote against
      // (a client mount threw), and a static `_setChild` overwrote what the
      // ref added.
      // Not with a spread, whose place among the attributes counts.
      const setsLate = tag.includes('-') && attrs.every((a) => a.type === 'JSXAttribute')
      for (let i = 0; i < attrs.length; i++) {
        const a = attrs[i]!
        if (a.type === 'JSXAttribute' && jsxAttrName(a)) {
          const name = jsxAttrName(a)
          if ((lastPlainIdx.get(name) ?? i) > i) {
            warn(
              a,
              `Duplicate JSX attribute \`${name}\` — the later occurrence wins (JSX object semantics); this earlier one is ignored.`,
              'duplicate-jsx-attr',
            )
            continue
          }
          // `<select value>` (PZ-09): capture the bind lines this attr emits
          // (static one-time `el.value = …` set, `_bindDirect`, or
          // selector-subscribe) and DEFER them until after the element's
          // children lines. `select.value` is a PROPERTY whose assignment
          // selects a matching <option> — assigned before the options exist
          // (`_bindDirect`'s eager initial update ran before the children
          // `_mountSlot`), the value was silently dropped and the first
          // option won. With static options (baked into the template HTML)
          // the move is a no-op — the clone already contains them at bind
          // time. The general-reactive form (`reactiveBindExprs` → the
          // end-of-template combined `_bind`) is structurally last already
          // and needs no deferral.
          // A custom element may answer an attribute by adding content of its own.
          // Set before the children lines, that addition is overwritten by a text,
          // and taken for the server's content while the page hydrates. A listener
          // stays in front: a child may call it while it mounts.
          const before = bindLines.length
          const isLateHere = setsLate && !EVENT_RE.test(name) && name !== 'ref' && !name.endsWith('nnerHTML')
          if (isLateHere || (tag === 'select' && name === 'value')) {
            htmlAttrs += processLateAttr(a, varName, tag, isLateHere, deferredLines)
            continue
          }
          if (name === 'ref') {
            htmlAttrs += processOneAttr(a, varName, tag)
            if (bindLines.length > before) refOut.push(...bindLines.splice(before))
            continue
          }
        }
        htmlAttrs += processOneAttr(a, varName, tag)
        if (spreadDisp !== '') {
          refOut.push(`const ${nextDisp()} = ${spreadDisp}.r()`)
          spreadDisp = ''
        }
      }

      return htmlAttrs
    }

    function emitReactiveTextChild(
      expr: string,
      exprNode: N,
      varName: string,
      parentRef: string,
      childNodeIdx: number,
      needsPlaceholder: boolean,
    ): string {
      const tVar = nextTextVar()
      // Sole-dynamic-text-child fast path: bake a single-space text node
      // INTO the template HTML and grab it via `.firstChild` — saves a
      // `document.createTextNode("") + appendChild` pair per template
      // instantiation (per ROW under <For>; measured in the create-path
      // perf audit).
      // Correct by construction: (a) a whitespace-only text node survives
      // innerHTML parsing in EVERY element context — including table
      // foster-parenting, which exempts whitespace-only runs — so the
      // space is reliably `firstChild` of the clone; (b) every binding
      // path below writes the initial value synchronously at bind time
      // (before the clone is inserted), so the space never renders.
      // Mixed-content (needsPlaceholder) keeps the comment+replaceChild
      // shape — adjacent baked text runs would MERGE into one node during
      // parsing and break childNodes indexing.
      if (needsPlaceholder) {
        const pVar = hoistPlaceholderRef(parentRef, childNodeIdx)
        // MIXED CONTENT. The inlined `createTextNode + replaceChild` this used
        // to emit is right for a CLONE and wrong for an ADOPTED container,
        // where the placeholder ref resolves to the live `<!--$-->` opening the
        // range that already holds this slot's server-rendered text — so it
        // replaced the OPEN MARKER and the value rendered twice. `_textSlot` is
        // the same clone-vs-marked-range discrimination `_mountSlot` already
        // does for element slots, and it ADOPTS the server's text node.
        used.add('_textSlot')
        bindLines.push(`const ${tVar} = _textSlot(${parentRef}, ${pVar})`)
      } else {
        // Pristine-clone capture — phase 1 (see buildTemplateCall header).
        // Sole-text child, so the canonical walk is child 0 of `varName` — no
        // sibling hops, so the indexed-getter cutoff can never apply here.
        const canonical = canonicalWalk(canonicalBase(varName), 0, true)
        captureRef(tVar, chainFromCaptured(canonical).expr, canonical)
      }
      const directRef = tryDirectSignalRef(exprNode, true)
      if (directRef) {
        used.add('_bindText')
        const d = nextDisp()
        // Receiver (depth-1 member) costs no allocation and goes in its OWN
        // 4th slot: a receiver can itself be callable (`Date.now()` passes
        // `Date`), so sharing slot 3 with the thunk would be ambiguous at
        // runtime. Deeper chains keep the slot-3 thunk. See tryDirectSignalRef.
        const callerArg = directRef.receiver
          ? `, undefined, ${directRef.receiver}`
          : directRef.isMember
            ? `, () => ${directRef.ref}()`
            : ''
        bindLines.push(`const ${d} = _bindText(${directRef.ref}, ${tVar}${callerArg})`)

        return needsPlaceholder ? '<!>' : ' '
      }
      // PROP read — `{props.value}` (or its accessor form): bind by
      // DESCRIPTOR so a `_rpd` getter's direct tier is reachable; any other
      // getter falls back to the polymorphic tracked path inside `_bindProp`.
      const propRead = propMemberRead(exprNode)
      if (propRead !== null) {
        used.add('_bindProp')
        const d = nextDisp()
        bindLines.push(`const ${d} = _bindProp(${propRead.obj}, ${JSON.stringify(propRead.key)}, ${tVar}, ${parentRef})`)

        return needsPlaceholder ? '<!>' : ' '
      }
      // Selector-ternary auto-promotion (companion to the className
      // path). `<td>{() => sel(k) ? 'X' : 'Y'}</td>` becomes
      // `sel.subscribe(k, (m) => _setText(tVar, (m ? 'X' : 'Y')))` — the
      // effect-free per-key fast path. See `tryDirectSelectorTernary` for
      // the bail catalog. Reuses the same detector as the attr path.
      // `_setText` is the raw `.data` write, reported to devtools (#4446).
      const selTernary = tryDirectSelectorTernary(exprNode)
      if (selTernary) {
        const d = nextDisp()
        used.add('_setText')
        bindLines.push(
          `const ${d} = ${selTernary.selectorRef}.subscribe(${selTernary.keyExpr}, (m) => _setText(${tVar}, (m ? ${selTernary.consequent} : ${selTernary.alternate})))`,
        )

        return needsPlaceholder ? '<!>' : ' '
      }
      // Signal-method-call auto-promotion: `<span>{count().toFixed(2)}</span>`
      // becomes `_bindDirect(count, (v) => _setText(tVar, v.toFixed(2)))`.
      // Saves the `withTracking` setup + signal lookup per fire — same
      // structural win as `_bindText` for bare signal reads, extended to
      // common formatting patterns. See `tryDirectSignalMethodCall` for the
      // pure-method safelist + bail catalog.
      const sigMethod = tryDirectSignalMethodCall(exprNode)
      if (sigMethod) {
        used.add('_bindDirect')
        used.add('_setText')
        const d = nextDisp()
        bindLines.push(
          `const ${d} = _bindDirect(${sigMethod.signalRef}, (v) => _setText(${tVar}, v${sigMethod.methodCall}))`,
        )

        return needsPlaceholder ? '<!>' : ' '
      }
      // General reactive text child — polymorphic: primitives take the text
      // fast path (data in-place), a VNode/VNode[] value MOUNTS a subtree
      // (so `{props.items}` / `{() => arr()}` render an array instead of
      // "[object Object]"). `bindPolymorphicText`'s textish check is a cheap
      // typeof, so the dominant string/number case pays the historical cost.
      // The single-signal `_bindText` fast path above is text-FIRST, not
      // text-only: the RUNTIME upgrades the binding to the same subtree
      // mount on the first VNode-shaped value. Note both `{sig()}` AND
      // `{() => sig()}` land on that fast path (`tryDirectSignalRef` unwraps
      // the accessor form) — a prior comment here claimed the accessor form
      // was an escape hatch to this general path; it never was, which is why
      // the fix lives in `_bindText` itself (no compiler reroute, both
      // backends stay byte-identical). `_bindDirect`'s text shape stays
      // text-only by construction (the pure-method safelist implies
      // primitive values).
      domHelpers.add('bindPolymorphicText')
      const d = nextDisp()
      bindLines.push(`const ${d} = bindPolymorphicText(() => (${expr}), ${tVar}, ${parentRef})`)

      return needsPlaceholder ? '<!>' : ' '
    }

    /**
     * The fused-text bind: the sole-text pristine-clone capture of
     * `emitReactiveTextChild` plus the polymorphic binder — `_fuse` decides
     * text-vs-subtree at runtime, so the single-signal direct tier does not
     * apply (see `fuseTextChildren`).
     */
    function emitFusedTextChild(fused: string, varName: string, parentRef: string): string {
      const tVar = nextTextVar()
      const canonical = canonicalWalk(canonicalBase(varName), 0, true)
      captureRef(tVar, chainFromCaptured(canonical).expr, canonical)
      domHelpers.add('bindPolymorphicText')
      const d = nextDisp()
      bindLines.push(`const ${d} = bindPolymorphicText(() => (${fused}), ${tVar}, ${parentRef})`)

      return ' '
    }

    function emitStaticTextChild(
      child: { text: string; node: N },
      varName: string,
      parentRef: string,
      childNodeIdx: number,
      needsPlaceholder: boolean,
    ): string {
      const text = takeEarly(child.text, child.node)
      if (needsPlaceholder) {
        const pVar = hoistPlaceholderRef(parentRef, childNodeIdx)
        // Mixed-content static child — `_setChildAt` mounts a VNode/VNode[]
        // value at the placeholder position, else replaces it with a text
        // node (the historical shape). Covers `<div>a{items}b</div>` where
        // `items` is a VNode array.
        domHelpers.add('_setChildAt')
        pushStaticSetter(`_setChildAt(${parentRef}, ${pVar}, ${text})`, !isPlainChildNode(child.node))

        return '<!>'
      }
      // Sole static child — `_setChild` mounts a VNode/VNode[] value into the
      // element (so `<div>{items}</div>` with a VNode[] prop/param/return
      // renders the elements), else sets `textContent` exactly as before.
      domHelpers.add('_setChild')
      pushStaticSetter(`_setChild(${varName}, ${text})`, !isPlainChildNode(child.node))

      return ''
    }

    type FlatChild =
      // `html` is the text ALREADY escaped for the `<template>` parser. Adjacent
      // text entries are merged at classification: the parser produces ONE
      // text node for `a{"b"}` / `{54}{60}`, and every later sibling's
      // placeholder ref is a child-index walk, so the flat list must count
      // child NODES, not source tokens.
      | { kind: 'text'; html: string }
      | { kind: 'element'; node: N; elemIdx: number }
      | { kind: 'expression'; expression: N }
      // A COMPONENT child absorbed into this template (`templatizeComponentChildren`).
      // Contributes NO static HTML when nothing static follows it — it is
      // appended into the clone — and a `<!>` placeholder otherwise.
      | { kind: 'component'; node: N }

    function classifyJsxChild(
      child: N,
      out: FlatChild[],
      elemIdxRef: { value: number },
      recurse: (kids: N[]) => void,
    ): void {
      if (child.type === 'JSXText') {
        const raw = child.value ?? child.raw ?? ''
        const cleaned = cleanJsxText(raw)
        if (cleaned) pushText(out, escapeHtmlText(cleaned))

        return
      }
      if (child.type === 'JSXElement') {
        // A component child is MOUNTED into the clone, not baked — so it does
        // not consume an element index (the ref walks address baked elements).
        if (tplComponentChildren && isAbsorbableComponentChild(child)) {
          out.push({ kind: 'component', node: child })
          return
        }
        out.push({ kind: 'element', node: child, elemIdx: elemIdxRef.value++ })
        return
      }
      if (child.type === 'JSXExpressionContainer') {
        const expr = child.expression
        if (expr && expr.type !== 'JSXEmptyExpression') {
          // A LITERAL expression child — `{"t"}`, `{54}`, `{null}` — bakes into
          // the template exactly like plain JSX text. It used to emit a `<!>`
          // placeholder + `_setChildAt(parent, p, "t")`: a runtime call per
          // literal on every mount, and — because the server renders the same
          // literal as plain text with no range markers — the ONE shape that
          // made the compiled-template adopt verifier bail on an otherwise
          // adoptable element (78 of 300 root swaps in the compiled-path
          // parity fuzz, none of them anything else). `null`/booleans/
          // `undefined` render nothing on both sides and contribute no node.
          const lit = literalChildText(unwrapTypeLayers(expr))
          if (lit !== null) {
            lens(
              expr.start as number,
              expr.end as number,
              'static-text',
              'baked once into the DOM — never re-renders (a literal)',
            )
            if (lit !== '') pushText(out, escapeLiteralText(lit))
            return
          }
          out.push({ kind: 'expression', expression: expr })
        }

        return
      }
      if (child.type === 'JSXFragment') recurse(jsxChildren(child))
    }

    /** Append template text, merging into a preceding text entry (see FlatChild). */
    function pushText(out: FlatChild[], html: string): void {
      const last = out[out.length - 1]
      if (last !== undefined && last.kind === 'text') last.html += html
      else out.push({ kind: 'text', html })
    }

    function flattenChildren(children: N[]): FlatChild[] {
      const flatList: FlatChild[] = []
      const elemIdxRef = { value: 0 }
      function addChildren(kids: N[]): void {
        for (const child of kids) classifyJsxChild(child, flatList, elemIdxRef, addChildren)
      }
      addChildren(children)

      return flatList
    }

    function analyzeChildren(flatChildren: FlatChild[]): {
      useMixed: boolean
      useMultiExpr: boolean
    } {
      const hasElem = flatChildren.some((c) => c.kind === 'element')
      const hasText = flatChildren.some((c) => c.kind === 'text')
      const exprCount = flatChildren.filter((c) => c.kind === 'expression').length
      // A component child does NOT count toward MIXED, because it can no longer
      // be in a position where it would have to: `processChildren` bails the
      // whole element unless the components form a TRAILING run preceded only
      // by baked elements (`absorbsComponentChildren`), and in that shape
      // appending in source order already lands every component after all baked
      // content. That is also the whole win — the `<!>` placeholder variant
      // measured 4.24ms against the append variant's 3.94ms, because 2,046
      // placeholder comments get cloned and then removed, AND it emitted a
      // template containing a comment, which hydration refuses to adopt.
      // `useMixed` triggers placeholder-based positional mounting (each
      // dynamic child gets a `<!>` comment slot in the template that
      // `replaceChild`-replaces at mount). It must fire whenever ≥2 of
      // {element, text, expression} are interleaved — otherwise dynamic
      // text nodes added via `appendChild` land after all static
      // template content, breaking source-order rendering for shapes
      // like `<p>foo {x()} bar</p>` (rendered "foo  barX" instead of
      // "foo X bar"). Discovered by Phase B2's whitespace tests.
      const present = (hasElem ? 1 : 0) + (hasText ? 1 : 0) + (exprCount > 0 ? 1 : 0)

      return { useMixed: present > 1, useMultiExpr: exprCount > 1 }
    }

    function attrIsDynamic(attr: N, tag: string): boolean {
      if (attr.type !== 'JSXAttribute') return false
      const name = jsxAttrName(attr)
      // A key is never written to the element (the root's rides on the item),
      // so it needs no element ref.
      if (name === 'key') return false
      if (name === 'ref') return true
      if (EVENT_RE.test(name)) return true
      // `<select value="…">` (plain string form, PZ-09): always emitted as a
      // deferred property bind line (never baked) — the element needs a
      // phase-1 ref so the deferred line doesn't re-walk a mutated sibling
      // chain.
      // A string the runtime guard decides on is a bind line too.
      if (
        isStringLiteral(attr.value) &&
        (((tag === 'select' || tag === 'textarea') && name === 'value') ||
          literalNeedsGuard(name, attr.value.value))
      )
        return true
      if (!attr.value || attr.value.type !== 'JSXExpressionContainer') return false
      const expr = attr.value.expression
      if (!expr || expr.type === 'JSXEmptyExpression') return false
      // Aligned with the emit path: any shape staticAttrToHtml bakes into the
      // template HTML (or semantically omits) needs NO element ref. A
      // misaligned prescan allocated vestigial `__eN` refs for shapes the
      // emitter then baked (`id={(231)}`), shifting sibling ref-chains.
      // Every other shape is a bind line, a static one too (`<select value={…}>`
      // (PZ-09), a literal left to the runtime guard), so the element needs one.
      return staticAttrToHtml(expr, name, tag) === null
    }

    /**
     * Does this element's FLATTENED child list contain an absorbed COMPONENT?
     *
     * Mirrors `flattenChildren`'s fragment recursion at any depth, and — like
     * it — does NOT descend into nested ELEMENTS, which own their own refs.
     * The direct-children-only version of this check disagreed with the emit
     * for a fragment-wrapped child: the element got no phase-1 ref, so its
     * `_mountChild` received a parent walked in phase 2, after a preceding
     * `_setChildAt`/`_mountSlot` had already removed the node that walk starts
     * from — i.e. `null`.
     */
    function absorbsComponentChild(node: N): boolean {
      for (const c of jsxChildren(node)) {
        if (c.type === 'JSXElement') {
          if (isAbsorbableComponentChild(c)) return true
        } else if (c.type === 'JSXFragment' && absorbsComponentChild(c)) {
          return true
        }
      }

      return false
    }

    function childrenHaveExpression(children: N[]): boolean {
      return children.some(
        (c: N) =>
          (c.type === 'JSXExpressionContainer' &&
            c.expression &&
            c.expression.type !== 'JSXEmptyExpression') ||
          (c.type === 'JSXFragment' && childrenHaveExpression(jsxChildren(c))),
      )
    }

    function elementHasDynamic(node: N): boolean {
      const nodeTag = jsxTagName(node)
      if (jsxAttrs(node).some((a: N) => attrIsDynamic(a, nodeTag))) return true
      if (!isSelfClosing(node)) {
        // Looks THROUGH fragments: `<b><i/><>{x}</></b>` flattens to a
        // placeholder child of `<b>` at emit time, so `<b>` must hold a
        // phase-1 const exactly as if the expression were written bare —
        // otherwise its walk is inlined into the phase-2 `_setChildAt` /
        // `_mountSlot` line and evaluated AFTER an earlier placeholder was
        // replaced (`_setChildAt(__p0.nextSibling, …)` with `__p0` already
        // detached: `null.replaceChild`). Found by the compiled-path parity
        // fuzz; the same predicate on the same (flattened) input the emit uses.
        if (childrenHaveExpression(jsxChildren(node))) return true
        // PZ-08: an absorbed component child emits a phase-2 `_mountChild` /
        // `_mountSlot` line, so this element's own ref MUST be a phase-1
        // const. Without this the walk was inlined into the phase-2 line and
        // evaluated AFTER a preceding `_mountSlot` had removed its `<!>`
        // placeholder — the component mounted inside the previous sibling,
        // or into the `<!--pyreon-->` marker where it vanished silently.
        if (tplComponentChildren && absorbsComponentChild(node)) return true
      }

      return false
    }

    // Strength-reduce `children[N]` / `childNodes[N]` to a firstChild/nextSibling
    // walk. The live HTMLCollection/NodeList indexed getter is measurably slower
    // than direct pointer reads (~3.8% on create-heavy mounts; SolidJS emits the
    // walk form for the same reason). `children[]` (element collection, skips
    // text) maps to `firstElementChild`/`nextElementSibling`; `childNodes[]`
    // (node list) maps to `firstChild`/`nextSibling`. Falls back to the indexed
    // form past 8 hops, where the chained reads outweigh the getter overhead.
    /**
     * The fully-expanded pointer walk to child `idx` of `base` — the stable
     * IDENTITY of that node, used as the memo key regardless of which shorter
     * expression is ultimately emitted for it. `base` must already be canonical
     * (run it through `canonicalBase` first).
     */
    function canonicalWalk(base: string, idx: number, mixed: boolean): string {
      // COMPACT key: one `/c<idx>` (childNodes walk) or `/e<idx>` (element walk)
      // segment per tree level. The fully-expanded dotted walk grew by one
      // segment per SIBLING, so building, hashing and prefix-splitting it cost
      // O(position) per child and O(n^2) per template. `chainFromCaptured`
      // renders the dotted form only for the part it emits. Mirrors the Rust
      // `canonical_walk`.
      return `${base}${mixed ? '/c' : '/e'}${idx}`
    }

    function childNodeAccessor(parentRef: string, idx: number, mixed: boolean): string {
      const canonical = canonicalWalk(canonicalBase(parentRef), idx, mixed)
      // Chaining off an already-captured node is what makes a K-child template
      // O(K) instead of O(K²) — but it does NOT override the indexed-getter
      // cutoff, it just gets measured against it. `hops` is the count AFTER
      // shortening, so a chain that lands within 8 sibling steps wins even at a
      // large `idx` (index 9 reached in one hop from a captured index 8), while
      // a chain that would still need a long walk falls through to `children[]`
      // exactly as before.
      const { expr, hops } = chainFromCaptured(canonical)
      if (hops > 8) {
        // The live HTMLCollection/NodeList indexed getter is measurably slower
        // than direct pointer reads (~3.8% on create-heavy mounts; SolidJS emits
        // the walk form for the same reason) — but past 8 hops the chained reads
        // outweigh the getter overhead.
        const indexed = mixed
          ? `${parentRef}.childNodes[${idx}]`
          : `${parentRef}.children[${idx}]`
        canonicalOf.set(indexed, canonical)
        return indexed
      }
      // Record what this (possibly shortened) expression stands for, so a caller
      // that turns it into a const (`resolveElementVar`) still keys on the
      // canonical walk rather than on the shortened text.
      // The compact key never equals an emitted expression, so always record it.
      canonicalOf.set(expr, canonical)

      return expr
    }

    /**
     * A conditional child (`{T ? A : B}`, `{T && A}`) as a `_cond` branch
     * primitive instead of `_mountSlot(() => (…))`: one boundary on the test
     * that keeps the mounted branch while the test's truthiness holds (runtime
     * `_cond`). Emitted ONLY when evaluating each branch provably makes no
     * eager reactive read (`condArm`), because a branch is built once per flip,
     * untracked; anything else keeps the `_mountSlot` emit. Encodings:
     *   - test: a bare signal/accessor call passes the function itself, with
     *     `_bindText`'s receiver rule (`tryDirectSignalRef`: `row.done()` →
     *     `row.done`, receiver `row`); anything else a thunk.
     *   - branch: a fully static single-root element → its template HTML
     *     string; a nullish/boolean literal → `null`; the false side of `&&` →
     *     `0` (the test's own falsy value renders, as `{0 && <X/>}` shows `0`);
     *     any other pure branch → a thunk over its walked hole.
     * Returns false (nothing emitted, nothing registered) when the shape does
     * not qualify. Mirrors `emit_cond_child` in native/src/lib.rs.
     */
    /**
     * `{() => (T ? A : B)}` — the documented reactive idiom — is the same
     * conditional as `{T ? A : B}`: an arrow with no parameters and an
     * expression body is lowered by its body. Mirrors the Rust `cond_expr`.
     */
    function condChildExpr(childExpr: N): N {
      const value = accessorValue(childExpr)

      return value ? unwrapTypeLayers(value) : childExpr
    }

    function emitCondChild(expr: N, parentRef: string, childNodeIdx: number, sole: boolean): boolean {
      const amp = expr.type === 'LogicalExpression' && expr.operator === '&&'
      if (!amp && expr.type !== 'ConditionalExpression') return false
      const test: N = amp ? expr.left : expr.test
      const cons: N = amp ? expr.right : expr.consequent
      const alt: N | null = amp ? null : expr.alternate
      if (!isDynamic(test) || containsJSXInExpr(test)) return false
      const a = condArm(cons)
      if (a === null) return false
      const b = alt === null ? '0' : condArm(alt)
      if (b === null) return false
      // Both arms qualify: from here on the emit is committed (holes register).
      const t = unwrapTypeLayers(test)
      const direct = tryDirectSignalRef(t, true)
      const useDirect = direct !== null && (!direct.isMember || direct.receiver !== null)
      const receiver = useDirect ? direct.receiver : null
      const armArg = (arm: string | N): string => {
        if (typeof arm === 'string') return arm
        condArms.add(arm)

        return takeEarly(`() => (${registerHole(arm)})`, arm, true)
      }
      const args = [useDirect ? direct.ref : `() => (${sliceExpr(t)})`, armArg(a), armArg(b), parentRef]
      used.add('_cond')
      args.push(hoistPlaceholderRef(parentRef, childNodeIdx))
      if (receiver) args.push(sole ? '1' : '0', receiver)
      else if (sole) args.push('1')
      bindLines.push(`const ${nextDisp()} = _cond(${args.join(', ')})`)

      return true
    }

    /**
     * @param sole - This child is the element's SOLE meaningful JSX child by the
     *   SSR emit's own predicate (`ssrSoleChild`) — the construct for which
     *   runtime-server elides the `<!--$-->` range markers (`_escSole`). The
     *   client emit must derive it from the SAME predicate, never from the
     *   flattened node list: `{null}{acc}` and `<>{acc}</>` render no node for
     *   the sibling, so the flat list reads them as sole while SSR marks them.
     *   It decides two things — the `sole` flag handed to `_mountSlot`, and
     *   whether a lone reactive text may take the `firstChild` fast form.
     */
    function processOneChild(
      child: FlatChild,
      varName: string,
      parentRef: string,
      useMixed: boolean,
      useMultiExpr: boolean,
      childNodeIdx: number,
      sole: boolean,
    ): string | null {
      if (child.kind === 'text') return child.html
      // Emitted only for the sole shape, so every other slot's emit is
      // byte-identical to before. See `_mountSlot` in runtime-dom for why the
      // runtime cannot decide this itself.
      const soleArg = sole ? ', true' : ''
      if (child.kind === 'component') {
        // The component's own source range is PRESERVED as a hole rather than
        // sliced. Slicing would emit the raw text and silently drop every
        // transformation the walk applies inside it — `_rp` wrapping on its
        // props (so a signal-driven prop freezes) and any nested `_tpl`. That cost 6 of 26 `ui-showcase-regression`
        // specs when this emit sliced. The hole is walked by `tryTemplateEmit`
        // and spliced back in by the bracketed replacement.
        const d = nextDisp()
        const vnode = takeEarly(registerHole(child.node), child.node)
        // Always the APPEND path. A component only reaches here in the
        // `[element*][component+]` shape (`processChildren` bails every other
        // one), where nothing baked follows it — so appending in source order
        // is already the right position and no placeholder comment is needed.
        // The `<!>` + `_mountSlot` variant this replaces was correct but
        // unadoptable: a template containing a comment is refused by
        // `templateSignature`, so the subtree cloned and swapped.
        used.add('_mountChild')
        bindLines.push(`const ${d} = _mountChild(${vnode}, ${parentRef}, null)`)

        return ''
      }
      if (child.kind === 'element') {
        const childAccessor = useMixed
          ? childNodeAccessor(parentRef, childNodeIdx, true)
          : childNodeAccessor(parentRef, child.elemIdx, false)

        return processElement(child.node, childAccessor)
      }
      // A lone text expression that SSR does NOT treat as sole (`{null}{n()}`,
      // `<>{n()}</>`) arrives MARKED, so it needs the `_textSlot` placeholder
      // form that adopts a marked range; the `firstChild` fast form would make
      // the verifier refuse the whole template (one text node expected, three
      // nodes found) and rebuild it.
      const needsPlaceholder = useMixed || useMultiExpr || !sole
      // PZ-05 fix: TS type-only layers (`as T` / `satisfies T` / `!`) and
      // parens are value-transparent — unwrap BEFORE classification so
      // `{(() => x()) as never}` classifies (and emits) identically to
      // `{() => x()}`. Pre-fix the wrapped accessor fell through to the
      // STATIC bake arm and stringified the function SOURCE into the DOM
      // (`textContent = (() => x()) as never`). Same helper the signal
      // auto-call pass uses for its "parens/TS-layer transparent" contract.
      const childExpr = unwrapTypeLayers(child.expression)
      const { expr, isReactive } = unwrapAccessor(childExpr)
      // An expression child that BUILDS JSX (`items.map((x) => <li/>)`,
      // `cond() ? <a/> : <b/>`, `{() => …}`) is a PRESERVED hole, walked in
      // place by `tryTemplateEmit` exactly like an absorbed component child —
      // never a source slice. A slice is raw text the walk never visits, so
      // every element inside it fell to `jsx()` at runtime, and the client
      // compiled it differently from the SSR emit, which walks the same
      // expression (`clientWalksHole`). See "Template holes are walked" in the
      // internals guide. A hole in SVG/MathML content (`inForeignContent`) is
      // preserved and walked too, but its JSX keeps the h() path
      // (`hPathHoles`), exactly as `wrapWalked` keeps an h()-path child's.
      const tplWalk = clientWalksHole(findParent(child.expression))
      const walk = tplWalk || containsJSXInExpr(childExpr)
      const holeArg = (accessor: boolean): string => {
        if (!tplWalk) hPathHoles.add(childExpr)
        // A function child IS the slot's accessor: preserve it whole.
        if (childExpr.type === 'ArrowFunctionExpression' || childExpr.type === 'FunctionExpression')
          return registerHole(childExpr)
        const h = registerHole(childExpr)

        // The hole is an argument, so a comma expression keeps its brackets (see `sliceExpr`).
        return accessor ? `() => (${h})` : childExpr.type === 'SequenceExpression' ? `(${h})` : h
      }
      // A slot's argument: an accessor is live, anything else is a plain value.
      const slotValue = (text: string, live: boolean): string => takeEarly(text, childExpr, live)
      // Round 9 fix: a bare `{el}` where `el` is an element-valued binding
      // (`const el = <X/>`) must be MOUNTED via _mountSlot, not text-coerced
      // via createTextNode (which stringifies the NativeItem). Same emission
      // as the children-slot path; _mountSlot handles every child type.
      const isElementValuedIdent =
        (childExpr.type === 'Identifier' && elementVars.has(childExpr.name)) ||
        (!isReactive && IDENT_RE.test(expr) && elementVars.has(expr))
      if ((!walk && isChildrenExpression(childExpr, expr)) || isElementValuedIdent) {
        used.add('_mountSlot')
        const placeholder = hoistPlaceholderRef(parentRef, childNodeIdx)
        const d = nextDisp()
        // Wrap a DYNAMIC children expression (`props.children` — a prop read)
        // in an accessor, exactly as the h()/SSR emit does via `shouldWrap`.
        // Passing it BARE handed `_mountSlot` the CHILD's own accessor as the
        // slot's accessor: one reactive level on the client where the SSR
        // markup carried two (`<!--$--><!--$-->…<!--/$--><!--/$-->`), so
        // hydration adopted the outer range and mis-walked the inner one —
        // the child's text mounted a second time beside its server node —
        // and a reactive `children` prop was frozen at bind time. The
        // predicate is shared with the h() path so the two emits cannot
        // disagree again; a static local `children` stays bare on both. An
        // ELEMENT-valued const (`const el = <div/>` … `{el}`) is deliberately
        // NOT wrapped: a VNode is never an accessor, hydration's literal branch
        // walks the server range for it already, and its prop-derived class
        // stays reactive through the inlined element (r15 specs).
        const slotArg =
          isChildrenExpression(childExpr, expr) && shouldWrap(childExpr) ? `() => (${expr})` : slotValue(expr, false)
        bindLines.push(`const ${d} = _mountSlot(${slotArg}, ${parentRef}, ${placeholder}${soleArg})`)

        return '<!>'
      }
      // PZ-02 fix: a call to an in-file JSX-returning helper (`{cell(x)}`,
      // incl. the accessor form `{() => cell(x)}`) must be MOUNTED via
      // `_mountSlot`, not bound as reactive TEXT — pre-fix it emitted
      // `_bind(() => { __t0.data = cell(x) })`, stringifying the returned
      // VNode to "[object Object]" (SSR mounts the shape correctly, so this
      // also removes a guaranteed SSR↔client mismatch). Always wrapped in an
      // accessor: args reading signals re-render the slot
      // (`_mountSlot(() => cell(sig()), …)` re-runs like any reactive slot),
      // and a call is always dynamic. Cross-file callees are NOT routed —
      // see `jsxFnVars`.
      if (isJsxHelperCall(childExpr)) {
        used.add('_mountSlot')
        const placeholder = hoistPlaceholderRef(parentRef, childNodeIdx)
        const d = nextDisp()
        const slotArg = walk ? slotValue(holeArg(true), true) : `() => (${expr})`
        bindLines.push(`const ${d} = _mountSlot(${slotArg}, ${parentRef}, ${placeholder}${soleArg})`)

        return '<!>'
      }
      // Element-conditional / inline-JSX child (`{cond() ? <A/> : <B/>}`,
      // `{n() && <List/>}`): route through `_mountSlot` so the wrapper keeps
      // the `_tpl` fast path. `_mountSlot` → `mountChild` → `mountReactive`
      // handles a reactive element-returning accessor (disposal + swap on
      // signal change), same machinery the element-valued-const path uses.
      // Reactive bodies are wrapped back into an accessor so the boundary is
      // reactive; a static element-conditional is passed bare (mounts once).
      // Direct JSX in a container (`{<span/>}`) bails the template upstream
      // (countChildForTemplate) and keeps the static-hoist path — but the
      // TYPE-WRAPPED form (`{(<span/>) as never}`) reaches here (the count
      // sees the wrapper node) and routes through `_mountSlot` on the
      // unwrapped slice.
      const exprIsDirectJSX = childExpr.type === 'JSXElement' || childExpr.type === 'JSXFragment'
      const wasTypeWrapped = childExpr !== child.expression
      if (containsJSXInExpr(childExpr) && (!exprIsDirectJSX || wasTypeWrapped)) {
        if (tplWalk && isReactive && emitCondChild(condChildExpr(childExpr), parentRef, childNodeIdx, sole)) return '<!>'
        used.add('_mountSlot')
        const placeholder = hoistPlaceholderRef(parentRef, childNodeIdx)
        const d = nextDisp()
        const slotArg = slotValue(walk ? holeArg(isReactive) : isReactive ? `() => (${expr})` : expr, isReactive)
        bindLines.push(`const ${d} = _mountSlot(${slotArg}, ${parentRef}, ${placeholder}${soleArg})`)

        return '<!>'
      }
      const cx = childExpr
      if (isReactive) {
        lens(
          cx.start as number,
          cx.end as number,
          'reactive',
          'live — this text re-renders whenever its signals change',
        )

        return emitReactiveTextChild(
          expr,
          childExpr,
          varName,
          parentRef,
          childNodeIdx,
          needsPlaceholder,
        )
      }
      lens(
        cx.start as number,
        cx.end as number,
        'static-text',
        'baked once into the DOM — never re-renders (no signal read here)',
      )

      return emitStaticTextChild({ text: expr, node: childExpr }, varName, parentRef, childNodeIdx, needsPlaceholder)
    }

    function processChildren(
      el: N,
      varName: string,
      accessor: string,
    ): { html: string; isHole: boolean } | null {
      // Text fusion (see `fuseTextChildren`): ONE accessor child in the
      // sole-dynamic-text form — `' '` baked, `.firstChild` bound — the shape
      // hydration adopts without a marker in sight.
      const fused = fuseTextChildren(el, false, false, takeEarly)
      if (fused !== null) {
        const html = emitFusedTextChild(fused, varName, accessor === '__root' ? '__root' : varName)
        return { html, isHole: false }
      }
      // All-static mix (see `fuseTextChildren`'s `allowStatic`): the sole static
      // child shape — empty element, one `_setChild`.
      const fusedStatic = fuseTextChildren(el, true, false, takeEarly)
      if (fusedStatic !== null) {
        domHelpers.add('_setChild')
        // `_fuse` returns an accessor when a part may be a function, so the
        // `_setChild` may bind live and its disposer is template-owned.
        const mayBind = jsxChildren(el).some(
          (c: N) =>
            c.type === 'JSXExpressionContainer' &&
            c.expression &&
            c.expression.type !== 'JSXEmptyExpression' &&
            !isPlainChildNode(c.expression),
        )
        pushStaticSetter(`_setChild(${varName}, ${fusedStatic})`, mayBind)
        return { html: '', isHole: false }
      }
      const flatChildren = flattenChildren(jsxChildren(el))
      const hasComponent = flatChildren.some((c) => c.kind === 'component')
      // Re-derived from the SAME predicate on the SAME input the prescan used,
      // so this can only fire if the two ever disagree — in which case bailing
      // is the safe outcome, not the emit of a shape the prescan did not price.
      if (hasComponent && !absorbsComponentChildren(jsxChildren(el))) return null
      const { useMixed, useMultiExpr } = analyzeChildren(flatChildren)
      // The SSR emit's sole-child verdict, on the element's UNFLATTENED JSX
      // children — the one predicate both emits must share (see processOneChild).
      const ssrSole = ssrSoleChild(el)
      const ssrSoleExpr =
        ssrSole !== null && ssrSole.type === 'JSXExpressionContainer' ? ssrSole.expression : null
      const parentRef = accessor === '__root' ? '__root' : varName
      let html = ''
      let childNodeIdx = 0
      for (const child of flatChildren) {
        const childHtml = processOneChild(
          child,
          varName,
          parentRef,
          useMixed,
          useMultiExpr,
          childNodeIdx,
          child.kind === 'expression' && ssrSoleExpr !== null && child.expression === ssrSoleExpr,
        )
        if (childHtml === null) return null
        html += childHtml
        childNodeIdx++
      }
      // MOUNT HOLE. This element's TRAILING children are absorbed COMPONENTs
      // taking the append path, so the template ends short and the rest is
      // filled at mount by `_mountChild` calls. Declaring that lets hydration
      // adopt the element: its SSR counterpart holds the components' real
      // output, which the adopt verifier would otherwise read as extra elements
      // and reject. See runtime-dom `template.ts` (MOUNT HOLES) for the
      // consuming half.
      //
      // The hole needs NO extent marker and adds NO SSR bytes, because it is
      // always TRAILING: everything from the last baked child to the element's
      // own closing tag belongs to it. How many baked children precede it is
      // not stated here either — the runtime reads it off the template element
      // itself (`el.children.length`), so there is no count to keep in sync.
      //
      // Stated per ELEMENT and carried ON that element rather than as an index
      // or a path, so the declaration can never be attributed to a different
      // element than the one it was computed for.
      const isHole = !useMixed && hasComponent

      return { html, isHole }
    }

    function processElement(el: N, accessor: string): string | null {
      const tag = jsxTagName(el)
      if (!tag) return null
      const varName = resolveElementVar(accessor, elementHasDynamic(el))
      // Bind lines deferred past this element's children lines (today only
      // `<select value>` — see processAttrs). Appended AFTER processChildren
      // so a `_mountSlot`-mounted option list exists before `el.value` runs.
      const deferredLines: string[] = []
      const elementRefs: string[] = []
      const htmlAttrs = processAttrs(el, varName, tag, deferredLines, elementRefs)
      // Children are processed BEFORE the opening tag is assembled, because
      // whether this element is a mount hole is only known once its children
      // are classified. Bind-line ORDER is unaffected — `processAttrs` has
      // already run — and building a string later is a pure operation.
      let childHtml = ''
      let isHole = false
      if (!isSelfClosing(el)) {
        const res = processChildren(el, varName, accessor)
        if (res === null) return null
        childHtml = res.html
        isHole = res.isHole
      }
      // dangerouslySetInnerHTML declaration (see TPL_HTML_ATTR). Baked only
      // when the template gives this element NO body of its own: a baked
      // child or a mount hole means the element's content is owned by
      // something else and mixing the two claims is the broken shape the
      // runtime's defensive re-check refuses anyway.
      const hasDsi = jsxAttrs(el).some(
        (a) =>
          a.type === 'JSXAttribute' && jsxAttrName(a) === 'dangerouslySetInnerHTML',
      )
      const isHtmlEl = hasDsi && childHtml === '' && !isHole
      let html = `<${tag}${htmlAttrs}${isHole ? ` ${TPL_HOLE_ATTR}` : ''}${isHtmlEl ? ` ${TPL_HTML_ATTR}` : ''}>${childHtml}`
      if (deferredLines.length > 0) bindLines.push(...deferredLines)
      if (elementRefs.length > 0) refTail.push(...elementRefs)
      if (!VOID_ELEMENTS.has(tag)) html += `</${tag}>`

      return html
    }

    const html = processElement(node, '__root')
    if (html === null) return null

    for (const name of used) domHelpers.add(name)
    if (needsCxImport) needsCxImportGlobal = true
    if (needsRenderEffect) needsRenderEffectImportGlobal = true

    const escaped = html.replace(/\\/g, '\\\\').replace(/"/g, '\\"')

    if (reactiveBindExprs.length > 0) {
      needsBindImportGlobal = true
      const combinedName = nextDisp()
      const combinedBody = reactiveBindExprs.join('; ')
      bindLines.push(`const ${combinedName} = _bind(() => { ${combinedBody} })`)
    }
    // An attribute may show what a call in the content changes, when that stands above.
    if (attributeLines.length > 0 && fileDoings().placesCallsAbove(node)) {
      const others = bindLines.filter((line) => !attributeLines.includes(line))
      bindLines.splice(0, bindLines.length, ...others, ...attributeLines)
    }
    if (refTail.length > 0) bindLines.push(...refTail)

    if (holesOut) holesOut.push(...holeNodes)

    // Third argument of `_tpl`, a bit set: 1 = late (built where it is mounted, see
    // `isMountedAtOnce` and `isBuiltHere`), 8 = something stands in front of it in the
    // fragment that is the root, 128 = rooted at a tag HTML shares with SVG, built here
    // for a place in HTML (`isShownInHtml`): it is HTML, and the bit is for the warning.
    //
    // `_tplNs` makes what has a namespace to think of, and only an app that has such an
    // element carries it. It takes these bits too: 2 = rooted at a bare SVG element (parsed
    // inside an `<svg>` wrapper by the runtime — see `SVG_ROOT_TAGS`), 4 = rooted at a bare
    // MathML element (inside a `<math>` wrapper — see `MATHML_ROOT_TAGS`), 16 = something
    // is mounted into an `<svg>` or `<math>` in it (`mountsInForeign`), 64 = rooted at a tag
    // HTML shares with SVG, whose namespace is that of the parent it goes into
    // (`TPL_PLACED`, #5285).
    //
    // A KEYED root passes its key as the fourth argument and is always late: a
    // reconciler (a keyed `.map()`) or a component reading child keys decides
    // when it mounts. A keyed `.map()` re-runs its callback for every row on each
    // change and mounts only the new keys.
    const keyArg = rootKeyArg(node)
    const isLate = keyArg !== '' || (late && !isBuiltHere(node))
    // The server's first node of the component or the row is not the one of this element then.
    const isBehind = !isLate && isRootPart(node) && partsInFront(node).some(showsSomething)
    const nsFlag = rootFlag(node)
    const isHtml = !isLate && nsFlag === TPL_PLACED && isShownInHtml(node)
    const isStatic = refLines.length === 0 && bindLines.length === 0 && disposerNames.length === 0
    const mountsFlag = !isStatic && /<(svg|math)\b/.test(html) && mountsInForeign(node, false) ? TPL_MOUNTS_IN : 0
    const tplFlags = (isLate ? 1 : isBehind ? 8 : 0) | (isHtml ? TPL_SHOWN_IN_HTML : nsFlag) | mountsFlag
    const remountArg = (tplFlags !== 0 ? `, ${tplFlags}` : '') + lateKeyArg(node)
    const helper = (nsFlag !== 0 && !isHtml) || mountsFlag !== 0 ? '_tplNs' : '_tpl'
    if (isStatic) return { helper, text: `${helper}("${escaped}", () => null${remountArg})` }

    // Phase 1 (pristine-clone ref captures) BEFORE phase 2 (mutations/
    // bindings) — see the buildTemplateCall header comment.
    //
    // Append `;` to every line so ASI can't merge consecutive statements
    // when the next line starts with `(`, `[`, etc.
    // Concrete bug shape (pre-fix): a child element with `hasDynamic=true`
    // emits `const __e0 = __root.children[N]` followed by a ref-callback
    // line `((el) => { x = el })(__e0)`. JS does NOT insert ASI here
    // because `__root.children[N]((el) => ...)` is a valid expression,
    // so the parser merges them into a single function call:
    //   `const __e0 = __root.children[N]((el) => ...)(__e0)`
    // — calling `children[N]` as a function with the arrow as argument,
    // and self-referencing `__e0` before assignment. Adding the `;`
    // terminates each statement deterministically. Trailing `;` after
    // a `{...}` block is a harmless empty statement.
    let body = [...refLines, ...bindLines].map((l) => `  ${l};`).join('\n')
    if (disposerNames.length === 1) {
      // Single-binding fast path: return the disposer DIRECTLY instead of
      // allocating a wrapper closure `() => { d() }` per template instance.
      // `_bind` / `_bindText` / `_bindDirect` always return a disposer function
      // (never null — see template.ts), so this is equivalent minus one closure
      // allocation per instance. For the dominant `<For>`-row shape (a sole
      // reactive text child) that's one fewer closure + retained scope per row.
      body += `\n  return ${disposerNames[0]}`
    } else if (disposerNames.length > 0) {
      // A runtime helper builds the combined cleanup, NOT an arrow here: an
      // arrow created inside the bind function chains its context to the
      // component function's, so it kept the component's props and captured
      // locals alive for the template's lifetime (runtime-dom `_dispose2`).
      if (disposerNames.length <= 4) {
        const helper = `_dispose${disposerNames.length}`
        domHelpers.add(helper)
        body += `\n  return ${helper}(${disposerNames.join(', ')})`
      } else {
        domHelpers.add('_disposeN')
        body += `\n  return _disposeN([${disposerNames.join(', ')}])`
      }
    } else {
      body += '\n  return null'
    }

    // All holes go with the values that are taken, so they stay in source order for the walk.
    body = body.replace(VALUE_TOKEN, (_, i: string) => (early ? values[Number(i)]!.use : values[Number(i)]!.text))
    const call = `${helper}("${escaped}", (__root) => {\n${body}\n}${remountArg})`

    return { helper, text: early ? handOver(call, values.map((v) => v.arg)) : call }
  }

  /**
   * The source text of `expr` as an emitted expression. A sequence
   * expression is re-wrapped in parentheses: the parser gives
   * `attr={(a, b)}` as a bare SequenceExpression, and every sink puts the
   * text in an argument list (`_setAttr(el, "x", a, b)` passed `a` and
   * dropped `b`) or an arrow body (#5215). Mirrors `slice_expr` in lib.rs.
   */
  function sliceExpr(expr: N): string {
    const text = sliceExprText(expr)

    return expr.type === 'SequenceExpression' ? `(${text})` : text
  }

  function sliceExprText(expr: N): string {
    let result: string
    if (propDerivedVars.size > 0 && accessesProps(expr)) {
      const start = expr.start as number
      const end = expr.end as number
      const signalIdents =
        signalVars.size > shadowedSignals.size ? collectSignalCallIdents(expr) : []

      return resolveIdentifiersInText(code.slice(start, end), start, expr, signalIdents)
    } else {
      result = code.slice(expr.start as number, expr.end as number)
    }

    // Auto-call signal variables: replace bare `x` with `x()` in the expression.
    // Only applies to identifiers that are NOT already being called (not `x()`).
    //
    // No `referencesSignalVar` pre-gate here: that gate skipped nested
    // Arrow/FunctionExpression children, so an expression whose ONLY signal
    // reads sat inside a callback (`{[1,2].map(i => s1 ? "a" : "b")}`) was
    // never rewritten — the bare signal function is always truthy / string-
    // concats its own source. `autoCallSignals` walks the exact reachability
    // itself (shadow-aware, JSX-aware) and returns the text unchanged when
    // nothing needs calling, so the gate bought only a redundant walk.
    if (signalVars.size > 0 && signalVars.size > shadowedSignals.size) {
      result = autoCallSignals(result, expr)
    }

    return result
  }

  /** Check if an expression references any tracked signal variable. */
  function referencesSignalVar(node: N): boolean {
    if (isSignalRead(node)) {
      const parent = findParent(node)
      if (isNamePosition(node, parent)) return false
      // signal.X(...) — operating on the signal object (calling a method).
      // Mirrors the same narrow skip in findSignalIdents below.
      if (parent && parent.type === 'MemberExpression' && parent.object === node) {
        const grand = findParent(parent)
        if (grand && grand.type === 'CallExpression' && grand.callee === parent) return false
      }
      if (parent && parent.type === 'CallExpression' && parent.callee === node) return false // already called
      // `sig.set` by reference — the signal's method, not a read of its value.
      if (isSignalMethodRef(node)) return false

      return true
    }
    const kids = childrenMap.get(node)
    if (kids) for (let i = 0; i < kids.length; i++) {
      const child = kids[i]!
      if (child.type === 'ArrowFunctionExpression' || child.type === 'FunctionExpression') continue
      if (referencesSignalVar(child)) return true
    }

    return false
  }

  /** Auto-insert () after signal variable references in the expression source.
   *  Uses the AST to find exact Identifier positions — never scans raw text. */
  // Signal names a scope binds: a same-named inner binding (callback param,
  // nested const, catch/loop var) shadows the signal and must NOT be
  // auto-called (doing so emits `paramValue()` → runtime TypeError).
  function scopeBoundSignals(node: N): string[] {
    // A `const x = signal(...)` re-declaration is itself a signal, not a
    // shadow — leave it for the normal signalVars path.
    const isSignal = (decl: N): boolean => decl.id?.type === 'Identifier' && !!decl.init && isSignalCall(decl.init)

    return scopeBindingNames(node, true, isSignal)?.filter((name) => signalVars.has(name)) ?? []
  }

  /**
   * Exactly-bare signal in a DOM-element binding position stays BARE.
   * Both runtimes treat a callable attr value / child as a reactive
   * accessor (runtime-dom `applyProp` wraps functions in `renderEffect`;
   * runtime-server `renderProp` unwraps them; `mountChild` routes function
   * children through `mountReactive`) — leaving the signal bare yields a
   * FINE-GRAINED binding on that one attr/text node. Auto-calling here
   * would instead read the signal during the enclosing slot/callback
   * evaluation, subscribing the WHOLE slot and remounting the branch on
   * every change (DOM state loss + wasted work). Parens and TS type
   * layers are transparent (`{(s1)}`, `{s1 as T}`). Component attrs and
   * component children are NOT skipped — they go through the `_rp` /
   * accessor-wrap machinery, which expects the call inside its closure.
   *
   * CRITICAL scope limit: the rule applies ONLY to JSX that is RE-EMITTED
   * inside the sliced expression (h-composed at runtime — nested JSX under
   * a `_mountSlot` accessor / callback). A TEMPLATE-path binding slices the
   * bare identifier itself, and its JSXExpressionContainer sits OUTSIDE the
   * slice — there the emitted code assigns the value raw
   * (`t.data = count()` / `setAttribute("title", s1())`), so the call is
   * REQUIRED. Discriminator: the container must lie strictly within
   * [sliceStart, sliceEnd).
   */
  function isBareDomBinding(node: N, sliceStart: number, sliceEnd: number): boolean {
    let cur: N = node
    let parent = findParent(cur)
    while (parent && TYPE_LAYERS.has(parent.type)) {
      cur = parent
      parent = findParent(cur)
    }
    if (!parent || parent.type !== 'JSXExpressionContainer') return false
    // Template-path binding: the container is the slice's own wrapper
    // (outside the sliced range) — the emit needs the VALUE, don't skip.
    if ((parent.start as number) < sliceStart || (parent.end as number) > sliceEnd) return false
    const owner = findParent(parent)
    if (!owner) return false

    return bareBindingOwnerSkips(owner)
  }

  /**
   * Does the JSX position `owner` (the attribute or element holding an
   * exactly-bare signal container) keep the signal bare? A DOM element's
   * attribute or child always; inside a handler/ref slice any element's,
   * component props included: there is no `_rp` machinery in a slice, and the
   * signal itself is the live form (#4797, see `sliceHandlerValue`).
   */
  function bareBindingOwnerSkips(owner: N): boolean {
    if (owner.type === 'JSXAttribute') {
      const opening = findParent(owner)
      if (!opening || opening.type !== 'JSXOpeningElement') return false
      if (inHandlerSlice) return true
      const name = opening.name
      const tag = name?.type === 'JSXIdentifier' ? (name.name as string) : ''

      return tag.length > 0 && !isComponentTag(tag)
    }
    if (owner.type !== 'JSXElement') return false
    if (inHandlerSlice) return true
    const tag = jsxTagName(owner)

    return tag.length > 0 && !isComponentTag(tag)
  }

  /**
   * Exactly-bare signal as a property VALUE of an object literal spread onto a
   * DOM element (`<div {...{ title: count }} />`) stays BARE, for the same
   * reason as `isBareDomBinding`: a DOM prop treats a function as a live
   * accessor. One rule for both element paths — the template's
   * `_applyProps` and the h() path's spread both slice the
   * argument through `sliceExpr`, and this keeps the bare property live on
   * both instead of a one-time read on h(). Mirrored by `dom_spread_obj` in
   * the Rust backend.
   */
  /**
   * A property whose exactly-bare signal value may stay bare in a DOM spread:
   * a NAMED, non-shorthand key that is not `ref` or an `on*` handler. Those
   * values are the listener or the ref itself, so a computed there must be read
   * (a bare `onClick: handlerFor` made the computed the listener). A computed
   * key's name is unknown, so it is read too. Mirrored by
   * `is_dom_spread_value_key` in the Rust backend.
   */
  function isDomSpreadValueKey(prop: N): boolean {
    if (prop.shorthand || prop.computed) return false
    const key = prop.key
    const name =
      key.type === 'Identifier' ? (key.name as string) : typeof key.value === 'string' ? (key.value as string) : ''

    return name !== '' && name !== 'ref' && !EVENT_RE.test(name)
  }

  function isBareDomSpreadValue(node: N): boolean {
    let cur: N = node
    let parent = findParent(cur)
    while (parent && TYPE_LAYERS.has(parent.type as string)) {
      cur = parent
      parent = findParent(cur)
    }
    if (!parent || parent.type !== 'Property' || parent.value !== cur || !isDomSpreadValueKey(parent)) return false
    let obj: N = parent
    let up = findParent(obj)
    if (!up || up.type !== 'ObjectExpression') return false
    obj = up
    up = findParent(obj)
    while (up && TYPE_LAYERS.has(up.type as string)) {
      obj = up
      up = findParent(obj)
    }
    if (!up || up.type !== 'JSXSpreadAttribute') return false
    const opening = findParent(up)
    const name = opening?.type === 'JSXOpeningElement' ? opening.name : null
    const tag = name?.type === 'JSXIdentifier' ? (name.name as string) : ''

    return tag.length > 0 && !isComponentTag(tag)
  }

  function collectSignalCallIdents(expr: N): { start: number; end: number }[] {
    const start = expr.start as number
    const end = expr.end as number
    // Collect signal identifier positions that need auto-calling
    const idents: { start: number; end: number }[] = []
    // Local lexical shadow set — a signal-named binding introduced INSIDE
    // the rewritten expression (callback param, nested const, …) is NOT the
    // signal and must not get `()` (R11: scope-blind rewrite emitted
    // `({x}) => <li>{x()}</li>` → `1()` runtime crash).
    const shadowed = new Set<string>()
    // Identifier nodes that are the WRITE target of an assignment, update or
    // for-in/of head (`i = 2`, `i++`, `[i] = arr`). A target identifier is
    // written, never read: auto-calling it emits `i() = 2` / `i()++`, a syntax
    // error. Member-target objects and computed keys (`a[i] = 1`) stay reads.
    const assignTargets = new Set<N>()

    function findSignalIdents(node: N): void {
      if ((node.start as number) >= end || (node.end as number) <= start) return
      if (node.type === 'SwitchStatement') findSignalIdents(node.discriminant)
      const introduced: string[] = []
      for (const n of scopeBoundSignals(node)) {
        if (!shadowed.has(n)) {
          shadowed.add(n)
          introduced.push(n)
        }
      }
      eachWriteTarget(node, (id) => assignTargets.add(id))
      if (isSignalRead(node) && !shadowed.has(node.name) && !assignTargets.has(node)) {
        const parent = findParent(node)
        if (isNamePosition(node, parent)) return
        // Preserve called signal references through type and optional-chain
        // wrappers; computed keys and call arguments still read signal values.
        if (isSignalCallTarget(node)) return
        // `sig.set` passed by reference — the signal's own method, not a value
        // read. Recorded over the whole member so the edit BINDS it to its
        // signal (`sig.set.bind(sig)`, see `signalEdit`).
        const methodRef = signalMethodRefMember(node)
        if (methodRef) {
          idents.push({ start: node.start as number, end: methodRef.end as number })
          return
        }
        // `{ name }` is key and value in one: `name()` there would be a method.
        if (parent?.type === 'Property' && parent.shorthand) return
        // Exactly-bare DOM attr/child — leave bare for the runtimes'
        // fine-grained accessor treatment (see isBareDomBinding).
        if (isBareDomBinding(node, start, end)) return
        if (isBareDomSpreadValue(node)) return
        idents.push({ start: node.start as number, end: node.end as number })
      }
      if (node.type === 'SwitchStatement') {
        for (const branch of node.cases) findSignalIdents(branch)
      } else forEachChildFast(node, findSignalIdents)
      for (const n of introduced) shadowed.delete(n)
    }
    findSignalIdents(expr)

    return idents
  }

  /**
   * `sig.set` / `sig.update` / … written WITHOUT a call: a reference to the
   * signal's own method (`ref={panel.set}`, `onInput={value.set}`), not a read
   * of a field on the signal's value. Auto-calling it emitted `panel().set`,
   * which is `undefined` (or throws on `null`). Only the Signal / Computed API
   * names are exempt, so `user.name` still reads `user().name`. A CALLED
   * member (`sig.anything(...)`) is handled by `isSignalCallTarget`. An
   * optional chain (`sig?.set`) is the same reference: a known signal is never
   * nullish.
   *
   * The auto-call pass BINDS such a reference (#4356): signal methods live on
   * a shared prototype and read `this`, so the bare member would throw when
   * the runtime calls it detached (`ref`, `on*`, a component callback prop).
   */
  function isSignalMethodRef(node: N): boolean {
    return signalMethodRefMember(node) !== null
  }

  /** The `sig.<method>` member `node` (a known signal) is the object of, or null. */
  function signalMethodRefMember(node: N): N | null {
    let outer = node
    let parent = findParent(outer)
    while (parent && TYPE_LAYERS.has(parent.type)) {
      outer = parent
      parent = findParent(outer)
    }

    return (
      !!parent &&
      parent.type === 'MemberExpression' &&
      parent.object === outer &&
      !parent.computed &&
      parent.property?.type === 'Identifier' &&
      SIGNAL_METHOD_NAMES.has(parent.property.name as string)
        ? parent
        : null
    )
  }

  /**
   * The text an auto-call edit puts before and after its range. A signal read
   * (`count`) gets `()`, and parentheses around it after `new`, which would take
   * that call for its own: `new kinds.Row()` is `new (kinds()).Row()`. A
   * signal-method reference is recorded over the whole member (`panel.set`,
   * `panel?.set`, `(panel as P).set`), so its range is longer than the
   * identifier it starts with, and it gets `.bind(panel)`. Mirrors `signal_edit`
   * in native/src/lib.rs.
   */
  function signalEdit(start: number, end: number): [before: string, after: string] {
    // The identifier ends at the first character no identifier contains:
    // `.` / `?.` / `)` / `!` / a comment or whitespace before `as`.
    const name = /^[^.?)!/\s]*/u.exec(code.slice(start, end))?.[0] ?? ''
    if (start + name.length !== end) return ['', `.bind(${name})`]

    // In `o.new` it is a name. The last dot of a spread is none of a member.
    return /(?:[^\w$.]|\.{3})new\s+$/.test(code.slice(Math.max(0, start - 100), start)) ? ['(', '())'] : ['', '()']
  }

  function isSignalCallTarget(node: N): boolean {
    function outsideTypeLayers(inner: N): N {
      let outer = inner
      let parent = findParent(outer)
      while (parent && (TYPE_LAYERS.has(parent.type) || parent.type === 'ChainExpression')) {
        outer = parent
        parent = findParent(outer)
      }

      return outer
    }
    let target = outsideTypeLayers(node)
    let parent = findParent(target)
    if (parent?.type === 'MemberExpression' && parent.object === target) {
      target = outsideTypeLayers(parent)
      parent = findParent(target)
    }

    return parent?.type === 'CallExpression' && parent.callee === target
  }

  function autoCallSignals(text: string, expr: N): string {
    const start = expr.start as number
    const idents = collectSignalCallIdents(expr)
    if (idents.length === 0) return text

    // Sort by position and insert () after each identifier
    idents.sort((a, b) => a.start - b.start)
    const parts: string[] = []
    let lastPos = start
    for (const id of idents) {
      const [before, after] = signalEdit(id.start, id.end) // auto-call, or bind a method reference
      parts.push(code.slice(lastPos, id.start), before, code.slice(id.start, id.end), after)
      lastPos = id.end
    }
    parts.push(code.slice(lastPos, start + text.length))

    return parts.join('')
  }
}

// ─── Module-scope constants and helpers ─────────────────────────────────────

/** Elements that hold text and no element, in every namespace: the parser reads a comment in the HTML ones as text. */
const TEXT_ONLY_ELEMENTS = new Set(['title', 'textarea'])

/** The letters of the path a hole carries (`ssrNsPath`). */
const SSR_NS_CODES = new Map([
  ['svg', 's'],
  ['math', 'm'],
  ['foreignobject', 'f'],
  ...['mi', 'mn', 'mo', 'ms', 'mtext'].map((tag): [string, string] => [tag, 'i']),
  ['desc', 'd'],
  ['title', 't'],
  ['textarea', 't'],
])

/**
 * Elements whose content the HTML parser reads as RAW TEXT — character
 * references are NEVER decoded inside them (`<script>`/`<style>` and the
 * legacy raw-text set — `<iframe>` is raw text too, but its content is a
 * never-rendered fallback, so it is deliberately NOT here; `<noscript>` is raw text whenever scripting is
 * enabled, which the `<template>` parser's owner document may be). A baked
 * `&lt;` / `&#10;` therefore lands as the LITERAL characters, and an
 * `_ssr` bake mirroring `renderNode`'s full escape would corrupt the same
 * way. Every one of them keeps the h() path, whose `textContent` / raw-text
 * serialization is correct. `<textarea>`/`<title>` are ESCAPABLE raw text
 * (entities decode) and are unaffected: see `TEXT_ONLY_ELEMENTS`.
 */
const RAW_TEXT_ELEMENTS = new Set([
  'script',
  'style',
  'xmp',
  'noembed',
  'noframes',
  'plaintext',
  'noscript',
])

const VOID_ELEMENTS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
])

/**
 * Props the h() path writes as a DOM PROPERTY that has no content attribute
 * under the prop's own (lowercased) name: inner content (`innerHTML`, which the
 * h() path sanitizes, `textContent`, `innerText`), the two that replace the
 * element itself (`outerHTML`, `outerText`, which every renderer refuses), the
 * `default*` reset values (`defaultValue` IS the `value` attribute), media state
 * with no attribute at all, and the two whose attribute is dashed. The template path can only bake a
 * name or hand it to `_setAttr`, and both produce an attribute under the JSX
 * spelling: `innerHTML={html()}` wrote an `innerhtml` attribute instead of
 * (sanitized) content (#4473). An element carrying one BAILS to h(), which owns
 * the property semantics — these props are rare, and most replace the
 * element's children, so the template has nothing to bake. Mirrored by
 * `is_tpl_property_only_attr` in the Rust backend.
 */
/**
 * Every SVG element name (SVG 1.1 and SVG 2, case-sensitive) that is NOT also an
 * HTML element name. A template ROOTED at one of these is SVG content, and its
 * `_tplNs` call carries flag 2 so the runtime parses it inside an `<svg>` wrapper:
 * `innerHTML` runs the HTML parser, which enters SVG foreign content only at a
 * literal `<svg>`, so a string rooted at `<g>` would otherwise parse as inert
 * HTML elements (the `@pyreon/flow` edge bug). The names HTML shares (`a`,
 * `script`, `style`, `title`, `font`) are left out — a template rooted at one is
 * almost always the HTML element — and `svg` opens SVG content by itself. The
 * list has to be complete: a missing name (`feDropShadow` was one) parses as an
 * inert HTML element. Deciding this here keeps the table out of every client
 * bundle. A hole under one of these tags is foreign content (`inForeignContent`).
 * The Rust backend carries the same list (`is_svg_root_tag` in lib.rs).
 */
const SVG_ROOT_TAGS = new Set([
  'altGlyph', 'altGlyphDef', 'altGlyphItem', 'animate', 'animateColor', 'animateMotion',
  'animateTransform', 'circle', 'clipPath', 'color-profile', 'cursor', 'defs', 'desc', 'discard',
  'ellipse', 'feBlend', 'feColorMatrix', 'feComponentTransfer', 'feComposite',
  'feConvolveMatrix', 'feDiffuseLighting', 'feDisplacementMap', 'feDistantLight',
  'feDropShadow', 'feFlood', 'feFuncA', 'feFuncB', 'feFuncG', 'feFuncR', 'feGaussianBlur',
  'feImage', 'feMerge', 'feMergeNode', 'feMorphology', 'feOffset', 'fePointLight',
  'feSpecularLighting', 'feSpotLight', 'feTile', 'feTurbulence', 'filter', 'font-face',
  'font-face-format', 'font-face-name', 'font-face-src', 'font-face-uri', 'foreignObject', 'g',
  'glyph', 'glyphRef', 'hkern', 'image', 'line', 'linearGradient', 'marker', 'mask',
  'metadata', 'missing-glyph', 'mpath', 'path', 'pattern', 'polygon', 'polyline',
  'radialGradient', 'rect', 'set', 'stop', 'switch', 'symbol', 'text', 'textPath', 'tref',
  'tspan', 'use', 'view', 'vkern',
])

/**
 * Every MathML presentation element name (MathML Core and the MathML 3 names)
 * plus the semantics/annotation elements; `math` opens MathML content by itself.
 * A template ROOTED at one of these carries `_tplNs` flag 4 so the runtime parses
 * it inside a `<math>` wrapper, for the reason SVG roots carry flag 2: the HTML
 * parser enters MathML only at a literal `<math>`, so a string rooted at `<mi>`
 * parsed as HTML elements (#5279). The parser then applies MathML's own rules
 * inside the wrapper (the text integration points `mi`/`mo`/`mn`/`ms`/`mtext`
 * and an HTML-encoded `annotation-xml` hold HTML), which is exactly what the
 * browser does with the server's markup under the document's `<math>`. No name
 * here is an HTML or SVG element name, so the root tag alone decides. Content
 * MathML (`apply`, `ci`, `set`, …) is left out: browsers do not render it and
 * some of its names are SVG ones. A hole under one of these tags is foreign
 * content (`inForeignContent`). Mirrored by `is_mathml_root_tag` in lib.rs.
 */
const MATHML_ROOT_TAGS = new Set([
  'annotation', 'annotation-xml', 'maction', 'maligngroup', 'malignmark', 'menclose', 'merror',
  'mfenced', 'mfrac', 'mglyph', 'mi', 'mlabeledtr', 'mlongdiv', 'mmultiscripts', 'mn', 'mo',
  'mover', 'mpadded', 'mphantom', 'mprescripts', 'mroot', 'mrow', 'ms', 'mscarries', 'mscarry',
  'msgroup', 'msline', 'mspace', 'msqrt', 'msrow', 'mstack', 'mstyle', 'msub', 'msubsup', 'msup',
  'mtable', 'mtd', 'mtext', 'mtr', 'munder', 'munderover', 'none', 'semantics',
])

/**
 * The foreign-root bit of a template rooted at `tag`: 2 parses it inside an
 * `<svg>` wrapper, 4 inside a `<math>` wrapper, 0 as HTML.
 */
function foreignRootFlag(tag: string): number {
  return SVG_ROOT_TAGS.has(tag) ? 2 : MATHML_ROOT_TAGS.has(tag) ? 4 : 0
}

/**
 * The HTML elements that end foreign content (the "breakout" start tags of the
 * HTML spec's foreign-content rules; `font` is included whatever its
 * attributes). Written under an SVG or MathML element that is not an
 * integration point, the parser closes the foreign elements and puts the tag
 * AFTER them: in a template string it lands outside the `<svg>` / `<math>`
 * wrapper and `_tpl` drops it, where `h()` keeps it in place. Such an element
 * keeps the h() path (`foreignChildrenBreakOut`). Mirrored by
 * `is_breakout_tag` in lib.rs.
 */
const BREAKOUT_TAGS = new Set([
  'b', 'big', 'blockquote', 'body', 'br', 'center', 'code', 'dd', 'div', 'dl', 'dt', 'em',
  'embed', 'font', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'hr', 'i', 'img', 'li',
  'listing', 'menu', 'meta', 'nobr', 'ol', 'p', 'pre', 'ruby', 's', 'small', 'span', 'strong',
  'strike', 'sub', 'sup', 'table', 'tt', 'u', 'ul', 'var',
])

/** The MathML text integration points: their children are HTML content. */
const MATHML_TEXT_POINTS = new Set(['mi', 'mo', 'mn', 'ms', 'mtext'])

/**
 * How an `<annotation-xml>`'s `encoding` makes the parser treat its children:
 * `html` (a literal `text/html` / `application/xhtml+xml`: an HTML integration
 * point), `foreign` (any other literal, or none) or `dynamic` (an expression or
 * a spread, decided only at runtime, which a template string cannot carry).
 * Mirrors `annotation_encoding` in lib.rs.
 */
function annotationEncoding(node: N): 'html' | 'foreign' | 'dynamic' {
  let kind: 'html' | 'foreign' | 'dynamic' = 'foreign'
  for (const attr of jsxAttrs(node)) {
    if (attr.type === 'JSXSpreadAttribute') return 'dynamic'
    if (attr.type !== 'JSXAttribute' || jsxAttrName(attr) !== 'encoding') continue
    const v = attr.value
    if (!v) kind = 'foreign'
    else if (isStringLiteral(v)) {
      const enc = (v.value as string).toLowerCase()
      kind = enc === 'text/html' || enc === 'application/xhtml+xml' ? 'html' : 'foreign'
    } else kind = 'dynamic'
  }

  return kind
}

/** The lowercase tags of an element's child elements, through fragments. */
function childElementTags(node: N, out: string[] = []): string[] {
  for (const child of jsxChildren(node)) {
    if (child.type === 'JSXFragment') childElementTags(child, out)
    else if (child.type === 'JSXElement') {
      const t = jsxTagName(child)
      if (t && isLowerCase(t)) out.push(t)
    }
  }

  return out
}

/** Tags HTML shares with SVG: their namespace is the parent's (#5285). Mirrors `is_shared_tag`. */
const SHARED_TAGS = new Set(['a', 'font', 'script', 'style', 'title'])

/**
 * Are this element's children parsed as SVG/MathML content, given its own
 * context `foreign`? Integration points return to HTML; a shared tag keeps
 * its parent's context. Mirrors `children_foreign` in lib.rs.
 */
function childrenForeign(node: N, tag: string, foreign: boolean): boolean {
  if (tag === 'foreignObject' || MATHML_TEXT_POINTS.has(tag)) return false
  if (tag === 'annotation-xml') return annotationEncoding(node) !== 'html'
  if (tag === 'svg' || tag === 'math' || SVG_ROOT_TAGS.has(tag) || MATHML_ROOT_TAGS.has(tag)) return true

  return foreign
}

/**
 * Would parsing this element's template string lose a child `h()` keeps?
 * When its children are SVG/MathML content (`foreign`, from `childrenForeign`)
 * a breakout tag (`<g><p>`, `<svg><a><span>`) leaves it; under an
 * `<annotation-xml>` with an expression `encoding` any child but `<svg>` may.
 * Mirrors `foreign_children_break_out` in lib.rs.
 */
function foreignChildrenBreakOut(node: N, tag: string, foreign: boolean): boolean {
  if (!foreign) return false
  const dynamic = tag === 'annotation-xml' && annotationEncoding(node) === 'dynamic'

  return childElementTags(node).some((t) => BREAKOUT_TAGS.has(t) || (dynamic && t !== 'svg'))
}

/**
 * Is something mounted into SVG or MathML content of the template of `node`: an expression or
 * a component? Then that has to know the namespace it goes into. (A spread brings no content:
 * an element of a template that has one has children of its own.) Mirrors `mounts_in_foreign`
 * in lib.rs.
 */
function mountsInForeign(node: N, foreign: boolean): boolean {
  const inner = node.type === 'JSXFragment' ? foreign : childrenForeign(node, jsxTagName(node), foreign)

  return jsxChildren(node).some((child) => {
    if (child.type === 'JSXFragment') return mountsInForeign(child, inner)
    if (child.type === 'JSXElement') return isComponentElement(child) ? inner : mountsInForeign(child, inner)

    return inner && child.type !== 'JSXText' && child.expression?.type !== 'JSXEmptyExpression'
  })
}

/** What makes a template: the call, and the runtime helper it calls. */
interface TemplateCall {
  helper: '_tpl' | '_tplNs'
  text: string
}

/** `_tplNs` flag: something is mounted into SVG or MathML content of the template. */
const TPL_MOUNTS_IN = 16

/** `_tplNs` flag: a shared-tag root built in its parent's namespace (#5285). */
const TPL_PLACED = 64

/** `_tpl` flag: a shared-tag root that is HTML. Development builds warn when it goes into an `<svg>`. */
const TPL_SHOWN_IN_HTML = 128

/**
 * Is the root of the baked HTML of an `__rsCollapse*` call a shared tag that its
 * parent places, by the rule of `rootFlag`: content the parser moves out of SVG
 * makes it HTML. Mirrors `is_placed_html` in lib.rs.
 */
function isPlacedHtml(html: string): boolean {
  const [root, ...inner] = Array.from(html.matchAll(/<([a-z][a-z0-9-]*)/gi), (m) => m[1] as string)

  return root !== undefined && SHARED_TAGS.has(root) && !inner.some((t) => BREAKOUT_TAGS.has(t))
}

const TPL_PROPERTY_ONLY_ATTRS = new Set([
  // Content written as a prop: the JSX runtime puts it into the element.
  'children',
  'innerHTML',
  'textContent',
  'innerText',
  'outerHTML',
  'outerText',
  'defaultValue',
  'defaultChecked',
  'defaultSelected',
  'defaultMuted',
  'currentTime',
  'playbackRate',
  'defaultPlaybackRate',
  'volume',
  'srcObject',
  'acceptCharset',
  'httpEquiv',
])

const JSX_TO_HTML_ATTR: Record<string, string> = {
  className: 'class',
  htmlFor: 'for',
}

const ARIA_PROPERTY_RE = /^aria[A-Z]/

/** The attribute a prop writes: `className` is `class`, `ariaExpanded` is `aria-expanded`. */
function jsxToHtmlAttr(name: string): string {
  if (Object.hasOwn(JSX_TO_HTML_ATTR, name)) return JSX_TO_HTML_ATTR[name] as string

  return ARIA_PROPERTY_RE.test(name) ? `aria-${name.slice(4).toLowerCase()}` : name
}

/**
 * Attributes that take the words `true` and `false`: a boolean on them is
 * written as its word, not as the attribute's presence. A copy of `WORD_ATTRS`
 * in `@pyreon/core`, held equal by `attribute-table-identity.test.ts`.
 */
export const WORD_ATTRS: ReadonlySet<string> = new Set([
  'contenteditable',
  'draggable',
  'preservealpha',
  'spellcheck',
  'value',
  'writingsuggestions',
])

/** Mirrors `isWordAttr` in `@pyreon/core` and `is_word_attr` in lib.rs. */
function isWordAttr(name: string): boolean {
  const lower = name.toLowerCase()

  return lower.startsWith('aria') || WORD_ATTRS.has(lower)
}

// DOM properties whose live value diverges from the content attribute.
// For these, emit property assignment (`el.value = v`) instead of
// `setAttribute("value", v)`. Otherwise the property and attribute drift
// apart in user-driven flows: typing in a controlled <input> updates the
// .value property, but `input.set('')` clearing the signal only resets
// the attribute — the stale typed text stays visible. Same for `checked`
// on checkboxes (presence of the attribute means checked regardless of
// value: `setAttribute("checked", "false")` still checks the box).
const DOM_PROPS = new Set([
  'value',
  'checked',
  'selected',
  'disabled',
  'multiple',
  'readOnly',
  'indeterminate',
])

/**
 * Names the `useX` / `createX` convention (`isFactoryConventionName`) CANNOT
 * reach. Every other stateful callee — `useForm`, `useQuery`, `useRef`,
 * `createContext`, … — is covered by the convention and must NOT be listed
 * here (a name listed in both places is two sources of truth that drift).
 * Locked by `tests/stateful-call-names.test.ts`.
 */
const STATEFUL_CALLS = new Set(['signal', 'computed', 'effect', 'batch', 'defineStore'])

const MADE = 0
const FIXED = 1
const READ = 2
type HandlerSource = typeof MADE | typeof FIXED | typeof READ

/** They call their argument with an item, a value or an error, whatever name the result gets. */
const ITEM_METHODS: ReadonlySet<string> = new Set([
  'map', 'flatMap', 'forEach', 'filter', 'find', 'findIndex', 'findLast', 'findLastIndex', 'some', 'every',
  'reduce', 'reduceRight', 'sort', 'toSorted', 'from', 'then', 'catch', 'finally',
])

function isCapitalized(name: string): boolean {
  const c = name.charCodeAt(0)

  return c >= 65 && c <= 90
}

/**
 * A callee name that follows the framework-wide HOOK / FACTORY naming
 * convention — `useX` or `createX`.
 *
 * The convention is the contract, exactly as it is for `isBrowser()` /
 * `isServer()` in the SSR-guard rules: a `use*` function participates in
 * component setup (it may register lifecycle hooks and effects) and a
 * `create*` function mints STATE. Re-invoking either is never equivalent
 * to reading its result again.
 *
 * This exists because `STATEFUL_CALLS` alone is a hand-maintained name
 * list, and a hand-maintained list of "things that must not be inlined"
 * is a silent-hole generator: every factory nobody thought to add gets
 * re-invoked once per JSX use site, minting a fresh disconnected instance
 * whose signals no binding ever observes. That shipped TWICE — `atlas`'s
 * `createModel` (worked around per-site with `let`, which is folklore the
 * next author cannot be expected to know) and, undetected until the docs
 * site was probed in a real browser, `zero-content`'s `useSearch`, which
 * made the pyreon.dev search overlay dead on every page.
 *
 * Scope note: this widens ONLY the non-inlining decision. A call to an
 * unrecognised callee (`cx(props.a)`, `formatDate(props.d)`) is still
 * inlined and therefore still reactive — narrowing that would trade a
 * silent state bug for a silent staleness bug.
 */
function isFactoryConventionName(name: string): boolean {
  return /^(?:use|create)[A-Z]/.test(name)
}

/**
 * `new` callees whose instances are used as VALUES (formatted, compared by
 * value), so re-constructing one per read is not observable in practice and
 * the prop-derived const stays inlined (and live). Every other `new` mints an
 * identity — a container, controller, observer, socket — and keeps its const.
 * A callee missing here costs reactivity (the const is captured once), never
 * correctness. Mirrors `is_value_constructor` in `native/src/lib.rs`.
 */
function isValueConstructor(callee: N): boolean {
  if (callee?.type === 'Identifier') return callee.name === 'Date' || callee.name === 'URL' || callee.name === 'RegExp'
  return (
    callee?.type === 'MemberExpression' &&
    !callee.computed &&
    callee.object?.type === 'Identifier' &&
    callee.object.name === 'Intl'
  )
}

/** Node types whose evaluation is observable on its own (see `initMintsState`). */
const EFFECTFUL_NODE_TYPES = new Set([
  'ClassExpression',
  'AssignmentExpression',
  'UpdateExpression',
  'AwaitExpression',
  'YieldExpression',
])

/** Does evaluating THIS node (not its children) mint state or have an effect? */
function mintsStateHere(node: N): boolean {
  const t = node.type
  if (t === 'NewExpression') return !isValueConstructor(node.callee)
  if (t === 'UnaryExpression') return node.operator === 'delete'

  return EFFECTFUL_NODE_TYPES.has(t) || isStatefulCall(node)
}

function isStatefulCall(node: N): boolean {
  if (node.type !== 'CallExpression') return false
  const callee = node.callee
  if (callee?.type === 'Identifier')
    return STATEFUL_CALLS.has(callee.name) || isFactoryConventionName(callee.name)
  // `Posts.useSearch(term)` — a feature-object hook. The convention lives on
  // the PROPERTY, so read it there rather than on the object.
  if (
    callee?.type === 'MemberExpression' &&
    !callee.computed &&
    callee.property?.type === 'Identifier'
  )
    return isFactoryConventionName(callee.property.name)

  return false
}

/** Check if a call expression creates a callable reactive value (`signal(...)` or `computed(...)`). */
/**
 * The Signal / Computed API members a `sig.<name>` reference means the signal's
 * OWN method by (see `isSignalMethodRef`). Mirrors `SIGNAL_METHOD_NAMES` in
 * `native/src/lib.rs`.
 */
const SIGNAL_METHOD_NAMES = new Set([
  'set',
  'update',
  'peek',
  'trigger',
  'subscribe',
  'direct',
  'debug',
  'dispose',
])

function isSignalCall(node: N): boolean {
  if (node.type !== 'CallExpression') return false
  const callee = node.callee
  return callee?.type === 'Identifier' && (callee.name === 'signal' || callee.name === 'computed')
}

/** Check if a call expression creates a selector (`createSelector(...)`). */
function isSelectorCall(node: N): boolean {
  if (node.type !== 'CallExpression') return false
  const callee = node.callee
  return callee?.type === 'Identifier' && callee.name === 'createSelector'
}

function isChildrenExpression(node: N, expr: string): boolean {
  if (
    node.type === 'MemberExpression' &&
    !node.computed &&
    node.property?.type === 'Identifier' &&
    node.property.name === 'children'
  )
    return true
  if (node.type === 'Identifier' && node.name === 'children') return true
  if (expr.endsWith('.children') || expr === 'children') return true

  return false
}

function containsJSXInExpr(node: N): boolean {
  if (node.type === 'JSXElement' || node.type === 'JSXFragment') return true
  let found = false
  forEachChild(node, (child) => {
    if (found) return
    if (containsJSXInExpr(child)) found = true
  })

  return found
}

/** `var` belongs to the enclosing function even when declared in a block. */
function collectHoistedVarNames(node: N | undefined, out: string[]): void {
  if (!node) return
  if (
    node.type === 'FunctionDeclaration' ||
    node.type === 'FunctionExpression' ||
    node.type === 'ArrowFunctionExpression' ||
    node.type === 'ClassDeclaration' ||
    node.type === 'ClassExpression'
  ) return
  if (node.type === 'VariableDeclaration' && node.kind === 'var') {
    for (const decl of node.declarations ?? []) collectPatternNames(decl.id, out)
  }
  forEachChild(node, (child) => collectHoistedVarNames(child, out))
}

interface FunctionBinding {
  name: string
  /** The declarator's initializer when the binding is a plain `const x = …`
   * (so callers can apply their "re-declared as the same kind" carve-out);
   * `null` for every other binding form. */
  init: N | null
}

/**
 * Every name a FUNCTION binds — its parameters plus every declaration in its
 * body at ANY block depth: `const`/`let`/`var` (any pattern), function and
 * class declarations, `catch (e)`, `for (const x of …)` / `for (… in …)` /
 * `for (let i …)` heads, and the same inside `if`/`try`/`switch`/loops/labels.
 * Nested function and class BODIES are NOT descended — they get their own
 * scope pass when visited.
 *
 * Block scoping is deliberately flattened: a name bound anywhere in the body
 * is treated as shadowed for the whole function. That over-approximation can
 * only SKIP an auto-call (the reference stays bare, exactly as any untracked
 * identifier does); the under-approximation it replaces auto-called a
 * `catch (error)` / `for (const item of …)` binding that happened to share a
 * module signal's name — a `TypeError: error is not a function` inside the
 * error handler itself. Both backends walk the identical statement set.
 */
/**
 * Calls `bound` for every name bound under `root` (a parameter, a declarator, a
 * catch parameter, a function or class name) and `written` for every name an
 * assignment, an update or the head of a `for` loop writes, nested functions
 * included.
 */
function forEachBindingAndWrite(
  root: N,
  forEachChildFast: (node: N, cb: (child: N) => void) => void,
  bound: (name: string, isVar: boolean) => void,
  written: (name: string) => void,
): void {
  const each = (p: N | null | undefined, cb: (name: string, isVar: boolean) => void, isVar = false): void => {
    const names: string[] = []
    collectPatternNames(p, names)
    for (const n of names) cb(n, isVar)
  }
  const visit = (n: N): void => {
    switch (n.type) {
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
      case 'ClassDeclaration':
      case 'ClassExpression':
      case 'TSEnumDeclaration':
        each(n.id, bound)
        for (const p of n.params ?? []) each(p, bound)
        break
      case 'VariableDeclaration':
        for (const d of n.declarations ?? []) each(d.id, bound, n.kind === 'var')
        break
      case 'CatchClause':
        each(n.param, bound)
        break
    }
    eachWriteTarget(n, (id) => written(id.name))
    forEachChildFast(n, visit)
  }
  visit(root)
}

/**
 * How many times `name` is bound or written anywhere inside `fn`. A component's
 * props parameter is foldable only when this is exactly 1 (the parameter itself):
 * any other binding or write could make `name` refer to a different object
 * somewhere in the body. Mirrors native `count_name_bindings`.
 */
function countBindingsAndWrites(
  fn: N,
  name: string,
  forEachChildFast: (node: N, cb: (child: N) => void) => void,
): number {
  let count = 0
  const hit = (n: string): void => {
    if (n === name) count++
  }
  forEachBindingAndWrite(fn, forEachChildFast, hit, hit)

  return count
}

function collectFunctionBindings(fn: N): FunctionBinding[] {
  const out: FunctionBinding[] = []
  const names: string[] = []
  for (const param of fn.params ?? []) collectPatternNames(param, names)
  for (const name of names) out.push({ name, init: null })
  const body = fn.body
  const stmts = body?.body ?? body?.statements
  if (Array.isArray(stmts)) collectStatementBindings(stmts, out)

  return out
}

function collectStatementBindings(stmts: N[], out: FunctionBinding[]): void {
  for (const stmt of stmts) collectStatementBinding(stmt, out)
}

function collectStatementBinding(stmt: N | null | undefined, out: FunctionBinding[]): void {
  if (!stmt) return
  switch (stmt.type) {
    case 'VariableDeclaration':
      for (const decl of stmt.declarations ?? []) {
        if (decl.id?.type === 'Identifier') {
          out.push({ name: decl.id.name, init: decl.init ?? null })
        } else {
          const names: string[] = []
          collectPatternNames(decl.id, names)
          for (const name of names) out.push({ name, init: null })
        }
      }

      return
    case 'FunctionDeclaration':
    case 'ClassDeclaration':
    case 'TSEnumDeclaration':
      if (stmt.id?.type === 'Identifier') out.push({ name: stmt.id.name, init: null })
      return
    case 'BlockStatement':
      collectStatementBindings(stmt.body ?? [], out)
      return
    case 'IfStatement':
      collectStatementBinding(stmt.consequent, out)
      collectStatementBinding(stmt.alternate, out)
      return
    case 'ForStatement':
      if (stmt.init?.type === 'VariableDeclaration') collectStatementBinding(stmt.init, out)
      collectStatementBinding(stmt.body, out)
      return
    case 'ForInStatement':
    case 'ForOfStatement':
      if (stmt.left?.type === 'VariableDeclaration') collectStatementBinding(stmt.left, out)
      collectStatementBinding(stmt.body, out)
      return
    case 'WhileStatement':
    case 'DoWhileStatement':
    case 'LabeledStatement':
      collectStatementBinding(stmt.body, out)
      return
    case 'TryStatement':
      collectStatementBinding(stmt.block, out)
      if (stmt.handler) {
        const names: string[] = []
        collectPatternNames(stmt.handler.param, names)
        for (const name of names) out.push({ name, init: null })
        collectStatementBinding(stmt.handler.body, out)
      }
      collectStatementBinding(stmt.finalizer, out)

      return
    case 'SwitchStatement':
      for (const c of stmt.cases ?? []) collectStatementBindings(c.consequent ?? [], out)
      return
    default:
      return
  }
}

/**
 * A JSX attribute STRING value (`title="…"`) baked into the `<template>` HTML.
 * oxc keeps HTML entities LITERAL in `.value` and the downstream JSX transform
 * (oxc/esbuild, the h() path) decodes the well-formed ones — `&quot;` → `"`,
 * `&#10;` → newline, an unknown `&foo;` stays literal — exactly as the
 * `<template>` parser will. So a well-formed entity is preserved (the twin of
 * `escapeHtmlText`'s `&` rule; a second `&amp;` here rendered the SOURCE text
 * `a&quot;b` as the attribute value), a bare `&` and `"` are escaped, and line
 * terminators become numeric entities: a multi-line attribute is legal JSX and
 * oxc keeps the newline verbatim, but the template HTML is emitted as a
 * double-quoted JS string that escapes only `\\` and `"` — a raw newline in it
 * broke the build with `Unterminated string` (see `escapeLiteralText`, the
 * text-child twin that already carried this fix).
 */
function escapeHtmlAttr(s: string): string {
  return escapeAttrLineTerminators(
    s.replace(/&(?!(?:#\d+|#x[\da-fA-F]+|[a-zA-Z]\w*);)/g, '&amp;').replace(/"/g, '&quot;'),
  )
}

/**
 * The unconditional twin of `escapeHtmlAttr` for a JS string literal
 * (`title={"…"}`, `` title={`…`} ``): a JS string never HTML-decodes, so `&` is
 * always data (`"&amp;"` is five characters).
 */
function escapeLiteralAttr(s: string): string {
  return escapeAttrLineTerminators(s.replace(/&/g, '&amp;').replace(/"/g, '&quot;'))
}

function escapeAttrLineTerminators(s: string): string {
  return s
    .replace(/\n/g, '&#10;')
    .replace(/\r/g, '&#13;')
    .replace(/\u2028/g, '&#8232;')
    .replace(/\u2029/g, '&#8233;')
}

/**
 * Serialize a string as a double-quoted JS string literal (JSON semantics:
 * `"`/`\` escaped, named C0 escapes for \b \t \n \f \r, other control chars
 * as \u00XX). Used to emit a parsed JSX attribute string `.value` into a
 * bind line independent of the JSX quote style — today only the
 * `<select value="…">` deferred property set (PZ-09). The Rust backend's
 * `escape_js_string` mirrors this byte-for-byte (native-equivalence oracle).
 */
function escapeJsString(s: string): string {
  return JSON.stringify(s)
}

/**
 * The compile-time text of a LITERAL JSX expression child, or `null` when the
 * expression is not one. Mirrors what the runtime renders for the value:
 * strings verbatim, `null`/`undefined`/booleans as nothing, and a numeric
 * literal by its source when that source IS its `String()` form — a plain
 * decimal with no exponent, no leading zeros and no trailing fraction zeros,
 * at most 15 significant digits (so no rounding can separate the two). Any
 * other number (`1e3`, `0x10`, `1.50`, `-1`) keeps the runtime path; both
 * backends apply the identical predicate so their emits stay byte-equal.
 */
function literalChildText(node: N): string | null {
  switch (node.type) {
    case 'StringLiteral':
      return typeof node.value === 'string' ? node.value : null
    case 'NumericLiteral':
      return bakeableNumberRaw(node.raw)
    case 'Literal': {
      const v = node.value
      if (typeof v === 'string') return v
      if (v === null) return ''
      if (typeof v === 'boolean') return ''
      if (typeof v === 'number') return bakeableNumberRaw(node.raw)

      return null
    }
    case 'NullLiteral':
      return ''
    case 'BooleanLiteral':
      return ''
    case 'Identifier':
      return node.name === 'undefined' ? '' : null
    case 'TemplateLiteral': {
      if ((node.expressions ?? []).length !== 0) return null
      const cooked = node.quasis?.[0]?.value?.cooked
      return typeof cooked === 'string' ? cooked : null
    }
    default:
      return null
  }
}

function bakeableNumberRaw(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  if (!/^(0|[1-9]\d*)(\.\d*[1-9])?$/.test(raw)) return null
  return raw.replace('.', '').length <= 15 ? raw : null
}

/** Escape a literal string for the `<template>` parser: `&` is ALWAYS data here
 * (a JS string `"&amp;"` is six characters), unlike JSX text where an entity is
 * left intact — so this is the unconditional twin of `escapeHtmlText`. `>` is
 * escaped too: the template emitter never places a raw `>` in text (plain JSX
 * text containing one bails to h()), and the compiled-template adopt verifier
 * refuses a template that does — `&gt;` parses to the identical text node. */
function escapeLiteralText(s: string): string {
  // Line terminators become numeric entities: the template HTML is emitted
  // as a double-quoted JS string that escapes only `\\` and `"` (plain JSX text
  // can never carry a newline, a literal can — `<pre>{"// a\nb"}</pre>` broke
  // the docs build with `Unterminated string`). The <template> parser decodes
  // the entity back, so the DOM text is byte-identical.
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '&#10;')
    .replace(/\r/g, '&#13;')
    .replace(/\u2028/g, '&#8232;')
    .replace(/\u2029/g, '&#8233;')
}

function escapeHtmlText(s: string): string {
  return s.replace(/&(?!(?:#\d+|#x[\da-fA-F]+|[a-zA-Z]\w*);)/g, '&amp;').replace(/</g, '&lt;')
}

// ─── Compile-to-string SSR fast path (`options.ssrTemplate`) helpers ──────────
//
// These mirror `@pyreon/runtime-server` BYTE-FOR-BYTE so baked static bytes are
// identical to what `renderElement`/`renderProp` produce for the same subtree.

/**
 * SSR text/attr escaping — replicates `@pyreon/runtime-server`'s `escapeHtml`
 * EXACTLY (all five of `& < > " '`, unconditional). This is the escaping the
 * h() SSR path applies to BOTH text children and generic attribute values
 * (`renderPropValue`), so a compile-time bake using it is byte-identical.
 * Distinct from `escapeHtmlText` (the DOM `<template>` path — entity-aware `&`,
 * no `>"'`), which is WRONG for SSR string output.
 */
function escapeHtmlSsr(s: string): string {
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c === 38) out += '&amp;'
    else if (c === 60) out += '&lt;'
    else if (c === 62) out += '&gt;'
    else if (c === 34) out += '&quot;'
    else if (c === 39) out += '&#39;'
    else out += s[i]
  }

  return out
}

// Void elements — `renderElement` emits `<tag />` for these regardless of
// children, so an `_ssr` bake of a void tag with content would diverge. Bail.
const SSR_VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
])

// URL-bearing attributes guarded by `@pyreon/core/url-guard` on the SSR path.
// The compiler cannot IMPORT core's `URL_ATTRS` — it is a build-time tool with
// no runtime dependency on `@pyreon/core`, and taking one would invert the
// layering (core is compiled BY this package). So the set is mirrored, and the
// mirror is IDENTITY-LOCKED against the original by
// `src/tests/ssr-url-attrs-identity.test.ts`, which imports both and compares
// them in BOTH directions.
//
// A comment claiming "kept in sync" is not a mechanism, and this set proved it:
// `xlink:href` was added to core's `URL_ATTRS` to close a named vector — SVG's
// URL attribute, whose qualified name is not `href`, so `<a xlink:href=
// "javascript:…">` inside inline SVG is clickable in every browser — and both
// compiler copies stayed at seven entries. An attribute missing here is routed
// to `_ssrAttrGen`, the lean helper that SKIPS the url-guard regex, so the
// compiled SSR path emitted a `javascript:` URL that all three other paths
// blocked. Mirrored in `native/src/lib.rs:ssr_is_url_attr`.
/**
 * An attribute name `renderPropSkipped` drops: `on` + letters in any case,
 * except the ordinary words. Mirrors core's `HANDLER_NAME_RE` and
 * `is_handler_name` in lib.rs (compared by `ssr-url-attrs-identity.test.ts`;
 * the compiler is a build-time dependency and cannot import core at runtime).
 */
export const SSR_HANDLER_NAME_RE = /^on(?!(?:boarding|ce|demand|going|line|ly|screen|set|site|stage|to|tology|top|ward|yx)$)[a-z]+$/i

export const SSR_URL_ATTRS = new Set([
  'href',
  'src',
  'action',
  'formaction',
  'poster',
  'cite',
  'data',
  'xlink:href',
])

// Methods that ALWAYS return a string on an unambiguous receiver — used to prove
// a dynamic attr value is non-null-non-boolean (so its attr name+quotes can bake).
// `Number#toFixed`/`Array#join`/`String#*` all return string; `slice`/`concat`/
// `replace` are excluded (ambiguous receiver / can return an array).
const SSR_UNSAFE_URL_RE = /^(?:javascript|vbscript|data):/i
/** Every character core's `isUnsafeUrl` looks past to find the scheme. */
// oxlint-disable-next-line no-control-regex
const SSR_URL_SCHEME_NOISE_RE = /[\s\u0000-\u0020]/g

/** A URL whose first character `isUnsafeUrl`'s fast path proves SAFE: printable
 * ASCII, so no leading whitespace, and not the `j`, `v` or `d` of a refused scheme. */
const SSR_SAFE_URL_START_RE = /^(?![jvd])[!-~]/i

/** A string literal node, in either AST spelling (`StringLiteral`, `Literal`). */
function isStringLiteral(node: N): boolean {
  return node?.type === 'StringLiteral' || (node?.type === 'Literal' && typeof node.value === 'string')
}

/** Lower case the way HTML does it for a name: ASCII letters only. */
function asciiLower(name: string): string {
  return name.replace(/[A-Z]/g, (c) => c.toLowerCase())
}

/**
 * Must the runtime's guard decide about this literal attribute value? Then
 * neither emit may bake it, so the server and the client give one answer: SSR
 * writes it with `_ssrAttrUrl`, the client with `_setAttr`, and both ask
 * `@pyreon/core`'s `safeAttrText`. The compiler only recognises the schemes (a
 * safe image `data:` URI is one of them, and the runtime then keeps it).
 *
 * Literals are not only hand-written: markdown links (`@pyreon/zero-content`)
 * and OpenAPI specs (`@pyreon/lathe`) become JSX literals. The scheme is tested
 * without whitespace and controls, because the browser strips those from
 * ANYWHERE in a URL. That covers at least what core's `isUnsafeUrl` refuses, and
 * a literal it covers in excess is only written by the runtime instead of baked.
 * Mirrors `literal_needs_guard` in lib.rs.
 */
function literalNeedsGuard(name: string, value: string): boolean {
  return SSR_URL_ATTRS.has(asciiLower(name)) && SSR_UNSAFE_URL_RE.test(value.replace(SSR_URL_SCHEME_NOISE_RE, ''))
}

/**
 * An attribute that keeps its element on the h() path:
 *
 * - An event-handler name that is not the `onClick` spelling (`onclick`,
 *   `ONCLICK`), whatever its value: h() refuses the name, as the server does,
 *   and does not call a function value.
 * - A JSX string (`href="…"`) with an HTML entity the guard has to read: in the
 *   part that can be the SCHEME, or anywhere in a `data:` URL. oxc keeps
 *   entities literal, while the JSX transform decodes them before h() sees the
 *   value (the SSR emit bails on any `&` for the same reason). An `&` later in
 *   another URL (`/search?a=1&amp;b=2`) still bakes, and an expression
 *   (`href={'…'}`) has no entities.
 *
 * Mirrors `runtime_only_attr` in lib.rs.
 */
function runtimeOnlyAttr(attr: N, name: string): boolean {
  if (SSR_HANDLER_NAME_RE.test(name)) return !EVENT_RE.test(name)

  return (
    SSR_URL_ATTRS.has(asciiLower(name)) && isStringLiteral(attr.value) && /^(?:[^/?#:]*|\s*data:[^]*)&/i.test(attr.value.value)
  )
}

// React/Babel JSX whitespace algorithm (cleanJSXElementLiteralChild).
// Same-line text is preserved verbatim so adjacent expressions keep their
// spacing (`<p>doubled: {x}</p>` keeps the trailing space). Multi-line text
// strips leading whitespace from non-first lines and trailing whitespace
// from non-last lines, drops fully-empty lines, and joins the survivors
// with a single space — collapsing JSX indentation without losing
// intentional inline spacing.
function cleanJsxText(raw: string): string {
  if (!raw.includes('\n') && !raw.includes('\r')) return raw
  const lines = raw.split(/\r\n|\n|\r/)
  let lastNonEmpty = -1
  for (let i = 0; i < lines.length; i++) {
    if (/[^ \t]/.test(lines[i] ?? '')) lastNonEmpty = i
  }
  let str = ''
  for (let i = 0; i < lines.length; i++) {
    let line = (lines[i] ?? '').replace(/\t/g, ' ')
    if (i !== 0) line = line.replace(/^ +/, '')
    if (i !== lines.length - 1) line = line.replace(/ +$/, '')
    if (line) {
      if (i !== lastNonEmpty) line += ' '
      str += line
    }
  }

  return str
}

/**
 * An element or fragment that may move to module scope: DOM only, at every
 * level. A component's name is bound where the element is written (a prop, a
 * local, a `const` further down the file), so at module scope it is unbound,
 * not initialized yet, or a different binding of the same name (#5363).
 */
function isStaticJSXNode(node: N): boolean {
  return (
    !isComponentElement(node) &&
    isStaticAttrs(node.openingElement?.attributes ?? []) &&
    (node.children ?? []).every(isStaticChild)
  )
}

function isStaticAttrs(attrs: N[]): boolean {
  return attrs.every((prop: N) => {
    if (prop.type !== 'JSXAttribute') return false
    if (!prop.value) return true
    if (isStringLiteral(prop.value)) return true
    if (prop.value.type === 'JSXExpressionContainer') {
      const expr = prop.value.expression
      if (!expr || expr.type === 'JSXEmptyExpression') return true
      return isStatic(expr)
    }

    return false
  })
}

function isStaticChild(child: N): boolean {
  if (child.type === 'JSXText') return true
  if (child.type === 'JSXElement') return isStaticJSXNode(child)
  if (child.type === 'JSXFragment') return isStaticJSXNode(child)
  if (child.type === 'JSXExpressionContainer') {
    const expr = child.expression
    if (!expr || expr.type === 'JSXEmptyExpression') return true
    return isStatic(expr)
  }

  return false
}

function isStatic(expr: N): boolean {
  const node = unwrapTypeLayers(expr)
  if (node.type === 'Literal') return true
  if (
    node.type === 'StringLiteral' ||
    node.type === 'NumericLiteral' ||
    node.type === 'BooleanLiteral' ||
    node.type === 'NullLiteral'
  )
    return true
  if (node.type === 'TemplateLiteral' && (node.expressions?.length ?? 0) === 0) return true
  // Note: `undefined` is an Identifier in ESTree, not a keyword literal.
  // It is NOT treated as static — it goes through the dynamic attr path.
  return false
}

const PURE_CALLS = new Set([
  'Math.max',
  'Math.min',
  'Math.abs',
  'Math.floor',
  'Math.ceil',
  'Math.round',
  'Math.pow',
  'Math.sqrt',
  'Math.random',
  'Math.trunc',
  'Math.sign',
  'Number.parseInt',
  'Number.parseFloat',
  'Number.isNaN',
  'Number.isFinite',
  'parseInt',
  'parseFloat',
  'isNaN',
  'isFinite',
  'String.fromCharCode',
  'String.fromCodePoint',
  'Object.keys',
  'Object.values',
  'Object.entries',
  'Object.assign',
  'Object.freeze',
  'Object.create',
  'Array.from',
  'Array.isArray',
  'Array.of',
  'JSON.stringify',
  'JSON.parse',
  'encodeURIComponent',
  'decodeURIComponent',
  'encodeURI',
  'decodeURI',
  'Date.now',
])

/**
 * Safelist of Number / String / Boolean prototype methods that are
 * provably pure (no side effects, no `this` binding tricks, no user
 * override risk at the prototype level). Used by
 * `tryDirectSignalMethodCall` to auto-promote `signalRef().method(...)`
 * in text-child bindings to `_bindDirect`.
 *
 * Methods NOT in this list (Array, Map, Set, Date instance methods)
 * either mutate, depend on call-time state, or aren't pure under all
 * inputs — keep the safelist narrow.
 *
 * Adding a method here: must be pure (same input → same output, no
 * side effects, doesn't read external state, doesn't mutate `this`).
 */
const PURE_PRIMITIVE_METHODS = new Set([
  // Number prototype
  'toFixed',
  'toExponential',
  'toPrecision',
  // Shared (Number + String + Boolean) — toString/valueOf always pure
  'toString',
  'valueOf',
  // String prototype (immutable returns)
  'toUpperCase',
  'toLowerCase',
  'toLocaleUpperCase',
  'toLocaleLowerCase',
  'trim',
  'trimStart',
  'trimEnd',
  'slice',
  'substring',
  'substr',
  'charAt',
  'charCodeAt',
  'codePointAt',
  'padStart',
  'padEnd',
  'repeat',
  'normalize',
  'concat',
  'startsWith',
  'endsWith',
  'includes',
  'indexOf',
  'lastIndexOf',
  'at',
])

function isPureStaticCall(node: N): boolean {
  const callee = node.callee
  let name = ''
  if (callee?.type === 'Identifier') {
    name = callee.name
  } else if (
    callee?.type === 'MemberExpression' &&
    !callee.computed &&
    callee.object?.type === 'Identifier' &&
    callee.property?.type === 'Identifier'
  ) {
    name = `${callee.object.name}.${callee.property.name}`
  }
  if (!PURE_CALLS.has(name)) return false

  return (node.arguments ?? []).every((arg: N) => arg.type !== 'SpreadElement' && isStatic(arg))
}

/**
 * Pure-coercion globals (`String`, `Number`, `Boolean`) — referentially
 * transparent functions whose result depends ONLY on their argument. Unlike
 * `isPureStaticCall` (which requires all args to be `isStatic` literals),
 * this only checks the CALLEE shape. The argument's dynamism is handled by
 * `_isDynamicImpl`'s recurse-into-children logic — so `String(row.id)` is
 * not dynamic (captured row ref), `String(count())` IS dynamic (signal call
 * in arg), `String(props.x)` IS dynamic (props access).
 *
 * Shadowing: this checks the callee SHAPE only. Both callers also require
 * `globalIntact(name)`, so a file that rebinds `String` (a local function
 * returning an accessor, #5217) never gets the coercion rule.
 */
function isPureCoercionCall(node: N): boolean {
  const callee = node.callee
  if (callee?.type !== 'Identifier') return false
  const name = callee.name
  if (name !== 'String' && name !== 'Number' && name !== 'Boolean') return false
  const args = node.arguments ?? []
  if (args.length > 1) return false
  if (args.length === 1 && args[0].type === 'SpreadElement') return false

  return true
}
