// `check --typecheck` compiles the app's emitted Swift as ONE module (`typecheckSwiftAppModule`). Two environments it
// must handle without either being reproducible on a CI runner on demand, so the SDK lookup and the compiler run are
// injected here: no iOS simulator SDK installed (it falls back to the macOS SDK and SAYS so, never skips), and a
// compiler that hangs past the timeout or cannot start (a named result, never a throw).
import { describe, expect, it } from 'vitest'
import { typecheckSwiftAppModule, type SwiftRunResult } from '../app-module-typecheck'

const FILES = [{ name: 'src/App.tsx', code: 'import SwiftUI\nstruct App: View { var body: some View { Text("x") } }\n' }]

function recordingRun(result: SwiftRunResult): { calls: { command: string; args: readonly string[]; timeoutMs: number }[]; run: (c: 'swiftc' | 'xcrun', a: readonly string[], t: number) => SwiftRunResult } {
  const calls: { command: string; args: readonly string[]; timeoutMs: number }[] = []

  return { calls, run: (command, args, timeoutMs) => (calls.push({ command, args, timeoutMs }), result) }
}

describe('typecheckSwiftAppModule environment', () => {
  it('falls back to the macOS SDK when the iOS simulator SDK is absent, and reports which SDK it used', () => {
    const rec = recordingRun({ status: 0, stdout: '', stderr: '' })
    const r = typecheckSwiftAppModule(FILES, [], { available: () => true, iosSimulatorSdk: () => undefined, run: rec.run })
    expect(r.ok).toBe(true)
    expect(r.sdk).toBe('macosx')
    expect(rec.calls).toHaveLength(1)
    expect(rec.calls[0]!.command).toBe('swiftc')
    expect(rec.calls[0]!.args[0]).toBe('-typecheck')
    expect(rec.calls[0]!.args).not.toContain('iphonesimulator')
  })

  it('uses the iOS simulator SDK when it is installed', () => {
    const rec = recordingRun({ status: 0, stdout: '', stderr: '' })
    const r = typecheckSwiftAppModule(FILES, [], { available: () => true, iosSimulatorSdk: () => '/sdk/iPhoneSimulator.sdk', run: rec.run })
    expect(r.sdk).toBe('iphonesimulator')
    expect(rec.calls[0]!.command).toBe('xcrun')
    expect(rec.calls[0]!.args).toEqual(expect.arrayContaining(['-sdk', '/sdk/iPhoneSimulator.sdk', '-typecheck']))
  })

  it('names a compile that did not finish within the timeout instead of throwing', () => {
    const timeout = Object.assign(new Error('spawnSync swiftc ETIMEDOUT'), { code: 'ETIMEDOUT' })
    const rec = recordingRun({ status: null, error: timeout })
    const r = typecheckSwiftAppModule(FILES, [], { available: () => true, iosSimulatorSdk: () => undefined, run: rec.run })
    expect(r.ok).toBe(false)
    expect(r.environment).toBe('swiftc -typecheck of the app module did not finish within 300 s')
    expect(rec.calls[0]!.timeoutMs).toBe(300_000)
  })

  it('names a compiler that could not start', () => {
    const missing = Object.assign(new Error('spawnSync swiftc ENOENT'), { code: 'ENOENT' })
    const r = typecheckSwiftAppModule(FILES, [], { available: () => true, iosSimulatorSdk: () => undefined, run: recordingRun({ status: null, error: missing }).run })
    expect(r.ok).toBe(false)
    expect(r.environment).toBe('swiftc -typecheck of the app module could not run: spawnSync swiftc ENOENT')
  })
})
