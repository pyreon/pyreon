import { describe, expect, it } from 'vitest'
import processDescriptor from '../styles/styles/processDescriptor'
import type { PropertyDescriptor } from '../styles/styles/propertyMap'
import type { InnerTheme } from '../styles/styles/types'

// Minimal helpers matching the signature expected by processDescriptor
const mockCss = (strings: TemplateStringsArray, ...vals: any[]) => {
  let result = ''
  for (let i = 0; i < strings.length; i++) {
    result += strings[i]
    if (i < vals.length) result += String(vals[i] ?? '')
  }

  return result
}

const mockCalc = (...params: any[]) => {
  const val = params.find((p) => p != null)
  if (val == null) return null
  if (typeof val === 'string') return val

  return `${val / 16}rem`
}

const t = (overrides: Partial<InnerTheme> = {}): InnerTheme => overrides as InnerTheme

describe('processDescriptor', () => {
  describe('simple kind', () => {
    const d: PropertyDescriptor = { kind: 'simple', css: 'display', key: 'display' }

    it('returns CSS declaration when key has a value', () => {
      const result = processDescriptor(
        d,
        t({ display: 'flex' }),
        mockCss,
        mockCalc,
      )
      expect(result).toBe('display: flex;')
    })

    it('returns empty string when key is null', () => {
      const result = processDescriptor(
        d,
        t({ display: null as any }),
        mockCss,
        mockCalc,
      )
      expect(result).toBe('')
    })

    it('returns empty string when key is undefined', () => {
      const result = processDescriptor(
        d,
        t({}),
        mockCss,
        mockCalc,
      )
      expect(result).toBe('')
    })
  })

  describe('convert kind', () => {
    const d: PropertyDescriptor = { kind: 'convert', css: 'width', key: 'width' }

    it('returns converted value through calc function', () => {
      const result = processDescriptor(
        d,
        t({ width: 32 } as any),
        mockCss,
        mockCalc,
      )
      expect(result).toBe('width: 2rem;')
    })

    it('passes through string values', () => {
      const result = processDescriptor(
        d,
        t({ width: '50%' } as any),
        mockCss,
        mockCalc,
      )
      expect(result).toBe('width: 50%;')
    })
  })

  describe('convert_fallback kind', () => {
    const d: PropertyDescriptor = {
      kind: 'convert_fallback',
      css: 'width',
      keys: ['width', 'size'] as (keyof InnerTheme)[],
    }

    it('uses first defined key value', () => {
      const result = processDescriptor(
        d,
        t({ width: 16 } as any),
        mockCss,
        mockCalc,
      )
      expect(result).toBe('width: 1rem;')
    })
  })

  describe('special kind', () => {
    it('returns fullScreen CSS when fullScreen is truthy', () => {
      const d: PropertyDescriptor = { kind: 'special', id: 'fullScreen' }
      const result = processDescriptor(
        d,
        t({ fullScreen: true } as any),
        mockCss,
        mockCalc,
      )
      expect(result).toContain('position: fixed')
      expect(result).toContain('top: 0')
    })

    it('returns empty string when fullScreen is falsy', () => {
      const d: PropertyDescriptor = { kind: 'special', id: 'fullScreen' }
      const result = processDescriptor(
        d,
        t({}),
        mockCss,
        mockCalc,
      )
      expect(result).toBe('')
    })

    it('returns backgroundImage CSS when set', () => {
      const d: PropertyDescriptor = { kind: 'special', id: 'backgroundImage' }
      const result = processDescriptor(
        d,
        t({ backgroundImage: 'url.png' } as any),
        mockCss,
        mockCalc,
      )
      // Result is a css`` template result — normalize whitespace
      const normalized = String(result).replace(/\s+/g, ' ').trim()
      expect(normalized).toContain('background-image: url(url.png);')
    })

    it('returns animation CSS when keyframe is set', () => {
      const d: PropertyDescriptor = { kind: 'special', id: 'animation' }
      const result = processDescriptor(
        d,
        t({ keyframe: 'fadeIn', animation: '0.3s ease' } as any),
        mockCss,
        mockCalc,
      )
      expect(result).toBe('animation: fadeIn 0.3s ease;')
    })

    it('returns hideEmpty pseudo-selector when hideEmpty is true', () => {
      const d: PropertyDescriptor = { kind: 'special', id: 'hideEmpty' }
      const result = processDescriptor(
        d,
        t({ hideEmpty: true } as any),
        mockCss,
        mockCalc,
      )
      expect(result).toContain('&:empty')
      expect(result).toContain('display: none')
    })

    it('returns clearFix pseudo-element when clearFix is true', () => {
      const d: PropertyDescriptor = { kind: 'special', id: 'clearFix' }
      const result = processDescriptor(
        d,
        t({ clearFix: true } as any),
        mockCss,
        mockCalc,
      )
      expect(result).toContain('&::after')
      expect(result).toContain('clear: both')
    })

    it('returns empty string for unknown special id', () => {
      const d: PropertyDescriptor = { kind: 'special', id: 'unknown' }
      const result = processDescriptor(
        d,
        t({}),
        mockCss,
        mockCalc,
      )
      expect(result).toBe('')
    })
  })

  describe('side kind', () => {
    const x: PropertyDescriptor = {
      kind: 'side',
      css: ['padding-left', 'padding-right'],
      key: 'paddingX',
      unit: 'rem',
      narrower: ['paddingLeft', 'paddingRight'],
    }

    it('writes what it sets, one declaration each', () => {
      expect(processDescriptor(x, t({ paddingX: 16 }), mockCss, mockCalc)).toBe('padding-left: 1rem;padding-right: 1rem;')
    })

    it('zero is a value, and an empty one writes nothing', () => {
      expect(processDescriptor(x, t({ paddingX: 0 }), mockCss, mockCalc)).toBe('padding-left: 0rem;padding-right: 0rem;')
      for (const none of [undefined, null, '', false]) {
        expect(processDescriptor(x, t({ paddingX: none as never }), mockCss, mockCalc)).toBe('')
      }
    })

    it('a line width is in px, and a colour has no unit', () => {
      const width: PropertyDescriptor = { kind: 'side', css: ['border-width'], key: 'borderWidth', unit: 'px', narrower: [] }
      const color: PropertyDescriptor = { kind: 'side', css: ['border-color'], key: 'borderColor', narrower: [] }
      expect(processDescriptor(width, t({ borderWidth: 1 }), mockCss, mockCalc)).toBe('border-width: 1px;')
      expect(processDescriptor(color, t({ borderColor: 'red' }), mockCss, mockCalc)).toBe('border-color: red;')
    })
  })
})
