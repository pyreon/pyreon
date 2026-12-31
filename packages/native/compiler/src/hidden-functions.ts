/**
 * Native code calls a function by its bare name: one of a runtime (`compact`), or one of the platform (`max`). What an app
 * declares itself steps aside for them (`own-names.ts`). A prop, and a key of a store or a model, does not: other code
 * knows it by the author's name. Inside the type that has it, it hides the function. In a SwiftUI struct and in a Swift
 * class every bare name is the member's, whatever it is; in Kotlin a member that can be called with as many arguments is,
 * and a function that is handed on (`::compact`) is the member's where the member is a function of its class.
 *
 * So while such a type is written, its members have a mark that the finished code does not have. A bare name without it is
 * the function's: Swift calls one of the platform through its module (`Swift.max`), and any other one stops the build.
 */
import type { EmitTarget, MemberEmitScope } from './emit-context'
import { unwrapOptionalType } from './infer-type'
import { authorsNames, isRuntimeName, ownName } from './own-names'
import type { ComponentIR, ExprIR, TypeIR } from './types'
import { codeOnly, escapeRegExp } from './verbatim-call-warning'

/** The functions of the platform that Swift code calls by their bare names, by the module that has them. */
export const SWIFT_MODULES = {
  Swift: ['abs', 'fatalError', 'max', 'min', 'precondition', 'print', 'stride', 'zip'],
  Foundation: [
    'acos', 'asin', 'atan', 'atan2', 'cbrt', 'ceil', 'cos', 'cosh', 'exp', 'floor', 'hypot', 'log', 'log10', 'log2', 'pow', 'sin', 'sinh', 'sqrt', 'tan',
    'tanh', 'trunc',
  ],
} as const

const MODULE_OF: ReadonlyMap<string, string> = new Map(Object.entries(SWIFT_MODULES).flatMap(([module, names]) => names.map((name) => [name, module] as const)))

/** What a type of the app has under a name of its author. */
interface Member {
  readonly name: string
  /** What a call of it takes, where it can be called. */
  readonly params: readonly TypeIR[] | undefined
  /** It is a function of a class, not a value that holds one. */
  readonly isFunction?: boolean
}

/** The type that has the members, as a message names it. */
interface Owner {
  readonly kind: 'component' | 'class'
  readonly name: string
}

/** A member's name in the code of the type that has it. */
export const memberName = (name: string): string => (isRuntimeName(name) ? ownName(name, true) : name)

const paramsOf = (type: TypeIR): readonly TypeIR[] | undefined => {
  const fn = unwrapOptionalType(type)

  return fn.kind === 'function' ? fn.params.map((param) => param.type) : undefined
}

/** What `emit` writes for `c`, with every function in reach. */
export function componentInReach(c: ComponentIR, target: EmitTarget, emit: (c: ComponentIR) => string): string {
  if (!c.props.some(({ name }) => isRuntimeName(name))) return emit(c)
  const props = c.props.map((p) => ({ ...p, name: memberName(p.name) }))
  const reads = readsOfProps(c)
  for (const read of reads) read.property = memberName(read.property)
  try {
    const members = c.props.map(({ name, type }): Member => ({ name, params: paramsOf(type) }))

    return inReach(emit({ ...c, props }), members, target, { kind: 'component', name: c.name })
  } finally {
    for (const read of reads) read.property = authorsNames(read.property)
  }
}

/** What a plugin wrote for the class of `scope`, with every function in reach. A scope that only types an expression gives no code. */
export function scopeInReach<T>(code: T, { name, declarations }: MemberEmitScope, target: EmitTarget): T {
  if (!Array.isArray(code)) return code
  const members = declarations.flatMap((d): Member[] => {
    if (!('name' in d) || typeof d.name !== 'string') return []

    const own = authorsNames(d.name)
    if (d.kind === 'function') return [{ name: own, params: d.params.map(({ type }) => type), isFunction: true }]

    return [{ name: own, params: d.kind === 'signal' ? paramsOf(d.type) : undefined }]
  })
  const owner: Owner = { kind: 'class', name: name.replace(/^Pyreon[A-Z]\w*?_/, '') }

  return code.map((part: unknown) => (typeof part === 'string' ? inReach(part, members, target, owner) : part)) as T
}

/** Every `props.x` of a component. */
function readsOfProps(c: ComponentIR): Extract<ExprIR, { kind: 'member' }>[] {
  const found: Extract<ExprIR, { kind: 'member' }>[] = []
  const seen = new Set<object>()
  const visit = (node: unknown): void => {
    if (node === null || typeof node !== 'object' || seen.has(node)) return
    seen.add(node)
    const { kind, object } = node as ExprIR & { object?: ExprIR }
    if (kind === 'member' && object?.kind === 'identifier' && object.name === c.propsParamName) found.push(node as Extract<ExprIR, { kind: 'member' }>)
    for (const one of Object.values(node)) visit(one)
  }
  if (c.propsParamName !== undefined) visit([c.decls, c.returnExpr])

  return found
}

function inReach(code: string, members: readonly Member[], target: EmitTarget, owner: Owner): string {
  let out = code
  for (const member of members) {
    if (!isRuntimeName(member.name)) continue
    const hidden = target === 'swift' ? usesInSwift(out, member.name) : callsTakenInKotlin(out, member)
    if (hidden.length === 0) continue
    const module = target === 'swift' ? MODULE_OF.get(member.name) : undefined
    if (module === undefined) {
      const kind = owner.kind === 'component' ? 'prop' : 'key'
      throw new Error(
        `[Pyreon] The ${kind} \`${ownName(member.name, true)}\` of \`${owner.name}\` hides the function \`${member.name}\` that it uses: native code has one name for both. Give the ${kind} another name.`,
      )
    }
    for (const at of hidden.reverse()) out = `${out.slice(0, at)}${module}.${out.slice(at)}`
  }

  return out
}

/** Where `code` has the bare `name`: not a member, not the label of an argument, and not where a class declares it. */
const usesInSwift = (code: string, name: string): number[] =>
  [...codeOnly(code).matchAll(new RegExp(`(?<![\\w.$\`]|\\b(?:func|let|var) )${escapeRegExp(name)}(?![\\w$:\`])`, 'g'))].map(({ index }) => index)

/** Where Kotlin `code` calls `name` with what the member takes, or hands on the member (`::compact`). */
function callsTakenInKotlin(code: string, { name, params, isFunction }: Member): number[] {
  const text = codeOnly(code)
  const uses = text.matchAll(new RegExp(`(?<![\\w.$\`]|\\bfun )${escapeRegExp(name)}(?![\\w$\`])`, 'g'))

  return [...uses].flatMap(({ index }) => {
    if (text.startsWith('::', index - 2)) return isFunction === true ? [index] : []
    const call = callAt(code, text, index + name.length)
    if (params === undefined || call?.count !== params.length) return []

    return call.lambda && paramsOf(params.at(-1)!) === undefined ? [] : [index]
  })
}

/** The arguments of the call that goes on at `at`, and whether the last one is a lambda after it. `undefined`: it is no call. */
function callAt(code: string, text: string, at: number): { readonly count: number; readonly lambda: boolean } | undefined {
  const open = /^(?:<[^()]*?>)?\(/.exec(text.slice(at))
  const hasLambda = (from: number): boolean => /^ ?\{/.test(text.slice(from))
  if (open === null) return hasLambda(at) ? { count: 1, lambda: true } : undefined
  const start = at + open[0].length
  let depth = 0
  let count = 1
  let end = start
  for (; end < text.length && (depth > 0 || text[end] !== ')'); end++) {
    const sign = text[end]!
    if ('([{'.includes(sign)) depth++
    else if (')]}'.includes(sign)) depth--
    else if (sign === ',' && depth === 0) count++
  }
  if (code.slice(start, end).trim() === '') count = 0
  const lambda = hasLambda(end + 1)

  return { count: lambda ? count + 1 : count, lambda }
}
