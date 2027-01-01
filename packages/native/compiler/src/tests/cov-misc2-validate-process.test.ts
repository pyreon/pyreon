// Branch matrix for `validate.ts`'s PROCESS boundary — tool probing, the
// absent-tool policy, and the failure-diagnostic assembly.
//
// `execFileSync` is the seam: these specs drive the real validators with a
// routed fake compiler so each documented failure SHAPE (spawn failure, a
// non-zero status with Buffer output, with string output, with neither, and
// kotlinc's own "exits 0 but throws" quirk) is exercised against the REAL
// coercion code rather than a re-implementation of it.
//
// The verdict cache is disabled AND pointed at a private scratch directory for
// the whole file, so no fabricated verdict can ever reach the shared cache.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

interface FakeError {
  stdout?: string | Buffer
  stderr?: string | Buffer
  message?: string
  status?: number | null
  signal?: string
  code?: string
}

type Behaviour = { out?: string; err?: FakeError }

/** Routed per (binary, args) so the version probes can succeed while a compile fails. */
let route: (file: string, args: readonly string[]) => Behaviour = () => ({})

const execFileSyncMock = vi.fn((file: string, args: readonly string[] = []) => {
  const b = route(file, args)
  if (b.err) throw b.err
  return b.out ?? ''
})

/** The same routing seen through `spawnSync`, which the kotlinc version probe
 *  uses because kotlinc prints its version on STDERR (and exits 0). A routed
 *  error maps to the result shape spawnSync returns instead of throwing. */
const spawnSyncMock = vi.fn((file: string, args: readonly string[] = []) => {
  const b = route(file, args)
  if (!b.err) return { status: 0, signal: null, stdout: b.out ?? '', stderr: '' }
  const e = b.err
  const spawnFailed = e.status === undefined && e.signal === undefined

  return {
    status: spawnFailed ? null : (e.status ?? null),
    signal: e.signal ?? null,
    stdout: e.stdout?.toString() ?? '',
    stderr: e.stderr?.toString() ?? '',
    ...(spawnFailed || e.code !== undefined ? { error: { code: e.code ?? 'ENOENT' } } : {}),
  }
})

vi.mock('node:child_process', () => ({
  execFileSync: (file: string, args: readonly string[]) => execFileSyncMock(file, args),
  spawnSync: (file: string, args: readonly string[]) => spawnSyncMock(file, args),
}))

const {
  _resetKotlincCache,
  _resetObservationCache,
  _resetSwiftUICache,
  _resetSwiftcCache,
  isKotlincAvailable,
  kotlincVersionForDaemon,
  isObservationAvailable,
  isSwiftUIAvailable,
  isSwiftcAvailable,
  validateKotlin,
  validateSwift,
  validateSwiftTypecheck,
  validateSwiftWithStubs,
  validateSwiftFilesWithStubs,
} = await import('../validate')

const PRIVATE_CACHE = mkdtempSync(join(tmpdir(), 'cov-misc2-validate-'))
const saved: Record<string, string | undefined> = {}

const ENV_KEYS = [
  'PYREON_VALIDATE_NO_CACHE',
  'PYREON_VALIDATE_CACHE_DIR',
  'PYREON_SKIP_NATIVE_VALIDATE',
  'PYREON_REQUIRE_NATIVE_VALIDATE',
  'PYREON_KOTLIN_DAEMON',
]

beforeAll(() => {
  for (const k of ENV_KEYS) saved[k] = process.env[k]
  // Never touch the shared verdict cache from a file that fakes the compiler.
  process.env.PYREON_VALIDATE_NO_CACHE = '1'
  process.env.PYREON_VALIDATE_CACHE_DIR = PRIVATE_CACHE
  delete process.env.PYREON_SKIP_NATIVE_VALIDATE
  delete process.env.PYREON_REQUIRE_NATIVE_VALIDATE
  // The warm-compile DAEMON is a second process boundary that `execFileSync`
  // does not cover: it talks to a JVM over a spool directory. Whether it
  // engages depends on the developer's machine — with `KOTLIN_HOME` set it
  // locates `kotlin-compiler.jar` without asking `which` (the one call this
  // file's fake answers with ''), starts, and REALLY compiles the fake inputs,
  // so the four diagnostic-assembly specs below read a genuine kotlinc error
  // instead of the fabricated one. Switch it off so the fake is the only
  // compiler this file can reach, on every machine.
  process.env.PYREON_KOTLIN_DAEMON = '0'
})

afterAll(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k]
    else process.env[k] = saved[k]
  }
})

function resetProbes(): void {
  _resetSwiftcCache()
  _resetSwiftUICache()
  _resetObservationCache()
  _resetKotlincCache()
}

beforeEach(() => {
  resetProbes()
  execFileSyncMock.mockClear()
  spawnSyncMock.mockClear()
  route = () => ({})
})

afterEach(() => {
  delete process.env.PYREON_SKIP_NATIVE_VALIDATE
  delete process.env.PYREON_REQUIRE_NATIVE_VALIDATE
  resetProbes()
})

/** The availability probes compile a file inside a `pyreon-<kind>-probe-` temp
 *  dir; the real validators compile `input.swift` / `Input.kt` elsewhere. Routing
 *  on the PATH is what keeps a probe distinguishable from the compile under test
 *  (both are a two-argument `swiftc -typecheck`). */
const isProbe = (a: readonly string[], kind: 'swiftui' | 'observation'): boolean =>
  a.some((x) => x.includes(`pyreon-${kind}-probe-`))

const isProbeCompile = (a: readonly string[]): boolean =>
  isProbe(a, 'swiftui') || isProbe(a, 'observation')

/** An ENOENT-shaped spawn failure — what `execFileSync` throws for a missing binary. */
const spawnFailure = (bin: string): FakeError => ({
  // A spawn failure carries a message and NO `status` — that absence is what
  // tells `isKotlincAvailable` it is not the "exits 0 but throws" case.
  message: `spawnSync ${bin} ENOENT`,
})

describe('validate — tool probing', () => {
  it('reports swiftc available and captures its version from stdout', () => {
    route = (f, a) =>
      f === 'swiftc' && a[0] === '--version' ? { out: 'swift-driver version: 1.90\n' } : {}
    expect(isSwiftcAvailable()).toBe(true)
  })

  it('reports swiftc ABSENT when the probe spawn fails', () => {
    route = () => ({ err: spawnFailure('swiftc') })
    expect(isSwiftcAvailable()).toBe(false)
  })

  it('short-circuits the SwiftUI and Observation probes when swiftc itself is absent', () => {
    route = () => ({ err: spawnFailure('swiftc') })
    expect(isSwiftUIAvailable()).toBe(false)
    expect(isObservationAvailable()).toBe(false)
  })

  it('takes the kotlinc status-0 version from a STRING stderr as well as a Buffer', () => {
    route = (f) =>
      f === 'kotlinc' ? { err: { status: 0, stderr: 'info: kotlinc-jvm 2.0.0' } } : {}
    expect(isKotlincAvailable()).toBe(true)
    _resetKotlincCache()
    route = (f) => (f === 'kotlinc' ? { err: { status: 0 } } : {})
    expect(isKotlincAvailable()).toBe(true)
  })

  it('treats a kotlinc probe that THROWS with status 0 as available, taking the version from stderr', () => {
    // `kotlinc -version` writes its banner to stderr; some wrappers still make
    // execFileSync throw while reporting a zero exit status.
    route = (f) =>
      f === 'kotlinc'
        ? { err: { status: 0, stderr: Buffer.from('info: kotlinc-jvm 2.0.0\n') } }
        : {}
    expect(isKotlincAvailable()).toBe(true)
  })

  it('keys Kotlin verdicts on the kotlinc version it prints to STDERR', () => {
    // The version is part of every Kotlin verdict-cache key. Read from stdout it
    // was always '' (kotlinc prints nothing there), so a kotlinc upgrade never
    // invalidated a stored verdict.
    route = (f, a) =>
      f === 'kotlinc' && a[0] === '-version'
        ? { err: { status: 0, stdout: '', stderr: 'info: kotlinc-jvm 2.3.21 (JRE 26.0.1)\n' } }
        : {}
    expect(isKotlincAvailable()).toBe(true)
    expect(kotlincVersionForDaemon()).toBe('info: kotlinc-jvm 2.3.21 (JRE 26.0.1)')
  })

  it('treats a kotlinc probe throwing with a NON-zero status as absent', () => {
    route = (f) => (f === 'kotlinc' ? { err: { status: 1, stderr: 'boom' } } : {})
    expect(isKotlincAvailable()).toBe(false)
  })

  it('probes swiftc only once per process (the memo), for the version too', () => {
    route = (f, a) => (f === 'swiftc' && a[0] === '--version' ? { out: 'v' } : {})
    expect(isSwiftcAvailable()).toBe(true)
    expect(isSwiftcAvailable()).toBe(true)
    expect(execFileSyncMock.mock.calls.filter((c) => c[1]?.[0] === '--version')).toHaveLength(1)
  })
})

describe('validate — the absent-tool policy', () => {
  const swiftSrc = 'let x = 1\n'
  const kotlinSrc = 'fun main() {}\n'

  it('SKIPS every validator when the tool is absent', () => {
    route = () => ({ err: spawnFailure('missing') })
    for (const r of [
      validateSwift(swiftSrc),
      validateSwiftTypecheck(swiftSrc),
      validateSwiftWithStubs(swiftSrc),
    ]) {
      expect(r).toEqual({ ok: true, skipped: true, skipReason: 'swiftc not on PATH' })
    }
    expect(validateKotlin(kotlinSrc)).toEqual({
      ok: true,
      skipped: true,
      skipReason: 'kotlinc not on PATH',
    })
  })

  it('FAILS instead of skipping under PYREON_REQUIRE_NATIVE_VALIDATE=1', () => {
    route = () => ({ err: spawnFailure('missing') })
    process.env.PYREON_REQUIRE_NATIVE_VALIDATE = '1'
    for (const r of [
      validateSwift(swiftSrc),
      validateSwiftTypecheck(swiftSrc),
      validateSwiftWithStubs(swiftSrc),
    ]) {
      expect(r.ok).toBe(false)
      expect(r.error).toContain('swiftc not found on PATH')
      expect(r.skipped).toBeUndefined()
    }
    const k = validateKotlin(kotlinSrc)
    expect(k.ok).toBe(false)
    expect(k.error).toContain('kotlinc not found on PATH')
  })

  it('SKIPS before probing anything at all under PYREON_SKIP_NATIVE_VALIDATE=1', () => {
    process.env.PYREON_SKIP_NATIVE_VALIDATE = '1'
    // Even with REQUIRE also set, SKIP is checked first.
    process.env.PYREON_REQUIRE_NATIVE_VALIDATE = '1'
    route = () => {
      throw new Error('no process should be spawned')
    }
    for (const r of [
      validateSwift(swiftSrc),
      validateSwiftTypecheck(swiftSrc),
      validateSwiftWithStubs(swiftSrc),
      validateKotlin(kotlinSrc),
    ]) {
      expect(r).toEqual({
        ok: true,
        skipped: true,
        skipReason: 'PYREON_SKIP_NATIVE_VALIDATE=1',
      })
    }
    // A test that runs `swiftc` against the SDK itself asks this first.
    expect(isSwiftUIAvailable()).toBe(false)
    delete process.env.PYREON_SKIP_NATIVE_VALIDATE
    route = () => ({ out: 'swiftc 6' })
    expect(isSwiftUIAvailable()).toBe(true)
  })

  it('SKIPS the typecheck gate when swiftc exists but the SwiftUI SDK does not', () => {
    route = (f, a) => {
      if (a[0] === '--version') return { out: 'swiftc 6' }
      // Fail the SwiftUI probe, and only it.
      if (isProbe(a, 'swiftui')) return { err: { status: 1, stderr: 'no such module SwiftUI' } }
      return {}
    }
    expect(validateSwiftTypecheck('let x = 1\n')).toEqual({
      ok: true,
      skipped: true,
      skipReason: 'SwiftUI SDK not available (non-macOS)',
    })
  })

  it('SKIPS an @Observable stub compile when the Observation module is unavailable', () => {
    route = (f, a) => {
      if (a[0] === '--version') return { out: 'swiftc 6' }
      if (isProbe(a, 'observation')) {
        return { err: { status: 1, stderr: 'no such module Observation' } }
      }

      return {}
    }
    expect(validateSwiftWithStubs('@Observable final class S { var x = 0 }\n')).toEqual({
      ok: true,
      skipped: true,
      skipReason: 'Observation module unavailable on this toolchain',
    })
  })
})

describe('interrupted native capability probes', () => {
  it.each(['observation', 'observation-files', 'swiftui'] as const)(
    'fails and retries an interrupted %s probe',
    (kind) => {
      let attempts = 0
      route = (_file, args) => {
        if (args[0] === '--version') return { out: 'swiftc 6' }
        if (isProbe(args, kind === 'swiftui' ? 'swiftui' : 'observation') && ++attempts === 1)
          return {
            err: {
              status: null,
              signal: 'SIGTERM',
              code: 'ETIMEDOUT',
              message: 'probe interrupted',
            },
          }

        return {}
      }
      const validate =
        kind === 'observation'
          ? () => validateSwiftWithStubs('@Observable final class S { var x = 0 }\n')
          : kind === 'observation-files'
            ? () => validateSwiftFilesWithStubs(['@Observable final class S { var x = 0 }\n'])
            : () => validateSwiftTypecheck('let x = 1\n')
      expect(validate()).toMatchObject({ ok: false, transient: true })
      expect(validate()).toEqual({ ok: true })
      expect(attempts).toBe(2)
    },
  )

  it.each(['single', 'module'] as const)(
    'fails required %s-file Observation validation when unavailable',
    (mode) => {
      process.env.PYREON_REQUIRE_NATIVE_VALIDATE = '1'
      route = (_file, args) =>
        args[0] === '--version'
          ? { out: 'swiftc 6' }
          : isProbe(args, 'observation')
            ? { err: { status: 1, stderr: 'no such module Observation' } }
            : {}
      const source = '@Observable final class S { var x = 0 }\n'
      const result =
        mode === 'single' ? validateSwiftWithStubs(source) : validateSwiftFilesWithStubs([source])
      expect(result.ok).toBe(false)
      expect(result.skipped).not.toBe(true)
      expect(result.error).toContain('Observation')
    },
  )

  it.each(['swiftc', 'kotlinc'] as const)('retries a transient %s version failure', (binary) => {
    let attempts = 0
    route = (_file, args) => {
      if (args[0] === '--version' || args[0] === '-version')
        return ++attempts === 1
          ? { err: { status: null, signal: 'SIGTERM', code: 'ETIMEDOUT' } }
          : { out: 'toolchain version' }

      return {}
    }
    const available = binary === 'swiftc' ? isSwiftcAvailable : isKotlincAvailable
    expect(available()).toBe(false)
    expect(available()).toBe(true)
    expect(attempts).toBe(2)
  })
})

describe('validate — failure-diagnostic assembly', () => {
  /** Make the named binary available, and fail the COMPILE with `err`. */
  function failCompile(bin: 'swiftc' | 'kotlinc', err: FakeError): void {
    route = (f, a) => {
      if (a[0] === '--version' || a[0] === '-version') return { out: `${f} 1.0` }
      if (isProbeCompile(a)) return {} // the SwiftUI / Observation probes pass
      return f === bin ? { err } : {}
    }
  }

  const SWIFT_VALIDATORS: [string, (s: string) => { ok: boolean; error?: string }][] = [
    ['validateSwift', validateSwift],
    ['validateSwiftTypecheck', validateSwiftTypecheck],
    ['validateSwiftWithStubs', validateSwiftWithStubs],
  ]

  it('joins BUFFER stderr and stdout, stderr first', () => {
    for (const [name, run] of SWIFT_VALIDATORS) {
      failCompile('swiftc', {
        stderr: Buffer.from('error: bad\n'),
        stdout: Buffer.from('note: here\n'),
      })
      const r = run('let x = 1\n')
      expect(r.ok, name).toBe(false)
      expect(r.error, name).toBe('error: bad\n\nnote: here')
    }
    failCompile('kotlinc', {
      stderr: Buffer.from('error: k\n'),
      stdout: Buffer.from('note: k\n'),
    })
    expect(validateKotlin('fun main() {}\n').error).toBe('error: k\n\nnote: k')
  })

  it('takes STRING stderr / stdout through the non-Buffer arm unchanged', () => {
    for (const [name, run] of SWIFT_VALIDATORS) {
      failCompile('swiftc', { stderr: 'string-err', stdout: 'string-out' })
      expect(run('let x = 1\n').error, name).toBe('string-err\nstring-out')
    }
    failCompile('kotlinc', { stderr: 'k-err', stdout: 'k-out' })
    expect(validateKotlin('fun main() {}\n').error).toBe('k-err\nk-out')
  })

  it('falls back to the thrown message when there is no captured output at all', () => {
    // The two TYPECHECK validators run swiftc through `spawnSync` (they read the warnings of a successful compile),
    // which reports a failure as a result, not a thrown message — so a message-only failure reaches them as a spawn
    // failure with no output, and they fall back to their own literal.
    const expected = ['Command failed: swiftc', 'swiftc -typecheck failed with no output', 'swiftc -typecheck (stubs) failed with no output']
    SWIFT_VALIDATORS.forEach(([name, run], i) => {
      failCompile('swiftc', { message: 'Command failed: swiftc' })
      expect(run('let x = 1\n').error, name).toBe(expected[i])
    })
    failCompile('kotlinc', { message: 'Command failed: kotlinc' })
    expect(validateKotlin('fun main() {}\n').error).toBe('Command failed: kotlinc')
  })

  it('falls back to a per-validator literal when there is no output AND no message', () => {
    const expected = [
      'swiftc -parse failed with no output',
      'swiftc -typecheck failed with no output',
      'swiftc -typecheck (stubs) failed with no output',
    ]
    SWIFT_VALIDATORS.forEach(([name, run], i) => {
      failCompile('swiftc', {})
      expect(run('let x = 1\n').error, name).toBe(expected[i])
    })
    failCompile('kotlinc', {})
    expect(validateKotlin('fun main() {}\n').error).toBe('kotlinc failed with no output')
  })

  it('reports ok with no error when the compiler exits cleanly', () => {
    route = (f, a) => (a[0] === '--version' || a[0] === '-version' ? { out: `${f} 1.0` } : {})
    for (const [name, run] of SWIFT_VALIDATORS) {
      expect(run('let x = 1\n'), name).toEqual({ ok: true })
    }
    expect(validateKotlin('fun main() {}\n')).toEqual({ ok: true })
  })
})

// Imports count per file in Swift. macOS finds `@Observable` without one and Linux does not, so the files that swiftc is
// given are read here, and not only its verdict.
describe('validate — a plugin whose stubs use `@Observable`', () => {
  const CLIENT = '@Observable public final class AcmeClient {\n  public init() {}\n}\n'
  const EMIT = 'struct App: View { let client = AcmeClient() }\n'
  const files = new Map<string, string>()
  const given = (name: string): string => [...files].find(([path]) => path.endsWith(name))![1]

  beforeEach(() => {
    files.clear()
    route = (_, args) => {
      if (!isProbeCompile(args)) for (const path of args) if (path.endsWith('.swift')) files.set(path, readFileSync(path, 'utf8'))

      return {}
    }
  })

  const CHECKS: Record<string, (stubs: string, emit?: string) => { ok: boolean; skipped?: boolean | undefined }> = {
    'one file': (stubs, emit = EMIT) => validateSwiftWithStubs(emit, { augment: [{ swift: () => stubs }] }),
    'several files': (stubs, emit = EMIT) => validateSwiftFilesWithStubs([emit, 'struct Other: View {}\n'], { augment: [{ swift: () => stubs }] }),
  }

  describe.each(Object.entries(CHECKS))('%s', (_, check) => {
    it('the stub file imports Observation, on a line of its own, and the emitted file does not', () => {
      expect(check(CLIENT).ok).toBe(true)
      expect(given('PyreonSwiftStubs.swift')).toMatch(/^import Observation\n@Observable public final class AcmeClient/m)
      expect(given(files.size > 2 ? 'Input0.swift' : 'Input.swift')).not.toContain('import Observation')
    })

    it.each([
      ['do not use it', 'public final class AcmeClient {}\n'],
      ['name it in a comment', '// The real one is @Observable.\n/* @Observable\n   too */\npublic final class AcmeClient {}\n'],
      ['are empty', ''],
    ])('stubs that %s get no import', (_label, stubs) => {
      check(stubs)
      expect(given('PyreonSwiftStubs.swift')).not.toMatch(/^import Observation/m)
    })

    it('stubs that import it themselves get no second import', () => {
      check(`import Observation\n${CLIENT}`)
      expect(given('PyreonSwiftStubs.swift').match(/^import Observation/gm)).toHaveLength(1)
    })

    it('an emitted file that uses it keeps its own import', () => {
      check('', '@Observable final class Store {}\n')
      expect(given(files.size > 2 ? 'Input0.swift' : 'Input.swift')).toMatch(/^import Observation$/m)
      expect(given('PyreonSwiftStubs.swift')).not.toMatch(/^import Observation/m)
    })

    it('a string that looks like the start of a comment hides nothing', () => {
      check('', 'let kind = "image/*"\n@Observable final class Store {}\nlet any = "*/*"\n')
      expect(given(files.size > 2 ? 'Input0.swift' : 'Input.swift')).toMatch(/^import Observation$/m)
    })

    it('a toolchain without Observation skips such stubs, and fails when the check is required', () => {
      route = (_file, args) => (isProbe(args, 'observation') ? { err: { status: 1, stderr: 'no such module' } } : {})
      expect(check(CLIENT)).toMatchObject({ ok: true, skipped: true })
      process.env.PYREON_REQUIRE_NATIVE_VALIDATE = '1'
      expect(check(CLIENT)).toMatchObject({ ok: false, error: expect.stringContaining('Observation is required') })
    })
  })
})
