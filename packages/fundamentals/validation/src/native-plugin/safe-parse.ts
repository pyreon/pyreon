// The `safeParse` expression every schema-lowering plugin shares: `<schema>.safeParse(x)` →
// `PyreonZodSchema_<name>.safeParseResult(<x-as-dictionary>)`. It lives with the schema model (not in
// `@pyreon/validate`'s plugin) because `@pyreon/validation`'s adapters lower the same `{ success, data }` result,
// and a plugin depends on the model's package, never the reverse.

import {
  kotlinStr,
  nilKind,
  nilWarningTag,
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

/**
 * The type of a value at a parse site, as far as its nils go. A value that an object literal WROTE (a body-local
 * initialized with one and never changed, `const o = { id: 'i' }; S.parse(o)`, or a call to a file-scope helper whose
 * body returns one) is typed by what the literal wrote: each key by its own value (`undefined` / `null` / a typed
 * value), and a key it omits from the struct the emitter built for it as `undefined`. Natively the value is a struct
 * picked by its field names (exactly, by subset, or synthesized), whose declared nils need not be the written ones
 * (`{ id, tag: undefined }` matched to `tag: string | null`); TypeScript makes a literal agree with any type it is
 * annotated with, so what it wrote is never less precise than the declaration. A body-local declared more than once
 * (shadowed in a nested block) is `unknown`. Anything else is the compiler's inference (`unknown` where it has none,
 * warned where its nil can matter).
 */
function typeOf(e: ExprIR, ctx: EmitContext): TypeIR {
  const x = unparen(e)
  if (x.kind === 'identifier') {
    // A name declared more than once in the body: its inferred type is the first declaration's, not proof of what this
    // read holds, so it is unknown here (warned where its nils can matter).
    if (ctx.localShadowed(x.name)) return { kind: 'unknown' }
    const literal = ctx.localLiteral(x.name)
    if (literal !== undefined) return writtenType(literal, (v) => typeOf(v, ctx), ctx)
  }
  if (x.kind === 'call' && unparen(x.callee).kind === 'identifier') {
    const helper = ctx.helperLiteral((unparen(x.callee) as { name: string }).name)
    // The literal's values are typed in the helper's scope (its parameters by their declarations).
    if (helper !== undefined) return writtenType(helper.literal, (v) => helper.inferType(v), ctx, helper.returnType.kind === 'unknown' ? undefined : helper.returnType)
  }

  return ctx.inferType(e)
}

/**
 * The object types {@link writtenType} built. A key of one whose type is still `unknown` (neither its value nor the
 * struct's property is typed) has no nil rule: its nil is an absent key, warned `nil-unknown` where it is read.
 */
const writtenObjects = new WeakSet<TypeIR>()

/**
 * The type an object literal WROTE (see {@link typeOf}): its keys' own types, and the other keys of the struct it was
 * constructed as (`struct`, or the one the registry resolves its fields to) `undefined`. A value the inference cannot
 * type is typed as that struct declares the key; where neither says, the key stays `unknown` (see {@link writtenObjects}).
 */
function writtenType(literal: ObjectExpr, valueType: (v: ExprIR) => TypeIR, ctx: EmitContext, struct?: TypeIR): TypeIR {
  const named = struct ?? ((name) => (name === null ? undefined : ({ kind: 'typeRef', name, args: [] }) as TypeIR))(ctx.structs.forLiteralFields(literal.fields))
  const core = named === undefined ? undefined : valueTypeOf(named)
  const declared = core === undefined || (core.kind !== 'typeRef' && core.kind !== 'object') ? [] : ctx.rowFields(core)
  const fieldType = (name: string, v: ExprIR): TypeIR => {
    const u = unparen(v)
    if (u.kind === 'literal' && u.value === null) return { kind: u.undefined === true ? 'undefined' : 'null' }
    // A nested literal is constructed as the struct its field declares (not one resolved again in this scope).
    if (isLiteralObject(u)) return writtenType(u, valueType, ctx, declared.find((f) => f.name === name)?.type)
    const own = valueType(u)

    return own.kind === 'unknown' ? (declared.find((f) => f.name === name)?.type ?? own) : own
  }
  const omitted = declared.filter((f) => !literal.fields.some((w) => w.name === f.name))
  const written: TypeIR = {
    kind: 'object',
    fields: [...literal.fields.map((f) => ({ name: f.name, type: fieldType(f.name, f.value) })), ...omitted.map((f) => ({ name: f.name, type: { kind: 'undefined' } as TypeIR }))],
  }
  writtenObjects.add(written)

  return written
}

/** How a warning names the value it is about: the identifier or member path as written, else a short form. */
function labelOf(e: ExprIR): string {
  const x = unparen(e)
  if (x.kind === 'identifier') return x.name
  if (x.kind === 'member' && typeof x.property === 'string') {
    const base = labelOf(x.object)
    return base === '…' ? '…' : `${base}${x.optional === true ? '?.' : '.'}${x.property}`
  }
  if (x.kind === 'call') {
    const callee = labelOf(x.callee)
    return callee === '…' ? '…' : `${callee}(…)`
  }

  return '…'
}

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

/** Warn that a spread's value has a type the compiler does not know: what it contributes cannot be settled. */
function warnUnknownSpread(e: ExprIR, path: string, site: Site, ctx: EmitContext): void {
  ctx.warn(
    `\`${site.schema}.parse({ … })\`: the spread \`${labelOf(e)}\`${path ? ` in \`${path}\`` : ''} has a type the native compiler does not know, so what it contributes cannot be settled at build time. On iOS and Android it is merged only when it already holds a dictionary: a struct (or any other value) in it contributes NOTHING, so every key it carries on the web is missing. Give the spread value a declared type.${nilWarningTag('nil-unknown', labelOf(e))}`,
  )
}

/** The value expressions an argument part hands over unconverted by literal rules: every leaf that is not a literal. */
function typedLeaves(e: ExprIR): ExprIR[] {
  const x = unparen(e)
  if (x.kind === 'object' || x.kind === 'literal') return []
  if (x.kind === 'ternary') return [...typedLeaves(x.then), ...typedLeaves(x.otherwise)]
  if (x.kind === 'logical' && (x.op === '??' || x.op === '||')) return [...typedLeaves(x.left), ...typedLeaves(x.right)]

  return [x]
}

/** The keys the object literals an argument part can produce write (`{ … }` in any branch). */
function literalKeys(e: ExprIR): string[] {
  const x = unparen(e)
  if (x.kind === 'object') return x.fields.map((f) => f.name)
  if (x.kind === 'ternary') return [...literalKeys(x.then), ...literalKeys(x.otherwise)]
  if (x.kind === 'logical') return [...literalKeys(x.left), ...literalKeys(x.right)]

  return []
}

/**
 * A spread whose TYPED value has an optional property (`f?: T`, `f: T | undefined`, or typed both) after a part that
 * writes the same key (`{ f: 'x', ...p }`, `{ ...a, ...p }`), where no later field replaces it. On the web the merge
 * depends on what `p` holds: a missing `f` keeps the earlier value, an explicit `f: undefined` replaces it (always so
 * for a property typed `T | undefined` without `?`). Natively a nil `f` is one nil that cannot say which: an optional
 * property's is the missing key (the earlier value stays), a property typed both is a typed nil (it replaces). It
 * cannot be settled at build time, so it is warned by name, with the unambiguous spelling.
 */
function warnSpreadOrder(parts: readonly SpreadPart[], ctx: EmitContext, site: Site, path: string): void {
  const written = new Set<string>()
  let anyKey = false
  for (const p of parts) {
    if ('fields' in p) {
      for (const f of p.fields.fields) written.add(f.name)
      continue
    }
    for (const leaf of typedLeaves(p.spread)) {
      const core = valueTypeOf(typeOf(leaf, ctx))
      if (core.kind === 'map') {
        anyKey = true
        continue
      }
      if (core.kind !== 'typeRef' && core.kind !== 'object') continue
      const fields = ctx.rowFields(core)
      for (const f of fields) {
        const rule = nilRule(f.type)
        if ((rule !== 'absent' && rule !== 'either') || p.overridden.has(f.name) || !(anyKey || written.has(f.name))) continue
        if (!site.field(join(path, f.name))) continue
        const label = labelOf(leaf)
        ctx.warn(
          `\`${site.schema}.parse({ … })\`: the spread \`${label}\`${path ? ` in \`${path}\`` : ''} comes after a part that writes \`${f.name}\`, and its type declares \`${f.name}\` optional. On the web a nil \`${f.name}\` in it keeps the earlier value when the key is missing, and an explicit \`undefined\` replaces it (always so for a property typed \`T | undefined\` without \`?\`); on iOS and Android the two cannot be told apart, so a nil \`${f.name}\` ${rule === 'absent' ? 'is always the missing key (the earlier value stays)' : 'always replaces it'}. Write it unambiguously: spread it first and write the fallback after it (\`{ ...${label}, ${f.name}: ${label}.${f.name} ?? … }\`).${nilWarningTag('nil-spread-order', label)}`,
        )
      }
      for (const f of fields) written.add(f.name)
    }
    for (const k of literalKeys(p.spread)) written.add(k)
  }
}

/**
 * What the TypeScript type of a value says its nil is: `absent` (`T | undefined`, `f?: T`, or exactly `undefined`),
 * `null` (`T | null`, or exactly `null`), or `either` (both: its nil may be `null` or `undefined` on the web, and
 * natively it cannot say which). Undefined for a type with no nil. The compiler's one rule (`nilKind`, shared with its
 * struct-literal and spread checks), in this file's spelling: there is no second reading of a nil.
 */
type NilRule = 'absent' | 'null' | 'either'

function nilRule(t: TypeIR): NilRule | undefined {
  const kind = nilKind(t)

  return kind === 'undefined' ? 'absent' : kind
}

/** A type that is exactly a nil (`undefined` / `null`): it holds no value at all. */
const isBareNil = (t: TypeIR): boolean => t.kind === 'undefined' || t.kind === 'null'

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
   * `PyreonUndefined` (which every reader treats as the web treats `undefined`), `either` (`T | null | undefined`)
   * also `PyreonUndefined`: not proven `null`, so absent (warned at the parse site where it matters), on both targets.
   */
  readonly nilValues?: NilRule | undefined
  /** Dotted paths of the properties typed both optional and nullable (warned at the parse site). */
  readonly either: string[]
  /** Dotted paths of the keys a literal wrote with a value of unknown type (warned at the parse site, `nil-unknown`). */
  readonly unknown: string[]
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
  const spec: NilSpec = { absent: [], nulls: [], nested: [], either: [], unknown: [] }
  for (const f of ctx.rowFields(core)) {
    const at = join(path, f.name)
    const rule = nilRule(f.type)
    if (rule === 'absent') spec.absent.push(f.name)
    else if (rule === 'null') spec.nulls.push(f.name)
    else if (rule === 'either') spec.either.push(at)
    else if (f.type.kind === 'unknown' && writtenObjects.has(core)) spec.unknown.push(at)
    const inner = nilSpec(f.type, ctx, at, depth + 1)
    if (inner) {
      spec.either.push(...inner.either)
      spec.unknown.push(...inner.unknown)
      if (resolves(inner)) spec.nested.push([f.name, inner])
    }
  }

  return resolves(spec) || spec.either.length > 0 || spec.unknown.length > 0 ? spec : undefined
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
    unknown: inner?.unknown ?? [],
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
  if (spec.nilValues !== undefined) parts.push(`nilValues: ${swiftStr(spec.nilValues === 'null' ? 'null' : 'absent')}`)

  return `PyreonSchemaNils(${parts.join(', ')})`
}

function kotlinNils(spec: NilSpec): string {
  const parts: string[] = []
  if (spec.absent.length > 0) parts.push(`absent = setOf(${spec.absent.map(kotlinStr).join(', ')})`)
  if (spec.nulls.length > 0) parts.push(`nulls = setOf(${spec.nulls.map(kotlinStr).join(', ')})`)
  if (spec.nested.length > 0) parts.push(`nested = mapOf(${spec.nested.map(([k, v]) => `${kotlinStr(k)} to ${kotlinNils(v)}`).join(', ')})`)
  if (spec.each !== undefined) parts.push(`each = ${kotlinNils(spec.each)}`)
  if (spec.nilValues !== undefined) parts.push(`nilValues = ${kotlinStr(spec.nilValues === 'null' ? 'null' : 'absent')}`)

  return `PyreonSchemaNils(${parts.join(', ')})`
}

/** Where a typed value's nils are read: the value as written (`subject`), its path in the argument, the keys a later field replaces. */
interface Reading {
  readonly subject: string
  readonly path: string
  readonly skip?: ReadonlySet<string> | undefined
}

/**
 * Warn, once per property, about a typed value's nil the build cannot settle, where it can change the verdict: a
 * property typed both optional and nullable (the schema has the field, and its absent key and `null` parse
 * differently), and a key a literal wrote with a value of unknown type (the schema has the field).
 */
function warnEither(spec: NilSpec | undefined, { subject, path, skip }: Reading, site: Site, ctx: EmitContext): void {
  for (const own of spec?.unknown ?? []) {
    if (skip?.has(own.split('.')[0]!) === true) continue
    const at = join(path, own)
    if (!site.field(at)) continue
    ctx.warn(
      `\`${site.schema}.parse(…)\`: property \`${at}\` of \`${subject}\` was written by an object literal with a value whose type the native compiler does not know (nor does the struct it was built as), so whether its nil is an absent key (\`undefined\`) or a \`null\` cannot be settled at build time: on iOS and Android a nil is read as an absent key, where the web passes a \`null\` when it holds one. Give the value a declared type (\`T | undefined\` or \`T | null\`).${nilWarningTag('nil-unknown', subject)}`,
    )
  }
  for (const own of spec?.either ?? []) {
    // A property a later field of the literal replaces (`{ ...p, f: v }`) never reaches the schema.
    if (skip?.has(own.split('.')[0]!) === true) continue
    const at = join(path, own)
    if (!site.sensitive(at)) continue
    if (leaf(at) === '*') {
      warnEitherValues(at, subject, site, ctx)
      continue
    }
    ctx.warn(
      `\`${site.schema}.parse(…)\`: property \`${at}\` of \`${subject}\` is both optional and nullable (\`?:\` and \`| null\`), and the schema parses an absent \`${leaf(at)}\` and a \`null\` one differently, so on iOS/Android its nil cannot say which it was: it is read as an absent key (\`undefined\`), where the web passes a \`null\` when it holds one. Declare the property \`${leaf(at)}?: T\` or \`${leaf(at)}: T | null\`.${nilWarningTag('nil-either', subject)}`,
    )
  }
}

const leaf = (path: string): string => path.split('.').pop() ?? path

/** Warn that a typed `Record`'s values are typed both `null` and `undefined`, where the reader parses the two differently. */
function warnEitherValues(at: string, subject: string, site: Site, ctx: EmitContext): void {
  const map = at === '*' ? `\`${subject}\`` : `\`${at.slice(0, -2)}\` of \`${subject}\``
  ctx.warn(
    `\`${site.schema}.parse(…)\`: the values of \`${at}\` (${map}, a \`Record\` whose values are typed \`T | null | undefined\`) may be \`null\` or \`undefined\`, and the schema parses the two differently, so on iOS/Android a nil value cannot say which it was: it is read as \`undefined\` (an absent key to an object field, a rejected value to a \`z.record\`), where the web passes a \`null\` when it holds one. Type the values \`T | undefined\` or \`T | null\`.${nilWarningTag('nil-either', subject)}`,
  )
}

/** Warn that a literal's value is typed both optional and nullable: its nil is written as an absent key. */
function warnEitherValue(value: ExprIR, path: string, site: Site, ctx: EmitContext): void {
  if (!site.sensitive(path)) return
  ctx.warn(
    `\`${site.schema}.parse({ … })\`: the value of \`${path}\` (\`${labelOf(value)}\`) may be \`null\` or \`undefined\` (typed \`| null | undefined\`, or an expression with both), and the schema parses the two differently, so on iOS/Android its nil is written as an absent key (\`undefined\`), where the web passes a \`null\` when it holds one. Type it \`T | undefined\` or \`T | null\`.${nilWarningTag('nil-either', labelOf(value))}`,
  )
}

/** Warn that a branch of a literal's nil-making expression has a type the compiler does not know: its nil is unsettled. */
function warnUnknownValue(value: ExprIR, path: string, site: Site, ctx: EmitContext): void {
  if (!site.field(path)) return
  ctx.warn(
    `\`${site.schema}.parse({ … })\`: the value of \`${path}\` (\`${labelOf(value)}\`, or a branch of it) has a type the native compiler does not know, so whether its nil is an absent key (\`undefined\`) or a \`null\` cannot be settled at build time: on iOS and Android a nil is read as an absent key, where the web passes a \`null\` when it holds one. Give it a declared type (\`T | undefined\` or \`T | null\`).${nilWarningTag('nil-unknown', labelOf(value))}`,
  )
}

/**
 * Warn that the argument of a parse has a type the compiler does not know (a value of `any` type, a call it cannot
 * type): when it holds a struct, the struct's nil properties have no rule, and each is read as an absent key, where
 * the web passes a `null` for a property that holds one.
 */
function warnUnknownInput(e: ExprIR, site: Site, ctx: EmitContext): void {
  const x = unparen(e)
  if (x.kind === 'identifier' && ctx.localShadowed(x.name)) {
    ctx.warn(
      `\`${site.schema}.parse(${x.name})\`: \`${x.name}\` is declared more than once in this function, so the native compiler does not settle which declaration this read holds, nor the nil properties of a struct in it: on iOS and Android each is read as an absent key (\`undefined\`), where the web passes a \`null\` for one that holds \`null\`. Give the inner declaration its own name.${nilWarningTag('nil-unknown', x.name)}`,
    )
    return
  }
  ctx.warn(
    `\`${site.schema}.parse(${labelOf(e)})\`: the argument has a type the native compiler does not know, so the nil properties of a struct it holds cannot be settled at build time: on iOS and Android each is read as an absent key (\`undefined\`), where the web passes a \`null\` for one that holds \`null\`. Give the argument a declared type (an interface, or a \`const\` initialized with an object literal).${nilWarningTag('nil-unknown', labelOf(e))}`,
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

  return { absent: rule === 'absent' || rule === 'either', nul: rule === 'null' || rule === 'either', unknown: false, values: isBareNil(t) ? [] : [valueTypeOf(t)] }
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
    const left = typedNils(typeOf(x.left, ctx))

    return merge({ ...NO_NILS, values: left.values }, exprNils(x.right, ctx))
  }
  if (x.kind === 'unary' && x.op === 'non-null') return { ...typedNils(typeOf(x.argument, ctx)), absent: false, nul: false }
  if (x.kind === 'template' || isLiteralObject(x) || x.kind === 'array') return { ...NO_NILS, values: [ctx.inferType(x)] }

  return typedNils(typeOf(x, ctx))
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
 * `PyreonUndefined` when nil, `null` a JSON `null`, `either` is not proven `null`, so it is written as `absent` and
 * warned (where it matters), and an untyped value is written as `absent` and warned. A field with no nil is written as it is.
 */
interface LiteralField {
  readonly name: string
  readonly value: ExprIR
  /** What a nil of the value is, and the type of its values (for the conversion a typed value needs). */
  readonly rule: NilRule | undefined
  readonly type: TypeIR
  /** The value makes its own nil (a ternary, `??`, …): written through the rule, never verbatim. */
  readonly expression: boolean
  /** The value's type is unknown: written through `pyreonSchemaUntyped`, so a nil in it is `PyreonUndefined` (absent) on both targets. */
  readonly untyped?: boolean
  /** The value is the literal `undefined`: written as `PyreonUndefined`. */
  readonly undefined?: boolean
  /** An object literal's value can come out of the value: written by its form (see {@link structural}). */
  readonly structural?: boolean
}

/** Whether an object literal's value can come out of `e` (itself, or an operand of `?:` / `??` / `||` / `&&`). */
function holdsLiteral(e: ExprIR): boolean {
  const x = unparen(e)
  if (x.kind === 'object') return true
  if (x.kind === 'ternary') return holdsLiteral(x.then) || holdsLiteral(x.otherwise)

  return x.kind === 'logical' && (holdsLiteral(x.left) || holdsLiteral(x.right))
}

/** A value that is never falsy when it is not nil (an object, a list, a map): `x || y` is `x ?? y` for it. */
const neverFalsy = (t: TypeIR): boolean => ['typeRef', 'object', 'array', 'set', 'map'].includes(valueTypeOf(t).kind)

/**
 * An argument form that can hand an object literal's value to the parse, lowered by its FORM so every object literal
 * in it stays a dictionary with its own nil rules: `c ? a : b` (a boolean condition) branch by branch, `a ?? b` (and
 * `a || b` over a value that is never falsy) as `a` converted by its own type's rules, else `b`. Lowered whole, the
 * expression is ONE value of its inferred type, and its literal the struct its field names match (`Q(…)`), whose
 * nils are that struct's declared ones, not the ones the literal wrote. Every operand is lowered by the same rule
 * (nesting, nil branches, spreads of either), so no operator has a lowering of its own.
 *
 * Undefined when `e` holds no object literal, or for a form this does not lower: a non-boolean condition (warned
 * here), `&&` (not lowered for a non-boolean operand at all), an object literal on the left of `??` / `||`, or `||`
 * over a value that can be falsy. Such a literal is constructed as the struct, and the compiler's struct-literal
 * check (`nil-kind.ts`) names every key whose written nil is not the struct's: never silent either way.
 */
type Structural =
  | { readonly kind: 'cond'; readonly cond: ExprIR; readonly whenTrue: ExprIR; readonly whenFalse: ExprIR }
  | { readonly kind: 'coalesce'; readonly left: ExprIR; readonly right: ExprIR }

function structural(e: ExprIR, ctx: EmitContext, site: Site, path: string): Structural | undefined {
  const x = unparen(e)
  if (x.kind === 'object' || !holdsLiteral(x)) return undefined
  if (x.kind === 'ternary') {
    if (ctx.inferType(x.cond).kind === 'boolean') return { kind: 'cond', cond: x.cond, whenTrue: x.then, whenFalse: x.otherwise }
    ctx.warn(
      `\`${site.schema}.parse(…)\`: the conditional${path ? ` in \`${path}\`` : ''} has an object literal in a branch and a condition (\`${labelOf(x.cond)}\`) that is not a boolean, so it is lowered as one value of its inferred type, whose nil rules are that type's declared ones, not the ones the literal wrote (\`f: undefined\` may be read as \`null\`). Make the condition a boolean (\`x !== undefined ? … : …\`).${nilWarningTag('nil-condition', labelOf(x.cond))}`,
    )

    return undefined
  }
  if (x.kind !== 'logical' || holdsLiteral(x.left)) return undefined
  if (x.op === '??' || (x.op === '||' && neverFalsy(typeOf(x.left, ctx)))) return { kind: 'coalesce', left: x.left, right: x.right }

  return undefined
}

/**
 * `a ?? b` whose `a` has no nil: `b` is never reached. An `a` of unknown type may be nil (an `any` value), so `b` is
 * kept for it.
 */
function leftOnly(s: Structural, ctx: EmitContext): boolean {
  if (s.kind !== 'coalesce') return false
  const t = typeOf(s.left, ctx)

  return t.kind !== 'unknown' && nilKind(t) === undefined
}

function literalFields(e: Extract<ExprIR, { kind: 'object' }>, site: Site, path: string, ctx: EmitContext): LiteralField[] {
  return e.fields.flatMap((f): LiteralField[] => {
    const at = join(path, f.name)
    if (isUndefinedLiteral(f.value)) return [{ name: f.name, value: f.value, rule: undefined, type: { kind: 'undefined' }, expression: false, undefined: true }]
    if (f.value.kind === 'object' || f.value.kind === 'array' || f.value.kind === 'literal') {
      return [{ name: f.name, value: f.value, rule: undefined, type: { kind: 'unknown' }, expression: false, untyped: false }]
    }
    if (structural(f.value, ctx, site, at) !== undefined) {
      return [{ name: f.name, value: f.value, rule: undefined, type: { kind: 'unknown' }, expression: false, structural: true }]
    }
    // A value typed exactly `undefined` / `null` holds nothing but its nil: written through its rule like an expression's.
    const expression = isNilExpression(f.value) || isBareNil(typeOf(f.value, ctx))
    const n = expression ? exprNils(f.value, ctx) : typedNils(typeOf(f.value, ctx))
    const { rule, type } = ruleOf(n)
    // A value of unknown type goes through `pyreonSchemaUntyped` on both targets (its nil is `undefined` on each: an
    // unproven nil is an absent key) and is warned. A plugin's read types itself through its declaration's typing (a
    // form's `values().name` is a `string`, never nil natively), so it is not unknown here.
    const untyped = !expression && n.unknown
    if ((expression || untyped) && n.unknown) warnUnknownValue(f.value, at, site, ctx)
    if (rule === 'either') warnEitherValue(f.value, at, site, ctx)

    // A nil that may be either is not proven `null`, so it is written as an absent key (warned above where it matters).
    return [{ name: f.name, value: f.value, rule: rule === 'either' ? 'absent' : rule, type: expression ? type : typeOf(f.value, ctx), expression, untyped }]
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
    const parts = spreadParts(e)
    warnSpreadOrder(parts, ctx, site, path)
    const lowered = parts.map((p) => ('fields' in p ? swiftDynamicValue(p.fields, ctx, site, path) : swiftSpreadValue(p.spread, p.overridden, ctx, site, path)))

    return `pyreonSchemaSpread([${lowered.join(', ')}])`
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
  const type = typeOf(e, ctx)
  if (swiftNeedsConversion(type) || isOptionalEncodable(type)) {
    const spec = nilSpec(type, ctx)
    warnEither(spec, { subject: labelOf(e), path, skip }, site, ctx)
    return `pyreonSchemaValue(${ctx.expr(e)}${hasRules(spec) ? `, nils: ${swiftNils(spec)}` : ''})`
  }

  return ctx.expr(e)
}

/**
 * A spread's value, in Swift: a literal is lowered as one, a form holding one (`...(m ?? { … })`) by its form (see
 * {@link structural}), a typed value converted with ITS OWN type's nil rules (a nil its type says is absent leaves the
 * key out, so an earlier field of the same name stays, as when the web value has no such key). A nil adds nothing. An
 * untyped one is passed as it is (a dictionary is merged, anything else adds nothing) and warned.
 */
function swiftSpreadValue(e: ExprIR, overridden: ReadonlySet<string>, ctx: EmitContext, site: Site, path: string): string {
  if (unparen(e).kind === 'object') return swiftDynamicValue(unparen(e), ctx, site, path)
  const form = structural(e, ctx, site, path)
  if (form !== undefined) return swiftForm(form, { operand: (b) => `(${swiftSpreadValue(b, overridden, ctx, site, path)} as Any)` }, ctx, site, path)
  if (typeOf(e, ctx).kind === 'unknown') {
    warnUnknownSpread(e, path, site, ctx)
    return ctx.expr(e)
  }

  return swiftDynamicValue(e, ctx, site, path, overridden)
}

/** One literal field's value, in Swift. */
function swiftField(f: LiteralField, ctx: EmitContext, site: Site, path: string): string {
  if (f.undefined === true) return 'PyreonUndefined()'
  if (f.structural === true) return swiftBranch(f.value, f.name, ctx, site, path)
  if (f.untyped === true) return `pyreonSchemaUntyped(${ctx.expr(f.value)})`
  if (f.rule === 'absent') return swiftOptionalValue(f.value, f.type, ctx, site, path)
  // An expression with a `null` (or both): the value, or `NSNull` when nil. Emitted bare, its nil was a boxed
  // `Optional.none`, which no field reads as `null`.
  if (f.expression && f.rule !== undefined) return `${swiftOptionalValue(f.value, f.type, ctx, site, path)} ?? NSNull()`

  return swiftDynamicValue(f.value, ctx, site, path)
}

/**
 * How a structural form's operands are lowered: `operand` (each a non-optional `Any`, or a `[String: Any]` at the
 * top), and `optional`, which converts the left of `??` to an optional of the operand type (a field value's by
 * default).
 */
interface Operands {
  readonly operand: (e: ExprIR) => string
  readonly optional?: ((e: ExprIR) => string) | undefined
}

/**
 * A structural form in Swift: `c ? a : b` branch by branch, `a ?? b` as `a` converted by its own type's rules when it
 * holds a value, else `b` (`a` whose type has no nil is lowered alone).
 */
function swiftForm(form: Structural, { operand, optional }: Operands, ctx: EmitContext, site: Site, path: string): string {
  if (form.kind === 'cond') return `(${ctx.expr(form.cond)} ? ${operand(form.whenTrue)} : ${operand(form.whenFalse)})`
  if (leftOnly(form, ctx)) return operand(form.left)
  const left = optional?.(form.left) ?? swiftOptionalValue(form.left, typeOf(form.left, ctx), ctx, site, path)

  return `(${left} ?? ${operand(form.right)})`
}

/**
 * One operand of a structural field value (`{ box: m ?? { … } }`, `{ box: c ? { … } : undefined }`), as a
 * non-optional Swift `Any`: a nested form by its form, anything else as a literal field of its own, its nil written by
 * its own rule (`PyreonUndefined` for an absent one).
 */
function swiftBranch(e: ExprIR, name: string, ctx: EmitContext, site: Site, path: string): string {
  const parent = path.split('.').slice(0, -1).join('.')
  const form = structural(e, ctx, site, path)
  if (form !== undefined) return swiftForm(form, { operand: (b) => swiftBranch(b, name, ctx, site, path) }, ctx, site, path)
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

/**
 * A nil-able value as an `Any?` that is nil when it is (`pyreonSchemaWithUndefined` then writes `PyreonUndefined`). A
 * value of unknown type is an `Any` that may box a nil: `pyreonSchemaOptional` unwraps it.
 */
function swiftOptionalValue(e: ExprIR, type: TypeIR, ctx: EmitContext, site: Site, path: string): string {
  if (type.kind === 'unknown') return `pyreonSchemaOptional(${ctx.expr(e)})`
  if (!swiftNeedsConversion(valueTypeOf(type))) return `(${ctx.expr(e)}).map { $0 as Any }`
  const spec = nilSpec(type, ctx)
  warnEither(spec, { subject: labelOf(e), path }, site, ctx)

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
 * Whether the WHOLE argument of a parse can be nil: a nil literal, a `?:` with a branch that can be, `a ?? b` / `a || b`
 * whose `b` can be, or a value whose type admits a nil. The web parses a nil input as the value it is (not an object),
 * so such an argument is lowered as an optional input and a nil fails the parse (`pyreonSchemaObject`), where an empty
 * dictionary would pass a schema with no required field. A value of unknown type is not (it is passed as it is).
 */
function inputMayBeNil(e: ExprIR, ctx: EmitContext): boolean {
  const x = unparen(e)
  if (x.kind === 'literal') return x.value === null
  if (x.kind === 'object') return false
  if (x.kind === 'ternary') return inputMayBeNil(x.then, ctx) || inputMayBeNil(x.otherwise, ctx)
  if (x.kind === 'logical' && (x.op === '??' || x.op === '||')) return inputMayBeNil(x.right, ctx)
  const t = typeOf(x, ctx)

  return t.kind !== 'unknown' && nilKind(t) !== undefined
}

/**
 * The argument of a lowered `safeParse`. An object LITERAL (spreads included) is already the dictionary the schema
 * reads, and a form holding one (`c ? { … } : q`, `m ?? { … }`, nested) is lowered by its form (see
 * {@link structural}). Anything else — a variable, a signal read, a call — holds a typed value
 * (`Pet.safeParse(pet())`), which `pyreonSchemaInput` converts through the value's own Codable encoding (and passes an
 * existing dictionary through untouched), told by the emit what each property's TypeScript type says its nil is
 * (`nilSpec`). A value of unknown type has no such rules (each nil property is an absent key) and is warned. An
 * argument that can be nil as a whole is lowered by {@link swiftOptionalSchemaInput} instead.
 */
function swiftSchemaInput(e: ExprIR, ctx: EmitContext, site: Site): string {
  const x = unparen(e)
  if (x.kind === 'object') return swiftDynamicValue(x, ctx, site)
  if (x.kind === 'literal' && x.value === null) return '[String: Any]()'
  const form = structural(x, ctx, site, '')
  if (form !== undefined) return swiftForm(form, { operand: (b) => swiftSchemaInput(b, ctx, site), optional: (left) => swiftOptionalInput(left, ctx, site) }, ctx, site, '')
  const type = typeOf(e, ctx)
  if (type.kind === 'unknown') warnUnknownInput(e, site, ctx)
  const spec = nilSpec(type, ctx)
  warnEither(spec, { subject: labelOf(e), path: '' }, site, ctx)

  return `pyreonSchemaInput(${ctx.expr(e)}${hasRules(spec) ? `, nils: ${swiftNils(spec)}` : ''})`
}

/** A nil-able typed value as an optional schema input (`[String: Any]?`): converted when it holds one. */
function swiftOptionalInput(e: ExprIR, ctx: EmitContext, site: Site): string {
  const type = typeOf(e, ctx)
  if (type.kind === 'unknown') {
    warnUnknownInput(e, site, ctx)
    return `pyreonSchemaOptional(${ctx.expr(e)}).map { $0 as? [String: Any] ?? [:] }`
  }
  const spec = nilSpec(type, ctx)
  warnEither(spec, { subject: labelOf(e), path: '' }, site, ctx)

  return `(${ctx.expr(e)}).map { pyreonSchemaInput($0${hasRules(spec) ? `, nils: ${swiftNils(spec)}` : ''}) }`
}

/** An argument that can be nil as a whole (see {@link inputMayBeNil}), as a `[String: Any]?` that is nil when it is. */
function swiftOptionalSchemaInput(e: ExprIR, ctx: EmitContext, site: Site): string {
  const x = unparen(e)
  if (x.kind === 'literal' && x.value === null) return 'Optional<[String: Any]>.none'
  if (!inputMayBeNil(x, ctx)) return `Optional(${swiftSchemaInput(x, ctx, site)})`
  const form = structural(x, ctx, site, '')
  if (form === undefined) return swiftOptionalInput(x, ctx, site)
  if (form.kind === 'cond') return `(${ctx.expr(form.cond)} ? ${swiftOptionalSchemaInput(form.whenTrue, ctx, site)} : ${swiftOptionalSchemaInput(form.whenFalse, ctx, site)})`
  if (leftOnly(form, ctx)) return swiftOptionalSchemaInput(form.left, ctx, site)

  return `(${swiftOptionalInput(form.left, ctx, site)} ?? ${swiftOptionalSchemaInput(form.right, ctx, site)})`
}

/** The Kotlin twin of {@link swiftDynamicValue}: an object literal becomes a `Map<String, Any?>`, an array a `listOf`. */
function kotlinDynamicValue(e: ExprIR, ctx: EmitContext, site: Site, path = '', skip?: ReadonlySet<string>): string {
  if (e.kind === 'object' && !isLiteralObject(e)) {
    const parts = spreadParts(e)
    warnSpreadOrder(parts, ctx, site, path)
    const lowered = parts.map((p) => ('fields' in p ? kotlinDynamicValue(p.fields, ctx, site, path) : kotlinSpreadValue(p.spread, p.overridden, ctx, site, path)))

    return `pyreonSchemaSpread(${lowered.join(', ')})`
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
  const type = typeOf(e, ctx)
  const spec = nilSpec(type, ctx)
  if (schemaInputNeedsConversion(type)) {
    warnEither(spec, { subject: labelOf(e), path, skip }, site, ctx)
    return `pyreonSchemaValue(${ctx.expr(e)}${hasRules(spec) ? `, ${kotlinNils(spec)}` : ''})`
  }
  if (hasRules(spec)) {
    warnEither(spec, { subject: labelOf(e), path, skip }, site, ctx)
    return `${kotlinNils(spec)}.apply(${ctx.expr(e)})`
  }

  return ctx.expr(e)
}

/** The Kotlin twin of {@link swiftSpreadValue}. */
function kotlinSpreadValue(e: ExprIR, overridden: ReadonlySet<string>, ctx: EmitContext, site: Site, path: string): string {
  if (unparen(e).kind === 'object') return kotlinDynamicValue(unparen(e), ctx, site, path)
  const form = structural(e, ctx, site, path)
  if (form !== undefined) return kotlinForm(form, { operand: (b) => kotlinSpreadValue(b, overridden, ctx, site, path) }, ctx, site, path)
  if (typeOf(e, ctx).kind === 'unknown') {
    warnUnknownSpread(e, path, site, ctx)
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
  if (f.structural === true) return kotlinBranch(f.value, f.name, ctx, site, path)
  if (f.untyped === true) return `pyreonSchemaUntyped(${ctx.expr(f.value)})`
  if (!f.expression || f.rule === undefined) return kotlinDynamicValue(f.value, ctx, site, path)
  // An expression that makes its own nil, typed by its branches: converted when it holds a typed value, its rules
  // applied when it holds a `Record` of scalars (as Swift's conversion applies them).
  const spec = nilSpec(f.type, ctx)
  if (!schemaInputNeedsConversion(valueTypeOf(f.type))) {
    if (!hasRules(spec)) return ctx.expr(f.value)
    warnEither(spec, { subject: labelOf(f.value), path }, site, ctx)
    return `(${ctx.expr(f.value)})?.let { ${kotlinNils(spec)}.apply(it) }`
  }
  warnEither(spec, { subject: labelOf(f.value), path }, site, ctx)

  return `(${ctx.expr(f.value)})?.let { pyreonSchemaValue(it${hasRules(spec) ? `, ${kotlinNils(spec)}` : ''}) }`
}

/** The Kotlin twin of {@link swiftForm}: `a`'s conversion is `null` when `a` is, so `?:` takes `b`. */
function kotlinForm(form: Structural, { operand, optional }: Operands, ctx: EmitContext, site: Site, path: string): string {
  if (form.kind === 'cond') return `(if (${ctx.expr(form.cond)}) ${operand(form.whenTrue)} else ${operand(form.whenFalse)})`
  if (leftOnly(form, ctx)) return operand(form.left)
  const left = optional?.(form.left) ?? kotlinOptionalValue(form.left, ctx, site, path)

  return `(${left} ?: ${operand(form.right)})`
}

/** A nil-able typed value in Kotlin, converted by its own type's rules when it holds a value, `null` when it is nil. */
function kotlinOptionalValue(e: ExprIR, ctx: EmitContext, site: Site, path: string): string {
  const type = typeOf(e, ctx)
  const spec = nilSpec(type, ctx)
  warnEither(spec, { subject: labelOf(e), path }, site, ctx)
  if (!schemaInputNeedsConversion(valueTypeOf(type))) return hasRules(spec) ? `(${ctx.expr(e)})?.let { ${kotlinNils(spec)}.apply(it) }` : `(${ctx.expr(e)})`

  return `(${ctx.expr(e)})?.let { pyreonSchemaValue(it${hasRules(spec) ? `, ${kotlinNils(spec)}` : ''}) }`
}

/** The Kotlin twin of {@link swiftBranch}. */
function kotlinBranch(e: ExprIR, name: string, ctx: EmitContext, site: Site, path: string): string {
  const parent = path.split('.').slice(0, -1).join('.')
  const form = structural(e, ctx, site, path)
  if (form !== undefined) return kotlinForm(form, { operand: (b) => kotlinBranch(b, name, ctx, site, path) }, ctx, site, path)
  const [f] = literalFields({ kind: 'object', fields: [{ name, value: unparen(e) }] }, site, parent, ctx)
  const value = kotlinField(f!, ctx, site, path)

  return f!.rule === 'absent' ? `(${value} ?: PyreonUndefined)` : value
}

/** The Kotlin twin of {@link swiftSchemaInput}. */
function kotlinSchemaInput(e: ExprIR, ctx: EmitContext, site: Site): string {
  const x = unparen(e)
  if (x.kind === 'object') return kotlinDynamicValue(x, ctx, site)
  if (x.kind === 'literal' && x.value === null) return 'mapOf<String, Any?>()'
  const form = structural(x, ctx, site, '')
  if (form !== undefined) return kotlinForm(form, { operand: (b) => kotlinSchemaInput(b, ctx, site), optional: (left) => kotlinOptionalInput(left, ctx, site) }, ctx, site, '')
  const type = typeOf(e, ctx)
  if (type.kind === 'unknown') warnUnknownInput(e, site, ctx)
  const spec = nilSpec(type, ctx)
  warnEither(spec, { subject: labelOf(e), path: '' }, site, ctx)

  return `pyreonSchemaInput(${ctx.expr(e)}${hasRules(spec) ? `, ${kotlinNils(spec)}` : ''})`
}

/** The Kotlin twin of {@link swiftOptionalInput} (`Map<String, Any?>?`). */
function kotlinOptionalInput(e: ExprIR, ctx: EmitContext, site: Site): string {
  const type = typeOf(e, ctx)
  if (type.kind === 'unknown') {
    warnUnknownInput(e, site, ctx)
    return `(${ctx.expr(e)})?.let { pyreonSchemaObjectOf(it) }`
  }
  const spec = nilSpec(type, ctx)
  warnEither(spec, { subject: labelOf(e), path: '' }, site, ctx)

  return `(${ctx.expr(e)})?.let { pyreonSchemaInput(it${hasRules(spec) ? `, ${kotlinNils(spec)}` : ''}) }`
}

/** The Kotlin twin of {@link swiftOptionalSchemaInput} (`Map<String, Any?>?`). */
function kotlinOptionalSchemaInput(e: ExprIR, ctx: EmitContext, site: Site): string {
  const x = unparen(e)
  if (x.kind === 'literal' && x.value === null) return 'null'
  if (!inputMayBeNil(x, ctx)) return kotlinSchemaInput(x, ctx, site)
  const form = structural(x, ctx, site, '')
  if (form === undefined) return kotlinOptionalInput(x, ctx, site)
  if (form.kind === 'cond') return `(if (${ctx.expr(form.cond)}) ${kotlinOptionalSchemaInput(form.whenTrue, ctx, site)} else ${kotlinOptionalSchemaInput(form.whenFalse, ctx, site)})`
  if (leftOnly(form, ctx)) return kotlinOptionalSchemaInput(form.left, ctx, site)

  return `(${kotlinOptionalInput(form.left, ctx, site)} ?: ${kotlinOptionalSchemaInput(form.right, ctx, site)})`
}

/** The input of a parse that throws: an argument that can be nil fails it as the web does (`pyreonSchemaObject`). */
function swiftParseInput(e: ExprIR, ctx: EmitContext, site: Site): string {
  return inputMayBeNil(e, ctx) ? `pyreonSchemaObject(${swiftOptionalSchemaInput(e, ctx, site)})` : swiftSchemaInput(e, ctx, site)
}

function kotlinParseInput(e: ExprIR, ctx: EmitContext, site: Site): string {
  return inputMayBeNil(e, ctx) ? `pyreonSchemaObject(${kotlinOptionalSchemaInput(e, ctx, site)})` : kotlinSchemaInput(e, ctx, site)
}

const schemaNameOf = (e: ExtExprIR): string => String(e.payload.schemaName)

/**
 * `<schema>.safeParse(x)` → `PyreonZodSchema_<name>.safeParseResult(<x-as-dictionary>)`, which returns
 * `PyreonParseResult<Self>` — a wrapping `.success` / `.data` member access composes over it. The argument is
 * emitted as a dynamic `[String: Any]` / `Map<String, Any?>` (never a synthesized struct).
 */
export const safeParseExpr: ExprEmitter = {
  // An argument that can be nil as a whole fails (`{ success: false }`), as the web's does, when it is.
  swift: (e, ctx) => {
    const schema = `PyreonZodSchema_${schemaNameOf(e)}`
    const arg = e.args[0]!
    if (!inputMayBeNil(arg, ctx)) return `${schema}.safeParseResult(${swiftSchemaInput(arg, ctx, siteOf(e))})`

    return `((${swiftOptionalSchemaInput(arg, ctx, siteOf(e))}).map { ${schema}.safeParseResult($0) } ?? PyreonParseResult(success: false, data: nil))`
  },
  kotlin: (e, ctx) => {
    const schema = `PyreonZodSchema_${schemaNameOf(e)}`
    const arg = e.args[0]!
    if (!inputMayBeNil(arg, ctx)) return `${schema}.safeParseResult(${kotlinSchemaInput(arg, ctx, siteOf(e))})`

    return `((${kotlinOptionalSchemaInput(arg, ctx, siteOf(e))})?.let { ${schema}.safeParseResult(it) } ?: PyreonParseResult<${schema}>(false, null))`
  },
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
    swift: (e, ctx) => `${fn} { try ${struct(e)}.parse(${swiftParseInput(e.args[0]!, ctx, siteOf(e))}) }`,
    kotlin: (e, ctx) => `${fn} { ${struct(e)}.parse(${kotlinParseInput(e.args[0]!, ctx, siteOf(e))}) }`,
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
