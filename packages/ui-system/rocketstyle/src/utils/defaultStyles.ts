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
 * What a `provider` knows from its own events is left out: the selectors know better, a click is no `:focus-visible`.
 *
 * It reaches unistyle through the engine of ui-core, because rocketstyle does not depend on unistyle. Without unistyle
 * in the app a theme makes no CSS. The base values need no filter: unistyle writes only properties that it knows.
 */
export const defaultStyles: StylesCb = (css) => css`
  ${({ $rocketstyle: theme, $rocketstate }) => {
    const { pseudo } = $rocketstate as Record<string, any>
    const flags = pseudo.given ?? pseudo
    const write = (values: object) => getThemeEngine().responsiveStyles(values, css)

    return [
      write(theme),
      ...Object.keys(SELECTORS).map((key) => {
        const group = theme[key] as object
        if (isEmpty(group) || (flags.disabled && /hover|active|pressed/.test(key))) return ''
        const selector = flags[key] ? '&' : SELECTORS[key]
        const rules = write(group)

        return selector && rules && [';&', selector, '{', rules, '}']
      }),
    ]
  }}
`
