/** @jsxImportSource @pyreon/core */
// `sheet.clearAll()` empties the live stylesheet, and only a real one has layers:
// a component that renders afterwards looks as it did before.
import { h } from '@pyreon/core'
import { sheet } from '@pyreon/styler'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { PyreonUI } from '@pyreon/ui-core'
import { theme } from '@pyreon/ui-theme'
import { expect, it } from 'vitest'
import { Button } from '../index'

const computed = (component: unknown): Record<string, string> => {
  const { container, unmount } = mountInBrowser(h(PyreonUI, { theme }, h(component as never, { state: 'primary', 'data-t': '' } as never, 'x')))
  const style = getComputedStyle(container.querySelector('[data-t]')!)
  const values = Object.fromEntries(Array.from(style, (name) => [name, style.getPropertyValue(name)]))
  unmount()

  return values
}

it('the theme of a Button still wins over its base style after sheet.clearAll()', () => {
  // The base style of every Element has `width: auto`.
  const Wide = (Button as unknown as { theme: (values: object) => unknown }).theme({ width: '200px' })
  const before = computed(Wide)
  expect(before.width).toBe('200px')
  sheet.clearAll()
  expect(computed(Wide)).toEqual(before)
})
