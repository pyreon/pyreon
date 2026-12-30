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
  'border-block-end-radius',
  'border-block-start-radius',
  'border-inline-end-radius',
  'border-inline-start-radius',
  'font-synthesis-position',
  'font-width',
  'hanging-punctuation',
  'link-parameters',
  'margin-trim',
  'mask-border',
  'mask-border-outset',
  'mask-border-repeat',
  'mask-border-slice',
  'mask-border-source',
  'mask-border-width',
  'math-shift',
  'speak-as',
  'stroke-color',
  'text-justify',
])

/**
 * Known to Chromium and without a key: written with their CSS name (`'row-rule'`).
 * A line between rows and columns and `view-transition-group` follow when another
 * browser has them. The others are old names, or no style of an element. `size` is
 * the paper of `@page`; as a key it is our short form for width and height.
 */
const WITHOUT_KEY =
  /^(?:(?:(?:column|row)-)?rule(?:-(?:break|inset|visibility-items|overlap).*)?|(?:row-)?rule-(?:color|style|width)|view-transition-group|app-region|buffered-rendering|speak|overlay|size|page-(?:margin-safety|orientation))$/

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

  it('has a key for what this browser knows', () => {
    const names: string[] = []
    // oxlint-disable-next-line guard-for-in -- the names are on the prototype
    for (const key in document.body.style) {
      const name = key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
      if (!/^-|^webkit|^css-|^length$/.test(name) && CSS.supports(name, 'inherit')) names.push(name)
    }
    const sides = /^border-(?:top|right|bottom|left)-(?:width|style|color|(?:left|right)-radius)$|^(?:margin|padding)-(?:top|right|bottom|left)$|^(?:top|right|bottom|left)$/
    const drawnByShorthand = (name: string) => sides.test(name)
    expect(names.length).toBeGreaterThan(400)
    expect(
      names.filter((name) => !written.has(name) && !WITHOUT_KEY.test(name) && !drawnByShorthand(name)),
    ).toEqual([])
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
