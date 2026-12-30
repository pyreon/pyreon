import { isEmpty } from '@pyreon/ui-core'
import { getThemeEngine } from '@pyreon/ui-core/internal'
import type { StylesCb } from '../types/styles'

/**
 * The groups of a theme, each with the selector that the browser has for the state. They are equally strong, so the
 * later one wins: a read-only field still shows its focus, and `disabled` comes last.
 */
const SELECTORS: Record<string, string> = {
  hover: ':hover',
  readOnly: '[readonly]',
  focus: ':focus-visible',
  active: ':active',
  // No selector: only a flag says it.
  pressed: '',
  disabled: ':is(:disabled,[aria-disabled=true])',
}

/**
 * The `.styles()` of a chain that has none: the resolved theme as CSS, and each group under its selector.
 *
 * A state can also be a flag: a prop (`<Button hover>`), or the state of the parent for a `consumer`. Then the group
 * counts without its selector, and just as strongly (`&&`). With `disabled` the component does not answer to the mouse.
 *
 * The flags that a `provider` sets from its own events are left out. The selectors know better, a click is no
 * `:focus-visible`, and a class that is worked out while the mouse is on the component would keep the flag.
 *
 * It reaches unistyle through the engine of ui-core, because rocketstyle does not depend on unistyle. Without unistyle
 * in the app a theme makes no CSS. The base values need no filter: unistyle writes only properties that it knows.
 */
export const defaultStyles =
  (isProvider: boolean | undefined): StylesCb =>
  (css) => css`
  ${({ $rocketstyle: theme, $rocketstate }) => {
    const flags = $rocketstate.pseudo as Record<string, unknown>
    const write = (values: object) => getThemeEngine().responsiveStyles(values, css)

    return [
      write(theme),
      ...Object.keys(SELECTORS).map((key) => {
        const group = theme[key] as object
        if (isEmpty(group) || (flags.disabled && /hover|active|pressed/.test(key))) return ''
        const isSet = !(isProvider && /hover|focus|pressed/.test(key)) && flags[key]
        const selector = isSet ? '&' : SELECTORS[key]
        const rules = write(group)

        return selector && rules && [';&', selector, '{', rules, '}']
      }),
    ]
  }}
`
