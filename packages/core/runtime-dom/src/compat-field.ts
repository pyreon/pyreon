/** What a compat layer writes to an element, and the fields of a form: what they show, and what the last render wants. */
import type { Props } from '@pyreon/core'
import { applyProp } from './props'

/** The position of an element, as `compat-instance.ts` has it. */
interface Position {
  n: Node | null
  /** The props of the last render. */
  p: Props | null
}

/** What is read from an `<input>`, a `<textarea>` and a `<select>`. */
export interface Field extends Element {
  value: string
  defaultValue: string
  checked: boolean
  type: string
  options: Iterable<HTMLOptionElement>
}

/** Fields with a `value` and a handler for what is typed: the position knows the value of the last render. */
const fields = new WeakMap<Node, Position>()

/** The `value` may come with a later render. One that went is `undefined` in the last render: the text is the user's. */
export function keepField(s: Position): void {
  if (s.p!.value != null && s.p!.onInput) fields.set(s.n!, s)
}

/** A field shows the `value` of the last render again, whatever the user made of it. */
export function showValue(el: Node): void {
  const value = fields.get(el)?.p?.value
  if (value != null && typeof value !== 'function' && !shows(el as Field, value)) writeProp(el as Field, 'value', value)
}

const isList = (el: Element, value: unknown): value is unknown[] =>
  Array.isArray(value) && (el as Field).type === 'select-multiple'

/** As in React, `1.0` in a number field is the number 1: the user may go on with `1.05`. A text is compared as one. */
export function shows(el: Field, value: unknown): boolean {
  if (typeof value === 'number' && el.type === 'number' && el.value !== '') return +el.value === value

  return (el.value as unknown) === value || (el.value === String(value) && !isList(el, value))
}

/** React, Preact and Vue take the attribute away with the class. The renderer writes an empty one. */
export const isNoClass = (key: string, value: unknown): boolean => (value == null || value === false) && /^class(Name)?$/.test(key)

/** `applyProp`, an element without a class, and a list as the value of a `<select multiple>`. */
export function writeProp(el: Element, key: string, value: unknown): (() => void) | null {
  if (isNoClass(key, value)) {
    el.removeAttribute('class')

    return null
  }
  if (key !== 'value' || !isList(el, value)) return applyProp(el, key, value)
  for (const option of (el as Field).options) option.selected = value.some((v) => String(v) === option.value)

  return null
}

/** A form that is reset shows the last render, as in React. A number that is being typed is left alone. */
export function keepDefault(field: Field, value: unknown): void {
  if (value == null || !('defaultValue' in field) || field.defaultValue === field.value) return
  if (field.type !== 'number' || field !== document.activeElement) field.defaultValue = field.value
}
