import { _setInputHook, writeAttr } from './props'
import { setValueWait, WAIT } from './value-wait'
import type { Waiting } from './value-wait'

/** The text the app wrote last as the `value`, an own property that dies with the element. */
const VALUE = Symbol('pyreon.value')

type Field = HTMLInputElement & Waiting & { [VALUE]?: string | undefined }

/** The attributes of an `<input>` by which the browser changes its value. */
const LIMITS = /^(type|min|max|step)$/

/**
 * A range ends at 100 until it has another `max`, so when `value` and `max`
 * change together the order of the writes would decide what it shows. The app's
 * value is written again after each limit, unless it was changed since, and a
 * `defaultValue` is read again. Gives `true` when it has written the attribute.
 */
function onWrite(el: Element, key: string, value: unknown): boolean {
  const field = el as Field
  const isLimit = LIMITS.test(key)
  if (el.tagName !== 'INPUT' || !(isLimit || key === 'value')) return false
  if (isLimit) {
    const text = field[VALUE]
    const isKept = field.value === (field[WAIT] ?? text)
    writeAttr(el, key, value)
    const wanted = text ?? field.getAttribute('value')
    if (wanted === null || wanted === field.value) return true
    if (text === undefined) {
      // Firefox ignores the text the attribute already has. A field the user changed keeps its value.
      field.removeAttribute('value')
      field.setAttribute('value', wanted)
    }
    // A file field takes no value from a script.
    if (text === undefined || !isKept || field.type === 'file') return true
    field.value = value = text
  }
  field[VALUE] = (value as string | null) ?? undefined
  setValueWait(field, value == null || field.value === value ? undefined : field.value)

  return isLimit
}

/**
 * Turn on the handling of an `<input>` whose limits change. The compiler emits a
 * call in every client module with such an `<input>` or with a component that has
 * `type="range"`, so apps without one never ship it. Idempotent. Call it yourself
 * only when the compiler cannot see a `type: 'range'` in a spread, or
 * in an app that is not compiled.
 */
export function trackInputLimits(): void {
  _setInputHook(onWrite)
}
