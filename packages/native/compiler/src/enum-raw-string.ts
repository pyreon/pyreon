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
 * - any other enum value reads its raw string at run time: Swift `.rawValue` (the enum declares the original string
 *   whenever its case name differs); Kotlin a `when` over the union's members, mapping each entry (spelled by the same
 *   `kotlinEnumEntry` the declaration uses) to its member string. Not `.name`: an entry Kotlin cannot name keeps a
 *   mangled name (`'pt-br.v2'` is the entry `ptBr_v2`), so its name is not the string.
 *
 * Anything else (a String, a `string[]`, an optional) is emitted as it is.
 *
 * This is the ONE place a plugin's String parameter reads a union value. A change to how the enums are declared (PR
 * #4989 declares `enum class X(val rawValue: String)` with renamed entries) must change the run-time read here (to
 * `.rawValue` on both targets); `native-i18n-match-union-executes.test.ts` compiles the emit against the real
 * `PyreonLocales` runtimes and RUNS it with a mangled member, so a read that returns an entry name fails there.
 */
import { kotlinEnumEntry } from './identifier-safety'
import { inferType } from './infer-type'
import { findFunctionLowering } from './registry-lookup'
import type { InferenceCtx } from './infer-type'
import type { ExprIR, TypeIR } from './types'

export interface EnumRawStringEnv {
  readonly target: 'swift' | 'kotlin'
  /** The members of the string-literal union a type names, when it names one of the file's enums. */
  enumCases(type: TypeIR): { readonly name: string; readonly cases: readonly string[] } | undefined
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

/** The run-time raw string of the enum value spelled `emitted`. */
function rawOf(emitted: string, union: { readonly name: string; readonly cases: readonly string[] }, env: EnumRawStringEnv): string {
  if (env.target === 'swift') return `${/^[A-Za-z_$][\w$]*$/.test(emitted) ? emitted : `(${emitted})`}.rawValue`
  const arms = union.cases.map((c) => `${union.name}.${kotlinEnumEntry(c)} -> ${env.stringLiteral(c)}`).join('; ')

  return `when (${emitted}) { ${arms} }`
}

/** `e` as the String (or list of Strings) TypeScript reads it: see the module comment. */
export function emitEnumAsString(e: ExprIR, env: EnumRawStringEnv): string {
  const type = env.inferType(e)
  const single = env.enumCases(type)
  const list = type.kind === 'array' ? env.enumCases(type.element) : undefined
  if (single === undefined && list === undefined) return env.expr(e)
  const known = compileTimeStrings(e, env)
  if (single !== undefined) return typeof known === 'string' ? env.stringLiteral(known) : rawOf(env.expr(e), single, env)
  if (Array.isArray(known)) {
    const items = known.map((s) => env.stringLiteral(s)).join(', ')
    return env.target === 'swift' ? `[${items}]` : `listOf(${items})`
  }
  const emitted = env.expr(e)
  const receiver = /^[A-Za-z_$][\w$]*$/.test(emitted) ? emitted : `(${emitted})`

  return env.target === 'swift' ? `${receiver}.map { $0.rawValue }` : `${receiver}.map { pyreonEnum -> ${rawOf('pyreonEnum', list!, env)} }`
}

/** The union a type names, from the file's enums (a bare, non-optional `typeRef`). */
export function enumCasesOf(
  type: TypeIR,
  enums: ReadonlyMap<string, readonly string[]>,
): { readonly name: string; readonly cases: readonly string[] } | undefined {
  if (type.kind !== 'typeRef' || type.args.length > 0) return undefined
  const cases = enums.get(type.name)

  return cases === undefined ? undefined : { name: type.name, cases }
}

/** What an emitter hands {@link emitEnumAsString}: its file's enums, inference ctx and `const` initializers. */
export function enumRawStringEnv(input: {
  readonly target: 'swift' | 'kotlin'
  readonly enums: ReadonlyMap<string, readonly string[]>
  readonly infer: InferenceCtx
  readonly componentConsts: ReadonlyMap<string, ExprIR>
  readonly moduleConsts: ReadonlyMap<string, ExprIR>
  readonly expr: (e: ExprIR) => string
  readonly stringLiteral: (value: string) => string
}): EnumRawStringEnv {
  const { infer } = input
  return {
    target: input.target,
    enumCases: (type) => enumCasesOf(type, input.enums),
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

/**
 * A library call that returns a String (`matchLocale(…)`, whose `FunctionLowering.returns` is `string`) written into a
 * signal typed by a string union (`lang.set(matchLocale(…))` with `signal<Lang>`). On the web the string IS a `Lang`;
 * natively `Lang` is an enum and a String does not convert to it, so swiftc rejects the line (kotlinc too, except a
 * seed whose type Kotlin infers, which then turns the signal into a String). Until the
 * compiler converts a String at a union-typed position (a raw-value lookup), the build names the site and says what
 * compiles today. `undefined` for anything else (a literal is the case, and is converted already).
 */
export function stringCallIntoEnumWarning(
  value: ExprIR,
  enumName: string,
  site: string,
  isLocal: (name: string) => boolean,
): string | undefined {
  let v = value
  while (v.kind === 'paren') v = v.inner
  if (v.kind !== 'call' || v.callee.kind !== 'identifier' || isLocal(v.callee.name)) return undefined
  const fn = findFunctionLowering(v.callee.name)
  if (fn?.lowering.returns?.kind !== 'string') return undefined
  const call = `\`${fn.claimed}(…)\``

  return `${call} returns a string, and ${site} writes it into a signal typed as the union ${enumName}. Natively ${enumName} is an enum (Swift \`enum ${enumName}: String\`, Kotlin \`enum class ${enumName}\`) and a String does not convert to it, so the native build fails here (swiftc always; kotlinc too, unless the signal's type is inferred from this value, which then makes it a String everywhere it is read). What works today: type the signal as \`string\` (\`signal<string>(…)\`): it holds the same string as on the web.`
}
