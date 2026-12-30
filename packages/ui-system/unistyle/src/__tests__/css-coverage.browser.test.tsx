/** @jsxImportSource @pyreon/core */
import { h } from '@pyreon/core'
import { css, styled } from '@pyreon/styler'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { describe, expect, it } from 'vitest'
import styles from '../styles/styles'
import propertyMap from '../styles/styles/propertyMap'

// The browser is the judge here: which names are properties. A list in the test
// would only repeat the list in the code.

/** Known to WebKit or Firefox, not to Chromium. */
const OTHER_ENGINES = new Set([
  'font-width',
  'margin-trim',
  'mask-border',
  'math-shift',
  'text-justify',
])

const written = new Set(['animation', 'background-image'])

for (const d of propertyMap) {
  if (d.kind === 'edge') written.add(d.property)
  else if (d.kind === 'border_radius') written.add('border-radius')
  else if (d.kind !== 'special') written.add(d.css)
}

describe('unistyle property list in a real browser', () => {
  it('names real properties only', () => {
    const unknown = [...written].filter((name) => !CSS.supports(name, 'inherit'))
    expect(unknown.filter((name) => !OTHER_ENGINES.has(name))).toEqual([])
  })

  it('a later key wins, whichever of the two is the shorthand', () => {
    const Box = styled('div')`
      ${styles({ theme: { backgroundColor: 'rgb(255, 0, 0)', background: 'none' }, css, rootSize: 16 })}
    `
    const Dot = styled('div')`
      ${styles({ theme: { extendCss: 'background: red;', backgroundColor: 'transparent' }, css, rootSize: 16 })}
    `
    const { container, unmount } = mountInBrowser(h('div', null, h(Box, null), h(Dot, null)))
    const [box, dot] = container.firstElementChild!.children
    expect(getComputedStyle(box!).backgroundColor).toBe('rgba(0, 0, 0, 0)')
    expect(getComputedStyle(dot!).backgroundColor).toBe('rgba(0, 0, 0, 0)')
    unmount()
  })

  it('a variable from the theme reaches the element and its children', () => {
    const Box = styled('div')`
      ${styles({ theme: { '--gap': '24px', paddingLeft: 'var(--gap)' }, css, rootSize: 16 })}
    `
    const { container, unmount } = mountInBrowser(h(Box, { id: 'box' }, h('span', null, 'a')))
    const box = container.querySelector('#box')!
    expect(getComputedStyle(box).paddingLeft).toBe('24px')
    expect(getComputedStyle(box.firstElementChild!).getPropertyValue('--gap')).toBe('24px')
    unmount()
  })

  it('the text of a component is not selectable where the theme says so', () => {
    const Box = styled('div')`
      ${styles({ theme: { userSelect: 'none', borderTopWidth: 3, borderStyle: 'solid' }, css, rootSize: 16 })}
    `
    const { container, unmount } = mountInBrowser(h(Box, { id: 'box' }))
    const computed = getComputedStyle(container.querySelector('#box')!)
    expect(computed.userSelect).toBe('none')
    expect(computed.borderTopWidth).toBe('3px')
    unmount()
  })
})
