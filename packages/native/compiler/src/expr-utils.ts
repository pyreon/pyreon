// Shared ExprIR tree utilities consumed by BOTH emitters.
//
// First resident: identifier substitution for the `.update(fn)`
// lowering — `x.update((list) => list.map(...))` lowers to
// `x = <fn body with `list` replaced by the read of x>`, producing the
// SAME idiomatic native emit the hand-written `.set(x().map(...))`
// form produces (no IIFE, no closure-invocation noise).

import { placeTypeName } from './argument-types'
import { madeIdentifier } from './binding'
import { mentions } from './expr-walk'
import { swiftIdent } from './identifier-safety'
import { authorsNames } from './own-names'
import { irSideTable } from './source-location'
import { hashServiceDeclsAsLegacy, itemLegacyList } from './registry-lookup'
import { ROUTE_PARAMS } from './route-ir-helpers'
import { isAny } from './type-unify'
import type { AttrIR, ChildIR, DeclIR, ExprIR, ParseResult, StatementIR, StructIR, TypeIR } from './types'

/**
 * The body `const`s initialized with an object literal that a later statement writes THROUGH a property
 * (`const o = { tag: 'a' }; o.tag = x`, #5128). The literal is a struct VALUE natively, so Swift has to bind it with
 * `var` (Kotlin's `val` holds a reference to a data class with `var` properties, which takes the write). Marked by
 * the parse's write analysis; a side table so the IR (and the module tag hashed from it) is unchanged.
 */
/**
 * A scalar literal cast to a type with a nil (`'a' as string | null`, #5128) → that type. The cast is how the source
 * says a literal seeds a field that later holds a nil; read without it the field was typed by the literal (`String`)
 * and the later `o.tag = null` / `o.tag = x` did not compile. Recorded by the parse of the cast, a side table so the IR
 * (and the module tag hashed from it) is unchanged.
 */
export const optionalLiteralCasts = irSideTable(new WeakMap<ExprIR, TypeIR>())

export const propertyWrittenLocals = irSideTable(new WeakSet<Extract<StatementIR, { kind: 'let' }>>())

/**
 * Per-component map of `const name → scalar-literal value` for COMPONENT-SCOPE
 * consts, so a static-attr resolver (`<Image src={logo}>`, `<WebView html=…>`,
 * font, background) can resolve a named component-body const the same way it
 * already resolves a module-level one. Handles transitive aliases in source
 * order (`const a = '/x'; const b = a` → both resolve) — one forward pass
 * suffices because a `const` must be declared before it's referenced.
 *
 * Reads the `value` DeclIR (plain component-body consts; shipped with the
 * value-const widening). Only string / number / boolean literals + identifier
 * aliases to an already-known const are captured; anything else is skipped
 * (the static-attr path then falls through to its existing "needs static"
 * behavior, unchanged).
 */
export function buildComponentConstMap(decls: DeclIR[]): Map<string, string | number | boolean> {
  const map = new Map<string, string | number | boolean>()
  for (const d of decls) {
    if (d.kind !== 'value') continue
    const e = d.expr
    if (
      e.kind === 'literal' &&
      (typeof e.value === 'string' || typeof e.value === 'number' || typeof e.value === 'boolean')
    ) {
      map.set(d.name, e.value)
    } else if (e.kind === 'identifier') {
      const aliased = map.get(e.name)
      if (aliased !== undefined) map.set(d.name, aliased)
    }
  }

  return map
}

/**
 * True for an ExprIR whose surface form is a multi-operand operator
 * expression (binary / comparison / logical / ternary). Used by the
 * bitwise-op emit to decide whether an operand needs wrapping parens so
 * the JS-parsed grouping survives a target whose operator precedence
 * differs (Swift binds `&` tighter than `+`, the reverse of JS; Kotlin
 * infix functions bind looser than arithmetic). A simple atom (identifier /
 * literal / call / member / index / paren) never needs extra parens.
 */
export function isCompoundExpr(e: ExprIR): boolean {
  return (
    e.kind === 'binary' ||
    e.kind === 'comparison' ||
    e.kind === 'logical' ||
    e.kind === 'ternary'
  )
}

/**
 * True if the access CHAIN rooted at `e` contains an optional member link
 * (`a?.b`) anywhere along its object/callee spine. Drives `?.` PROPAGATION
 * in the emitters: once an optional link appears, every subsequent access
 * must also be `?.` — required for Kotlin (a plain `.c` on a nullable is a
 * type error) and valid for Swift. So `a?.b.c` emits `a?.b?.c` on both.
 */
export function chainHasOptional(e: ExprIR): boolean {
  if (e.kind === 'member') return e.optional === true || chainHasOptional(e.object)
  if (e.kind === 'index') return chainHasOptional(e.object)
  if (e.kind === 'call') return chainHasOptional(e.callee)

  return false
}

/** TypeIR for a SCALAR literal value (string / number / boolean), else null. */
export function scalarLiteralType(e: ExprIR): TypeIR | null {
  if (e.kind !== 'literal') return null
  if (typeof e.value === 'string') return { kind: 'string' }
  if (typeof e.value === 'number') {
    // The literal's own `float` mark says an integral value IS a Double (a `1.0`
    // in a Double column); reading only the value typed that field Int, so a
    // column whose first row was integral and a later one fractional
    // synthesized two row structs that could not share an array.
    return { kind: 'number', float: e.float === true || !Number.isInteger(e.value) }
  }
  if (typeof e.value === 'boolean') return { kind: 'boolean' }

  return null // null literal — can't type a field from it
}

/**
 * Anonymous all-scalar-literal object EXPRESSION (`{ id: 1, name: 'a' }`) →
 * the name of a SYNTHESIZED struct/data-class for that shape, creating +
 * registering it on first sight (in the caller-owned `structs` / `keys`
 * state). Returns null when ANY field value is not a scalar literal — the
 * caller keeps its existing tuple emit (no regression). Without this, an
 * anonymous object degrades to a labelled tuple, which is illegal Swift for
 * a single field and breaks tuple key-paths (`ForEach(id:)`) + Codable.
 *
 * SHARED by both emitters so the synthesized names (`__Obj0`, `__Obj1`, …)
 * line up across targets: identical algorithm + identical source traversal
 * order → identical name assignment. Shape key = sorted `name:typekind`
 * pairs (so same-shape literals share one struct; same-names-different-scalar-
 * types get distinct structs).
 *
 * Field types come from `scalarLiteralType` (a literal value) OR, when the
 * optional `inferField` callback is supplied, from inferring a NON-literal
 * field's expression — so `{ id: count(), name: label() }` (signal reads)
 * synthesizes a struct too, not just `{ id: 1, name: 'a' }`. Only SCALAR
 * inferred kinds (number / string / boolean) are accepted: the shapeKey
 * distinguishes those precisely, whereas array / typeRef / nested-object
 * kinds collide on the lossy key, so an inferred non-scalar bails (→ the
 * caller keeps its tuple emit, unchanged). A field that is neither a scalar
 * literal nor a scalar-inferred expression returns null (no regression).
 * `inferField` is a callback (not an `InferenceCtx` import) so this module
 * stays dependency-free of `infer-type` — the caller, which already imports
 * `inferType`, passes `(e) => inferType(e, ctx)`.
 */
/**
 * A DECLARED struct whose fields are a superset of the literal's, where every
 * field the literal omits may be absent (`isOptional`: the emitters pass
 * `typeAdmitsAbsent`, so a `T | null` property, which TypeScript does not let a
 * literal omit, rules the struct out). Returns its name, or null.
 *
 * The exact field-set index that both emitters consult first cannot see this
 * case, and the gap is common rather than exotic: a type with an optional field
 * is ordinary TS, and a literal that simply does not set it is the normal way
 * to write one. `type T = { a: string; b?: string }` with `signal<T>({ a: 'x' })`
 * missed the index, fell through to synthesis, and emitted
 * `var v: T = __Obj0(a: "x")` — a type the annotation says it is not. Swift
 * rejects that outright, so the shape simply did not build; a recursive type
 * (a ProseMirror document, where the leaf node has `text` and the branch has
 * `content`) hits it at every level.
 *
 * Ambiguity BAILS rather than guessing: if two declared structs both accept the
 * literal, there is no type context here to choose between them, and picking
 * one would be a silent mis-construction. Same rule the exact index already
 * uses for a field-set collision.
 */
export function subsetStructName(
  literalFields: readonly string[],
  structs: readonly StructIR[],
  isOptional: (t: TypeIR) => boolean,
): string | null {
  const given = new Set(literalFields)
  let found: string | null = null
  for (const s of structs) {
    const names = new Set(s.fields.map((f) => f.name))
    // Every field the literal sets must exist on the struct...
    let ok = true
    for (const g of given) {
      if (!names.has(g)) {
        ok = false
        break
      }
    }
    if (!ok) continue
    // ...and every field it does NOT set must be optional.
    for (const f of s.fields) {
      if (!given.has(f.name) && !isOptional(f.type)) {
        ok = false
        break
      }
    }
    if (!ok) continue
    if (found !== null) return null // ambiguous — two structs accept it
    found = s.name
  }

  return found
}

/**
 * One piece of a JSON literal lowering: either static JSON text, or a runtime
 * expression whose encoded form goes in that slot.
 */
export type JsonLiteralPart =
  | { static: string }
  | { dyn: ExprIR }
  | { array: ({ spread: ExprIR } | { parts: JsonLiteralPart[] })[] }

/**
 * Lower an object/array literal that sits in a JSON POSITION straight to JSON,
 * instead of routing it through struct synthesis.
 *
 * `<WebView data={…}>` immediately hands its value to `PyreonJSON.encode` /
 * `PyreonJson.encode`, so the value IS JSON — building a native struct for it is
 * a detour, and the detour fails on exactly the payloads JSON exists to carry.
 * An ECharts option object (`{ xAxis: { type: 'category', data: days }, yAxis:
 * {}, series: [{ type: 'bar', data: revenue() }] }`) has heterogeneous nested
 * shapes and empty objects; no struct can be synthesized for it, so the emit
 * fell back to a tuple — which is invalid Kotlin, and on Swift a non-`Codable`
 * value that `encode` cannot serialize. That is why `examples/native-viz` (now the `showcase-viz.tsx` compiler fixture), the
 * charts webview example, did not build on Android.
 *
 * Static parts become JSON text at COMPILE time; anything else (a signal read,
 * a call, an identifier) becomes a hole the emitter fills with an `encode(…)`
 * interpolation, so live data still flows. Returns null if any part cannot be
 * represented — the caller then keeps its existing path unchanged.
 *
 * `undefined` maps to JSON `null`: JSON has no undefined, and omitting the key
 * instead would silently change the object's SHAPE, which a hosted page reading
 * `Object.keys` would see.
 */
export function buildJsonLiteralParts(expr: ExprIR): JsonLiteralPart[] | null {
  const parts: JsonLiteralPart[] = []
  const pushStatic = (output: JsonLiteralPart[], text: string): void => {
    const last = output[output.length - 1]
    if (last !== undefined && 'static' in last) last.static += text
    else output.push({ static: text })
  }
  const walk = (e: ExprIR, output: JsonLiteralPart[] = parts): boolean => {
    if (e.kind === 'literal') {
      const v = e.value
      if (v === null || v === undefined) pushStatic(output, 'null')
      else if (typeof v === 'string') pushStatic(output, JSON.stringify(v))
      else pushStatic(output, JSON.stringify(v))

      return true
    }
    if (e.kind === 'array') {
      // A spread contributes zero or more elements, not one encoded array.
      // Keep its fragments separate so emitters can omit empty fragments and
      // insert commas at runtime, including nested heterogeneous JSON arrays.
      if (e.elements.some((el) => el.kind === 'spread')) {
        const segments: ({ spread: ExprIR } | { parts: JsonLiteralPart[] })[] = []
        for (const el of e.elements) {
          if (el.kind === 'spread') segments.push({ spread: el.argument })
          else {
            const elementParts: JsonLiteralPart[] = []
            if (!walk(el, elementParts)) return false
            segments.push({ parts: elementParts })
          }
        }
        output.push({ array: segments })

        return true
      }
      pushStatic(output, '[')
      for (let i = 0; i < e.elements.length; i++) {
        if (i > 0) pushStatic(output, ',')
        if (!walk(e.elements[i]!, output)) return false
      }
      pushStatic(output, ']')

      return true
    }
    if (e.kind === 'object') {
      // A spread cannot be resolved to JSON text at compile time.
      if ((e.spreads?.length ?? 0) > 0) return false
      pushStatic(output, '{')
      for (let i = 0; i < e.fields.length; i++) {
        if (i > 0) pushStatic(output, ',')
        pushStatic(output, `${JSON.stringify(e.fields[i]!.name)}:`)
        if (!walk(e.fields[i]!.value, output)) return false
      }
      pushStatic(output, '}')

      return true
    }
    if (e.kind === 'paren') return walk(e.inner, output)
    // Anything else is a runtime value — leave a hole for the emitter to fill
    // with its own `encode(…)` interpolation.
    output.push({ dyn: e })

    return true
  }
  if (expr.kind !== 'object' && expr.kind !== 'array') return null

  return walk(expr) ? parts : null
}

/**
 * The per-module suffix every synthesized anonymous-object struct carries.
 *
 * Synthesized structs are declared at FILE scope with a counter name
 * (`__Obj0`, `__Obj1`, …), so two generated files in one Xcode target / one
 * Gradle source set (one Kotlin package) each declared `__Obj0` and the build
 * failed with `invalid redeclaration` / `Redeclaration`. They cannot simply be
 * made file-private: a synthesized struct is named in internal signatures (a
 * `@State` property's type, a helper's return type), and neither language lets
 * an internal declaration expose a private type. So the NAME is made unique
 * per module instead.
 *
 * Set by `transform()` for the duration of one emit, and only when the caller
 * identifies the module (`filename`) — a standalone in-memory emit keeps the
 * bare `__ObjN`, which is what a single file needs. The suffix hashes the
 * module's PARSED content, not its raw source text or its path: the path is
 * machine-dependent (the CLI passes an absolute one), and generated output
 * must not change with the checkout location — so the original fix hashed
 * the source string instead.
 *
 * That was one step short. Plain Mode's pre-pass (`transformPlain`) lowers
 * `let x = state(0)` to `const x = signal(0)` — and total-tracking wraps a
 * conditionally-read dep in a `void (…)` prologue — BEFORE `parsePyreon` ever
 * builds the IR, so a Plain-authored module and its hand-written classic twin
 * converge to the exact same `ParseResult` (same components, same structs) but
 * start from DIFFERENT raw source text (different imports, `let`/`state()` vs
 * `const`/`signal()`, an extra `void (…)` the classic twin never has). Hashing
 * the raw text gave the SAME logical module two different suffixes depending
 * on which dialect authored it — breaking the very "Plain and classic emit
 * byte-identically" guarantee PMTC is built around, since even a semantics-
 * preserving Plain-Mode rewrite of an existing file renamed every synthesized
 * struct. Hashing the PARSED IR instead means the suffix depends on what the
 * module DOES, not on which dialect spelled it out, while staying exactly as
 * path-independent as the source-text scheme it replaces (`ParseResult` never
 * carries the filename `parsePyreon` was called with).
 *
 * `warnings` and `aliasImports` are deliberately excluded from the hash input:
 * a Plain Mode warning message embeds the filename itself (`msg
 * (file:line:col)`), which would reintroduce the exact path-dependence this
 * suffix exists to avoid, and `aliasImports` is a `Map` (stringifies to `{}`,
 * contributing nothing). Two structurally-different files landing on the same
 * tag is no worse than it was under the old scheme: hashing raw source text
 * already collapsed two files with byte-identical source onto one tag, and a
 * module reduced to the exact same IR as another one already shares its
 * top-level declared names — the two would collide on those regardless of
 * this suffix.
 */
let _synthStructSuffix = ''

/** Run `fn` with `suffix` as the synthesized-struct suffix, restoring the previous one after. */
export function withSynthStructSuffix<T>(suffix: string, fn: () => T): T {
  const prev = _synthStructSuffix
  _synthStructSuffix = suffix
  try {
    return fn()
  } finally {
    _synthStructSuffix = prev
  }
}

/** The name of the `n`-th synthesized struct in the current emit. */
export function synthStructName(n: number): string {
  return `__Obj${n}${_synthStructSuffix}`
}

/**
 * A short, stable, identifier-safe tag for a module's PARSED content (FNV-1a,
 * 32-bit, over a JSON snapshot of the semantically-relevant IR fields — see
 * the doc comment on `_synthStructSuffix` for why this is keyed on the parsed
 * IR rather than the raw source text or the file path).
 */
export function moduleTag(parsed: ParseResult): string {
  // A plugin item whose emitter names a `legacyList` hashes as the entries of the closed array it replaced,
  // at that array's position and with the payload as the array element, so no emitted name moves with the
  // move. Any other plugin item is appended AFTER everything, and only when there is one.
  // An item imported from a sibling (`external`) is not this module's, so it does not move this module's names.
  const own = parsed.moduleItems.filter((item) => item.external !== true)
  const lane = (name: string): unknown[] =>
    own.filter((item) => itemLegacyList(item) === name).map((item) => item.payload)
  const foreign = own.filter((item) => itemLegacyList(item) === undefined)
  const key = JSON.stringify(
    [
      parsed.components,
      parsed.enums,
      parsed.structs,
      parsed.moduleDecls,
      lane('stores'),
      lane('models'),
      lane('fieldMetas'),
      lane('features'),
      lane('zodSchemas'),
      parsed.helperFns,
      lane('styledComponents'),
      lane('rocketstyleComponents'),
      lane('attrsComponents'),
      ...(foreign.length > 0 ? [foreign] : []),
    ],
    hashServiceDeclsAsLegacy,
  )
  const text = authorsNames(key)
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }

  return h.toString(36)
}

/**
 * Why a field value cannot be given a struct-field type — the ONE place that
 * knows, so both emitters produce the same message for the same shape.
 *
 * Returns null when the value IS typeable (the caller should not warn).
 *
 * This exists because the failure is a CLASS, not a shape. The first cut of
 * this diagnostic enumerated the one shape that had been observed (an empty
 * array field) in the parser; a sweep across the synthesis frontier then found
 * five more that fail identically and just as silently — `null` and `undefined`
 * fields, a NESTED empty array, a mixed scalar array, an array of arrays. Every
 * one of them is an ordinary data model (`{ id, parent: null }` is a tree
 * node), and each would have needed its own parser rule. Asking the bail site
 * itself is one rule that covers all of them, and the next one too.
 */
export function explainUntypeableField(value: ExprIR): string | null {
  if (value.kind === 'array') {
    if (value.elements.length === 0) {
      return 'an empty array literal carries no element type, and guessing one would be contradicted by the first non-empty assignment'
    }
    const first = value.elements[0]!
    if (first.kind === 'array') {
      return 'an array of arrays has no synthesized element struct — nested list types are outside the synthesis frontier'
    }
    // Compare the literal VALUE types, not the IR kind — `1` and `'two'` are
    // both `kind: 'literal'`, so a kind comparison reports a mixed array as
    // homogeneous and falls through to the generic message.
    const kindOf = (el: ExprIR): string =>
      el.kind === 'literal' ? `literal:${typeof el.value}` : el.kind
    if (value.elements.some((el) => kindOf(el) !== kindOf(first))) {
      return 'the array mixes element types, so it has no single element type'
    }

    return 'the array element type could not be resolved'
  }
  if (value.kind === 'literal' && (value.value === null || value.value === undefined)) {
    return 'a `null`/`undefined` literal carries no type — native structs need a concrete (optional) field type, so annotate the declaration to say what it is optional OF'
  }
  if (value.kind === 'object') {
    return 'a nested object literal whose own fields are not all typeable (check the nested fields for the same causes)'
  }
  if (value.kind === 'paren') return explainUntypeableField(value.inner)

  return null
}

export function synthLiteralStructName(
  fields: { name: string; value: ExprIR }[],
  structs: StructIR[],
  keys: Map<string, string>,
  inferField?: (e: ExprIR) => TypeIR,
  /** Names a file's enum (a string-literal union): a field holding one is typed as it (a `Codable` / serializable enum). */
  isEnum?: (name: string) => boolean,
): string | null {
  if (fields.length === 0) return null
  const typed: { name: string; type: TypeIR }[] = []
  for (const f of fields) {
    const t = synthFieldType(f.value, structs, keys, inferField, isEnum)
    if (t === null) return null
    typed.push({ name: f.name, type: t })
  }
  const shapeKey = typed
    .map((f) => `${f.name}:${typeShapeKey(f.type)}`)
    .slice()
    .sort()
    .join(',')
  const existing = keys.get(shapeKey)
  if (existing !== undefined) return existing
  const name = synthStructName(structs.length)
  structs.push({ name, fields: typed })
  keys.set(shapeKey, name)

  return name
}

/**
 * A helper FUNCTION PARAMETER's type with every inline object shape in it
 * (`t: { c: string }`, `rows: { a: number }[]`, `m?: { … }`) replaced by the
 * struct the matching object LITERAL resolves to — a declared struct of that
 * shape when there is one (`declared`), else the synthesized `__ObjN` from the
 * shared literal registry.
 *
 * A call site passes `f({ c: "x" })`, which both emitters lower through that
 * registry to `__Obj0(c: "x")`. The parameter used to be typed context-free:
 * Swift spelled it a labelled TUPLE (a single-field one collapsed to the bare
 * field type, `_ t: String`, so `t.c` did not typecheck) and Kotlin
 * synthesized its OWN `PyreonHelpersT` — two nominal types for one shape, and
 * neither target compiled. Resolving the parameter through the SAME registry
 * key as the literal makes the two agree by construction.
 */
export function namedInlineParamType(
  t: TypeIR,
  declared: (fields: readonly { name: string; type: TypeIR }[]) => string | undefined,
  structs: StructIR[],
  keys: Map<string, string>,
): TypeIR {
  switch (t.kind) {
    case 'object': {
      const name = declared(t.fields) ?? synthTypedStructName(t.fields, structs, keys)
      return name === null ? t : { kind: 'typeRef', name, args: [] }
    }
    case 'array':
      return { kind: 'array', element: namedInlineParamType(t.element, declared, structs, keys) }
    case 'union':
      return {
        kind: 'union',
        branches: t.branches.map((b) => namedInlineParamType(b, declared, structs, keys)),
      }
    default:
      return t
  }
}

/**
 * The TYPE-directed twin of {@link synthLiteralStructName}: the synthesized
 * struct name for an inline object TYPE (`createFlow<{ label: string }>`).
 *
 * It must hit the SAME registry key a value literal of that shape produces, or
 * a generic and the literals it types name two different structs — Swift
 * emitted `PyreonFlowState<String>` beside `data: __Obj0(label:)`, Kotlin
 * `PyreonFlowState<Any>`, and neither compiled. Nested object fields register
 * their own struct first, exactly as a nested literal does.
 */
export function synthTypedStructName(
  fields: readonly { name: string; type: TypeIR }[],
  structs: StructIR[],
  keys: Map<string, string>,
): string | null {
  if (fields.length === 0) return null
  const lift = (t: TypeIR): TypeIR | null => {
    if (t.kind === 'object') {
      const nested = synthTypedStructName(t.fields, structs, keys)
      return nested === null ? null : { kind: 'typeRef', name: nested, args: [] }
    }
    if (t.kind === 'array') {
      const element = lift(t.element)
      return element === null ? null : { kind: 'array', element }
    }

    return t
  }
  const typed: { name: string; type: TypeIR }[] = []
  for (const f of fields) {
    const t = lift(f.type)
    if (t === null) return null
    typed.push({ name: f.name, type: t })
  }
  const shapeKey = typed
    .map((f) => `${f.name}:${typeShapeKey(f.type)}`)
    .slice()
    .sort()
    .join(',')
  const existing = keys.get(shapeKey)
  if (existing !== undefined) return existing
  const name = synthStructName(structs.length)
  structs.push({ name, fields: typed })
  keys.set(shapeKey, name)

  return name
}

/**
 * A field value's synthesized struct-field TypeIR — the recursive core of
 * `synthLiteralStructName`. A scalar literal / scalar-inferred expression maps
 * to its scalar kind (the original flat behavior); a NESTED all-scalar object
 * literal recurses to its OWN synthesized `__ObjN` struct and the field is
 * typed `typeRef` to it; an array of nested objects (or of scalar literals)
 * synthesizes the element type. Anything else (a function, a spread-bearing
 * object, a mixed / un-inferable array, a bare identifier the ctx can't type)
 * returns null → the CALLER keeps its tuple emit, unchanged (no regression).
 */
/**
 * The field type a value's INFERRED type gives: a scalar, or — for a read, not a literal shape — an array of scalars
 * or an optional scalar (`list()`, `maybe()?.id`, `xs() ?? []`). A struct or class typed value is not taken from
 * inference: it may not be `Codable`, which a synthesized struct requires. A literal shape (array, object,
 * conditional) is typed by its own rule, which checks every part.
 */
function inferredFieldType(value: ExprIR, inferred: TypeIR): TypeIR | null {
  if (isScalarKind(inferred)) return inferred
  const literalShape = value.kind === 'array' || value.kind === 'object' || value.kind === 'ternary' || value.kind === 'paren'

  return !literalShape && (isScalarArray(inferred) || isOptionalScalar(inferred)) ? inferred : null
}

/** A scalar literal's type; a literal cast to a type with a nil (`'a' as string | null`) is typed by the cast (#5128). */
function castOrScalarLiteralType(value: ExprIR): TypeIR | null {
  return optionalLiteralCasts.get(value) ?? scalarLiteralType(value)
}

/** The type of an object written out: the one its place names, or a struct of its own. */
function literalStructType(
  value: Extract<ExprIR, { kind: 'object' }>,
  structs: StructIR[],
  keys: Map<string, string>,
  inferField?: (e: ExprIR) => TypeIR,
  isEnum?: (name: string) => boolean,
): TypeIR | null {
  const name = placeTypeName(value) ?? synthLiteralStructName(value.fields, structs, keys, inferField, isEnum)

  return name === null ? null : { kind: 'typeRef', name, args: [] }
}

function synthFieldType(
  value: ExprIR,
  structs: StructIR[],
  keys: Map<string, string>,
  inferField?: (e: ExprIR) => TypeIR,
  isEnum?: (name: string) => boolean,
): TypeIR | null {
  const scalar = castOrScalarLiteralType(value)
  if (scalar !== null) return scalar
  if (inferField !== undefined) {
    const t = inferField(value)
    const inferred = inferredFieldType(value, t)
    if (inferred !== null) return inferred
    // A value of a string-literal union (`{ mode: m }`), or a list of them: the field is that enum, which encodes as its raw string on
    // both targets — the JSON the web sends (#4972). Without it the literal fell back to a tuple, which is no payload.
    const held = t.kind === 'array' && value.kind !== 'array' ? t.element : t
    if (held.kind === 'typeRef' && held.args.length === 0 && isEnum?.(held.name) === true) return t
  }
  // NESTED object literal → recurse into its own synthesized struct.
  if (value.kind === 'object' && (value.spreads?.length ?? 0) === 0) {
    return literalStructType(value, structs, keys, inferField, isEnum)
  }
  // Array literal → array of the (homogeneous) element type — nested objects
  // (`[{ sub: {…} }]`) synthesize an element struct; scalar-literal elements
  // give a scalar element. A list that says its element type (`[] as string[]`,
  // the words of a constant) has that one.
  if (value.kind === 'array') {
    if (value.elementType !== undefined && value.elementType.kind !== 'unknown') {
      return { kind: 'array', element: value.elementType }
    }
    const el = synthArrayElementType(value.elements, structs, keys, inferField, isEnum)
    return el === null ? null : { kind: 'array', element: el }
  }
  if (value.kind === 'paren') return synthFieldType(value.inner, structs, keys, inferField, isEnum)
  // A CONDITIONAL field (`flag ? ['a'] : ['b']`, `on ? { a: 1 } : { a: 2 }`) has
  // the type its branches share (#4956). An untyped empty array branch
  // (`flag ? ['a'] : []`) takes the other branch's array type, as TypeScript
  // does. Branches of different types have no one field type: null, and the
  // bail site names it.
  if (value.kind === 'ternary') return conditionalFieldType(value, structs, keys, inferField, isEnum)

  return null
}

/** `[]`, which says nothing of what it holds. */
export function isUntypedEmptyArray(e: ExprIR): boolean {
  const x = e.kind === 'paren' ? e.inner : e

  return x.kind === 'array' && x.elements.length === 0 && (x.elementType === undefined || x.elementType.kind === 'unknown')
}

/**
 * A whole and a fractional number are one `number` field, and it is fractional; the same for arrays of numbers
 * (`on ? [1.5] : [2]` is a `number[]` of fractional values). Null when `a` and `b` are not both numbers / number arrays.
 */
function widenedNumbers(a: TypeIR, b: TypeIR): TypeIR | null {
  if (a.kind === 'number' && b.kind === 'number') return a.float === true ? a : b
  if (a.kind !== 'array' || b.kind !== 'array' || a.element.kind !== 'number' || b.element.kind !== 'number') return null

  return a.element.float === true ? a : b
}

function conditionalFieldType(
  { then: a, otherwise: b }: Extract<ExprIR, { kind: 'ternary' }>,
  structs: StructIR[],
  keys: Map<string, string>,
  inferField?: (e: ExprIR) => TypeIR,
  isEnum?: (name: string) => boolean,
): TypeIR | null {
  if (isUntypedEmptyArray(a) && isUntypedEmptyArray(b)) return null
  const ta = isUntypedEmptyArray(a) ? null : synthFieldType(a, structs, keys, inferField, isEnum)
  const tb = isUntypedEmptyArray(b) ? null : synthFieldType(b, structs, keys, inferField, isEnum)
  if (isUntypedEmptyArray(a)) return tb?.kind === 'array' ? tb : null
  if (isUntypedEmptyArray(b)) return ta?.kind === 'array' ? ta : null
  if (ta === null || tb === null) return null
  const widened = widenedNumbers(ta, tb)
  if (widened !== null) return widened

  return typeShapeKey(ta) === typeShapeKey(tb) ? ta : null
}

/**
 * Why `value` cannot be a synthesized struct's field, or null when it can. Typeability is decided by the synthesis
 * ITSELF, on a scratch copy of the registry, so a literal shape the synthesis rejects is never reported as fine; the
 * reason comes from `explainUntypeableField` (#4956: a conditional array field was rejected, no rule explained it,
 * and the tuple fallback was silent).
 */
export function untypeableFieldReason(
  value: ExprIR,
  structs: readonly StructIR[],
  keys: ReadonlyMap<string, string>,
  inferField?: (e: ExprIR) => TypeIR,
  isEnum?: (name: string) => boolean,
): string | null {
  const typeable = (e: ExprIR): boolean => synthFieldType(e, [...structs], new Map(keys), inferField, isEnum) !== null
  if (typeable(value)) return null
  const x = value.kind === 'paren' ? value.inner : value
  if (x.kind === 'ternary') {
    for (const branch of [x.then, x.otherwise]) {
      if (isUntypedEmptyArray(branch) || typeable(branch)) continue
      const why = untypeableFieldReason(branch, structs, keys, inferField, isEnum)
      if (why !== null) return `a branch of the conditional is untypeable: ${why}`
    }

    return 'the two branches of the conditional do not share one type the synthesis can name (both must be scalars, arrays of one element type, or objects of one shape; an empty `[]` branch takes the other branch\'s array type, so both cannot be empty)'
  }

  // A field whose type WAS inferred as a declared struct / class (`{ row: maybe() }` with `maybe(): Row | undefined`)
  // is refused on purpose: a synthesized literal's fields are scalars, scalar arrays and nested literals. Say that,
  // and name the type, rather than "could not be inferred".
  const refused = inferField === undefined ? null : namedTypeText(inferField(value))
  if (refused !== null) {
    return `its type is \`${refused}\`, and a field holding a struct / class value (or an array or optional of one) is not supported in a synthesized literal — only scalars, arrays of scalars and nested object literals are`
  }

  // Untypeable ⇒ named, by construction: a field the synthesis rejects that no rule explains still gets a cause, or
  // the bail site would emit the tuple in silence (an unknown read, a call).
  return explainUntypeableField(value) ?? `its type could not be inferred as a scalar, an array of scalars or an object literal (a \`${x.kind}\` expression)`
}

/** `Row`, `Row | undefined`, `Row[]`: the text of a type that names a declared struct / class, or null for any other type. */
function namedTypeText(t: TypeIR): string | null {
  if (t.kind === 'typeRef') return t.name
  if (t.kind === 'array') {
    const el = namedTypeText(t.element)
    return el === null ? null : `${el}[]`
  }
  if (t.kind === 'union') {
    const present = t.branches.filter((b) => b.kind !== 'null' && b.kind !== 'undefined')
    const absent = t.branches.filter((b) => b.kind === 'null' || b.kind === 'undefined')
    const inner = present.length === 1 ? namedTypeText(present[0]!) : null

    return inner === null ? null : [inner, ...absent.map((b) => b.kind)].join(' | ')
  }

  return null
}

/**
 * What the tuple fallback for an untypeable object literal does on `target`, for the literal's `fields`. Kotlin's
 * `(a = …)` is named arguments with no constructor: invalid at any count. On Swift (each case checked with swiftc):
 * a ONE-field `(a: …)` does not compile ("cannot create a single-element tuple with an element label"); a `nil`
 * field does not either ("'nil' requires a contextual type"); any other `(a: …, b: …)` compiles as a labelled tuple,
 * which is not `Codable`.
 */
export function untypeableLiteralConsequence(target: 'Swift' | 'Kotlin', fields: readonly { value: ExprIR }[]): string {
  if (target === 'Kotlin') {
    return 'the emit falls back to a tuple — named arguments with no constructor, which is INVALID Kotlin and fails the Gradle build'
  }
  if (fields.length === 1) {
    return 'the emit falls back to a one-element labelled tuple, which does NOT compile (swiftc: "cannot create a single-element tuple with an element label")'
  }
  const nil = (e: ExprIR): boolean =>
    e.kind === 'paren' ? nil(e.inner) : e.kind === 'literal' && (e.value === null || e.value === undefined)
  if (fields.some((f) => nil(f.value))) {
    return 'the emit falls back to a labelled tuple with a `nil` field, which does NOT compile (swiftc: "\'nil\' requires a contextual type")'
  }

  return 'the emit falls back to a labelled tuple, which COMPILES but is not `Codable` — `PyreonJSON.encode` and a `<WebView data=>` push then silently produce the wrong bytes at runtime'
}

function isScalarKind(t: TypeIR): boolean {
  return t.kind === 'string' || t.kind === 'boolean' || t.kind === 'number'
}

function isScalarArray(t: TypeIR): boolean {
  return t.kind === 'array' && isScalarKind(t.element)
}

/** `T | null` / `T | undefined` over one scalar `T`. */
function isOptionalScalar(t: TypeIR): boolean {
  if (t.kind !== 'union') return false
  const present = t.branches.filter((b) => b.kind !== 'null' && b.kind !== 'undefined')

  return present.length === 1 && present.length < t.branches.length && isScalarKind(present[0]!)
}

function synthArrayElementType(
  elements: ExprIR[],
  structs: StructIR[],
  keys: Map<string, string>,
  inferField?: (e: ExprIR) => TypeIR,
  isEnum?: (name: string) => boolean,
): TypeIR | null {
  if (elements.length === 0) return null
  // Array of object literals → element struct (first-element shape convention;
  // a mixed-shape array is out of scope and would emit divergent structs, so
  // require EVERY element to be an object literal).
  if (elements.every((e) => e.kind === 'object')) {
    const first = elements[0] as Extract<ExprIR, { kind: 'object' }>
    return literalStructType(first, structs, keys, inferField, isEnum)
  }
  // Array of scalar literals → scalar element (require homogeneous kind).
  const firstScalar = scalarLiteralType(elements[0]!)
  if (
    firstScalar !== null &&
    elements.every((e) => {
      const s = scalarLiteralType(e)
      return s !== null && s.kind === firstScalar.kind
    })
  ) {
    return firstScalar
  }

  return null
}

/** Resolves a declared struct's fields by name, so a `typeRef` can be keyed as its SHAPE. */
export type StructResolver = (name: string) => readonly { name: string; type: TypeIR }[] | undefined

/**
 * Deterministic per-field shape token for `synthLiteralStructName`'s dedup key.
 * A `typeRef` (a nested synthesized struct) carries the nested struct NAME —
 * itself derived from the nested shape — so two different nested shapes under
 * the same field name never collide on the lossy key (the collision the
 * scalar-only key had). Recursive over arrays.
 */
export function typeShapeKey(
  t: TypeIR,
  resolve?: StructResolver,
  seen?: ReadonlySet<string>,
): string {
  switch (t.kind) {
    case 'number':
      return t.float === true ? 'number.f' : 'number'
    case 'string':
      return 'string'
    case 'boolean':
      return 'boolean'
    case 'typeRef': {
      // A reference to a struct the file declares IS that struct's shape. The
      // inline-object lift (and every user `type Foo = { … }`) turns an
      // anonymous `{ id: string }` into `ref:Foo`, so without expanding it the
      // SAME shape keyed two ways (`obj{…}` at an annotation site, `ref:Foo`
      // inside the declared parent) and the lookup missed — each site then
      // synthesized its own struct for one shape, and the targets disagreed on
      // which name a value carried. Expansion is guarded against cycles.
      const fields = t.args.length === 0 ? resolve?.(t.name) : undefined
      if (fields !== undefined && !(seen?.has(t.name) ?? false)) {
        return `obj{${structShapeKey(fields, resolve, new Set([...(seen ?? []), t.name]))}}`
      }

      return `ref:${t.name}`
    }
    case 'array':
      return `arr:${typeShapeKey(t.element, resolve, seen)}`
    // Extended for `structShapeKey`, which keys DECLARED structs. A struct
    // whose fields differ only inside a map/set/object/union must still key
    // apart, or the two collapse exactly as Int-vs-Double did.
    case 'set':
      return `set:${typeShapeKey(t.element, resolve, seen)}`
    case 'map':
      return `map:${typeShapeKey(t.key, resolve, seen)}:${typeShapeKey(t.value, resolve, seen)}`
    case 'object':
      return `obj{${structShapeKey(t.fields, resolve, seen)}}`
    case 'union':
      // Sorted so branch ORDER never changes the key.
      return `union<${t.branches.map((b) => typeShapeKey(b, resolve, seen)).sort().join('|')}>`
    case 'function':
      return `(${t.params.map((p) => typeShapeKey(p.type, resolve, seen)).join(',')})=>${typeShapeKey(t.returnType, resolve, seen)}`
    default:
      return t.kind
  }
}

/**
 * True when `expr` is safe to EMIT TWICE without re-running work or changing
 * meaning — a bare identifier, a signal/store READ (a zero-arg call like
 * `nums()` / `useApp()`, which lowers to a free @State / singleton read), or a
 * member/field access on such a base. Anything containing a method CALL WITH
 * ARGS (`filter(...)`, `map(...)`, `slice(...)`) is NOT re-readable — emitting
 * it twice would re-run that work. Used by the seedless-`.reduce(fn)` Swift
 * lowering (`obj.dropFirst().reduce(obj[0], fn)` names `obj` twice).
 */
/**
 * Does this access chain contain an OPTIONAL link (`a?.b` / `a?.[i]`)?
 * Syntactic — no inference dependency (the type layer doesn't yet wrap
 * optional-member results in a union, so a type-based check under-detects).
 * Used by the safe-index emit to route optional-RECEIVER chains: Kotlin
 * composes fully (`?.getOrNull`); Swift's guarded idiom can't (a `Bool?`
 * condition) and falls back to the warned nil-propagating subscript.
 */
export function exprHasOptionalLink(expr: ExprIR): boolean {
  if (expr.kind === 'member') {
    return expr.optional === true || exprHasOptionalLink(expr.object)
  }
  if (expr.kind === 'index') {
    return expr.optional === true || exprHasOptionalLink(expr.object)
  }
  if (expr.kind === 'call') return exprHasOptionalLink(expr.callee)
  if (expr.kind === 'paren') return exprHasOptionalLink(expr.inner)

  return false
}

export function isReReadableExpr(expr: ExprIR): boolean {
  // A scalar literal named twice is free — trivially re-readable.
  if (expr.kind === 'literal') return true
  if (expr.kind === 'identifier') return true
  // zero-arg call = signal / store / hook read — re-reading is free
  if (expr.kind === 'call' && expr.args.length === 0) return isReReadableExpr(expr.callee)
  // member/field access on a re-readable base (`obj.field`, `store.tasks`)
  if (expr.kind === 'member') return isReReadableExpr(expr.object)
  if (expr.kind === 'paren') return isReReadableExpr(expr.inner)

  return false
}

/**
 * True when `name` occurs as a FREE identifier anywhere in `expr`. Mirrors
 * `substituteIdentifier`'s total recursion (every node kind covered) but
 * returns a boolean and never mutates. A nested arrow that re-binds `name` in
 * its params shadows it — occurrences under that arrow are BOUND, not free, so
 * the subtree is skipped. Conservative for the callers that use it (the
 * `Array.from({length}, (el, i) => …)` element-param guard): a false "yes"
 * only defers a lowering to a warning, never mis-emits.
 */
export function exprReferencesIdent(expr: ExprIR, name: string): boolean {
  switch (expr.kind) {
    case 'new-collection':
      if (expr.seed !== undefined) return exprReferencesIdent(expr.seed, name)
      return (
        expr.entries?.some(
          ([k, v]) => exprReferencesIdent(k, name) || exprReferencesIdent(v, name),
        ) ?? false
      )
    case 'literal':
      return false
    case 'identifier':
      return expr.name === name
    case 'call':
      return (
        exprReferencesIdent(expr.callee, name) ||
        expr.args.some((a) => exprReferencesIdent(a, name))
      )
    case 'member':
      return exprReferencesIdent(expr.object, name)
    case 'index':
      return exprReferencesIdent(expr.object, name) || exprReferencesIdent(expr.index, name)
    case 'binary':
    case 'comparison':
    case 'logical':
      return exprReferencesIdent(expr.left, name) || exprReferencesIdent(expr.right, name)
    case 'unary':
    case 'update':
      return exprReferencesIdent(expr.argument, name)
    case 'ternary':
      return (
        exprReferencesIdent(expr.cond, name) ||
        exprReferencesIdent(expr.then, name) ||
        exprReferencesIdent(expr.otherwise, name)
      )
    case 'arrow':
      // Shadow boundary — a nested arrow re-binding `name` makes the inner
      // occurrences BOUND (a different variable), so they don't count.
      if (expr.params.includes(name)) return false
      return exprReferencesIdent(expr.body, name)
    case 'array':
      return expr.elements.some((el) => exprReferencesIdent(el, name))
    case 'template':
      return expr.exprs.some((ex) => exprReferencesIdent(ex, name))
    case 'object':
      return (
        expr.fields.some((f) => exprReferencesIdent(f.value, name)) ||
        (expr.spreads !== undefined && expr.spreads.some((sp) => exprReferencesIdent(sp, name)))
      )
    case 'paren':
      return exprReferencesIdent(expr.inner, name)
    case 'await':
      return exprReferencesIdent(expr.expr, name)
    case 'json-stringify':
    case 'json-parse':
      return exprReferencesIdent(expr.arg, name)
    case 'ext-expr':
      return expr.args.some((a) => exprReferencesIdent(a, name))
    case 'spread':
      return exprReferencesIdent(expr.argument, name)
    case 'jsx-element':
      return (
        expr.attrs.some((a) =>
          a.kind === 'attr'
            ? exprReferencesIdent(a.value, name)
            : a.kind === 'event'
              ? exprReferencesIdent(a.handler, name)
              : false,
        ) || childrenReferenceIdent(expr.children, name)
      )
    case 'jsx-fragment':
      return childrenReferenceIdent(expr.children, name)
  }
}

function childrenReferenceIdent(children: ChildIR[], name: string): boolean {
  // Only expression children carry identifiers; `text` children never do.
  // JSX inside these callbacks is nonsense, but the walker stays total so the
  // helper is reusable.
  for (const c of children) {
    if (c.kind !== 'text' && exprReferencesIdent(c.expr, name)) return true
  }

  return false
}

/**
 * Replace every free occurrence of identifier `name` in `expr` with
 * `replacement`. Returns null (CONSERVATIVE BAIL) when a nested arrow
 * shadows `name` — substituting inside the shadow would change
 * meaning, and distinguishing free-vs-bound occurrences across the
 * shadow boundary isn't worth the complexity for the `.update` shapes
 * real sources write (the param name and inner-callback param names
 * never collide in practice; a collision falls back to the caller's
 * no-lowering path with a warning).
 *
 * JSX subtrees recurse through attr/event/child expression slots —
 * JSX inside an `.update` callback is nonsense, but the walker stays
 * total so future callers can reuse it for other lowerings.
 */
export function substituteIdentifier(
  expr: ExprIR,
  name: string,
  replacement: ExprIR,
): ExprIR | null {
  return substituteMatching(expr, {
    matches: (e) => e.kind === 'identifier' && e.name === name,
    replacement,
    shadow: name,
  })
}

/**
 * What {@link substituteMatching} replaces. `matches` decides a node; `shadow`
 * is the root name a nested arrow parameter would rebind (a bail, as in
 * `substituteIdentifier`). `narrowing` is the optional-narrowing use: `x?.y`
 * with `x` replaced by its unwrapped binding becomes `x.y`, and any arrow with
 * a statement body is a bail. Elsewhere such an arrow is a bail only when its
 * statements mention the name.
 */
export interface Substitution {
  matches: (e: ExprIR) => boolean
  /** What stands for a node that matches, or how to make it from the node. */
  replacement: ExprIR | ((matched: ExprIR) => ExprIR)
  shadow: string
  narrowing?: boolean
  /** An expression that stays as it is, with everything in it. */
  keep?: (e: ExprIR) => boolean
}

/** Total structural replace — the engine behind `substituteIdentifier`. */
export function substituteMatching(expr: ExprIR, subst: Substitution): ExprIR | null {
  const { replacement, shadow: name } = subst
  if (subst.keep?.(expr) === true) return expr
  if (subst.matches(expr)) return typeof replacement === 'function' ? replacement(expr) : replacement
  switch (expr.kind) {
    case 'new-collection': {
      if (expr.seed !== undefined) {
        const seed = substituteMatching(expr.seed, subst)
        if (seed === null) return null // bail-propagation, like every other case
        return { ...expr, seed }
      }
      if (expr.entries !== undefined) {
        const entries: [ExprIR, ExprIR][] = []
        for (const [k, v] of expr.entries) {
          const nk = substituteMatching(k, subst)
          const nv = substituteMatching(v, subst)
          if (nk === null || nv === null) return null
          entries.push([nk, nv])
        }

        return { ...expr, entries }
      }

      return expr
    }
    case 'literal':
      return expr
    case 'identifier':
      return expr
    case 'call': {
      const callee = substituteMatching(expr.callee, subst)
      if (callee === null) return null
      const args: ExprIR[] = []
      for (const a of expr.args) {
        const sub = substituteMatching(a, subst)
        if (sub === null) return null
        args.push(sub)
      }

      return { ...expr, callee, args }
    }
    case 'member': {
      const hit = subst.narrowing === true && expr.optional === true && subst.matches(expr.object)
      const object = substituteMatching(expr.object, subst)
      if (object === null) return null

      return hit ? { ...expr, object, optional: false } : { ...expr, object }
    }
    case 'index': {
      const object = substituteMatching(expr.object, subst)
      if (object === null) return null
      const index = substituteMatching(expr.index, subst)
      if (index === null) return null

      return { ...expr, object, index }
    }
    case 'binary':
    case 'comparison':
    case 'logical': {
      const left = substituteMatching(expr.left, subst)
      if (left === null) return null
      const right = substituteMatching(expr.right, subst)
      if (right === null) return null

      return { ...expr, left, right }
    }
    case 'unary':
    case 'update': {
      const argument = substituteMatching(expr.argument, subst)
      if (argument === null) return null
      return { ...expr, argument }
    }
    case 'ternary': {
      const cond = substituteMatching(expr.cond, subst)
      if (cond === null) return null
      const then = substituteMatching(expr.then, subst)
      if (then === null) return null
      const otherwise = substituteMatching(expr.otherwise, subst)
      if (otherwise === null) return null

      return { ...expr, cond, then, otherwise }
    }
    case 'arrow': {
      // Shadow boundary — a nested arrow re-binding `name` makes the
      // inner occurrences BOUND, not free. Conservative bail (see doc).
      if (expr.params.includes(name)) return null
      // Statements are not rewritten: a body that may need it is a bail, never a silent miss.
      if (expr.stmts !== undefined && expr.stmts.length > 0 && (subst.narrowing === true || mentions(expr.stmts, name))) return null
      const body = substituteMatching(expr.body, subst)
      if (body === null) return null

      return { ...expr, body }
    }
    case 'array': {
      const elements: ExprIR[] = []
      for (const el of expr.elements) {
        const sub = substituteMatching(el, subst)
        if (sub === null) return null
        elements.push(sub)
      }

      return { ...expr, elements }
    }
    case 'template': {
      // Template literal — substitute into each interpolated expression;
      // the literal quasi segments carry no identifiers.
      const exprs: ExprIR[] = []
      for (const ex of expr.exprs) {
        const sub = substituteMatching(ex, subst)
        if (sub === null) return null
        exprs.push(sub)
      }

      return { ...expr, exprs }
    }
    case 'object': {
      const fields: { name: string; value: ExprIR }[] = []
      for (const f of expr.fields) {
        const value = substituteMatching(f.value, subst)
        if (value === null) return null
        fields.push({ name: f.name, value })
      }
      let spreads: ExprIR[] | undefined
      if (expr.spreads !== undefined) {
        spreads = []
        for (const sp of expr.spreads) {
          const sub = substituteMatching(sp, subst)
          if (sub === null) return null
          spreads.push(sub)
        }
      }

      return spreads !== undefined
        ? { ...expr, fields, spreads }
        : { ...expr, fields }
    }
    case 'paren': {
      const inner = substituteMatching(expr.inner, subst)
      if (inner === null) return null
      return { ...expr, inner }
    }
    case 'json-stringify':
    case 'json-parse': {
      const arg = substituteMatching(expr.arg, subst)
      if (arg === null) return null
      return { ...expr, arg }
    }
    case 'await': {
      // M4.5: `await X` — substitute inside the awaited expr (single-wrapper,
      // like `paren`, but the child slot is `.expr`).
      const inner = substituteMatching(expr.expr, subst)
      if (inner === null) return null
      return { ...expr, expr: inner }
    }
    case 'ext-expr': {
      const args: ExprIR[] = []
      for (const a of expr.args) {
        const next = substituteMatching(a, subst)
        if (next === null) return null
        args.push(next)
      }

      return { ...expr, args }
    }
    case 'spread': {
      const argument = substituteMatching(expr.argument, subst)
      if (argument === null) return null
      return { ...expr, argument }
    }
    case 'jsx-element': {
      const attrs: AttrIR[] = []
      for (const a of expr.attrs) {
        if (a.kind === 'attr') {
          const value = substituteMatching(a.value, subst)
          if (value === null) return null
          attrs.push({ ...a, value })
        } else if (a.kind === 'event') {
          const handler = substituteMatching(a.handler, subst)
          if (handler === null) return null
          attrs.push({ ...a, handler })
        } else {
          attrs.push(a)
        }
      }
      const children = substituteInChildren(expr.children, subst)
      if (children === null) return null

      return { ...expr, attrs, children }
    }
    case 'jsx-fragment': {
      const children = substituteInChildren(expr.children, subst)
      if (children === null) return null
      return { ...expr, children }
    }
  }
}

/**
 * Lower a route `loader: (ctx) => …ctx.params.X…` body's param reads to a
 * native dict read on a synthetic `ROUTE_PARAMS` binding. `ctx.params.id` and
 * `ctx.params["id"]` both become an index of it, which the emitters render as
 * `__pyreonParams["id"]` — and the route-dispatch branch
 * already binds `ROUTE_PARAMS` from `matchPath(…, "/x/:id")` in scope.
 *
 * Returns the rewritten expr plus two flags: `usesParams` (the body read at
 * least one `ctx.params.*`, so the emit must bind the params even if the
 * component prop doesn't) and `residualCtx` (the body referenced `ctx` in some
 * OTHER way — `ctx.request`, a bare `ctx`, etc. — which v1 does NOT support;
 * the caller drops the loader + warns rather than emit an unbound `ctx`).
 *
 * Mirrors `substituteIdentifier`'s total recursion so every node kind is
 * covered; only `member`/`index` whose object is `ctx.params` are special.
 */
export interface LowerParamsResult {
  expr: ExprIR
  usesParams: boolean
  residualCtx: boolean
}

export function lowerRouteParams(expr: ExprIR, ctxName: string): LowerParamsResult {
  const flags = { usesParams: false, residualCtx: false }
  const out = walkLowerParams(expr, ctxName, flags)
  return { expr: out, usesParams: flags.usesParams, residualCtx: flags.residualCtx }
}

// `(__pyreonParams[<key>] ?? "")` — a native dict read defaulted to "" so it matches
// the web `string` type of `ctx.params.x` (a bare dict read is `String?`
// on both targets, which mismatches non-optional consumers). The `??`
// lowers to Swift `??` and Kotlin Elvis `?:`.
function paramRead(key: ExprIR): ExprIR {
  return {
    kind: 'logical',
    op: '??',
    left: { kind: 'index', object: madeIdentifier(ROUTE_PARAMS), index: key },
    right: { kind: 'literal', value: '' },
  }
}

// True when `e` is the `ctx.params` member access (the read root we rewrite).
function isCtxParams(e: ExprIR, ctxName: string): boolean {
  return (
    e.kind === 'member' &&
    e.property === 'params' &&
    e.object.kind === 'identifier' &&
    e.object.name === ctxName
  )
}

function walkLowerParams(
  expr: ExprIR,
  ctxName: string,
  flags: { usesParams: boolean; residualCtx: boolean },
): ExprIR {
  const rec = (e: ExprIR): ExprIR => walkLowerParams(e, ctxName, flags)
  switch (expr.kind) {
    case 'new-collection':
      if (expr.seed !== undefined) return { ...expr, seed: rec(expr.seed) }
      if (expr.entries !== undefined) {
        return {
          ...expr,
          entries: expr.entries.map(([k, v]): [ExprIR, ExprIR] => [rec(k), rec(v)]),
        }
      }

      return expr
    case 'literal':
      return expr
    case 'identifier':
      // A bare `ctx` (not part of a `ctx.params` access) is unsupported.
      if (expr.name === ctxName) flags.residualCtx = true
      return expr
    case 'member': {
      // `ctx.params.id` → `(params["id"] ?? "")`.
      if (isCtxParams(expr.object, ctxName)) {
        flags.usesParams = true
        return paramRead({ kind: 'literal', value: expr.property })
      }

      return { ...expr, object: rec(expr.object) }
    }
    case 'index': {
      // `ctx.params["id"]` → `(params["id"] ?? "")`.
      if (isCtxParams(expr.object, ctxName)) {
        flags.usesParams = true
        return paramRead(rec(expr.index))
      }

      return { ...expr, object: rec(expr.object), index: rec(expr.index) }
    }
    case 'call':
      return { ...expr, callee: rec(expr.callee), args: expr.args.map(rec) }
    case 'binary':
    case 'comparison':
    case 'logical':
      return { ...expr, left: rec(expr.left), right: rec(expr.right) }
    case 'unary':
    case 'update':
      return { ...expr, argument: rec(expr.argument) }
    case 'ternary':
      return { ...expr, cond: rec(expr.cond), then: rec(expr.then), otherwise: rec(expr.otherwise) }
    case 'arrow':
      return { ...expr, body: rec(expr.body) }
    case 'array':
      return { ...expr, elements: expr.elements.map(rec) }
    case 'template':
      return { ...expr, exprs: expr.exprs.map(rec) }
    case 'object': {
      const fields = expr.fields.map((f) => ({ name: f.name, value: rec(f.value) }))
      return expr.spreads !== undefined
        ? { ...expr, fields, spreads: expr.spreads.map(rec) }
        : { ...expr, fields }
    }
    case 'paren':
      return { ...expr, inner: rec(expr.inner) }
    case 'await':
      return { ...expr, expr: rec(expr.expr) }
    case 'json-stringify':
    case 'json-parse':
      return { ...expr, arg: rec(expr.arg) }
    case 'ext-expr':
      return { ...expr, args: expr.args.map(rec) }
    case 'spread':
      return { ...expr, argument: rec(expr.argument) }
    case 'jsx-element':
    case 'jsx-fragment':
      // A loader body is not JSX; leave these untouched (total-walker safety).
      return expr
  }
}

function substituteInChildren(children: ChildIR[], subst: Substitution): ChildIR[] | null {
  const out: ChildIR[] = []
  for (const c of children) {
    if (c.kind === 'text') {
      out.push(c)
      continue
    }
    const next = substituteMatching(c.expr, subst)
    if (next === null) return null
    out.push({ ...c, expr: next })
  }

  return out
}

/**
 * Classify a styling attr's DYNAMIC value (called only after the static
 * path — literal / resolvable const via readStaticAttr — came up empty).
 * Styling tokens (`gap`/`pad`/`background`/`radius`) resolve at COMPILE
 * time, so the only faithful dynamic form is a TERNARY OF TWO LITERALS
 * (`gap={dense() ? "sm" : "lg"}` — the binary-state idiom): both
 * branches compile-resolve and the condition emits natively. Anything
 * else is `dynamic` — the caller warns loudly (pre-fix the whole
 * modifier was SILENTLY dropped).
 */
export function classifyDynamicStylingAttr(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  name: string,
):
  | { kind: 'none' }
  | { kind: 'ternary'; cond: ExprIR; a: string | number; b: string | number }
  | { kind: 'dynamic' } {
  for (const a of e.attrs) {
    if (a.kind === 'attr' && a.name === name) {
      const v = a.value
      if (v.kind === 'literal') return { kind: 'none' }
      if (
        v.kind === 'ternary' &&
        v.then.kind === 'literal' &&
        v.otherwise.kind === 'literal' &&
        (typeof v.then.value === 'string' || typeof v.then.value === 'number') &&
        (typeof v.otherwise.value === 'string' || typeof v.otherwise.value === 'number')
      ) {
        return { kind: 'ternary', cond: v.cond, a: v.then.value, b: v.otherwise.value }
      }

      return { kind: 'dynamic' }
    }
  }

  return { kind: 'none' }
}

/**
 * Structural key identifying an object shape, used by BOTH emitters to resolve
 * an object type / object literal to a DECLARED struct of the same shape (so a
 * prop typed `{ id, text, done }` and a literal constructing it agree on one
 * nominal type — the user's own `Todo` rather than a synthesized twin).
 *
 * The key includes each field's TYPE, not just its name. Keying on names alone
 * collapses two declared types that share field names and differ in field
 * types, and the FIRST one registered wins for both:
 *
 *     type Px  = { x: Double; y: Double }
 *     type Idx = { x: number; y: number }
 *     const i: Idx = { x: 1, y: 2 }        // emitted `Px(x: 1, y: 2)`
 *
 * The declared annotation was ignored and the wrong struct constructed —
 * silently where the field types happen to coerce, and as a hard
 * `cannot convert value of type 'Double' to expected argument type 'Int'`
 * where they do not. A geometry library cannot avoid this: a point, an anchor,
 * an offset and a tick position are all `{ x, y }`.
 *
 * The serialization is BACKEND-NEUTRAL (built from the IR, not from
 * `swiftType`/`kotlinType`) so the two emitters can never disagree about which
 * declared struct a shape resolves to.
 */
export function structShapeKey(

  fields: readonly { name: string; type: TypeIR }[],
  resolve?: StructResolver,
  seen?: ReadonlySet<string>,
): string {
  return fields
    .map((f) => `${f.name}:${typeShapeKey(f.type, resolve, seen)}`)
    .sort()
    .join(',')
}

/**
 * Typed shape key for an object LITERAL, derived from its own values.
 *
 * The literal site knows field names and value EXPRESSIONS, not declared
 * types — so it cannot use `structShapeKey` directly, and keying on names
 * alone silently picks the first declared struct of that shape (see
 * `structShapeKey`). Reading the literal's own scalar values recovers enough
 * to disambiguate the case that matters: `{ x: 1.5, y: 2.5 }` keys as two
 * doubles and resolves to `Px`, `{ x: 1, y: 2 }` keys as two ints and
 * resolves to `Idx`.
 *
 * Returns `null` when ANY field's type is not locally decidable (a call, an
 * identifier, a member read). Callers fall back to the name-only lookup, so
 * this can only ever ADD a correct match — never remove one that works today.
 */
export function literalShapeKey(fields: readonly { name: string; value: ExprIR }[]): string | null {
  const parts: string[] = []
  for (const f of fields) {
    const v = f.value
    if (v.kind !== 'literal') return null
    if (typeof v.value === 'number') {
      // `float` on the IR node wins when present — a `0.0` written by the
      // author is a Double even though its VALUE is integral.
      const isFloat = v.float === true || !Number.isInteger(v.value)
      parts.push(`${f.name}:${isFloat ? 'number.f' : 'number'}`)
    } else if (typeof v.value === 'string') parts.push(`${f.name}:string`)
    else if (typeof v.value === 'boolean') parts.push(`${f.name}:boolean`)
    else return null
  }

  return parts.sort().join(',')
}

/**
 * What key a `<For>` should use when the source gave no `by` callback.
 *
 * `<For each={items}>` with no `by` defaulted to SwiftUI `id: \.id` /
 * Compose `key = { it.id }` — correct for a record list and an UNCOMPILABLE
 * SILENT mis-emit for anything else: `value of type 'String' has no member
 * 'id'` (swiftc) / `unresolved reference 'id'` (kotlinc) for a `string[]` or
 * `number[]`, and the same for a struct that simply has no `id` field.
 *
 * This is the SAME defect PR #1984 fixed one guard later — there for an
 * identity `by={(x) => x}` callback, whose own comment calls it "an
 * uncompilable SILENT mis-emit". The no-`by` spelling was left behind, so the
 * fix stayed folklore about one shape instead of becoming the rule about the
 * class. `by` is optional in the JSX types, so omitting it is the FIRST thing
 * someone writes.
 *
 * Verdicts, and why `unknown` stays silent: a warning is only emitted when the
 * element type PROVES there is no `id` to key on. An element the inferer cannot
 * resolve keeps the historical `.id` fallback with no warning — a record list
 * whose type is merely invisible here is the common correct case, and warning
 * on it would train people to ignore the warning that matters.
 */
export type ForKeyVerdict =
  /** A primitive element — key on the value itself (`\.self` / `it`). */
  | { kind: 'self' }
  /** The element provably carries an `id` field — the historical default is right. */
  | { kind: 'id' }
  /** Not resolvable here — keep `.id`, say nothing. */
  | { kind: 'unknown' }
  /** Provably has NO `id` — the caller warns, naming `what`. */
  | { kind: 'no-id'; what: string }

export function resolveForElementKey(
  elem: TypeIR | undefined,
  structs: ReadonlyMap<string, ReadonlyMap<string, TypeIR>>,
): ForKeyVerdict {
  if (elem === undefined) return { kind: 'unknown' }
  switch (elem.kind) {
    case 'string':
    case 'number':
    case 'boolean':
      // Hashable on both targets — key on the element itself.
      return { kind: 'self' }
    case 'object':
      return elem.fields.some((f) => f.name === 'id')
        ? { kind: 'id' }
        : {
            kind: 'no-id',
            what: `an object with fields (${elem.fields.map((f) => f.name).join(', ') || 'none'})`,
          }
    case 'typeRef': {
      const fields = structs.get(elem.name)
      // An UNKNOWN name is not a proof of absence — PMTC does not follow
      // imports, so a type declared elsewhere lands here with no fields.
      if (fields === undefined) return { kind: 'unknown' }
      return fields.has('id') ? { kind: 'id' } : { kind: 'no-id', what: `\`${elem.name}\`, which has no \`id\` field` }
    }
    default:
      return { kind: isAny(elem) ? 'self' : 'unknown' }
  }
}

/** The shared text for both targets, so the two can never drift apart. */
export function forMissingByWarning(what: string, target: 'swift' | 'kotlin'): string {
  const emitted = target === 'swift' ? 'id: \\.id' : 'key = { it.id }'
  return (
    `<For each={…}> without a \`by\` key: the element is ${what}, so the default ` +
    `\`${emitted}\` does not compile on ${target === 'swift' ? 'iOS' : 'Android'}. ` +
    `Add \`by={(x) => x}\` to key on the element itself, or \`by={(x) => x.someField}\` ` +
    `to key on a field.`
  )
}

/**
 * Name a PROVABLY non-Bool operand of a `&&` / `||`, or `undefined` when both
 * sides are boolean-or-unresolvable. See `nonBooleanLogicalWarning` for why
 * this warns rather than desugars, and why `unknown` must stay silent.
 *
 * A bare `null` / `undefined` operand stays silent. An OPTIONAL operand
 * (`string | undefined`, `boolean | null`) is named: neither target's `&&` /
 * `||` takes one, in value position or in a condition (`if (b && v)` emitted
 * `if b && v`, which does not compile), and it reached the verbatim emit with
 * no warning. The optional machinery lowers a BARE optional condition
 * (`if (v)`), never one inside a `&&` / `||` that reaches this path.
 */
export function classifyNonBooleanLogicalOperand(t: TypeIR): { name: string } | undefined {
  switch (t.kind) {
    case 'string':
      return { name: 'string' }
    case 'number':
      return { name: 'number' }
    case 'array':
      return { name: 'array' }
    case 'map':
      return { name: 'map' }
    case 'set':
      return { name: 'set' }
    case 'object':
      return { name: 'object' }
    case 'typeRef':
      // A named struct / data class. `Promise` is excluded — an awaited value
      // is not a truthiness test anyone writes here.
      return t.name === 'Promise' ? undefined : { name: t.name }
    case 'union': {
      // An optional (`T | undefined`, `boolean | null`) or a union of kinds: neither target's `&&` / `||` takes one
      // (Swift "optional type cannot be used as a boolean", Kotlin "condition type mismatch"), in value position or
      // in a condition, so it is named. A union the inferer could not resolve a branch of stays silent.
      if (t.branches.some((b) => b.kind === 'unknown')) return undefined
      return { name: t.branches.map(typeNameForLogical).join(' | ') }
    }
    default:
      // boolean, function, null, undefined, unknown — silent.
      return undefined
  }
}

/** A union branch's name in the non-boolean `&&` / `||` warning. */
function typeNameForLogical(t: TypeIR): string {
  if (t.kind === 'typeRef') return t.name
  if (t.kind === 'union') return t.branches.map(typeNameForLogical).join(' | ')

  return t.kind
}

/**
 * Does this expression contain a JSX node ANYWHERE inside it?
 *
 * Written as a TOTAL walk (mirroring `exprReferencesIdent`'s discipline) rather
 * than the shallow `*ProducesView` predicates, whose whole job is the opposite
 * question: "is the RESULT of this expression a view?".
 *
 * The gap between the two is where `{items.map((i) => <Text>{i}</Text>)}` fell.
 * A `call` is not view-producing, so both emitters routed it to the
 * stringification arm and emitted Swift `Text(verbatim: "\\(items.map({ … }))")`
 * / Kotlin `Text(text = "${items.map { … }}")` — the JSX children built and then
 * INTERPOLATED INTO A STRING, on both targets, with zero warnings. `<For>` is
 * the spelling that works, and nothing said so.
 *
 * Deliberately conservative in ONE direction only: it answers "is there JSX in
 * here", which is a sound trigger for a warning because a stringified
 * expression that builds views is never what the author meant.
 */
export function exprContainsJsx(e: ExprIR): boolean {
  switch (e.kind) {
    case 'jsx-element':
    case 'jsx-fragment':
      return true
    case 'paren':
      return exprContainsJsx(e.inner)
    case 'call':
      return exprContainsJsx(e.callee) || e.args.some(exprContainsJsx)
    case 'arrow':
      return (
        (e.body !== undefined && exprContainsJsx(e.body)) ||
        (e.stmts ?? []).some(stmtContainsJsx)
      )
    case 'member':
      return exprContainsJsx(e.object)
    case 'index':
      return exprContainsJsx(e.object) || exprContainsJsx(e.index)
    case 'logical':
      return exprContainsJsx(e.left) || exprContainsJsx(e.right)
    case 'binary':
    case 'comparison':
      return exprContainsJsx(e.left) || exprContainsJsx(e.right)
    case 'ternary':
      return exprContainsJsx(e.cond) || exprContainsJsx(e.then) || exprContainsJsx(e.otherwise)
    case 'unary':
      return exprContainsJsx(e.argument)
    case 'await':
      return exprContainsJsx(e.expr)
    case 'array':
      return e.elements.some(exprContainsJsx)
    case 'object':
      return (
        e.fields.some((f) => exprContainsJsx(f.value)) ||
        (e.spreads ?? []).some(exprContainsJsx)
      )
    case 'spread':
      return exprContainsJsx(e.argument)
    case 'template':
      return e.exprs.some(exprContainsJsx)
    default:
      // literal / identifier / update / json-stringify /
      // new-collection —
      // none can carry JSX in the shapes PMTC parses.
      return false
  }
}

function stmtContainsJsx(s: { kind: string; expr?: ExprIR }): boolean {
  return s.expr !== undefined && exprContainsJsx(s.expr)
}

/**
 * `<For>` is the only list spelling that lowers. Shared so the two targets can
 * never drift on the remedy they name.
 */
export function jsxInStringifiedChildWarning(target: 'swift' | 'kotlin'): string {
  const emitted = target === 'swift' ? 'Text(verbatim: "\\(…)")' : 'Text(text = "${…}")'
  return (
    `A JSX-producing expression used as a child does NOT lower to a list on iOS or Android — ` +
    `it is interpolated into a string (\`${emitted}\`), so the elements are rendered as their ` +
    `debug description instead of as views. \`{items.map((x) => <Row … />)}\` is the shape that ` +
    `hits this; use \`<For each={items} by={(x) => x.id}>{(x) => <Row … />}</For>\`, which lowers ` +
    `to SwiftUI \`ForEach\` / Compose \`items()\`.`
  )
}

/**
 * `T | null` / `T | undefined` — the shape both emitters lower to a Swift
 * Optional or a Kotlin nullable. Flat by construction (the parser does not
 * nest unions), so a single `some` is the whole test.
 */
export function isNullableType(t: TypeIR | undefined): boolean {
  return t?.kind === 'union' && t.branches.some((b) => b.kind === 'null' || b.kind === 'undefined')
}

/**
 * Spreading an OPTIONAL object emits code neither toolchain accepts, and until
 * this warning existed it did so in SILENCE on both targets:
 *
 *   swift   func f(_ o: Opts?) -> Opts { { var c = o; c.a = "x"; return c }() }
 *   kotlin  fun f(o: Opts?): Opts = o.copy(a = "x")
 *
 * `c` is `Opts?`, so the member assignment and the return type both fail;
 * `.copy` on a nullable receiver is rejected outright. TypeScript is perfectly
 * happy with the source — `{ ...undefined }` is legal and contributes nothing —
 * so the FIRST signal was a swiftc/kotlinc gate, whose error text points at
 * generated Swift rather than at the line that produced it. One such spread in
 * `candlestick-chart.ts` cost 35 compile failures across every chart suite.
 *
 * There is no honest lowering to fall back to: JS's semantics say the spread
 * contributes nothing when the source is nullish, but the emitted struct still
 * needs every field, and the defaults for the ones the literal does not name
 * are not knowable here. So this NAMES the problem and the emit is unchanged —
 * a diagnostic, not a behaviour change.
 */
export function optionalSpreadWarning(name: string): string {
  return (
    `Spreading \`${name}\`, which is optional, has no native lowering: the emit assigns through a Swift Optional / calls \`.copy\` on a Kotlin nullable, and neither compiles. ` +
    `Build the object field by field instead (\`field: ${name}?.field ?? <fallback>\`), or narrow \`${name}\` to non-optional before the spread.`
  )
}

/**
 * A numeric literal, or a negated one. PMTC parses `-2` as a unary minus over
 * `2`, so a reader that asks only `kind === 'literal'` treats every negative
 * constant as a runtime expression and emits a conversion around it.
 */
export function isNumericLiteralOrNegation(x: ExprIR): boolean {
  if (x.kind === 'literal') return typeof x.value === 'number' || typeof x.value === 'string'
  return (
    x.kind === 'unary' &&
    (x.op === '-' || x.op === '+') &&
    x.argument.kind === 'literal' &&
    typeof x.argument.value === 'number'
  )
}

/** The current emit's per-file name suffix (empty without a filename) — see `withSynthStructSuffix`. */
export function synthStructSuffix(): string {
  return _synthStructSuffix
}

const UNTYPEABLE_LITERAL_WARNING = /^object literal \{ ([^,}]+?)(?:,[^}]*)? \}: no struct could be synthesized/

/** Whether `warning` is the emitters' untypeable-object-literal warning (`warnUntypeableObjectLiteral`). */
export function isUntypeableLiteralWarning(warning: string): boolean {
  return UNTYPEABLE_LITERAL_WARNING.test(warning)
}

/**
 * Whether an "object literal { a, b }: no struct could be synthesized" warning describes code that is in the FINAL
 * emit. Every untypeable literal the emitters reach is named (`untypeableFieldReason` always has a cause), but an
 * emitter also renders literals whose text a plugin then discards (a declined `useSortable({ items, by })` config
 * the plugin re-emits its own way): a warning there blames code no build sees. So the warning is kept only when the
 * literal's tuple — `(a: …` on Swift, `(a = …` on Kotlin, an opening paren that is not a call — survived. Any other
 * warning is kept.
 *
 * The warning names the SOURCE field; the tuple carries the target's LABEL for it, so the search is for the label
 * the tuple fallback writes: `swiftIdent` on Swift (`'my-row'` → `myRow`, `where` → `` `where` ``), the source name
 * as written on Kotlin. Searching the source name on Swift dropped the warning for every non-identifier key.
 */
export function untypeableLiteralSurvives(warning: string, code: string, target: string): boolean {
  const m = UNTYPEABLE_LITERAL_WARNING.exec(warning)
  if (m === null) return true
  const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const label = untypeableTupleLabel(m[1]!, target)
  // A keyword label is backticked, or `name_` inside an `@Observable` scope (`swiftIdent`): either spelling counts.
  const labels = label.startsWith('`') ? [label, `${label.slice(1, -1)}_`] : [label]

  return new RegExp(`(?<![\\w)\\]?!>.])\\((?:${labels.map(escape).join('|')}) ?[:=] `).test(code)
}

/** The label the tuple fallback writes for a field `name` on `target` (see the emitters' `warnUntypeableObjectLiteral` call sites). */
export function untypeableTupleLabel(name: string, target: string): string {
  return target === 'swift' ? swiftIdent(name) : name
}

/**
 * Whether evaluating `e` can have an effect another field's value could observe: a call, a write, `new`, an `await`
 * (it suspends, and other code runs) or a plugin expression (it lowers to a call). Conservative: a closure is a value
 * and is free; everything else is free only when nothing inside it is one of these.
 */
export function mayHaveEffect(e: ExprIR): boolean {
  let found = false
  const visit = (n: unknown): void => {
    if (found || n === null || typeof n !== 'object') return
    if (Array.isArray(n)) {
      for (const c of n) visit(c)
      return
    }
    const kind = (n as { kind?: unknown }).kind
    if (kind === 'arrow') return // a closure is a value; its body does not run here
    if (
      kind === 'call' ||
      kind === 'new-collection' ||
      kind === 'assign' ||
      kind === 'postfix' ||
      kind === 'update' ||
      kind === 'await' ||
      kind === 'ext-expr'
    ) {
      found = true
      return
    }
    for (const v of Object.values(n)) visit(v)
  }
  visit(e)

  return found
}

/**
 * Whether passing `ordered` (a struct initializer's declaration order) instead of `source` (the literal's order)
 * would change the order two effectful field values run in: JavaScript evaluates an object literal in source order,
 * and both targets evaluate arguments in the order written.
 */
export function reorderChangesEffects(
  source: readonly { name: string; value: ExprIR }[],
  ordered: readonly { name: string; value: ExprIR }[],
): boolean {
  const effectful = (xs: readonly { name: string; value: ExprIR }[]): string[] =>
    xs.filter((f) => mayHaveEffect(f.value)).map((f) => f.name)
  const a = effectful(source)

  return a.length > 1 && a.join('\u0000') !== effectful(ordered).join('\u0000')
}

/** Whether `e` is an object or a list written out: what stands in it takes its type from the place of the whole. */
export function isLiteralOfParts(e: ExprIR): boolean {
  if (e.kind === 'paren') return isLiteralOfParts(e.inner)

  return e.kind === 'object' || e.kind === 'array'
}

/** `base`, or the first of `base2`, `base3`, … that is not taken. */
export function nextFreeName(base: string, isTaken: (name: string) => boolean): string {
  let name = base
  for (let n = 2; isTaken(name); n++) name = `${base}${n}`

  return name
}
