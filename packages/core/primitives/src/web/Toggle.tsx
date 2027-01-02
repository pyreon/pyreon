// Web implementation of `<Toggle>` — boolean toggle (checkbox).

import type { VNode } from '@pyreon/core'
import type { ToggleProps } from '../types/input'
import { DISABLED_STYLE } from './base-style'
import { draw, valueOf } from './passthrough'

/**
 * `<Toggle>` — boolean toggle.
 *
 * Compiles to:
 * - Web (this impl): `<input type="checkbox" role="switch">` (checked + onChange)
 * - iOS (via PMTC): `Toggle("", isOn: $signal).labelsHidden()` — two-way binding via $
 * - Android (via PMTC): `Switch(checked = signal, onCheckedChange = ...)`
 *
 * Web renders a native checkbox with `role="switch"`: it keeps the
 * checkbox's universal keyboard + form behavior (Space toggles, `checked`
 * drives `aria-checked`) while assistive tech announces it as a SWITCH
 * (on/off) — matching the iOS `Toggle` / Android `Switch` so the same
 * `<Toggle>` is announced consistently on every target. The W3C Switch
 * pattern explicitly endorses `input[type=checkbox][role=switch]`. Apps
 * that want toggle-switch chrome style the input via the passthrough
 * `class` / `style` props OR wrap with a custom rendering layer.
 */
export const Toggle = (props: ToggleProps): VNode =>
  draw('input', props, {
    style: () => ({ cursor: 'pointer', ...(props.disabled && DISABLED_STYLE) }),
    attrs: (bind) => ({
      type: 'checkbox',
      // W3C Switch pattern: a checkbox with role="switch" is announced as an
      // on/off switch (the native `checked` maps to aria-checked) — matching
      // the iOS Toggle / Android Switch this lowers to on native targets.
      role: bind('role', (role) => role ?? 'switch'),
      // An accessor always: `value` may be one itself.
      checked: () => valueOf(props.value),
      disabled: bind('disabled', (disabled) => disabled || undefined),
      onChange: (e: Event) => props.onChange((e.target as HTMLInputElement).checked),
    }),
  })
