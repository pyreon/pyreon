// A service method's arguments, built as its declared parameter types (`ServiceDescriptor.methodParams`).
//
// The web passes plain objects and closures: `pay.connect(() => ({ purchase, restore }))`. The runtimes take nominal
// types: Swift `connect(register: () -> PyreonPaymentActions)`, Kotlin `connect(register: () -> PyreonPaymentActions)`.
// Without the parameter's type the object literal had no contextual type, so it went down the anonymous-struct path
// (a tuple, never the runtime's struct) and the call built on neither target. A service declares each method's
// parameters, and the runtime structs they name (`ServiceDescriptor.structs`, the fields in initialiser order); an
// argument is then built field by field: an object literal as the struct, a closure that returns one as a closure
// whose body builds it. Any other argument for a struct parameter cannot be built here and is named.

import type { RuntimeStruct, ServiceDescriptor, ServiceParam } from './services'
import type { ExprIR, TypeIR } from './types'

/** What the emitter lends: its typed emit of a value, and its spelling of a closure's head. */
export interface ServiceArgumentEmit {
  readonly target: 'swift' | 'kotlin'
  /** The value emitted against an expected type (enum funnel, Double literals, closure typing). */
  readonly against: (expected: TypeIR, value: ExprIR) => string
  /** `{ a, b in` / `{ a, b ->` (or `{` for no parameters), with the target's identifier spelling. */
  readonly closureHead: (params: readonly string[]) => string
  readonly warn: (message: string) => void
}

function bare(e: ExprIR): ExprIR {
  let x = e
  while (x.kind === 'paren') x = x.inner

  return x
}

const structNamed = (svc: ServiceDescriptor, t: TypeIR): RuntimeStruct | undefined =>
  t.kind === 'typeRef' && t.args.length === 0 ? svc.structs?.find((s) => s.name === t.name) : undefined

/**
 * The argument list of `<receiver>.<method>(args)` built against the method's declared parameters, or undefined when
 * the service declares none for it (the call emits as before). An argument that cannot be built is named and emitted
 * as written.
 */
export function serviceCallArguments(
  svc: ServiceDescriptor,
  call: string,
  method: string,
  args: readonly ExprIR[],
  emit: ServiceArgumentEmit,
): string[] | undefined {
  const params = svc.methodParams?.[method]
  if (params === undefined) return undefined

  return args.map((a, i) => {
    const p: ServiceParam | undefined = params[i]
    if (p === undefined) return emit.against({ kind: 'unknown' }, a)
    const value = argumentFor({ svc, call: `${call}(…)`, index: i, emit }, p.type, a) ?? emit.against(p.type, a)
    const label = emit.target === 'swift' && p.swiftLabel !== undefined ? `${p.swiftLabel}: ` : ''

    return `${label}${value}`
  })
}

/** Where an argument is built: the service, the call as the warning names it, the argument's position and the emitter. */
interface ArgumentSite {
  readonly svc: ServiceDescriptor
  readonly call: string
  readonly index: number
  readonly emit: ServiceArgumentEmit
}

/** The argument built as a declared struct, or a closure returning one; undefined when the type names neither. */
function argumentFor(site: ArgumentSite, t: TypeIR, a: ExprIR): string | undefined {
  const { svc, call, index, emit } = site
  const struct = structNamed(svc, t)
  if (struct !== undefined) return structValue(site, struct, a)
  const result = t.kind === 'function' ? structNamed(svc, t.returnType) : undefined
  if (t.kind !== 'function' || result === undefined) return undefined
  const fn = bare(a)
  const body = fn.kind === 'arrow' && (fn.stmts === undefined || fn.stmts.length === 0) ? bare(fn.body) : undefined
  if (fn.kind !== 'arrow' || body === undefined || body.kind !== 'object') {
    emit.warn(unbuildable(call, index, `a closure that returns an object literal (\`() => ({ … })\`) of \`${result.name}\``))

    return undefined
  }
  const built = structValue(site, result, body)

  return built === undefined ? undefined : `${emit.closureHead(fn.params)} ${built} }`
}

/** `Name(field: value, …)` in the struct's field order; a missing optional field is left to the initialiser's default. */
function structValue(site: ArgumentSite, struct: RuntimeStruct, a: ExprIR): string | undefined {
  const { call, index, emit } = site
  const lit = bare(a)
  if (lit.kind !== 'object' || (lit.spreads?.length ?? 0) > 0) {
    emit.warn(unbuildable(call, index, `an object literal of \`${struct.name}\` written at the call`))

    return undefined
  }
  const unknown = lit.fields.filter((f) => !struct.fields.some((s) => s.name === f.name)).map((f) => `\`${f.name}\``)
  const missing = struct.fields.filter((s) => s.optional !== true && !lit.fields.some((f) => f.name === s.name)).map((s) => `\`${s.name}\``)
  if (unknown.length > 0 || missing.length > 0) {
    const why = [unknown.length > 0 ? `has no field ${unknown.join(', ')}` : '', missing.length > 0 ? `needs ${missing.join(', ')}` : '']
      .filter((x) => x !== '')
      .join(' and ')
    emit.warn(unbuildable(call, index, `an object literal of \`${struct.name}\`, which ${why}`))

    return undefined
  }
  const sep = emit.target === 'swift' ? ':' : ' ='
  const parts = struct.fields.flatMap((s) => {
    const f = lit.fields.find((x) => x.name === s.name)
    if (f === undefined) return []
    const value = argumentFor(site, s.type, f.value) ?? emit.against(s.type, f.value)

    return [`${s.name}${sep} ${value}`]
  })

  return `${struct.name}(${parts.join(', ')})`
}

export function unbuildable(call: string, index: number, wanted: string): string {
  return (
    `Argument ${index + 1} of \`${call}\` is built as a native runtime type, so it must be ${wanted}. This one is not, ` +
    `so it is passed as written, which does not build on iOS or Android. Write it inline at the call.`
  )
}
