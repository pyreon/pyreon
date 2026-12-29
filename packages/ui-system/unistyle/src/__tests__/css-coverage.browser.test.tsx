/** @jsxImportSource @pyreon/core */
import { h } from '@pyreon/core'
import { css, styled } from '@pyreon/styler'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { describe, expect, it } from 'vitest'
import styles from '../styles/styles'
import propertyMap from '../styles/styles/propertyMap'

// The browser is the judge here: which names are properties, and what a
// shorthand resets. A list in the test would only repeat the list in the code.

/** Known to WebKit or Firefox, not to Chromium. */
const OTHER_ENGINES = new Set([
  'font-width',
  'margin-trim',
  'mask-border',
  'math-shift',
  'text-justify',
])

const written = new Map<string, number>()

propertyMap.forEach((d, i) => {
  if (d.kind === 'simple' || d.kind === 'convert' || d.kind === 'convert_fallback') {
    written.set(d.css, i)
  } else if (d.kind === 'edge') written.set(d.property, i)
  else if (d.kind === 'border_radius') written.set('border-radius', i)
})

written.set(
  'animation',
  propertyMap.findIndex((d) => d.kind === 'special' && d.id === 'animation'),
)

written.set(
  'background-image',
  propertyMap.findIndex((d) => d.kind === 'special' && d.id === 'backgroundImage'),
)

/** The properties that setting `name` sets, by the browser's own account. */
const longhands = (name: string): string[] => {
  const { style } = document.createElement('div')
  style.setProperty(name, 'inherit')
  return [...style]
}

describe('unistyle property list in a real browser', () => {
  it('names real properties only', () => {
    const unknown = [...written.keys()].filter((name) => !CSS.supports(name, 'inherit'))
    expect(unknown.filter((name) => !OTHER_ENGINES.has(name))).toEqual([])
  })

  it('writes a shorthand before everything it resets', () => {
    const wrong: string[] = []
    let checked = 0
    for (const [name, at] of written) {
      // `all` is first, before `fullScreen`
      if (name === 'all') continue
      for (const other of longhands(name)) {
        const otherAt = written.get(other)
        if (other === name || otherAt === undefined) continue
        checked++
        if (otherAt <= at) wrong.push(`${name} → ${other}`)
      }
      // a shorthand inside a shorthand: `border` and `border-top`
      const mine = new Set(longhands(name))
      for (const [other, otherAt] of written) {
        if (other === name || other === 'all') continue
        const theirs = longhands(other)
        if (theirs.length < 2 || theirs.length >= mine.size) continue
        checked++
        if (theirs.every((p) => mine.has(p)) && otherAt <= at) wrong.push(`${name} → ${other}`)
      }
    }
    expect(checked).toBeGreaterThan(200)
    expect(wrong).toEqual([])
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
