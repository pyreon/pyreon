// A service method's arguments are built as its declared parameter types (`ServiceDescriptor.methodParams`, #5105).
// The web passes plain objects and closures; the runtimes take nominal types. Without the parameter's type an object
// literal had no contextual type and lowered to a tuple, which built on neither target. Two services use it here:
// `@pyreon/hooks`' payments (`pay.connect(() => ({ purchase, restore }))`, a closure returning the struct) and a
// plugin's own service (`acme.configure({ … })`, the struct passed directly, with an optional field left out).
import { describe, expect, it } from 'vitest'
import { createCompiler } from '../compiler'
import type { CompilerPlugin } from '../plugin-api'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { FIRST_PARTY_PLUGINS } from '../../../../../scripts/native-first-party-plugins'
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

describe('an argument shape the parameter cannot be built from is named', () => {
  const cases: [string, string][] = [
    ['a closure that does not return an object literal', 'pay.connect(() => actions)'],
    ['a value that is not a closure', 'pay.connect(make)'],
    ['an object literal with a field the struct does not have', 'pay.connect(() => ({ purchase: (p) => pay.purchaseSucceeded(p), restore: (r) => pay.restored(r, []), refund: () => {} }))'],
    ['an object literal missing a field', 'pay.connect(() => ({ purchase: (p) => pay.purchaseSucceeded(p) }))'],
  ]
  it.each(cases)('%s', (_why, call) => {
    const src = `
import { usePayments } from '@pyreon/hooks'
export function Paywall() {
  const pay = usePayments()
  return <Button onPress={() => ${call}}>Connect</Button>
}
`
    for (const target of ['swift', 'kotlin'] as const) {
      const w = transform(src, { target }).warnings.join('\n')
      expect(w, target).toContain('Argument 1 of `pay.connect(…)` is built as a native runtime type')
    }
  })
})

// A plugin's own service: the struct is the argument itself, and an optional field may be left out.
const num = { kind: 'number' as const }
const str = { kind: 'string' as const }

const acmePlugin: CompilerPlugin = {
  name: '@acme/thing',
  apiVersion: 2,
  modules: ['@acme/thing'],
  services: {
    useAcme: {
      swift: 'AcmeClient()',
      kotlin: ['val {id} = remember { AcmeClient() }'],
      methodParams: {
        configure: [{ type: { kind: 'typeRef', name: 'AcmeOptions', args: [] }, swiftLabel: 'options' }],
        connect: [{ type: str }, { type: { kind: 'typeRef', name: 'AcmeOptions', args: [] } }],
      },
      structs: [
        {
          name: 'AcmeOptions',
          fields: [
            { name: 'name', type: str },
            { name: 'retries', type: num, optional: true },
          ],
        },
      ],
    },
  },
  stubs: {
    swift: (source) =>
      source.includes('AcmeClient')
        ? `
public struct AcmeOptions {
  public let name: String
  public let retries: Int
  public init(name: String, retries: Int = 3) { self.name = name; self.retries = retries }
}
@Observable public final class AcmeClient {
  public init() {}
  public func configure(options: AcmeOptions) {}
  public func connect(_ url: String, _ options: AcmeOptions) {}
}
`
        : '',
    kotlin: (source) =>
      source.includes('AcmeClient')
        ? `
class AcmeOptions(val name: String, val retries: Long = 3L)
class AcmeClient {
  fun configure(options: AcmeOptions) {}
  fun connect(url: String, options: AcmeOptions) {}
}
`
        : '',
  },
}

const acme = createCompiler({ discovered: FIRST_PARTY_PLUGINS, plugins: [acmePlugin] })

const ACME = `
import { useAcme } from '@acme/thing'
export function Settings() {
  const acme = useAcme()
  return (
    <Stack>
      <Button onPress={() => acme.configure({ name: 'main', retries: 5 })}>Configure</Button>
      <Button onPress={() => acme.connect('wss://x', { name: 'side' })}>Connect</Button>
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
  })
  it('Kotlin: the same, by position', () => {
    const r = acme.transform(ACME, { target: 'kotlin' })
    expect(r.warnings).toEqual([])
    expect(r.code).toContain('acme.configure(AcmeOptions(name = "main", retries = 5L))')
    expect(r.code).toContain('acme.connect("wss://x", AcmeOptions(name = "side"))')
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
