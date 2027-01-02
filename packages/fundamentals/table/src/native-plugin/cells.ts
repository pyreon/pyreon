// What the engine of a table sorts and filters by: a `PyreonCell` for each value, as the web's `compareValues` and default
// filter read it from `unknown`. A number is a number, a `Date` its time, nothing is an empty cell, and everything else is
// its JS text (`String(value)`).

import { madeIdentifier, type DeclEmitter, type ExprIR, type TypeIR } from '@pyreon/native-compiler/plugin-api'

export type Target = 'swift' | 'kotlin'
export type Emit = Parameters<DeclEmitter['swift']>[1]

/** `T` and whether it is nullable, for `T | null` / `T | undefined`; any other type as itself. */
function nullable(type: TypeIR | undefined): { inner: TypeIR | undefined; optional: boolean } {
  if (type?.kind !== 'union') return { inner: type, optional: false }
  const rest = type.branches.filter((b) => b.kind !== 'null' && b.kind !== 'undefined')

  return rest.length === 1 && rest.length < type.branches.length ? { inner: rest[0], optional: true } : { inner: type, optional: false }
}

/** `item` with a number that no closure around it uses: an array of arrays does not hide its own element. */
const nameAt = (depth: number): string => `__c${depth}`

/**
 * The JS text of a value (`String(value)`), by its type; `undefined` when the type does not tell it. A boolean is `true` /
 * `false`, an array is its elements' texts joined by `,` (an absent element is empty), and an object is `[object Object]`.
 */
function jsText(target: Target, type: TypeIR | undefined, value: string, ctx: Emit, depth: number): string | undefined {
  const swift = target === 'swift'
  if (type?.kind === 'string') return value
  if (type?.kind === 'number') return isDate(type) ? undefined : `pyreonNumberString(${value})`
  if (type?.kind === 'boolean') return swift ? `String(${value})` : `(${value}).toString()`
  if (type?.kind === 'array') return arrayText(target, type.element, value, ctx, depth)
  if (type?.kind === 'object' || (type?.kind === 'typeRef' && ctx.rowFields(type).length > 0)) return '"[object Object]"'

  return type !== undefined && isStringEnum(type, ctx) ? `${/^[\w$.]+$/.test(value) ? value : `(${value})`}.rawValue` : undefined
}

/** The JS text of an array: its elements' texts joined by `,`, an absent element empty. */
function arrayText(target: Target, element: TypeIR, value: string, ctx: Emit, depth: number): string | undefined {
  const swift = target === 'swift'
  const { inner, optional } = nullable(element)
  const item = nameAt(depth)
  const present = optional ? nameAt(depth + 1) : item
  const some = jsText(target, inner, present, ctx, depth + (optional ? 2 : 1))
  if (some === undefined) return undefined
  if (swift) return `(${value}).map { ${item} in ${optional ? `${item}.map { ${present} in ${some} } ?? ""` : some} }.joined(separator: ",")`

  return `(${value}).joinToString(",") { ${item} -> ${optional ? `${item}?.let { ${present} -> ${some} } ?: ""` : some} }`
}

/**
 * Whether `type` is a string-literal union or a string `enum`: an enum natively, but the string itself on the web. Asked
 * of the compiler's own String-position rule (`EmitContext.asString`), so the table reads such a value exactly where
 * every other String position does: its raw value, never the native case name.
 */
function isStringEnum(type: TypeIR, ctx: Emit): boolean {
  if (type.kind !== 'typeRef') return false
  const probe = madeIdentifier('__pyreonEnumProbe')

  return ctx.withBindings([{ name: probe.name, type }], () => ctx.asString(probe) !== ctx.expr(probe))
}

/** A `Date`: epoch milliseconds natively. */
const isDate = (type: TypeIR | undefined): boolean => type?.kind === 'number' && (type as { date?: boolean }).date === true

/** A cell for a value that is present. One whose type does not tell its text is looked at when the app runs. */
function presentCell(target: Target, type: TypeIR | undefined, value: string, ctx: Emit): string {
  const swift = target === 'swift'
  if (isDate(type)) return swift ? `PyreonCell.date(Double(${value}))` : `PyreonCell.Date((${value}).toDouble())`
  if (type?.kind === 'number') return swift ? `PyreonCell.number(Double(${value}))` : `PyreonCell.Num((${value}).toDouble())`
  const text = jsText(target, type, value, ctx, 0)
  if (text === undefined) return `PyreonCell.of(${value})`

  return swift ? `PyreonCell.string(${text})` : `PyreonCell.Str(${text})`
}

/**
 * The cell of a value of type `type`. `otherwise` is the cell to use when the value is absent (`a ?? b`); without it an
 * absent value is the empty cell.
 */
export function cell(target: Target, type: TypeIR | undefined, expr: string, ctx: Emit, otherwise?: string): string {
  const { inner, optional } = nullable(type)
  const swift = target === 'swift'
  if (!optional) {
    // The two scalar forms keep their short spelling (`.string(x)`), which is what a plain column emits.
    if (inner?.kind === 'string') return swift ? `.string(${expr})` : `PyreonCell.Str(${expr})`
    if (inner?.kind === 'number' && !isDate(inner)) return swift ? `.number(Double(${expr}))` : `PyreonCell.Num((${expr}).toDouble())`

    // A value whose type is not known may be absent, and then the other one counts.
    if (otherwise !== undefined && (inner === undefined || inner.kind === 'unknown')) {
      return swift ? `{ (value: Any?) in value.map { PyreonCell.of($0) } ?? ${otherwise} }(${expr})` : `(${expr})?.let { PyreonCell.of(it) } ?: ${otherwise}`
    }

    return presentCell(target, inner, expr, ctx)
  }
  const some = presentCell(target, inner, swift ? '$0' : 'it', ctx)
  // Every present value has the same text (an object).
  const present = swift && !some.includes('$0') ? `_ in ${some}` : some
  const none = otherwise ?? (swift ? '.none' : 'PyreonCell.None')

  return swift ? `(${expr}).map { ${present} } ?? ${none}` : `(${expr})?.let { ${some} } ?: ${none}`
}

/**
 * The cell of an accessor's BODY. Two shapes have no single native type but a plain meaning cell by cell, so they are
 * built from their parts: `a ?? b` (the cell of `a`, or of `b` when `a` is absent — `r.score ?? '-'` is a number or a
 * string) and `c ? a : b` on a boolean test.
 */
export function bodyCell(target: Target, body: ExprIR, ctx: Emit): string {
  if (body.kind === 'paren') return bodyCell(target, body.inner, ctx)
  const swift = target === 'swift'
  if (body.kind === 'logical' && body.op === '??') {
    return cell(target, ctx.inferType(body.left), ctx.expr(body.left, 4), ctx, explicit(target, bodyCell(target, body.right, ctx)))
  }
  if (body.kind === 'ternary' && ctx.inferType(body.cond).kind === 'boolean') {
    const a = explicit(target, bodyCell(target, body.then, ctx))
    const b = explicit(target, bodyCell(target, body.otherwise, ctx))
    const test = ctx.expr(body.cond, 4)

    return swift ? `((${test}) ? ${a} : ${b})` : `(if (${test}) ${a} else ${b})`
  }

  return cell(target, ctx.inferType(body), ctx.expr(body, 4), ctx)
}

/** A Swift cell written with its type (`PyreonCell.string(…)`), for a position where `.string(…)` has no context. */
export function explicit(target: Target, code: string): string {
  return target === 'swift' && code.startsWith('.') ? `PyreonCell${code}` : code
}
