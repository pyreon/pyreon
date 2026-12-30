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

export function roleOf(value: ExprIR): RoleChoice {
  if (value.kind === 'paren') return roleOf(value.inner)
  if (value.kind === 'ternary') return { cond: value.cond, then: roleOf(value.then), otherwise: roleOf(value.otherwise) }
  if (value.kind === 'literal') return { role: NATIVE_ROLES[String(value.value)] }

  // `role()` may be missing or a case of a union: as a text it is what the web writes into the page.
  return { text: { kind: 'template', quasis: ['', ''], exprs: [value] } }
}

/** `value` of the type `type` as the question whether the element is hidden: the web hides for `true` and for the text "true" only. */
export function hiddenWhen(value: ExprIR, type: TypeIR): ExprIR {
  if (type.kind === 'boolean') return value
  const kinds = type.kind === 'union' ? type.branches.map((branch) => branch.kind) : [type.kind]
  const isText = !kinds.includes('boolean') && !kinds.includes('unknown')

  return { kind: 'comparison', op: '==', left: value, right: { kind: 'literal', value: isText ? 'true' : true }, strict: true }
}
