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

const isLiteralObject = (e: ExprIR): e is Extract<ExprIR, { kind: 'object' }> =>
  e.kind === 'object' && (!e.spreads || e.spreads.length === 0)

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

/** The per-property nil rules of a typed value (see `PyreonSchemaNils`), and the properties whose type is both. */
interface NilSpec {
  readonly absent: string[]
  readonly nulls: string[]
  readonly nested: [string, NilSpec][]
  /** Dotted paths of the properties typed both optional and nullable (warned at the parse site). */
  readonly either: string[]
}

/**
 * The nil rules of a typed value of type `t`, read from its struct's property types (through nested structs and lists
 * of structs). Undefined when there is nothing to resolve.
 */
function nilSpec(t: TypeIR, ctx: EmitContext, path = '', depth = 0): NilSpec | undefined {
  if (depth > 8) return undefined
  const core = valueTypeOf(t)
  if (core.kind === 'array' || core.kind === 'set') return nilSpec(core.element, ctx, path, depth + 1)
  if (core.kind !== 'typeRef' && core.kind !== 'object') return undefined
  const spec: NilSpec = { absent: [], nulls: [], nested: [], either: [] }
  for (const f of ctx.rowFields(core)) {
    const at = path ? `${path}.${f.name}` : f.name
    const rule = nilRule(f.type)
    if (rule === 'absent') spec.absent.push(f.name)
    else if (rule === 'null') spec.nulls.push(f.name)
    else if (rule === 'either') spec.either.push(at)
    const inner = nilSpec(f.type, ctx, at, depth + 1)
    if (inner) {
      spec.either.push(...inner.either)
      if (inner.absent.length + inner.nulls.length + inner.nested.length > 0) spec.nested.push([f.name, inner])
    }
  }

  return spec.absent.length + spec.nulls.length + spec.nested.length + spec.either.length > 0 ? spec : undefined
}

const hasRules = (spec: NilSpec | undefined): spec is NilSpec =>
  spec !== undefined && spec.absent.length + spec.nulls.length + spec.nested.length > 0

function swiftNils(spec: NilSpec): string {
  const parts: string[] = []
  if (spec.absent.length > 0) parts.push(`absent: [${spec.absent.map(swiftStr).join(', ')}]`)
  if (spec.nulls.length > 0) parts.push(`nulls: [${spec.nulls.map(swiftStr).join(', ')}]`)
  if (spec.nested.length > 0) parts.push(`nested: [${spec.nested.map(([k, v]) => `${swiftStr(k)}: ${swiftNils(v)}`).join(', ')}]`)

  return `PyreonSchemaNils(${parts.join(', ')})`
}

function kotlinNils(spec: NilSpec): string {
  const parts: string[] = []
  if (spec.absent.length > 0) parts.push(`absent = setOf(${spec.absent.map(kotlinStr).join(', ')})`)
  if (spec.nulls.length > 0) parts.push(`nulls = setOf(${spec.nulls.map(kotlinStr).join(', ')})`)
  if (spec.nested.length > 0) parts.push(`nested = mapOf(${spec.nested.map(([k, v]) => `${kotlinStr(k)} to ${kotlinNils(v)}`).join(', ')})`)

  return `PyreonSchemaNils(${parts.join(', ')})`
}

/** Warn, once per property, that a typed value's property is both optional and nullable (see the matrix header). */
function warnEither(spec: NilSpec | undefined, schema: string, ctx: EmitContext): void {
  for (const at of spec?.either ?? []) {
    ctx.warn(
      `\`${schema}.parse(…)\`: property \`${at}\` of the typed argument is both optional and nullable (\`?:\` and \`| null\`), so on iOS/Android its nil cannot say which it was: it reads as \`null\` when the schema field accepts one and as an absent key otherwise, where the web keeps the difference (and a \`.default()\` does not apply to it). Declare the property \`${at.split('.').pop()}?: T\` or \`${at.split('.').pop()}: T | null\`.`,
    )
  }
}

/** Warn that a literal's value is typed both optional and nullable: its nil is written as `null`. */
function warnEitherValue(field: string, schema: string, ctx: EmitContext): void {
  ctx.warn(
    `\`${schema}.parse({ … })\`: the value of \`${field}\` is typed both optional and nullable (\`| null | undefined\`), so on iOS/Android its nil is written as \`null\`, where the web passes an absent key when it holds \`undefined\`. Type it \`T | undefined\` or \`T | null\`.`,
  )
}

/**
 * Standalone validation: emit an expression as a DYNAMIC Swift value for a `safeParse` argument — an object
 * literal becomes a `[String: Any]` dictionary (NOT a synthesized struct), an array becomes a native array with
 * dynamic elements, and any other expression is emitted verbatim (it must already be `[String: Any]`-typed).
 * Recurses so nested objects/arrays lower to nested dictionaries. This is what keeps
 * `s.object(…).safeParse({ n: 1 })` validating a runtime map the way the web `safeParse(unknown)` does.
 *
 * A field holding a VARIABLE is written by what its TypeScript type says a nil is: `T | undefined` → the key is left
 * out (the literal goes through `pyreonSchemaWithoutAbsent`), `T | null` → `NSNull`, both → `NSNull` and a warning.
 */
function swiftDynamicValue(e: ExprIR, ctx: EmitContext, schema: string): string {
  if (isLiteralObject(e)) {
    if (e.fields.length === 0) return `[String: Any]()`
    let absent = false
    const entries = e.fields
      .map((f) => {
        const rule = nilRuleOfValue(f.value, ctx)
        if (rule === 'absent') absent = true
        if (rule === 'either') warnEitherValue(f.name, schema, ctx)

        return `${swiftStr(f.name)}: ${rule === 'absent' ? swiftOptionalValue(f.value, ctx) : swiftDynamicValue(f.value, ctx, schema)}`
      })
      .join(', ')

    return absent ? `pyreonSchemaWithoutAbsent([${entries}])` : `[${entries}] as [String: Any]`
  }
  if (e.kind === 'array') {
    if (e.elements.length === 0) return `[Any]()`
    const elems = e.elements.map((el) => swiftDynamicValue(el, ctx, schema)).join(', ')
    return `[${elems}]`
  }
  // `null` (and `undefined`, which lowers to the same literal) is `NSNull`, what JSON's `null` decodes to. A bare `nil`
  // in an `Any` position is an `Optional<Any>.none` in a box: neither nil nor `NSNull`, so the schema read it as a value
  // of the wrong type and `.nullable()` failed `{ f: null }` (with a swiftc "implicitly coerced" warning).
  if (e.kind === 'literal' && e.value === null) return 'NSNull()'
  // A typed value (struct, inline object, or a collection of them) nested in a literal: the schema reads plain
  // values, so it goes through its own Codable encoding. So does an OPTIONAL value (`string | null`), whose nil would
  // otherwise be boxed the same way (`pyreonSchemaValue` writes it as `NSNull`). A plain scalar is already one.
  const type = ctx.inferType(e)
  if (swiftNeedsConversion(type) || isOptionalEncodable(type)) {
    const spec = nilSpec(type, ctx)
    warnEither(spec, schema, ctx)
    return `pyreonSchemaValue(${ctx.expr(e)}${hasRules(spec) ? `, nils: ${swiftNils(spec)}` : ''})`
  }

  return ctx.expr(e)
}

/**
 * Swift: a `Record` value is a `PyreonMap`, which the schema cannot read as a `[String: Any]`, so it is converted too
 * (Kotlin's map already is one).
 */
const swiftNeedsConversion = (t: TypeIR): boolean => schemaInputNeedsConversion(t) || valueTypeOf(t).kind === 'map'

/** The nil rule of a literal field's value: only a non-literal expression has one (a literal is what it says). */
function nilRuleOfValue(e: ExprIR, ctx: EmitContext): NilRule | undefined {
  if (isLiteralObject(e) || e.kind === 'array' || e.kind === 'literal') return undefined
  return nilRule(ctx.inferType(e))
}

/** A `T | undefined` value as an `Any?` that is nil when it is (so `pyreonSchemaWithoutAbsent` leaves the key out). */
function swiftOptionalValue(e: ExprIR, ctx: EmitContext): string {
  const type = ctx.inferType(e)
  if (!swiftNeedsConversion(valueTypeOf(type))) return `(${ctx.expr(e)}).map { $0 as Any }`
  const spec = nilSpec(type, ctx)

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
 * The argument of a lowered `safeParse`. An object LITERAL is already the dictionary the schema reads. Anything
 * else — a variable, a signal read, a call — holds a typed value (`Pet.safeParse(pet())`), which used to be
 * passed as-is and did not compile; `pyreonSchemaInput` converts it through the value's own Codable encoding
 * (and passes an existing dictionary through untouched), told by the emit what each property's TypeScript type says
 * its nil is (`nilSpec`).
 */
function swiftSchemaInput(e: ExprIR, ctx: EmitContext, schema: string): string {
  if (isLiteralObject(e)) return swiftDynamicValue(e, ctx, schema)
  const spec = nilSpec(ctx.inferType(e), ctx)
  warnEither(spec, schema, ctx)

  return `pyreonSchemaInput(${ctx.expr(e)}${hasRules(spec) ? `, nils: ${swiftNils(spec)}` : ''})`
}

/** The Kotlin twin of {@link swiftDynamicValue}: an object literal becomes a `Map<String, Any?>`, an array a `listOf`. */
function kotlinDynamicValue(e: ExprIR, ctx: EmitContext, schema: string): string {
  if (isLiteralObject(e)) {
    if (e.fields.length === 0) return `mapOf<String, Any?>()`
    const absent: string[] = []
    const entries = e.fields
      .map((f) => {
        const rule = nilRuleOfValue(f.value, ctx)
        if (rule === 'absent') absent.push(f.name)
        if (rule === 'either') warnEitherValue(f.name, schema, ctx)

        return `${kotlinStr(f.name)} to ${kotlinDynamicValue(f.value, ctx, schema)}`
      })
      .join(', ')
    const map = `mapOf<String, Any?>(${entries})`

    return absent.length > 0 ? `pyreonSchemaWithoutAbsent(${map}, setOf(${absent.map(kotlinStr).join(', ')}))` : map
  }
  if (e.kind === 'array') {
    if (e.elements.length === 0) return `listOf<Any?>()`
    const elems = e.elements.map((el) => kotlinDynamicValue(el, ctx, schema)).join(', ')
    return `listOf<Any?>(${elems})`
  }
  // A typed value (data class, inline object, or a collection of them) nested in a literal: the schema reads
  // plain values, so it goes through its own serializer. A scalar is already one (a null stays null).
  const type = ctx.inferType(e)
  if (schemaInputNeedsConversion(type)) {
    const spec = nilSpec(type, ctx)
    warnEither(spec, schema, ctx)
    return `pyreonSchemaValue(${ctx.expr(e)}${hasRules(spec) ? `, ${kotlinNils(spec)}` : ''})`
  }

  return ctx.expr(e)
}

function kotlinSchemaInput(e: ExprIR, ctx: EmitContext, schema: string): string {
  if (isLiteralObject(e)) return kotlinDynamicValue(e, ctx, schema)
  const spec = nilSpec(ctx.inferType(e), ctx)
  warnEither(spec, schema, ctx)

  return `pyreonSchemaInput(${ctx.expr(e)}${hasRules(spec) ? `, ${kotlinNils(spec)}` : ''})`
}

const schemaNameOf = (e: ExtExprIR): string => String(e.payload.schemaName)

/**
 * `<schema>.safeParse(x)` → `PyreonZodSchema_<name>.safeParseResult(<x-as-dictionary>)`, which returns
 * `PyreonParseResult<Self>` — a wrapping `.success` / `.data` member access composes over it. The argument is
 * emitted as a dynamic `[String: Any]` / `Map<String, Any?>` (never a synthesized struct).
 */
export const safeParseExpr: ExprEmitter = {
  swift: (e, ctx) => `PyreonZodSchema_${schemaNameOf(e)}.safeParseResult(${swiftSchemaInput(e.args[0]!, ctx, schemaNameOf(e))})`,
  kotlin: (e, ctx) => `PyreonZodSchema_${schemaNameOf(e)}.safeParseResult(${kotlinSchemaInput(e.args[0]!, ctx, schemaNameOf(e))})`,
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
    swift: (e, ctx) => `${fn} { try ${struct(e)}.parse(${swiftSchemaInput(e.args[0]!, ctx, schemaNameOf(e))}) }`,
    kotlin: (e, ctx) => `${fn} { ${struct(e)}.parse(${kotlinSchemaInput(e.args[0]!, ctx, schemaNameOf(e))}) }`,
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
