// #4972 review: once a Kotlin entry takes its raw value (`listView("list-view")`), a soft or modifier keyword as an
// entry name opens a member declaration and does not parse (`context("context")`, `open("open")`): the hand-kept
// list of such words missed `context` (Kotlin 2.x). And some names cannot be entries at all: `name`, `ordinal`,
// `entries`, `rawValue` conflict with the enum's own members on Kotlin (main failed on the first three too),
// `rawValue`, `Type` and `Protocol` on Swift.
//
// Now every Kotlin entry is DECLARED backticked (no keyword list), and a name the enum declares itself gets a `_`
// suffix on both targets, its raw value unchanged. Locked here by compiling a union of every keyword and contextual
// word of both languages plus those member names, with the real kotlinc and swiftc, and by running a round trip of
// each through a String position and JSON.
import { describe, expect, it } from 'vitest'
import { canRunKotlin, canRunSwift, caseNames, mismatches, runKotlin, runSwift, runWeb } from './differential-harness'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const KOTLIN_WORDS = (
  // hard keywords
  'as break class continue do else false for fun if in interface is null object package return super this throw ' +
  'true try typealias typeof val var when while ' +
  // soft keywords
  'by catch constructor context delegate dynamic field file finally get import init param property receiver set ' +
  'setparam value where it ' +
  // modifier keywords
  'abstract actual annotation companion const crossinline data enum expect external final infix inline inner ' +
  'internal lateinit noinline open operator out override private protected public reified sealed suspend tailrec ' +
  'vararg'
).split(' ')

const SWIFT_WORDS = (
  'associatedtype deinit extension fileprivate func inout let precedencegroup protocol static struct subscript ' +
  'case default defer fallthrough guard nil repeat switch Any await self Self throws Type Protocol async some any ' +
  'each macro consume copy borrowing consuming discard actor isolated nonisolated indirect lazy mutating ' +
  'nonmutating optional required convenience weak unowned willSet didSet left right none prefix postfix sending ' +
  'unsafe rethrows'
).split(' ')

/** Names an enum declares itself, on either target, and the Enum / Object members that are merely methods. */
const MEMBER_WORDS = ['name', 'ordinal', 'entries', 'rawValue', 'values', 'valueOf', 'toString', 'hashCode', 'equals', 'compareTo', 'Companion', 'allCases', 'hashValue', 'description']

const WORDS = [...new Set(['plain', ...KOTLIN_WORDS, ...SWIFT_WORDS, ...MEMBER_WORDS])]

const SRC = `import { Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'
type K = ${WORDS.map((w) => `'${w}'`).join(' | ')}
function show(k: K): string { return 'k=' + k }
export function App() {
  const k = signal<K>('plain')
  return <Text>{show(k()) + (k() === 'context' ? '!' : '') + (k() === 'name' ? '?' : '')}</Text>
}
`

describe('a union of every keyword and enum member name is a valid enum on both targets', () => {
  it('Kotlin declares every entry backticked and renames the enum\'s own members', () => {
    const code = transform(SRC, { target: 'kotlin', filename: 'K.tsx' }).code
    const decl = code.split('\n').find((l) => l.startsWith('enum class K('))!
    expect(decl).toContain('`context`("context")')
    expect(decl).toContain('`plain`("plain")')
    for (const w of ['name', 'ordinal', 'entries', 'rawValue']) expect(decl).toContain(`@SerialName("${w}") \`${w}_\`("${w}")`)
    expect(code).toContain('K.name_')
  })

  it('Swift renames the names a Swift enum declares itself', () => {
    const code = transform(SRC, { target: 'swift', filename: 'K.tsx' }).code
    expect(code).toContain('rawValue_ = "rawValue"')
    expect(code).toContain('Type_ = "Type"')
    expect(code).toContain('Protocol_ = "Protocol"')
  })

  it('compiles with the real kotlinc and swiftc', () => {
    const k = validateKotlin(transform(SRC, { target: 'kotlin', filename: 'K.tsx' }).code)
    expect(k.ok, k.error).toBe(true)
    const s = validateSwiftWithStubs(transform(SRC, { target: 'swift', filename: 'K.tsx' }).code)
    expect(s.ok, s.error).toBe(true)
  }, 300_000)
})

describe('each such value prints and crosses JSON as its own string', () => {
  const CORPUS =
    `type K = ${WORDS.map((w) => `'${w}'`).join(' | ')}\ntype Req = { k: K }\nfunction show(k: K): string { return '<' + k + '>' }\n` +
    WORDS.map((w, i) => `export function c_${i}(): string { try { const r: Req = { k: '${w}' }; const back = JSON.parse(JSON.stringify(r)) as Req; return show('${w}') + JSON.stringify(r) + back.k } catch { return 'err' } }`).join('\n') +
    '\n'
  const web = runWeb(CORPUS)
  const names = caseNames(CORPUS)

  it.runIf(canRunSwift())('Swift', () => {
    expect(mismatches(names, web, runSwift(CORPUS))).toEqual([])
  }, 300_000)

  it.runIf(canRunKotlin())('Kotlin (real kotlinx-serialization)', () => {
    expect(mismatches(names, web, runKotlin(CORPUS))).toEqual([])
  }, 300_000)
})
