// Web implementation of `<Select>` — a native `<select>`.

import { h } from '@pyreon/core'
import type { VNode } from '@pyreon/core'
import type { SelectOption, SelectProps } from '../types/input'
import { controlStyle } from './base-style'
import { contentOf, draw, valueOf } from './passthrough'

/**
 * `<Select>` — choose one value from a list.
 *
 * Compiles to:
 * - Web (this impl): `<select>` + one `<option>` per entry, behind a DISABLED
 *   `<option value="">` carrying the `placeholder` (blank without one), so it
 *   shows while nothing is selected and cannot be chosen again
 * - iOS (via PMTC): a menu-style `Picker` (`PyreonSelect` in the runtime)
 * - Android (via PMTC): a Material 3 `ExposedDropdownMenuBox` (`PyreonSelect`)
 *
 * `value` and `options` are read inside accessors, never at setup: a prop that
 * reads a signal is a getter, and reading it once captures the first value.
 */
export const Select = (props: SelectProps): VNode => {
  const getValue = (): string => valueOf(props.value)
  const getOptions = (): readonly SelectOption[] => valueOf(props.options)

  // One accessor child: the option list re-renders when `options` changes. A
  // keyed list never re-renders a SURVIVING key, so the key carries everything
  // the option renders — an option whose label changes is remounted rather
  // than frozen.
  const children = () => {
    const list = getOptions().map((o) => {
      const optionAttrs: Record<string, unknown> = {
        key: `${o.value}\u0001${o.label}\u0001${o.disabled === true ? 1 : 0}`,
        value: o.value,
        selected: () => getValue() === o.value,
      }
      if (o.disabled) optionAttrs.disabled = true
      return h('option', optionAttrs, o.label)
    })
    // The empty option is ALWAYS there, labelled with the placeholder or blank.
    // Without it a `<select>` whose value matches no option shows its FIRST
    // option — a selection the signal does not hold — where the native pickers
    // show nothing. Disabled, so it cannot be chosen once something is.
    const placeholderAttrs = {
      key: '\u0000placeholder',
      value: '',
      disabled: true,
      selected: () => !getOptions().some((o) => o.value === getValue()),
    }

    return [h('option', placeholderAttrs, contentOf(props, 'placeholder') ?? ''), ...list]
  }

  // The selection is carried by each `<option>`'s `selected`, not by
  // `select.value`. A `value` binding re-applies only when the VALUE changes, so
  // options that arrive later (loaded asynchronously, or filtered) would come
  // up with the browser's first option selected while `value` still names
  // another. A per-option binding is right whichever of the two changes.
  return draw(
    'select',
    props,
    {
      style: () => ({ ...controlStyle(props), 'background-color': 'transparent' }),
      attrs: (bind) => ({
        disabled: bind('disabled', (disabled) => disabled || undefined),
        onChange: (e: Event) => props.onChange((e.target as HTMLSelectElement).value),
      }),
    },
    children,
  )
}
