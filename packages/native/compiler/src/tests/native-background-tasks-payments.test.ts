// `useBackgroundTasks()` (BG-1) and `usePayments().connectStore` (PAY-1) — the
// native emit of the two shipping-path vocabularies, and the named warnings
// for the target that cannot have the capability.
//
//   useBackgroundTasks  Android: rememberPyreonBackgroundTasks() (WorkManager), no warning.
//                       iOS: an in-process container stopped on disappear, and a NAMED warning
//                       (no BGTaskScheduler) — never a silent no-op.
//   connectStore        iOS: StoreKit 2 inside PyreonPayments, no warning.
//                       Android: no Play Billing edge — a NAMED warning, only when the source
//                       actually calls connectStore (a state-only paywall is not warned about).
//
// Device proof lives in examples/native-router-demo (BackgroundTasks*, Payments*,
// StoreKitTests); this file holds the emit and the stub type gates.

import { describe, expect, it } from 'vitest'
import { BACKGROUND_TASKS_IOS_WARNING, PAYMENTS_ANDROID_WARNING } from '../../../../fundamentals/hooks/src/native-plugin'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const BACKGROUND = `
import { useBackgroundTasks } from '@pyreon/hooks'
import { signal } from '@pyreon/reactivity'
export function BackgroundPage() {
  const bg = useBackgroundTasks()
  const synced = signal(0)
  return (
    <Stack>
      <Text data-testid="bg-runs">Runs: {bg.runs}</Text>
      <Text data-testid="bg-last">Last: {bg.lastRun === '' ? 'none' : bg.lastRun}</Text>
      <Text data-testid="bg-state">Sync: {bg.isScheduled('sync') ? 'scheduled' : 'idle'}</Text>
      <Button onPress={() => bg.schedule('sync', () => synced.set(synced() + 1))}>Sync later</Button>
      <Button onPress={() => bg.schedulePeriodic('refresh', 15, () => synced.set(synced() + 10))}>Refresh</Button>
      <Button onPress={() => bg.cancel('refresh')}>Stop</Button>
    </Stack>
  )
}
`

const PAYWALL = (connect: boolean): string => `
import { usePayments } from '@pyreon/hooks'
export function Paywall() {
  const pay = usePayments()
  return (
    <Stack>
      <Text>Products: {pay.products.length}</Text>
      <Text>Pro: {pay.owns('pro') ? 'owned' : 'not owned'}</Text>
      <Text>Error: {pay.error ? pay.error.message : 'none'}</Text>
      ${connect ? "<Button onPress={() => pay.connectStore(['pro', 'coins'])}>Connect</Button>" : ''}
      <Button onPress={() => pay.purchase('pro')}>Buy</Button>
      <Button onPress={() => pay.restore()}>Restore</Button>
    </Stack>
  )
}
`

describe('useBackgroundTasks() native emit (BG-1)', () => {
  it('Swift: an in-process container, stopped on disappear, and the limitation is NAMED', () => {
    const r = transform(BACKGROUND, { target: 'swift' })
    expect(r.code).toContain('@State private var bg = PyreonBackgroundTasks()')
    expect(r.code).toContain('.onDisappear { bg.stop() }')
    expect(r.code).toContain('bg.schedule("sync", {')
    expect(r.code).toContain('bg.schedulePeriodic("refresh", 15, {')
    expect(r.code).toContain('bg.isScheduled("sync")')
    expect(r.warnings).toEqual([BACKGROUND_TASKS_IOS_WARNING])
    expect(BACKGROUND_TASKS_IOS_WARNING).toContain('BGTaskScheduler')
  })

  it('Kotlin: the WorkManager-backed factory, Compose state read with .value, no warning', () => {
    const r = transform(BACKGROUND, { target: 'kotlin' })
    expect(r.code).toContain('val bg = rememberPyreonBackgroundTasks()')
    expect(r.code).toContain('bg.runs.value')
    expect(r.code).toContain('bg.lastRun.value')
    expect(r.code).toContain('bg.schedule("sync", {')
    expect(r.code).toContain('bg.schedulePeriodic("refresh", 15L, {')
    expect(r.warnings).toEqual([])
  })

  it('a file that does not use it is not warned about', () => {
    const r = transform(PAYWALL(false), { target: 'swift' })
    expect(r.warnings).not.toContain(BACKGROUND_TASKS_IOS_WARNING)
  })

  describe.runIf(isSwiftcAvailable())('swiftc against stubs', () => {
    it('typechecks', () => {
      const v = validateSwiftWithStubs(transform(BACKGROUND, { target: 'swift' }).code)
      expect(v.ok, v.ok ? '' : String(v.error)).toBe(true)
    })
  })

  describe.runIf(isKotlincAvailable())('kotlinc against stubs', () => {
    it('compiles', () => {
      const v = validateKotlin(transform(BACKGROUND, { target: 'kotlin' }).code)
      expect(v.ok, v.ok ? '' : String(v.error)).toBe(true)
    })
  })
})

describe('usePayments().connectStore native emit (PAY-1)', () => {
  it('Swift: connectStore flows through to the StoreKit 2 container, no warning', () => {
    const r = transform(PAYWALL(true), { target: 'swift' })
    expect(r.code).toContain('@State private var pay = PyreonPayments()')
    expect(r.code).toContain('pay.connectStore(["pro", "coins"])')
    expect(r.warnings).toEqual([])
  })

  it('Kotlin: connectStore is lowered and the missing Play Billing edge is NAMED', () => {
    const r = transform(PAYWALL(true), { target: 'kotlin' })
    expect(r.code).toContain('pay.connectStore(listOf("pro", "coins"))')
    expect(r.warnings).toEqual([PAYMENTS_ANDROID_WARNING])
    expect(PAYMENTS_ANDROID_WARNING).toContain('Google Play Billing')
  })

  it('Kotlin: a paywall that never calls connectStore is not warned about', () => {
    expect(transform(PAYWALL(false), { target: 'kotlin' }).warnings).toEqual([])
  })

  it('the warning follows the binding, not the method name', () => {
    const other = `
import { usePayments } from '@pyreon/hooks'
export function Paywall() {
  const pay = usePayments()
  const shop = { connectStore: (ids: string[]) => ids.length }
  return <Button onPress={() => shop.connectStore(['pro'])}>{pay.products.length}</Button>
}
`
    expect(transform(other, { target: 'kotlin' }).warnings).not.toContain(PAYMENTS_ANDROID_WARNING)
  })

  describe.runIf(isSwiftcAvailable())('swiftc against stubs', () => {
    it('typechecks', () => {
      const v = validateSwiftWithStubs(transform(PAYWALL(true), { target: 'swift' }).code)
      expect(v.ok, v.ok ? '' : String(v.error)).toBe(true)
    })
  })

  describe.runIf(isKotlincAvailable())('kotlinc against stubs', () => {
    it('compiles', () => {
      const v = validateKotlin(transform(PAYWALL(true), { target: 'kotlin' }).code)
      expect(v.ok, v.ok ? '' : String(v.error)).toBe(true)
    })
  })
})

// Every payments result names its operation (#5080): shared source reports a result with the token its operation
// returned, and a failure as a message (a string on the web; the native runtimes take it through an overload).
// The object-literal form `pay.connect(() => ({ purchase, restore }))` does not lower yet (no contextual struct
// for a service-method argument), tracked in #5105; this covers the transitions themselves.
const TOKENS = `
import { usePayments } from '@pyreon/hooks'
export function Checkout() {
  const pay = usePayments()
  return (
    <Stack>
      <Text>Buying: {pay.purchasing ?? 'nothing'}</Text>
      <Button onPress={() => {
        const p = pay.purchaseStarted('gift')
        if (p.productId === 'gift') pay.purchaseFailed(p, 'Gifts are not sold here.')
        else pay.purchaseSucceeded(p)
      }}>Buy</Button>
      <Button onPress={() => {
        const r = pay.restoreStarted()
        pay.restored(r, ['pro'])
      }}>Restore</Button>
      <Button onPress={() => {
        const l = pay.productsStarted()
        pay.productsFailed(l, 'offline')
      }}>Load</Button>
    </Stack>
  )
}
`

describe('usePayments operation tokens native emit', () => {
  it('Swift: tokens flow through as values, failures as messages', () => {
    const r = transform(TOKENS, { target: 'swift' })
    expect(r.code).toContain('let p = pay.purchaseStarted("gift")')
    expect(r.code).toContain('pay.purchaseFailed(p, "Gifts are not sold here.")')
    expect(r.code).toContain('pay.restored(r, ["pro"])')
    expect(r.code).toContain('pay.productsFailed(l, "offline")')
    expect(r.warnings).toEqual([])
  })

  it('Kotlin: tokens flow through as values, failures as messages', () => {
    const r = transform(TOKENS, { target: 'kotlin' })
    expect(r.code).toContain('val p = pay.purchaseStarted("gift")')
    expect(r.code).toContain('pay.purchaseFailed(p, "Gifts are not sold here.")')
    expect(r.code).toContain('pay.restored(r, listOf("pro"))')
    expect(r.code).toContain('pay.productsFailed(l, "offline")')
    expect(r.warnings).toEqual([])
  })

  describe.runIf(isSwiftcAvailable())('swiftc against stubs', () => {
    it('typechecks', () => {
      const v = validateSwiftWithStubs(transform(TOKENS, { target: 'swift' }).code)
      expect(v.ok, v.ok ? '' : String(v.error)).toBe(true)
    })
  })

  describe.runIf(isKotlincAvailable())('kotlinc against stubs', () => {
    it('compiles', () => {
      const v = validateKotlin(transform(TOKENS, { target: 'kotlin' }).code)
      expect(v.ok, v.ok ? '' : String(v.error)).toBe(true)
    })
  })
})
