// The `safeParse` expression every schema-lowering plugin shares: `<schema>.safeParse(x)` →
// `PyreonZodSchema_<name>.safeParseResult(<x-as-dictionary>)`. It lives with the schema model (not in
// `@pyreon/validate`'s plugin) because `@pyreon/validation`'s adapters lower the same `{ success, data }` result,
// and a plugin depends on the model's package, never the reverse.

import {
  kotlinStr,
  swiftStr,
  type EmitContext,
  type ExprEmitter,
  type ExprIR,
  type ExtExprIR,
  type TypeIR,
} from '@pyreon/native-compiler/plugin-api'

/**
 * Does a value of type `t` need converting before a schema can read it?
 *
 * An emitted schema's `parse` reads plain values — a dictionary for an object, native scalars for fields. A
 * scalar already is one; a struct, an inline object, or a collection that holds either is a typed value, and is
 * routed through the runtime's `pyreonSchemaValue` (Codable / @Serializable → plain JSON values). An `unknown`
 * type is NOT converted: the conversion only compiles for an encodable value, and guessing would turn code that
 * compiles into code that does not.
 */
export function schemaInputNeedsConversion(t: TypeIR): boolean {
  switch (t.kind) {
    case 'typeRef':
    case 'object':
      return true
    case 'array':
    case 'set':
      return schemaInputNeedsConversion(t.element)
    case 'map':
      return schemaInputNeedsConversion(t.value)
    case 'union':
      return t.branches.some(schemaInputNeedsConversion)
    default:
      return false
  }
}

type ObjectExpr = Extract<ExprIR, { kind: 'object' }>

const isLiteralObject = (e: ExprIR): e is ObjectExpr => e.kind === 'object' && (!e.spreads || e.spreads.length === 0)

/** A part of an object literal with spreads: a spread's value, or a run of the literal's own fields. */
type SpreadPart =
  | { readonly spread: ExprIR; /** The keys a field written after this spread replaces. */ readonly overridden: ReadonlySet<string> }
  | { readonly fields: ObjectExpr }

/**
 * An object literal with spreads, as its parts in SOURCE order (`{ a: 1, ...p, b: 2, ...q }` → `{ a }`, `p`, `{ b }`,
 * `q`): merged at run time in that order, a later key replacing an earlier one, as a JS spread does. Each part keeps
 * its own nil rule: a spread's are read from ITS type, a field's from its own value (an override `f: undefined` is
 * `undefined`, whatever the spread's type says `f` is), so no part's rule is read from another part's type.
 */
function spreadParts(e: ObjectExpr): SpreadPart[] {
  const spreads = e.spreads ?? []
  const after = (f: ObjectExpr['fields'][number]): number => f.afterSpreads ?? spreads.length
  const parts: SpreadPart[] = []
  for (let i = 0; i <= spreads.length; i++) {
    const fields = e.fields.filter((f) => after(f) === i)
    if (fields.length > 0) parts.push({ fields: { kind: 'object', fields } })
    if (i < spreads.length) parts.push({ spread: spreads[i]!, overridden: new Set(e.fields.filter((f) => after(f) > i).map((f) => f.name)) })
  }

  return parts
}

/** Warn that a spread's value has a type the compiler does not know: the nils it holds cannot be settled. */
function warnUnknownSpread(path: string, site: Site, ctx: EmitContext): void {
  ctx.warn(
    `\`${site.schema}.parse({ … })\`: a spread${path ? ` in \`${path}\`` : ''} has a type the native compiler does not know, so whether each nil it holds is an absent key (\`undefined\`) or a \`null\` cannot be settled at build time: on iOS and Android a nil in it is read as a \`null\`, where the web passes an absent key for \`undefined\`. Give the spread value a declared type.`,
  )
}

/**
 * What the TypeScript type of a value says its nil is: `absent` (`T | undefined`, `f?: T`), `null` (`T | null`), or
 * `either` (both: its nil may be `null` or `undefined` on the web, and natively it cannot say which). Undefined for a
 * type with no nil.
 */
type NilRule = 'absent' | 'null' | 'either'

function nilRule(t: TypeIR): NilRule | undefined {
  if (t.kind !== 'union') return undefined
  const absent = t.branches.some((b) => b.kind === 'undefined')
  const nul = t.branches.some((b) => b.kind === 'null')
  if (absent && nul) return 'either'

  return absent ? 'absent' : nul ? 'null' : undefined
}

/** `t` without its `null` / `undefined` branches. */
function valueTypeOf(t: TypeIR): TypeIR {
  if (t.kind !== 'union') return t
  const values = t.branches.filter((b) => b.kind !== 'null' && b.kind !== 'undefined')

  return values.length === 1 ? values[0]! : { kind: 'union', branches: values }
}

/**
 * One parse call: the schema's name, and which dotted field paths (`box.f`, `byId.*.f` for a `Record`'s values; a
 * list's elements add no segment) a nil can change the verdict of. `sensitive`: a nil typed both optional and nullable
 * matters only where the schema parses an absent key and a `null` differently (`.optional()`, `.nullable()`, a
 * `.default()`); `field`: a nil of unknown type matters wherever the schema has the field. The recognizer computes the
 * paths from the schema (`schemaPaths`); when it could not, every path counts.
 */
interface Site {
  readonly schema: string
  readonly sensitive: (path: string) => boolean
  readonly field: (path: string) => boolean
}

function siteOf(e: ExtExprIR): Site {
  // A record's values are `*` in a schema path; a literal names the key there (`byId.a.f`), a typed value `*`. A typed
  // `Record`'s values are `*` in the value's path, and the schema may read them as an object's named fields (`m.tag`).
  const matches = (pattern: readonly string[], at: readonly string[]): boolean =>
    pattern.length === at.length && pattern.every((seg, i) => seg === '*' || at[i] === '*' || seg === at[i])
  const matcher = (paths: unknown): ((path: string) => boolean) => {
    if (!Array.isArray(paths)) return () => true
    const list = paths.filter((p): p is string => typeof p === 'string').map((p) => p.split('.'))
    return (path) => list.some((p) => matches(p, path.split('.')))
  }

  return { schema: schemaNameOf(e), sensitive: matcher(e.payload.nilSensitive), field: matcher(e.payload.schemaFields) }
}

const join = (path: string, name: string): string => (path ? `${path}.${name}` : name)

/** The per-property nil rules of a typed value (see `PyreonSchemaNils`), and the properties whose type is both. */
interface NilSpec {
  readonly absent: string[]
  readonly nulls: string[]
  readonly nested: [string, NilSpec][]
  /** The rules of every value of a `Record`. */
  readonly each?: NilSpec | undefined
  /**
   * A `Record` whose value type admits a nil: what a nil VALUE is. A map value is never a missing property: the web
   * keeps `{ a: undefined }` apart from `{}` and from `{ a: null }`, and its readers differ (an object field reads
   * `undefined` as an absent key, a `z.record` rejects it). Both converters write a map and a struct alike (Kotlin's
   * reader makes every null member a typed nil, Swift's encoder a nil map value `NSNull`), so the rule is applied
   * after: `null` (`Record<string, T | null>`) a JSON `null`, `absent` (`T | undefined`) the runtime's
   * `PyreonUndefined` (which every reader treats as the web treats `undefined`), `either` (`T | null | undefined`) a
   * typed nil, read as a property typed both is (warned at the parse site), on both targets.
   */
  readonly nilValues?: NilRule | undefined
  /** Dotted paths of the properties typed both optional and nullable (warned at the parse site). */
  readonly either: string[]
}

const resolves = (spec: NilSpec): boolean =>
  spec.absent.length + spec.nulls.length + spec.nested.length > 0 || spec.each !== undefined || spec.nilValues !== undefined

const hasRules = (spec: NilSpec | undefined): spec is NilSpec => spec !== undefined && resolves(spec)

/**
 * The nil rules of a typed value of type `t`, read from its struct's property types (through nested structs, lists
 * of structs and `Record`s of them, at any depth). Undefined when there is nothing to resolve.
 */
function nilSpec(t: TypeIR, ctx: EmitContext, path = '', depth = 0): NilSpec | undefined {
  if (depth > 8) return undefined
  const core = valueTypeOf(t)
  if (core.kind === 'array' || core.kind === 'set') return nilSpec(core.element, ctx, path, depth + 1)
  if (core.kind === 'map') return mapNilSpec(core.value, ctx, path, depth)
  if (core.kind !== 'typeRef' && core.kind !== 'object') return undefined
  const spec: NilSpec = { absent: [], nulls: [], nested: [], either: [] }
  for (const f of ctx.rowFields(core)) {
    const at = join(path, f.name)
    const rule = nilRule(f.type)
    if (rule === 'absent') spec.absent.push(f.name)
    else if (rule === 'null') spec.nulls.push(f.name)
    else if (rule === 'either') spec.either.push(at)
    const inner = nilSpec(f.type, ctx, at, depth + 1)
    if (inner) {
      spec.either.push(...inner.either)
      if (resolves(inner)) spec.nested.push([f.name, inner])
    }
  }

  return resolves(spec) || spec.either.length > 0 ? spec : undefined
}

/**
 * The nil rules of a `Record` whose values are of type `value`: those of each value, and what a nil value is (a value
 * typed both is also warned where the reader parses its two nils differently, as a property typed both is).
 */
function mapNilSpec(value: TypeIR, ctx: EmitContext, path: string, depth: number): NilSpec | undefined {
  const inner = nilSpec(value, ctx, join(path, '*'), depth + 1)
  const nilValues = nilRule(value)
  if (inner === undefined && nilValues === undefined) return undefined

  return {
    absent: [],
    nulls: [],
    nested: [],
    either: [...(nilValues === 'either' ? [join(path, '*')] : []), ...(inner?.either ?? [])],
    ...(inner !== undefined && resolves(inner) ? { each: inner } : {}),
    ...(nilValues !== undefined ? { nilValues } : {}),
  }
}

function swiftNils(spec: NilSpec): string {
  const parts: string[] = []
  if (spec.absent.length > 0) parts.push(`absent: [${spec.absent.map(swiftStr).join(', ')}]`)
  if (spec.nulls.length > 0) parts.push(`nulls: [${spec.nulls.map(swiftStr).join(', ')}]`)
  if (spec.nested.length > 0) parts.push(`nested: [${spec.nested.map(([k, v]) => `${swiftStr(k)}: ${swiftNils(v)}`).join(', ')}]`)
  if (spec.each !== undefined) parts.push(`each: ${swiftNils(spec.each)}`)
  if (spec.nilValues !== undefined) parts.push(`nilValues: ${swiftStr(spec.nilValues)}`)

  return `PyreonSchemaNils(${parts.join(', ')})`
}

function kotlinNils(spec: NilSpec): string {
  const parts: string[] = []
  if (spec.absent.length > 0) parts.push(`absent = setOf(${spec.absent.map(kotlinStr).join(', ')})`)
  if (spec.nulls.length > 0) parts.push(`nulls = setOf(${spec.nulls.map(kotlinStr).join(', ')})`)
  if (spec.nested.length > 0) parts.push(`nested = mapOf(${spec.nested.map(([k, v]) => `${kotlinStr(k)} to ${kotlinNils(v)}`).join(', ')})`)
  if (spec.each !== undefined) parts.push(`each = ${kotlinNils(spec.each)}`)
  if (spec.nilValues !== undefined) parts.push(`nilValues = ${kotlinStr(spec.nilValues)}`)

  return `PyreonSchemaNils(${parts.join(', ')})`
}

/**
 * Warn, once per property, that a typed value's property is both optional and nullable (see the matrix header), where
 * that can change the verdict: the schema has the field, and its absent key and `null` parse differently.
 */
function warnEither(spec: NilSpec | undefined, site: Site, path: string, ctx: EmitContext, skip?: ReadonlySet<string>): void {
  for (const own of spec?.either ?? []) {
    // A property a later field of the literal replaces (`{ ...p, f: v }`) never reaches the schema.
    if (skip?.has(own.split('.')[0]!) === true) continue
    const at = join(path, own)
    if (!site.sensitive(at)) continue
    if (leaf(at) === '*') {
      warnEitherValues(at, site, ctx)
      continue
    }
    ctx.warn(
      `\`${site.schema}.parse(…)\`: property \`${at}\` of the typed argument is both optional and nullable (\`?:\` and \`| null\`), and the schema parses an absent \`${leaf(at)}\` and a \`null\` one differently, so on iOS/Android its nil cannot say which it was: it reads as \`null\` when the schema field accepts one and as an absent key otherwise, where the web keeps the difference (and a \`.default()\` does not apply to it). Declare the property \`${leaf(at)}?: T\` or \`${leaf(at)}: T | null\`.`,
    )
  }
}

const leaf = (path: string): string => path.split('.').pop() ?? path

/** Warn that a typed `Record`'s values are typed both `null` and `undefined`, where the reader parses the two differently. */
function warnEitherValues(at: string, site: Site, ctx: EmitContext): void {
  const map = at === '*' ? 'the argument' : `\`${at.slice(0, -2)}\``
  ctx.warn(
    `\`${site.schema}.parse(…)\`: the values of \`${at}\` (${map}, a \`Record\` whose values are typed \`T | null | undefined\`) may be \`null\` or \`undefined\`, and the schema parses the two differently, so on iOS/Android a nil value cannot say which it was: it reads as \`null\` where the reader accepts one and as \`undefined\` otherwise (an absent key to an object field, a rejected value to a \`z.record\`), where the web keeps the difference. Type the values \`T | undefined\` or \`T | null\`.`,
  )
}

/** Warn that a literal's value is typed both optional and nullable: its nil is written as `null`. */
function warnEitherValue(path: string, site: Site, ctx: EmitContext): void {
  if (!site.sensitive(path)) return
  ctx.warn(
    `\`${site.schema}.parse({ … })\`: the value of \`${path}\` may be \`null\` or \`undefined\` (typed \`| null | undefined\`, or an expression with both), and the schema parses the two differently, so on iOS/Android its nil is written as \`null\`, where the web passes an absent key when it holds \`undefined\`. Type it \`T | undefined\` or \`T | null\`.`,
  )
}

/** Warn that a branch of a literal's nil-making expression has a type the compiler does not know: its nil is unsettled. */
function warnUnknownValue(path: string, site: Site, ctx: EmitContext): void {
  if (!site.field(path)) return
  ctx.warn(
    `\`${site.schema}.parse({ … })\`: the value of \`${path}\` (or a branch of it) has a type the native compiler does not know, so whether its nil is an absent key (\`undefined\`) or a \`null\` cannot be settled at build time: on iOS and Android it is read as a \`null\`, where the web passes an absent key for \`undefined\`. Give it a declared type (\`T | undefined\` or \`T | null\`).`,
  )
}

const unparen = (e: ExprIR): ExprIR => (e.kind === 'paren' ? unparen(e.inner) : e)

/** `undefined` written in the source (an absent key in an object literal). */
const isUndefinedLiteral = (e: ExprIR): boolean => {
  const x = unparen(e)
  return x.kind === 'literal' && x.value === null && x.undefined === true
}

/**
 * An expression that makes its own nil: `undefined`, a ternary, or `??` / `||` / `&&`. Its nil rule is read from its
 * branches (the nil literals they write and the types of the rest), not from one inferred type: the inference types a
 * ternary with ONE nil branch and one value branch (`T | undefined` / `T | null`), not a nil in a deeper branch
 * (`b ? v : (c ? null : undefined)`), and types `&&` / `||` as booleans, so the nil those make would be lost.
 */
const isNilExpression = (e: ExprIR): boolean => {
  const x = unparen(e)
  return x.kind === 'ternary' || x.kind === 'logical' || isUndefinedLiteral(x)
}

/** The nils an expression can produce, the types of the values it can produce, and whether any branch is untyped. */
interface ExprNils {
  readonly absent: boolean
  readonly nul: boolean
  readonly unknown: boolean
  readonly values: readonly TypeIR[]
}

const NO_NILS: ExprNils = { absent: false, nul: false, unknown: false, values: [] }

const merge = (a: ExprNils, b: ExprNils): ExprNils => ({
  absent: a.absent || b.absent,
  nul: a.nul || b.nul,
  unknown: a.unknown || b.unknown,
  values: [...a.values, ...b.values],
})

/** What a typed value contributes: its nils (from its type) and its value type. */
function typedNils(t: TypeIR): ExprNils {
  if (t.kind === 'unknown') return { ...NO_NILS, unknown: true }
  const rule = nilRule(t)

  return { absent: rule === 'absent' || rule === 'either', nul: rule === 'null' || rule === 'either', unknown: false, values: [valueTypeOf(t)] }
}

function exprNils(e: ExprIR, ctx: EmitContext): ExprNils {
  const x = unparen(e)
  if (x.kind === 'literal') {
    if (x.value !== null) return { ...NO_NILS, values: [ctx.inferType(x)] }
    return x.undefined === true ? { ...NO_NILS, absent: true } : { ...NO_NILS, nul: true }
  }
  if (x.kind === 'ternary') return merge(exprNils(x.then, ctx), exprNils(x.otherwise, ctx))
  if (x.kind === 'logical') {
    // `a && b` gives `a` when it is falsy (its nil included), else `b`.
    if (x.op === '&&') return merge(exprNils(x.left, ctx), exprNils(x.right, ctx))
    // `a ?? b` / `a || b` give `a` only when it holds a value: `a`'s nil never comes out, `b`'s does (so an untyped
    // `a` leaves the rule decidable: `x ?? ''` is never nil).
    const left = typedNils(ctx.inferType(x.left))

    return merge({ ...NO_NILS, values: left.values }, exprNils(x.right, ctx))
  }
  if (x.kind === 'unary' && x.op === 'non-null') return { ...typedNils(ctx.inferType(x.argument)), absent: false, nul: false }
  if (x.kind === 'template' || isLiteralObject(x) || x.kind === 'array') return { ...NO_NILS, values: [ctx.inferType(x)] }

  return typedNils(ctx.inferType(x))
}

/** Structural equality of two plain IR values (types are JSON-shaped: objects, arrays, scalars). */
function sameShape(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a)
  const kb = Object.keys(b)

  return ka.length === kb.length && ka.every((k) => sameShape((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}

/** The rule of an {@link ExprNils}, and the one type of the values it produces (`unknown` when they differ). */
function ruleOf(n: ExprNils): { rule: NilRule | undefined; type: TypeIR } {
  const rule: NilRule | undefined = n.absent && n.nul ? 'either' : n.absent ? 'absent' : n.nul ? 'null' : undefined
  const distinct: TypeIR[] = []
  for (const t of n.values) if (!distinct.some((d) => sameShape(d, t))) distinct.push(t)

  return { rule, type: distinct.length === 1 ? distinct[0]! : { kind: 'unknown' } }
}

/**
 * How one field of an object literal reaches the schema. A field whose value is the literal `undefined` is written as
 * the runtime's `PyreonUndefined` (an object field reads it as an absent key, a `z.record` rejects it, as on the web).
 * Any other field whose value can be nil is written by what that nil is, settled at build time: `absent` writes
 * `PyreonUndefined` when nil, `null` a JSON `null`, `either` writes `null` and warns (where it matters), and an untyped
 * value warns. A field with no nil is written as it is.
 */
interface LiteralField {
  readonly name: string
  readonly value: ExprIR
  /** What a nil of the value is, and the type of its values (for the conversion a typed value needs). */
  readonly rule: NilRule | undefined
  readonly type: TypeIR
  /** The value makes its own nil (a ternary, `??`, …): written through the rule, never verbatim. */
  readonly expression: boolean
  /** The value's type is unknown: written through `pyreonSchemaUntyped`, so a nil in it is a JSON `null` on both targets. */
  readonly untyped?: boolean
  /** The value is the literal `undefined`: written as `PyreonUndefined`. */
  readonly undefined?: boolean
  /** The value is a conditional with an object literal in a branch: written branch by branch (see {@link objectConditional}). */
  readonly conditional?: boolean
}

/**
 * A conditional with an object literal in a branch (`c ? { ...q, f: undefined } : q`), lowered branch by branch so each
 * branch keeps its own nil rules. Lowered whole, it is ONE value of the conditional's inferred type (the struct the
 * literal is matched to), whose nil rules are that struct's declared types, not what the literal wrote. Its condition
 * must be a boolean (emitted as the condition of the target's own conditional); any other one is warned and the
 * conditional is lowered whole.
 */
function objectConditional(e: ExprIR, ctx: EmitContext, site: Site, path: string): Extract<ExprIR, { kind: 'ternary' }> | undefined {
  const x = unparen(e)
  if (x.kind !== 'ternary') return undefined
  const holdsObject = (b: ExprIR): boolean => {
    const y = unparen(b)
    return y.kind === 'object' || (y.kind === 'ternary' && (holdsObject(y.then) || holdsObject(y.otherwise)))
  }
  if (!holdsObject(x.then) && !holdsObject(x.otherwise)) return undefined
  if (ctx.inferType(x.cond).kind === 'boolean') return x
  ctx.warn(
    `\`${site.schema}.parse(…)\`: the conditional${path ? ` in \`${path}\`` : ''} has an object literal in a branch and a condition that is not a boolean, so it is lowered as one value of its inferred type, whose nil rules are that type's declared ones, not the ones the literal wrote (\`f: undefined\` may be read as \`null\`). Make the condition a boolean (\`x !== undefined ? … : …\`).`,
  )

  return undefined
}

function literalFields(e: Extract<ExprIR, { kind: 'object' }>, site: Site, path: string, ctx: EmitContext): LiteralField[] {
  return e.fields.flatMap((f): LiteralField[] => {
    const at = join(path, f.name)
    if (isUndefinedLiteral(f.value)) return [{ name: f.name, value: f.value, rule: undefined, type: { kind: 'undefined' }, expression: false, undefined: true }]
    if (f.value.kind === 'object' || f.value.kind === 'array' || f.value.kind === 'literal') {
      return [{ name: f.name, value: f.value, rule: undefined, type: { kind: 'unknown' }, expression: false, untyped: false }]
    }
    if (objectConditional(f.value, ctx, site, at) !== undefined) {
      return [{ name: f.name, value: f.value, rule: undefined, type: { kind: 'unknown' }, expression: false, conditional: true }]
    }
    const expression = isNilExpression(f.value)
    const n = expression ? exprNils(f.value, ctx) : typedNils(ctx.inferType(f.value))
    const { rule, type } = ruleOf(n)
    // A value of unknown type goes through `pyreonSchemaUntyped` on both targets (its nil is a JSON `null` on each) and
    // is warned. A plugin's read types itself through its declaration's typing (a form's `values().name` is a `string`,
    // never nil natively), so it is not unknown here.
    const untyped = !expression && n.unknown
    if ((expression || untyped) && n.unknown) warnUnknownValue(at, site, ctx)
    if (rule === 'either') warnEitherValue(at, site, ctx)

    return [{ name: f.name, value: f.value, rule, type: expression ? type : ctx.inferType(f.value), expression, untyped }]
  })
}

/**
 * Standalone validation: emit an expression as a DYNAMIC Swift value for a `safeParse` argument — an object
 * literal becomes a `[String: Any]` dictionary (NOT a synthesized struct), an array becomes a native array with
 * dynamic elements, and any other expression is emitted verbatim (it must already be `[String: Any]`-typed).
 * Recurses so nested objects/arrays lower to nested dictionaries. This is what keeps
 * `s.object(…).safeParse({ n: 1 })` validating a runtime map the way the web `safeParse(unknown)` does.
 *
 * A field is written by what its value's nil is (see {@link LiteralField}); the keys whose nil is absent go through
 * `pyreonSchemaWithUndefined`, which writes the runtime's `PyreonUndefined` for them when nil (an object field reads it
 * as an absent key, a `z.record` rejects it). A literal with spreads is its parts merged in source order
 * (`pyreonSchemaSpread`, see {@link spreadParts}). `skip`: the keys a later field of the enclosing literal replaces
 * (their typed-value warnings are not given).
 */
function swiftDynamicValue(e: ExprIR, ctx: EmitContext, site: Site, path = '', skip?: ReadonlySet<string>): string {
  if (e.kind === 'object' && !isLiteralObject(e)) {
    const parts = spreadParts(e).map((p) => ('fields' in p ? swiftDynamicValue(p.fields, ctx, site, path) : swiftSpreadValue(p.spread, p.overridden, ctx, site, path)))
    return `pyreonSchemaSpread([${parts.join(', ')}])`
  }
  if (isLiteralObject(e)) {
    const fields = literalFields(e, site, path, ctx)
    if (fields.length === 0) return `[String: Any]()`
    const absent = fields.filter((f) => f.rule === 'absent').map((f) => f.name)
    const entries = fields.map((f) => `${swiftStr(f.name)}: ${swiftField(f, ctx, site, join(path, f.name))}`).join(', ')

    return absent.length > 0
      ? `pyreonSchemaWithUndefined([${entries}], [${absent.map(swiftStr).join(', ')}])`
      : `[${entries}] as [String: Any]`
  }
  if (e.kind === 'array') {
    if (e.elements.length === 0) return `[Any]()`
    const elems = e.elements.map((el) => swiftDynamicValue(el, ctx, site, path)).join(', ')
    return `[${elems}]`
  }
  // `null` is `NSNull`, what JSON's `null` decodes to. A bare `nil` in an `Any` position is an `Optional<Any>.none` in
  // a box: neither nil nor `NSNull`, so the schema read it as a value of the wrong type and `.nullable()` failed
  // `{ f: null }` (with a swiftc "implicitly coerced" warning).
  if (e.kind === 'literal' && e.value === null) return 'NSNull()'
  // A typed value (struct, inline object, or a collection of them) nested in a literal: the schema reads plain
  // values, so it goes through its own Codable encoding. So does an OPTIONAL value (`string | null`), whose nil would
  // otherwise be boxed the same way (`pyreonSchemaValue` writes it as `NSNull`). A plain scalar is already one.
  const type = ctx.inferType(e)
  if (swiftNeedsConversion(type) || isOptionalEncodable(type)) {
    const spec = nilSpec(type, ctx)
    warnEither(spec, site, path, ctx, skip)
    return `pyreonSchemaValue(${ctx.expr(e)}${hasRules(spec) ? `, nils: ${swiftNils(spec)}` : ''})`
  }

  return ctx.expr(e)
}

/**
 * A spread's value, in Swift: a literal is lowered as one, a typed value converted with ITS OWN type's nil rules (a
 * nil its type says is absent leaves the key out, so an earlier field of the same name stays, as when the web value
 * has no such key). An untyped one is passed as it is (a dictionary is merged, anything else adds nothing) and warned.
 */
function swiftSpreadValue(e: ExprIR, overridden: ReadonlySet<string>, ctx: EmitContext, site: Site, path: string): string {
  if (unparen(e).kind === 'object') return swiftDynamicValue(unparen(e), ctx, site, path)
  if (ctx.inferType(e).kind === 'unknown') {
    warnUnknownSpread(path, site, ctx)
    return ctx.expr(e)
  }

  return swiftDynamicValue(e, ctx, site, path, overridden)
}

/** One literal field's value, in Swift. */
function swiftField(f: LiteralField, ctx: EmitContext, site: Site, path: string): string {
  if (f.undefined === true) return 'PyreonUndefined()'
  if (f.conditional === true) return swiftBranch(f.value, f.name, ctx, site, path)
  if (f.untyped === true) return `pyreonSchemaUntyped(${ctx.expr(f.value)})`
  if (f.rule === 'absent') return swiftOptionalValue(f.value, f.type, ctx, site, path)
  // An expression with a `null` (or both): the value, or `NSNull` when nil. Emitted bare, its nil was a boxed
  // `Optional.none`, which no field reads as `null`.
  if (f.expression && f.rule !== undefined) return `${swiftOptionalValue(f.value, f.type, ctx, site, path)} ?? NSNull()`

  return swiftDynamicValue(f.value, ctx, site, path)
}

/**
 * One branch of an object conditional (`c ? { … } : q`), as a non-optional Swift `Any`: a nested object conditional
 * branch by branch, anything else as a literal field of its own, its nil written by its own rule (`PyreonUndefined`
 * for an absent one).
 */
function swiftBranch(e: ExprIR, name: string, ctx: EmitContext, site: Site, path: string): string {
  const parent = path.split('.').slice(0, -1).join('.')
  const cond = objectConditional(e, ctx, site, path)
  if (cond !== undefined) {
    return `(${ctx.expr(cond.cond)} ? ${swiftBranch(cond.then, name, ctx, site, path)} : ${swiftBranch(cond.otherwise, name, ctx, site, path)})`
  }
  const [f] = literalFields({ kind: 'object', fields: [{ name, value: unparen(e) }] }, site, parent, ctx)
  const value = swiftField(f!, ctx, site, path)

  return f!.rule === 'absent' ? `(${value} ?? PyreonUndefined())` : `(${value} as Any)`
}

/** Whether a `Record` is anywhere in `t` (itself, a list's elements, a union's branch). */
function holdsMap(t: TypeIR): boolean {
  if (t.kind === 'map') return true
  if (t.kind === 'array' || t.kind === 'set') return holdsMap(t.element)

  return t.kind === 'union' && t.branches.some(holdsMap)
}

/**
 * Swift: a `Record` value is a `PyreonMap`, which the schema cannot read as a `[String: Any]`, so a value holding one
 * anywhere (a list of `Record`s too) is converted (Kotlin's map already is one).
 */
const swiftNeedsConversion = (t: TypeIR): boolean => schemaInputNeedsConversion(t) || holdsMap(t)

/** A nil-able value as an `Any?` that is nil when it is (`pyreonSchemaWithUndefined` then writes `PyreonUndefined`). */
function swiftOptionalValue(e: ExprIR, type: TypeIR, ctx: EmitContext, site: Site, path: string): string {
  if (!swiftNeedsConversion(valueTypeOf(type))) return `(${ctx.expr(e)}).map { $0 as Any }`
  const spec = nilSpec(type, ctx)
  warnEither(spec, site, path, ctx)

  return `(${ctx.expr(e)}).map { pyreonSchemaValue($0${hasRules(spec) ? `, nils: ${swiftNils(spec)}` : ''}) }`
}

/**
 * `T | null` / `T | undefined` for one encodable `T` (a scalar, a list, a record, a struct): a Swift `T?`, which
 * `pyreonSchemaValue` encodes (its nil as `NSNull`). Emitted bare, its nil was a boxed `Optional.none`, which no field
 * reads as `null`.
 */
function isOptionalEncodable(t: TypeIR): boolean {
  if (t.kind !== 'union') return false
  const values = t.branches.filter((b) => b.kind !== 'null' && b.kind !== 'undefined')
  return (
    values.length === 1 &&
    values.length < t.branches.length &&
    ['string', 'number', 'boolean', 'array', 'set', 'map', 'typeRef', 'object'].includes(values[0]!.kind)
  )
}

/**
 * The argument of a lowered `safeParse`. An object LITERAL (spreads included) is already the dictionary the schema
 * reads, and a conditional with one in a branch is lowered branch by branch (see {@link objectConditional}). Anything
 * else — a variable, a signal read, a call — holds a typed value (`Pet.safeParse(pet())`), which used to be
 * passed as-is and did not compile; `pyreonSchemaInput` converts it through the value's own Codable encoding
 * (and passes an existing dictionary through untouched), told by the emit what each property's TypeScript type says
 * its nil is (`nilSpec`).
 */
function swiftSchemaInput(e: ExprIR, ctx: EmitContext, site: Site): string {
  if (unparen(e).kind === 'object') return swiftDynamicValue(unparen(e), ctx, site)
  const cond = topConditional(e, ctx, site)
  if (cond !== undefined) return `(${ctx.expr(cond.cond)} ? ${swiftSchemaInput(cond.then, ctx, site)} : ${swiftSchemaInput(cond.otherwise, ctx, site)})`
  const spec = nilSpec(ctx.inferType(e), ctx)
  warnEither(spec, site, '', ctx)

  return `pyreonSchemaInput(${ctx.expr(e)}${hasRules(spec) ? `, nils: ${swiftNils(spec)}` : ''})`
}

/** The Kotlin twin of {@link swiftDynamicValue}: an object literal becomes a `Map<String, Any?>`, an array a `listOf`. */
function kotlinDynamicValue(e: ExprIR, ctx: EmitContext, site: Site, path = '', skip?: ReadonlySet<string>): string {
  if (e.kind === 'object' && !isLiteralObject(e)) {
    const parts = spreadParts(e).map((p) => ('fields' in p ? kotlinDynamicValue(p.fields, ctx, site, path) : kotlinSpreadValue(p.spread, p.overridden, ctx, site, path)))
    return `pyreonSchemaSpread(${parts.join(', ')})`
  }
  if (isLiteralObject(e)) {
    const fields = literalFields(e, site, path, ctx)
    if (fields.length === 0) return `mapOf<String, Any?>()`
    const absent = fields.filter((f) => f.rule === 'absent').map((f) => f.name)
    const entries = fields.map((f) => `${kotlinStr(f.name)} to ${kotlinField(f, ctx, site, join(path, f.name))}`).join(', ')
    const map = `mapOf<String, Any?>(${entries})`

    return absent.length > 0 ? `pyreonSchemaWithUndefined(${map}, setOf(${absent.map(kotlinStr).join(', ')}))` : map
  }
  if (e.kind === 'array') {
    if (e.elements.length === 0) return `listOf<Any?>()`
    const elems = e.elements.map((el) => kotlinDynamicValue(el, ctx, site, path)).join(', ')
    return `listOf<Any?>(${elems})`
  }
  // A typed value (data class, inline object, or a collection of them) nested in a literal: the schema reads
  // plain values, so it goes through its own serializer. A scalar is already one (a null stays null), and so is a
  // `Record` of scalars, whose nil values still get their rules (`nilValues`, as Swift's conversion applies them).
  const type = ctx.inferType(e)
  const spec = nilSpec(type, ctx)
  if (schemaInputNeedsConversion(type)) {
    warnEither(spec, site, path, ctx, skip)
    return `pyreonSchemaValue(${ctx.expr(e)}${hasRules(spec) ? `, ${kotlinNils(spec)}` : ''})`
  }
  if (hasRules(spec)) {
    warnEither(spec, site, path, ctx, skip)
    return `${kotlinNils(spec)}.apply(${ctx.expr(e)})`
  }

  return ctx.expr(e)
}

/** The Kotlin twin of {@link swiftSpreadValue}. */
function kotlinSpreadValue(e: ExprIR, overridden: ReadonlySet<string>, ctx: EmitContext, site: Site, path: string): string {
  if (unparen(e).kind === 'object') return kotlinDynamicValue(unparen(e), ctx, site, path)
  if (ctx.inferType(e).kind === 'unknown') {
    warnUnknownSpread(path, site, ctx)
    return ctx.expr(e)
  }

  return kotlinDynamicValue(e, ctx, site, path, overridden)
}

/**
 * One literal field's value, in Kotlin: a nil is `null` either way (the caller's `pyreonSchemaWithUndefined` turns an
 * absent one's `null` into `PyreonUndefined`).
 */
function kotlinField(f: LiteralField, ctx: EmitContext, site: Site, path: string): string {
  if (f.undefined === true) return 'PyreonUndefined'
  if (f.conditional === true) return kotlinBranch(f.value, f.name, ctx, site, path)
  if (f.untyped === true) return `pyreonSchemaUntyped(${ctx.expr(f.value)})`
  if (!f.expression || f.rule === undefined) return kotlinDynamicValue(f.value, ctx, site, path)
  // An expression that makes its own nil, typed by its branches: converted when it holds a typed value, its rules
  // applied when it holds a `Record` of scalars (as Swift's conversion applies them).
  const spec = nilSpec(f.type, ctx)
  if (!schemaInputNeedsConversion(valueTypeOf(f.type))) {
    if (!hasRules(spec)) return ctx.expr(f.value)
    warnEither(spec, site, path, ctx)
    return `(${ctx.expr(f.value)})?.let { ${kotlinNils(spec)}.apply(it) }`
  }
  warnEither(spec, site, path, ctx)

  return `(${ctx.expr(f.value)})?.let { pyreonSchemaValue(it${hasRules(spec) ? `, ${kotlinNils(spec)}` : ''}) }`
}

/** The Kotlin twin of {@link swiftBranch}. */
function kotlinBranch(e: ExprIR, name: string, ctx: EmitContext, site: Site, path: string): string {
  const parent = path.split('.').slice(0, -1).join('.')
  const cond = objectConditional(e, ctx, site, path)
  if (cond !== undefined) {
    return `(if (${ctx.expr(cond.cond)}) ${kotlinBranch(cond.then, name, ctx, site, path)} else ${kotlinBranch(cond.otherwise, name, ctx, site, path)})`
  }
  const [f] = literalFields({ kind: 'object', fields: [{ name, value: unparen(e) }] }, site, parent, ctx)
  const value = kotlinField(f!, ctx, site, path)

  return f!.rule === 'absent' ? `(${value} ?: PyreonUndefined)` : value
}

/**
 * The whole argument as an object conditional (`S.parse(c ? { ...q, f: undefined } : q)`), lowered branch by branch
 * (see {@link objectConditional}); not when a branch is a nil literal (the web's parse of `undefined` has no
 * dictionary to lower to).
 */
function topConditional(e: ExprIR, ctx: EmitContext, site: Site): Extract<ExprIR, { kind: 'ternary' }> | undefined {
  const nilBranch = (b: ExprIR): boolean => {
    const y = unparen(b)
    return (y.kind === 'literal' && y.value === null) || (y.kind === 'ternary' && (nilBranch(y.then) || nilBranch(y.otherwise)))
  }
  const x = unparen(e)
  if (x.kind !== 'ternary' || nilBranch(x)) return undefined

  return objectConditional(x, ctx, site, '')
}

function kotlinSchemaInput(e: ExprIR, ctx: EmitContext, site: Site): string {
  if (unparen(e).kind === 'object') return kotlinDynamicValue(unparen(e), ctx, site)
  const cond = topConditional(e, ctx, site)
  if (cond !== undefined) return `(if (${ctx.expr(cond.cond)}) ${kotlinSchemaInput(cond.then, ctx, site)} else ${kotlinSchemaInput(cond.otherwise, ctx, site)})`
  const spec = nilSpec(ctx.inferType(e), ctx)
  warnEither(spec, site, '', ctx)

  return `pyreonSchemaInput(${ctx.expr(e)}${hasRules(spec) ? `, ${kotlinNils(spec)}` : ''})`
}

const schemaNameOf = (e: ExtExprIR): string => String(e.payload.schemaName)

/**
 * `<schema>.safeParse(x)` → `PyreonZodSchema_<name>.safeParseResult(<x-as-dictionary>)`, which returns
 * `PyreonParseResult<Self>` — a wrapping `.success` / `.data` member access composes over it. The argument is
 * emitted as a dynamic `[String: Any]` / `Map<String, Any?>` (never a synthesized struct).
 */
export const safeParseExpr: ExprEmitter = {
  swift: (e, ctx) => `PyreonZodSchema_${schemaNameOf(e)}.safeParseResult(${swiftSchemaInput(e.args[0]!, ctx, siteOf(e))})`,
  kotlin: (e, ctx) => `PyreonZodSchema_${schemaNameOf(e)}.safeParseResult(${kotlinSchemaInput(e.args[0]!, ctx, siteOf(e))})`,
  typing: {
    // `safeParse(x)` yields a `PyreonParseResult<T>`, not a TypeIR the inferer models — but its fields are typed
    // below, and the value is rarely stored bare, so `unknown` here is sufficient and never a broken emit (a
    // `const r = …safeParse(x)` becomes `let r: Any`, which compiles).
    type: () => ({ kind: 'unknown' }),
    // `.success` is a Bool; `.data` is the optional validated value → left unknown. Reading this off the node
    // keeps a wrapping `computed`'s type precise (`Bool`, not `Any`).
    member: (_e, property) => (property === 'success' ? { kind: 'boolean' } : { kind: 'unknown' }),
  },
  // The node this replaced hashed as `{ kind: 'schema-validate', schemaName, arg }`, so the names `moduleTag`
  // derives for synthesized structs do not move.
  legacyHash: (e) => ({ kind: 'schema-validate', schemaName: schemaNameOf(e), arg: e.args[0] }),
  rename(e, renames) {
    const to = renames.get(schemaNameOf(e))
    if (to !== undefined) (e.payload as { schemaName: string }).schemaName = to
  },
}

/**
 * The library's OWN web result shape, lowered: `@pyreon/validate`'s `s.object(…).parse(x)` / `.safeParse(x)` (one
 * method under two names) and a `@pyreon/validation` adapter's `parse(x)` both return
 * `{ ok: true, value } | { ok: false, issues }` and NEVER throw. Natively that is the runtime's
 * `pyreonValidateResult { … }` / `pyreonValidationResult { … }` around the struct's own throwing `parse`, so the
 * shared source reads `r.ok` / `r.value` / `r.issues` identically on all three targets. The two differ only in the
 * issue: validate's `path` is an array of keys, the adapter's a dot-string — the same difference as on the web.
 *
 * (This replaced a zod-shaped `{ success, data }` result for `.safeParse` and a THROWING `.parse` — neither
 * library has either shape.)
 */
function resultExpr(library: 'validate' | 'validation'): ExprEmitter {
  const fn = library === 'validate' ? 'pyreonValidateResult' : 'pyreonValidationResult'
  const resultType = library === 'validate' ? 'PyreonValidateResult' : 'PyreonValidationResult'
  const struct = (e: ExtExprIR): string => `PyreonZodSchema_${schemaNameOf(e)}`
  const issueType = library === 'validate' ? 'PyreonValidateIssue' : 'PyreonValidationIssue'
  const issue = (property: string): TypeIR | undefined =>
    property === 'message'
      ? { kind: 'string' }
      : property === 'path'
        ? library === 'validate'
          ? { kind: 'array', element: { kind: 'string' } }
          : { kind: 'string' }
        : undefined
  const member = (args: readonly TypeIR[], property: string): TypeIR | undefined =>
    property === 'ok'
      ? { kind: 'boolean' }
      : property === 'value'
        ? args[0]
        : property === 'issues'
          ? { kind: 'array', element: { kind: 'typeRef', name: issueType, args: [] } }
          : undefined

  return {
    swift: (e, ctx) => `${fn} { try ${struct(e)}.parse(${swiftSchemaInput(e.args[0]!, ctx, siteOf(e))}) }`,
    kotlin: (e, ctx) => `${fn} { ${struct(e)}.parse(${kotlinSchemaInput(e.args[0]!, ctx, siteOf(e))}) }`,
    // `nilSensitive` (what the parse-site warnings read) is not part of the node's identity: it hashes as the
    // `{ schemaName }` payload it had before, so the names `moduleTag` derives do not move.
    legacyHash: (e) => ({ ...e, payload: { schemaName: schemaNameOf(e) } }),
    typing: {
      type: (e) => ({ kind: 'typeRef', name: resultType, args: [{ kind: 'typeRef', name: struct(e), args: [] }] }),
      member: (e, property) => member([{ kind: 'typeRef', name: struct(e), args: [] }], property) ?? { kind: 'unknown' },
      // `const r = X.parse(v); r.value.name` — the local keeps only the `typeRef`, so its reads are typed from it.
      resultTypes: [
        { name: resultType, member },
        { name: issueType, member: (_args, property) => issue(property) },
      ],
    },
    rename(e, renames) {
      const to = renames.get(schemaNameOf(e))
      if (to !== undefined) (e.payload as { schemaName: string }).schemaName = to
    },
  }
}

/** `@pyreon/validate`: `s.object(…).parse(x)` and `.safeParse(x)` — the same method, the same result. */
export const validateResultExpr: ExprEmitter = resultExpr('validate')

/** A `@pyreon/validation` adapter's `parse(x)` (the adapter has no `safeParse`). */
export const validationResultExpr: ExprEmitter = resultExpr('validation')
