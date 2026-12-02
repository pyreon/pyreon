// useSecureStorage had no web half — the fifth hook in this arc with that
// gap, after useGeolocation, useDatabase, useWebSocket and useMap.
//
// These assert the SHARED-CODE CONTRACT, not merely that the hook works.
// Every semantic below is copied from `PyreonSecureStorage` (Swift and
// Kotlin agree — the runtime smoke suites assert the identical set), and
// each is one an independent reimplementation would plausibly get wrong:
// KEY-FIRST write, null-not-undefined reads, idempotent remove, an
// app-wide (module-scoped) store.

import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { SECURE_ACCESSIBILITY } from '../native-plugin/containers'
import { useSecureStorage } from '../useSecureStorage'

describe('useSecureStorage (web half)', () => {
  beforeEach(() => {
    // The store is deliberately module-scoped (app-wide, like the
    // Keychain) — reset between tests through the public surface.
    const s = useSecureStorage()
    for (const k of ['auth', 'k', 'a', 'b', 'never-written']) s.remove(k)
  })

  it('write → read → contains round-trip, KEY FIRST', () => {
    const s = useSecureStorage()
    expect(s.read('auth')).toBeNull()
    expect(s.contains('auth')).toBe(false)
    expect(s.write('auth', 'ey.token')).toBe(true)
    expect(s.read('auth')).toBe('ey.token')
    expect(s.contains('auth')).toBe(true)
  })

  it('write overwrites', () => {
    const s = useSecureStorage()
    s.write('k', 'first')
    s.write('k', 'second')
    expect(s.read('k')).toBe('second')
  })

  it('remove deletes and is idempotent (true even when absent)', () => {
    const s = useSecureStorage()
    s.write('k', 'secret')
    expect(s.remove('k')).toBe(true)
    expect(s.read('k')).toBeNull()
    expect(s.contains('k')).toBe(false)
    expect(s.remove('never-written')).toBe(true)
  })

  it('keys are isolated — removing one leaves the others', () => {
    const s = useSecureStorage()
    s.write('a', 'a-val')
    s.write('b', 'b-val')
    s.remove('a')
    expect(s.read('a')).toBeNull()
    expect(s.read('b')).toBe('b-val')
  })

  it('the store is app-wide: two hook calls see the same secrets (Keychain semantics)', () => {
    const one = useSecureStorage()
    const two = useSecureStorage()
    one.write('auth', 'shared')
    expect(two.read('auth')).toBe('shared')
  })

  it('absent reads are null, not undefined (the cross-platform String? contract)', () => {
    const s = useSecureStorage()
    expect(s.read('never-written')).toBeNull()
    expect(s.read('never-written')).not.toBeUndefined()
  })
})

// #4981: one `accessibility` vocabulary on every surface. The TS union, the compiler's accepted set, the Swift
// `PyreonSecureAccessibility` cases and the Kotlin enum entries are the same five names (the emit writes the TS value
// verbatim as `.<case>` / `PyreonSecureAccessibility.<entry>`, so a rename on one side is a native build failure).
describe('useSecureStorage accessibility option', () => {
  const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8')
  const swiftCases = () => {
    const body = read('../../../storage/native/swift/PyreonSecureStorage.swift').split('public enum PyreonSecureAccessibility')[1]!.split('public var keychainValue')[0]!
    return [...body.matchAll(/^\s*case (\w+)$/gm)].map((m) => m[1])
  }
  const kotlinEntries = () => {
    const body = read('../../../storage/native/kotlin/com/pyreon/runtime/PyreonSecureStorage.kt').split('public enum class PyreonSecureAccessibility {')[1]!.split('}')[0]!
    return [...body.matchAll(/^\s*(\w+),$/gm)].map((m) => m[1])
  }
  const tsUnion = () => {
    const body = read('../useSecureStorage.ts').split('export type SecureStorageAccessibility =')[1]!.split('\n\n')[0]!
    return [...body.matchAll(/'(\w+)'/g)].map((m) => m[1])
  }

  it('the TS union, the compiler set and both runtimes name the same classes, in order', () => {
    const ts = tsUnion()
    expect(ts).toEqual([
      'afterFirstUnlock',
      'afterFirstUnlockThisDeviceOnly',
      'whenUnlocked',
      'whenUnlockedThisDeviceOnly',
      'whenPasscodeSetThisDeviceOnly',
    ])
    expect([...SECURE_ACCESSIBILITY]).toEqual(ts)
    expect(swiftCases()).toEqual(ts)
    expect(kotlinEntries()).toEqual(ts)
  })

  it('both runtimes default to afterFirstUnlockThisDeviceOnly (the class that never leaves the device)', () => {
    const swift = read('../../../storage/native/swift/PyreonSecureStorage.swift')
    // The public backend initialiser — what `PyreonSecureStorage()` and the auth store construct.
    expect(swift).toMatch(/public convenience init\(\s*service: String = "com\.pyreon\.securestorage",\s*accessibility: PyreonSecureAccessibility = \.afterFirstUnlockThisDeviceOnly\s*\)/)
    expect(swift).not.toMatch(/= kSecAttrAccessibleAfterFirstUnlock\b(?!ThisDeviceOnly)/)
    const kotlin = read('../../../storage/native/kotlin/com/pyreon/runtime/PyreonSecureStorageAndroid.kt')
    expect(kotlin).toContain('accessibility: PyreonSecureAccessibility = PyreonSecureAccessibility.afterFirstUnlockThisDeviceOnly,\n): PyreonSecureStorage')
  })

  it('the web store accepts the option and ignores it (process memory is never backed up)', () => {
    const s = useSecureStorage({ accessibility: 'whenUnlockedThisDeviceOnly' })
    expect(s.write('k', 'v')).toBe(true)
    expect(useSecureStorage().read('k')).toBe('v')
    s.remove('k')
  })
})
