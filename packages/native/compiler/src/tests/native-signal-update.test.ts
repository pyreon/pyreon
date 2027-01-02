// `signal.update(fn)` writes what `fn` gives for the value the signal holds, also when `fn` has several statements.
import { describe, expect, it } from 'vitest'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const app = (statements: readonly string[], signals = ''): string => `import { Button, Stack, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'
import { defineStore } from '@pyreon/store'
type Row = { id: string; n: number }
type Side = 'left' | 'right'
const total = signal(0)
const useCart = defineStore('cart', () => {
  const count = signal(0)
  const grow = () => { count.update((c) => { if (c > 3) return 0; return c + 1 }) }
  return { count, grow }
})
export function App() {
  const text = signal('a')
  const n = signal(0)
  const ratio = signal(0.5)
  const side = signal<Side>('left')
  const maybe = signal<string | null>(null)
  const rows = signal<Row[]>([])
  const names = signal<string[]>([])
  const box = signal({ w: 1, h: 2 })
  ${signals}
${statements.map((statement, i) => `  const go${i} = () => { ${statement} }`).join('\n')}
  return <Stack><Text>{n()}</Text>${statements.map((_, i) => `<Button onPress={go${i}}>x</Button>`).join('')}</Stack>
}`

/** What is written, and what each target must say. */
const UPDATES: Readonly<Record<string, readonly [string, RegExp, RegExp]>> = {
  'an early return': [
    "text.update((s) => { if (s.length > 3) return s; return s + '!' })",
    /text = \(\{ \(s: String\) -> String in\n.*\n\s*return s\n\s*\}\n\s*return s \+ "!"\n\s*\}\)\(text\)/,
    /text = \(fun\(s: String\): String \{\n.*\n\s*return s\n\s*\}\n\s*return s \+ "!"\n\s*\}\)\(text\)/,
  ],
  'a constant, and one of the handler': ['const by = 2; n.update((x) => { const y = x + by; return y * by })', /let y = pyreonAdd\(x, by\)/, /val y = pyreonAdd\(x, by\)/],
  'both branches of an if': ['n.update((x) => { if (x > 3) { return 0 } else { return x + 1 } })', /\} else \{\n\s*return pyreonAdd\(x, 1\)/, /\} else \{\n\s*return pyreonAdd\(x, 1L\)/],
  'a loop': ['n.update((x) => { let sum = x; for (const r of rows()) { sum += r.n } return sum })', /return sum\n\s*\}\)\(n\)/, /return sum\n\s*\}\)\(n\)/],
  'a function expression': ['n.update(function (x) { if (x > 3) return 0; return x + 1 })', /\{ \(x: Int\) -> Int in/, /\(fun\(x: Long\): Long \{/],
  'a fraction': ['ratio.update((r) => { if (r > 1) return 0; return r * 2 })', /\{ \(r: Double\) -> Double in/, /return 0\.0\n/],
  'an enum': ["side.update((x) => { if (x === 'left') return 'right'; return 'left' })", /return \.right/, /return Side\.right/],
  'a value that may be absent': ["maybe.update((m) => { if (m === null) return 'x'; return null })", /\{ \(m: String\?\) -> String\? in/, /\(fun\(m: String\?\): String\? \{/],
  'a list': ["rows.update((all) => { const next = [...all]; next.push({ id: 'a', n: 1 }); return next })", /\{ \(all: \[Row\]\) -> \[Row\] in/, /\(fun\(all: List<Row>\): List<Row> \{/],
  'an object without a name': ['box.update((b) => { if (b.w > 3) return { w: 0, h: 0 }; return { ...b, w: b.w + 1 } })', /\}\)\(box\)/, /\}\)\(box\)/],
  'a signal of the file': ['total.update((x) => { if (x > 3) return 0; return x + 1 })', /\.shared\.total = \(\{ \(x: Int\) -> Int in/, /\.total = \(fun\(x: Long\): Long \{/],
  'a field of a store': ['useCart().store.count.update((c) => { if (c > 3) return 0; return c + 1 })', /PyreonStore_cart\.shared\.count = \(\{ \(c: Int\) -> Int in/, /PyreonStore_cart\.count = \(fun\(c: Long\): Long \{/],
  'a callback with statements inside': ["names.update((all) => { const most = 3; return all.filter((x) => { if (all.length > most) return false; return x !== '' }) })", /if all\.count > most \{\n\s*return false/, /if \(all\.length > most\) \{\n\s*return@filter false/],
  'a function that throws': ["try { text.update((s) => { if (s === '') throw new Error('empty'); return s + '!' }) } catch { n.set(9) }", /text = try \(\{ \(s: String\) -> String in/, /throw PyreonThrown\("empty"\)/],
  'one expression': ['n.update((x) => x + 1)', /n = pyreonAdd\(n, 1\)/, /n = pyreonAdd\(n, 1L\)/],
  'one return': ['n.update((x) => { return x + 1 })', /n = pyreonAdd\(n, 1\)/, /n = pyreonAdd\(n, 1L\)/],
}

describe('`signal.update(fn)`', () => {
  for (const [name, [statement, swiftHas, kotlinHas]] of Object.entries(UPDATES)) {
    it(name, () => {
      const [swift, kotlin] = [transform(app([statement]), { target: 'swift' }), transform(app([statement]), { target: 'kotlin' })]
      expect([swift.warnings, kotlin.warnings]).toEqual([[], []])
      expect(swift.code).toMatch(swiftHas)
      expect(kotlin.code).toMatch(kotlinHas)
      expect(`${swift.code}${kotlin.code}`).not.toContain(' = ""\n')
    })
  }

  it('all of them build', () => {
    const source = app(Object.values(UPDATES).map(([statement]) => statement))
    const [swift, kotlin] = [transform(source, { target: 'swift' }), transform(source, { target: 'kotlin' })]
    expect([validateSwiftWithStubs(swift.code).error ?? '', validateKotlin(kotlin.code).error ?? '']).toEqual(['', ''])
  }, 240_000)

  it('what cannot be written as a value is named, and stays as it is', () => {
    const nested = "names.update((all) => all.filter((x) => { if (all.length > 3) return false; return x !== '' }))"
    for (const statement of [nested, 'n.update(Math.abs)', 'useCart().store.count.update(Math.abs)', 'odd.update((x) => { if (x) return 1; return 2 })']) {
      for (const target of ['swift', 'kotlin'] as const) {
        const { code, warnings } = transform(app([statement], 'const odd = signal<unknown>(null)'), { target })
        expect(warnings.join('\n')).toContain('`.update(fn)` lowering supports a single-param arrow written in the call')
        expect(code).toMatch(/\.update\b/)
      }
    }
  })
})
