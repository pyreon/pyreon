import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import nativePlugin from '../native-plugin'

// `@pyreon/hooks` owns its native lowering as data, registered through its plugin.
// `scripts/check-native-plugin-types.ts` proves every Swift/Kotlin type named
// here is declared; these specs pin the contract consumers rely on,
// so a malformed entry fails here with
// the hook named instead of surfacing as a broken emit on a device.

const entries = Object.entries(nativePlugin.services)

/** The methods of `className` that a caller has to wait for, as its source declares them. */
const waitedFor = (className: string, file: (name: string) => string, method: RegExp): string[] => {
  const path = join(import.meta.dirname, '../../native', file(className))

  return existsSync(path) ? [...readFileSync(path, 'utf8').matchAll(method)].map((m) => m[1]!) : []
}

describe('@pyreon/hooks native plugin', () => {
  it('identifies itself as the API 2 owner for @pyreon/hooks', () => {
    expect(nativePlugin.name).toBe('@pyreon/hooks')
    expect(nativePlugin.apiVersion).toBe(2)
    expect(nativePlugin.modules).toEqual(['@pyreon/hooks'])
  })

  it('has real services to describe (a count of zero would make every spec below vacuous)', () => {
    expect(entries.length).toBeGreaterThan(10)
  })

  it.each(entries)('%s: is a use* hook with a Swift initialiser and Kotlin declaration lines', (hook, spec) => {
    expect(hook).toMatch(/^use[A-Z][A-Za-z0-9]*$/)
    expect(spec.swift).toMatch(/^[A-Z][A-Za-z0-9]*\(/)
    expect(spec.kotlin.length).toBeGreaterThan(0)
    for (const line of spec.kotlin) expect(typeof line).toBe('string')
  })

  it.each(entries)('%s: the Kotlin lines declare the binding through the {id} placeholder', (_hook, spec) => {
    // `{id}` is replaced with the component's own binding name; a declaration
    // that never mentions it would define nothing the emitted code can read.
    expect(spec.kotlin.some((line) => line.includes('{id}'))).toBe(true)
  })

  it.each(entries)('%s: names the methods that answer later, and no other', (_hook, spec) => {
    // What the compiler waits for on iOS and Android. A method that is missing here would run without its `await`.
    const className = spec.swift.slice(0, spec.swift.indexOf('('))
    const stated = 'asyncMethods' in spec ? spec.asyncMethods : []

    expect(stated).toEqual(waitedFor(className, (name) => `swift/${name}.swift`, /^    public func (\w+)\([^{]*\) async\b/gm))
    // The class itself: an interface in the same file has the platform's half of it.
    expect(stated).toEqual(waitedFor(className, (name) => `kotlin/com/pyreon/runtime/${name}.kt`, /^    (?:public )?suspend fun (\w+)\([^{\n]*\{$/gm))
  })

  it('keeps hook names unique and legacyKinds unique per hook', () => {
    const hooks = entries.map(([hook]) => hook)
    expect(new Set(hooks).size).toBe(hooks.length)
    const kinds = entries.map(([, spec]) => spec.legacyKind)
    expect(new Set(kinds).size).toBe(kinds.length)
  })
})
