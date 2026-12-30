// A service method's arguments are built as its declared parameter types (`ServiceDescriptor.methodParams`, #5105).
// The web passes plain objects and closures; the runtimes take nominal types. Without the parameter's type an object
// literal had no contextual type and lowered to a tuple, which built on neither target. Two services use it here:
// `@pyreon/hooks`' payments (`pay.connect(() => ({ purchase, restore }))`, a closure returning the struct) and a
// plugin's own service (`acme.configure({ … })`, the struct passed directly, with an optional field left out).
// A shape the parameter cannot be built from stops the compile with a message that names the call (#5306).
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createCompiler } from '../compiler'
import type { CompilerPlugin } from '../plugin-api'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { FIRST_PARTY_PLUGINS } from '../../../../../scripts/native-first-party-plugins'
import { canRunKotlinLite, canRunSwift, jvmPath } from './differential-harness'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const CONNECT = `
import { usePayments } from '@pyreon/hooks'
export function Paywall() {
  const pay = usePayments()
  return (
    <Stack>
      <Button onPress={() => pay.connect(() => ({
        purchase: (p) => pay.purchaseSucceeded(p),
        restore: (r) => pay.restored(r, ['pro']),
      }))}>Connect</Button>
    </Stack>
  )
}
`

describe('pay.connect(() => ({ purchase, restore })) builds the runtime actions (#5105)', () => {
  it('a block body with one return builds the same as the expression body', () => {
    const block = CONNECT.replace('pay.connect(() => ({', 'pay.connect(() => { return {').replace("}))}>Connect", "} })}>Connect")
    for (const target of ['swift', 'kotlin'] as const) {
      const r = transform(block, { target })
      expect(r.warnings, target).toEqual([])
      expect(r.code, target).toBe(transform(CONNECT, { target }).code)
    }
  })
  it('a name for the method builds the same as the method', () => {
    const named = CONNECT.replace('usePayments()\n', 'usePayments()\n  const connect = pay.connect\n').replace('=> pay.connect(', '=> connect(')
    for (const target of ['swift', 'kotlin'] as const) {
      const r = transform(named, { target })
      expect(r.warnings, target).toEqual([])
      expect(r.code, target).toBe(transform(CONNECT, { target }).code)
    }
  })
  it('Swift: the labelled register closure returns PyreonPaymentActions, with no warning', () => {
    const r = transform(CONNECT, { target: 'swift' })
    expect(r.warnings).toEqual([])
    expect(r.code).toContain(
      'pay.connect(register: { PyreonPaymentActions(purchase: { p in pay.purchaseSucceeded(p) }, restore: { r in pay.restored(r, ["pro"]) }) })',
    )
  })
  it('Kotlin: the register closure returns PyreonPaymentActions, with no warning', () => {
    const r = transform(CONNECT, { target: 'kotlin' })
    expect(r.warnings).toEqual([])
    expect(r.code).toContain(
      'pay.connect({ PyreonPaymentActions(purchase = { p -> pay.purchaseSucceeded(p) }, restore = { r -> pay.restored(r, listOf("pro")) }) })',
    )
  })
  it.runIf(isSwiftcAvailable())('swiftc accepts it', () => {
    const v = validateSwiftWithStubs(transform(CONNECT, { target: 'swift' }).code)
    expect(v.ok, v.ok ? '' : String(v.error)).toBe(true)
  }, 180_000)
  it.runIf(isKotlincAvailable())('kotlinc accepts it', () => {
    const v = validateKotlin(transform(CONNECT, { target: 'kotlin' }).code)
    expect(v.ok, v.ok ? '' : String(v.error)).toBe(true)
  }, 180_000)
})

// The other ways ordinary code writes the same actions. Each one is built as PyreonPaymentActions and compiles.
const SHAPES = `
import { usePayments, type PyreonPaymentActions } from '@pyreon/hooks'
export function MethodShorthand() {
  const pay = usePayments()
  return <Button onPress={() => pay.connect(() => ({ purchase(p) { pay.purchaseSucceeded(p) }, restore(r) { pay.restored(r, []) } }))}>a</Button>
}
export function FunctionExpressions() {
  const pay = usePayments()
  return <Button onPress={() => pay.connect(() => ({ purchase: function (p) { pay.purchaseSucceeded(p) }, restore: function (r) { pay.restored(r, []) } }))}>b</Button>
}
export function AnnotatedBinding() {
  const pay = usePayments()
  const actions: PyreonPaymentActions = { purchase: (p) => pay.purchaseSucceeded(p), restore: (r) => pay.restored(r, []) }
  return <Button onPress={() => pay.connect(() => actions)}>c</Button>
}
export function BindingTypedFromUse() {
  const pay = usePayments()
  const actions = { purchase: (p: any) => pay.purchaseSucceeded(p), restore: (r: any) => pay.restored(r, []) }
  return <Button onPress={() => pay.connect(() => actions)}>d</Button>
}
export function ShorthandHandlers() {
  const pay = usePayments()
  const purchase = (p: any) => pay.purchaseSucceeded(p)
  const restore = (r: any) => pay.restored(r, [])
  return <Button onPress={() => pay.connect(() => ({ purchase, restore }))}>e</Button>
}
export function NamedFactory() {
  const pay = usePayments()
  const make = (): PyreonPaymentActions => ({ purchase: (p) => pay.purchaseSucceeded(p), restore: (r) => pay.restored(r, []) })
  return <Button onPress={() => pay.connect(make)}>f</Button>
}
export function UntypedFactory() {
  const pay = usePayments()
  const make = () => ({ purchase: (p: any) => pay.purchaseSucceeded(p), restore: (r: any) => pay.restored(r, []) })
  return <Button onPress={() => pay.connect(make)}>g</Button>
}
`

describe('the other ways to write the actions build too', () => {
  it('each one is built as PyreonPaymentActions, with no warning', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const r = transform(SHAPES, { target })
      expect(r.warnings, target).toEqual([])
      expect(r.code.match(/pay\.connect\(/g)?.length, target).toBe(7)
      expect(r.code, target).not.toMatch(/pay\.connect\((register: )?make\)/)
    }
  })
  it('Swift: a method shorthand and a function expression are closures', () => {
    const code = transform(SHAPES, { target: 'swift' }).code
    expect(code).toContain('pay.connect(register: { PyreonPaymentActions(purchase: { p in pay.purchaseSucceeded(p) }, restore: { r in pay.restored(r, []) }) })')
  })
  it.runIf(isSwiftcAvailable())('swiftc accepts every shape', () => {
    const v = validateSwiftWithStubs(transform(SHAPES, { target: 'swift' }).code)
    expect(v.ok, v.ok ? '' : String(v.error)).toBe(true)
  }, 180_000)
  it.runIf(isKotlincAvailable())('kotlinc accepts every shape', () => {
    const v = validateKotlin(transform(SHAPES, { target: 'kotlin' }).code)
    expect(v.ok, v.ok ? '' : String(v.error)).toBe(true)
  }, 180_000)
})

// Handlers declared outside the component, and handlers that take fewer parameters than the runtime passes.
const HANDLERS = `
import { usePayments, type PyreonPaymentActions, type PyreonPurchase, type PyreonRestore } from '@pyreon/hooks'
import { signal } from '@pyreon/reactivity'
import { defineStore } from '@pyreon/store'
const seen = signal(0)
function bought(p: PyreonPurchase): void { seen.set(seen() + 1) }
function counted(): void { seen.set(seen() + 1) }
const useCart = defineStore('cart', () => {
  const count = signal(0)
  const buy = (p: PyreonPurchase) => { count.set(count() + 1) }
  const clear = () => { count.set(0) }
  return { count, buy, clear }
})
export function ModuleFunctions() {
  const pay = usePayments()
  return <Button onPress={() => pay.connect(() => ({ purchase: bought, restore: counted }))}>a</Button>
}
export function StoreActions() {
  const pay = usePayments()
  const cart = useCart()
  return <Button onPress={() => pay.connect(() => ({ purchase: cart.store.buy, restore: cart.store.clear }))}>b</Button>
}
export function AnnotatedBindingOfThem() {
  const pay = usePayments()
  const actions: PyreonPaymentActions = { purchase: bought, restore: () => {} }
  return <Button onPress={() => pay.connect(() => actions)}>c</Button>
}
export function NoParameters() {
  const pay = usePayments()
  return <Button onPress={() => pay.connect(() => ({ purchase: () => pay.entitled(['x']), restore() { pay.entitled(['y']) } }))}>d</Button>
}
export function TypedComponentFunctions() {
  const pay = usePayments()
  const purchase = (p: PyreonPurchase) => pay.purchaseSucceeded(p)
  const restore = (r: PyreonRestore) => pay.restored(r, [])
  return <Button onPress={() => pay.connect(() => ({ purchase, restore }))}>e</Button>
}
export function HiddenServiceName() {
  const pay = usePayments()
  const total = signal(0)
  return (
    <Stack>
      <Button onPress={() => [{ connect: 1 }].forEach((pay) => total.set(pay.connect))}>f</Button>
      <Button onPress={() => pay.connect(() => ({ purchase: counted, restore: counted }))}>g</Button>
    </Stack>
  )
}
`

describe('a handler declared elsewhere, or with fewer parameters, builds', () => {
  it('Swift: the closure takes every parameter the runtime passes, with no warning', () => {
    const r = transform(HANDLERS, { target: 'swift' })
    expect(r.warnings).toEqual([])
    expect(r.code).toContain('PyreonPaymentActions(purchase: { __p0 in bought(__p0) }, restore: { __p0 in counted() })')
    expect(r.code).toContain('PyreonPaymentActions(purchase: { __p0 in PyreonStore_cart.shared.buy(__p0) }, restore: { __p0 in PyreonStore_cart.shared.clear() })')
    expect(r.code).toContain('PyreonPaymentActions(purchase: { _ in pay.entitled(["x"]) }, restore: { _ in pay.entitled(["y"]) })')
  })
  it('Kotlin: the same, with no warning', () => {
    const r = transform(HANDLERS, { target: 'kotlin' })
    expect(r.warnings).toEqual([])
    expect(r.code).toContain('PyreonPaymentActions(purchase = { __p0 -> bought(__p0) }, restore = { __p0 -> counted() })')
    expect(r.code).toContain('PyreonPaymentActions(purchase = { __p0 -> PyreonStore_cart.buy(__p0) }, restore = { __p0 -> PyreonStore_cart.clear() })')
  })
  it.runIf(isSwiftcAvailable())('swiftc accepts every one', () => {
    const v = validateSwiftWithStubs(transform(HANDLERS, { target: 'swift' }).code)
    expect(v.ok, v.ok ? '' : String(v.error)).toBe(true)
  }, 180_000)
  it.runIf(isKotlincAvailable())('kotlinc accepts every one', () => {
    const v = validateKotlin(transform(HANDLERS, { target: 'kotlin' }).code)
    expect(v.ok, v.ok ? '' : String(v.error)).toBe(true)
  }, 180_000)
  it('a call on a nested binding that hides the service is an ordinary call', () => {
    const src = `
import { usePayments } from '@pyreon/hooks'
type Link = { connect: (n: number) => void }
export function Hidden(props: { links: Link[] }) {
  const pay = usePayments()
  return <Button onPress={() => props.links.forEach((pay) => pay.connect(1))}>a</Button>
}
`
    expect(transform(src, { target: 'swift' }).code).toContain('pay.connect(1)')
    expect(transform(src, { target: 'kotlin' }).code).toContain('pay.connect(1L)')
  })
  it('a module function with an untyped parameter is refused with the annotation to write', () => {
    const src = HANDLERS.replace('function bought(p: PyreonPurchase)', 'function bought(p: any)')
    for (const target of ['swift', 'kotlin'] as const) {
      expect(() => transform(src, { target }), target).toThrow(/untyped .* parameter 1.*Annotate it as `PyreonPurchase`/)
    }
  })
})

describe('a getter or setter in an object literal is named, never a closure in the field', () => {
  const accessor = (member: string) => `
type O = { total: number; n: number }
function a(): number { return 2 }
const mk = (): O => ({ ${member}, n: 1 })
export function A() { return <Text>{mk().n}</Text> }
`
  it.each([
    ['get total() { return a() * 2 }', /A getter in an object literal \(`get total\(\)/],
    ['set total(v: number) { }', /A setter in an object literal \(`set total\(v\)/],
    ["get 'total'() { return a() * 2 }", /A getter in an object literal \(`get total\(\)/],
  ])('%s', (member, message) => {
    for (const target of ['swift', 'kotlin'] as const) {
      const r = transform(accessor(member), { target })
      expect(r.warnings.join('\n'), target).toMatch(message)
      expect(r.code, target).not.toContain('pyreonMul')
    }
  })
  it('a service argument with one stops the compile: the field is missing', () => {
    const src = CONNECT.replace('purchase: (p) => pay.purchaseSucceeded(p)', 'get purchase() { return (p: any) => pay.purchaseSucceeded(p) }')
    for (const target of ['swift', 'kotlin'] as const) {
      expect(() => transform(src, { target }), target).toThrow(/leaves out `purchase`/)
    }
  })
})

describe('a shape the parameter cannot be built from stops the compile and names the call (#5306)', () => {
  const cases: [string, string, string, RegExp][] = [
    ['a closure returning a value of unknown type', '', 'pay.connect(() => actions)', /`PyreonPaymentActions` is given a value the compiler cannot type/],
    ['a value that is not a function', '', 'pay.connect(make)', /a function is expected/],
    [
      'an object literal with a field the struct does not have',
      '',
      'pay.connect(() => ({ purchase: (p) => pay.purchaseSucceeded(p), restore: (r) => pay.restored(r, []), refund: () => {} }))',
      /the object literal has `refund`, which `PyreonPaymentActions` does not declare/,
    ],
    ['an object literal missing a field', '', 'pay.connect(() => ({ purchase: (p) => pay.purchaseSucceeded(p) }))', /leaves out `restore`/],
    [
      'a closure that does more than return the actions',
      '',
      'pay.connect(() => { console.log("x"); return { purchase: (p) => pay.purchaseSucceeded(p), restore: (r) => pay.restored(r, []) } })',
      /a closure for `PyreonPaymentActions` does more than return it/,
    ],
    ['no argument', '', 'pay.connect()', /`pay\.connect\(…\)`: it is passed 0 arguments and declares 1/],
    ['an extra argument', '', 'pay.connect(() => actions, 1)', /it is passed 2 arguments and declares 1/],
    ['the method given to a function', '  const run = (f: any) => f(() => 1)', 'run(pay.connect)', /`pay\.connect`: the method is read as a value/],
    ['the method in a list', '  const all = [pay.connect]', 'all[0]!(() => 1)', /`pay\.connect`: the method is read as a value/],
    ['a name for the method, called with a value of unknown type', '  const c = pay.connect', 'c(() => actions)', /argument 1 of `pay\.connect\(…\)`: `PyreonPaymentActions` is given a value the compiler cannot type/],
  ]
  it.each(cases)('%s', (_why, pre, call, message) => {
    const src = `
import { usePayments } from '@pyreon/hooks'
export function Paywall() {
  const pay = usePayments()
${pre}
  return <Button onPress={() => ${call}}>Connect</Button>
}
`
    for (const target of ['swift', 'kotlin'] as const) {
      expect(() => transform(src, { target }), target).toThrow(message)
      expect(() => transform(src, { target }), target).toThrow(/\[Pyreon\] .*#5306/)
    }
  })
})

it('a method called on the hook itself stops the compile and says to declare the hook', () => {
  const src = `import { usePayments } from '@pyreon/hooks'
export function Paywall() { return <Button onPress={() => usePayments().connect(() => 1)}>Connect</Button> }`
  for (const target of ['swift', 'kotlin'] as const) expect(() => transform(src, { target }), target).toThrow('`usePayments()` is called inside other code')
})

// A plugin's own service: the struct is the argument itself, and an optional field may be left out.
const num = { kind: 'number' as const }
const dbl = { kind: 'number' as const, float: true as const }
const str = { kind: 'string' as const }
const ref = (name: string) => ({ kind: 'typeRef' as const, name, args: [] })

const ACME_SWIFT = `
public struct AcmeOptions {
  public let name: String
  public let retries: Int
  public init(name: String, retries: Int = 3) { self.name = name; self.retries = retries }
}
public struct Outer {
  public let inner: AcmeOptions
  public let ratio: Double
  public init(inner: AcmeOptions, ratio: Double) { self.inner = inner; self.ratio = ratio }
}
`

const ACME_KOTLIN = `
class AcmeOptions(val name: String, val retries: Long = 3L)
class Outer(val inner: AcmeOptions, val ratio: Double)
`

const acmePlugin: CompilerPlugin = {
  name: '@acme/thing',
  apiVersion: 2,
  modules: ['@acme/thing'],
  services: {
    useAcme: {
      swift: 'AcmeClient()',
      kotlin: ['val {id} = remember { AcmeClient() }'],
      methodParams: {
        configure: [{ type: ref('AcmeOptions'), swiftLabel: 'options' }],
        connect: [{ type: str }, { type: ref('AcmeOptions') }],
        setRetries: [{ type: num }],
        setRatio: [{ type: dbl }],
        nest: [{ type: ref('Outer') }],
      },
      structs: [
        {
          name: 'AcmeOptions',
          fields: [
            { name: 'name', type: str },
            { name: 'retries', type: num, optional: true },
          ],
        },
        { name: 'Outer', fields: [{ name: 'inner', type: ref('AcmeOptions') }, { name: 'ratio', type: dbl }] },
      ],
    },
  },
  stubs: {
    swift: (source) =>
      source.includes('AcmeClient')
        ? `${ACME_SWIFT}
@Observable public final class AcmeClient {
  public init() {}
  public func configure(options: AcmeOptions) {}
  public func connect(_ url: String, _ options: AcmeOptions) {}
  public func setRetries(_ n: Int) {}
  public func setRatio(_ x: Double) {}
  public func nest(_ o: Outer) {}
}
`
        : '',
    kotlin: (source) =>
      source.includes('AcmeClient')
        ? `${ACME_KOTLIN}
class AcmeClient {
  fun configure(options: AcmeOptions) {}
  fun connect(url: String, options: AcmeOptions) {}
  fun setRetries(n: Long) {}
  fun setRatio(x: Double) {}
  fun nest(o: Outer) {}
}
`
        : '',
  },
}

const acme = createCompiler({ discovered: FIRST_PARTY_PLUGINS, plugins: [acmePlugin] })

const ACME = `
import { signal } from '@pyreon/reactivity'
import { useAcme } from '@acme/thing'
export function Settings() {
  const acme = useAcme()
  const n = signal(2)
  return (
    <Stack>
      <Button onPress={() => acme.configure({ name: 'main', retries: 5 })}>Configure</Button>
      <Button onPress={() => acme.connect('wss://x', { name: 'side' })}>Connect</Button>
      <Button onPress={() => acme.setRatio(2)}>Ratio</Button>
      <Button onPress={() => acme.setRatio(n())}>Ratio n</Button>
      <Button onPress={() => acme.nest({ ratio: 1, inner: { name: 'i' } })}>Nest</Button>
    </Stack>
  )
}
`

describe('a plugin service takes a runtime struct directly', () => {
  it('Swift: the struct in initialiser order, the label where the runtime declares one, an optional field left out', () => {
    const r = acme.transform(ACME, { target: 'swift' })
    expect(r.warnings).toEqual([])
    expect(r.code).toContain('acme.configure(options: AcmeOptions(name: "main", retries: 5))')
    expect(r.code).toContain('acme.connect("wss://x", AcmeOptions(name: "side"))')
    expect(r.code).toContain('acme.nest(Outer(inner: AcmeOptions(name: "i"), ratio: 1.0))')
  })
  it('Kotlin: named arguments in the literal order', () => {
    const r = acme.transform(ACME, { target: 'kotlin' })
    expect(r.warnings).toEqual([])
    expect(r.code).toContain('acme.configure(AcmeOptions(name = "main", retries = 5L))')
    expect(r.code).toContain('acme.connect("wss://x", AcmeOptions(name = "side"))')
    expect(r.code).toContain('acme.nest(Outer(ratio = 1.0, inner = AcmeOptions(name = "i")))')
  })
  it('a whole number for a Double parameter is a Double on both targets (a Kotlin `2` is a Long)', () => {
    const swift = acme.transform(ACME, { target: 'swift' }).code
    const kotlin = acme.transform(ACME, { target: 'kotlin' }).code
    expect(swift).toContain('acme.setRatio(2.0)')
    expect(kotlin).toContain('acme.setRatio(2.0)')
    expect(swift).toContain('acme.setRatio(Double(n))')
    expect(kotlin).toContain('acme.setRatio((n).toDouble())')
  })
  it('a fractional number for an integer parameter stops the compile (truncating would differ from the web)', () => {
    for (const call of ['acme.setRetries(1.5)', "acme.configure({ name: 'a', retries: 2.5 })"]) {
      const src = ACME.replace("acme.configure({ name: 'main', retries: 5 })", call)
      for (const target of ['swift', 'kotlin'] as const) {
        expect(() => acme.transform(src, { target }), `${call} ${target}`).toThrow(/an integer parameter is given a fractional number.*#5306/)
      }
    }
  })
  it.runIf(isSwiftcAvailable())('swiftc accepts it', () => {
    const v = validateSwiftWithStubs(acme.transform(ACME, { target: 'swift' }).code, { augment: [acmePlugin.stubs!] })
    expect(v.ok, v.ok ? '' : String(v.error)).toBe(true)
  }, 180_000)
  it.runIf(isKotlincAvailable())('kotlinc accepts it', () => {
    const v = validateKotlin(acme.transform(ACME, { target: 'kotlin' }).code, { augment: [acmePlugin.stubs!] })
    expect(v.ok, v.ok ? '' : String(v.error)).toBe(true)
  }, 180_000)
})

// The literal's values run in the order written, as on the web. Swift's memberwise initialiser takes the struct's field
// order and Kotlin's constructor its parameter order; the emitted argument is run on both and its order compared.
const ORDER = `
import { useAcme } from '@acme/thing'
function a(): string { return 'x' }
function b(): number { return 1 }
function r(): number { return 0.5 }
export function Settings() {
  const acme = useAcme()
  return (
    <Stack>
      <Button onPress={() => acme.configure({ retries: b(), name: a() })}>flat</Button>
      <Button onPress={() => acme.nest({ ratio: r(), inner: { retries: b(), name: a() } })}>nested</Button>
    </Stack>
  )
}
`

const ORDER_CASES = [
  { method: 'configure', web: 'ba' },
  { method: 'nest', web: 'rba' },
] as const

/** The argument text of the first `acme.<method>(…)` call in the emit, without a Swift label. */
function emittedArgument(code: string, method: string): string {
  const start = code.indexOf(`acme.${method}(`) + `acme.${method}(`.length
  let depth = 1
  let i = start
  for (; i < code.length && depth > 0; i++) {
    if (code[i] === '(') depth++
    else if (code[i] === ')') depth--
  }

  return code.slice(start, i - 1).replace(/^options: /, '')
}

describe('the literal values run in the order written (M1)', () => {
  it('the web order is the literal order', () => {
    for (const { method, web } of ORDER_CASES) {
      let order = ''
      const a = () => ((order += 'a'), 'x')
      const b = () => ((order += 'b'), 1)
      const r = () => ((order += 'r'), 0.5)
      if (method === 'configure') void { retries: b(), name: a() }
      else void { ratio: r(), inner: { retries: b(), name: a() } }
      expect(order, method).toBe(web)
    }
  })
  it.runIf(canRunSwift())('Swift runs them in that order', () => {
    const code = acme.transform(ORDER, { target: 'swift' }).code
    const dir = mkdtempSync(join(tmpdir(), 'pyreon-service-order-swift-'))
    try {
      const main = `${ACME_SWIFT}
var order = ""
func a() -> String { order += "a"; return "x" }
func b() -> Int { order += "b"; return 1 }
func r() -> Double { order += "r"; return 0.5 }
${ORDER_CASES.map(({ method }) => `order = ""; let _ = ${emittedArgument(code, method)}; print(order)`).join('\n')}
`
      writeFileSync(join(dir, 'main.swift'), main)
      execFileSync('swiftc', ['-o', join(dir, 'run'), join(dir, 'main.swift')], { stdio: 'pipe' })
      const out = execFileSync(join(dir, 'run'), { encoding: 'utf8' }).trim().split('\n')
      expect(out).toEqual(ORDER_CASES.map((c) => c.web))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 180_000)
  it.runIf(canRunKotlinLite())('Kotlin runs them in that order', () => {
    const code = acme.transform(ORDER, { target: 'kotlin' }).code
    const dir = mkdtempSync(join(tmpdir(), 'pyreon-service-order-kotlin-'))
    try {
      const main = `${ACME_KOTLIN}
var order = ""
fun a(): String { order += "a"; return "x" }
fun b(): Long { order += "b"; return 1L }
fun r(): Double { order += "r"; return 0.5 }
fun main() {
${ORDER_CASES.map(({ method }) => `  order = ""; ${emittedArgument(code, method)}; println(order)`).join('\n')}
}
`
      writeFileSync(join(dir, 'Main.kt'), main)
      execFileSync('kotlinc', ['-nowarn', join(dir, 'Main.kt'), '-include-runtime', '-d', join(dir, 'run.jar')], { stdio: 'pipe' })
      const out = execFileSync(jvmPath()!, ['-cp', join(dir, 'run.jar'), 'MainKt'], { encoding: 'utf8' }).trim().split('\n')
      expect(out).toEqual(ORDER_CASES.map((c) => c.web))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 240_000)
})
