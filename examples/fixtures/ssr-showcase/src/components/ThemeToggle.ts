import { h } from '@pyreon/core'
import { resolvedColorMode, toggleColorMode } from '@pyreon/zero'

/**
 * Theme toggle button.
 * Tests theme reactivity and persistence.
 */
export function ThemeToggle() {
  return h('button', {
    'data-testid': 'theme-toggle',
    onClick: () => toggleColorMode(),
  }, () => `Theme: ${resolvedColorMode()}`)
}
