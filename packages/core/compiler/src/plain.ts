/**
 * Plain Mode — a compile-time dialect where reactive code reads like plain
 * JavaScript. This pre-pass runs BEFORE the JSX transform (both backends) and
 * emits ordinary classic-Pyreon code, so the rest of the pipeline — template
 * lowering, SSR compile-to-string, hydration planning, the native backend —
 * needs zero awareness of it.
 *
 * Activation: a module either carries the `'use plain'` directive or imports
 * from `@pyreon/core/plain`. Everything else returns `null` (byte-untouched).
 *
 * What it rewrites (see each section below):
 *
 *   1. `let count = state(0)`   → `const count = signal(0)`   (+ injected import)
 *      DEEP state: `let user = state({ … })` / `state([ … ])` (a LITERAL
 *      object/array initializer) → `const user = signal(createStore({ … }))`.
 *      The outer signal makes every read a tracked call the downstream
 *      compiler already understands (JSX children/attrs/component props are
 *      all live with zero downstream awareness), while the store proxy gives
 *      per-key granularity: `user.name = x` and `todos.push(t)` notify only
 *      their key's subscribers, and whole reassignment (`user = v`) replaces
 *      the store through the outer signal. `state.raw(v)` opts out to a
 *      shallow signal (replace-the-value semantics); a NON-literal argument
 *      stays a shallow signal too — the store/signal split must be static.
 *   2. every READ of a state/derived binding → a tracked call: `count` → `count()`
 *   3. every WRITE → `.set(...)`: `count = v` → `count.set(v)`,
 *      `count += v` → `count.set(count() + (v))`, `count++` → `count.set(count() + 1)`
 *   4. `const d = derived(expr)` → `const d = computed(() => (expr))`
 *   5. `effect(fn)` → reactivity `effect(fn)` with TOTAL tracking: state and
 *      props the callback reads only conditionally (a branch, after an `await`)
 *      are subscribed via a hoisted prologue read, so a branch flip or a
 *      post-await read can never silently lose its subscription.
 *   6. component props destructuring — `function C({ name })` → `(props)` with
 *      body reads rewritten to `props.name`, preserving reactivity through the
 *      existing `_rp` machinery. Also `const { name } = props` in a component body.
 *      A default that is more than a read is bound once in the component.
 *   7. a component-body `if (<reactive>) return <jsx>` early return wraps the
 *      statement tail in `return () => { ... }` so the branch re-evaluates.
 *
 * Three laws govern the dialect (documented in the RFC):
 *   - a read is a read: mentioning a binding yields its VALUE, everywhere.
 *   - liveness comes from position: JSX/effect/derived positions re-run;
 *     plain statement positions are snapshots.
 *   - arguments are values; module exports are live (the export carries the
 *     signal — importers go through the vite-plugin's signal-export registry).
 *
 * Deliberately OUT of scope (each returns an explicit warning, never a silent
 * wrong answer): deep mutation of SHALLOW state (`state.raw` / non-literal
 * initializers — `obj.k = v` does not notify; replace the object, or use a
 * literal initializer to get deep state), destructuring assignment onto state, rest/nested props
 * patterns, `for (x of …)` heads writing state.
 */
import MagicString, { type SourceMap } from 'magic-string'
import { parseSync } from 'oxc-parser'
import { collectPatternNames, FUNCTION_NODE_TYPES, type HoistedVar, hoistedVars, isComponentTag, patternBinds, someNode, unwrapTypeLayers } from './ast'
import type { CompilerWarning } from './jsx'

// oxc-parser's ESTree output is consumed untyped, matching jsx.ts.
// oxlint-disable-next-line no-explicit-any
type N = any

export interface PlainTransformResult {
  code: string
  warnings: CompilerWarning[]
  /**
   * V3 source map of the rewrite (magic-string `hires: 'boundary'`; the native
   * pre-pass returns the same `mappings`). `transformJSX` composes it with the
   * JSX transform's own map so the result maps to the text the caller passed.
   */
  map?: SourceMap
}

export interface PlainOptions {
  /**
   * Binding names known to hold signals imported from OTHER modules (the
   * vite-plugin's cross-module signal-export registry). Their reads are
   * rewritten to calls; assigning to one is a warning (ESM forbids assigning
   * to imports anyway — write through an exported function instead).
   */
  knownSignals?: string[] | undefined
  /**
   * Project-wide Plain Mode (`pyreon({ plain: true })`): treat the module as
   * plain even without a `'use plain'` directive or marker import. A module
   * carrying the `'use classic'` directive opts OUT and is left untouched.
   */
  force?: boolean | undefined
  /**
   * The target is Swift or Kotlin (PMTC), not JavaScript. Whatever the pass
   * does differently there asks this one option:
   * - no tracking prologue, because SwiftUI and Compose are told what an effect
   *   depends on by the names in it;
   * - every props default is written where the prop is read, also the ones that
   *   are bound otherwise (`bindDefault`), because a Swift or Kotlin value has no
   *   identity to keep, and an empty list or a closure takes its type from the
   *   prop it stands in for.
   */
  native?: boolean | undefined
}

const PLAIN_SOURCE = '@pyreon/core/plain'

/**
 * Prefix the pre-pass writes before the bare signal it lowers `signalOf(x)` to:
 * `signalOf(count)` → `/*@pyreon:signal*\/count`. The JSX pass auto-calls a
 * bare known signal inside JSX (`count` → `count()`), which would turn the
 * identity escape hatch back into a read; an identifier carrying this prefix is
 * the signal itself on every element path, so both JSX backends skip it
 * (`isIdentityRef` in jsx.ts, `is_identity_ref` in native/src/lib.rs). A
 * comment, so every other consumer of the pre-pass output (PMTC, source maps)
 * sees the same bare reference as before, and classic code — which never
 * contains it — compiles byte-identically. Mirrored by `SIGNAL_OF_MARK` in
 * `native/src/plain.rs`.
 */
export const SIGNAL_OF_MARK = '/*@pyreon:signal*/'
const REACTIVITY_SOURCE = '@pyreon/reactivity'
/**
 * Cheap pre-parse gate — callers use it to skip the parse entirely.
 *
 * Pure substring checks, deliberately NOT a regex: the gate runs on every
 * module the vite-plugin sees, and an anchored directive regex here was
 * flagged by CodeQL as polynomial-backtracking (`js/polynomial-redos` — the
 * `[\n\r;{]`/`\s*` ambiguity). Over-matching is fine by design — a file
 * that merely CONTAINS the quoted token gets parsed, and the parser's real
 * directive check decides; `transformPlain` returns null for false alarms.
 */

export function detectPlain(code: string): boolean {
  if (code.includes(PLAIN_SOURCE)) return true
  return code.includes("'use plain'") || code.includes('"use plain"')
}

function getLang(filename: string): 'ts' | 'tsx' | 'js' | 'jsx' {
  if (filename.endsWith('.tsx')) return 'tsx'
  if (filename.endsWith('.ts') || filename.endsWith('.mts') || filename.endsWith('.cts')) return 'ts'
  if (filename.endsWith('.jsx') || filename.endsWith('.pyreon')) return 'jsx'
  if (filename.endsWith('.js') || filename.endsWith('.mjs') || filename.endsWith('.cjs')) return 'js'

  return 'tsx'
}

/** A free name of a props default as pasted, and the scope index it resolved to. */
type DefaultRead = { name: string; index: number }

type BindingKind =
  | { kind: 'state' }
  | { kind: 'store' }
  | { kind: 'derived' }
  | { kind: 'imported-state' }
  | { kind: 'shadow' }
  | {
      kind: 'prop'
      propsVar: string
      key: string
      defaultText: string | null
      /** What its default reads itself. */
      defaultTracks: Set<Tracked>
      /** Start of the props pattern that declared it (its identity across passes). */
      owner: number
      /** Where \`propsVar\` resolved when the pattern was declared (-1: the pattern's own, synthetic parameter). */
      propsIndex: number
      /**
       * The free names of the default AS PASTED, with the scope index each
       * resolved to: a prop the default reads contributes its props variable
       * and its own default's names (transitively), not its local name.
       */
      defaultReads: DefaultRead[]
    }

type PropBinding = Extract<BindingKind, { kind: 'prop' }>

/** A declarator's marker call: its form, and the kind of binding it makes. */
interface MarkerCall {
  form: 'call' | 'from'
  role: 'state' | 'derived'
  init: N
  kind: 'state' | 'store' | 'derived' | null
}

/** A read as a tracking prologue writes it (`count()`, `props.label`), or a prop that stands for what its default reads. */
type Tracked = string | PropBinding

interface TrackFrame {
  /** What every run reads (sync, top level, before an `await`), as rewritten: `count()`, `props.label`, `user().name` with each step on the way to it. */
  certain: Set<string>
  /** What a run may not reach: under a condition, after an exit or an `await`. */
  gated: Set<Tracked>
  /** The steps on the way to a gated path: `user()` for `user().name`. */
  within: Set<string>
  /** Function nesting depth of what the frame tracks. */
  funcDepth: number
  /** Function nesting depth of the code that opened the frame. */
  openedIn: number
  /** Open JSX expressions when the frame was opened. */
  jsxDepth: number
  /** `scopes.length` when the frame opened — a binding resolved at an index
   *  ≥ this was declared INSIDE the frame's body and must not be hoisted
   *  above its own declaration (TDZ). */
  scopeDepth: number
  /** Offset where the prologue is inserted (after the callback body's `{`),
   *  or null for an expression-bodied arrow (wrapped instead). */
  prologueAt: number | null
  exprBody: { start: number; end: number } | null
}

const ELEMENTS: ReadonlySet<string> = new Set(['JSXElement', 'JSXFragment'])
const AWAIT: ReadonlySet<string> = new Set(['AwaitExpression'])

/** What does something when it is evaluated, beyond giving a value. */
const RUNS_CODE: ReadonlySet<string> = new Set([
  'CallExpression',
  'NewExpression',
  'TaggedTemplateExpression',
  'ImportExpression',
  'AssignmentExpression',
  'UpdateExpression',
])

/** Is a node of `types` evaluated with `root`? What a function in it holds runs later. */
const evaluates = (root: N, types: ReadonlySet<string>): boolean =>
  someNode(root, (n) => types.has(n.type) || (FUNCTION_NODE_TYPES.has(n.type) ? false : undefined))

/** A literal, a name, a member, or an operator or template over them: evaluated again, it gives the same and does nothing. */
function onlyReads(node: N): boolean {
  const n = unwrapTypeLayers(node)
  switch (n?.type) {
    case 'Literal':
      return !n.regex
    case 'Identifier':
      return n.name !== 'arguments'
    case 'MetaProperty':
      return n.meta.name === 'import'
    case 'TemplateLiteral':
      return n.expressions.every(onlyReads)
    case 'UnaryExpression':
      return n.operator !== 'delete' && onlyReads(n.argument)
    case 'BinaryExpression':
    case 'LogicalExpression':
      return onlyReads(n.left) && onlyReads(n.right)
    case 'ConditionalExpression':
      return onlyReads(n.test) && onlyReads(n.consequent) && onlyReads(n.alternate)
    case 'MemberExpression':
      return onlyReads(n.object) && (!n.computed || onlyReads(n.property))
    case 'ChainExpression':
      return onlyReads(n.expression)
    default:
      return false
  }
}

/** A function, or an array or object of literals and functions: it can be made before anybody asks for it. */
function isReadyMade(node: N): boolean {
  const n = unwrapTypeLayers(node)
  switch (n?.type) {
    case 'Literal':
    case 'ArrowFunctionExpression':
    case 'FunctionExpression':
      return true
    case 'ArrayExpression':
      return n.elements.every(isReadyMade)
    case 'ObjectExpression':
      return n.properties.every((p: N) => p.type === 'Property' && !p.computed && isReadyMade(p.value))
    default:
      return false
  }
}

/**
 * The functions and names a default only holds: itself, or in an array, an
 * object, an element (also as its tag) or a branch of it. Evaluating the
 * default does not run them. Anything else on the way (a call, a member, an operator, a template, a
 * spread) may, so what is not found here counts as run.
 */
function heldBy(node: N, into = new Set<N>()): Set<N> {
  const n = unwrapTypeLayers(node)
  const hold = (parts: N[]): void => parts.forEach((part) => heldBy(part, into))
  switch (n?.type) {
    case 'Identifier':
    case 'JSXIdentifier':
    case 'ArrowFunctionExpression':
    case 'FunctionExpression':
      into.add(n)
      break
    case 'ArrayExpression':
      hold(n.elements)
      break
    case 'ObjectExpression':
      hold(n.properties.map((p: N) => p.value))
      break
    case 'ConditionalExpression':
      hold([n.consequent, n.alternate])
      break
    case 'LogicalExpression':
      hold([n.left, n.right])
      break
    case 'JSXElement':
      hold([n.openingElement.name, ...n.openingElement.attributes.map((a: N) => a.value), ...n.children])
      break
    case 'JSXFragment':
      hold(n.children)
      break
    case 'JSXExpressionContainer':
      heldBy(n.expression, into)
  }

  return into
}

export function transformPlain(
  code: string,
  filename = 'input.tsx',
  options: PlainOptions = {},
): PlainTransformResult | null {
  // A props pattern found unsafe to replace by `props.x` (see `keepPropsLocal`)
  // is kept as written; the pass then runs again with every such pattern known
  // before it is reached. Each rerun adds a pattern, so this ends.
  const kept = new Map<number, string>()
  for (;;) {
    const unsafe = new Map<number, string>()
    const out = plainPass(code, filename, options, kept, unsafe)
    if (out === null || unsafe.size === 0) return out
    for (const [owner, reason] of unsafe) kept.set(owner, reason)
  }
}

function plainPass(
  code: string,
  filename: string,
  options: PlainOptions,
  kept: ReadonlyMap<number, string>,
  unsafe: Map<number, string>,
): PlainTransformResult | null {
  if (!detectPlain(code) && !options.force) return null

  let program: N
  try {
    program = parseSync(filename, code, { sourceType: 'module', lang: getLang(filename) }).program
  } catch {
    return null // downstream transform reports the parse error
  }

  // ── Module-level scan: directive, marker imports, existing reactivity import ──
  let hasDirective = false
  let optedOut = false
  /** local name → marker role */
  const markers = new Map<string, 'state' | 'derived' | 'effect' | 'signalOf'>()
  const stripRanges: Array<{ start: number; end: number }> = []
  let reactivityImport: N = null
  const reactivityImported = new Set<string>()

  for (const stmt of program.body as N[]) {
    if (stmt.type === 'ExpressionStatement' && stmt.directive === 'use classic') {
      // Per-file opt-out of project-wide Plain Mode. An explicit plain signal
      // in the same file (the directive or a marker import) still wins below.
      optedOut = true
      continue
    }
    if (stmt.type === 'ExpressionStatement' && stmt.directive === 'use plain') {
      hasDirective = true
      stripRanges.push({ start: stmt.start, end: stmt.end })
      continue
    }
    if (stmt.type !== 'ImportDeclaration') continue
    const source = stmt.source?.value
    if (source === PLAIN_SOURCE) {
      for (const spec of stmt.specifiers ?? []) {
        if (spec.type !== 'ImportSpecifier') continue
        const imported = spec.imported?.name
        if (imported === 'state' || imported === 'derived' || imported === 'effect' || imported === 'signalOf') {
          markers.set(spec.local.name, imported)
        }
      }
      stripRanges.push({ start: stmt.start, end: stmt.end })
    } else if (source === REACTIVITY_SOURCE && stmt.importKind !== 'type') {
      reactivityImport = stmt
      for (const spec of stmt.specifiers ?? []) {
        if (spec.type === 'ImportSpecifier' && spec.importKind !== 'type') {
          reactivityImported.add(spec.imported?.name)
        }
      }
    }
  }

  if (!hasDirective && markers.size === 0 && (!options.force || optedOut)) return null

  // `let`: a component props default is rewritten on a scratch copy (see
  // `rewritePropDefaults`), so the walk can produce text it does not edit in place.
  let ms = new MagicString(code)
  const warnings: CompilerWarning[] = []
  const posOf = (offset: number): { line: number; column: number } => {
    let line = 1
    let lineStart = 0
    for (let i = 0; i < offset && i < code.length; i++) {
      if (code.charCodeAt(i) === 10) {
        line++
        lineStart = i + 1
      }
    }

    return { line, column: offset - lineStart }
  }
  const warn = (offset: number, message: string): void => {
    const { line, column } = posOf(offset)
    warnings.push({ message: `[plain] ${message}`, line, column, code: 'plain-mode' })
  }

  // ── Emit-name selection ────────────────────────────────────────────────────
  // Emitted classic code calls `signal` / `computed` / `effect` by name so the
  // downstream transform's `isSignalCall` tracking sees the canonical shape.
  // A binding of the app with the same name, in any scope, forces an alias: the
  // call `signal('green')` in `const signal = signal('green')` is that binding.
  const moduleScopeNames = new Set<string>()
  for (const stmt of program.body as N[]) {
    collectDeclaredNames(stmt, moduleScopeNames)
  }
  /** `isMaker`: the file's import of the name is the function itself, or is stripped. */
  const isTaken = (name: string, isMaker: boolean): boolean => (moduleScopeNames.has(name) && !isMaker) || declaresNameDeep(program, name)
  const emitNames = {
    state: isTaken('signal', reactivityImported.has('signal')) ? '__plainSignal' : 'signal',
    derived: isTaken('computed', reactivityImported.has('computed')) ? '__plainComputed' : 'computed',
    // `effect` imported from the plain source is stripped, freeing the name.
    effect: isTaken('effect', markers.has('effect') || reactivityImported.has('effect')) ? '__plainEffect' : 'effect',
    store: isTaken('createStore', reactivityImported.has('createStore')) ? '__plainStore' : 'createStore',
  }
  const used = { state: false, derived: false, effect: false, store: false }

  // ── Scope stack ────────────────────────────────────────────────────────────
  const scopes: Array<Map<string, BindingKind>> = [new Map()]
  for (const name of options.knownSignals ?? []) {
    scopes[0]!.set(name, { kind: 'imported-state' })
  }
  /**
   * The names an open body declares further down than the walk is, by
   * `<scope index>:<name>`: the function depth of the body, and the statement
   * that used the name first. `declareBinding` takes a name out.
   */
  const ahead = new Map<string, { depth: number; usedAt: number | null }>()
  /** Start of the statement the walk entered last. */
  let walkedAt = 0
  /** Index of the scope that resolves `name`, or -1. */
  const scopeIndexOf = (name: string): number => {
    for (let i = scopes.length - 1; i >= 0; i--) if (scopes[i]!.has(name)) return i
    return -1
  }
  const lookup = (name: string): BindingKind | null => {
    const index = scopeIndexOf(name)
    if (index === -1) return null
    const later = ahead.get(`${index}:${name}`)
    if (later) later.usedAt ??= walkedAt

    return scopes[index]!.get(name)!
  }
  // Named `declareBinding`, NOT `declare` — `declare` is a TS contextual
  // keyword, and Bun 1.3.14's TypeScript parser treats statement-position
  // `declare (…)` as an ambient-declaration modifier and desyncs (the file
  // failed to PARSE under the repo's pinned CI bun while 1.4.0 accepted it).
  /** The \`...rest\` local of each replaced props pattern, by \`<scope index>:<name>\` → the pattern's owner. */
  const restOwners = new Map<string, number>()
  const declareBinding = (name: string, b: BindingKind): void => {
    scopes[scopes.length - 1]!.set(name, b)
    restOwners.delete(`${scopes.length - 1}:${name}`)
    ahead.delete(`${scopes.length - 1}:${name}`)
  }
  const isMarker = (name: string): 'state' | 'derived' | 'effect' | 'signalOf' | null => {
    if (!markers.has(name)) return null
    if (lookup(name)) return null // shadowed by a closer binding
    return markers.get(name)!
  }

  // ── Total-tracking frames (effect/derived callbacks) ──────────────────────
  const trackStack: TrackFrame[] = []
  let funcDepth = 0
  let condDepth = 0
  /** Open JSX expressions: what is read in one is read by the element. */
  let jsxDepth = 0
  /** Inside a member path that is recorded as a whole. */
  let inPath = false
  let awaitSeen = 0 // count of awaits crossed within the innermost frame
  // Conditional EXITS crossed at the frame's top level. After
  // `if (gate) return a`, a later top-level `return b` only runs on the
  // gate-false path — counting it unconditional would skip hoisting `b`,
  // and a first run that takes the branch would never subscribe to it.
  let exitSeen = 0

  /**
   * Is a read of `name` one the prologue may hoist at all? Four shapes are
   * not, whatever condition they are under:
   *
   * - a read inside a NESTED function (`setTimeout(() => log(b))`, a
   *   listener, the effect's own cleanup) — classic Pyreon never subscribes
   *   the effect to it (the callback runs later, in another scope); hoisting
   *   it made the effect re-run on every change of a signal its body never
   *   reads — a timer pile-up / add-remove churn on the canonical listener
   *   effect, and a cleanup that reads state re-ran the effect forever;
   * - a binding DECLARED inside the frame (`let local = state(0)` in the
   *   body) — hoisting it above its own declaration is a TDZ
   *   ReferenceError on every run, from mount, so the effect never
   *   subscribed to anything;
   * - a binding that the body which opens the frame declares below it: the
   *   first run comes before the declaration, so it reads nothing there;
   * - a read inside JSX: the element follows it, not the effect that makes the
   *   element.
   *
   * All leave the read where it is: classic semantics, no prologue entry.
   */
  const hoistable = (frame: TrackFrame, name: string): boolean => {
    const index = scopeIndexOf(name)
    if (funcDepth !== frame.funcDepth || jsxDepth !== frame.jsxDepth || index >= frame.scopeDepth) return false

    return ahead.get(`${index}:${name}`)?.depth !== frame.openedIn
  }

  /** Record a read of `name`, or of the static member path that starts with it (`user.name`, `todos[0].done`). */
  const recordRead = (name: string, path: string[] = []): void => {
    const frame = trackStack[trackStack.length - 1]
    if (!frame || inPath || !hoistable(frame, name)) return
    const b = lookup(name)
    const certain = condDepth === 0 && awaitSeen === 0 && exitSeen === 0
    let read = b?.kind === 'prop' ? `${b.propsVar}.${b.key}` : `${name}()`
    for (const step of path) {
      const steps = certain ? frame.certain : frame.within
      steps.add(read)
      read += step
    }
    if (certain) frame.certain.add(read)
    else {
      frame.gated.add(read)
      // The default of a prop goes in by what it reads itself, never as
      // written: the prologue calls nothing. (Read for certain, it follows on
      // its own.) It may not be rendered yet, so the prop stands for it.
      if (b?.kind === 'prop') frame.gated.add(b)
    }
  }

  /**
   * Record a static member path of deep state that this file declares
   * (`user.name`, `todos[0].done`), so that it is followed by the key and not
   * only as a whole. Anything else (a prop, imported state, a `derived`) is
   * followed as a whole: an effect that writes a key in one branch, or after an
   * `await`, and reads it in another place would run again on its own write,
   * without end. A path of a prop would also run what getters and libraries do
   * on the way (`sdk.editor.mount()`, `el.offsetHeight`).
   *
   * False when nothing is recorded, or when a step is not a plain static one (a
   * computed key, `?.`, `user!`, `(user as User)`): what it starts with is
   * recorded on its own then.
   */
  function recordPath(node: N): boolean {
    if (trackStack.length === 0) return false
    const path: string[] = []
    let cur = node
    while (cur?.type === 'MemberExpression') {
      const key = cur.property
      if (cur.optional) return false
      if (!cur.computed && key?.type === 'Identifier') path.unshift(`.${key.name}`)
      else if (cur.computed && key?.type === 'Literal' && (typeof key.value === 'number' || typeof key.value === 'string')) {
        path.unshift(`[${code.slice(key.start, key.end)}]`)
      } else return false
      cur = cur.object
    }
    const kind = cur?.type === 'Identifier' ? lookup(cur.name)?.kind : undefined
    if (kind !== 'store') return false
    recordRead(cur.name, path)

    return true
  }

  /** Rewrite a READ of a tracked binding at an Identifier node. */
  /**
   * While walking a destructuring-assignment pattern's DEFAULTS, reads of the
   * bindings that pattern writes resolve to its temporaries — JS assigns
   * earlier elements before evaluating later defaults (`[a, b = a] = [5]`
   * gives b = 5), and the signals are only written after the pattern runs.
   * Scoped to the pattern's own function depth: a nested closure keeps the
   * live binding.
   */
  let readOverride: Map<string, string> | null = null
  let readOverrideDepth = -1
  /** Reads rewritten so far (a decorator that gained one needs parentheses). */
  let rewrites = 0
  /** The warning for a props pattern kept as written: why, what it costs, how to avoid it. */
  const keptMessage = (why: string, fix: string): string => `${why}: props destructuring kept, read once, not live. ${fix}.`
  /**
   * While a props default is rendered: the names it reads from outside itself
   * (`used`: what they hold may run now; `later`: only once it runs), and the
   * names not yet initialized where JS evaluates it (`tdz`).
   */
  let defaultSink: {
    reads: DefaultRead[]
    used: Set<string>
    later: Set<string>
    depth: number
    tdz: Set<string>
    held: Set<N>
    lazy: number
    owner: number
  } | null = null
  /** Open functions that run later: a read inside one is deferred. */
  let lazy = 0
  const keepUninitialized = (owner: number, name: string): void =>
    keepPropsLocal(owner, `\`${name}\` is read before it is initialized`, 'Declare it before that default')
  const noteDefaultRead = (node: N): void => {
    const name: string = node.name
    if (laterParamsOf.size > 0) noteLaterParamRead(name)
    if (defaultSink === null) return
    const index = scopeIndexOf(name)
    if (index >= defaultSink.depth) return
    const { reads, later, tdz, held, owner } = defaultSink
    // A read of a later parameter, or of the pattern's own or a later key or
    // rest, that may run while the default is evaluated (not inside a
    // function that runs later): a TDZ error in JS when the prop is missing.
    // Pasted at a read site it would read the initialized binding, so the
    // pattern is kept and still throws.
    const now = defaultSink.lazy === lazy
    if (now && tdz.has(name)) keepUninitialized(owner, name)
    ;(now && !held.has(node) ? defaultSink.used : later).add(name)
    const add = (n: string, i: number): void => {
      if (!reads.some((r) => r.name === n && r.index === i)) reads.push({ name: n, index: i })
    }
    const b = lookup(name)
    if (b?.kind === 'prop') {
      // Pasted as \`(propsVar.key ?? (its default))\`: those are the names.
      // Its own reads are already flattened, so a chain is linear and a
      // cycle (a TDZ error in JS) ends at a default not rendered yet.
      add(b.propsVar, b.propsIndex)
      for (const r of b.defaultReads) add(r.name, r.index)
    } else {
      add(name, index)
    }
  }
  /** The props patterns whose later parameters are being walked. */
  const laterParamsOf = new Set<number>()
  /** The rest and the bound defaults of a pattern are declared in the body, where the default of a later parameter cannot read them. */
  const noteLaterParamRead = (name: string): void => {
    const b = lookup(name)
    const inBody = b?.kind === 'prop' ? defaultPrefix !== null && b.defaultText?.includes(defaultPrefix) : true
    const owner = b?.kind === 'prop' ? b.owner : restOwners.get(`${scopeIndexOf(name)}:${name}`)
    if (inBody && owner !== undefined && laterParamsOf.has(owner)) {
      keepPropsLocal(owner, `\`${name}\` is read in the default of another parameter`, 'Read it in the body')
    }
  }
  /**
   * Keep the props pattern `owner` as written: its props are read once, not
   * live. Noted during a pass; the next pass (`transformPlain`) applies it.
   */
  const keepPropsLocal = (owner: number, why: string, fix: string): void => {
    if (!kept.has(owner) && !unsafe.has(owner)) unsafe.set(owner, keptMessage(why, fix))
  }
  /** The text a prop read becomes — pasting its default needs every name the default reads to mean the same here. */
  const propText = (name: string, b: Extract<BindingKind, { kind: 'prop' }>): string => {
    const access = `${b.propsVar}.${b.key}`
    // Every free name of the pasted text must mean here what it meant where
    // the pattern was declared: the props variable, and each name the default reads.
    const moved = scopeIndexOf(b.propsVar) !== b.propsIndex ? b.propsVar : b.defaultReads.find((r) => scopeIndexOf(r.name) !== r.index)?.name
    if (moved !== undefined) keepPropsLocal(b.owner, `\`${moved}\` is re-bound where \`${name}\` is read`, `Rename that inner \`${moved}\``)
    if (b.defaultText === null) return access

    return `(${access} ?? ${b.defaultText})`
  }
  /** What the read `node` becomes where it cannot be edited in place; null for a name that stays. */
  const readText = (node: N): string | null => {
    const name: string = node.name
    noteDefaultRead(node)
    const b = lookup(name)
    if (!b || b.kind === 'shadow') return null
    const read = b.kind === 'prop' ? propText(name, b) : `${name}()`
    recordRead(name)

    return read
  }
  const rewriteRead = (node: N): void => {
    noteDefaultRead(node)
    const b = lookup(node.name)
    if (!b) return
    const tmp = readOverride !== null && funcDepth === readOverrideDepth ? readOverride.get(node.name) : undefined
    if (tmp !== undefined && (b.kind === 'state' || b.kind === 'store')) {
      ms.overwrite(node.start, node.end, tmp)
      return
    }
    if (b.kind === 'state' || b.kind === 'store' || b.kind === 'derived' || b.kind === 'imported-state') {
      ms.appendLeft(node.end, '()')
      recordRead(node.name)
      rewrites++
    } else if (b.kind === 'prop') {
      ms.overwrite(node.start, node.end, propText(node.name, b))
      recordRead(node.name)
      rewrites++
    }
  }

  // ── Walker ────────────────────────────────────────────────────────────────

  /** Names declared by a statement (module-scope collision scan + hoisting). */
  function collectDeclaredNames(stmt: N, into: Set<string>): void {
    if (!stmt) return
    switch (stmt.type) {
      case 'VariableDeclaration':
        for (const d of stmt.declarations ?? []) collectPatternNames(d.id, into)
        break
      case 'FunctionDeclaration':
      case 'ClassDeclaration':
        if (stmt.id?.name) into.add(stmt.id.name)
        break
      case 'ImportDeclaration':
        for (const spec of stmt.specifiers ?? []) into.add(spec.local?.name)
        break
      case 'ExportNamedDeclaration':
      case 'ExportDefaultDeclaration':
        if (stmt.declaration) collectDeclaredNames(stmt.declaration, into)
        break
    }
  }

  /** The names of `hoistedVars`. */
  function hoistScan(stmts: N[], into: Set<string>): void {
    for (const { d } of hoistedVars(stmts)) collectPatternNames(d.id, into)
  }

  /** Does any declaration ANYWHERE inside `node` (nested functions included)
   *  bind `name`? Used to pick a collision-free props variable. */
  function declaresNameDeep(node: N, name: string): boolean {
    return someNode(node, (n) => {
      const names = new Set<string>()
      if (n.type === 'VariableDeclaration') for (const d of n.declarations ?? []) collectPatternNames(d.id, names)
      if (n.type === 'FunctionDeclaration' || n.type === 'ClassDeclaration') collectPatternNames(n.id, names)
      // A parameter or a catch binding binds it too.
      if (n.type === 'CatchClause') collectPatternNames(n.param, names)
      if (FUNCTION_NODE_TYPES.has(n.type)) for (const p of n.params) collectPatternNames(p, names)

      return names.has(name) || undefined
    })
  }

  /** Register every name a pattern binds as `shadow` in the CURRENT scope. */
  function declarePatternAsShadow(pat: N): void {
    const names = new Set<string>()
    collectPatternNames(pat, names)
    for (const n of names) declareBinding(n, { kind: 'shadow' })
  }

  function unwrapTs(node: N): N {
    let n = node
    while (
      n &&
      (n.type === 'TSAsExpression' ||
        n.type === 'TSSatisfiesExpression' ||
        n.type === 'TSNonNullExpression' ||
        n.type === 'TSInstantiationExpression' ||
        n.type === 'ParenthesizedExpression')
    ) {
      n = n.expression
    }

    return n
  }

  /**
   * The identifier an assignment target writes, seen through every wrapper
   * TypeScript allows on a target (`as`, `!`, `satisfies`, `<T>`) and
   * parentheses, in any nesting — or null when the target is not a name.
   * Every write site (`=`, compound, `++` / `--`, destructuring, for-in /
   * for-of) asks this one function, so a wrapped name is the same write as a
   * bare one.
   */
  function targetIdentifier(target: N): N | null {
    const n = unwrapTypeLayers(target)

    return n?.type === 'Identifier' ? n : null
  }

  // ── Component detection ───────────────────────────────────────────────────

  function isPascalCase(name: string | undefined): boolean {
    return !!name && /^[A-Z]/.test(name)
  }

  function containsJsxReturn(fnBody: N): boolean {
    return someNode(fnBody, (n) => {
      if (n.type === 'JSXElement' || n.type === 'JSXFragment') return true

      return n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' ? false : undefined
    })
  }

  /**
   * A props ObjectPattern the rewrite can keep LIVE:
   *  - `{ a, b = d }`            → `props.a`, `(props.b ?? d)`
   *  - `{ user: { name } }`      → `props.user.name` (nested, no default on the object)
   *  - `{ a, ...rest }`          → `rest = splitProps(props, ['a'])[1]` (descriptor copy —
   *                                getters survive, so `{...rest}` stays reactive)
   * Rest inside a nested pattern, computed keys, and a default on a nested
   * object have no faithful live form → 'complex' (warned).
   */
  interface PropsPattern {
    entries: Array<{ key: string; local: string; defaultText: string | null; defaultNode: N | null }>
    rest: string | null
    topKeys: string[]
  }
  function analyzePropsPattern(pat: N): PropsPattern | 'complex' {
    const out: PropsPattern = { entries: [], rest: null, topKeys: [] }
    const visit = (obj: N, prefix: string): boolean => {
      for (const p of obj.properties ?? []) {
        if (p.type === 'RestElement') {
          if (prefix !== '' || p.argument?.type !== 'Identifier') return false
          out.rest = p.argument.name
          continue
        }
        if (p.computed || p.kind !== 'init' || p.key?.type !== 'Identifier') return false
        if (prefix === '') out.topKeys.push(p.key.name)
        const key = `${prefix}${p.key.name}`
        const value = p.value
        if (value?.type === 'Identifier') {
          out.entries.push({ key, local: value.name, defaultText: null, defaultNode: null })
        } else if (value?.type === 'AssignmentPattern' && value.left?.type === 'Identifier') {
          out.entries.push({
            key,
            local: value.left.name,
            defaultText: `(${code.slice(value.right.start, value.right.end)})`,
            defaultNode: value.right,
          })
        } else if (value?.type === 'ObjectPattern') {
          if (!visit(value, `${key}.`)) return false
        } else {
          return false
        }
      }

      return true
    }

    return visit(pat, '') ? out : 'complex'
  }
  let splitPropsUsed = false
  const splitPropsName = moduleScopeNames.has('__plainSplitProps') ? '__plainSplitProps$' : '__plainSplitProps'
  const restInit = (propsVar: string, pattern: PropsPattern): string => {
    splitPropsUsed = true
    return `${splitPropsName}(${propsVar}, [${pattern.topKeys.map((k) => `'${k}'`).join(', ')}])[1]`
  }
  let defaultPrefix: string | null = null
  let defaultCount = 0
  const defaultName = (): string => {
    if (defaultPrefix === null) {
      defaultPrefix = '__default'
      while (code.includes(defaultPrefix)) defaultPrefix += '_'
    }

    return `${defaultPrefix}${defaultCount++}`
  }
  interface BoundDefault {
    /** What a read of the prop falls back to. */
    read: string
    /** Its declarator is `${name} = ${open}${default}${close}`. */
    name: string
    open: string
    close: string
    /** It holds code that JS runs when the component is called. */
    runs: boolean
  }
  /**
   * How a default is bound that is more than a read, so that every read of the
   * prop gets the one value JS gives it. It follows what it reads. A default
   * that holds an element makes one for each read: an element has one place in
   * the page.
   */
  const bindDefault = (node: N): BoundDefault => {
    const name = defaultName()
    const read = `${name}()`
    if (isReadyMade(node)) return { name, read: name, open: '', close: '', runs: false }
    if (evaluates(node, ELEMENTS)) return { name, read, open: '() => (', close: ')', runs: false }
    used.derived = true

    return { name, read, open: `${emitNames.derived}(() => (`, close: '))', runs: evaluates(node, RUNS_CODE) }
  }
  /**
   * Declare a props pattern whose names become reads of `propsVar`. Returns the
   * statements that take its place in the component: the declaration of its
   * rest and its bound defaults, and one for each default whose code runs now.
   * `pending`: the pattern's names and the later parameters' (each key leaves it
   * once its default is behind it). `bodyStmts`: the body those statements are
   * put into, when the pattern is a parameter.
   */
  const declarePropsPattern = (pattern: PropsPattern, propsVar: string, owner: number, pending: Set<string>, bodyStmts: N[]): string[] => {
    const defaulted: Array<{ local: string; binding: PropBinding; node: N; bound: BoundDefault | null; tdz: Set<string> }> = []
    for (const entry of pattern.entries) {
      const node = entry.defaultNode
      const bound = node && !options.native && !onlyReads(node) ? bindDefault(node) : null
      const binding = {
        kind: 'prop' as const,
        propsVar,
        key: entry.key,
        defaultText: bound?.read ?? entry.defaultText,
        defaultTracks: new Set<Tracked>(),
        owner,
        propsIndex: scopeIndexOf(propsVar),
        defaultReads: [] as DefaultRead[],
      }
      declareBinding(entry.local, binding)
      if (node) defaulted.push({ local: entry.local, binding, node, bound, tdz: new Set(pending) })
      pending.delete(entry.local)
    }
    const declared: string[] = []
    const running: string[] = []
    if (pattern.rest !== null) {
      declareBinding(pattern.rest, { kind: 'shadow' })
      restOwners.set(`${scopes.length - 1}:${pattern.rest}`, owner)
      declared.push(`${pattern.rest} = ${restInit(propsVar, pattern)}`)
    }
    const inBody = bodyNames(bodyStmts)
    // A default is an expression like any other, so its reads are rewritten
    // (law 1), with every prop of the pattern in scope, as JS has them, on a
    // scratch copy. The ones a read repeats (`(props.k ?? (default))`) come
    // first: a bound function may read a prop that is declared after it.
    const laterOf = new Map<string, Set<string>>()
    const ran: Array<{ tdz: Set<string>; now: Set<string> }> = []
    for (const { local, binding, node, bound, tdz } of [...defaulted.filter((d) => !d.bound), ...defaulted.filter((d) => d.bound)]) {
      const saved = defaultSink
      const reads: DefaultRead[] = []
      const now = new Set<string>()
      const later = new Set<string>()
      defaultSink = { reads, used: now, later, depth: scopes.length, tdz, held: heldBy(node), lazy, owner }
      openFrame(funcDepth, null, null)
      condDepth++
      const text = rewrittenText(node)
      condDepth--
      binding.defaultTracks = trackStack.pop()!.gated
      defaultSink = saved
      ran.push({ tdz, now })
      laterOf.set(local, later)
      if (!bound) {
        binding.defaultText = `(${text})`
        binding.defaultReads = reads
      } else {
        const moved = reads.find((r) => inBody.has(r.name))?.name
        if (moved !== undefined) keepPropsLocal(owner, `\`${moved}\` is re-bound where \`${local}\` is read`, `Rename that inner \`${moved}\``)
        if (evaluates(node, AWAIT)) keepPropsLocal(owner, `the default of \`${local}\` is awaited`, 'Await the value in a statement of its own')
        declared.push(`${bound.name} = ${bound.open}${text}${bound.close}`)
        // A nested prop has its default made at the first read: its parent may still be missing.
        if (bound.runs && !binding.key.includes('.')) running.push(`'${binding.key}' in ${propsVar} || ${bound.read}`)
      }
    }
    // `{ f = () => b, a = f() }, b`: a default that uses `f` may run what `f`
    // holds, and so on through what that reads (`now` grows on the way).
    for (const { tdz, now } of ran) {
      for (const name of now) {
        for (const read of laterOf.get(name) ?? []) {
          if (tdz.has(read)) keepUninitialized(owner, read)
          now.add(read)
        }
      }
    }

    return declared.length > 0 ? [`const ${declared.join(', ')}`, ...running] : []
  }
  /**
   * Why a props pattern cannot be replaced by `props.x` reads, before its body
   * is walked: a recorded reason, or a local the body re-declares with `var`
   * (that `var` starts with the prop's value). A write to a local, or a default
   * whose names mean something else at a read site, is found during the walk.
   */
  const propsLocalReason = (pattern: PropsPattern, owner: number, bodyStmts: N[]): string | null => {
    const recorded = kept.get(owner)
    if (recorded !== undefined) return recorded
    const vars = new Set<string>()
    hoistScan(bodyStmts, vars)
    const local = pattern.entries.find((e) => vars.has(e.local))?.local ?? (pattern.rest !== null && vars.has(pattern.rest) ? pattern.rest : null)

    return local === null ? null : keptMessage(`\`${local}\` is re-declared with \`var\``, 'Rename the `var`')
  }
  /**
   * A write to a destructured prop or its rest: the pattern is kept as written
   * (\`(a as any) = 2\` would write a removed binding, \`rest = {}\` the emitted
   * \`const\`).
   */
  const notePropWrite = (name: string): void => {
    const b = lookup(name)
    const owner = b?.kind === 'prop' ? b.owner : b?.kind === 'shadow' ? restOwners.get(`${scopeIndexOf(name)}:${name}`) : undefined
    if (owner !== undefined) keepPropsLocal(owner, `\`${name}\` is written`, 'Write a local copy instead')
  }
  const warnPropsKept = (at: number, message: string): void => {
    warn(at, message)
  }
  /** The text of `node` with its reads rewritten, leaving the output untouched. */
  const rewrittenText = (node: N): string => {
    const saved = ms
    ms = new MagicString(code)
    walkExpr(node, true)
    // Only the default's own span is rendered (a whole-file render per
    // default made the pass quadratic).
    const out = ms.slice(node.start, node.end)
    ms = saved

    return out
  }

  // ── Statement / expression walking ────────────────────────────────────────

  interface FnInfo {
    /** Set when this function is a detected component: its props variable. */
    propsVar: string | null
    isComponent: boolean
    body: N
  }
  const fnStack: FnInfo[] = []

  function walkFunction(fn: N, componentName: string | null): void {
    const body = fn.body
    const isComponent =
      (isPascalCase(componentName ?? undefined) || containsJsxReturn(body)) && !fn.generator

    // Parameter decorators run where the function is DEFINED, outside its scope.
    for (const p of fn.params ?? []) walkDecorators(p)
    // A function that a default only holds runs later; any other one in it may
    // be called there and then (an IIFE, \`[1].map(() => b)\`).
    const deferred = defaultSink?.held.has(fn) ? 1 : 0
    lazy += deferred
    funcDepth++
    scopes.push(new Map())
    const savedCond = condDepth
    const savedAwait = awaitSeen
    const savedExit = exitSeen
    condDepth = 0

    // A named function expression binds its own name inside itself.
    if (fn.type === 'FunctionExpression' && fn.id) declareBinding(fn.id.name, { kind: 'shadow' })
    // The parameters' scope: a default sees the parameters and the outer
    // scopes, never the body's own `var` / function names (they bind in the
    // body's scope, pushed after the parameters below).
    const bodyStmts: N[] = body?.type === 'BlockStatement' ? body.body : []
    const hoisted = bodyNames(bodyStmts)

    // Params: possibly the props-destructure rewrite; everything else shadows.
    const params: N[] = fn.params ?? []
    // Every parameter is in scope for every default (a later one in its TDZ):
    // `(props = { icon: count })` reads the parameter `props`, not an outer one.
    for (const p of params) declarePatternAsShadow(p)
    let propsVar: string | null = null
    if (isComponent && params.length >= 1) {
      const p0 = params[0]
      if (p0?.type === 'ObjectPattern') {
        const simple = analyzePropsPattern(p0)
        const keptReason = simple === 'complex' ? null : propsLocalReason(simple, p0.start, bodyStmts)
        if (simple === 'complex') {
          warn(
            p0.start,
            'complex props destructuring (rest / nested / computed) is not rewritten — it captures values ONCE and loses reactivity. Take `props` and read properties directly.',
          )
          declarePatternAsShadow(p0)
        } else if (keptReason !== null) {
          // Kept as written: an ordinary parameter, its defaults evaluated where JS evaluates them.
          warnPropsKept(p0.start, keptReason)
          walkParamDefaults(p0)
          declarePatternAsShadow(p0)
        } else {
          const names = new Set<string>()
          collectPatternNames(p0, names)
          for (const other of params.slice(1)) collectPatternNames(other, names)
          // The props variable is the first of props, __props, __props2, …
          // bound nowhere in the function (a nested `const props`, a
          // closure's `props` parameter would re-bind the emitted
          // `props.a`) and in no enclosing scope (an enclosing component's
          // props variable, whose reads inside this one would resolve here).
          let pv = 'props'
          for (let i = 1; names.has(pv) || hoisted.has(pv) || scopeIndexOf(pv) !== -1 || declaresNameDeep(body, pv); i++) {
            pv = i === 1 ? '__props' : `__props${i}`
          }
          propsVar = pv
          const annStart: number | undefined = p0.typeAnnotation?.start
          ms.overwrite(p0.start, annStart ?? p0.end, pv)
          // Declared, so a pasted read that it would re-bind is seen (`propText`).
          declareBinding(pv, { kind: 'shadow' })
          const setup = declarePropsPattern(simple, pv, p0.start, names, bodyStmts).join('; ')
          if (setup !== '') {
            if (body?.type === 'BlockStatement') {
              ms.appendRight(body.start + 1, ` ${setup};`)
            } else if (body) {
              ms.appendRight(body.start, `{ ${setup}; return (`)
              ms.appendLeft(body.end, ') }')
            }
          }
        }
      } else if (p0?.type === 'Identifier') {
        propsVar = p0.name
        declareBinding(p0.name, { kind: 'shadow' })
      } else {
        // A defaulted, array or other first param: an ordinary param.
        walkParamDefaults(p0)
        declarePatternAsShadow(p0)
      }
      laterParamsOf.add(p0.start)
      for (const other of params.slice(1)) {
        walkParamDefaults(other)
        declarePatternAsShadow(other)
      }
      laterParamsOf.delete(p0.start)
    } else {
      for (const p of params) {
        walkParamDefaults(p)
        declarePatternAsShadow(p)
      }
    }

    fnStack.push({ propsVar, isComponent, body })
    const outerVars = varStates
    findVarStates(bodyStmts, scopes[scopes.length - 1])
    scopes.push(new Map())
    enterBody(bodyStmts)

    if (body?.type === 'BlockStatement') {
      for (const stmt of body.body ?? []) walkStmt(stmt)
      // Tail detection runs AFTER the walk so component-BODY state
      // (`let loading = state(true)` inside the component) is in scope when
      // the `if` tests are classified — the function scope is still live here.
      // Never for an ASYNC component: its body runs (and awaits) once, and
      // wrapping a tail that contains `await` in a plain `() => { … }`
      // emits a syntax error. There is no re-evaluating branch to restore.
      const wrapFrom = isComponent && !fn.async ? findReactiveTail(body) : null
      if (wrapFrom !== null) {
        ms.appendLeft(wrapFrom, 'return () => {\n')
        ms.appendRight(body.end - 1, '\n}\n')
      }
    } else if (body) {
      walkExpr(body, true)
    }

    fnStack.pop()
    varStates = outerVars
    scopes.pop()
    scopes.pop()
    funcDepth--
    lazy -= deferred
    condDepth = savedCond
    awaitSeen = savedAwait
    exitSeen = savedExit
  }

  /**
   * A node's decorators are expressions evaluated where it is defined. One
   * that gained a call is parenthesized: \`@count().x\` and \`@count()(1)\`
   * are not decorator syntax, \`@(count().x)\` and \`@(count()(1))\` are.
   */
  function walkDecorators(node: N): void {
    for (const d of node.decorators ?? []) {
      const e = d.expression
      const before = rewrites
      walkExpr(e, true)
      if (rewrites > before && e.type !== 'Identifier' && e.type !== 'ParenthesizedExpression') {
        ms.appendRight(e.start, '(')
        ms.appendLeft(e.end, ')')
      }
    }
  }

  /** The `var` names of the current function that are a state in all of it, and whether they have to stay `var` there. */
  let varStates = new Map<string, { kind: NonNullable<MarkerCall['kind']>; stays: boolean }>()

  /**
   * A `var` belongs to the whole function, whatever block it stands in. It is a
   * state everywhere when each declaration of the name makes the same kind of
   * state (`var n` alone changes nothing). Otherwise a state stays in its block,
   * with a warning: outside of it the name is something else.
   */
  function findVarStates(stmts: N[], params?: Map<string, BindingKind>): void {
    varStates = new Map()
    const vars = hoistedVars(stmts)
    const seen = new Set<string>()
    for (const first of vars) {
      const kind = hoistedKind(first)
      const name = first.d.id.name
      if (kind === null || seen.has(name)) continue
      seen.add(name)
      const all = vars.filter(({ d }) => patternBinds(d.id, name))
      const isOther =
        params?.has(name) ||
        stmts.some((st) => st.type === 'FunctionDeclaration' && st.id?.name === name) ||
        all.some((v) => (v.d.init || v.isLoopTarget) && hoistedKind(v) !== kind)
      if (!isOther) varStates.set(name, { kind, stays: all.length > 1 || first.isNested })
      else {
        warn(
          first.d.start,
          `\`${name}\` is declared with \`var\` here, and as something else in the same function: outside its block it is not this state. Declare it with \`let\`, under a name of its own.`,
        )
      }
    }
  }

  /** What a hoisted `var` is made by its marker, or null. */
  function hoistedKind({ d, within }: HoistedVar): MarkerCall['kind'] {
    const marker = markerCall(d)
    if (marker === null) return null
    const callee = marker.init.callee
    const name = callee.type === 'Identifier' ? callee.name : callee.object.name

    return within.some((stmts) => bodyNames(stmts).has(name)) ? null : marker.kind
  }

  /**
   * Enter a body: declare everything it binds before any of it runs, as JS
   * does. A function above `let count = state(0)` reads the state, and one
   * above an inner `const count = 1` reads that, never an outer state. EVERY
   * statement list is walked after this one step (`walkBody`, a function
   * body, a switch body, the module); `plain-walk-structure.test.ts` checks
   * there is no other path.
   */
  function enterBody(stmts: N[]): void {
    for (const n of bodyNames(stmts)) declareBinding(n, { kind: 'shadow' })
    // Only now what each one is: a local named `state` hides the marker.
    const below = new Set<string>()
    for (const st of stmts) {
      const decl = st.type === 'ExportNamedDeclaration' && st.declaration ? st.declaration : st
      if (decl.type === 'ClassDeclaration') collectDeclaredNames(decl, below)
      if (decl.type !== 'VariableDeclaration') continue
      collectDeclaredNames(decl, below)
      for (const d of decl.declarations) {
        const kind = markerCall(d)?.kind
        if (kind) declareBinding(d.id.name, { kind })
      }
    }
    for (const { d } of varStates.size > 0 ? hoistedVars(stmts) : []) {
      const state = varStates.get(d.id.name)
      if (state) declareBinding(d.id.name, { kind: state.kind })
    }
    for (const n of below) ahead.set(`${scopes.length - 1}:${n}`, { depth: funcDepth, usedAt: null })
  }

  /**
   * The names `enterBody` binds: the body's `var`s, and what its own level
   * declares (body-less `declare` / overload signatures included; strict code
   * binds a function in its nearest block, never further out). An import is
   * known already, as a marker or a signal of another file.
   */
  function bodyNames(stmts: N[]): Set<string> {
    const names = new Set<string>()
    hoistScan(stmts, names)
    for (const st of stmts) {
      const d = st.type === 'ExportNamedDeclaration' && st.declaration ? st.declaration : st
      if (d.type === 'TSDeclareFunction' || d.type === 'TSEnumDeclaration') names.add(d.id.name)
      else if (d.type !== 'ImportDeclaration') collectDeclaredNames(d, names)
    }

    return names
  }

  /** A block-like body in a scope of its own. */
  function walkBody(stmts: N[]): void {
    scopes.push(new Map())
    enterBody(stmts)
    for (const st of stmts) walkStmt(st)
    scopes.pop()
  }

  /**
   * The READS inside a binding or assignment pattern — decorators, defaults,
   * computed keys, a member target's object — never the names it binds.
   * Parameters, declarations, catch clauses and for-heads all walk their
   * pattern through this one function.
   */
  function walkParamDefaults(pat: N): void {
    if (!pat) return
    if (pat.type === 'AssignmentPattern') {
      walkExpr(pat.right, true)
      walkParamDefaults(pat.left)
    } else if (pat.type === 'ObjectPattern') {
      for (const p of pat.properties ?? []) {
        if (p.type === 'RestElement') {
          walkParamDefaults(p.argument)
          continue
        }
        if (p.computed && p.key) walkExpr(p.key, true)
        walkParamDefaults(p.value ?? p.key)
      }
    } else if (pat.type === 'ArrayPattern') {
      for (const el of pat.elements ?? []) if (el) walkParamDefaults(el)
    } else if (pat.type === 'RestElement') {
      walkParamDefaults(pat.argument)
    } else if (pat.type === 'TSParameterProperty') {
      walkParamDefaults(pat.parameter)
    } else if (pat.type === 'MemberExpression') {
      // An assignment target: its object (and a computed key) is a read.
      walkExpr(pat.object, true)
      if (pat.computed && pat.property) walkExpr(pat.property, true)
    }
  }

  /**
   * Component tail wrap: the offset of the first top-level `if` whose test
   * mentions a reactive binding and whose branches contain a `return` — or
   * null when the body has no such early return. Bails (with a warning) when
   * the tail contains hoisted declarations the wrap would re-scope.
   */
  function findReactiveTail(body: N): number | null {
    const stmts: N[] = body.body ?? []
    for (let i = 0; i < stmts.length; i++) {
      const s = stmts[i]
      if (s.type !== 'IfStatement') continue
      if (!statementContainsReturn(s)) continue
      if (!mentionsReactive(s.test)) continue
      const tail = stmts.slice(i)
      const bad = tail.some(
        (t) =>
          t.type === 'FunctionDeclaration' ||
          (t.type === 'VariableDeclaration' && t.kind === 'var') ||
          hoistedVars([t]).some(({ d }) => varStates.has(d.id.name)) ||
          (usedAbove.get(t.start) ?? s.start) < s.start,
      )
      if (bad) {
        warn(
          s.start,
          'a reactive early return could not be made live: the statement tail declares a hoisted `function`/`var`, or a name that is used above the conditional. Move those above it, or the branch is evaluated ONCE.',
        )

        return null
      }

      return s.start
    }

    return null
  }

  function statementContainsReturn(s: N): boolean {
    return someNode(s, (n) => n.type === 'ReturnStatement' || (FUNCTION_NODE_TYPES.has(n.type) ? false : undefined))
  }

  /** Does an expression mention a binding this pass treats as reactive? */
  function mentionsReactive(expr: N): boolean {
    return someNode(expr, (n) => {
      if (n.type === 'Identifier') {
        const b = lookup(n.name)

        return !!b && b.kind !== 'shadow'
      }
      // `props.loading` — a props-member read is reactive for components.
      const propsVar = fnStack[fnStack.length - 1]?.propsVar

      return (n.type === 'MemberExpression' && !!propsVar && n.object?.type === 'Identifier' && n.object.name === propsVar) || undefined
    })
  }

  /** Where the current body used `name` first, when the walk has not come to its declaration yet. */
  const usedAt = (name: string): number | null => ahead.get(`${scopes.length - 1}:${name}`)?.usedAt ?? null
  /** The declarations that were used above themselves: their start, and where they were used first. */
  const usedAbove = new Map<number, number>()
  function noteUsedAbove(stmt: N, names: Iterable<string>): void {
    for (const name of names) {
      const at = usedAt(name)
      if (at !== null) usedAbove.set(stmt.start, Math.min(at, usedAbove.get(stmt.start) ?? at))
    }
  }

  function walkStmt(stmt: N): void {
    if (!stmt || typeof stmt.type !== 'string') return
    walkedAt = stmt.start
    switch (stmt.type) {
      case 'ExpressionStatement': {
        if (stmt.directive === 'use plain') return // stripped
        walkExpr(stmt.expression, false)
        return
      }
      case 'VariableDeclaration':
        walkVariableDeclaration(stmt)
        return
      case 'FunctionDeclaration': {
        if (stmt.id?.name) declareBinding(stmt.id.name, { kind: 'shadow' })
        walkFunction(stmt, stmt.id?.name ?? null)
        return
      }
      case 'ClassDeclaration': {
        if (stmt.id?.name) {
          noteUsedAbove(stmt, [stmt.id.name])
          declareBinding(stmt.id.name, { kind: 'shadow' })
        }
        walkClass(stmt)
        return
      }
      case 'ReturnStatement':
        if (stmt.argument) walkExpr(stmt.argument, true)
        return
      case 'IfStatement': {
        walkExpr(stmt.test, true)
        condDepth++
        walkStmt(stmt.consequent)
        if (stmt.alternate) walkStmt(stmt.alternate)
        condDepth--
        if (condDepth === 0 && trackStack.length > 0 && statementContainsReturn(stmt)) {
          exitSeen++
        }

        return
      }
      case 'BlockStatement':
        walkBody(stmt.body)
        return
      case 'ForStatement': {
        scopes.push(new Map())
        if (stmt.init) {
          if (stmt.init.type === 'VariableDeclaration') walkVariableDeclaration(stmt.init, true)
          else walkExpr(stmt.init, false)
        }
        if (stmt.test) walkExpr(stmt.test, true)
        condDepth++
        if (stmt.update) walkExpr(stmt.update, false)
        walkStmt(stmt.body)
        condDepth--
        scopes.pop()

        return
      }
      case 'ForOfStatement':
      case 'ForInStatement': {
        scopes.push(new Map())
        if (stmt.left?.type === 'VariableDeclaration') {
          for (const d of stmt.left.declarations ?? []) {
            declarePatternAsShadow(d.id)
            walkParamDefaults(d.id)
          }
        } else if (targetIdentifier(stmt.left)) {
          const id = targetIdentifier(stmt.left)!
          notePropWrite(id.name)
          const b = lookup(id.name)
          if (b && (b.kind === 'state' || b.kind === 'store' || b.kind === 'derived')) {
            warn(
              id.start,
              `\`for (${id.name} of …)\` writes plain state per iteration — not rewritten. Use a local loop variable and assign once.`,
            )
          }
        } else if (stmt.left) {
          const names = new Set<string>()
          collectPatternNames(stmt.left, names)
          for (const n of names) notePropWrite(n)
          walkParamDefaults(stmt.left)
        }
        walkExpr(stmt.right, true)
        condDepth++
        walkStmt(stmt.body)
        condDepth--
        scopes.pop()

        return
      }
      case 'WhileStatement':
      case 'DoWhileStatement':
        walkExpr(stmt.test, true)
        condDepth++
        walkStmt(stmt.body)
        condDepth--

        return
      case 'SwitchStatement': {
        walkExpr(stmt.discriminant, true)
        condDepth++
        scopes.push(new Map())
        enterBody((stmt.cases ?? []).flatMap((c: N) => c.consequent))
        for (const c of stmt.cases ?? []) {
          if (c.test) walkExpr(c.test, true)
          for (const s of c.consequent ?? []) walkStmt(s)
        }
        scopes.pop()
        condDepth--

        return
      }
      case 'TryStatement': {
        condDepth++
        walkStmt(stmt.block)
        if (stmt.handler) {
          scopes.push(new Map())
          if (stmt.handler.param) {
            declarePatternAsShadow(stmt.handler.param)
            walkParamDefaults(stmt.handler.param)
          }
          walkStmt(stmt.handler.body)
          scopes.pop()
        }
        if (stmt.finalizer) walkStmt(stmt.finalizer)
        condDepth--

        return
      }
      case 'ThrowStatement':
        walkExpr(stmt.argument, true)
        return
      case 'LabeledStatement':
        walkStmt(stmt.body)
        return
      case 'ExportNamedDeclaration':
        // `export { x }` exports the SIGNAL — the live-binding law. Only a
        // wrapped declaration is walked.
        if (stmt.declaration) walkStmt(stmt.declaration)
        return
      case 'ExportDefaultDeclaration': {
        const decl = stmt.declaration
        if (decl?.type === 'FunctionDeclaration' || decl?.type === 'ClassDeclaration' || decl?.type === 'TSDeclareFunction') {
          walkStmt(decl)
        } else if (decl) {
          walkExpr(decl, true)
        }

        return
      }
      case 'ImportDeclaration':
      case 'EmptyStatement':
      case 'DebuggerStatement':
      case 'BreakStatement':
      case 'ContinueStatement':
        return
      case 'TSDeclareFunction':
        // A body-less declaration (\`declare function\`, an overload
        // signature) binds its name and has nothing to rewrite.
        if (stmt.id?.name) declareBinding(stmt.id.name, { kind: 'shadow' })
        return
      case 'TSExportAssignment':
        walkExpr(stmt.expression, true)
        return
      default:
        // Other TS declarations — \`namespace\` / \`module\` / \`enum\` bodies
        // included — are not walked (documented: use \`count()\` there).
        if (stmt.type.startsWith('TS')) return
        if (stmt.body) walkStmt(stmt.body)
        return
    }
  }

  /**
   * The marker call that a declarator is initialized with, and what it makes
   * of the name (null for a `.from()` without its one argument, which is left
   * as written). Both `enterBody` and the declaration itself ask here.
   */
  function markerCall(d: N): MarkerCall | null {
    const init = d.init ? unwrapTs(d.init) : null
    if (init?.type !== 'CallExpression' || d.id?.type !== 'Identifier') return null
    const { callee } = init
    const args: N[] = init.arguments ?? []
    if (callee?.type === 'Identifier') {
      const role = isMarker(callee.name)
      if (role === 'derived') return { form: 'call', role, init, kind: role }
      if (role !== 'state') return null
      const first = args[0] ? unwrapTs(args[0]).type : null

      return { form: 'call', role, init, kind: first === 'ObjectExpression' || first === 'ArrayExpression' ? 'store' : 'state' }
    }
    if (callee?.type !== 'MemberExpression' || callee.computed || callee.object?.type !== 'Identifier') return null
    const role = isMarker(callee.object.name)
    // `state.raw(v)` — explicit opt-out to a SHALLOW signal (replace-the-
    // value semantics) even for a literal object/array initializer.
    if (callee.property?.name === 'raw') return role === 'state' ? { form: 'call', role, init, kind: role } : null
    if (callee.property?.name !== 'from' || (role !== 'state' && role !== 'derived')) return null

    return { form: 'from', role, init, kind: args.length === 1 && args[0].type !== 'SpreadElement' ? role : null }
  }

  function walkVariableDeclaration(stmt: N, inForHead = false): void {
    const decls: N[] = stmt.declarations ?? []
    let allMarkers = decls.length > 0
    const staysVar = stmt.kind === 'var' && decls.some((d) => varStates.get(d.id?.name)?.stays)
    const names = new Set<string>()
    collectDeclaredNames(stmt, names)
    noteUsedAbove(stmt, names)

    for (const d of decls) {
      const marker = markerCall(d)
      // `state.from(sig)` / `derived.from(sig)` — ADOPT an existing signal (a
      // hook result, a store field, a library value) as a plain binding. The
      // declaration becomes the bare expression; reads/writes rewrite exactly
      // like a declared binding. The inverse of `signalOf`.
      if (marker?.form === 'from') {
        const { init, kind } = marker
        if (kind !== null) {
          const [arg] = init.arguments
          ms.remove(init.start, arg.start)
          ms.remove(arg.end, init.end)
          walkExpr(arg, true)
          declareBinding(d.id.name, { kind })
          continue
        }
        warn(init.start, `${marker.role}.from() takes exactly one signal argument.`)
      } else if (marker?.role === 'state') {
        const { init, kind } = marker
        used.state = true
        if (kind === 'store') {
          // DEEP state: `signal(createStore(<literal>))`. The outer signal
          // makes the root read a tracked CALL (so the existing downstream
          // JSX machinery keeps every position live); the store proxy gives
          // per-key granularity for member reads and mutations.
          used.store = true
          ms.overwrite(init.callee.start, init.callee.end, `${emitNames.state}(${emitNames.store}`)
          ms.appendLeft(init.end, ')')
        } else {
          ms.overwrite(init.callee.start, init.callee.end, emitNames.state)
        }
        for (const arg of init.arguments ?? []) walkExpr(arg, true)
        declareBinding(d.id.name, { kind: kind! })
        continue
      } else if (marker?.role === 'derived') {
        const { init } = marker
        used.derived = true
        ms.overwrite(init.callee.start, init.callee.end, emitNames.derived)
        const arg = init.arguments?.[0]
        if (arg) {
          const inner = unwrapTs(arg)
          if (inner.type === 'ArrowFunctionExpression' || inner.type === 'FunctionExpression') {
            // Thunk form: walk as an effect-grade callback (total tracking).
            walkTrackedCallback(inner)
          } else {
            // Expression form: a frame without a callback body.
            openFrame(funcDepth, null, { start: arg.start, end: arg.end })
            walkExpr(arg, true)
            ms.appendLeft(arg.start, '() => ')
            emitPrologue('(', ')')
          }
        }
        declareBinding(d.id.name, { kind: 'derived' })
        continue
      }

      allMarkers = false
      // `var n` beside `var n = state(0)` declares nothing new.
      if (!d.init && stmt.kind === 'var' && varStates.has(d.id?.name)) continue

      // Body-level `const { a, b } = props` inside a component → live reads.
      const fnInfo = fnStack[fnStack.length - 1]
      if (
        fnInfo?.isComponent &&
        fnInfo.propsVar &&
        d.id?.type === 'ObjectPattern' &&
        d.init?.type === 'Identifier' &&
        d.init.name === fnInfo.propsVar &&
        scopes[scopes.length - 1] &&
        decls.length === 1
      ) {
        const simple = analyzePropsPattern(d.id)
        const above = simple === 'complex' ? undefined : [...simple.entries.map((e) => e.local), simple.rest].find((n) => n !== null && usedAt(n) !== null)
        const keptReason = above === undefined ? kept.get(d.id.start) : keptMessage(`\`${above}\` is used above its declaration`, 'Move the destructuring up')
        if (simple !== 'complex' && keptReason !== undefined) {
          warnPropsKept(d.id.start, keptReason)
        } else if (simple !== 'complex') {
          const setup = declarePropsPattern(simple, fnInfo.propsVar, d.id.start, names, [])
          // A `for` head has room for the declaration alone.
          const text = inForHead ? (setup[0] ?? '') : setup.join('; ')
          // Up to the declaration, so that the statement keeps its own `;`: the next line may start with `(` or `[`.
          if (text === '') ms.remove(stmt.start, d.end)
          else ms.overwrite(stmt.start, d.end, text)
          continue
        } else {
          warn(
            d.id.start,
            'complex props destructuring (rest / nested / computed) is not rewritten — it captures values ONCE and loses reactivity. Read properties off `props` directly.',
          )
        }
      }

      // Ordinary declaration: init is an expression, id shadows, and the
      // pattern's own defaults and computed keys are reads (with its names in
      // scope, as JS has them).
      if (d.init) walkExpr(d.init, true)
      declarePatternAsShadow(d.id)
      walkParamDefaults(d.id)
    }

    // `let x = state(0)` → `const` (the binding is never reassigned in the
    // OUTPUT — writes went through `.set`). Only when every declarator was a
    // marker, so a mixed `let a = state(0), b = 1` keeps `let` for `b`. A `var`
    // that is read outside its block, or stands twice, stays one.
    if (allMarkers && stmt.kind !== 'const' && !staysVar) {
      const kindEnd = stmt.start + stmt.kind.length
      ms.overwrite(stmt.start, kindEnd, 'const')
    }
  }

  /**
   * Every part of a class: decorators, the `extends` expression, and each
   * element's decorators, computed key and value (methods, fields, `accessor`
   * fields, abstract members, static blocks).
   */
  function walkClass(cls: N): void {
    walkDecorators(cls)
    // A named class expression binds its own name inside itself (not in its decorators).
    const own = cls.type === 'ClassExpression' && cls.id
    if (own) {
      scopes.push(new Map())
      declareBinding(cls.id.name, { kind: 'shadow' })
    }
    if (cls.superClass) walkExpr(cls.superClass, true)
    for (const el of cls.body?.body ?? []) {
      if (el.type === 'StaticBlock') {
        const outerVars = varStates
        findVarStates(el.body)
        walkBody(el.body)
        varStates = outerVars
        continue
      }
      walkDecorators(el)
      if (el.computed && el.key) walkExpr(el.key, true)
      if ((el.type === 'MethodDefinition' || el.type === 'TSAbstractMethodDefinition') && el.value) {
        walkFunction(el.value, null)
      } else if ((el.type === 'PropertyDefinition' || el.type === 'AccessorProperty') && el.value) {
        walkExpr(el.value, true)
      }
    }
    if (own) scopes.pop()
  }

  // ── Tracked-callback machinery (effect / derived) ─────────────────────────

  const openFrame = (depth: number, prologueAt: number | null, exprBody: TrackFrame['exprBody']): void => {
    trackStack.push({ certain: new Set(), gated: new Set(), within: new Set(), funcDepth: depth, openedIn: funcDepth, jsxDepth, scopeDepth: scopes.length, prologueAt, exprBody })
  }
  /** The reads a run may miss. */
  const unreached = (frame: TrackFrame): string[] => {
    const reads = new Set(frame.gated)
    for (const read of reads) if (typeof read !== 'string') read.defaultTracks.forEach((r) => reads.add(r))

    return [...reads].filter((read) => typeof read === 'string' && !frame.certain.has(read) && !frame.within.has(read)) as string[]
  }

  function walkTrackedCallback(fn: N): void {
    const body = fn.body
    const block = body?.type === 'BlockStatement'
    openFrame(funcDepth + 1, block ? body.start + 1 : null, body && !block ? { start: body.start, end: body.end } : null)
    const savedAwait = awaitSeen
    const savedExit = exitSeen
    awaitSeen = 0
    exitSeen = 0
    walkFunction(fn, null)
    awaitSeen = savedAwait
    exitSeen = savedExit
    emitPrologue('', '')
  }

  /**
   * Close the frame and write its prologue: it reads what a run may miss, each
   * read on its own. A read can fail where the body would not reach it (a prop
   * whose expression in the parent needs what the condition checks); where the
   * body does reach it, the body fails itself. `open` / `close` go around an
   * expression body that needs no prologue.
   */
  function emitPrologue(open: string, close: string): void {
    const frame = trackStack.pop()!
    const prologue = options.native ? '' : unreached(frame).map((read) => ` try { ${read} } catch {}`).join('')
    if (frame.prologueAt !== null) {
      if (prologue !== '') ms.appendRight(frame.prologueAt, prologue)
    } else if (frame.exprBody) {
      ms.appendLeft(frame.exprBody.start, prologue === '' ? open : `{${prologue} return (`)
      ms.appendLeft(frame.exprBody.end, prologue === '' ? close : ') }')
    }
  }

  // ── Expressions ───────────────────────────────────────────────────────────

  /** `recorded`: the path as a whole is, so its steps are not recorded on their own. */
  function walkMember(node: N, recorded: boolean): void {
    const saved = inPath
    inPath = recorded
    walkExpr(node.object, true)
    inPath = saved
    if (node.computed && node.property) walkExpr(node.property, true)
  }
  function walkExpr(node: N, valueUsed: boolean): void {
    if (!node || typeof node.type !== 'string') return
    switch (node.type) {
      case 'Identifier':
        rewriteRead(node)
        return
      case 'Literal':
      case 'ThisExpression':
      case 'Super':
      case 'MetaProperty':
      case 'PrivateIdentifier':
      case 'JSXEmptyExpression':
        return
      case 'ParenthesizedExpression':
      case 'TSAsExpression':
      case 'TSSatisfiesExpression':
      case 'TSNonNullExpression':
      case 'TSTypeAssertion':
      case 'TSInstantiationExpression':
      case 'ChainExpression':
        walkExpr(node.expression, valueUsed)
        return
      case 'TemplateLiteral':
        for (const e of node.expressions ?? []) walkExpr(e, true)
        return
      case 'TaggedTemplateExpression':
        walkExpr(node.tag, true)
        walkExpr(node.quasi, true)
        return
      case 'ArrayExpression':
        for (const el of node.elements ?? []) if (el) walkExpr(el, true)
        return
      case 'ObjectExpression':
        for (const p of node.properties ?? []) {
          if (p.type === 'SpreadElement') {
            walkExpr(p.argument, true)
            continue
          }
          if (p.computed && p.key) walkExpr(p.key, true)
          // `{ x: signalOf(x) }` → `{ x }` — the shorthand the classic source
          // had (the codemod expands `{ x }` this way). Restoring it keeps the
          // round trip byte-exact, which shape-matching consumers (PMTC's store
          // recognizer) rely on.
          if (!p.computed && !p.shorthand && p.key?.type === 'Identifier' && p.value?.type === 'CallExpression') {
            const call = p.value
            const arg = (call.arguments ?? []).length === 1 ? unwrapTs(call.arguments[0]) : null
            const b = arg?.type === 'Identifier' ? lookup(arg.name) : null
            if (
              call.callee?.type === 'Identifier' &&
              isMarker(call.callee.name) === 'signalOf' &&
              arg?.name === p.key.name &&
              b &&
              (b.kind === 'state' || b.kind === 'store' || b.kind === 'derived' || b.kind === 'imported-state')
            ) {
              ms.overwrite(p.start, p.end, p.key.name)
              continue
            }
          }
          if (p.shorthand && p.value?.type === 'Identifier') {
            // `{ count }` — appending `()` in place would be invalid: expand.
            const read = readText(p.value)
            if (read !== null) ms.appendLeft(p.value.end, `: ${read}`)
          } else if (p.value) {
            if (p.value.type === 'FunctionExpression' || p.value.type === 'ArrowFunctionExpression') {
              walkFunction(p.value, null)
            } else {
              walkExpr(p.value, true)
            }
          }
        }

        return
      case 'SpreadElement':
        walkExpr(node.argument, true)
        return
      case 'ArrowFunctionExpression':
      case 'FunctionExpression':
        walkFunction(node, null)
        return
      case 'ClassExpression':
        walkClass(node)
        return
      case 'CallExpression': {
        const callee = node.callee
        if (callee?.type === 'Identifier') {
          const role = isMarker(callee.name)
          if (role === 'effect') {
            used.effect = true
            if (callee.name !== emitNames.effect) {
              ms.overwrite(callee.start, callee.end, emitNames.effect)
            }
            const arg = node.arguments?.[0] ? unwrapTs(node.arguments[0]) : null
            if (arg && (arg.type === 'ArrowFunctionExpression' || arg.type === 'FunctionExpression')) {
              walkTrackedCallback(arg)
            } else {
              warn(node.start, 'effect() expects a function callback.')
              for (const a of node.arguments ?? []) walkExpr(a, true)
            }

            return
          }
          if (role === 'signalOf') {
            // `signalOf(x)` — the escape hatch to the binding's SIGNAL identity
            // (pass it to an API that takes a signal, store it, two-way bind).
            // Compiles to the bare signal reference: no read, no tracking —
            // marked so the JSX pass does not auto-call it (SIGNAL_OF_MARK).
            const args: N[] = node.arguments ?? []
            const arg = args.length === 1 ? unwrapTs(args[0]) : null
            const b = arg?.type === 'Identifier' ? lookup(arg.name) : null
            if (arg && b && (b.kind === 'state' || b.kind === 'store' || b.kind === 'derived' || b.kind === 'imported-state')) {
              ms.overwrite(node.start, node.end, SIGNAL_OF_MARK + arg.name)
              return
            }
            warn(
              node.start,
              'signalOf() takes exactly one state/derived binding declared in plain code (`signalOf(count)`); this call is left as-is and will throw at runtime.',
            )
            for (const a of args) walkExpr(a, true)

            return
          }
          if (role === 'state' || role === 'derived') {
            warn(
              node.start,
              `${role}() must initialize a variable declaration (\`let x = ${role}(…)\`); this call is left as-is and will throw at runtime.`,
            )
            for (const a of node.arguments ?? []) walkExpr(a, true)
            return
          }
        }
        walkExpr(callee, true)
        for (const a of node.arguments ?? []) walkExpr(a, true)

        return
      }
      case 'NewExpression':
        walkExpr(node.callee, true)
        for (const a of node.arguments ?? []) walkExpr(a, true)
        return
      case 'MemberExpression':
        walkMember(node, inPath || recordPath(node))
        return
      case 'AssignmentExpression':
        rewriteAssignment(node, valueUsed)
        return
      case 'UpdateExpression':
        rewriteUpdate(node, valueUsed)
        return
      case 'UnaryExpression':
      case 'AwaitExpression': {
        if (node.type === 'AwaitExpression') {
          walkExpr(node.argument, true)
          awaitSeen++
          return
        }
        walkExpr(node.argument, true)
        return
      }
      case 'YieldExpression':
        if (node.argument) walkExpr(node.argument, true)
        return
      case 'BinaryExpression':
        walkExpr(node.left, true)
        walkExpr(node.right, true)
        return
      case 'LogicalExpression':
        walkExpr(node.left, true)
        condDepth++
        walkExpr(node.right, true)
        condDepth--

        return
      case 'ConditionalExpression':
        walkExpr(node.test, true)
        condDepth++
        walkExpr(node.consequent, true)
        walkExpr(node.alternate, true)
        condDepth--

        return
      case 'SequenceExpression': {
        const exprs: N[] = node.expressions ?? []
        for (let i = 0; i < exprs.length; i++) {
          walkExpr(exprs[i], valueUsed && i === exprs.length - 1)
        }

        return
      }
      case 'ImportExpression':
        walkExpr(node.source, true)
        if (node.options) walkExpr(node.options, true)
        return
      // ── JSX ──
      case 'JSXElement':
      case 'JSXFragment':
        jsxDepth++
        if (node.type === 'JSXElement') walkJsxTag(node)
        walkJsxOpening(node.openingElement)
        for (const c of node.children ?? []) walkJsxChild(c)
        jsxDepth--

        return
      case 'JSXExpressionContainer':
        walkExpr(node.expression, true)
        return
      default:
        if (node.type.startsWith('TS')) return
        return
    }
  }

  let tagUsed = false
  const tagName = moduleScopeNames.has('__plainTag') ? '__plainTag$' : '__plainTag'
  /**
   * A tag that names a prop or state is a read of it: `<Tag>` renders through
   * `_tag` of `@pyreon/core`, which gets that read, so what it renders follows it.
   * The read stands behind every attribute: a spread cannot choose the tag.
   */
  function walkJsxTag(el: N): void {
    const { name, typeArguments, attributes } = el.openingElement
    let root = name
    while (root.type === 'JSXMemberExpression') root = root.object
    if (root.type !== 'JSXIdentifier' || (root === name && !isComponentTag(root.name))) return
    const read = readText(root)
    if (read === null) return
    tagUsed = true
    ms.overwrite(name.start, name.end, tagName)
    if (el.closingElement) ms.overwrite(el.closingElement.name.start, el.closingElement.name.end, tagName)
    ms.appendLeft((attributes.at(-1) ?? typeArguments ?? name).end, ` _tag={${read}${code.slice(root.end, name.end)}}`)
  }

  function walkJsxOpening(opening: N): void {
    if (!opening) return
    for (const attr of opening.attributes ?? []) {
      if (attr.type === 'JSXSpreadAttribute') {
        walkExpr(attr.argument, true)
      } else if (attr.type === 'JSXAttribute' && attr.value) {
        if (attr.value.type === 'JSXExpressionContainer') walkExpr(attr.value.expression, true)
        else if (attr.value.type === 'JSXElement' || attr.value.type === 'JSXFragment')
          walkExpr(attr.value, true)
      }
    }
  }

  function walkJsxChild(child: N): void {
    if (!child || typeof child.type !== 'string') return
    if (child.type === 'JSXExpressionContainer') walkExpr(child.expression, true)
    else if (child.type === 'JSXElement' || child.type === 'JSXFragment') walkExpr(child, true)
    else if (child.type === 'JSXSpreadChild') walkExpr(child.expression, true)
  }

  // ── Writes ────────────────────────────────────────────────────────────────

  const COMPOUND_OPS: Record<string, string> = {
    '+=': '+',
    '-=': '-',
    '*=': '*',
    '/=': '/',
    '%=': '%',
    '**=': '**',
    '&=': '&',
    '|=': '|',
    '^=': '^',
    '<<=': '<<',
    '>>=': '>>',
    '>>>=': '>>>',
  }
  const LOGICAL_ASSIGN: Record<string, string> = { '&&=': '&&', '||=': '||', '??=': '??' }

  let destructureSeq = 0
  /**
   * Returns true when the assignment was rewritten (or deliberately left with
   * a warning after walking its reads); false when the pattern writes no
   * plain state and the ordinary walk should handle it.
   */
  function rewriteDestructuringAssignment(node: N): boolean {
    const left = node.left
    const names = new Set<string>()
    collectPatternNames(left, names)
    const writes: Array<{ name: string; kind: 'state' | 'store' }> = []
    for (const n of names) {
      const b = lookup(n)
      if (!b) continue
      if (b.kind === 'shadow') notePropWrite(n)
      if (b.kind === 'prop') {
        notePropWrite(n)
        walkExpr(node.right, true)
        return true
      }
      if (b.kind === 'derived' || b.kind === 'imported-state') {
        warn(
          left.start,
          `destructuring assignment onto \`${n}\` is not possible — ${b.kind === 'derived' ? 'derived values are read-only' : 'ESM imports are read-only'}.`,
        )
        walkExpr(node.right, true)
        return true
      }
      if (b.kind === 'state' || b.kind === 'store') writes.push({ name: n, kind: b.kind })
    }
    if (writes.length === 0) return false
    const seq = destructureSeq++
    const temp = new Map<string, string>()
    writes.forEach((w, i) => temp.set(w.name, `__plainD${seq}_${i}`))
    const value = `__plainDv${seq}`

    const prevOverride = readOverride
    const prevDepth = readOverrideDepth
    readOverride = temp
    readOverrideDepth = funcDepth
    const target = (t: N, shorthandKey: string | null): void => {
      if (!t) return
      const id = targetIdentifier(t)
      if (id) {
        const tmp = temp.get(id.name)
        if (tmp && lookup(id.name)) ms.overwrite(id.start, id.end, shorthandKey !== null ? `${shorthandKey}: ${tmp}` : tmp)
        return
      }
      switch (t.type) {
        case 'AssignmentPattern':
          target(t.left, shorthandKey)
          walkExpr(t.right, true)
          return
        case 'RestElement':
          target(t.argument, null)
          return
        case 'ArrayPattern':
          for (const el of t.elements ?? []) if (el) target(el, null)
          return
        case 'ObjectPattern':
          for (const p of t.properties ?? []) {
            if (p.type === 'RestElement') {
              target(p.argument, null)
              continue
            }
            if (p.computed && p.key) walkExpr(p.key, true)
            target(p.value, p.shorthand ? p.key.name : null)
          }

          return
        default:
          // member-expression target: its object is a read
          walkExpr(t, true)
      }
    }
    target(left, null)
    readOverride = prevOverride
    readOverrideDepth = prevDepth

    const sets = writes
      .map((w) => {
        const tmp = temp.get(w.name)!
        if (w.kind === 'store') {
          used.store = true
          return `${w.name}.set(${emitNames.store}(${tmp}));`
        }

        return `${w.name}.set(${tmp});`
      })
      .join(' ')
    // Temporaries start at the CURRENT value (untracked `.peek()`), so a
    // default that reads a not-yet-assigned target sees the old value — as JS does.
    const seeds = writes.map((w) => `${temp.get(w.name)} = ${w.name}.peek()`).join(', ')
    ms.appendRight(left.start, `((${value}) => { let ${seeds}; (`)
    ms.overwrite(left.end, node.right.start, ` = ${value}); ${sets} return ${value} })(`)
    walkExpr(node.right, true)
    ms.appendLeft(node.end, ')')

    return true
  }

  function rewriteAssignment(node: N, valueUsed: boolean): void {
    // A write to a name — bare or wrapped (`(count as any) = 1`, `count! = 1`,
    // `(count) = 1`): the rewrite replaces everything from the assignment's
    // start (its wrappers and parentheses included) up to the value.
    const left = node.left
    const id = targetIdentifier(left)
    const target = id ? lookup(id.name) : null
    if (id && target?.kind === 'shadow') notePropWrite(id.name)

    if (id && target) {
      if (target.kind === 'derived') {
        warn(id.start, `cannot assign to derived value \`${id.name}\` — derive it differently or make it state.`)
        walkExpr(node.right, true)
        return
      }
      if (target.kind === 'imported-state') {
        warn(
          id.start,
          `cannot assign to imported state \`${id.name}\` — ESM imports are read-only. Export a setter function from the owning module.`,
        )
        walkExpr(node.right, true)
        return
      }
      if (target.kind === 'prop') {
        notePropWrite(id.name)
        walkExpr(node.right, true)
        return
      }
      if (target.kind === 'store') {
        const name = id.name
        if (node.operator === '=') {
          // Whole reassignment of DEEP state: wrap the new value in a fresh
          // store (so member reads/writes on it stay tracked) and replace
          // through the outer signal — every subscriber re-reads. Coarse,
          // but correct; per-key updates come from mutating properties.
          used.store = true
          ms.overwrite(
            node.start,
            node.right.start,
            valueUsed ? `(${name}.set(${emitNames.store}(` : `${name}.set(${emitNames.store}(`,
          )
          walkExpr(node.right, true)
          ms.appendLeft(node.end, valueUsed ? `)), ${name}())` : '))')

          return
        }
        warn(
          id.start,
          `compound assignment on deep state \`${name}\` is not supported — assign a full value (\`${name} = …\`) or mutate a property (\`${name}.key = …\`).`,
        )
        walkExpr(node.right, true)

        return
      }
      if (target.kind === 'state') {
        const name = id.name
        const op = node.operator
        if (op === '=') {
          // `x = v` → `x.set(v)`; expression position → `(x.set(v), x())`.
          ms.overwrite(node.start, node.right.start, valueUsed ? `(${name}.set(` : `${name}.set(`)
          walkExpr(node.right, true)
          ms.appendLeft(node.end, valueUsed ? `), ${name}())` : ')')

          return
        }
        const bin = COMPOUND_OPS[op]
        if (bin) {
          // `x += v` → `x.set(x() + (v))`.
          const open = valueUsed ? `(${name}.set(${name}() ${bin} (` : `${name}.set(${name}() ${bin} (`
          ms.overwrite(node.start, node.right.start, open)
          walkExpr(node.right, true)
          ms.appendLeft(node.end, valueUsed ? `)), ${name}())` : '))')

          return
        }
        const logical = LOGICAL_ASSIGN[op]
        if (logical) {
          // `x ||= v` → `x() || x.set(v)` (assign only when the base op says so);
          // expression position returns the settled value.
          const open = valueUsed
            ? `(${name}() ${logical} (${name}.set(`
            : `${name}() ${logical} ${name}.set(`
          ms.overwrite(node.start, node.right.start, open)
          walkExpr(node.right, true)
          ms.appendLeft(node.end, valueUsed ? `), ${name}()))` : ')')

          return
        }
      }
    }

    // Destructuring assignment onto plain state → IIFE over fresh temporaries:
    //   `[a, b] = rhs`  →  `((v) => { let t0, t1; ([t0, t1] = v); a.set(t0); b.set(t1); return v })(rhs)`
    // The pattern keeps its own shape, so iteration protocol, defaults, rest
    // and nesting behave exactly as in JS; the rhs is evaluated first and the
    // expression still yields it. Non-state targets stay in the pattern and are
    // assigned by it (closure-visible). A derived/imported/prop target cannot
    // be written at all → warn and leave the statement untouched.
    if (left?.type === 'ObjectPattern' || left?.type === 'ArrayPattern') {
      if (node.operator === '=' && rewriteDestructuringAssignment(node)) return
    }

    // Member writes whose ROOT is plain state: silent-mutation trap → warn.
    // DEEP-state roots are the exception — the store proxy's set trap
    // notifies the key's subscribers, so `user.name = v` just works.
    if (left?.type === 'MemberExpression') {
      let root: N = left
      while (root?.type === 'MemberExpression') root = root.object
      if (root?.type === 'Identifier') {
        const rb = lookup(root.name)
        if (rb && (rb.kind === 'state' || rb.kind === 'derived')) {
          warn(
            left.start,
            `mutating a property of plain state \`${root.name}\` does not notify subscribers — replace the value instead: \`${root.name} = { …${root.name}, key: v }\`, or declare it with a literal object/array initializer to get DEEP state.`,
          )
        } else if (rb?.kind === 'imported-state') {
          // The cross-module registry carries only NAMES — whether the
          // owning module declared deep (store) or shallow state is not
          // visible here, so the guidance is conditional, never a false
          // certainty in either direction.
          warn(
            left.start,
            `mutating a property of imported state \`${root.name}\` notifies only if the owning module declared it DEEP (a literal object/array initializer). For shallow state, export a setter from the owning module.`,
          )
        }
      }
      // Rewrites the root read (`user().name = v`). The path it writes is not
      // recorded as a read: a conditional writer would hoist its own target
      // into the prologue and run again on every write.
      walkMember(left, false)
      walkExpr(node.right, true)

      return
    }

    walkAssignTarget(left)
    walkExpr(node.right, true)
  }

  /** A pattern writing no plain state walks its own reads; anything else is walked as written. */
  function walkAssignTarget(left: N): void {
    if (left?.type === 'ObjectPattern' || left?.type === 'ArrayPattern') walkParamDefaults(left)
    else if (left) walkExpr(left, false)
  }

  function rewriteUpdate(node: N, valueUsed: boolean): void {
    const arg = node.argument
    const id = targetIdentifier(arg)
    const target = id ? lookup(id.name) : null
    if (id && target?.kind === 'shadow') notePropWrite(id.name)
    if (id && target?.kind === 'state') {
      const name = id.name
      const bin = node.operator === '++' ? '+' : '-'
      if (!valueUsed) {
        ms.overwrite(node.start, node.end, `${name}.set(${name}() ${bin} 1)`)
      } else if (node.prefix) {
        ms.overwrite(node.start, node.end, `(${name}.set(${name}() ${bin} 1), ${name}())`)
      } else {
        // Postfix value is the OLD value — evaluate once via an IIFE.
        ms.overwrite(
          node.start,
          node.end,
          `((__v) => (${name}.set(__v ${bin} 1), __v))(${name}())`,
        )
      }

      return
    }
    if (id && target?.kind === 'prop') {
      notePropWrite(id.name)
      return
    }
    if (id && target && (target.kind === 'derived' || target.kind === 'imported-state' || target.kind === 'store')) {
      warn(
        id.start,
        target.kind === 'store'
          ? `cannot apply \`${node.operator}\` to deep state \`${id.name}\` — mutate a property or assign a full value.`
          : `cannot update \`${id.name}\` — it is not writable state.`,
      )

      return
    }
    if (arg?.type === 'MemberExpression') {
      let root: N = arg
      while (root?.type === 'MemberExpression') root = root.object
      if (root?.type === 'Identifier') {
        const rb = lookup(root.name)
        if (rb?.kind === 'state') {
          warn(
            arg.start,
            `mutating a property of plain state \`${root.name}\` does not notify subscribers — replace the value instead.`,
          )
        } else if (rb?.kind === 'imported-state') {
          warn(
            arg.start,
            `mutating a property of imported state \`${root.name}\` notifies only if the owning module declared it DEEP (a literal object/array initializer).`,
          )
        }
      }
      walkMember(arg, false)

      return
    }
    if (arg) walkExpr(arg, valueUsed)
  }

  // ── Run ───────────────────────────────────────────────────────────────────
  findVarStates(program.body)
  enterBody(program.body)
  for (const stmt of program.body as N[]) walkStmt(stmt)

  // Strip the directive + marker imports — CONTENT only, newlines kept, so
  // every line number below stays aligned with the source (downstream
  // warnings and the JSX transform's sourcemap stay truthful).
  for (const r of stripRanges) {
    ms.remove(r.start, r.end)
  }

  // Inject the reactivity imports the rewrites need.
  const needed: string[] = []
  if (used.state && !(emitNames.state === 'signal' && reactivityImported.has('signal'))) {
    needed.push(emitNames.state === 'signal' ? 'signal' : `signal as ${emitNames.state}`)
  }
  if (used.derived && !(emitNames.derived === 'computed' && reactivityImported.has('computed'))) {
    needed.push(emitNames.derived === 'computed' ? 'computed' : `computed as ${emitNames.derived}`)
  }
  if (used.effect && !(emitNames.effect === 'effect' && reactivityImported.has('effect'))) {
    needed.push(emitNames.effect === 'effect' ? 'effect' : `effect as ${emitNames.effect}`)
  }
  if (used.store && !(emitNames.store === 'createStore' && reactivityImported.has('createStore'))) {
    needed.push(emitNames.store === 'createStore' ? 'createStore' : `createStore as ${emitNames.store}`)
  }
  const fromCore = [
    ...(splitPropsUsed ? [`splitProps as ${splitPropsName}`] : []),
    ...(tagUsed ? [`_tag as ${tagName}`] : []),
  ]
  if (fromCore.length > 0) {
    // They live in `@pyreon/core` (a plain module already depends on it via
    // `@pyreon/core/plain`); injected under internal aliases so they can never
    // collide with a user binding.
    const coreImport = `import { ${fromCore.join(', ')} } from '@pyreon/core'; `
    ms.appendLeft(stripRanges.length > 0 ? stripRanges[0]!.start : (program.body[0]?.start ?? 0), coreImport)
  }
  if (needed.length > 0) {
    const importText = `import { ${needed.join(', ')} } from '${REACTIVITY_SOURCE}'`
    if (reactivityImport) {
      const last = reactivityImport.specifiers[reactivityImport.specifiers.length - 1]
      ms.appendLeft(last.end, `, ${needed.join(', ')}`)
    } else if (stripRanges.length > 0) {
      // Reuse a stripped slot — the import lands on the line the marker
      // import (or directive) occupied, keeping the line count identical.
      ms.appendLeft(stripRanges[0]!.start, importText)
    } else {
      const first = program.body[0]
      ms.appendLeft(first ? first.start : 0, `${importText}\n`)
    }
  }

  return {
    code: ms.toString(),
    warnings,
    map: ms.generateMap({ source: filename, includeContent: true, hires: 'boundary' }),
  }
}
