// ============================================================================
// `@pyreon/rocketstyle` native FRONTEND — the first per-package native-lowering
// module under the "per-package compiler" architecture.
//
// Shape (per-package frontend → shared native backend):
//   rocketstyle chain  ──[this module]──▶  style-object ExprIR  ──[connector]──▶  native
//
// A `const Btn = rocketstyle()({ name, component: Stack }).theme(t => ({…}))
//   .states({ primary: {…}, danger: {…} }).sizes({ medium: {…} })`
// is captured here as { tag: primitive, base, dims }. At each `<Btn state="primary"
// size="medium">` use-site the emit RESOLVES the dimension props → merges
// base ∪ matched-dims into ONE style object → reuses the styled(Prim) rewrite
// (→ `<Prim style={merged}>`), so the whole inline-style connector lowers it.
//
// This module owns ONLY rocketstyle's construct → style-object IR. It does NOT
// know about SwiftUI/Compose — that's the shared connector backend
// (style-to-native.ts). rocketstyle-native → connector mirrors the runtime
// composition (rocketstyle → styler). A user's own package could ship a sibling
// frontend the same way.
//
// SCOPE: a CANONICAL-PRIMITIVE base (`component: Stack`); STATIC string
// dimensions (`state="primary"`, the `useBooleans:false` default) merge into one
// object; ONE DYNAMIC dimension (`state={cond ? 'primary' : 'danger'}`) lowers to
// a TERNARY of two resolved objects → the connector's reactive conditional-value
// path (a native runtime state flip — see resolveRocketstyleUseSite). Literal +
// theme-token declaration values (`t.color.primary`, via the theme-native
// frontend) both resolve. SEVERAL dynamic dims lower to a NESTED ternary over the
// dimension-set product (one level per dynamic dim, in declaration order), which
// the connector folds into one nested conditional value per property.
// ============================================================================

import {
  madeIdentifier,
  namedTag,
  isCanonicalPrimitive,
  isStyleBasePrimitive,
  DEFAULT_THEME,
  resolveThemeToken,
  PRESSED_STATE_IDENT,
  writtenTag,
  type ThemeTable,
  type ExprIR,
} from '@pyreon/native-compiler/plugin-api'
import type { RocketstyleComponentIR } from './types'

export type { RocketstyleComponentIR }

// oxc's AST is walked loosely, matching the compiler's parse.ts.
// oxlint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any

const DIMENSION_METHODS: Record<string, string> = {
  states: 'state',
  sizes: 'size',
  variants: 'variant',
}
/** Chain methods whose styling is web-only for now → the props they add (stripped at the use site). */
const UNLOWERED_METHODS: Record<string, (arg: AnyNode | undefined) => string[]> = {
  multiple: () => ['multiple'],
  modifiers: () => ['modifier'],
  params: (arg) => {
    const obj = unwrap(arg)
    if (!obj || obj.type !== 'ObjectExpression') return []
    return (obj.properties as AnyNode[])
      .map((p) => (p.type === 'Property' && p.key?.type === 'Identifier' ? (p.key.name as string) : ''))
      .filter(Boolean)
  },
}

/** The bases whose native emit owns a press state the pressed style can key on. */
const PRESSABLE_BASES = new Set(['Button', 'Press'])

/**
 * Pseudo-state keys inside a style block. `active` is the CSS name rocketstyle
 * themes use; `pressed` is accepted as the native spelling of the same state.
 * hover / focus have no lowering yet and are named in a warning instead of
 * falling into the generic "non-literal value" drop.
 */
const PRESSED_KEYS = new Set(['active', 'pressed'])
/**
 * The CSS initial value of the properties a pressed style commonly sets on its
 * own. Only properties whose initial value is a single fixed literal are here —
 * `color` inherits, so its un-pressed value depends on the parent and cannot be
 * written down.
 */
const PRESSED_ONLY_INITIAL: Record<string, string | number> = {
  opacity: 1,
  backgroundColor: 'transparent',
  background: 'transparent',
  borderColor: 'transparent',
  borderWidth: 0,
}
const UNLOWERED_PSEUDO_KEYS = new Set(['hover', 'focus', 'focusVisible', 'focusWithin', 'disabled'])

const TS_WRAPPERS = new Set([
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
  'TSNonNullExpression',
  'TSInstantiationExpression',
  'ParenthesizedExpression',
])

function unwrap(node: AnyNode | undefined): AnyNode | undefined {
  let cur = node
  for (let i = 0; i < 20 && cur; i++) {
    if (!TS_WRAPPERS.has(cur.type)) return cur
    cur = cur.expression
  }
  return cur
}

/**
 * Parse a `rocketstyle()({name, component: Prim}).theme(…).states(…)…` chain
 * from a var-declarator `init`. Returns null if it isn't a rocketstyle chain
 * over a canonical primitive (a warning is pushed for a non-primitive base).
 */
export function parseRocketstyleDefn(
  name: string,
  init: AnyNode | undefined,
  warnings: string[],
  theme: ThemeTable = DEFAULT_THEME,
  factory = 'rocketstyle',
): RocketstyleComponentIR | null {
  const chainTop = unwrap(init)
  if (!chainTop || chainTop.type !== 'CallExpression') return null

  // Walk the chain bottom-up, collecting .theme + dimension calls.
  let themeArg: AnyNode | undefined
  const dimCalls: { dim: string; arg: AnyNode | undefined }[] = []
  // Web-only styling the emit cannot lower yet: method → the props it adds.
  const unlowered: { method: string; props: string[] }[] = []
  let cur: AnyNode | undefined = chainTop
  while (cur && cur.type === 'CallExpression') {
    const callee = unwrap(cur.callee)
    if (!callee || callee.type !== 'MemberExpression') break
    const prop = callee.property
    if (!prop || prop.type !== 'Identifier') break
    const method = prop.name as string
    const arg = (cur.arguments as AnyNode[])?.[0]
    if (method === 'theme') themeArg = arg
    else if (DIMENSION_METHODS[method]) dimCalls.unshift({ dim: DIMENSION_METHODS[method]!, arg })
    else if (UNLOWERED_METHODS[method]) unlowered.unshift({ method, props: UNLOWERED_METHODS[method]!(arg) })
    // else (.attrs/.config/…) — walked through, ignored.
    cur = unwrap(callee.object)
  }

  // Head must be the CURRIED `rocketstyle(cfg)({ name, component: Prim })`.
  const component = readCurriedPrimitive(cur, factory)
  if (component === undefined) return null // not a rocketstyle-over-anything chain
  const prim = component.tag
  if (!isCanonicalPrimitive(prim) && !isStyleBasePrimitive(prim)) {
    const written = writtenTag(component)
    warnings.push(
      `rocketstyle(...)({ component: ${written} }) on '${name}': only a CANONICAL @pyreon/primitives ` +
        `base (Stack/Text/Button/…) lowers to native — '${written}' has no native primitive, so <${name}> ` +
        `was left unresolved. Base your multiplatform component on a canonical primitive.`,
    )
    return null
  }

  const pressed: Record<string, Extract<ExprIR, { kind: 'object' }>> = {}
  const base = themeArg
    ? styleFromDimBody(themeArg, name, 'theme', warnings, theme, pressed, 'base')
    : emptyObject()
  const dims: RocketstyleComponentIR['dims'] = {}
  for (const { dim, arg } of dimCalls) {
    dims[dim] = dimensionMap(arg, name, dim, warnings, theme, pressed)
  }
  for (const { method, props } of unlowered) {
    warnings.push(
      method === 'params'
        ? `rocketstyle(...) '${name}': .params() (${props.join(', ') || 'its params'}) is not lowered to native yet — ` +
            `a caller-chosen value is DROPPED on iOS and Android (the base theme and state/size/variant still apply). ` +
            `For a native target, express the value as a state, size or variant.`
        : `rocketstyle(...) '${name}': .${method}() looks are not lowered to native yet — the \`${props[0]}\` prop's ` +
            `styles are DROPPED on iOS and Android (the base theme and state/size/variant still apply). ` +
            `For a native target, express the look as a state, size or variant.`,
    )
  }
  const extra = unlowered.length > 0 ? { unlowered: unlowered.flatMap((u) => u.props) } : {}
  if (Object.keys(pressed).length === 0) return { name, ...component, base, dims, ...extra }
  if (!PRESSABLE_BASES.has(prim)) {
    warnings.push(
      `rocketstyle(...) '${name}': an active/pressed style only lowers on a pressable base (Button or Press) — ` +
        `'${prim}' never receives a press on native, so the pressed style was dropped. On the web a non-interactive ` +
        `element only matches :active while the pointer is held on it.`,
    )

    return { name, ...component, base, dims, ...extra }
  }

  return { name, ...component, base, dims, pressed, ...extra }
}

/**
 * The chain head is `rocketstyle(cfg)({ name, component: Prim })` — a call whose
 * callee is ITSELF a `rocketstyle(...)` call (the curry). Read the canonical
 * primitive identifier from the inner config object's `component` field.
 * Returns undefined if the head isn't a rocketstyle curry.
 */
function readCurriedPrimitive(head: AnyNode | undefined, factory: string): ReturnType<typeof namedTag> {
  const h = unwrap(head)
  if (!h || h.type !== 'CallExpression') return undefined
  const innerCall = unwrap(h.callee)
  if (
    !innerCall ||
    innerCall.type !== 'CallExpression' ||
    unwrap(innerCall.callee)?.type !== 'Identifier' ||
    unwrap(innerCall.callee)?.name !== factory
  ) {
    return undefined
  }
  const cfg = unwrap((h.arguments as AnyNode[])?.[0])
  if (!cfg || cfg.type !== 'ObjectExpression') return undefined
  for (const p of (cfg.properties as AnyNode[]) ?? []) {
    if (p.type !== 'Property' && p.type !== 'ObjectProperty') continue
    // A COMPUTED key (`{ [component]: X }`) names whatever `component` holds at runtime, not "component".
    if ((!p.computed && p.key?.name === 'component') || p.key?.value === 'component') {
      const named = namedTag(unwrap(p.value))
      if (named !== undefined) return named
    }
  }

  return undefined
}

/** A dimension arg — `{ primary: {…}, danger: {…} }` or `(t) => ({ … })` —
 *  → { valueName: styleObject }. */
function dimensionMap(
  arg: AnyNode | undefined,
  compName: string,
  dim: string,
  warnings: string[],
  theme: ThemeTable,
  pressed: Record<string, Extract<ExprIR, { kind: 'object' }>>,
): Record<string, Extract<ExprIR, { kind: 'object' }>> {
  const obj = unwrapDimBody(arg)
  const out: Record<string, Extract<ExprIR, { kind: 'object' }>> = {}
  if (!obj || obj.type !== 'ObjectExpression') return out
  for (const p of (obj.properties as AnyNode[]) ?? []) {
    if ((p.type !== 'Property' && p.type !== 'ObjectProperty') || p.computed) continue
    const valueName = p.key?.name ?? p.key?.value
    if (typeof valueName !== 'string') continue
    const value = unwrap(p.value)
    // `.sizes({ small: () => ({ width: 120 }) })` — the object-of-FUNCTIONS
    // form. rocketstyle wants a callback returning the whole map
    // (`.sizes((t) => ({ small: { … } }))`); the per-value function shape reads
    // just as naturally and produces an EMPTY dimension theme, on web as well
    // as native.
    //
    // Until now that was silent on both counts: `objectExprToStyleObject`
    // returns `{}` for anything that is not an object literal, so the emit
    // dropped every style under the dimension and reported nothing. A
    // `size="large"` app compiled, ran, and rendered unstyled — the exact
    // failure mode the PMTC arc has been converting into named warnings.
    if (
      value &&
      (value.type === 'ArrowFunctionExpression' || value.type === 'FunctionExpression')
    ) {
      warnings.push(
        `Component ${compName}: .${dim}s() value '${valueName}' is a FUNCTION, so its styles were DROPPED ` +
          `(empty dimension theme). rocketstyle takes ONE callback returning the whole map — ` +
          `.${dim}s((t) => ({ ${valueName}: { … } })) — not an object of per-value functions.`,
      )
      continue
    }
    out[valueName] = objectExprToStyleObject(
      value,
      compName,
      `${dim}.${valueName}`,
      warnings,
      theme,
      pressed,
      `${dim}.${valueName}`,
    )
  }
  return out
}

/** `.theme((t) => ({ … }))` / `.theme({ … })` → the base style object. */
function styleFromDimBody(
  arg: AnyNode | undefined,
  compName: string,
  where: string,
  warnings: string[],
  theme: ThemeTable,
  pressed: Record<string, Extract<ExprIR, { kind: 'object' }>>,
  pressedKey: string,
): Extract<ExprIR, { kind: 'object' }> {
  const obj = unwrapDimBody(arg)
  return objectExprToStyleObject(obj, compName, where, warnings, theme, pressed, pressedKey)
}

/** Unwrap a `(t) => ({ … })` arrow (or block `return {…}`) to the object literal;
 *  a bare `{ … }` passes through. */
function unwrapDimBody(arg: AnyNode | undefined): AnyNode | undefined {
  const a = unwrap(arg)
  if (!a) return undefined
  if (a.type === 'ArrowFunctionExpression') {
    const body = unwrap(a.body)
    if (body?.type === 'ObjectExpression') return body
    if (body?.type === 'BlockStatement') {
      const stmts = (body.body as AnyNode[]) ?? []
      const ret = stmts.find((s) => s.type === 'ReturnStatement')
      return ret ? unwrap(ret.argument) : undefined
    }
    return undefined
  }
  return a
}

/**
 * An object literal (`{ backgroundColor: '#2563eb', padding: 8 }`) → a style
 * object ExprIR (camelCase keys already; literal values only). A non-literal
 * value that is neither a literal nor a resolvable theme token (a ternary, a
 * call) → dropped + warned.
 */
function objectExprToStyleObject(
  obj: AnyNode | undefined,
  compName: string,
  where: string,
  warnings: string[],
  theme: ThemeTable,
  pressed?: Record<string, Extract<ExprIR, { kind: 'object' }>>,
  pressedKey?: string,
): Extract<ExprIR, { kind: 'object' }> {
  const fields: { name: string; value: ExprIR }[] = []
  const dropped: string[] = []
  const unlowered: string[] = []
  if (obj && obj.type === 'ObjectExpression') {
    for (const p of (obj.properties as AnyNode[]) ?? []) {
      if (p.type !== 'Property' && p.type !== 'ObjectProperty') continue
      // A computed key (`{ [k]: v }`) is only known at runtime — name it in the
      // dropped list rather than skip it silently.
      if (p.computed && typeof p.key?.value !== 'string') {
        dropped.push('[computed key]')
        continue
      }
      const key = p.key?.name ?? p.key?.value
      if (typeof key !== 'string') continue
      const v = unwrap(p.value)
      // A pseudo-state block (`active: { … }`). Only one level deep: a pressed
      // block's own nested state blocks are not a rocketstyle shape.
      if (v?.type === 'ObjectExpression' && pressed && pressedKey && PRESSED_KEYS.has(key)) {
        const inner = objectExprToStyleObject(v, compName, `${where}.${key}`, warnings, theme)
        const prev = pressed[pressedKey]
        pressed[pressedKey] = prev
          ? { kind: 'object', fields: [...prev.fields, ...inner.fields], spreads: [] }
          : inner
        continue
      }
      if (v?.type === 'ObjectExpression' && UNLOWERED_PSEUDO_KEYS.has(key)) {
        unlowered.push(key)
        continue
      }
      if (v?.type === 'Literal' && (typeof v.value === 'string' || typeof v.value === 'number')) {
        fields.push({ name: key, value: { kind: 'literal', value: v.value } })
      } else if (
        v?.type === 'UnaryExpression' &&
        v.operator === '-' &&
        v.argument?.type === 'Literal'
      ) {
        fields.push({ name: key, value: { kind: 'literal', value: -Number(v.argument.value) } })
      } else {
        // A theme-token reference (`t.color.primary`) → resolve to its value via
        // the theme-native frontend; anything else (a runtime expression) drops.
        const tok = resolveThemeToken(v, theme)
        if (tok !== null) fields.push({ name: key, value: { kind: 'literal', value: tok } })
        else dropped.push(key)
      }
    }
  }
  if (unlowered.length > 0) {
    warnings.push(
      `rocketstyle(...) '${compName}' ${where}: the ${unlowered.join(' / ')} state style has no native lowering ` +
        `(only active / pressed does, on a Button or Press base), so it was dropped on iOS and Android. The web ` +
        `keeps it.`,
    )
  }
  if (dropped.length > 0) {
    warnings.push(
      `rocketstyle(...) '${compName}' ${where}: non-literal value(s) [${dropped.join(', ')}] — neither a ` +
        `literal nor a theme token the native frontend can resolve, so dropped on native. A token such as ` +
        `t.color.primary resolves when the theme defines it; a runtime expression cannot. Use a literal or a ` +
        `theme token.`,
    )
  }
  return { kind: 'object', fields, spreads: [] }
}

function emptyObject(): Extract<ExprIR, { kind: 'object' }> {
  return { kind: 'object', fields: [], spreads: [] }
}

/** A style-object Map → the object ExprIR the connector consumes. */
function toStyleObject(m: Map<string, ExprIR>): Extract<ExprIR, { kind: 'object' }> {
  return {
    kind: 'object',
    fields: [...m.entries()].map(([name, value]) => ({ name, value })),
    spreads: [],
  }
}

/** A string-literal ExprIR's value, else null. */
function literalStringValue(e: ExprIR | undefined): string | null {
  return e?.kind === 'literal' && typeof e.value === 'string' ? e.value : null
}

/**
 * Resolve a rocketstyle component at a use-site into the style value to inject
 * as `<Prim style={…}>`. Two shapes:
 *
 * - STATIC dims (`<Btn state="primary" size="md">`) → merge base ∪ each matched
 *   dimension's set into ONE object (later dims override earlier; dims override
 *   base — the rocketstyle cascade).
 * - ONE DYNAMIC dim (`<Btn state={cond ? 'primary' : 'danger'}>`) → a TERNARY of
 *   two resolved objects (base ∪ static-dims ∪ each branch's set), handed to the
 *   connector's dynamic path (`emitDynamic`) so each shared property lowers to a
 *   REACTIVE conditional-value modifier — the native equivalent of a runtime
 *   `state` flip. This reuses the exact `style={cond ? {A} : {B}}` machinery.
 * - SEVERAL DYNAMIC dims → a NESTED ternary, one level per dynamic dim, whose
 *   leaves are the resolved objects for each point of the dimension product.
 *
 * `readStaticDim(dim)` → the resolved static string value (or undefined).
 * `readDimAttr(dim)` → the raw attr ExprIR (for ternary detection).
 * `warn` surfaces an unlowerable shape (a ternary whose branches aren't both
 * declared dimension values).
 */
export function resolveRocketstyleUseSite(
  rkt: RocketstyleComponentIR,
  readStaticDim: (dimName: string) => string | undefined,
  readDimAttr?: (dimName: string) => ExprIR | undefined,
  warn?: (msg: string) => void,
): Extract<ExprIR, { kind: 'object' | 'ternary' }> {
  const dynamics: { dim: string; cond: ExprIR; a: string; b: string }[] = []
  const staticVals: { dim: string; value: string }[] = []
  for (const dim of Object.keys(rkt.dims)) {
    const attr = readDimAttr?.(dim)
    if (attr?.kind === 'ternary') {
      const a = literalStringValue(attr.then)
      const b = literalStringValue(attr.otherwise)
      const sets = rkt.dims[dim]!
      if (a !== null && b !== null && sets[a] && sets[b]) {
        dynamics.push({ dim, cond: attr.cond, a, b })
      } else {
        warn?.(
          `<${rkt.name} ${dim}={cond ? … : …}>: a dynamic dimension must be a ternary of TWO DECLARED ${dim} ` +
            `values (e.g. ${dim}={cond ? 'primary' : 'danger'}) — these branches aren't both declared ${dim}s, ` +
            `so the dimension was dropped.`,
        )
      }
      continue
    }
    const s = readStaticDim(dim)
    if (s !== undefined) staticVals.push({ dim, value: s })
  }

  // base ∪ static-matched dims — the shared foundation of both branches.
  const baseFields = new Map<string, ExprIR>()
  for (const f of rkt.base.fields) baseFields.set(f.name, f.value)
  const baseApplied = ['base']
  for (const { dim, value } of staticVals) {
    const set = rkt.dims[dim]?.[value]
    if (set) for (const f of set.fields) baseFields.set(f.name, f.value)
    baseApplied.push(`${dim}.${value}`)
  }

  // One resolved leaf. When any applied block declares an `active:` style, the
  // leaf becomes a ternary on the base's PRESS STATE: the pressed side is the
  // leaf with every applied pressed block layered on top, in cascade order —
  // the same result rocketstyle's deep merge gives on the web, where a
  // dimension's plain value is still beaten by an earlier block's :active.
  const leaf = (
    fields: Map<string, ExprIR>,
    applied: readonly string[],
  ): Extract<ExprIR, { kind: 'object' | 'ternary' }> => {
    if (rkt.pressed === undefined) return toStyleObject(fields)
    const pressedFields = new Map(fields)
    let any = false
    for (const key of applied) {
      const block = rkt.pressed[key]
      if (!block) continue
      any = true
      for (const f of block.fields) pressedFields.set(f.name, f.value)
    }
    if (!any) return toStyleObject(fields)
    // A property set ONLY while pressed has no un-pressed value to flip back
    // to. On the web the cascade supplies the property's initial value; here
    // that value has to be written down, or the connector — which needs the
    // property on both sides — would apply the pressed value permanently.
    const plainFields = new Map(fields)
    for (const name of [...pressedFields.keys()]) {
      if (plainFields.has(name)) continue
      const initial = PRESSED_ONLY_INITIAL[name]
      if (initial !== undefined) {
        plainFields.set(name, { kind: 'literal', value: initial })
      } else {
        pressedFields.delete(name)
        warn?.(
          `<${rkt.name}>: '${name}' is set only in the active/pressed style, and it has no single initial value ` +
            `native can flip back to, so it was dropped there. Declare '${name}' in the base style too.`,
        )
      }
    }
    return {
      kind: 'ternary',
      cond: madeIdentifier(PRESSED_STATE_IDENT),
      // `then` is the shared ternary IR branch, not a Promise method.
      // oxlint-disable-next-line unicorn/no-thenable
      then: toStyleObject(pressedFields),
      otherwise: toStyleObject(plainFields),
    }
  }

  if (dynamics.length === 0) return leaf(baseFields, baseApplied)

  // A ternary per dynamic dim, nested in declaration order, so every leaf is one point of the dimension-set
  // PRODUCT: base ∪ static dims ∪ each dynamic dim's chosen set, applied in the same order as the runtime cascade
  // (a later dimension overrides an earlier one). One dynamic dim is the plain two-object ternary.
  const resolve = (
    i: number,
    fields: Map<string, ExprIR>,
    applied: readonly string[],
  ): Extract<ExprIR, { kind: 'object' | 'ternary' }> => {
    const d = dynamics[i]
    if (d === undefined) return leaf(fields, applied)
    const branch = (value: string): Extract<ExprIR, { kind: 'object' | 'ternary' }> => {
      const m = new Map(fields)
      const set = rkt.dims[d.dim]?.[value]
      if (set) for (const f of set.fields) m.set(f.name, f.value)
      return resolve(i + 1, m, [...applied, `${d.dim}.${value}`])
    }
    // `then` is the shared ternary IR branch, not a Promise method.
    // oxlint-disable-next-line unicorn/no-thenable
    return { kind: 'ternary', cond: d.cond, then: branch(d.a), otherwise: branch(d.b) }
  }
  return resolve(0, baseFields, baseApplied)
}
