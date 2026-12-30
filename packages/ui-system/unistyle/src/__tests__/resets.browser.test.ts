import { describe, expect, it } from 'vitest'
import { optimizeBreakpointDeltas } from '../responsive'
import { canReset, propertyName } from '../responsive/resets'

const resets = (a: string, b: string): boolean => canReset(propertyName(a), propertyName(b))

// The browser is the judge: it says which properties exist, and which of them
// setting one property sets.

const kebab = (name: string): string => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)

const names = [
  ...new Set([
    ...Object.keys(CSS2Properties()).map(kebab),
    ...getComputedStyle(document.documentElement),
  ]),
].filter((name) => /^[a-z]/.test(name) && CSS.supports(name, 'inherit'))

function CSS2Properties(): Record<string, unknown> {
  const all: Record<string, unknown> = {}
  for (const key in document.documentElement.style) all[key] = true
  return all
}

const longhands = new Map(
  names.map((name) => {
    const { style } = document.createElement('div')
    style.setProperty(name, 'inherit')
    return [name, [...style]] as const
  }),
)

describe('what resets what, compared with Chromium', () => {
  it('knows every pair of properties that set a common one', () => {
    const missed: string[] = []
    let pairs = 0
    const shorthands = names.filter((name) => longhands.get(name)!.length > 1 && name !== 'all')
    for (const name of shorthands) {
      const mine = new Set(longhands.get(name))
      for (const other of names) {
        if (other === name || other === 'all') continue
        if (!longhands.get(other)!.some((p) => mine.has(p))) continue
        pairs++
        if (!resets(name, other) || !resets(other, name)) missed.push(`${name} ↔ ${other}`)
      }
    }
    expect(names.length).toBeGreaterThan(400)
    expect(pairs).toBeGreaterThan(400)
    expect(missed).toEqual([])
  })

  it('leaves properties apart that have nothing in common', () => {
    // A wrong "yes" only repeats a declaration, so a few are fine.
    let related = 0
    for (const a of names) for (const b of names) if (a < b && resets(a, b)) related++
    expect(related / ((names.length * names.length) / 2)).toBeLessThan(0.02)
  })
})

describe('the deltas in a real browser', () => {
  // Every list is written in full for each breakpoint, and once as deltas. The
  // element has to look the same.
  const cases: string[][] = [
    ['background: red; background-size: cover;', 'background: blue; background-size: cover;'],
    [
      'border-top: 1px solid red; border-color: blue;',
      'border-top: 2px solid red; border-color: blue;',
    ],
    ['font: 16px serif; line-height: 2;', 'font: 20px serif; line-height: 2;'],
    ['padding: 16px;', 'padding-top: 0;', 'padding: 16px;'],
    ['margin-left: 4px;', 'margin-inline-start: 8px;', 'margin-left: 4px;'],
    ['inset: 0; top: 4px;', 'inset: 8px; top: 4px;'],
    [
      'display: flex; @supports (display: grid) { display: grid; }',
      'display: block; @supports (display: grid) { display: grid; }',
    ],
    ['color: red; all: unset;', 'color: red; font-size: 20px;', 'all: unset;'],
    ['transition: all 1s; transition-delay: 2s;', 'transition: none; transition-delay: 2s;'],
  ]

  const look = (parts: string[]): Record<string, string> => {
    const sheet = document.createElement('style')
    sheet.textContent = parts.map((part) => `.probe { ${part} }`).join('\n')
    document.head.append(sheet)
    const el = document.createElement('div')
    el.className = 'probe'
    document.body.append(el)
    const computed = getComputedStyle(el)
    const out = Object.fromEntries([...computed].map((p) => [p, computed.getPropertyValue(p)]))
    el.remove()
    sheet.remove()

    return out
  }

  it.each(cases.map((parts) => [parts.join(' | '), parts] as const))('%s', (_, parts) => {
    const deltas = optimizeBreakpointDeltas([...parts])
    for (let i = 1; i <= parts.length; i++) {
      expect(look(deltas.slice(0, i))).toEqual(look(parts.slice(0, i)))
    }
  })
})
