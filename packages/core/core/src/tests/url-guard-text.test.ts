/**
 * `safeAttrText` is the one decision about URL-bearing attributes: it converts
 * the value, judges that string and returns it. Every sink writes what it
 * returns; the table they all run is in runtime-dom's `url-guard.test.ts`.
 */
import { describe, expect, it } from 'vitest'
import { safeAttrText } from '../internal'

describe('safeAttrText', () => {
  it('returns the text of the value, converted once', () => {
    let conversions = 0
    const value = {
      toString() {
        conversions++

        return conversions === 1 ? '/first' : 'javascript:void 0'
      },
    }
    expect(safeAttrText('a', 'href', value)).toBe('/first')
    expect(conversions).toBe(1)
  })

  it('refuses a value by the text it becomes, whatever it is', () => {
    for (const value of ['javascript:void 0', ['javascript:void 0'], [['vbscript:x']], Object('data:text/html,x')]) {
      expect(safeAttrText('a', 'href', value)).toBeNull()
      expect(safeAttrText('a', 'xlink:href', value)).toBeNull()
      expect(safeAttrText('button', 'formAction', value)).toBeNull()
    }
  })

  it('returns the text of any other attribute as it is', () => {
    expect(safeAttrText('a', 'title', 'javascript:void 0')).toBe('javascript:void 0')
    expect(safeAttrText('td', 'colspan', 2)).toBe('2')
  })

  it('knows the element: a data image is a picture on <img> only', () => {
    const image = 'data:image/png;base64,AAAA'
    expect(safeAttrText('IMG', 'src', image)).toBe(image)
    expect(safeAttrText('img', 'src', [image])).toBe(image)
    expect(safeAttrText('iframe', 'src', image)).toBeNull()
  })
})
