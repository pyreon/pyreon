/**
 * The ORIGINAL string of a string-literal-union value, for a position whose native type is `String` / `[String]`
 * (`EmitContext.asString`).
 *
 * `type Lang = 'en' | 'pt-BR'` is a native enum (`emitSwiftEnum` / `emitKotlinEnum`), but on the web a `Lang` value
 * IS the string. A library function that takes strings (`matchLocale(requested, supported: string[], default)`) is
 * handed a `Lang[]` there, and natively that is a `[Lang]` / `List<Lang>`: it does not convert. This reads such a
 * value as the strings TypeScript sees:
 *
 * - a value whose strings are known at COMPILE time (a literal, a list of literals, or a `const` holding one, through
 *   parens) is written as those string literals: no run-time read of the enum at all;
 * - any other enum value reads its raw string at run time: `.rawValue` on both targets (`enumRawValue` in
 *   `enum-string.ts`: Swift's `RawRepresentable`, the property Kotlin's `enum class X(val rawValue: String)` declares).
 *   Never Kotlin's `.name`: an entry is renamed when Kotlin cannot name the value (`'pt-br.v2'`), so its name is not
 *   the string.
 *
 * An optional enum gives an optional string (`role?.rawValue`). Where a value is a union in one branch and a String in
 * another (`flag ? role : 'none'`, `role ?? 'none'`), each branch is read on its own, so all are Strings. Anything else
 * (a String, a `string[]`) is emitted as it is.
 *
 * This is the ONE place a plugin's String parameter reads a union value. `native-i18n-match-union-executes.test.ts`
 * compiles the emit against the real `PyreonLocales` runtimes and RUNS it with a renamed member, so a read that
 * returns an entry name fails there.
 */
import { asStringExpr, enumRawValue } from './enum-string'
import { inferType } from './infer-type'
import type { InferenceCtx } from './infer-type'
import type { ExprIR, TypeIR } from './types'

export interface EnumRawStringEnv {
  readonly target: 'swift' | 'kotlin'
  /** Whether a type names one of the file's string-literal-union enums (a bare, non-optional `typeRef`). */
  isEnum(type: TypeIR): boolean
  inferType(e: ExprIR): TypeIR
  /** The initializer of the `const` an identifier refers to (component value-const, then module const), unless shadowed. */
  constInit(name: string): ExprIR | undefined
  expr(e: ExprIR): string
  stringLiteral(value: string): string
}

/** The strings `e` holds at compile time: one for a string, a list for a list; `undefined` when not all are known. */
function compileTimeStrings(e: ExprIR, env: EnumRawStringEnv, seen: ReadonlySet<string> = new Set()): string | string[] | undefined {
  if (e.kind === 'paren') return compileTimeStrings(e.inner, env, seen)
  if (e.kind === 'literal') return typeof e.value === 'string' ? e.value : undefined
  if (e.kind === 'template') return e.exprs.length === 0 ? e.quasis.join('') : undefined
  if (e.kind === 'identifier') {
    if (seen.has(e.name)) return undefined
    const init = env.constInit(e.name)
    return init === undefined ? undefined : compileTimeStrings(init, env, new Set([...seen, e.name]))
  }
  if (e.kind === 'array') {
    const out: string[] = []
    for (const element of e.elements) {
      const value = compileTimeStrings(element, env, seen)
      if (typeof value !== 'string') return undefined
      out.push(value)
    }

    return out
  }

  return undefined
}

/** `Lang | undefined`, `Lang | null` or both. */
function isOptionalEnum({ branches }: Extract<TypeIR, { kind: 'union' }>, env: EnumRawStringEnv): boolean {
  const values = branches.filter((b) => b.kind !== 'null' && b.kind !== 'undefined')

  return values.length === 1 && values.length < branches.length && env.isEnum(values[0]!)
}

/**
 * A value that is a union in one branch and a String in another, with its union branches read as strings: `flag ? role :
 * 'none'` is `flag ? role.rawValue : 'none'`, also in parens and nested. `undefined` when it is all one of the two. The
 * type of such a value says nothing: `role ?? 'none'` is typed as the union, although `none` is no case of it.
 */
function mixedAsStrings(e: ExprIR, env: EnumRawStringEnv): ExprIR | undefined {
  const isNil = (b: ExprIR): boolean => b.kind === 'literal' && b.value === null
  let unions = 0
  let others = 0
  const read = (b: ExprIR): ExprIR => {
    if (b.kind === 'paren') return { ...b, inner: read(b.inner) }
    if (b.kind === 'ternary') return { ...b, then: read(b.then), otherwise: read(b.otherwise) }
    if (b.kind === 'logical' && b.op === '??') return { ...b, left: read(b.left), right: read(b.right) }
    const type = env.inferType(b)
    const isOptional = type.kind === 'union' && isOptionalEnum(type, env)
    if (isOptional || env.isEnum(type)) {
      unions++
      // `String(b)` would make a text of a nil too.
      return isOptional ? { kind: 'member', object: b, property: 'rawValue', optional: true } : asStringExpr(b)
    }
    if (!isNil(b)) others++

    return b
  }
  const strings = read(e)

  return unions > 0 && others > 0 ? strings : undefined
}

/** `e` as the String (or list of Strings) TypeScript reads it: see the module comment. */
export function emitEnumAsString(e: ExprIR, env: EnumRawStringEnv): string {
  const mixed = mixedAsStrings(e, env)
  if (mixed !== undefined) return env.expr(mixed)
  const type = env.inferType(e)
  if (type.kind === 'union' && isOptionalEnum(type, env)) return enumRawValue(env.expr(e), true)
  const single = env.isEnum(type)
  const list = type.kind === 'array' && env.isEnum(type.element)
  if (!single && !list) return env.expr(e)
  const known = compileTimeStrings(e, env)
  if (single) return typeof known === 'string' ? env.stringLiteral(known) : enumRawValue(env.expr(e), false)
  if (Array.isArray(known)) {
    const items = known.map((s) => env.stringLiteral(s)).join(', ')
    return env.target === 'swift' ? `[${items}]` : `listOf(${items})`
  }
  const emitted = env.expr(e)
  const receiver = /^[A-Za-z_$][\w$]*$/.test(emitted) ? emitted : `(${emitted})`

  return env.target === 'swift' ? `${receiver}.map { $0.rawValue }` : `${receiver}.map { it.rawValue }`
}

/** Whether a type names one of the file's enums (a bare, non-optional `typeRef`). */
export function namesFileEnum(type: TypeIR, enums: ReadonlyMap<string, unknown>): boolean {
  return type.kind === 'typeRef' && type.args.length === 0 && enums.has(type.name)
}

/** What an emitter hands {@link emitEnumAsString}: its file's enums, inference ctx and `const` initializers. */
export function enumRawStringEnv(input: {
  readonly target: 'swift' | 'kotlin'
  readonly enums: ReadonlyMap<string, ReadonlySet<string>>
  readonly infer: InferenceCtx
  readonly componentConsts: ReadonlyMap<string, ExprIR>
  readonly moduleConsts: ReadonlyMap<string, ExprIR>
  readonly expr: (e: ExprIR) => string
  readonly stringLiteral: (value: string) => string
}): EnumRawStringEnv {
  const { infer } = input
  return {
    target: input.target,
    isEnum: (type) => namesFileEnum(type, input.enums),
    inferType: (e) => inferType(e, infer),
    // A narrower binding of the same name (a callback local, a signal, a computed, a prop, a component const that is
    // not value-shaped) hides the const, as in JS.
    constInit: (name) => {
      if (infer.locals.has(name) || infer.signals.has(name) || infer.computeds.has(name) || infer.props?.has(name)) return undefined
      const own = input.componentConsts.get(name)
      if (own !== undefined) return own

      return infer.valueConsts.has(name) ? undefined : input.moduleConsts.get(name)
    },
    expr: input.expr,
    stringLiteral: input.stringLiteral,
  }
}
