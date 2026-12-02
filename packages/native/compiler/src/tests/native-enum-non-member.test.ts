// #4972: a String that is no member of the union, written into an enum-typed position through a cast (`'tiles' as
// Mode`), becomes the union's FIRST member natively (`enumFromRawValue`) while the web keeps the string. When the
// value is known at compile time (a literal, or a module const holding one) the emit names it, at every enum-typed
// position; a member, and a String known only at run time, are not named.
//
// The optional fallback `m ?? 'none'` spelled `.none` / `Mode.none` and failed to compile: in an enum-typed position
// its fallback now goes through the same funnel (and is named), and read as a String it is `m?.rawValue ?? "none"`.
import { describe, expect, it } from 'vitest'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const HEAD = `import { signal } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
type Mode = 'grid' | 'list-view'
type Item = { mode: Mode; n: number }
const TILES = 'tiles'
const GRID = 'grid'
function tag(m: Mode): string { return m === 'grid' ? 'G' : 'L' }
function Badge(props: { mode: Mode }) { return <Text>{tag(props.mode)}</Text> }
`

const screen = (decls: string, body: string): string => `${HEAD}${decls}
export function Screen(props: { s: string; o?: Mode }) {
${body}
}
`

const NON_MEMBER = (target: 'swift' | 'kotlin', src: string): string[] =>
  transform(src, { target }).warnings.filter((w) => w.includes('is not a member of the union Mode'))

const POSITIONS: readonly (readonly [position: string, src: string])[] = [
  ['a parameter', screen('', `  return <Text>{tag('tiles' as Mode)}</Text>`)],
  ['a prop', screen('', `  return <Badge mode={'tiles' as Mode} />`)],
  ['a struct field', screen('', `  const it: Item = { mode: 'tiles' as Mode, n: 1 }\n  return <Text>{tag(it.mode)}</Text>`)],
  ['a return', screen(`function pick(): Mode { return 'tiles' as Mode }`, `  return <Text>{tag(pick())}</Text>`)],
  ['a signal seed', screen('', `  const m = signal<Mode>('tiles' as Mode)\n  return <Text>{tag(m())}</Text>`)],
  ['`.set`', screen('', `  const m = signal<Mode>('grid')\n  return <Button onPress={() => m.set('tiles' as Mode)}>{tag(m())}</Button>`)],
  ['a parameter, through a module const', screen('', `  return <Text>{tag(TILES as Mode)}</Text>`)],
  ['an optional fallback in a parameter', screen('', `  return <Text>{tag(props.o ?? ('tiles' as Mode))}</Text>`)],
]

describe('#4972: a compile-time String that is no member of the union, at an enum-typed position', () => {
  it.each(POSITIONS)('%s: named once on each target, with the union, the value, the first member and the fix', (_p, src) => {
    for (const target of ['swift', 'kotlin'] as const) {
      const w = NON_MEMBER(target, src)
      expect(w).toHaveLength(1)
      expect(w[0]).toContain('"tiles" is not a member of the union Mode ("grid" | "list-view")')
      expect(w[0]).toContain('use its first member "grid" there, while the web keeps "tiles"')
      expect(w[0]).toContain('Add "tiles" to Mode, or map it to a member explicitly')
    }
  })

  it.each<readonly [string, string]>([
    ['a member literal', screen('', `  return <Text>{tag('list-view' as Mode)}{tag('grid')}</Text>`)],
    ['a module const holding a member', screen('', `  return <Text>{tag(GRID as Mode)}</Text>`)],
    ['a String known only at run time', screen('', `  return <Text>{tag(props.s as Mode)}</Text>`)],
    ['a run-time String as the optional fallback', screen('', `  return <Text>{tag(props.o ?? (props.s as Mode))}</Text>`)],
  ])('%s: not named', (_p, src) => {
    for (const target of ['swift', 'kotlin'] as const) expect(NON_MEMBER(target, src)).toEqual([])
  })
})

describe('#4972: an optional enum with a string fallback', () => {
  const SRC = `type Mode = 'grid' | 'list-view'
function tag(m: Mode): string { return m === 'grid' ? 'G' : 'L' }
export function concat(m?: Mode): string { return 'v=' + (m ?? 'none') }
export function templ(m?: Mode): string { return \`v=\${m ?? 'none'}\` }
export function typed(m?: Mode): string { return tag(m ?? ('none' as Mode)) }
`
  const swift = transform(SRC, { target: 'swift' })
  const kotlin = transform(SRC, { target: 'kotlin' })

  it('read as a String is the raw value or the fallback; in an enum position the fallback is looked up', () => {
    expect(swift.code).toContain('"v=" + (m?.rawValue ?? "none")')
    expect(swift.code).toContain('"v=\\((m?.rawValue ?? "none"))"')
    expect(swift.code).toContain('tag((m ?? (Mode(rawValue: ("none")) ?? Mode.grid)))')
    expect(kotlin.code).toContain('"v=" + (m?.rawValue ?: "none")')
    expect(kotlin.code).toContain('"v=${(m?.rawValue ?: "none")}"')
    expect(kotlin.code).toContain('tag((m ?: (("none")).let { pyreonRaw -> Mode.entries.firstOrNull { it.rawValue == pyreonRaw } ?: Mode.grid }))')
    expect(swift.warnings.filter((w) => w.includes('not a member'))).toHaveLength(1)
    expect(kotlin.warnings.filter((w) => w.includes('not a member'))).toHaveLength(1)
  })

  it('compiles on both targets', () => {
    const s = validateSwiftWithStubs(swift.code)
    expect(s.ok, s.error).toBe(true)
    const k = validateKotlin(kotlin.code)
    expect(k.ok, k.error).toBe(true)
  }, 300_000)
})
