// A store or a model calls a function of the file as every other code does: `note()` calls it. A name the store has
// itself is its own, called or given as a value, and one the native store leaves out is never the file's.
import { describe, expect, it } from 'vitest'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const SRC = `import { computed, signal } from '@pyreon/reactivity'
import { defineStore } from '@pyreon/store'
import { model } from '@pyreon/state-tree'
import { Text } from '@pyreon/primitives'
const total = signal(0)
const quick = () => { console.log('quick') }
function begin(): () => void { return () => { total.set(0) } }
function next(): number { return 3 }
function size(): number { return 4 }
function note() { console.log('note') }
function guard() { console.log('guard') }
function clear() { console.log('clear') }
function runNow(fn: () => void) { fn() }
function each(): (() => void)[] { return [note] }
const load = async () => { console.log('load') }
const useCart = defineStore('cart', () => {
  const count = signal(0)
  const size = signal(7)
  const open = (by: number): (() => void) => { count.set(by); return begin() }
  const fill = () => { count.set(next()); if (next() > 2) { note() } quick(); guard() }
  const grow = () => { count.set(size()) }
  const say = (note: string) => { console.log(note) }
  const twice = computed(() => next() * 2)
  const clear = () => { count.set(0) }
  const add = (by: number) => { count.set(count() + by) }
  const give = () => { runNow(clear); const wipe = clear; wipe(); add(2) }
  const pick = (on: boolean): (() => void) => on ? note : clear
  const given = (clear: () => void) => { runNow(clear) }
  const all = () => { each().forEach((clear) => { runNow(clear) }); for (const clear of each()) { runNow(clear) } }
  return { count, size, open, fill, grow, say, twice, clear, add, give, pick, given, all }
})
const bag = model({ state: { total: 0 } })
  .views((self) => ({ more: () => self.total() + next() }))
  .actions((self) => ({ add: () => { self.total.set(next()); note() }, off: (): (() => void) => begin() }))
  .create()
export function App() {
  const cart = useCart()
  return <Text>{cart.store.count() + bag.more()}</Text>
}`

const lines = (target: 'swift' | 'kotlin'): string[] => transform(SRC, { target }).code.split('\n').map((line) => line.trim())

describe('a store or a model calls a function of the file', () => {
  it.each(['swift', 'kotlin'] as const)('%s: without arguments', (target) => {
    const code = lines(target)

    expect(transform(SRC, { target }).warnings).toEqual([])
    expect(code).toEqual(expect.arrayContaining(['return begin()', 'count = next()', 'quick()', 'total = next()']))
    expect(code.filter((line) => line === 'note()')).toHaveLength(2)
    expect(code.filter((line) => /\b(?:begin|note|quick)$/.test(line))).toEqual([])
    expect(code).toEqual(expect.arrayContaining([expect.stringMatching(/twice.*pyreonMul\(next\(\), 2L?\)/), expect.stringMatching(/more.*, next\(\)\)/), expect.stringMatching(/^fun(?:c)? off\(\).* begin\(\)/)]))
  })

  it.each(['swift', 'kotlin'] as const)('%s: a name of the store is the store’s', (target) => {
    const code = lines(target)

    expect(code).toContain('count = size')
    expect(code).toContain(target === 'swift' ? 'print(note)' : 'println(note)')
  })

  it('a signal of the store hides the one of the file with its name, and so does a name that is left out', () => {
    const source = SRC.replace('  const size = signal(7)\n', '  const size = signal(7)\n  const total = signal(5)\n').replace('count.set(size())', 'count.set(total())')
    for (const target of ['swift', 'kotlin'] as const) {
      const { code } = transform(source, { target })
      expect(code).toMatch(/count = total\n/)
      expect(transform(source.replace('const total = signal(5)', 'const total = useOther().store.total'), { target }).code).toMatch(/count = total\n/)
      // A model reads its state through `self`, so a bare name is the file's.
      expect(transform(SRC.replace('self.total.set(next())', 'self.total.set(total())'), { target }).code).toMatch(/total = PyreonModuleState\w*(?:\.shared)?\.total\n/)
    }
  })

  it('kotlin: an action given as a value is the store’s, unless a parameter or a local has the name', () => {
    const code = lines('kotlin')
    const own = 'this@PyreonStore_cart::clear'

    expect(code).toEqual(expect.arrayContaining([`runNow(${own})`, `val wipe = ${own}`, 'add(2L)', `fun pick(on: Boolean): () -> Unit = if (on) ::note else ${own}`]))
    expect(code.filter((line) => line === 'runNow(clear)' || line.endsWith('clear -> runNow(clear) })'))).toHaveLength(3)
  })

  it.each([
    ['a catch', 'const act = () => { try { note() } catch (clear) { console.log(`${clear}`) } }', '${clear}'],
    ['a catch, and no function of the file has it,', 'const act = () => { try { note() } catch (grow) { console.log(`${grow}`) } }', '${grow}'],
    ['a catch of an async action', 'const act = async () => { try { await load() } catch (clear) { console.log(`${clear}`) } }', '${clear}'],
    ['a catch around a closure', 'const act = () => { try { note() } catch (clear) { runNow(() => { console.log(`${clear}`) }) } }', '${clear}'],
    ['a comparison', 'const act = () => { console.log([3, 1].sort((clear, b) => clear - b).length) }', 'compareTo'],
    ['a loop', "const act = () => { for (const clear of ['a']) { console.log(clear) } }", 'println(clear)'],
    ['a constant', "const act = () => { const clear = 'a'; console.log(clear) }", 'println(clear)'],
    ['a part of a parameter', 'const act = ({ clear }: { clear: string }) => { console.log(clear) }', 'println(clear)'],
  ])('kotlin: %s with the name of an action is not the action', (_, act, read) => {
    const source = SRC.replace('  const open =', `  ${act}\n  const open =`)
    const own = (code: string): number => code.split('this@PyreonStore_cart::').length
    const { code } = transform(source, { target: 'kotlin' })
    expect(own(code)).toBe(own(transform(SRC, { target: 'kotlin' }).code))
    if (read !== 'compareTo') expect(code).toContain(read)
  })

  it('kotlin: `!` on an own action calls it', () => {
    expect(lines('kotlin').filter((line) => line === 'clear()')).toEqual([])
    expect(transform(SRC.replace('wipe(); add(2)', 'wipe(); clear!(); add(2)'), { target: 'kotlin' }).code).toMatch(/\n\s*clear\(\)\n/)
  })

  it.each([
    ['another store', 'const other = useOther()', 'other'],
    ['a part of another store', 'const note = useOther().store.tell', 'note'],
    ['parts by a pattern', 'const { tell: note, ...rest } = useOther().store', 'note`, `rest'],
    ['parts of a list', 'const [note = guard] = each()', 'note'],
    ['a value of a hook', 'const note = useDebouncedCallback(() => { count.set(4) }, 5)', 'note'],
    ['a function expression', 'const note = function () { count.set(4) }', 'note'],
    ['the result of a function', 'const note = make()', 'note'],
    ['a constant', 'const limit = 5', 'limit'],
  ])('%s in the setup is left out by name, and is not the function of the file', (_, declared, names) => {
    const source = SRC.replace('  const open =', `  ${declared}\n  const uses = () => { note() }\n  const open =`)
    for (const target of ['swift', 'kotlin'] as const) {
      const { code, warnings } = transform(source, { target })
      expect(warnings.filter((w) => w.startsWith('defineStore'))).toEqual([expect.stringMatching(new RegExp(`^defineStore \`useCart\`: the native store leaves out \`${names}\`, so what reads it does not build, or reads what the file has under that name\\.`))])
      expect(/uses\(\)[^{]*\{\s*note\(\)/.test(code)).toBe(!names.includes('note'))
    }
  })

  it('a function named like a Swift keyword is called as it is declared', () => {
    expect(lines('swift')).toEqual(expect.arrayContaining(['func `guard`() {', '`guard`()']))
    expect(lines('kotlin')).toContain('guard()')
  })

  it('builds on both', () => {
    expect([validateSwiftWithStubs(transform(SRC, { target: 'swift' }).code).error ?? '', validateKotlin(transform(SRC, { target: 'kotlin' }).code).error ?? '']).toEqual(['', ''])
  }, 240_000)
})
