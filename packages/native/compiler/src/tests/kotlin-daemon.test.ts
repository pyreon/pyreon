// The warm Kotlin compiler (kotlin-daemon.ts) is a SPEED-UP, never a second
// source of verdicts. These specs hold that line: the same emitted shapes
// compile to the same outcome through the daemon and through one `kotlinc`
// per check, a rejection carries the compiler's own diagnostic either way,
// and every "cannot run here" path degrades to the plain path rather than
// to a skipped or forged verdict.
//
// Gated on a real kotlinc like every other validate spec — a parity claim
// made against a stub would be the exact hole this file exists to close.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { transform } from '../index'
import {
  _kotlinDaemonActive,
  _resetKotlinDaemon,
  compileKotlinFilesViaDaemon,
  compileKotlinViaDaemon,
  kotlinDaemonDisabledReason,
  kotlinDaemonUnavailableLine,
  kotlinLibDir,
} from '../kotlin-daemon'
import { KOTLIN_COMPOSE_STUBS } from '../kotlin-stubs'
import { isKotlincAvailable, kotlincVersionForDaemon, validateKotlin, validateKotlinFiles } from '../validate'
import { _resetValidateCache } from '../validate-cache'

const app = (body: string) =>
  `import { Stack, Text, Button } from '@pyreon/primitives'
function App() {
  const base = signal<number>(2)
${body}
  return (<Stack><Text>{base()}</Text><Button onPress={() => base.set(base() + 1)}>+</Button></Stack>)
}`

const VALID = transform(app(`  const sq = computed(() => base() ** 2)`), { target: 'kotlin' }).code
// A shape kotlinc must reject: a String initialiser on an Int declaration.
// (Not a swapped state literal — `String + Int` is legal Kotlin, so that
// would have been an "invalid" shape the compiler accepts.)
const INVALID = `val pyreonDaemonParityProbe: Int = "not an int"\n${VALID}`

/** Strip the temp-dir prefix so two runs' diagnostics compare on substance. */
const diagnostics = (error: string | undefined) =>
  (error ?? '')
    .split('\n')
    .filter((l) => l.includes('error:'))
    .map((l) => l.replace(/^.*Input\.kt:/, 'Input.kt:').trim())

describe.runIf(isKotlincAvailable())('kotlin daemon — parity with per-check kotlinc', () => {
  const previous = process.env.PYREON_KOTLIN_DAEMON
  beforeAll(() => {
    _resetKotlinDaemon()
  })
  afterAll(() => {
    _resetKotlinDaemon()
    if (previous === undefined) delete process.env.PYREON_KOTLIN_DAEMON
    else process.env.PYREON_KOTLIN_DAEMON = previous
  })

  const both = (source: string) => {
    // The verdict cache would otherwise answer the second call from the first —
    // and `_resetValidateCache` clears only the in-memory tier, so a RESTORED
    // on-disk cache (CI) answers both calls, no compiler runs, and the daemon
    // reads inactive with no reason. Bypass both tiers for the comparison.
    const prevNoCache = process.env.PYREON_VALIDATE_NO_CACHE
    process.env.PYREON_VALIDATE_NO_CACHE = '1'
    _resetValidateCache()
    _resetKotlinDaemon()
    delete process.env.PYREON_KOTLIN_DAEMON
    const viaDaemon = validateKotlin(source)
    const daemonActive = _kotlinDaemonActive()
    const daemonDisabled = kotlinDaemonDisabledReason()
    _resetValidateCache()
    _resetKotlinDaemon()
    process.env.PYREON_KOTLIN_DAEMON = '0'
    const viaCli = validateKotlin(source)
    delete process.env.PYREON_KOTLIN_DAEMON
    if (prevNoCache === undefined) delete process.env.PYREON_VALIDATE_NO_CACHE
    else process.env.PYREON_VALIDATE_NO_CACHE = prevNoCache
    _resetValidateCache()

    return { viaDaemon, viaCli, daemonActive, daemonDisabled }
  }

  it('the daemon actually runs here (the speed-up is not silently a fallback)', () => {
    expect(INVALID).not.toBe(VALID)
    expect(kotlinLibDir(), 'kotlin-compiler.jar must be resolvable beside kotlinc').not.toBeNull()
    const { daemonActive, daemonDisabled } = both(VALID)
    expect(daemonDisabled).toBeNull()
    expect(daemonActive).toBe(true)
  })

  it('an accepted emit is accepted both ways', () => {
    const { viaDaemon, viaCli } = both(VALID)
    expect(viaDaemon).toEqual({ ok: true })
    expect(viaCli).toEqual({ ok: true })
  })

  it('a rejected emit is rejected both ways, with the same compiler diagnostic', () => {
    const { viaDaemon, viaCli } = both(INVALID)
    expect(viaDaemon.ok).toBe(false)
    expect(viaCli.ok).toBe(false)
    expect(viaDaemon.transient).toBeUndefined()
    expect(diagnostics(viaDaemon.error).length).toBeGreaterThan(0)
    expect(diagnostics(viaDaemon.error)).toEqual(diagnostics(viaCli.error))
  })

  it('PYREON_KOTLIN_DAEMON=0 disables the daemon and names why', () => {
    _resetKotlinDaemon()
    process.env.PYREON_KOTLIN_DAEMON = '0'
    expect(compileKotlinViaDaemon(VALID, KOTLIN_COMPOSE_STUBS, '', 'v', 10_000)).toBeNull()
    expect(kotlinDaemonDisabledReason()).toContain('PYREON_KOTLIN_DAEMON=0')
    expect(_kotlinDaemonActive()).toBe(false)
    delete process.env.PYREON_KOTLIN_DAEMON
  })

  it('a missing toolchain home disables the daemon rather than faking a verdict', () => {
    _resetKotlinDaemon()
    const home = process.env.KOTLIN_HOME
    const path = process.env.PATH
    process.env.KOTLIN_HOME = '/nonexistent/kotlin-home'
    process.env.PATH = '/nonexistent/bin'
    // The line this prints is this test's EXPECTED output, not news about the
    // machine. Captured here rather than let through: printed into a suite
    // run, it once read as "the daemon never starts on this Mac".
    const printed: string[] = []
    const write = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => {
      printed.push(String(chunk))
      return true
    })
    try {
      expect(compileKotlinViaDaemon(VALID, KOTLIN_COMPOSE_STUBS, '', 'v', 10_000)).toBeNull()
      const reason = kotlinDaemonDisabledReason() ?? ''
      expect(reason).toContain('kotlin-compiler.jar')
      // What was looked for, where, and the env var that fixes it.
      expect(reason).toContain('/nonexistent/kotlin-home/lib')
      expect(reason).toContain('KOTLIN_HOME=/nonexistent/kotlin-home')
      expect(reason).toContain('set KOTLIN_HOME')
      // Printed once, as one line.
      expect(printed).toHaveLength(1)
      expect(printed[0]).toBe(`${kotlinDaemonUnavailableLine(reason)}\n`)
      expect(printed[0]!.trimEnd()).not.toContain('\n')
    } finally {
      write.mockRestore()
      if (home === undefined) delete process.env.KOTLIN_HOME
      else process.env.KOTLIN_HOME = home
      process.env.PATH = path
      _resetKotlinDaemon()
    }
  })

  // The CLI verdict for `sources` (one kotlinc, stubs as SOURCE) next to the
  // verdict of THIS call through the daemon (stubs as a JAR). The daemon call
  // must be answered (non-null): a stubs jar that failed to build would
  // otherwise fall back to kotlinc and compare kotlinc with itself.
  const filesBothWays = (sources: string[]) => {
    const prevNoCache = process.env.PYREON_VALIDATE_NO_CACHE
    process.env.PYREON_VALIDATE_NO_CACHE = '1'
    try {
      _resetKotlinDaemon()
      delete process.env.PYREON_KOTLIN_DAEMON
      const warm = compileKotlinFilesViaDaemon(sources, KOTLIN_COMPOSE_STUBS, '', kotlincVersionForDaemon(), 120_000)
      _resetKotlinDaemon()
      process.env.PYREON_KOTLIN_DAEMON = '0'
      const cli = validateKotlinFiles(sources)

      return { warm, cli }
    } finally {
      delete process.env.PYREON_KOTLIN_DAEMON
      if (prevNoCache === undefined) delete process.env.PYREON_VALIDATE_NO_CACHE
      else process.env.PYREON_VALIDATE_NO_CACHE = prevNoCache
      _resetValidateCache()
      _resetKotlinDaemon()
    }
  }
  const errors = (e: string | undefined) =>
    (e ?? '')
      .split('\n')
      .filter((l) => l.includes('error:'))
      .map((l) => l.replace(/^.*?((?:Input\d*|PyreonStubs)\.kt:)/, '$1').trim())

  it('jars from a Kotlin other than kotlinc -version are not used, with one line naming both', () => {
    const fake = mkdtempSync(join(tmpdir(), 'pyreon-kotlin-mismatch-'))
    const home = process.env.KOTLIN_HOME
    mkdirSync(join(fake, 'lib'))
    writeFileSync(join(fake, 'lib', 'kotlin-compiler.jar'), '')
    writeFileSync(join(fake, 'lib', 'kotlin-stdlib.jar'), '')
    writeFileSync(join(fake, 'build.txt'), '0.0.1-release-1')
    process.env.KOTLIN_HOME = fake
    const printed: string[] = []
    const write = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => {
      printed.push(String(chunk))
      return true
    })
    try {
      _resetKotlinDaemon()
      // Neither the run-wide daemon (attach) nor a new one may use these jars.
      expect(compileKotlinViaDaemon(VALID, KOTLIN_COMPOSE_STUBS, '', kotlincVersionForDaemon(), 10_000)).toBeNull()
      const reason = kotlinDaemonDisabledReason() ?? ''
      expect(reason).toContain('Kotlin 0.0.1')
      expect(reason).toContain(/\b(\d+\.\d+\.\d+)\b/.exec(kotlincVersionForDaemon())![1])
      expect(printed).toEqual([`${kotlinDaemonUnavailableLine(reason)}\n`])
    } finally {
      write.mockRestore()
      if (home === undefined) delete process.env.KOTLIN_HOME
      else process.env.KOTLIN_HOME = home
      _resetKotlinDaemon()
      rmSync(fake, { recursive: true, force: true })
    }
  })

  it('several emitted files compile together through the daemon with the per-check verdict', () => {
    // Two files that each declare the same top-level class are a
    // Redeclaration only a multi-file compile sees; a pair that does not
    // clash compiles. Same outcome both ways.
    const a = 'class PyreonDaemonModuleProbe(val n: Int)\n'
    const clash = 'class PyreonDaemonModuleProbe(val s: String)\n'
    const fine = 'fun pyreonDaemonModuleProbeUse(): Int = PyreonDaemonModuleProbe(1).n\n'
    const ok = filesBothWays([a, fine])
    expect(ok.warm).not.toBeNull()
    expect(ok.warm!.code).toBe(0)
    expect(ok.cli).toEqual({ ok: true })
    const bad = filesBothWays([a, clash])
    expect(bad.warm).not.toBeNull()
    expect(bad.warm!.code).toBe(1)
    expect(bad.cli.ok).toBe(false)
    expect(errors(bad.warm!.output).length).toBeGreaterThan(0)
    expect(errors(bad.warm!.output)).toEqual(errors(bad.cli.error))
  })

  it('an input that redeclares a stub declaration gets one verdict both ways (the module boundary)', () => {
    // Both paths compile against the stubs JAR, so a declaration in the input
    // shadows the stub's as a real build's shadows the real library's. With
    // the stubs as source beside the input, kotlinc called these clashes
    // (Redeclaration, Conflicting overloads) while the daemon accepted them.
    for (const input of [
      'class MutableState<T>(val v: T)\n',
      'fun pyreonNumberString(value: Number): String = value.toString()\n',
      'fun <T> mutableStateOf(initial: T): Int = 1\nval pyreonBoundaryProbe: Int = mutableStateOf("x")\n',
    ]) {
      const { warm, cli } = filesBothWays([input])
      expect(warm, input).not.toBeNull()
      expect(warm!.code === 0, input).toBe(cli.ok)
      expect(errors(warm!.output)).toEqual(errors(cli.error))
    }
  })

})
