// A type whose name is not a Swift identifier (`Book$`) is spelled the same at every use as at its declaration
// (#5269). The struct was declared `Book_` while `@State private var b: Book$` kept the raw name, which swiftc
// rejects ("cannot find type 'Book$' in scope"). Two names that would spell the same get one each (`type-names.ts`).
import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftUIAvailable, validateSwiftTypecheck } from '../validate'
import { transform, validateKotlin } from './first-party-plugins'

const APP = `import { signal } from '@pyreon/reactivity'
import { Text } from '@pyreon/primitives'
type Book$ = { title: string; pages: number }
function first(xs: Book$[]): Book$ | undefined { return xs[0] }
export function App() {
  const b = signal<Book$>({ title: 'x', pages: 1 })
  const all = signal<Book$[]>([])
  return <Text>{b().title}{String(first(all())?.pages ?? 0)}</Text>
}`

describe('a type name that is not a Swift identifier (#5269)', () => {
  it('Swift: every reference is spelled as the declaration, with no warning', () => {
    const r = transform(APP, { target: 'swift' })
    expect(r.warnings).toEqual([])
    expect(r.code).toContain('struct Book_: Codable')
    expect(r.code.replace(/^\/\/ Pyreon: .*$/m, '')).not.toContain('Book$')
  })
  it.runIf(isSwiftUIAvailable())('type-checks against the real SDK', () => {
    const r = validateSwiftTypecheck(transform(APP, { target: 'swift' }).code ?? '')
    expect(r.ok, r.error).toBe(true)
  }, 180_000)
  it.runIf(isKotlincAvailable())('kotlinc compiles it', () => {
    const r = validateKotlin(transform(APP, { target: 'kotlin' }).code ?? '')
    expect(r.ok, r.error).toBe(true)
  }, 180_000)
  it.each(['swift', 'kotlin'] as const)('gives two types that would be spelled the same a name each [%s]', (target) => {
    const src = `import { signal } from '@pyreon/reactivity'
import { Text } from '@pyreon/primitives'
type Book$ = { title: string }
type Book_ = { pages: number }
export function App() {
  const a = signal<Book$>({ title: 'x' })
  const b = signal<Book_>({ pages: 1 })
  return <Text>{a().title}{String(b().pages)}</Text>
}`
    const { code, warnings } = transform(src, { target })
    expect(warnings).toEqual([])
    expect(code).toMatch(/\b(?:struct|class) Book_\b/)
    expect(code).toMatch(/\b(?:struct|class) Book_input\b/)
  })
})
