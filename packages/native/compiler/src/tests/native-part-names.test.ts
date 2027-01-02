// `const out = auth.signOut`: a name for a part of a service, a store or an instance of the file is read as that part
// where it is used, and only there: an inner declaration of the same name is its own.
import { describe, expect, it } from 'vitest'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const file = (...components: string[]): string => `import { signal } from '@pyreon/reactivity'
import { useAuth, useClipboard, useGeolocation, useMap, usePayments, useWebSocket } from '@pyreon/hooks'
import { defineStore } from '@pyreon/store'
import { model } from '@pyreon/state-tree'
import { Button, Stack, Text } from '@pyreon/primitives'
type Item = { id: string; out: string }
const useCart = defineStore('cart', () => { const total = signal(2); const out = () => { total.set(0) }; return { total, out } })
const bag = model({ state: { total: 0 } }).views((self) => ({ twice: () => self.total() * 2 })).actions((self) => ({ add: (by: number) => self.total.set(self.total() + by) })).create()
function top() { console.log('top') }
function make(): Item { return { id: 'a', out: 'made' } }
const made = make()
${components.join('\n')}`

const component = (statements: string, handler: string, name = 'App', view = ''): string => `export function ${name}() {
  const names = signal<string[]>(['a'])
  const count = signal(0)
  const row: Item = { id: 'a', out: 'b' }
  ${statements}
  return <Stack><Text>{row.out}</Text><Text>{count()}</Text><Button onPress={${handler}}>x</Button>${view}</Stack>
}`

const SERVICE = 'const auth = useAuth(); const out = auth.signOut'
const TAKEN = 'const { signOut: out } = useAuth()'
const STORE = 'const cart = useCart(); const { out } = cart.store'

/** Handlers that use `out` where it is the outer part, and where it is not: how often it is read as the part, and called as its own. */
const HANDLERS: Readonly<Record<string, readonly [handler: string, part: number, own: number]>> = {
  'in a block': ['() => { if (names().length > 0) { out() } }', 1, 0],
  'after a block with its own': ['() => { if (names().length > 0) { const out = top; out() } out() }', 1, 1],
  'beside a branch with its own': ['() => { if (names().length > 9) { const out = top; out() } else { out() } }', 1, 1],
  'after a loop over the name': ['() => { for (const out of names()) { console.log(out) } out() }', 1, 0],
  'after a callback with the parameter': ['() => { names().forEach((out) => { console.log(out) }); out() }', 1, 0],
  'in a callback': ['() => { names().forEach((x) => { out(); console.log(x) }) }', 1, 0],
  'after a function with the parameter': ["() => { const show = (out: string) => { console.log(out) }; show('x'); out() }", 1, 0],
  'around a catch of the name': ["() => { try { out(); throw new Error('bad') } catch (out) { console.log(String(out)) } out() }", 2, 0],
  'in try, catch and finally': ["() => { try { out(); throw new Error('bad') } catch (e) { out() } finally { out() } }", 3, 0],
  'beside a key of the name': ['() => { const o = { out: 1 }; console.log(o.out); out() }', 1, 0],
  'in a nested arrow': ['() => { const go = () => { out() }; go() }', 1, 0],
  'beside a case with its own': ['() => { switch (names().length) { case 0: { const out = top; out(); break } default: out() } }', 1, 1],
  'beside a key taken under another name': ['() => { const { out: label } = row; console.log(label); out() }', 1, 0],
}

/** Names whose value is read, and what each target must say. */
const VALUES: Readonly<Record<string, readonly [statements: string, handler: string, swift: string, kotlin: string]>> = {
  'a state of a service': ['const clip = useClipboard(); const copied = clip.copied', '() => { if (copied()) top() }', 'if clip.copied {', 'if (clip.copied) {'],
  'a state of a service, by let': ['const clip = useClipboard(); let copied = clip.copied', '() => { if (copied()) top() }', 'if clip.copied {', 'if (clip.copied) {'],
  'a state of a service, in a handler': ['const clip = useClipboard()', '() => { const copied = clip.copied; if (copied()) top() }', 'if clip.copied {', 'if (clip.copied) {'],
  'a state taken apart in a handler': ['const clip = useClipboard()', '() => { const { copied } = clip; if (copied()) top() }', 'if clip.copied {', 'if (clip.copied) {'],
  'one called of two taken apart': ['const clip = useClipboard()', '() => { const { copied, copy } = clip; if (copied()) top() }', 'if clip.copied {', 'if (clip.copied) {'],
  'a name that is only read, beside one that is called': ['const clip = useClipboard()', '() => { const { copied, text } = clip; if (copied()) console.log(text) }', 'let text = clip.text', 'val text = clip.text'],
  'a part named below the function that reads it': ['const clip = useClipboard(); const show = () => { if (copied()) top() }; const copied = clip.copied', 'show', 'if clip.copied {', 'if (clip.copied) {'],
  'a second name for a state': ['const clip = useClipboard(); const copied = clip.copied; const first = copied', '() => { if (first()) top() }', 'if clip.copied {', 'if (clip.copied) {'],
  'a second name in a handler': ['const clip = useClipboard(); const { copied } = clip', '() => { const first = copied; if (first()) top() }', 'if clip.copied {', 'if (clip.copied) {'],
  'two names in a handler': ['const clip = useClipboard()', '() => { const { copied } = clip; const first = copied; if (first()) top() }', 'if clip.copied {', 'if (clip.copied) {'],
  'a second name in a block of a handler': ['const clip = useClipboard()', '() => { const { copied } = clip; if (count() > 1) { const first = copied; if (first()) top() } }', 'if clip.copied {', 'if (clip.copied) {'],
  'a second name in a function of a handler': ['const clip = useClipboard()', '() => { const { copied } = clip; const go = () => { const first = copied; if (first()) top() }; go() }', 'if clip.copied {', 'if (clip.copied) {'],
  'a name beside one that is written again': ['const clip = useClipboard()', "() => { let { copied, text } = clip; text = 'x'; if (copied()) console.log(text) }", 'var text = clip.text', 'var text = clip.text'],
  'a second name for a method': ['const auth = useAuth(); const { signOut } = auth; const leave = signOut', '() => leave()', 'auth.signOut()', 'auth.signOut()'],
  'a tested state named below the function that reads it': ['const auth = useAuth(); const show = () => { if (isIn) top() }; const isIn = auth.isAuthenticated', 'show', 'if auth.isAuthenticated {', 'if (auth.isAuthenticated) {'],
  'a state of an instance': ['const total = bag.total', '() => { count.set(total()) }', 'count = PyreonModel_bag.shared.total', 'count = PyreonModel_bag.total'],
  'a view of an instance, in a handler': ['', '() => { const twice = bag.twice; count.set(twice()) }', 'count = PyreonModel_bag.shared.twice', 'count = PyreonModel_bag.twice'],
  'an action of an instance': ['const add = bag.add', '() => add(2)', 'PyreonModel_bag.shared.add(2)', 'PyreonModel_bag.add(2L)'],
  'a part of a store beside another name': ['const cart = useCart()', '() => { const total = cart.store.total, more = 3; count.set(total() + more) }', 'pyreonAdd(PyreonStore_cart.shared.total, more)', 'pyreonAdd(PyreonStore_cart.total, more)'],
  'a part of a store after another name': ['const cart = useCart()', '() => { const more = 3, total = cart.store.total; count.set(total() + more) }', 'pyreonAdd(PyreonStore_cart.shared.total, more)', 'pyreonAdd(PyreonStore_cart.total, more)'],
  'a part of a store, by let': ['const cart = useCart(); let total = cart.store.total', '() => { count.set(total()) }', 'count = PyreonStore_cart.shared.total', 'count = PyreonStore_cart.total'],
  'a part of a store, by let in a handler': ['const cart = useCart()', '() => { let total = cart.store.total; count.set(total()) }', 'count = PyreonStore_cart.shared.total', 'count = PyreonStore_cart.total'],
  'a let that is written again is its own': ['let label = made.out', "() => { label = 'new'; console.log(label) }", 'label = "new"', 'label = "new"'],
  'a plain value taken in a handler is a copy': ['', '() => { const label = made.out; console.log(label) }', 'let label = made.out', 'val label = made.out'],
  'a value that was read is a copy': ['const cart = useCart()', '() => { let total = cart.store.total(); total = total + 1; count.set(total) }', 'var total = PyreonStore_cart.shared.total', 'var total = PyreonStore_cart.total'],
}

const USER = 'const auth = useAuth<Item>(); const user = auth.user'

/** States that are tested and never called. Kotlin keeps a null check for a `val`, not for a second read of the service. */
const TESTED: Readonly<Record<string, readonly [statements: string, handler: string, value: string, view?: string]>> = {
  'in a handler': [USER, '() => { if (user !== null) console.log(user.out) }', 'user = auth.user.value'],
  'with a second test': [USER, "() => { if (user !== null && user.out !== '') console.log('in') }", 'user = auth.user.value'],
  'by an early return': [`${USER}; function show() { if (user === null) return; console.log(user.out) }`, 'show', 'user = auth.user.value'],
  'for another value': [`${USER}; const label = user !== null ? user.out : 'guest'`, '() => console.log(label)', 'user = auth.user.value'],
  'before an element': [USER, 'top', 'user = auth.user.value', '{user !== null && <Text>{user.out}</Text>}'],
  'between two elements': [USER, 'top', 'user = auth.user.value', '{user !== null ? <Text>{user.out}</Text> : <Text>out</Text>}'],
  'by let': ['const auth = useAuth<Item>(); let user = auth.user', '() => { if (user !== null) console.log(user.out) }', 'user = auth.user.value'],
  'taken apart': ['const auth = useAuth<Item>(); const { user, signOut } = auth', '() => { if (user !== null) { console.log(user.out); signOut() } }', 'user = auth.user.value'],
  'taken apart in a handler': ['const auth = useAuth<Item>()', '() => { const { user } = auth; if (user !== null) console.log(user.out) }', 'user = auth.user.value'],
  'under a second name': [`${USER}; const person = user`, '() => { if (person !== null) console.log(person.out) }', 'user = auth.user.value'],
  'of a position': ['const geo = useGeolocation(); const latitude = geo.latitude', '() => { if (latitude !== null) console.log(latitude + 1) }', 'latitude = geo.latitude.value'],
  'of a map': ['const map = useMap(); const selected = map.selectedMarkerId', '() => { if (selected !== null) console.log(selected.length) }', 'selected = map.selectedMarkerId.value'],
  'of a payment': ['const pay = usePayments(); const purchasing = pay.purchasing', '() => { if (purchasing !== null) console.log(purchasing.length) }', 'purchasing = pay.purchasing.value'],
  'of a socket': ["const ws = useWebSocket('wss://x.dev'); const last = ws.lastMessage", '() => { if (last !== null) console.log(last.length) }', 'last = ws.lastMessage.value'],
}

const both = (source: string) => [transform(source, { target: 'swift' }), transform(source, { target: 'kotlin' })] as const
const times = (code: string, call: RegExp): number => code.match(call)?.length ?? 0

describe('a name for a part', () => {
  describe.each([['a service', SERVICE, /\bsignOut\b/g], ['a service taken apart', TAKEN, /\bsignOut\b/g], ['a store', STORE, /PyreonStore_cart(?:\.shared)?\.out\b/g]] as const)('of %s', (_, statements, part) => {
    it.each(Object.entries(HANDLERS))('%s', (_name, [handler, asPart, asOwn]) => {
      const [swift, kotlin] = both(file(component(statements, handler)))
      expect([swift.warnings, kotlin.warnings]).toEqual([[], []])
      for (const { code } of [swift, kotlin]) {
        const app = code.slice(code.search(/(?:struct|fun) App\b/))
        expect([times(app, part), times(app, /(?<![.\w])out\(\)/g)]).toEqual([asPart, asOwn])
      }
    })
  })

  it.each(Object.entries(VALUES))('%s', (_, [statements, handler, swiftHas, kotlinHas]) => {
    const [swift, kotlin] = both(file(component(statements, handler)))
    expect([swift.warnings, kotlin.warnings]).toEqual([[], []])
    expect(swift.code).toContain(swiftHas)
    expect(kotlin.code).toContain(kotlinHas)
  })

  it.each(Object.entries(TESTED))('a state that is tested is declared once: %s', (_, [statements, handler, value, view]) => {
    const [swift, kotlin] = both(file(component(statements, handler, 'App', view)))
    const read = value.slice(value.indexOf('= ') + 2)
    expect([swift.warnings, kotlin.warnings]).toEqual([[], []])
    expect(kotlin.code).toContain(`val ${value}`)
    expect(kotlin.code.split(read)).toHaveLength(2)
  })

  it('iOS unwraps a user that is tested', () => {
    const [statements, handler] = TESTED['in a handler']!
    expect(both(file(component(statements, handler)))[0].code).toContain('if let user = auth.user {')
  })

  it('an inner name that is tested says nothing about the outer one', () => {
    const handler = "() => { names().forEach((out) => { if (out !== 'a') console.log(out) }) }"
    for (const { code } of both(file(component(SERVICE, handler, 'App', '<Button onPress={out}>y</Button>')))) {
      expect(code).toContain('{ auth.signOut() }')
      expect(code).not.toMatch(/(?:let|val) out\b/)
    }
  })

  it('a function of an iOS view reads a part of a service that stands below it', () => {
    // A local function of a composable cannot read what is declared further down.
    const source = file(component('const show = () => { if (copied()) top() }; const clip = useClipboard(); const copied = clip.copied', 'show'))
    const { code, warnings } = transform(source, { target: 'swift' })
    expect(warnings).toEqual([])
    expect(code).toContain('if clip.copied {')
    expect(validateSwiftWithStubs(code).error ?? '').toBe('')
  }, 120_000)

  it('a name that nobody uses is not declared', () => {
    const [statements, handler] = VALUES['one called of two taken apart']!
    const beside = "() => { const { copied, copy } = clip; const keys = { copy: 'k' }; if (copied()) console.log(keys.copy) }"
    for (const { code } of [...both(file(component(statements, handler))), ...both(file(component(statements, beside)))]) expect(code).not.toMatch(/(?:let|val) copy\b/)
  })

  it('all of them build', () => {
    const cases: (readonly [statements: string, handler: string, view?: string])[] = [
      ...[SERVICE, TAKEN, STORE].flatMap((s) => Object.values(HANDLERS).map(([handler]) => [s, handler] as const)),
      ...Object.values(VALUES).map(([statements, handler]) => [statements, handler] as const),
      ...Object.values(TESTED).map(([statements, handler, , view]) => [statements, handler, view ?? ''] as const),
    ]
    const [swift, kotlin] = both(file(...cases.map(([statements, handler, view], i) => component(statements, handler, `Part${i}`, view))))
    expect([validateSwiftWithStubs(swift.code).error ?? '', validateKotlin(kotlin.code).error ?? '']).toEqual(['', ''])
  }, 240_000)

  /** What these give is declared, so its type is known. */
  const NAMED = ['function pick() { return top }', 'const pick = () => top', 'function pick() { return count() > 1 ? top : top }', 'function pick() { if (count() > 1) { return top } else { return top } }']

  it('a function that returns one by its name builds without a stated type', () => {
    const [swift, kotlin] = both(file(...NAMED.map((body, i) => component(body, '() => { pick()() }', `Gives${i}`))))
    expect([validateSwiftWithStubs(swift.code).error ?? '', validateKotlin(kotlin.code).error ?? '']).toEqual(['', ''])
  }, 240_000)

  it('a function that returns a function without a stated type is named where it does not build', () => {
    const warnings = (body: string, target: 'swift' | 'kotlin' = 'swift'): string[] => transform(file(component(body, 'top')), { target }).warnings.filter((w) => w.includes('returns a function'))
    for (const body of NAMED) expect([...warnings(body), ...warnings(body, 'kotlin')]).toEqual([])
    const made = 'function pick() { return () => { count.set(3) } }'
    expect(warnings(made)).toEqual([expect.stringMatching(/^(?:Component App: )?function `pick` returns a function, and its result type is not stated/)])
    expect(warnings(made, 'kotlin')).toEqual([])
    for (const body of ['const pick = () => { if (count() > 1) return top; return undefined }', 'const pick = () => { const end = () => { count.set(0) }; return end }']) {
      expect([...warnings(body), ...warnings(body, 'kotlin')]).toHaveLength(2)
    }
    for (const body of ['function pick() { const top = 3; return top }', 'const pick = () => { names().forEach(() => { count.set(2); return top }); count.set(1) }', 'const pick = (pick: any) => { count.set(1); return pick }']) {
      expect([...warnings(body), ...warnings(body, 'kotlin')]).toEqual([])
    }
    for (const target of ['swift', 'kotlin'] as const) {
      expect(warnings('const start = () => { count.set(1); return () => { count.set(0) } }', target)).toEqual([expect.stringContaining(`does not build on ${target === 'swift' ? 'iOS' : 'Android'}. State the type: \`function start(…): () => void\`.`)])
      expect(warnings('const start = (): (() => void) => { count.set(1); return () => { count.set(0) } }', target)).toEqual([])
      expect(warnings('const start = (start: string) => { count.set(1); return start }', target)).toEqual([])
    }
    for (const body of ['function pick(): () => void { return top }', 'function pick() { return count() }', 'function pick() { top() }', 'const clip = useClipboard(); function pick() { return clip.copied }', 'function pick() { return row.out }']) {
      expect(warnings(body)).toEqual([])
    }
  })
})
