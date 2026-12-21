// A `Map` / `Set` type annotation is the collection type every other position lowers to (#5169), and an object
// literal in an optional position is built as that position's type (#5198). Each cell runs as JavaScript and through
// the real swiftc / kotlinc, and must give the web's result with no warning about its own names.
import { describe, expect, it } from 'vitest'
import { canRunKotlinLite, canRunSwift, caseNames, emitCorpus, mismatches, runKotlinLite, runSwift, runWeb } from './differential-harness'

const CELLS = [
  // A file-scope annotated `Map` / `Set`, written and read.
  `const ra1: Map<string, number> = new Map<string, number>()
let ta1: Set<number> = new Set<number>()
function ga1() { ra1.set('a', 1); ra1.set('b', 2); ta1.add(3); return String(ra1.size + ta1.size) + String(ra1.get('b')) }
export function c_ca_module_annotated(): string { return ga1() }`,
  // A file-scope `const` Map with no annotation, written.
  `const sa2 = new Map<string, number>()
function ga2() { sa2.set('k', 4); return String(sa2.get('k')) }
export function c_ca_module_unannotated(): string { return ga2() }`,
  // A read-only spelling, a parameter and a return type.
  `function ga3(m: ReadonlyMap<string, number>, s: ReadonlySet<number>): number { return m.size + s.size }
function mka3(): Map<string, number> { return new Map<string, number>([['x', 1]]) }
export function c_ca_param_return(): string { return String(ga3(mka3(), new Set<number>([1, 2]))) }`,
  // A field of an interface.
  `interface BoxA4 { tags: Set<string> }
function ga4(b: BoxA4): number { return b.tags.size }
export function c_ca_field(): string { return String(ga4({ tags: new Set<string>(['a', 'b']) })) }`,
  // Two interfaces with one field set: the argument is built as the parameter's type, optional or not (#5198).
  `interface BA5 { items: number[] }
interface OA5 { items?: number[] }
function fa5(o: OA5 | undefined): boolean { return o !== undefined && o.items !== undefined }
export function c_ca_optional_arg(): string { const b: BA5 = { items: [1] }; return String(fa5({ items: [1] })) + String(b.items.length) }`,
]

const SRC = CELLS.join('\n')

describe('Map / Set annotations and optional-position literals (#5169, #5198)', () => {
  it('emits the collection types and the parameter struct, with no warning', () => {
    const swift = emitCorpus(SRC, 'swift')
    const kotlin = emitCorpus(SRC, 'kotlin')
    expect(swift.code).not.toMatch(/\b(?:Readonly)?(?:Map|Set)</)
    expect(swift.code).toContain('private var ra1: PyreonMap<String, Int>')
    expect(swift.code).toContain('private var sa2 = PyreonMap<String, Int>()')
    expect(swift.code).toContain('fa5(OA5(items: [1]))')
    expect(kotlin.code).toContain('private val ra1: MutableMap<String, Long>')
    expect(kotlin.code).toContain('fa5(OA5(items = listOf(1L)))')
    // Only the ownership check's names for the file-scope writes (a module root is always named).
    for (const w of [...swift.warnings, ...kotlin.warnings]) expect(w).toMatch(/The write to `(ra1|ta1|sa2)`/)
  })

  it.runIf(canRunSwift())('Swift gives the web result', () => {
    expect(mismatches(caseNames(SRC), runWeb(SRC), runSwift(SRC))).toEqual([])
  }, 300_000)

  it.runIf(canRunKotlinLite())('Kotlin gives the web result', () => {
    expect(mismatches(caseNames(SRC), runWeb(SRC), runKotlinLite(SRC))).toEqual([])
  }, 300_000)
})
