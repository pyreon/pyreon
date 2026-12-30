/**
 * Pyreon Pattern Interceptor — detects Pyreon-specific anti-patterns in
 * code that has ALREADY committed to the framework (imports are Pyreon,
 * not React). Complements `react-intercept.ts` — the React detector
 * catches "coming from React" mistakes; this one catches "using Pyreon
 * wrong" mistakes.
 *
 * Catalog of detected patterns (grounded in `.agents/rules/anti-patterns.md`):
 *
 *  - `for-missing-by` — `<For each={...}>` without a `by` prop
 *  - `for-with-key`   — `<For key={...}>` (JSX reserves `key`; the keying
 *                       prop is `by` in Pyreon)
 *  - `props-destructured` — `({ foo }: Props) => <JSX />` destructures at
 *                       the component signature; reading is captured once
 *                       and loses reactivity. Access `props.foo` instead
 *                       or use `splitProps(props, [...])`.
 *  - `props-destructured-body` — `const { foo } = props` written
 *                       SYNCHRONOUSLY in a component body — the body-scope
 *                       companion to `props-destructured`. Same capture-
 *                       once death; nested-function destructures (handler
 *                       / effect / returned accessor) are NOT flagged
 *                       (they re-read `props` per invocation).
 *  - `process-dev-gate` — `typeof process !== 'undefined' &&
 *                       process.env.NODE_ENV !== 'production'` is dead
 *                       code in real Vite browser bundles. Use
 *                       `import.meta.env?.DEV` instead.
 *  - `empty-theme`    — `.theme({})` chain is a no-op; remove it.
 *  - `raw-add-event-listener` — raw `addEventListener(...)` in a component
 *                       or hook body. Use `useEventListener(...)` from
 *                       `@pyreon/hooks` for auto-cleanup.
 *  - `raw-remove-event-listener` — same, for removeEventListener.
 *  - `date-math-random-id` — `Date.now() + Math.random()` / template-concat
 *                       variants. Under rapid operations (paste, clone)
 *                       collision probability is non-trivial. Use a
 *                       monotonic counter.
 *  - `css-prop-on-component` — `<Card css={…}>`: CSS passed to a component
 *                      through a prop. A one-off look is a named
 *                      `.multiple()` modifier (`<Card multiple="look" />`);
 *                      `css` is the escape hatch for a selector or at-rule.
 *  - `register-spread-with-id` — a JSX element that spreads the
 *                      `register(…)` of a Pyreon form binding AND sets
 *                      `id`, in either order. `register()` returns its own
 *                      `id`, which `labelProps()` and focus-on-error use:
 *                      with the spread last the generated id wins and a
 *                      `<label for>` points at nothing; with `id` last,
 *                      `labelProps().for` and `focusFirstError` miss the
 *                      field. Use `labelProps`. Also a `name` BEFORE the
 *                      spread: `register()` returns a `name` too, so the
 *                      author's is lost. Write it after the spread.
 *  - `on-click-undefined` — `onClick={undefined}` explicitly; the runtime
 *                       used to crash on this pattern. Omit the prop.
 *  - `signal-write-as-call` — `sig(value)` is a no-op read that ignores
 *                       its argument; the runtime warns in dev. Static
 *                       detector spots it pre-runtime when `sig` was
 *                       declared as `const sig = signal(...)` /
 *                       `computed(...)` and called with ≥1 argument.
 *  - `static-return-null-conditional` — `if (cond) return null` at the
 *                       top of a component body runs ONCE; signal changes
 *                       in `cond` never re-evaluate the early-return.
 *                       Wrap in a returned reactive accessor.
 *  - `static-early-return-conditional` — `if (loading()) return <Skeleton/>`
 *                       at the top of a component body, where the condition
 *                       reads a tracked signal/computed binding. Evaluated
 *                       exactly once at mount — the component is pinned to
 *                       that branch forever. Use `<Show>` or a returned
 *                       reactive accessor. (The `return null` shape stays
 *                       with `static-return-null-conditional`.)
 *  - `props-early-return-conditional` — `if (props.loading) return <Skeleton/>`
 *                       at the top of a component body. Same run-once pin as
 *                       `static-early-return-conditional`, with the condition
 *                       reading a PROP: a reactive prop is a getter, read once
 *                       here. Use `<Show when={() => props.loading}>` or a
 *                       returned accessor.
 *  - `props-object-copy` — `Object.assign({}, props, …)` or `{ ...props }` in
 *                       a component body's setup scope copies each prop's
 *                       CURRENT value; the getters (reactive props) are gone.
 *                       Use `mergeProps` / `splitProps`. A JSX spread
 *                       (`<div {...props}>`) is not a copy and is not flagged.
 *  - `as-unknown-as-vnodechild` — defensive `as unknown as VNodeChild`
 *                       cast on JSX returns is unnecessary (`JSX.Element`
 *                       is already assignable to `VNodeChild`).
 *  - `island-never-with-registry-entry` — an `island()` declared with
 *                       `hydrate: 'never'` is also registered in the same
 *                       file's `hydrateIslands({ ... })` call. The whole
 *                       point of `'never'` is shipping zero client JS;
 *                       registering pulls the component module into the
 *                       client bundle graph (the runtime short-circuits
 *                       and never calls the loader, but the bundler still
 *                       includes the import). Drop the registry entry.
 *  - `query-options-as-function` — `useQuery({ ... })` with an object
 *                       literal captures the options ONCE. `@pyreon/query`
 *                       hooks take options as a FUNCTION so `queryKey` can
 *                       read signals and refetch reactively — wrap it:
 *                       `useQuery(() => ({ ... }))`.
 *  - `accessor-uncalled-in-template` — a tracked accessor binding
 *                       interpolated UNCALLED into a template literal
 *                       (`` `${itemWidth}%` `` where `itemWidth =
 *                       computed(...)`) stringifies the function SOURCE
 *                       into the output — a CSS value / text silently
 *                       renders `() => …`. Call it: `${itemWidth()}`.
 *  - `for-stale-item-field` — a keyed `<For>` row reads a field of its item
 *                       (`t.done`, a destructured `{ done }`, or the item
 *                       passed to a same-file component that reads
 *                       `props.todo.done`) while the same file replaces items
 *                       under their key (`{ ...t, done }` in a `.map`, `.with`,
 *                       `splice`, `xs[i] =`). The web row runs once per key,
 *                       so the read keeps the first value; iOS/Android redraw.
 *                       See `stale-for-item.ts`.
 *  - `accessor-uncalled-in-condition` — a tracked accessor binding used
 *                       BARE (or under `!`) as an `if`/ternary condition
 *                       outside JSX. An accessor is a function — always
 *                       truthy — so `if (!has)` is dead and `if (has)`
 *                       always-taken. Call it: `if (!has())`.
 *
 * Two-mode surface mirrors `react-intercept.ts`:
 *  - `detectPyreonPatterns(code)` — diagnostics only
 *  - `hasPyreonPatterns(code)`   — fast regex pre-filter
 *
 * ## fixable
 *
 * A diagnostic reports `fixable: true` exactly when it brings an edit, and
 * `migratePyreonCode` (`pyreon-migrate.ts`) applies those edits. Only three
 * codes have one (`AUTO_FIXABLE_PYREON_CODES`): `signal-write-as-call`,
 * `for-with-key` and `as-unknown-as-vnodechild`, and only where the file says
 * that the name is Pyreon's and the edit keeps what the code does. Every other
 * finding stays `fixable: false`: the fix needs human judgement, and claiming
 * otherwise would mislead a consumer who wires their UX off the flag. The
 * contract is locked in `tests/pyreon-intercept.test.ts` ("fixable contract")
 * and in `tests/pyreon-migrate.test.ts`.
 *
 * Designed for three consumers:
 *  1. Compiler pre-pass warnings during build
 *  2. CLI `pyreon doctor`
 *  3. MCP server `validate` tool
 */

import { detectPlain, transformPlain } from './plain'
import { filterSuppressed } from './detector-suppression'
import ts from 'typescript'
import { findChartsLegacyImports } from './charts-migration'
import { canBeKeyFunction, isOneValueWrite, PyreonNames, signalFactoryOf, type SourceOptions } from './pyreon-names'
import { findStaleForItemReads } from './stale-for-item'
import { assertClassicTs } from './ts'

// ═══════════════════════════════════════════════════════════════════════════════
// Types
// ═══════════════════════════════════════════════════════════════════════════════

export type PyreonDiagnosticCode =
  | 'for-missing-by'
  | 'for-with-key'
  | 'props-destructured'
  | 'props-destructured-body'
  | 'process-dev-gate'
  | 'empty-theme'
  | 'raw-add-event-listener'
  | 'raw-remove-event-listener'
  | 'date-math-random-id'
  | 'on-click-undefined'
  | 'signal-write-as-call'
  | 'static-return-null-conditional'
  | 'static-early-return-conditional'
  | 'props-early-return-conditional'
  | 'props-object-copy'
  | 'as-unknown-as-vnodechild'
  | 'island-never-with-registry-entry'
  | 'query-options-as-function'
  | 'accessor-uncalled-in-template'
  | 'accessor-uncalled-in-condition'
  | 'charts-legacy-import'
  | 'plain-mode'
  | 'for-stale-item-field'
  | 'css-prop-on-component'
  | 'register-spread-with-id'

export interface PyreonDiagnostic {
  /** Machine-readable code for filtering + programmatic handling */
  code: PyreonDiagnosticCode
  /** Human-readable message explaining the issue */
  message: string
  /** 1-based line number */
  line: number
  /** 0-based column */
  column: number
  /** The code as written */
  current: string
  /** The suggested Pyreon fix */
  suggested: string
  /** Whether a mechanical auto-fix is safe */
  fixable: boolean
}

/** The repair of one finding: `start` to `end` becomes `text`. */
export interface PyreonEdit {
  start: number
  end: number
  text: string
  /** What the change replaces, and what stands there after it. */
  before: string
  after: string
  /** One-line human summary. */
  description: string
}

// ═══════════════════════════════════════════════════════════════════════════════
// Detection context
// ═══════════════════════════════════════════════════════════════════════════════

interface DetectContext {
  sf: ts.SourceFile
  code: string
  diagnostics: PyreonDiagnostic[]
  /** The findings with a safe repair. */
  edits: Map<PyreonDiagnostic, PyreonEdit>
  /** Whose the names of the file are. */
  names: PyreonNames
  /**
   * The module is Plain Mode (`'use plain'` / `@pyreon/core/plain` import).
   * The dialect-aware detectors early-return: destructured props and
   * reactive early returns are CORRECT there — the compiler's plain
   * pre-pass rewrites them — so flagging them would tell a plain-mode
   * user their correct code is broken.
   */
  plainMode: boolean
  /**
   * Identifiers bound to `signal(...)` or `computed(...)` calls anywhere in
   * the file, by name. Populated by `collectAccessorBindings()` before the main
   * detection walk, for the detectors of a missing call and of an early return.
   */
  signalBindings: Set<string>
  /**
   * Identifiers bound to a `useX(...)` hook call (`const x = useX(...)` —
   * PascalCase after `use`). Populated by `collectAccessorBindings()`.
   * Kept SEPARATE from `signalBindings`: a hook result can be anything.
   * Consumed by the accessor-uncalled
   * detectors (evidence-gated, see `zeroArgCalled`) and by the hook tier of
   * `static-early-return-conditional` (zero-arg call in the condition).
   */
  hookBindings: Set<string>
  /**
   * Identifiers invoked as a PLAIN zero-arg call `x()` (not optional-chained
   * `x?.()`) anywhere in the file. Evidence set for the hook tier of the
   * accessor-uncalled detectors: a hook result may legitimately be a plain
   * value (`useId()` → string) or nullable (`useRouter()` → router | null),
   * so a bare `${x}` / `if (x)` on a hook binding fires ONLY when the file
   * also calls `x()` — proof the binding is a function, which makes the
   * uncalled use definitively wrong. Signal/computed bindings need no
   * evidence (the factory return is always a callable).
   */
  zeroArgCalled: Set<string>
  /**
   * Names ALSO bound by a non-accessor declaration/param/import somewhere
   * in the file — ambiguous under the scope-blind collector; the accessor-
   * uncalled detectors skip them. See `AccessorBindings.otherBound`.
   */
  otherBound: Set<string>
  /**
   * Names of `island()` declarations carrying `hydrate: 'never'`. Populated
   * by `collectNeverIslandNames()` before the main detection walk. Used by
   * `detectIslandNeverWithRegistry` to flag entries in
   * `hydrateIslands({ ... })` whose key matches a never-strategy island.
   *
   * Cross-call detection: the never-vs-registry mismatch is only catchable
   * when both sides live in the same source. In real apps the `island()`
   * declarations sit in `src/islands.ts` and the `hydrateIslands()` call
   * sits in `src/entry-client.ts`. The static detector covers the common
   * "all in one file" case (which catches the bug while users are first
   * learning the API); the cross-file case is the territory of `pyreon
   * doctor --only islands-audit`.
   */
  neverIslandNames: Set<string>
  /** Pyreon bindings a `register(…)` spread is checked against. See `collectFormBindings`. */
  formBindings: FormBindings
}

function getNodeText(ctx: DetectContext, node: ts.Node): string {
  return ctx.code.slice(node.getStart(ctx.sf), node.getEnd())
}

function pushDiag(
  ctx: DetectContext,
  node: ts.Node,
  code: PyreonDiagnosticCode,
  message: string,
  current: string,
  suggested: string,
  /** `false`: the repair needs a human. */
  edit: PyreonEdit | false,
): void {
  const { line, character } = ctx.sf.getLineAndCharacterOfPosition(node.getStart(ctx.sf))
  const diagnostic: PyreonDiagnostic = {
    code,
    message,
    line: line + 1,
    column: character,
    current: current.trim(),
    suggested: suggested.trim(),
    fixable: edit !== false,
  }
  ctx.diagnostics.push(diagnostic)
  if (edit) ctx.edits.set(diagnostic, edit)
}

// ═══════════════════════════════════════════════════════════════════════════════
// JSX helpers
// ═══════════════════════════════════════════════════════════════════════════════

export function getJsxTagName(node: ts.JsxOpeningLikeElement): string {
  const t = node.tagName
  if (ts.isIdentifier(t)) return t.text
  return ''
}

export function findJsxAttribute(
  node: ts.JsxOpeningLikeElement,
  name: string,
): ts.JsxAttribute | undefined {
  for (const attr of node.attributes.properties) {
    if (ts.isJsxAttribute(attr) && ts.isIdentifier(attr.name) && attr.name.text === name) {
      return attr
    }
  }

  return undefined
}

// ═══════════════════════════════════════════════════════════════════════════════
// Pattern: <For> without `by` / with `key`
// ═══════════════════════════════════════════════════════════════════════════════

function detectForWithKey(ctx: DetectContext, tag: ts.Identifier, keyAttr: ts.JsxAttribute): void {
  const value = keyAttr.initializer && ts.isJsxExpression(keyAttr.initializer) ? keyAttr.initializer.expression : undefined
  const isKeyFunction = value !== undefined && canBeKeyFunction(value, ctx.names)
  const { name } = keyAttr
  pushDiag(
    ctx,
    keyAttr,
    'for-with-key',
    '`key` on <For> is reserved by JSX for VNode reconciliation and is extracted before the prop reaches the runtime. In Pyreon, use `by` for list identity.',
    getNodeText(ctx, keyAttr),
    isKeyFunction ? getNodeText(ctx, keyAttr).replace(/^key\b/, 'by') : 'by={(item) => item.id}',
    isKeyFunction &&
      ctx.names.isPyreons(tag, 'For') && {
        start: name.getStart(ctx.sf),
        end: name.getEnd(),
        text: 'by',
        before: 'key',
        after: 'by',
        description: '`<For key={…}>` → `<For by={…}>`',
      },
  )
}

function detectForKeying(ctx: DetectContext, node: ts.JsxOpeningLikeElement): void {
  const tag = node.tagName
  if (!ts.isIdentifier(tag) || tag.text !== 'For' || ctx.names.isAnothers(tag, 'For')) return

  const keyAttr = findJsxAttribute(node, 'key')
  const byAttr = findJsxAttribute(node, 'by')
  // Beside a `by`, it is the key of the `<For>` itself in a list.
  if (keyAttr && !byAttr) detectForWithKey(ctx, tag, keyAttr)

  const eachAttr = findJsxAttribute(node, 'each')
  if (eachAttr && !byAttr && !keyAttr) {
    // The fix is the author's own tag with `by` added after `each`, so it keeps
    // their expression (`each={visible()}`) instead of a generic `each={items}`.
    const current = getNodeText(ctx, node)
    const afterEach = eachAttr.getEnd() - node.getStart(ctx.sf)
    pushDiag(
      ctx,
      node,
      'for-missing-by',
      '<For each={...}> requires a `by` prop: it keys the rows, and a <For> without one throws when it mounts.',
      current,
      `${current.slice(0, afterEach)} by={(item) => item.id}${current.slice(afterEach)}`,
      false,
    )
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// Pattern: destructured props in component signature
// ═══════════════════════════════════════════════════════════════════════════════

function containsJsx(node: ts.Node): boolean {
  let found = false
  function walk(n: ts.Node): void {
    if (found) return
    if (
      ts.isJsxElement(n) ||
      ts.isJsxSelfClosingElement(n) ||
      ts.isJsxFragment(n) ||
      ts.isJsxOpeningElement(n)
    ) {
      found = true
      return
    }
    ts.forEachChild(n, walk)
  }
  ts.forEachChild(node, walk)
  // Also allow expression-body arrow fns
  if (!found) {
    if (
      ts.isArrowFunction(node) &&
      !ts.isBlock(node.body) &&
      (ts.isJsxElement(node.body) ||
        ts.isJsxSelfClosingElement(node.body) ||
        ts.isJsxFragment(node.body))
    ) {
      found = true
    }
  }

  return found
}

function detectPropsDestructured(
  ctx: DetectContext,
  node: ts.ArrowFunction | ts.FunctionDeclaration | ts.FunctionExpression,
): void {
  if (ctx.plainMode) return // Plain Mode rewrites this shape — correct by design
  if (!node.parameters.length) return
  const first = node.parameters[0]
  if (!first || !ts.isObjectBindingPattern(first.name)) return
  if (first.name.elements.length === 0) return

  // Heuristic: only flag functions that actually render JSX (component
  // functions), not arbitrary callbacks that happen to destructure an
  // options bag.
  if (!containsJsx(node)) return

  pushDiag(
    ctx,
    first,
    'props-destructured',
    'Destructuring props at the component signature captures the values ONCE during setup — subsequent signal writes in the parent do not update the destructured locals. Access `props.x` directly, or use `splitProps(props, [...])` to carve out a group while preserving reactivity.',
    getNodeText(ctx, first),
    '(props: Props) => /* read props.x directly */',
    false,
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// Pattern: body-scope `const { x } = props` destructure
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Strip the wrappers that can sit between `=` and the props identifier
 * (`const { x } = (props as Props)!`) so we can compare the base
 * expression's identity to the component's first-parameter name.
 */
function unwrapInitializer(expr: ts.Expression): ts.Expression {
  let cur = expr
  let prev: ts.Expression | undefined
  while (cur !== prev) {
    prev = cur
    if (ts.isParenthesizedExpression(cur)) cur = cur.expression
    else if (ts.isAsExpression(cur)) cur = cur.expression
    else if (ts.isSatisfiesExpression(cur)) cur = cur.expression
    else if (ts.isNonNullExpression(cur)) cur = cur.expression
  }

  return cur
}

/**
 * Body-scope companion to {@link detectPropsDestructured}. Flags
 * `const { x } = props` (also `let` / `var`, aliases, defaults, rest,
 * nested patterns) written SYNCHRONOUSLY in a component's body.
 *
 * Why this is the footgun: the compiler emits `<C prop={sig()} />` as a
 * getter-shaped reactive prop. `const { x } = props` fires that getter
 * exactly ONCE at setup — `x` is a dead snapshot, never re-reads when
 * the signal changes. `props.x` (live member access inside a tracking
 * scope) or `splitProps(props, ['x'])` preserve the subscription.
 *
 * Precision (zero false positives is the priority — a missed body-scope
 * destructure is acceptable, a wrong one is not):
 *  - Only PascalCase, JSX-rendering functions (`isComponentShapedFunction`
 *    + `containsJsx`) — a plain helper that happens to destructure an
 *    options bag named `props` is NOT a component and is left alone —
 *    PLUS the component-by-position HOC shape: an anonymous
 *    return-position arrow whose first param is literally `props`
 *    (`const withX = (W) => (props) => {…}`) — see
 *    `isReturnedPropsComponent` for its own FP gating.
 *  - The initializer must be the bare first-parameter identifier
 *    (`= props`), unwrapped through paren / `as` / `satisfies` / `!`.
 *    `const { x } = props.nested` and `= someOtherObject` are NOT
 *    flagged (rarer shapes; out of the canonical scope).
 *  - The destructure must be at the component-body top scope. A nested
 *    function boundary (`onClick` handler, `effect(() => …)`, a returned
 *    reactive accessor) re-reads `props` on each invocation, so those
 *    destructures are reactivity-correct — the walk does NOT descend
 *    into nested functions.
 *  - The first parameter must itself be a plain identifier; the
 *    parameter-destructure shape (`({ x }) => …`) is the existing
 *    `detectPropsDestructured`'s job, not this one.
 */
function detectPropsDestructuredBody(
  ctx: DetectContext,
  node: ts.ArrowFunction | ts.FunctionDeclaration | ts.FunctionExpression,
): void {
  if (ctx.plainMode) return // Plain Mode rewrites this shape — correct by design
  // Component-by-NAME (PascalCase) or component-by-POSITION (the anonymous
  // arrow a HOC returns, `props`-param-gated) — see isReturnedPropsComponent.
  if (!isComponentShapedFunction(node) && !isReturnedPropsComponent(node)) return
  if (!containsJsx(node)) return
  if (!node.parameters.length) return
  const first = node.parameters[0]
  // First param must be a plain identifier — the destructured-param
  // shape is detectPropsDestructured's domain.
  if (!first || !ts.isIdentifier(first.name)) return
  const paramName = first.name.text
  const body = node.body
  if (!body || !ts.isBlock(body)) return

  function walk(n: ts.Node): void {
    // Do NOT descend into nested functions: a `const { x } = props`
    // inside a handler / effect / returned accessor re-reads on every
    // invocation and is reactivity-correct.
    if (
      ts.isArrowFunction(n) ||
      ts.isFunctionExpression(n) ||
      ts.isFunctionDeclaration(n) ||
      ts.isMethodDeclaration(n) ||
      ts.isGetAccessorDeclaration(n) ||
      ts.isSetAccessorDeclaration(n)
    ) {
      return
    }
    if (
      ts.isVariableDeclaration(n) &&
      ts.isObjectBindingPattern(n.name) &&
      n.name.elements.length > 0 &&
      n.initializer
    ) {
      const base = unwrapInitializer(n.initializer)
      if (ts.isIdentifier(base) && base.text === paramName) {
        pushDiag(
          ctx,
          n,
          'props-destructured-body',
          `Destructuring \`${paramName}\` in the component body captures the values ONCE during setup — the compiler emits signal-driven props as getters, so the destructured locals are dead snapshots that never update when the parent rewrites them. Read \`${paramName}.x\` directly inside the reactive scope (JSX / effect / computed), or use \`splitProps(${paramName}, ['x', ...])\` to carve out a group while preserving reactivity.`,
          getNodeText(ctx, n),
          `// read ${paramName}.x directly, or: const [local] = splitProps(${paramName}, ['x'])`,
          false,
        )
      }
    }
    ts.forEachChild(n, walk)
  }
  for (const stmt of body.statements) walk(stmt)
}

// ═══════════════════════════════════════════════════════════════════════════════
// Pattern: typeof process !== 'undefined' && process.env.NODE_ENV !== 'production'
// ═══════════════════════════════════════════════════════════════════════════════

function isTypeofProcess(node: ts.Expression): boolean {
  if (!ts.isBinaryExpression(node)) return false
  if (node.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken) return false
  if (!ts.isTypeOfExpression(node.left)) return false
  if (!ts.isIdentifier(node.left.expression) || node.left.expression.text !== 'process') return false

  return ts.isStringLiteral(node.right) && node.right.text === 'undefined'
}

function isProcessNodeEnvProdGuard(node: ts.Expression): boolean {
  if (!ts.isBinaryExpression(node)) return false
  if (node.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken) return false
  // process.env.NODE_ENV
  const left = node.left
  if (!ts.isPropertyAccessExpression(left)) return false
  if (!ts.isIdentifier(left.name) || left.name.text !== 'NODE_ENV') return false
  if (!ts.isPropertyAccessExpression(left.expression)) return false
  if (
    !ts.isIdentifier(left.expression.name) ||
    left.expression.name.text !== 'env'
  ) {
    return false
  }
  if (!ts.isIdentifier(left.expression.expression)) return false
  if (left.expression.expression.text !== 'process') return false

  return ts.isStringLiteral(node.right) && node.right.text === 'production'
}

function detectProcessDevGate(ctx: DetectContext, node: ts.BinaryExpression): void {
  if (node.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) return
  // left: typeof process !== 'undefined', right: process.env.NODE_ENV !== 'production'
  // (or either side in either order)
  const match =
    (isTypeofProcess(node.left) && isProcessNodeEnvProdGuard(node.right)) ||
    (isTypeofProcess(node.right) && isProcessNodeEnvProdGuard(node.left))
  if (!match) return

  pushDiag(
    ctx,
    node,
    'process-dev-gate',
    'The `typeof process !== "undefined" && process.env.NODE_ENV !== "production"` gate is DEAD CODE in real Vite browser bundles — Vite does not polyfill `process`. Unit tests pass (vitest has `process`) but the warning never fires in production. Use `import.meta.env?.DEV` instead, which Vite literal-replaces at build time.',
    getNodeText(ctx, node),
    'import.meta.env?.DEV === true',
    // No `migrate_pyreon` tool yet — claiming fixable would mislead.
    false,
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// Pattern: .theme({}) empty chain
// ═══════════════════════════════════════════════════════════════════════════════

function detectEmptyTheme(ctx: DetectContext, node: ts.CallExpression): void {
  const callee = node.expression
  if (!ts.isPropertyAccessExpression(callee)) return
  if (!ts.isIdentifier(callee.name) || callee.name.text !== 'theme') return
  if (node.arguments.length !== 1) return
  const arg = node.arguments[0]
  if (!arg || !ts.isObjectLiteralExpression(arg)) return
  if (arg.properties.length !== 0) return

  pushDiag(
    ctx,
    node,
    'empty-theme',
    '`.theme({})` is a no-op chain. If the component needs no base theme, skip `.theme()` entirely rather than calling it with an empty object.',
    getNodeText(ctx, node),
    getNodeText(ctx, callee.expression),
    // No `migrate_pyreon` tool yet — claiming fixable would mislead.
    false,
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// Pattern: @pyreon/query hook options passed as an object literal
// ═══════════════════════════════════════════════════════════════════════════════

// `useQuery` / `useInfiniteQuery` / `useQueries` take options as a FUNCTION so
// `queryKey` (etc.) can read Pyreon signals — changing a tracked signal re-runs the options and refetches. An object
// LITERAL is evaluated once at call time, so the query never reacts to
// signal changes. `useMutation` is deliberately NOT flagged: its options
// are a plain object (mutations are imperative, no tracking).
const QUERY_OPTS_HOOKS = new Set([
  'useQuery',
  'useInfiniteQuery',
  'useQueries',
])

function detectQueryOptionsAsFunction(
  ctx: DetectContext,
  node: ts.CallExpression,
): void {
  if (!ts.isIdentifier(node.expression)) return
  const hook = node.expression.text
  if (!QUERY_OPTS_HOOKS.has(hook) || ctx.names.isAnothers(node.expression, hook)) return
  const arg0 = node.arguments[0]
  // Only the unambiguous object-literal-first-arg shape. An identifier /
  // call / function arg can't be statically proven wrong — stay silent.
  if (!arg0 || !ts.isObjectLiteralExpression(arg0)) return

  const objText = getNodeText(ctx, arg0)
  pushDiag(
    ctx,
    node,
    'query-options-as-function',
    `\`${hook}\` takes options as a FUNCTION so \`queryKey\` can read signals and refetch reactively — an object literal is captured once and never reacts. Wrap it: \`${hook}(() => (...))\`.`,
    getNodeText(ctx, node),
    `${hook}(() => (${objText}))`,
    // No `migrate_pyreon` tool yet — claiming fixable would mislead.
    false,
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// Pattern: raw addEventListener / removeEventListener
// ═══════════════════════════════════════════════════════════════════════════════

function detectRawEventListener(ctx: DetectContext, node: ts.CallExpression): void {
  const callee = node.expression
  if (!ts.isPropertyAccessExpression(callee)) return
  if (!ts.isIdentifier(callee.name)) return
  const method = callee.name.text
  if (method !== 'addEventListener' && method !== 'removeEventListener') return

  // Only flag when the target is `window` / `document` / an identifier
  // that looks like a DOM element. Property-access chains (e.g.
  // `editor.dom.addEventListener`) are generally CodeMirror / framework
  // hosts — leave those alone.
  const target = callee.expression
  const targetName = ts.isIdentifier(target)
    ? target.text
    : ts.isPropertyAccessExpression(target) && ts.isIdentifier(target.name)
      ? target.name.text
      : ''

  const flagTargets = new Set(['window', 'document', 'body', 'el', 'element', 'node', 'target'])
  if (!flagTargets.has(targetName)) return

  if (method === 'addEventListener') {
    pushDiag(
      ctx,
      node,
      'raw-add-event-listener',
      'Raw `addEventListener` in a component / hook body bypasses Pyreon\'s lifecycle cleanup — listeners leak on unmount. Use `useEventListener` from `@pyreon/hooks` for auto-cleanup.',
      getNodeText(ctx, node),
      'useEventListener(target, event, handler)',
      false,
    )
  } else {
    pushDiag(
      ctx,
      node,
      'raw-remove-event-listener',
      'Raw `removeEventListener` is the symptom of manual listener management. Replace the paired `addEventListener` with `useEventListener` from `@pyreon/hooks` — it registers the cleanup automatically.',
      getNodeText(ctx, node),
      'useEventListener(target, event, handler) // cleanup is automatic',
      false,
    )
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// Pattern: Date.now() + Math.random() for IDs
// ═══════════════════════════════════════════════════════════════════════════════

function isCallTo(node: ts.Node, object: string, method: string): boolean {
  return (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    ts.isIdentifier(node.expression.expression) &&
    node.expression.expression.text === object &&
    ts.isIdentifier(node.expression.name) &&
    node.expression.name.text === method
  )
}

function subtreeHas(node: ts.Node, predicate: (n: ts.Node) => boolean): boolean {
  let found = false
  function walk(n: ts.Node): void {
    if (found) return
    if (predicate(n)) {
      found = true
      return
    }
    ts.forEachChild(n, walk)
  }
  walk(node)

  return found
}

function detectDateMathRandomId(ctx: DetectContext, node: ts.Expression): void {
  const hasDate = subtreeHas(node, (n) => isCallTo(n, 'Date', 'now'))
  if (!hasDate) return
  const hasRandom = subtreeHas(node, (n) => isCallTo(n, 'Math', 'random'))
  if (!hasRandom) return

  pushDiag(
    ctx,
    node,
    'date-math-random-id',
    'Combining `Date.now()` + `Math.random()` for unique IDs is collision-prone under rapid operations (paste, clone) — `Date.now()` returns the same value within a millisecond and `Math.random().toString(36).slice(2, 6)` has only ~1.67M combinations. Use a monotonic counter instead.',
    getNodeText(ctx, node),
    'let _counter = 0; const nextId = () => String(++_counter)',
    false,
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// Pattern: onClick={undefined}
// ═══════════════════════════════════════════════════════════════════════════════

function detectOnClickUndefined(ctx: DetectContext, node: ts.JsxAttribute): void {
  if (!ts.isIdentifier(node.name)) return
  const attrName = node.name.text
  if (!attrName.startsWith('on') || attrName.length < 3) return
  if (!node.initializer || !ts.isJsxExpression(node.initializer)) return
  const expr = node.initializer.expression
  if (!expr) return
  const isExplicitUndefined =
    (ts.isIdentifier(expr) && expr.text === 'undefined') ||
    expr.kind === ts.SyntaxKind.VoidExpression

  if (!isExplicitUndefined) return

  pushDiag(
    ctx,
    node,
    'on-click-undefined',
    `\`${attrName}={undefined}\` explicitly passes undefined as a listener. Pyreon's runtime guards against this, but the cleanest pattern is to omit the attribute entirely or use a conditional: \`${attrName}={condition ? handler : undefined}\`.`,
    getNodeText(ctx, node),
    `/* omit ${attrName} when the handler is not defined */`,
    // No `migrate_pyreon` tool yet — claiming fixable would mislead.
    false,
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// Pattern: register-spread-with-id (an author id beside a form register spread,
// or a name before it)
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * The Pyreon bindings of a file a `register(…)` spread is checked against:
 * names bound to a call of a function imported from a Pyreon package
 * (`const form = useForm(…)`, `const field = useField(…)`), and a `register`
 * destructured from one. The form library's `register` returns an `id`;
 * another library's (react-hook-form's returns none) is not checked. Keyed on
 * the import's source, not on hook names, so the compiler carries no
 * knowledge of the form library. Names are matched in the whole file: where
 * one component's `form` is Pyreon's and another's is react-hook-form's, the
 * second is reported too.
 */
interface FormBindings {
  /** `const form = useX(…)` with `useX` imported from a Pyreon package. */
  readonly objects: Set<string>
  /** `const { register } = useX(…)`. */
  readonly registers: Set<string>
}

const PYREON_SCOPE = '@pyreon/'

function pyreonImportedNames(sf: ts.SourceFile): Set<string> {
  const names = new Set<string>()
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier)) continue
    if (!st.moduleSpecifier.text.startsWith(PYREON_SCOPE)) continue
    const named = st.importClause?.namedBindings
    if (named && ts.isNamedImports(named)) for (const el of named.elements) names.add(el.name.text)
  }

  return names
}

function collectFormBindings(sf: ts.SourceFile): FormBindings {
  const objects = new Set<string>()
  const registers = new Set<string>()
  const imported = pyreonImportedNames(sf)
  if (imported.size === 0) return { objects, registers }
  function walk(node: ts.Node): void {
    if (
      ts.isVariableDeclaration(node) &&
      node.initializer &&
      ts.isCallExpression(node.initializer) &&
      ts.isIdentifier(node.initializer.expression) &&
      imported.has(node.initializer.expression.text)
    ) {
      if (ts.isIdentifier(node.name)) objects.add(node.name.text)
      else if (ts.isObjectBindingPattern(node.name)) {
        for (const el of node.name.elements) {
          const prop = el.propertyName ?? el.name
          if (ts.isIdentifier(prop) && prop.text === 'register' && ts.isIdentifier(el.name)) registers.add(el.name.text)
        }
      }
    }
    ts.forEachChild(node, walk)
  }
  walk(sf)

  return { objects, registers }
}

/** The spread's `register(…)` call on a Pyreon binding, with the object it is called on, or undefined. */
function formRegisterCall(
  ctx: DetectContext,
  expr: ts.Expression,
): { call: ts.CallExpression; form: string | undefined } | undefined {
  if (!ts.isCallExpression(expr)) return undefined
  const callee = expr.expression
  if (
    ts.isPropertyAccessExpression(callee) &&
    callee.name.text === 'register' &&
    ts.isIdentifier(callee.expression) &&
    ctx.formBindings.objects.has(callee.expression.text)
  ) {
    return { call: expr, form: callee.expression.text }
  }
  if (ts.isIdentifier(callee) && ctx.formBindings.registers.has(callee.text)) return { call: expr, form: undefined }

  return undefined
}

function detectRegisterSpreadWithId(
  ctx: DetectContext,
  node: ts.JsxOpeningElement | ts.JsxSelfClosingElement,
): void {
  if (ctx.formBindings.objects.size === 0 && ctx.formBindings.registers.size === 0) return
  let spread: { call: ts.CallExpression; form: string | undefined } | undefined
  let idAttr: ts.JsxAttribute | undefined
  let nameAttr: ts.JsxAttribute | undefined
  for (const prop of node.attributes.properties) {
    if (ts.isJsxSpreadAttribute(prop)) spread ??= formRegisterCall(ctx, unwrapInitializer(prop.expression))
    else if (ts.isJsxAttribute(prop) && ts.isIdentifier(prop.name)) {
      if (prop.name.text === 'id') idAttr = prop
      else if (prop.name.text === 'name') nameAttr = prop
    }
  }
  if (!spread) return
  // The last `name` counts: one after the spread is the documented way.
  if (nameAttr && nameAttr.pos < spread.call.pos) reportNameBeforeRegister(ctx, nameAttr, spread.call)
  if (idAttr) reportIdBesideRegister(ctx, idAttr, spread)
}

function reportNameBeforeRegister(ctx: DetectContext, nameAttr: ts.JsxAttribute, call: ts.CallExpression): void {
  const spread = `{...${getNodeText(ctx, call)}}`
  const own = getNodeText(ctx, nameAttr)
  pushDiag(
    ctx,
    nameAttr,
    'register-spread-with-id',
    `\`name\` before \`${spread}\`: \`register()\` returns its own \`name\`, and the spread comes later, so yours is lost (below \`<Form of={form}>\` the field name replaces it, in any other form the input has no name and is not posted). Write \`name\` after the spread.`,
    own,
    `${spread} ${own}`,
    false,
  )
}

function reportIdBesideRegister(
  ctx: DetectContext,
  idAttr: ts.JsxAttribute,
  { call, form }: { call: ts.CallExpression; form: string | undefined },
): void {
  // `form.register('email')` → `form.labelProps('email')`; `field.register()`
  // (useField) → `field.labelProps()`; a destructured `register('email')` →
  // the form's `labelProps('email')`.
  const arg = call.arguments[0] ? getNodeText(ctx, call.arguments[0]) : ''
  const label = `${form ?? 'form'}.labelProps(${arg})`
  const idFirst = idAttr.pos < call.pos

  pushDiag(
    ctx,
    idAttr,
    'register-spread-with-id',
    `\`id\` beside \`{...${getNodeText(ctx, call)}}\`: \`register()\` returns its own \`id\`, the one \`labelProps()\` and focus-on-error use. ${
      idFirst
        ? 'The spread comes after `id`, so the generated id wins and a `<label for>` naming your id points at nothing (clicking it no longer focuses the field, and screen readers lose the label).'
        : 'Your `id` comes after the spread, so `labelProps().for` points at an id the field no longer has, and a failed submit cannot focus the field.'
    } Drop \`id\` and label the field with \`<label {...${label}}>\`.`,
    getNodeText(ctx, idAttr),
    `<label {...${label}}>…</label>  /* and no id on the field */`,
    false,
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// Pattern: css passed to a component (a one-off look belongs in a modifier)
// ═══════════════════════════════════════════════════════════════════════════════

function detectCssPropOnComponent(ctx: DetectContext, node: ts.JsxAttribute): void {
  if (!ts.isIdentifier(node.name) || node.name.text !== 'css') return
  const tag = node.parent?.parent
  if (!tag || !(ts.isJsxOpeningElement(tag) || ts.isJsxSelfClosingElement(tag))) return
  const tagName = tag.tagName.getText(ctx.sf)
  const root = tagName.split('.')[0] ?? ''
  if (!/^[A-Z]/.test(root)) return

  pushDiag(
    ctx,
    node,
    'css-prop-on-component',
    `\`css\` on <${tagName}> passes CSS through a prop. A one-off look is a named, typed modifier on the component, applied by name: \`const Styled = ${tagName}.multiple({ look: { gridTemplateColumns: { md: 'repeat(3, 1fr)' } } })\` then \`<Styled multiple="look" />\` (compose with \`multiple={['look', cond && 'other']}\`). A caller-chosen value is a typed \`.params()\` param (\`${tagName}.params({ columns: (n: number) => ({ … }) })\` then \`columns={{ xs: 1, md: 3 }}\`); a product-wide look is a variant. Keep \`css\` (a tagged \`css\` template or a callback, never a raw string) only for a selector or an at-rule.`,
    getNodeText(ctx, node),
    `multiple="look" /* after ${tagName}.multiple({ look: { … } }) */`,
    false,
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// Pattern: signal-write-as-call (sig(value) instead of sig.set(value))
// ═══════════════════════════════════════════════════════════════════════════════

export interface AccessorBindings {
  /** `const x = signal(...)` / `computed(...)` — definitely accessors. */
  signals: Set<string>
  /** `const x = useX(...)` — hook results, MAY be accessors (see zeroArgCalled). */
  hooks: Set<string>
  /** Identifiers invoked as a plain zero-arg call `x()` (not `x?.()`) anywhere. */
  zeroArgCalled: Set<string>
  /**
   * Names ALSO bound by something that is NOT a tracked accessor
   * declaration — any other variable declaration (incl. destructuring:
   * `const [count] = useState(0)`), a function parameter, a function
   * declaration, or an import. The collector is scope-blind, so a name in
   * this set is AMBIGUOUS: the use site may refer to the non-accessor
   * binding (`const items = ref.current; if (!items)` — a legit null
   * check — while `const items = signal(…)` exists in another scope of
   * the same file). The accessor-uncalled detectors skip ambiguous names
   * entirely (zero-false-positive doctrine: a missed case is acceptable,
   * a wrong flag is not). Both FP shapes were found by the real-corpus
   * validation run, not synthetic specs.
   */
  otherBound: Set<string>
}

/**
 * ONE walk collecting the three identifier sets the accessor-shaped
 * detectors share (`static-early-return-conditional`,
 * `accessor-uncalled-in-template`, `accessor-uncalled-in-condition`). It goes by
 * names, whatever their scope: `signal-write-as-call`, which has a repair, does not.
 */
export function collectAccessorBindings(sf: ts.SourceFile): AccessorBindings {
  const signals = new Set<string>()
  const hooks = new Set<string>()
  const zeroArgCalled = new Set<string>()
  const otherBound = new Set<string>()
  function calleeName(init: ts.Expression | undefined): string | null {
    if (!init || !ts.isCallExpression(init)) return null
    const callee = init.expression
    if (!ts.isIdentifier(callee)) return null

    return callee.text
  }
  function addBoundNames(binding: ts.BindingName): void {
    if (ts.isIdentifier(binding)) {
      otherBound.add(binding.text)
      return
    }
    for (const el of binding.elements) {
      if (ts.isOmittedExpression(el)) continue
      addBoundNames(el.name)
    }
  }
  function walk(node: ts.Node): void {
    if (ts.isVariableDeclaration(node)) {
      // Tracked accessor shape: `const x = signal(...)/computed(...)/useX(...)`
      // — identifier name, const list, direct factory/hook call initializer.
      // Only `const` — `let`/`var` may be reassigned to non-accessor values.
      const list = node.parent
      const isConstList =
        ts.isVariableDeclarationList(list) && (list.flags & ts.NodeFlags.Const) !== 0
      const callee = isConstList && ts.isIdentifier(node.name) ? calleeName(node.initializer) : null
      if (callee === 'signal' || callee === 'computed') {
        signals.add((node.name as ts.Identifier).text)
      } else if (callee && /^use[A-Z]/.test(callee)) {
        hooks.add((node.name as ts.Identifier).text)
      } else {
        // Every OTHER variable declaration (any kind, destructuring
        // included, catch-clause + for-of/for-in loop variables reach
        // here too) marks its names ambiguous.
        addBoundNames(node.name)
      }
    } else if (
      ts.isArrowFunction(node) ||
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isMethodDeclaration(node)
    ) {
      if (ts.isFunctionDeclaration(node) && node.name) otherBound.add(node.name.text)
      for (const p of node.parameters) addBoundNames(p.name)
    } else if (ts.isImportSpecifier(node) || ts.isNamespaceImport(node)) {
      otherBound.add(node.name.text)
    } else if (ts.isImportClause(node) && node.name) {
      otherBound.add(node.name.text)
    }
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.arguments.length === 0 &&
      !node.questionDotToken
    ) {
      zeroArgCalled.add(node.expression.text)
    }
    ts.forEachChild(node, walk)
  }
  walk(sf)

  return { signals, hooks, zeroArgCalled, otherBound }
}

function detectSignalWriteAsCall(ctx: DetectContext, node: ts.CallExpression): void {
  const callee = node.expression
  if (!ts.isIdentifier(callee)) return
  // `sig()` (zero args) is a READ — that's the intended Pyreon API.
  if (node.arguments.length === 0) return
  // `sig.set(x)` / `sig.update(fn)` / `sig.peek()` — the proper write/read
  // surface — go through PropertyAccess, not direct CallExpression on the
  // identifier. So if we got here, the call is `sig(value)` or
  // `sig(value, ..)` which is the buggy shape.
  const factory = signalFactoryOf(callee, ctx.names)
  if (!factory || ctx.names.isAnothers(factory, factory.text)) return
  const text = getNodeText(ctx, node)
  if (factory.text === 'computed') {
    pushDiag(
      ctx,
      node,
      'signal-write-as-call',
      `\`${callee.text}(value)\` writes nothing: \`${callee.text}\` is a computed, it ignores its arguments and has no \`.set\`. Write the signals that it reads.`,
      text,
      `${callee.text}()`,
      false,
    )

    return
  }
  const after = `${callee.text}.set(${node.arguments.map((a) => getNodeText(ctx, a)).join(', ')})`
  pushDiag(
    ctx,
    node,
    'signal-write-as-call',
    `\`${callee.text}(value)\` does NOT write the signal — \`signal()\` is the read-only callable surface and ignores its arguments. Use \`${callee.text}.set(value)\` to assign or \`${callee.text}.update((prev) => …)\` to derive from the previous value. Pyreon's runtime warns about this pattern in dev, but the warning fires AFTER the silent no-op.`,
    text,
    after,
    ctx.names.isPyreons(factory, 'signal') &&
      isOneValueWrite(node, ctx.names) && {
        start: callee.getEnd(),
        end: callee.getEnd(),
        text: '.set',
        before: text,
        after,
        description: `\`${callee.text}(…)\` → \`${callee.text}.set(…)\``,
      },
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// Pattern: static-return-null-conditional in component bodies
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * `if (cond) return null` at the top of a component body runs ONCE — Pyreon
 * components mount and never re-execute their function bodies. A signal
 * change inside `cond` therefore never re-evaluates the condition; the
 * component is permanently stuck on whichever branch the first run picked.
 *
 * The fix is to wrap the conditional in a returned reactive accessor:
 *   return (() => { if (!cond()) return null; return <div /> })
 *
 * Detection:
 *  - The function contains JSX (i.e. it's a component)
 *  - The function body has an `IfStatement` whose `thenStatement` is
 *    `return null` (either bare `return null` or `{ return null }`)
 *  - The `if` is at the function body's top level, NOT inside a returned
 *    arrow / IIFE (those are reactive scopes — flagging them would be a
 *    false positive)
 */
function returnsNullStatement(stmt: ts.Statement): boolean {
  if (ts.isReturnStatement(stmt)) {
    const expr = stmt.expression
    return !!expr && expr.kind === ts.SyntaxKind.NullKeyword
  }
  if (ts.isBlock(stmt)) {
    return stmt.statements.length === 1 && returnsNullStatement(stmt.statements[0]!)
  }

  return false
}

/**
 * Returns true if the function looks like a top-level component:
 *  - `function PascalName(...) { ... }` (FunctionDeclaration with PascalCase id), OR
 *  - `const PascalName = (...) => { ... }` (arrow inside a VariableDeclaration whose name is PascalCase), OR
 *  - `nativeCompat((...) => { ... })`, which takes a component and nothing else.
 *
 * Anonymous nested arrows — most importantly the reactive accessor
 * `return (() => { if (!cond()) return null; return <div /> })` — are
 * NOT considered components here, even when they contain JSX. Without
 * this filter the detector would fire on the very pattern the
 * diagnostic recommends as the fix.
 */
function isComponentShapedFunction(
  node: ts.ArrowFunction | ts.FunctionDeclaration | ts.FunctionExpression,
): boolean {
  if (ts.isFunctionDeclaration(node)) {
    return !!node.name && /^[A-Z]/.test(node.name.text)
  }
  // Arrow / FunctionExpression: check VariableDeclaration parent.
  const parent = node.parent
  if (parent && ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) {
    return /^[A-Z]/.test(parent.name.text)
  }

  return (
    !!parent &&
    ts.isCallExpression(parent) &&
    ts.isIdentifier(parent.expression) &&
    parent.expression.text === 'nativeCompat' &&
    parent.arguments[0] === node
  )
}

/**
 * Component-by-POSITION: the anonymous arrow / function expression a HOC
 * returns — `const withLink = (W) => (props) => {…}` (concise body) or
 * `(W) => { return (props) => {…} }` (block body). It carries no PascalCase
 * name, but it IS the component the wrapped app mounts, so a body-scope
 * `const { x } = props` inside it is the same captured-once reactivity bug
 * `detectPropsDestructuredBody` exists for — and the name-only
 * `isComponentShapedFunction` gate silently skipped it (the shipped gap:
 * the anonymous-HOC shape got "No issues found"; naming the inner component
 * made it fire).
 *
 * Gating for zero false positives (the detector's stated priority):
 *  - RETURN position only — the concise body of an enclosing arrow, or the
 *    expression of a `return` statement (paren-wrapped forms unwrapped).
 *    Render-prop children (`<D>{(props) => …}</D>`) and `.map`/handler
 *    callbacks are ARGUMENTS, not return values → excluded.
 *  - The first parameter must be a plain identifier LITERALLY named `props` —
 *    the recommended-fix reactive accessor (`return (() => …)`) has no
 *    parameters, so it can never match; exotic callbacks almost never combine
 *    a `props` param + return position + JSX. A HOC whose inner param has a
 *    different name is an accepted MISS (a wrong flag is worse, per the
 *    detector doctrine).
 * `containsJsx` is enforced by the caller (same as the named path).
 */
function isReturnedPropsComponent(
  node: ts.ArrowFunction | ts.FunctionDeclaration | ts.FunctionExpression,
): boolean {
  if (!ts.isArrowFunction(node) && !ts.isFunctionExpression(node)) return false
  const first = node.parameters[0]
  if (!first || !ts.isIdentifier(first.name) || first.name.text !== 'props') {
    return false
  }
  // Unwrap parens between the function and its structural parent, so
  // `return ((props) => …)` and `(W) => ((props) => …)` both qualify.
  let child: ts.Node = node
  let parent = node.parent
  while (parent && ts.isParenthesizedExpression(parent)) {
    child = parent
    parent = parent.parent
  }
  if (!parent) return false
  // `(W) => (props) => {…}` — the function IS the enclosing arrow's body.
  if (ts.isArrowFunction(parent) && parent.body === child) return true
  // `(W) => { return (props) => {…} }`
  return ts.isReturnStatement(parent)
}

function detectStaticReturnNullConditional(
  ctx: DetectContext,
  node: ts.ArrowFunction | ts.FunctionDeclaration | ts.FunctionExpression,
): void {
  if (ctx.plainMode) return // Plain Mode rewrites this shape — correct by design
  // Gated on a tracked binding in the condition, exactly like the sibling
  // `detectStaticEarlyReturnConditional`. Without this the detector fired on
  // EVERY top-level `if (cond) return null`, including shapes where the claim
  // in its own message ("reading a signal inside cond will not re-trigger") is
  // impossible: `if (typeof document === 'undefined') return null` is an SSR
  // environment guard, and `if (!instance) return null` guards a reference
  // resolved once from props/context. Neither can ever re-evaluate, so telling
  // the author to wrap them in a reactive accessor was wrong advice — and a
  // rule that is wrong on correct code teaches people to ignore it.
  if (ctx.signalBindings.size === 0 && ctx.hookBindings.size === 0) return
  // Only component-shaped functions (must render JSX AND be named with
  // PascalCase) — see isComponentShapedFunction for why the name check
  // matters: it filters out the reactive-accessor-as-fix pattern.
  if (!isComponentShapedFunction(node)) return
  if (!containsJsx(node)) return
  const body = node.body
  if (!body || !ts.isBlock(body)) return

  for (const stmt of body.statements) {
    if (!ts.isIfStatement(stmt)) continue
    if (!returnsNullStatement(stmt.thenStatement)) continue
    const readsTracked =
      findSignalReadInCondition(stmt.expression, ctx.signalBindings) ??
      findSignalReadInCondition(stmt.expression, ctx.hookBindings)
    if (!readsTracked) continue
    // Found `if (<signal read>) return null` at top-level component body scope.
    pushDiag(
      ctx,
      stmt,
      'static-return-null-conditional',
      'Pyreon components run ONCE — `if (cond) return null` at the top of a component body is evaluated exactly once at mount. Reading a signal inside `cond` will NOT re-trigger the early return when the signal changes; the component is stuck on whichever branch the first run picked. Wrap the conditional in a returned reactive accessor: `return (() => { if (!cond()) return null; return <div /> })` — the accessor re-runs whenever its tracked signals change.',
      getNodeText(ctx, stmt),
      'return (() => { if (!cond()) return null; return <JSX /> })',
      false,
    )
    // Only flag the FIRST occurrence per component to avoid noise on
    // chained early-returns (often a single mistake, not three).
    return
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// Pattern: static-early-return-conditional in component bodies
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * `if (loading()) return <Skeleton/>` at the top of a component body is the
 * signal-conditioned sibling of `static-return-null-conditional`. Components
 * run ONCE — the condition is evaluated exactly once at mount, so a later
 * `loading.set(false)` never re-evaluates the branch; the component is
 * pinned to the mount-time branch forever. Verified end-to-end (PZ-01):
 * the compiler emits the shape unchanged with zero warnings, and TS2774
 * does NOT cover it (the signal IS called).
 *
 * Detection (deliberately narrow — tracked-binding-gated ONLY):
 *  - Component-shaped function (PascalCase + contains JSX), same walk as
 *    `detectStaticReturnNullConditional`
 *  - Top-level `if` whose then-statement is a NON-null early return
 *    (`return <JSX/>`, `return expr`, bare `return`, or the
 *    single-statement block forms)
 *  - The condition contains a zero-arg CallExpression whose callee is a
 *    TRACKED binding: a signal/computed const (`ctx.signalBindings`) OR a
 *    hook-result const (`ctx.hookBindings` — `const loading = useLoading()`
 *    then `if (loading()) return <Skeleton/>`; a zero-arg callable returned
 *    by a `useX` hook is the Pyreon accessor convention, and the CALL in the
 *    condition proves the author treats it as one). A broader "any zero-arg
 *    call" tier was deliberately rejected — helper calls in setup guards are
 *    legitimate and would be a false-positive factory.
 *
 * PRECEDENCE vs `static-return-null-conditional`: the `return null` shape
 * stays with the OLDER code (its message points at the accessor fix for
 * the hide/show idiom); this detector fires ONLY for non-null early
 * returns. The two are mutually exclusive on the then-statement shape by
 * construction, so `if (sig()) return null` never double-fires.
 *
 * Runtime-warning alternative was evaluated and rejected: signals are
 * legitimately read at component setup constantly (deciding initial
 * config, seeding local state), so a "signal read outside tracking scope"
 * runtime warning would drown users in false positives. Static detection
 * of the specific early-return shape is the precise version.
 */
function nonNullEarlyReturn(stmt: ts.Statement): ts.ReturnStatement | null {
  if (ts.isReturnStatement(stmt)) {
    // `return null` belongs to static-return-null-conditional — skip it
    // here so the two codes never double-fire on the same statement.
    if (stmt.expression && stmt.expression.kind === ts.SyntaxKind.NullKeyword) return null
    return stmt
  }
  if (ts.isBlock(stmt)) {
    if (stmt.statements.length !== 1) return null
    return nonNullEarlyReturn(stmt.statements[0]!)
  }

  return null
}

/**
 * Walks `cond` for a zero-arg CallExpression whose callee is an identifier
 * tracked in the given binding set (`const x = signal(...)` / `computed(...)`
 * or the hook tier `const x = useX(...)` — the caller passes the tiers it
 * accepts). Returns the FIRST matching name, or null. Zero-arg only:
 * `sig(value)` is the write-misuse shape owned by `signal-write-as-call`,
 * and `sig.peek()` deliberately opts out of tracking (a peeking author
 * knows the read is untracked).
 */
function findSignalReadInCondition(
  cond: ts.Expression,
  signalBindings: Set<string>,
): string | null {
  let found: string | null = null
  function walk(node: ts.Node): void {
    if (found) return
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.arguments.length === 0 &&
      signalBindings.has(node.expression.text)
    ) {
      found = node.expression.text
      return
    }
    ts.forEachChild(node, walk)
  }
  walk(cond)

  return found
}

function detectStaticEarlyReturnConditional(
  ctx: DetectContext,
  node: ts.ArrowFunction | ts.FunctionDeclaration | ts.FunctionExpression,
): void {
  if (ctx.plainMode) return // Plain Mode rewrites this shape — correct by design
  // Fast exit: without a tracked signal/hook binding in the file, no
  // condition can qualify. (The `hasPyreonPatterns` pre-filter admits the
  // signal tier via its `signal(`/`computed(` line and the hook tier via
  // the `const x = useX(` line.)
  if (ctx.signalBindings.size === 0 && ctx.hookBindings.size === 0) return
  if (!isComponentShapedFunction(node)) return
  if (!containsJsx(node)) return
  const body = node.body
  if (!body || !ts.isBlock(body)) return

  for (const stmt of body.statements) {
    if (!ts.isIfStatement(stmt)) continue
    if (!nonNullEarlyReturn(stmt.thenStatement)) continue
    const sigName =
      findSignalReadInCondition(stmt.expression, ctx.signalBindings) ??
      findSignalReadInCondition(stmt.expression, ctx.hookBindings)
    if (!sigName) continue
    pushDiag(
      ctx,
      stmt,
      'static-early-return-conditional',
      `Pyreon components run ONCE — this early return is evaluated exactly once at mount; the signal read \`${sigName}()\` in the condition never re-evaluates the branch, so the component is pinned to whichever branch the first run picked. Use \`<Show when={() => ${sigName}()} fallback={<Fallback/>}>…</Show>\` or return a reactive accessor: \`return (() => ${sigName}() ? <Fallback/> : <Content/>)\` — the accessor re-runs whenever its tracked signals change.`,
      getNodeText(ctx, stmt),
      `return (() => ${sigName}() ? <Fallback /> : <Content />)`,
      false,
    )
    // Only flag the FIRST occurrence per component — chained early
    // returns are usually one mistake, not three (mirrors the sibling).
    return
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// Patterns: props-early-return-conditional / props-object-copy
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * A component's props parameter name and block body, or null when `node` is not a
 * component or takes its props destructured (that shape is
 * `props-destructured`'s). Component = PascalCase + JSX, or the anonymous
 * `props`-param function a HOC returns — the same gate as
 * `detectPropsDestructuredBody`.
 */
function componentPropsParam(
  node: ts.ArrowFunction | ts.FunctionDeclaration | ts.FunctionExpression,
): { name: string; body: ts.Block } | null {
  if (!isComponentShapedFunction(node) && !isReturnedPropsComponent(node)) return null
  const first = node.parameters[0]
  if (!first || !ts.isIdentifier(first.name)) return null
  if (!node.body || !ts.isBlock(node.body)) return null
  if (!containsJsx(node)) return null

  return { name: first.name.text, body: node.body }
}

function isNestedFunction(n: ts.Node): boolean {
  return (
    ts.isArrowFunction(n) ||
    ts.isFunctionExpression(n) ||
    ts.isFunctionDeclaration(n) ||
    ts.isMethodDeclaration(n) ||
    ts.isGetAccessorDeclaration(n) ||
    ts.isSetAccessorDeclaration(n)
  )
}

/**
 * The first `props.x` / `props?.x` / `props['x']` read in `cond`, as written,
 * or null. Reads inside a nested function are not reads at this point.
 */
function findPropsReadInCondition(cond: ts.Expression, propsName: string): ts.Expression | null {
  let found: ts.Expression | null = null
  function walk(n: ts.Node): void {
    if (found || isNestedFunction(n)) return
    if (
      (ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n)) &&
      ts.isIdentifier(n.expression) &&
      n.expression.text === propsName
    ) {
      found = n
      return
    }
    ts.forEachChild(n, walk)
  }
  walk(cond)

  return found
}

/**
 * `if (props.loading) return <Skeleton/>` (or `return null`) at the top of a
 * component body. The compiler hands a reactive prop to the child as a getter,
 * but this `if` reads it once, at mount, and never again — the component stays
 * on the branch the first read picked (AGENTS.md, "Components run once").
 *
 * Its own code, not a widening of `static-early-return-conditional`: that one
 * fires only on PROOF the condition is reactive (a call of a tracked signal or
 * hook accessor). A prop is reactive only when the parent passes a reactive
 * expression, which a single-file detector cannot see, so a structural prop
 * that never changes (`depth`, a variant) is a legitimate read. A separate code
 * lets a consumer tell the two apart, and the message says how to silence the
 * static case.
 *
 * Scope: top-level `if` statements of the body whose then-branch is a return
 * (the single-statement block forms too). A condition that also calls a
 * tracked signal belongs to the signal codes, so it is skipped here. First
 * occurrence per component only, like its siblings.
 */
function detectPropsEarlyReturnConditional(
  ctx: DetectContext,
  node: ts.ArrowFunction | ts.FunctionDeclaration | ts.FunctionExpression,
): void {
  if (ctx.plainMode) return // Plain Mode rewrites early returns — correct there
  const component = componentPropsParam(node)
  if (!component) return
  const propsName = component.name

  for (const stmt of component.body.statements) {
    if (!ts.isIfStatement(stmt)) continue
    if (!returnsNullStatement(stmt.thenStatement) && !nonNullEarlyReturn(stmt.thenStatement)) {
      continue
    }
    if (
      findSignalReadInCondition(stmt.expression, ctx.signalBindings) ||
      findSignalReadInCondition(stmt.expression, ctx.hookBindings)
    ) {
      continue
    }
    const read = findPropsReadInCondition(stmt.expression, propsName)
    if (!read) continue
    const text = getNodeText(ctx, read)
    pushDiag(
      ctx,
      stmt,
      'props-early-return-conditional',
      `Pyreon components run ONCE — this early return reads \`${text}\` exactly once, at mount. When the parent passes a reactive value (\`<C x={sig()} />\`), the prop is a getter that this \`if\` never re-reads, so the component stays on whichever branch the first read picked. Move the branch into the render: \`<Show when={() => ${text}} fallback={<Content/>}>…</Show>\`, or return an accessor: \`return () => (${text} ? <A/> : <B/>)\`. If this prop never changes for the life of the component, silence the line with \`// pyreon-lint-ignore props-early-return-conditional\`.`,
      getNodeText(ctx, stmt),
      `return () => (${text} ? <A /> : <B />)`,
      false,
    )

    return
  }
}

/** `Object.assign(target, …, props, …)` with `props` as a SOURCE, or `{ …, ...props }`. */
function propsCopyShape(n: ts.Node, propsName: string): 'assign' | 'spread' | null {
  const isProps = (e: ts.Expression) => {
    const base = unwrapInitializer(e)
    return ts.isIdentifier(base) && base.text === propsName
  }
  if (
    ts.isCallExpression(n) &&
    ts.isPropertyAccessExpression(n.expression) &&
    ts.isIdentifier(n.expression.expression) &&
    n.expression.expression.text === 'Object' &&
    n.expression.name.text === 'assign' &&
    n.arguments.slice(1).some(isProps)
  ) {
    return 'assign'
  }
  if (
    ts.isObjectLiteralExpression(n) &&
    n.properties.some((p) => ts.isSpreadAssignment(p) && isProps(p.expression))
  ) {
    return 'spread'
  }

  return null
}

/**
 * `Object.assign({}, props, { extra: 1 })` or `{ ...props, extra: 1 }` in a
 * component's setup scope. Both read every prop through its getter once and
 * store the VALUE, so a reactive prop in the copy is a snapshot (AGENTS.md:
 * "Hand-written `Object.assign` or `{ ...source }` does not [preserve
 * reactivity]"). `mergeProps` / `splitProps` copy the getters instead.
 *
 * Not flagged:
 *  - JSX spreads (`<div {...props}>`, `<Child {...props}>`) — those are
 *    attributes, not object literals, and preserve reactivity;
 *  - anything inside JSX (`data={{ ...props }}` is a binding expression);
 *  - copies inside a nested function (handler, effect, returned accessor) —
 *    those re-read on every call;
 *  - `Object.assign(props, …)` — props as the TARGET is a different mistake.
 */
function detectPropsObjectCopy(
  ctx: DetectContext,
  node: ts.ArrowFunction | ts.FunctionDeclaration | ts.FunctionExpression,
): void {
  if (ctx.plainMode) return // Plain Mode owns its props lowering
  const component = componentPropsParam(node)
  if (!component) return
  const propsName = component.name

  function walk(n: ts.Node): void {
    if (isNestedFunction(n)) return
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n)) return
    const shape = propsCopyShape(n, propsName)
    if (shape) {
      const what =
        shape === 'assign' ? `\`Object.assign(…, ${propsName}, …)\`` : `\`{ ...${propsName} }\``
      pushDiag(
        ctx,
        n,
        'props-object-copy',
        `${what} copies each prop's CURRENT value. A reactive prop arrives as a getter (\`<C x={sig()} />\`), and the copy keeps the value it read at setup, so it never updates. Use \`mergeProps(${propsName}, { … })\` to add or default props, or \`splitProps(${propsName}, ['a', 'b'])\` to carve out a group — both keep the getters. Spreading onto JSX (\`<div {...${propsName}} />\`) is fine as it is.`,
        getNodeText(ctx, n),
        `mergeProps(${propsName}, { /* extra or default props */ })`,
        false,
      )

      return
    }
    ts.forEachChild(n, walk)
  }
  for (const stmt of component.body.statements) walk(stmt)
}

// ═══════════════════════════════════════════════════════════════════════════════
// Patterns: accessor-uncalled-in-template / accessor-uncalled-in-condition
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * "Accessor used as a VALUE" detection round. A tracked accessor binding
 * (a `const x = signal(...)`/`computed(...)`, or a hook-result const with
 * in-file proof it is callable — see `DetectContext.zeroArgCalled`) used
 * UNCALLED where its VALUE was meant:
 *
 *  - in a template-literal interpolation (`` `${itemWidth}%` `` where
 *    `itemWidth = computed(...)`) — stringifies the function SOURCE into
 *    the output. A CSS width becomes `() => …%`, silently (upstream-
 *    reported shipped bug; the compiler's signal auto-call pass covers
 *    JSX expression regions, NOT template interpolations).
 *  - bare (or under `!`) as an `if`/ternary condition outside JSX — a
 *    function is ALWAYS truthy, so `if (!has)` is dead and `if (has)`
 *    always-taken. (Inside JSX the compiler auto-calls known signals in
 *    conditionals, so JSX-ancestor conditions are skipped.)
 *
 * Zero-false-positive doctrine (the repo bar for body-scope detectors —
 * a missed case is acceptable, a wrong flag is not). The deliberate gates:
 *
 *  - TRACKED bindings only — never arbitrary identifiers (a helper the
 *    author plausibly means to stringify or truthiness-test stays silent).
 *  - Hook tier is EVIDENCE-GATED: `const x = useX()` may return a plain
 *    value (`useId()` → string — `${x}` is CORRECT) or a nullable handle
 *    (`useRouter()` → router | null — `if (!x)` is a legit existence
 *    test). The tier fires only when the file ALSO calls `x()` plainly
 *    (proof the binding is a function → truthiness/interpolation of the
 *    bare name is definitively wrong).
 *  - Tagged templates are excluded — a tag function legitimately receives
 *    function interpolations (styled/css APIs call them with props).
 *  - Condition operands must be the WHOLE test or a top-level `&&`/`||`
 *    operand, bare or `!`-wrapped. `typeof x === 'function'`, `x == null`,
 *    `x === y`, and `x.current` never match by construction (they are not
 *    bare-identifier operands).
 *  - A name CALLED anywhere in the same `if`/ternary (condition OR
 *    branches) is skipped — `fmt ? fmt() : '-'` is a guard shape whose
 *    call sits inside the branch the guard protects, so the call is not
 *    proof of non-nullability; skipping the whole statement is the safe
 *    side for both tiers.
 *  - AMBIGUOUS names skip: the collector is scope-blind, so a name ALSO
 *    bound by any non-accessor declaration in the file — another variable
 *    (destructuring included: `const [count] = useState(0)`), a function
 *    parameter, a function declaration, an import — may be the one the
 *    use site refers to (`const items = ref.current; if (!items)` is a
 *    legit null check). Such names never fire (`otherBound`); both
 *    real-corpus FPs found during validation were this shape.
 */

/** Unwrap parens + type-only layers (`as` / `satisfies` / `!`-non-null). */
function unwrapValueLayers(expr: ts.Expression): ts.Expression {
  let e = expr
  for (;;) {
    if (ts.isParenthesizedExpression(e)) e = e.expression
    else if (ts.isAsExpression(e)) e = e.expression
    else if (ts.isSatisfiesExpression(e)) e = e.expression
    else if (ts.isNonNullExpression(e)) e = e.expression
    else return e
  }
}

/** True when any ancestor is a JSX construct (element/fragment/expression/attr). */
function hasJsxAncestor(node: ts.Node): boolean {
  let cur: ts.Node | undefined = node.parent
  while (cur) {
    if (
      ts.isJsxElement(cur) ||
      ts.isJsxSelfClosingElement(cur) ||
      ts.isJsxFragment(cur) ||
      ts.isJsxExpression(cur) ||
      ts.isJsxAttribute(cur) ||
      ts.isJsxSpreadAttribute(cur)
    ) {
      return true
    }
    cur = cur.parent
  }

  return false
}

/** Is `name` a tracked accessor for the uncalled-use detectors (tier rules)? */
function isTrackedAccessorName(ctx: DetectContext, name: string): boolean {
  // A name ALSO bound by any non-accessor declaration/param/import is
  // ambiguous under the scope-blind collector — skip (see AccessorBindings.
  // otherBound; both real-corpus FPs were this shape).
  if (ctx.otherBound.has(name)) return false
  if (ctx.signalBindings.has(name)) return true
  // Hook tier: evidence-gated — see the doctrine comment above.
  return ctx.hookBindings.has(name) && ctx.zeroArgCalled.has(name)
}

/** Does the subtree contain a direct call of `name` — `name()`, `name(x)`, `name?.()`? */
function subtreeCallsName(root: ts.Node, name: string): boolean {
  let found = false
  function walk(n: ts.Node): void {
    if (found) return
    if (ts.isCallExpression(n)) {
      const callee = unwrapValueLayers(n.expression)
      if (ts.isIdentifier(callee) && callee.text === name) {
        found = true
        return
      }
    }
    ts.forEachChild(n, walk)
  }
  walk(root)

  return found
}

function detectAccessorUncalledInTemplate(ctx: DetectContext, node: ts.TemplateExpression): void {
  if (ctx.signalBindings.size === 0 && ctx.hookBindings.size === 0) return
  // Tagged templates excluded — the tag function may receive (and call)
  // function interpolations by design (styled/css APIs).
  if (node.parent && ts.isTaggedTemplateExpression(node.parent)) return
  for (const span of node.templateSpans) {
    const expr = unwrapValueLayers(span.expression)
    if (!ts.isIdentifier(expr)) continue
    const name = expr.text
    if (!isTrackedAccessorName(ctx, name)) continue
    pushDiag(
      ctx,
      span.expression,
      'accessor-uncalled-in-template',
      `\`${name}\` is a reactive accessor — a FUNCTION. Interpolating it UNCALLED into a template literal stringifies the function SOURCE, so the output (a CSS value, class string, or text) silently renders \`() => …\` instead of the value. Call it: \`\${${name}()}\`. (For a reactive result, build the template inside a tracking scope — an effect, computed, or JSX accessor.)`,
      `\${${name}}`,
      `\${${name}()}`,
      false,
    )
  }
}

/**
 * Splits a condition into its top-level truthiness operands (recursing
 * through `&&` / `||` and parens), then reports tracked accessor names
 * used bare or under `!` — a function operand's truthiness is constant.
 */
function collectBareAccessorOperands(
  ctx: DetectContext,
  cond: ts.Expression,
  out: Set<string>,
): void {
  const e = unwrapValueLayers(cond)
  if (ts.isBinaryExpression(e)) {
    const op = e.operatorToken.kind
    if (
      op === ts.SyntaxKind.AmpersandAmpersandToken ||
      op === ts.SyntaxKind.BarBarToken
    ) {
      collectBareAccessorOperands(ctx, e.left, out)
      collectBareAccessorOperands(ctx, e.right, out)
    }
    // Any other binary (`===`, `== null`, `typeof x === …`) is a real
    // comparison — never a bare-truthiness misuse. Deliberately silent.
    return
  }
  if (ts.isPrefixUnaryExpression(e) && e.operator === ts.SyntaxKind.ExclamationToken) {
    // `!x` (and `!!x`) — still a truthiness test of the bare binding.
    collectBareAccessorOperands(ctx, e.operand, out)
    return
  }
  if (ts.isIdentifier(e) && isTrackedAccessorName(ctx, e.text)) {
    out.add(e.text)
  }
}

function detectAccessorUncalledInCondition(
  ctx: DetectContext,
  node: ts.IfStatement | ts.ConditionalExpression,
): void {
  if (ctx.signalBindings.size === 0 && ctx.hookBindings.size === 0) return
  // Inside JSX the compiler auto-calls known signals in conditionals —
  // flagging there would fight the transform. Outside-JSX only.
  if (hasJsxAncestor(node)) return
  const cond = ts.isIfStatement(node) ? node.expression : node.condition
  const names = new Set<string>()
  collectBareAccessorOperands(ctx, cond, names)
  if (names.size === 0) return
  for (const name of names) {
    // Called anywhere in the same statement/expression (condition OR
    // branches) → guard shape, skip. See the doctrine comment above.
    if (subtreeCallsName(node, name)) continue
    pushDiag(
      ctx,
      cond,
      'accessor-uncalled-in-condition',
      `\`${name}\` is a reactive accessor — a FUNCTION, so it is ALWAYS truthy: \`if (${name})\` takes the truthy branch forever and \`if (!${name})\` is dead code; the underlying value is never consulted. Call it — \`${name}()\` — and remember the surrounding scope runs ONCE unless it is a tracking scope (\`<Show when={() => ${name}()}>\` or a returned reactive accessor for render-time branching).`,
      getNodeText(ctx, cond),
      `${name}()`,
      false,
    )
    // One diagnostic per condition — the first tracked name names the bug;
    // additional operands in the same test are the same mistake.
    return
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// Pattern: `expr as unknown as VNodeChild`
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * `JSX.Element` (which is what JSX evaluates to) is already assignable to
 * `VNodeChild`. The `as unknown as VNodeChild` double-cast is unnecessary
 * — it's been showing up in `@pyreon/ui-primitives` as a defensive habit
 * carried over from earlier framework versions. The cast is never load-
 * bearing today; removing it never changes runtime behavior. Pure cosmetic
 * but a useful proxy for non-idiomatic Pyreon code in primitives.
 */
function detectAsUnknownAsVNodeChild(ctx: DetectContext, node: ts.AsExpression): void {
  // Outer cast: `... as VNodeChild`
  const outerType = node.type
  if (!ts.isTypeReferenceNode(outerType)) return
  if (!ts.isIdentifier(outerType.typeName) || outerType.typeName.text !== 'VNodeChild') return
  if (ctx.names.isAnothers(outerType.typeName, 'VNodeChild')) return
  // Inner: `<expr> as unknown`
  const inner = node.expression
  if (!ts.isAsExpression(inner)) return
  if (inner.type.kind !== ts.SyntaxKind.UnknownKeyword) return

  pushDiag(
    ctx,
    node,
    'as-unknown-as-vnodechild',
    '`as unknown as VNodeChild` is unnecessary — `JSX.Element` (the type produced by JSX) is already assignable to `VNodeChild`. Remove the double cast; it is pure noise that hides genuine type issues if they ever appear at this site.',
    getNodeText(ctx, node),
    getNodeText(ctx, inner.expression),
    ctx.names.isPyreons(outerType.typeName, 'VNodeChild') && {
      start: inner.expression.getEnd(),
      end: node.getEnd(),
      text: '',
      before: getNodeText(ctx, node),
      after: getNodeText(ctx, inner.expression),
      description: 'remove `as unknown as VNodeChild`',
    },
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// Island never-with-registry detection
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Pre-pass: walk the source for `island(loader, { name: 'X', hydrate: 'never' })`
 * call expressions and collect the `name` field of each never-strategy island.
 *
 * Recognized shape (mirrors `@pyreon/vite-plugin`'s `islandCalls`):
 *
 *   island(() => import('./X'), { name: 'X', hydrate: 'never' })
 *
 * Edge cases the AST-walker deliberately doesn't cover (unrecognized calls
 * fall through and don't populate the set — false-negatives, not false
 * positives):
 *
 *   - Loader is a variable, not an inline arrow
 *   - Name is a variable / template / spread, not a string literal
 *   - Options come from a spread (`island(loader, opts)`)
 *
 * The same rules apply on the registry side (`detectIslandNeverWithRegistry`):
 * unrecognized keys won't match. Both halves are syntactic — a semantic
 * cross-package audit lives in `pyreon doctor --only islands-audit`.
 */
function collectNeverIslandNames(sf: ts.SourceFile): Set<string> {
  const names = new Set<string>()
  function walk(node: ts.Node): void {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'island' &&
      node.arguments.length >= 2
    ) {
      const opts = node.arguments[1]
      if (opts && ts.isObjectLiteralExpression(opts)) {
        let nameVal: string | undefined
        let hydrateVal: string | undefined
        for (const prop of opts.properties) {
          if (!ts.isPropertyAssignment(prop)) continue
          const key = prop.name
          const keyText = ts.isIdentifier(key)
            ? key.text
            : ts.isStringLiteral(key)
              ? key.text
              : ''
          if (keyText === 'name' && ts.isStringLiteral(prop.initializer)) {
            nameVal = prop.initializer.text
          } else if (keyText === 'hydrate' && ts.isStringLiteral(prop.initializer)) {
            hydrateVal = prop.initializer.text
          }
        }
        if (nameVal && hydrateVal === 'never') {
          names.add(nameVal)
        }
      }
    }
    ts.forEachChild(node, walk)
  }
  walk(sf)

  return names
}

/**
 * Flag entries in `hydrateIslands({ X: () => import('./X'), ... })` whose
 * key matches an `island()` name declared with `hydrate: 'never'` in the
 * same file. Each matching entry produces one diagnostic at the property's
 * location so the IDE highlights exactly which key needs to go.
 */
function detectIslandNeverWithRegistry(ctx: DetectContext, node: ts.CallExpression): void {
  if (ctx.neverIslandNames.size === 0) return
  const callee = node.expression
  if (!ts.isIdentifier(callee) || callee.text !== 'hydrateIslands') return
  const arg = node.arguments[0]
  if (!arg || !ts.isObjectLiteralExpression(arg)) return
  for (const prop of arg.properties) {
    if (!ts.isPropertyAssignment(prop) && !ts.isShorthandPropertyAssignment(prop)) continue
    const key = prop.name
    const keyText = ts.isIdentifier(key)
      ? key.text
      : ts.isStringLiteral(key)
        ? key.text
        : ''
    if (!keyText || !ctx.neverIslandNames.has(keyText)) continue
    pushDiag(
      ctx,
      prop,
      'island-never-with-registry-entry',
      `island "${keyText}" was declared with \`hydrate: 'never'\` and MUST NOT be registered in \`hydrateIslands({ ... })\`. The whole point of the \`'never'\` strategy is shipping zero client JS — registering pulls the component module into the client bundle graph (the runtime short-circuits never-strategy before the registry lookup, but the bundler still includes the import). Drop this entry; the framework handles never-strategy islands at SSR with no client-side wiring.`,
      getNodeText(ctx, prop),
      `// remove the "${keyText}" entry — never-strategy islands need no registry entry`,
      false,
    )
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// Visitor
// ═══════════════════════════════════════════════════════════════════════════════

function visitNode(ctx: DetectContext, node: ts.Node): void {
  if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
    detectForKeying(ctx, node)
    detectRegisterSpreadWithId(ctx, node)
  }
  if (
    ts.isArrowFunction(node) ||
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node)
  ) {
    detectPropsDestructured(ctx, node)
    detectPropsDestructuredBody(ctx, node)
    detectStaticReturnNullConditional(ctx, node)
    detectStaticEarlyReturnConditional(ctx, node)
    detectPropsEarlyReturnConditional(ctx, node)
    detectPropsObjectCopy(ctx, node)
  }
  if (ts.isBinaryExpression(node)) {
    detectProcessDevGate(ctx, node)
    detectDateMathRandomId(ctx, node)
  }
  if (ts.isTemplateExpression(node)) {
    detectDateMathRandomId(ctx, node)
    detectAccessorUncalledInTemplate(ctx, node)
  }
  if (ts.isIfStatement(node) || ts.isConditionalExpression(node)) {
    detectAccessorUncalledInCondition(ctx, node)
  }
  if (ts.isCallExpression(node)) {
    detectEmptyTheme(ctx, node)
    detectRawEventListener(ctx, node)
    detectSignalWriteAsCall(ctx, node)
    detectIslandNeverWithRegistry(ctx, node)
    detectQueryOptionsAsFunction(ctx, node)
  }
  if (ts.isJsxAttribute(node)) {
    detectOnClickUndefined(ctx, node)
    detectCssPropOnComponent(ctx, node)
  }
  if (ts.isAsExpression(node)) {
    detectAsUnknownAsVNodeChild(ctx, node)
  }
}

/**
 * `charts-legacy-import`: an `@pyreon/charts` import that still targets the
 * 0.51 ECharts wrapper, which 0.52 removed — `/manual`, `/vite`, `/webview`,
 * wrapper-only names like `useChart`, or `<Chart options>`. File-level,
 * because telling the old `<Chart options>` from the new grammar `<Chart>`
 * needs the whole file. Not fixable: an ECharts option has no mechanical
 * translation to marks.
 */
function detectChartsLegacyImports(ctx: DetectContext): void {
  for (const hit of findChartsLegacyImports(ctx.sf)) {
    pushDiag(
      ctx,
      hit.node,
      'charts-legacy-import',
      `This \`@pyreon/charts\` import targets the ECharts wrapper, which 0.52 removed (${hit.reason}). \`@pyreon/charts\` is now Pyreon's own engine: \`<Chart>\` takes your rows and marks as children, so rewrite the chart's option as marks — \`series: [{ type: 'bar' }]\` becomes \`<Bar y="…" />\`, \`tooltip\` becomes \`<Tooltip />\`. The \`/vite\` tslib alias is no longer needed; delete it.`,
      getNodeText(ctx, hit.node),
      `import { Bar, Chart, Tooltip } from '@pyreon/charts'\n// <Chart data={rows} x="month"><Bar y="revenue" /><Tooltip /></Chart>`,
      false,
    )
  }
}

/**
 * `for-stale-item-field`: file-level, because the two halves (a same-key
 * replacement write and the row read) are usually far apart. Not fixable: the
 * fix moves the read behind a call by key or gives the field its own signal,
 * a choice about the data model.
 */
function detectStaleForItemFields(ctx: DetectContext): void {
  for (const hit of findStaleForItemReads(ctx.sf)) {
    const key = hit.keyField ?? 'id'
    const field = hit.fields[0]!
    const live = `live${field.charAt(0).toUpperCase()}${field.slice(1)}`
    const what =
      hit.kind === 'child-prop'
        ? `<For> row passes its item to \`<${hit.component}>\`, which reads \`${hit.fields.join('`, `')}\` off it`
        : hit.kind === 'destructure'
          ? `<For> row destructures \`${field}\` from its item`
          : `<For> row reads \`${hit.param}.${field}\``
    pushDiag(
      ctx,
      hit.node,
      'for-stale-item-field',
      `${what}, but this file replaces items under the same \`by\` key (\`{ ...item, ${hit.fields.join(', ')}: … }\`). On the web a keyed <For> keeps that row and runs its callback once per key, so the item is the object the row mounted with and this read shows the FIRST value forever (iOS and Android redraw the row, so only the web goes stale). Read the live value by key through a call, which stays reactive on web and lowers to a lookup on native, or give the field its own signal.${hit.opaqueKey !== undefined ? ` (Safe only if \`${hit.opaqueKey}\` reads \`${hit.fields.join('`, `')}\` into the key, which this check cannot see: inline the key so it can, or disable this line if it does.)` : ''}`,
      getNodeText(ctx, hit.node),
      hit.kind === 'child-prop'
        ? `// pass the live value instead of reading it off the item: ${hit.fields.map((f) => `${f}={live${f.charAt(0).toUpperCase()}${f.slice(1)}(${hit.param}.${key})}`).join(' ')}\n// const ${live} = (${key}) => items().find((x) => x.${key} === ${key})?.${field}`
        : `${live}(${hit.kind === 'destructure' ? key : `${hit.param}.${key}`})\n// const ${live} = (${key}) => items().find((x) => x.${key} === ${key})?.${field}  — or make \`${field}\` a per-item signal`,
      false,
    )
  }
}

function visit(ctx: DetectContext, node: ts.Node): void {
  ts.forEachChild(node, (child) => {
    visitNode(ctx, child)
    visit(ctx, child)
  })
}

// ═══════════════════════════════════════════════════════════════════════════════
// Public API
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Plain Mode footguns — the pre-pass's OWN warnings (shallow-state mutation,
 * a write to `derived`, an unlowerable `signalOf`, …) surfaced as detector
 * findings. The pre-pass is the single source of truth, so this can never
 * disagree with the build; without it `validate` / `pyreon check` / doctor
 * saw a plain file as clean while the compiler was warning about it.
 */
function detectPlainModeWarnings(ctx: DetectContext, filename: string): void {
  let result
  try {
    result = transformPlain(ctx.code, filename)
  } catch {
    return
  }
  if (!result) return
  const lines = ctx.code.split('\n')
  for (const w of result.warnings) {
    ctx.diagnostics.push({
      code: 'plain-mode',
      message: w.message.replace(/^\[plain\] /, 'Plain Mode: '),
      line: w.line,
      column: w.column,
      current: (lines[w.line - 1] ?? '').trim(),
      suggested: 'See the message — the compiler cannot give this line the meaning it reads as.',
      fixable: false,
    })
  }
}

/** The findings in `code`, and the repair of those that have a safe one. */
export function findPyreonPatterns(
  code: string,
  filename: string,
  options?: SourceOptions,
): { diagnostics: PyreonDiagnostic[]; edits: ReadonlyMap<PyreonDiagnostic, PyreonEdit> } {
  const isTs = /\.[cm]?ts$/.test(filename)
  assertClassicTs()
  const sf = ts.createSourceFile(filename, code, ts.ScriptTarget.ESNext, true, isTs ? ts.ScriptKind.TS : ts.ScriptKind.TSX)
  const bindings = collectAccessorBindings(sf)
  const ctx: DetectContext = {
    sf,
    code,
    diagnostics: [],
    edits: new Map(),
    names: new PyreonNames(options),
    plainMode: detectPlain(code),
    signalBindings: bindings.signals,
    hookBindings: bindings.hooks,
    zeroArgCalled: bindings.zeroArgCalled,
    otherBound: bindings.otherBound,
    neverIslandNames: collectNeverIslandNames(sf),
    formBindings: collectFormBindings(sf),
  }
  visit(ctx, sf)
  detectChartsLegacyImports(ctx)
  detectStaleForItemFields(ctx)
  if (ctx.plainMode) detectPlainModeWarnings(ctx, filename)
  // Sort by (line, column) for stable ordering when multiple patterns fire.
  ctx.diagnostics.sort((a, b) => a.line - b.line || a.column - b.column)
  // …then drop what a `// pyreon-lint-ignore` above the line silenced. A
  // pattern matcher without a type checker has findings that are correct code
  // it cannot tell apart, and the alternative to an escape hatch is changing
  // correct code to quiet a tool.
  return { diagnostics: filterSuppressed(ctx.diagnostics, code, 'pyreon-patterns'), edits: ctx.edits }
}

export function detectPyreonPatterns(
  code: string,
  filename = 'input.tsx',
  options?: SourceOptions,
): PyreonDiagnostic[] {
  return findPyreonPatterns(code, filename, options).diagnostics
}

/**
 * The pre-filter's single-pattern tests: a file matching any of them is worth
 * the AST walk. Every quantifier is bounded or non-overlapping, so each test
 * is linear in the file length.
 */
const PREFILTER_PATTERNS: readonly RegExp[] = [
  /\bFor\b[^=]*\beach\s*=/,
  /\btypeof\s+process\b/,
  /\.theme\s*\(\s*\{\s*\}\s*\)/,
  /\b(?:add|remove)EventListener\s*\(/,
  // Bounded `\w{0,60}` cap on the handler identifier — real `on*`
  // names are at most ~25 chars (`onPointerLeaveCapture`); 60 leaves
  // headroom. The unbounded `\w*` form was flagged by CodeQL
  // `js/polynomial-redos` (alert #65) as polynomial-time on inputs
  // like `onAAAA…` (long runs of `[A-Z]`): per starting position
  // the greedy `\w*` consumes O(N) chars before the trailing `=`
  // fails to match, giving O(N²) overall on N starting positions.
  // The cap keeps the regex linear regardless of input shape.
  /on[A-Z]\w{0,60}\s*=\s*\{\s*undefined\s*\}/,
  // css-prop-on-component: a `css=` JSX attribute anywhere.
  /\scss\s*=\s*["'{]/,
  // Bounded `{0,500}` / `{1,500}` quantifiers — this is a pre-filter
  // scan before the precise AST walker, so losing detector recall on
  // a pathologically long single-line input is acceptable.
  /=\s*\(\s*\{[^}]{1,500}\}\s*[:)]/,
  // props-destructured-body: `const { … } = <ident>` anywhere.
  /\b(?:const|let|var)\s+\{[^}]{0,500}\}\s*=\s*[A-Za-z_$]/,
  // signal-write-as-call: `const X = signal(` declaration anywhere
  /\b(?:signal|computed)\s*[<(]/,
  // accessor-uncalled-* hook tier + static-early-return hook tier:
  // `const x = useX(` declaration anywhere. Bounded identifier length —
  // linear-time, same discipline as the other pre-filter lines.
  /\bconst\s+[A-Za-z_$][\w$]{0,60}\s*=\s*use[A-Z]\w{0,60}\s*\(/,
  // static-return-null-conditional + props-early-return-conditional:
  // `if (...) return` anywhere (the props detector takes any returned value).
  // `[\s{]*` (single class) instead of `\s*\{?\s*` (overlapping
  // quantifiers) — the latter is polynomial on long whitespace runs.
  /\bif\s*\([^)]{1,500}\)[\s{]{0,20}return\b/,
  // props-object-copy: `Object.assign(` or an object literal with a spread
  // (`= { ...x`, `({ ...x`, `, ...x }`). Bounded identifier, linear-time.
  /\bObject\.assign\s*\(|(?:[=(,:?]|\breturn)\s*\{\s*\.\.\.|,\s*\.\.\.\s*[A-Za-z_$][\w$]{0,60}\s*[,}]/,
  // as-unknown-as-vnodechild
  /\bas\s+unknown\s+as\s+VNodeChild\b/,
  // query-options-as-function: a query hook called with an object literal
  /\b(?:useQuery|useInfiniteQuery|useQueries)\s*\(\s*\{/,
]

/** Pre-filter tests whose two halves must both appear in the file. */
const PREFILTER_PAIRS: ReadonlyArray<readonly [RegExp, RegExp]> = [
  // date-math-random-id
  [/\bDate\.now\s*\(/, /\bMath\.random\s*\(/],
  // register-spread-with-id: a `register(` call and an `id=` or `name=` attribute.
  [/\bregister\s*\(/, /\s(?:id|name)\s*=/],
  // island-never-with-registry-entry: a never-strategy declaration AND a
  // hydrateIslands call must both appear in the same source for the bug
  // shape to trigger. The AST walker fast-exits when the never-island set
  // is empty.
  [/\bisland\s*\(/, /\bhydrate\s*:\s*['"]never['"]/],
]

/** Fast regex pre-filter — returns true if the code is worth a full AST walk. */
export function hasPyreonPatterns(code: string): boolean {
  return (
    // charts-legacy-import: any `@pyreon/charts` import (the planner decides).
    code.includes('@pyreon/charts') ||
    PREFILTER_PATTERNS.some((re) => re.test(code)) ||
    PREFILTER_PAIRS.some(([a, b]) => a.test(code) && b.test(code)) ||
    // plain-mode: the Plain Mode footgun detectors run only on a Plain Mode
    // module — the same test the compiler uses to enter its plain pre-pass.
    detectPlain(code)
  )
}
