/**
 * A whole (`padding`) and its sides (`paddingX`, `paddingTop`): every key writes its own declarations where it stands,
 * and a side wins over what is wider than it in both orders.
 */
import { css } from '@pyreon/styler'
import { describe, expect, it } from 'vitest'
import styles from '../styles/styles'

const render = (theme: Record<string, unknown>, rootSize = 16): string =>
  String(styles({ theme, css, rootSize }))
    .replace(/;\s*/g, '; ')
    .replace(/\s+/g, ' ')
    .trim()

describe('one key', () => {
  it.each([
    [{ margin: 16 }, 'margin: 1rem;'],
    [{ padding: '4px 8px' }, 'padding: 4px 8px;'],
    [{ inset: 0 }, 'inset: 0;'],
    [{ marginX: 'auto' }, 'margin-left: auto; margin-right: auto;'],
    [{ paddingY: 8 }, 'padding-top: 0.5rem; padding-bottom: 0.5rem;'],
    [{ insetX: 16 }, 'left: 1rem; right: 1rem;'],
    [{ top: 0, left: 16 }, 'top: 0; left: 1rem;'],
    [{ borderWidth: 1 }, 'border-width: 1px;'],
    [{ borderYWidth: 1 }, 'border-top-width: 1px; border-bottom-width: 1px;'],
    [{ borderXStyle: 'solid' }, 'border-left-style: solid; border-right-style: solid;'],
    [{ borderLeftColor: 'red' }, 'border-left-color: red;'],
    [{ borderRadius: '50%' }, 'border-radius: 50%;'],
    [{ borderTopRadius: 8 }, 'border-top-left-radius: 0.5rem; border-top-right-radius: 0.5rem;'],
    [{ borderRightRadius: 8 }, 'border-top-right-radius: 0.5rem; border-bottom-right-radius: 0.5rem;'],
    [{ borderBottomLeftRadius: 8 }, 'border-bottom-left-radius: 0.5rem;'],
    [{ margin: undefined, padding: null, borderColor: '' }, ''],
  ])('%o', (theme, expected) => {
    expect(render(theme)).toBe(expected)
  })

  it('a plain number is relative to the size of the root', () => {
    expect(render({ margin: 20, borderRadius: 20, borderWidth: 20 }, 10)).toBe(
      'margin: 2rem; border-radius: 2rem; border-width: 20px;',
    )
  })
})

describe('a side wins over the whole, in both orders', () => {
  it.each([
    [{ padding: 8, paddingTop: 0 }, 'padding: 0.5rem; padding-top: 0;'],
    [{ marginY: 8, marginBottom: 0 }, 'margin-top: 0.5rem; margin-bottom: 0.5rem; margin-bottom: 0;'],
    [{ inset: 0, left: 'auto' }, 'inset: 0; left: auto;'],
    [{ borderWidth: 1, borderTopWidth: 0 }, 'border-width: 1px; border-top-width: 0;'],
    [
      { borderStyle: 'solid', borderXStyle: 'none', borderLeftStyle: 'dotted' },
      'border-style: solid; border-left-style: none; border-right-style: none; border-left-style: dotted;',
    ],
    [
      { borderRadius: 8, borderBottomRadius: 0, borderBottomLeftRadius: 4 },
      'border-radius: 0.5rem; border-bottom-left-radius: 0; border-bottom-right-radius: 0; border-bottom-left-radius: 0.25rem;',
    ],
  ])('%o', (theme, expected) => {
    expect(render(theme)).toBe(expected)
    expect(render(Object.fromEntries(Object.entries(theme).reverse()))).toBe(expected)
  })

  it('a side that is not set, or a whole that is not, changes nothing', () => {
    expect(render({ padding: 8, paddingTop: null })).toBe('padding: 0.5rem;')
    expect(render({ borderTopColor: 'red', border: '1px solid blue', borderColor: null })).toBe(
      'border-top-color: red; border: 1px solid blue;',
    )
  })

  it('two sides that do not touch keep their order', () => {
    expect(render({ paddingY: 8, paddingBlockStart: 4, paddingX: 16 })).toBe(
      'padding-top: 0.5rem; padding-bottom: 0.5rem; padding-block-start: 0.25rem; padding-left: 1rem; padding-right: 1rem;',
    )
  })
})

describe('a value of one side is no part of the others', () => {
  it.each([
    [{ padding: '4px 8px', paddingTop: 2 }, 'padding: 4px 8px; padding-top: 0.125rem;'],
    [
      { borderRadius: '3px 3px 0 0', borderBottomLeftRadius: 32 },
      'border-radius: 3px 3px 0 0; border-bottom-left-radius: 2rem;',
    ],
    [{ borderColor: 'red blue', borderBottomColor: 'green' }, 'border-color: red blue; border-bottom-color: green;'],
    [{ borderColor: 'red', borderBottomColor: 'inherit' }, 'border-color: red; border-bottom-color: inherit;'],
    [{ borderRadius: 32, borderTopLeftRadius: '30% 35%' }, 'border-radius: 2rem; border-top-left-radius: 30% 35%;'],
    [{ margin: '0 !important', marginTop: 8 }, 'margin: 0 !important; margin-top: 0.5rem;'],
  ])('%o', (theme, expected) => {
    expect(render(theme)).toBe(expected)
  })
})

describe('what stands between two sides', () => {
  it('a side after `border` wins over it, one before it does not', () => {
    expect(render({ borderBottomColor: 'red', border: '3px dashed gray', borderLeftColor: 'blue' })).toBe(
      'border-bottom-color: red; border: 3px dashed gray; border-left-color: blue;',
    )
  })

  it('a logical side and a physical one: the later wins', () => {
    expect(render({ marginTop: 1, marginInlineStart: 16, marginLeft: 8 })).toBe(
      'margin-top: 0.0625rem; margin-inline-start: 1rem; margin-left: 0.5rem;',
    )
    expect(render({ borderTopWidth: 1, borderInlineWidth: 2, borderWidth: 3 })).toBe(
      'border-inline-width: 2px; border-width: 3px; border-top-width: 1px;',
    )
  })
})
