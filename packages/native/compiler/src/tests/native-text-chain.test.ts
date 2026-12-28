// A text made of several parts with `+`. Swift solves such a chain as one expression, and Swift 6.1 gives up on one with
// a closure among several computed parts, so the emit writes it as one call (`pyreonText`). The values are the web's.
import { describe, expect, it } from 'vitest'
import { canRunKotlinLite, canRunSwift, caseNames, emitCorpus, mismatches, runKotlinLite, runSwift, runWeb } from './differential-harness'
import { transform } from './first-party-plugins'

const chain = (n: number, part: (i: number) => string): string => Array.from({ length: n }, (_, i) => part(i)).join(" + '|' + ")

const RUN = `type Row = { id: number; name: string }
type User = { nick?: string; age?: number; city?: string; zip?: number }
const rows: Row[] = [{ id: 1, name: 'a' }, { id: 2, name: 'b' }]
const names: string[] = ['x', 'y']
const xs = [1.5, 2]
const ys = [1, 2]
function hn(n: number): string | null { return n > 1 ? 'x' : null }
export function c_fractions(): string { const z = 0; const all = [1.5 * 2, 0.1 + 0.2, z / z, 1 / 3, 1e21 * 1.5, 1e-7 * 1.5]; return 'a' + all + 'b' + all + 'c' + all + 'd' + all }
export function c_empty(): string { const e: number[] = []; const n: number[][] = [[], [1], []]; return 'a' + e + '|' + n.join(';') + '|' + e.join('-') + '|' + n }
export function c_template(): string { return \`\${xs}|\${ys}|\${xs}|\${ys}|\${names}|\${xs}\` + xs + ys }
export function c_condition(): string { return ${chain(6, (i) => `(rows.length > ${i} ? xs : [2.5])`)} }
export function c_reduce(): string { return ${chain(6, (i) => (i % 2 ? 'xs' : `xs.reduce((a, x) => a + x, ${i}.5)`))} }
export function c_strings(): string { return ${chain(6, () => "names.join(',')")} }
export function c_map_join(): string { return ${chain(8, () => "rows.map((r) => r.name + ':' + r.id).join(',')")} }
export function c_map_numbers(): string { return ${chain(8, () => "rows.map((r) => r.id * 1.5).join(',')")} }
export function c_filter(): string { return rows.filter((r) => r.id > 0 && r.name !== 'b').length + '|' + rows[0]!.id + '|' + (hn(1) ?? 'a') + '|' + (rows[0]!.id * 1.5 + 1) + '|' + (rows.length > 1) }
export function c_many(): string { return ${chain(16, () => 'rows[0]!.id')} + '|' + hn(1) + '|' + hn(2) }
export function c_grouped(): string { return ('a' + xs + ('b' + xs + ('c' + xs + rows.length))) + ('d' + xs + rows.length) }
export function c_number_first(): string { const a = 1.5; return a + 2 + '|' + xs + '|' + (a + 2) + ys.map((y) => y * 2) }
export function c_nullish(): string { const u: User[] = [{ nick: 'n', age: 3 }, { city: 'c', zip: 7 }]; return u.map((u) => (u.nick ?? '-') + ' ' + (u.age ?? 0) + ' ' + (u.city ?? '-') + ' ' + (u.zip ?? 0)).join('|') }
export function c_order(): string { const seen: string[] = []; const say = (s: string): string => { seen.push(s); return s }; const t = say('1') + names.map((n) => n + '!').join('') + say('2') + say('3'); return t + '|' + seen.join('') }
`

describe('a text of several parts', () => {
  const swift = (expr: string): string => {
    const code = transform(`const n = 2\nconst s = 'a'\nconst xs = ['x', 'y']\nconst o: string | null = null\nconst m: number | null = null\nexport function t(): string { return ${expr} }`, { target: 'swift' }).code

    return code.slice(code.indexOf('func t()'))
  }

  it.each([
    ["'a' + s + '|' + n + '|' + s.toUpperCase()", '"a" + s + "|" + String(n) + "|" + s.uppercased()'],
    ["'a' + xs + 'b'", '"a" + xs.joined(separator: ",") + "b"'],
    ["'{(a)}' + '{(b)}' + '{(c)}' + s", '"{(a)}" + "{(b)}" + "{(c)}" + s'],
  ])('%s is a chain', (expr, out) => {
    expect(swift(expr)).toContain(`{ ${out} }`)
  })

  it.each([
    ["'a' + xs + 'b' + n", 'pyreonText("a", xs.joined(separator: ","), "b", String(n))'],
    ["xs.filter((x) => x !== s).length + '|' + n", 'pyreonText(String(xs.filter({ x in x != s }).count), "|", String(n))'],
    ["(o ?? '-') + ' ' + (m ?? 0)", 'pyreonText(((o ?? "-")), " ", String(((m ?? 0))))'],
    [chain(7, () => 'n'), `pyreonText(${Array.from({ length: 7 }, () => 'String(n)').join(', "|", ')})`],
  ])('%s is one call', (expr, out) => {
    expect(swift(expr)).toContain(`{ ${out} }`)
  })

  it('has a row per case and no warnings', () => {
    expect(caseNames(RUN)).toHaveLength(14)
    for (const target of ['swift', 'kotlin'] as const) expect(emitCorpus(RUN, target).warnings, target).toEqual([])
  })
  it.runIf(canRunSwift())('Swift gives the web\'s text', () => expect(mismatches(caseNames(RUN), runWeb(RUN), runSwift(RUN))).toEqual([]), 300_000)
  it.runIf(canRunKotlinLite())('Kotlin gives the web\'s text', () => expect(mismatches(caseNames(RUN), runWeb(RUN), runKotlinLite(RUN))).toEqual([]), 300_000)
})
