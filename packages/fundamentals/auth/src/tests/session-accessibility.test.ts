// `useOidc({ sessionAccessibility })` names the same five Keychain classes as `useSecureStorage({ accessibility })`,
// the Swift `PyreonSecureAccessibility` cases and the Kotlin enum entries: the emit writes the value verbatim as
// `.<case>` / `PyreonSecureAccessibility.<entry>`, so a rename on one side is a native build failure (#4981).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SESSION_ACCESSIBILITY } from '../native-plugin/plugin'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8')

describe('useOidc sessionAccessibility vocabulary', () => {
  it('the TS union, the compiler set and both storage runtimes agree, in order', () => {
    const union = read('../use-oidc.ts').split('export type OidcSessionAccessibility =')[1]!.split('\n\n')[0]!
    const ts = [...union.matchAll(/'(\w+)'/g)].map((m) => m[1])
    expect(ts).toEqual(['afterFirstUnlock', 'afterFirstUnlockThisDeviceOnly', 'whenUnlocked', 'whenUnlockedThisDeviceOnly', 'whenPasscodeSetThisDeviceOnly'])
    expect([...SESSION_ACCESSIBILITY]).toEqual(ts)
    const swift = read('../../../storage/native/swift/PyreonSecureStorage.swift').split('public enum PyreonSecureAccessibility')[1]!.split('public var keychainValue')[0]!
    expect([...swift.matchAll(/^\s*case (\w+)$/gm)].map((m) => m[1])).toEqual(ts)
    const kotlin = read('../../../storage/native/kotlin/com/pyreon/runtime/PyreonSecureStorage.kt').split('public enum class PyreonSecureAccessibility {')[1]!.split('}')[0]!
    expect([...kotlin.matchAll(/^\s*(\w+),$/gm)].map((m) => m[1])).toEqual(ts)
  })

  it('the Android factory takes the class and hands it to the session store', () => {
    const android = read('../../native/kotlin/com/pyreon/runtime/PyreonOidcAndroid.kt')
    expect(android).toContain('sessionAccessibility: PyreonSecureAccessibility = PyreonSecureAccessibility.afterFirstUnlockThisDeviceOnly,')
    expect(android).toContain('KeystoreSecureBackend(context, keyAlias = "pyreon.auth", accessibility = sessionAccessibility)')
  })
})
