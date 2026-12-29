// Web implementation of `<Field>` — text input.

import type { VNodeChild } from '@pyreon/core'
import type { FieldProps } from '../types/input'
import { controlStyle } from './base-style'
import { draw, drawPer, valueOf } from './passthrough'

/**
 * Map canonical `kind` to HTML input `type`. `kind="number"` is a
 * deliberate aliasing — HTML's `type="number"` triggers numeric
 * keyboard on iOS/Android browsers AND constrains input chars.
 */
const KIND_TO_TYPE: Record<string, string> = {
  text: 'text',
  number: 'number',
  password: 'password',
  email: 'email',
  search: 'search',
  tel: 'tel',
  url: 'url',
  date: 'date',
  time: 'time',
  // The web's own zone-free wall-clock input: its value is `YYYY-MM-DDTHH:mm`,
  // exactly the `datetime` value contract.
  datetime: 'datetime-local',
}

const isDate = (kind: string | undefined): boolean => kind === 'date' || kind === 'time' || kind === 'datetime'

/** Each shape of the props has some of these; the types keep the others out. */
type Every = Pick<FieldProps, 'kind' | 'placeholder' | 'disabled'> & { min?: string; max?: string; lines?: number }

/**
 * Visible rows of a `<Field multiline>` when `lines` is omitted. The PMTC
 * emitters carry the same number (`FIELD_DEFAULT_LINES` in
 * `@pyreon/native-compiler`'s canonical-primitives) — set explicitly here
 * rather than left to the browser's `rows` default of 2, so all three targets
 * agree on the height of the same source.
 */
export const FIELD_DEFAULT_LINES = 3

/**
 * `<Field>` — text input, text area, or date / time picker.
 *
 * Compiles to:
 * - Web (this impl): `<input type=...>` with onInput → onChangeText;
 *   `<textarea rows>` when `multiline`; `date` / `time` / `datetime-local`
 *   with `min` / `max` for the date kinds
 * - iOS (via PMTC): `TextField` / `SecureField` (kind="password");
 *   `TextField(axis: .vertical)` when `multiline`
 * - Android (via PMTC): single-line `TextField` with `KeyboardOptions`;
 *   `minLines`/`maxLines` when `multiline`
 *
 * `multiline` decides which element it is: when it changes, a new one is drawn,
 * so the field loses the focus.
 */
export const Field = (props: FieldProps): VNodeChild =>
  drawPer(props, 'multiline', () => props.multiline === true, (multiline) => {
    return draw(multiline ? 'textarea' : 'input', props as Every, {
      // A user-resized textarea would break the fixed-row contract the native
      // targets keep; the height is the `lines` prop's to decide.
      style: () => ({ ...controlStyle(props), ...(multiline && { resize: 'none' }) }),
      attrs: (bind) => ({
        ...(multiline
          ? // `rows` is the visible height; the content scrolls past it, matching
            // the fixed-height native lowerings.
            { rows: bind('lines', (lines) => Math.max(0, Math.floor(lines ?? 0)) || FIELD_DEFAULT_LINES) }
          : {
              type: bind('kind', (kind) => KIND_TO_TYPE[kind ?? 'text'] ?? 'text'),
              // Bounds of what can be picked, in the value's own format.
              min: bind('kind', (kind) => (isDate(kind) ? bind('min') : undefined)),
              max: bind('kind', (kind) => (isDate(kind) ? bind('max') : undefined)),
            }),
        placeholder: bind('placeholder'),
        disabled: bind('disabled', (disabled) => disabled || undefined),
        // An accessor always: `value` may be one itself. It writes back to the
        // field, so `set('')` clears what the user typed.
        value: () => valueOf(props.value),
        onInput: (e: Event) => props.onChangeText((e.target as HTMLInputElement | HTMLTextAreaElement).value),
        // A text area's Enter inserts a newline, and a date picker has no keyboard
        // submit natively, so neither submits — the types forbid `onSubmit` on both
        // shapes, and this guards untyped callers.
        onKeyDown: (e: KeyboardEvent) => {
          if (e.key === 'Enter' && !multiline && !isDate(props.kind)) props.onSubmit?.()
        },
      }),
    })
  })
