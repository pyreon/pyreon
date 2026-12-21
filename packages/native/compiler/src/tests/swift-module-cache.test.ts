// The run-scoped Swift module cache (`swiftModuleCache` in validate.ts, created
// by the suite's globalSetup). A fresh module cache per `swiftc` check rebuilt
// Foundation's and SwiftUI's Clang modules every time — the largest single cost
// of a cold run. Sharing one per run must change the cost and nothing else.

import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { SHARED_SPOOL_ENV } from '../kotlin-daemon'
import { isSwiftcAvailable, SWIFT_MODULE_CACHE_ENV, swiftModuleCache, validateSwiftWithStubs } from '../validate'
import { _resetValidateCache } from '../validate-cache'
import setup from './global-setup-kotlin-daemon'

const KEYS = [SWIFT_MODULE_CACHE_ENV, 'PYREON_VALIDATE_NO_CACHE', 'PYREON_KOTLIN_DAEMON', SHARED_SPOOL_ENV] as const
const saved = new Map(KEYS.map((k) => [k, process.env[k]]))
const scratch: string[] = []

afterEach(() => {
  for (const [k, v] of saved) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  for (const d of scratch.splice(0)) rmSync(d, { recursive: true, force: true })
  _resetValidateCache()
})

const dir = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'pyreon-module-cache-test-'))
  scratch.push(d)
  return d
}

describe('swiftModuleCache', () => {
  it('is the run-scoped cache when the suite set one, else a throwaway one inside the check', () => {
    delete process.env[SWIFT_MODULE_CACHE_ENV]
    expect(swiftModuleCache('/check/tmp')).toBe(join('/check/tmp', 'module-cache'))
    process.env[SWIFT_MODULE_CACHE_ENV] = '/run/module-cache'
    expect(swiftModuleCache('/check/tmp')).toBe('/run/module-cache')
  })

  it.skipIf(process.env.PYREON_SKIP_NATIVE_VALIDATE === '1')('the globalSetup creates one for the run and removes it at teardown', () => {
    delete process.env[SWIFT_MODULE_CACHE_ENV]
    // Kotlin is out of scope here: no daemons from this call.
    process.env.PYREON_KOTLIN_DAEMON = '0'
    const stop = setup({ config: { maxWorkers: 1 } } as Parameters<typeof setup>[0])
    const created = process.env[SWIFT_MODULE_CACHE_ENV]
    expect(created).toBeTruthy()
    expect(readdirSync(created!)).toEqual([])
    stop()
    expect(process.env[SWIFT_MODULE_CACHE_ENV]).toBeUndefined()
    expect(() => readdirSync(created!)).toThrow()
  })

  it.skipIf(!isSwiftcAvailable())('a shared cache gives the same verdicts as a throwaway one, and is filled once', () => {
    process.env.PYREON_VALIDATE_NO_CACHE = '1'
    const accepted = 'struct PyreonModuleCacheProbe { let n: Int = 1 }\n'
    const rejected = 'struct PyreonModuleCacheProbe { let n: Int = "one" }\n'

    delete process.env[SWIFT_MODULE_CACHE_ENV]
    const throwawayOk = validateSwiftWithStubs(accepted)
    const throwawayBad = validateSwiftWithStubs(rejected)

    const shared = dir()
    process.env[SWIFT_MODULE_CACHE_ENV] = shared
    const sharedOk = validateSwiftWithStubs(accepted)
    expect(readdirSync(shared).length).toBeGreaterThan(0)
    const sharedBad = validateSwiftWithStubs(rejected)

    expect(sharedOk).toEqual({ ok: true })
    expect(throwawayOk).toEqual({ ok: true })
    expect(sharedBad.ok).toBe(false)
    expect(throwawayBad.ok).toBe(false)
    const diag = (e: string | undefined) =>
      (e ?? '').split('\n').filter((l) => l.includes('error:')).map((l) => l.replace(/^.*\/(Input\.swift:)/, '$1'))
    expect(diag(sharedBad.error)).toEqual(diag(throwawayBad.error))
  })
})
