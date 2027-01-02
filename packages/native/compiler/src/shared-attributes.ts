import { typeIsOptional } from './infer-type'
import type { AttrIR, ExprIR, TypeIR } from './types'

/** The roles that iOS and Android have, by the names of the web (`role`) and by those of `accessibilityRole`. */
export const NATIVE_ROLES: Readonly<Record<string, NativeRole>> = { button: 'button', header: 'header', heading: 'header', image: 'image', img: 'image' }

export type NativeRole = 'button' | 'header' | 'image'

/** What `accessibilityRole` asks for: one role or none, a choice, or a text that is known when the app runs. */
export type RoleChoice =
  | { readonly role: NativeRole | undefined }
  | { readonly cond: ExprIR; readonly then: RoleChoice; readonly otherwise: RoleChoice }
  | { readonly text: ExprIR }

/** The value of the attribute `name`. */
export function attributeValue(e: Extract<ExprIR, { kind: 'jsx-element' }>, name: string): ExprIR | undefined {
  const attr = e.attrs.find((a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === name)

  return attr?.value
}

type TypeOf = (value: ExprIR) => TypeIR

const MISSING: ExprIR = { kind: 'literal', value: null }

/** Whether `value` is written as `undefined` or `null`: the attribute is not there, as in a browser. */
export const isWrittenMissing = (value: ExprIR): boolean => value.kind === 'literal' && value.value === null

/** Whether `value` can be missing when the app runs. A value whose type is not known can. */
export function canBeMissing(value: ExprIR, typeOf: TypeOf): boolean {
  const type = typeOf(value)

  return type.kind === 'unknown' || typeIsOptional(type)
}

/** `value` as one side of `==`, which binds tighter than a choice. */
const grouped = (value: ExprIR): ExprIR => (value.kind === 'ternary' || value.kind === 'logical' ? { kind: 'paren', inner: value } : value)

const isMissing = (value: ExprIR): ExprIR => ({ kind: 'comparison', op: '==', left: grouped(value), right: MISSING })

/** What the emitters write for a value of `role`: see `RoleChoice`. */
export function roleOf(value: ExprIR, typeOf: TypeOf): RoleChoice {
  if (value.kind === 'paren') return roleOf(value.inner, typeOf)
  if (value.kind === 'ternary') return { cond: value.cond, then: roleOf(value.then, typeOf), otherwise: roleOf(value.otherwise, typeOf) }
  if (value.kind === 'literal') return { role: NATIVE_ROLES[String(value.value)] }
  if (value.kind === 'logical' && value.op === '??') {
    const first = roleOf(value.left, typeOf)

    return canBeMissing(value.left, typeOf) ? { cond: isMissing(value.left), then: roleOf(value.right, typeOf), otherwise: first } : first
  }

  // `role()` may be missing or a case of a union: as a text it is what the web writes into the page.
  return { text: { kind: 'template', quasis: ['', ''], exprs: [value] } }
}

/** `value` as the question whether the element is hidden: the web hides for `true` and for the text "true" only. */
export function hiddenWhen(value: ExprIR, typeOf: TypeOf): ExprIR {
  if (value.kind === 'paren') return hiddenWhen(value.inner, typeOf)
  if (value.kind === 'literal') return { kind: 'literal', value: String(value.value) === 'true' }
  // Each side has a type of its own (`open() ? 'true' : undefined`), so each is asked alone.
  if (value.kind === 'ternary') return { ...value, then: hiddenWhen(value.then, typeOf), otherwise: hiddenWhen(value.otherwise, typeOf) }
  // `open() && 'true'`
  if (value.kind === 'logical' && value.op !== '??' && typeOf(value.left).kind === 'boolean') return { ...value, right: hiddenWhen(value.right, typeOf) }
  const type = typeOf(value)
  if (type.kind === 'boolean') return value
  if (value.kind === 'logical' && value.op === '??') {
    const first = hiddenWhen(value.left, typeOf)

    return canBeMissing(value.left, typeOf) ? { kind: 'ternary', cond: isMissing(value.left), then: hiddenWhen(value.right, typeOf), otherwise: first } : first
  }
  const kinds = type.kind === 'union' ? type.branches.map((branch) => branch.kind) : [type.kind]
  const isText = !kinds.includes('boolean') && !kinds.includes('unknown')

  return { kind: 'comparison', op: '==', left: grouped(value), right: { kind: 'literal', value: isText ? 'true' : true }, strict: true }
}
