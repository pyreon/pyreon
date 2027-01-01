// Compile-validation harness.
//
// Snapshot tests prove "the emit equals what it equalled last time."
// They do NOT prove "the emit is valid Swift / Kotlin." This module
// closes that gap by piping emitted source through the actual language
// compilers. Swift uses `swiftc -parse` (parse-only, no semantic
// analysis). Kotlin uses `kotlinc` with a minimal Compose stubs file
// (see kotlin-stubs.ts) since kotlinc has no parse-only flag — the
// stubs satisfy semantic analysis without requiring real Compose.
//
// Tool detection is automatic: when the language compiler is on PATH,
// validation runs by default. Set `PYREON_SKIP_NATIVE_VALIDATE=1` to
// force-skip both. Set `PYREON_REQUIRE_NATIVE_VALIDATE=1` to fail
// (instead of skip) when tools are absent — useful in CI environments
// where the toolchain SHOULD be installed.

import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { compileKotlinFilesViaDaemon, compileKotlinViaDaemon, kotlinStubsJarViaCli } from './kotlin-daemon'
import { KOTLIN_COMPOSE_STUBS } from './kotlin-stubs'
import { SWIFT_UI_STUBS } from './swift-stubs'
import { execSwiftToolSync, spawnSwiftToolSync } from './swift-tool'
import { kotlinAugmentation, observationImport, swiftAugmentation, usesObservable, type ValidateOptions } from './stub-augmentation'
import {
  readToolProbe,
  withVerdictCache,
  writeToolProbe,
  isTransientProcessFailure,
  type ValidateKind,
} from './validate-cache'

// Every `execFileSync` call below is UNBOUNDED without this: none of them
// pass a `timeout`, so a genuinely stuck `swiftc`/`kotlinc` (a runner
// resource crunch, a pathological typecheck) blocks synchronously — the
// event loop can't run, so vitest's own per-test `testTimeout` (180s) can
// never fire to interrupt it — and the ONLY thing that can still end it is
// the CI job's outer `timeout-minutes` (25m), which then reads as "this
// whole shard is unaccountably slow" with zero diagnostic pointing at the
// one call that never returned. `execFileSync`'s `timeout` sends SIGTERM on
// expiry, which `isTransientProcessFailure` already classifies correctly
// (a signalled kill is never cached as a verdict) — so a real hang now
// fails LOUD and FAST as `transient`, instead of silently eating a shard's
// whole 25-minute budget. `COMPILE_TIMEOUT_MS` sits comfortably under the
// 180s test timeout so a hang is reported before vitest's own clock would
// have masked it with an opaque "Test timed out"; `PROBE_TIMEOUT_MS` is
// wider because a cold JVM start for `kotlinc -version` is documented
// (below) to take up to ~20s under CI load.
const COMPILE_TIMEOUT_MS = 150_000
const PROBE_TIMEOUT_MS = 60_000

export interface ValidationResult {
  /** True iff the source was accepted as syntactically valid. */
  ok: boolean
  /** Error output from the compiler when `ok` is false. */
  error?: string
  /** True iff this run was skipped (tool not available + not required). */
  skipped?: boolean
  /** Human-readable reason for a skip. */
  skipReason?: string
  /**
   * True iff the compiler never delivered a verdict: a spawn failure, a kill
   * by signal, or a timeout. Such a failure says nothing about the source and
   * is never cached (see `isTransientProcessFailure`).
   */
  transient?: boolean
}

/**
 * Turn a thrown `execFileSync` error into a `ValidationResult`, surfacing the
 * compiler's stderr + stdout as the diagnostic and marking the result
 * `transient` when the process never produced a verdict. ONE function for the
 * four validators so they cannot drift on what counts as environmental.
 */
function processFailure(err: unknown, fallback: string): ValidationResult {
  const e = err as { stdout?: string | Buffer; stderr?: string | Buffer; message?: string }
  const stderr = typeof e.stderr === 'string' ? e.stderr : (e.stderr?.toString('utf8') ?? '')
  const stdout = typeof e.stdout === 'string' ? e.stdout : (e.stdout?.toString('utf8') ?? '')
  const output = [stderr, stdout].filter(Boolean).join('\n').trim()
  const error = output || e.message || fallback

  return isTransientProcessFailure(err)
    ? { ok: false, error, transient: true }
    : { ok: false, error }
}

/**
 * Env var naming ONE Swift module cache for every `swiftc` check of a test
 * run. The native-compiler suite's globalSetup creates the directory, hands it
 * to every worker through this variable and removes it when the run ends.
 */
export const SWIFT_MODULE_CACHE_ENV = 'PYREON_SWIFT_MODULE_CACHE'

/**
 * The `-module-cache-path` for one `swiftc` check.
 *
 * A check's module cache is never the user-level Clang cache: validation must
 * not depend on (or write to) a cache outside the run, which is what keeps it
 * hermetic and lets it run sandboxed. On its own, though, a FRESH cache per
 * check rebuilds the Clang modules of Foundation (and SwiftUI, for a real-SDK
 * check) every time: measured on macOS, 1.6-2.1 s per Foundation check and
 * 3.5-3.9 s per SwiftUI check, against 0.17-0.28 s with a warm cache. The
 * suite makes about 1,600 Swift checks, so that rebuild was the largest single
 * cost of a cold run. A run-scoped cache (the env var above) keeps the run
 * hermetic and pays the rebuild once. Concurrent `swiftc` processes sharing
 * one module cache is the normal case (every parallel Xcode build does it):
 * Clang builds each module under a lock and installs it by atomic rename. The
 * cache holds build products only, never a verdict, so sharing it cannot
 * change one. Without the variable (a CLI, a single test run outside the
 * suite) each check keeps its own throwaway cache as before.
 */
export function swiftModuleCache(tempDir: string): string {
  return process.env[SWIFT_MODULE_CACHE_ENV] || join(tempDir, 'module-cache')
}

/**
 * Detect whether `swiftc` is on PATH. Cheap probe via `swiftc --version`.
 * Successful probes and deterministic absence are cached in-process;
 * interrupted probes retry on the next call. Only successes persist to disk.
 */
let _swiftcAvailable: boolean | undefined
let _swiftcVersion = ''

export function isSwiftcAvailable(): boolean {
  if (_swiftcAvailable !== undefined) return _swiftcAvailable
  const cached = readToolProbe('swiftc')
  if (cached?.available === true) {
    _swiftcAvailable = cached.available
    _swiftcVersion = cached.version
    return _swiftcAvailable
  }
  try {
    // Capture stdout rather than discarding it: the version string is needed
    // as a verdict-cache key component anyway, so taking it here costs
    // nothing and saves a second spawn.
    _swiftcVersion = execSwiftToolSync('swiftc', ['--version'], {
      stdio: ['ignore', 'pipe', 'ignore'],
      encoding: 'utf8',
      timeout: PROBE_TIMEOUT_MS,
    }).trim()
    _swiftcAvailable = true
  } catch (err) {
    _swiftcAvailable = isTransientProcessFailure(err) ? undefined : false
    _swiftcVersion = ''
  }
  if (_swiftcAvailable === true)
    writeToolProbe('swiftc', { available: true, version: _swiftcVersion })

  return _swiftcAvailable === true
}

/**
 * The `swiftc` version string, for use as a cache-key component. Empty when
 * the tool is absent. Probing is what populates it, so probe first.
 */
function swiftcVersion(): string {
  if (_swiftcAvailable === undefined) isSwiftcAvailable()
  return _swiftcVersion
}

/** For testing: reset the cached detection result. */
export function _resetSwiftcCache(): void {
  _swiftcAvailable = undefined
  _swiftcVersion = ''
}

/**
 * Validate Swift source via `swiftc -parse`. Returns a structured
 * result with `ok` + optional error. Honors PYREON_SKIP_NATIVE_VALIDATE
 * (force skip) and PYREON_REQUIRE_NATIVE_VALIDATE (fail-on-absent).
 */
export function validateSwift(source: string): ValidationResult {
  // Skip and absent-tool answers come BEFORE the cache, as in
  // validateSwiftWithStubs: a stored verdict must never answer a call that
  // should skip.
  if (process.env.PYREON_SKIP_NATIVE_VALIDATE === '1' || !isSwiftcAvailable()) {
    return validateSwiftUncached(source)
  }

  return withVerdictCache('swift-parse' satisfies ValidateKind, swiftcVersion(), '', source, () =>
    validateSwiftUncached(source),
  )
}

function validateSwiftUncached(source: string): ValidationResult {
  if (process.env.PYREON_SKIP_NATIVE_VALIDATE === '1') {
    return { ok: true, skipped: true, skipReason: 'PYREON_SKIP_NATIVE_VALIDATE=1' }
  }
  if (!isSwiftcAvailable()) {
    if (process.env.PYREON_REQUIRE_NATIVE_VALIDATE === '1') {
      return {
        ok: false,
        error: 'swiftc not found on PATH (PYREON_REQUIRE_NATIVE_VALIDATE=1 requested).',
      }
    }

    return { ok: true, skipped: true, skipReason: 'swiftc not on PATH' }
  }

  // Write to a temp file (swiftc -parse expects a path arg, not stdin).
  // Use `mkdtempSync` to create a unique directory with secure
  // randomness (Node uses the platform's crypto-secure RNG). Writing
  // a fixed filename inside that directory is safe because the
  // directory itself is uniquely owned by this process.
  //
  // Avoid using `Math.random()` for any part of the temp path — CodeQL
  // (rightly) flags that pattern as insecure-temp-file: predictable
  // names in world-writable dirs can be hijacked via symlink attacks
  // before the write.
  const tempDir = mkdtempSync(join(tmpdir(), 'pyreon-native-validate-'))
  const filename = join(tempDir, 'input.swift')
  writeFileSync(filename, source, 'utf8')

  try {
    execSwiftToolSync(
      'swiftc',
      ['-module-cache-path', swiftModuleCache(tempDir), '-parse', filename],
      { stdio: 'pipe', encoding: 'utf8', timeout: COMPILE_TIMEOUT_MS },
    )

    return { ok: true }
  } catch (err) {
    return processFailure(err, 'swiftc -parse failed with no output')
  } finally {
    try {
      rmSync(tempDir, { recursive: true, force: true })
    } catch {
      // Cleanup best-effort; non-critical if the temp dir lingers.
    }
  }
}

/**
 * Detect whether the SwiftUI SDK is resolvable for `swiftc -typecheck`.
 * SwiftUI is an Apple framework — present on macOS, ABSENT on Linux even
 * when `swiftc` itself is installed (the open-source Linux toolchain has
 * Foundation but no SwiftUI). So the type-check gate can only run on
 * macOS (local dev + macOS CI runners), and must skip — not fail — on a
 * Linux box. Probed by type-checking a trivial `import SwiftUI` file.
 * Successful probes and deterministic absence are cached in-process;
 * interrupted probes retry on the next call. Only successes persist to disk.
 * `PYREON_SKIP_NATIVE_VALIDATE=1` turns it off, so a test that asks here before
 * it runs `swiftc` itself starts no compiler either.
 */
let _swiftUIAvailable: boolean | undefined
let _swiftUIProbeFailure: ValidationResult | undefined

export function isSwiftUIAvailable(): boolean {
  if (process.env.PYREON_SKIP_NATIVE_VALIDATE === '1') return false
  if (_swiftUIAvailable !== undefined) return _swiftUIAvailable
  if (!isSwiftcAvailable()) return false
  // Disk-cached under a `variant` so it cannot collide with the plain
  // availability probe for the same binary. This probe compiles a real
  // `import SwiftUI` file, so it is far from free, and vitest's per-file
  // isolation runs it once per test file.
  const cachedUI = readToolProbe('swiftc', 'swiftui')
  if (cachedUI?.available === true) {
    _swiftUIAvailable = cachedUI.available
    return _swiftUIAvailable
  }
  const tempDir = mkdtempSync(join(tmpdir(), 'pyreon-swiftui-probe-'))
  const filename = join(tempDir, 'probe.swift')
  writeFileSync(filename, 'import SwiftUI\nlet _pyreonSwiftUIProbe = 0\n', 'utf8')
  try {
    execSwiftToolSync(
      'swiftc',
      ['-module-cache-path', swiftModuleCache(tempDir), '-typecheck', filename],
      { stdio: 'pipe', timeout: PROBE_TIMEOUT_MS },
    )
    _swiftUIAvailable = true
    _swiftUIProbeFailure = undefined
  } catch (err) {
    _swiftUIProbeFailure = processFailure(
      err,
      '[Pyreon] SwiftUI capability probe failed. Retry with a working Swift toolchain.',
    )
    _swiftUIAvailable = _swiftUIProbeFailure.transient === true ? undefined : false
  } finally {
    try {
      rmSync(tempDir, { recursive: true, force: true })
    } catch {
      // best-effort
    }
  }
  if (_swiftUIAvailable === true)
    writeToolProbe('swiftc', { available: true, version: '' }, 'swiftui')

  return _swiftUIAvailable === true
}

/** For testing: reset the cached SwiftUI-availability result. */
export function _resetSwiftUICache(): void {
  _swiftUIAvailable = undefined
  _swiftUIProbeFailure = undefined
}

/**
 * Detect whether the `Observation` module (and its `@Observable` macro) is
 * resolvable for `swiftc -typecheck`. The store/state-tree emit declares an
 * `@Observable final class` but does NOT `import Observation` — on Apple
 * platforms it is implicitly available (and SwiftUI re-exports it), but the stub
 * build strips SwiftUI and a non-Apple toolchain needs the explicit import, so
 * `validateSwiftWithStubs` adds it. `Observation` ships in the Swift 5.9+ stdlib
 * on macOS AND the open-source Linux toolchain, so this probe is normally true
 * wherever `swiftc` exists — but we probe rather than assume, so an older/partial
 * toolchain can skip @Observable fixtures when validation is optional. Required
 * validation fails instead. Probed by type-checking a trivial `@Observable`
 * class with an explicit `import Observation`. Interrupted probes retry on the
 * next call; only successful probes persist to disk.
 */
let _observationAvailable: boolean | undefined
let _observationProbeFailure: ValidationResult | undefined

export function isObservationAvailable(): boolean {
  if (_observationAvailable !== undefined) return _observationAvailable
  if (!isSwiftcAvailable()) return false
  // Disk-cached like the SwiftUI probe: this type-checks a real @Observable
  // class, once per isolated test file, to answer a question whose answer only
  // changes when the toolchain does.
  const cachedObs = readToolProbe('swiftc', 'observation')
  if (cachedObs?.available === true) {
    _observationAvailable = cachedObs.available
    return _observationAvailable
  }
  const tempDir = mkdtempSync(join(tmpdir(), 'pyreon-observation-probe-'))
  const filename = join(tempDir, 'probe.swift')
  writeFileSync(
    filename,
    'import Observation\n@Observable final class _PyreonObservationProbe { var x: Int = 0 }\n',
    'utf8',
  )
  try {
    execSwiftToolSync(
      'swiftc',
      ['-module-cache-path', swiftModuleCache(tempDir), '-typecheck', filename],
      { stdio: 'pipe', timeout: PROBE_TIMEOUT_MS },
    )
    _observationAvailable = true
    _observationProbeFailure = undefined
  } catch (err) {
    _observationProbeFailure = processFailure(
      err,
      '[Pyreon] Observation capability probe failed. Retry with a working Swift toolchain.',
    )
    _observationAvailable = _observationProbeFailure.transient === true ? undefined : false
  } finally {
    try {
      rmSync(tempDir, { recursive: true, force: true })
    } catch {
      // best-effort
    }
  }
  if (_observationAvailable === true)
    writeToolProbe('swiftc', { available: true, version: '' }, 'observation')

  return _observationAvailable === true
}

/** For testing: reset the cached Observation-availability result. */
export function _resetObservationCache(): void {
  _observationAvailable = undefined
  _observationProbeFailure = undefined
}

/**
 * Validate Swift source via `swiftc -typecheck` against the REAL SwiftUI
 * SDK — full semantic analysis, no stubs, no masking. This is the
 * type-level gate that `validateSwift` (parse-only) deliberately can't
 * provide: it catches the silent type-corruption class (a String where
 * an Int is expected, a `var x: Int { <Double body> }` mismatch, a
 * method call that doesn't exist on the inferred type) that produces
 * syntactically-valid-but-type-invalid Swift.
 *
 * `import SwiftUI` + `import Foundation` are prepended when absent (the
 * per-component emit references `View` / `@State` / `VStack` / `Codable`
 * without emitting the imports — the app-assembly path adds them).
 *
 * SCOPE: this validates emit that references ONLY SwiftUI + stdlib +
 * Foundation symbols. Emit that references the `PyreonRuntime` package
 * (storage / fetch / store / router components) needs that module on the
 * search path; that emit is type-checked against the real runtime sources in
 * `tests/real-runtime-typecheck.test.ts`. Callers of this function pass
 * SwiftUI-only emit (the dominant shape).
 *
 * Skips (does NOT fail) when SwiftUI is unavailable (Linux / no macOS
 * SDK), honoring PYREON_REQUIRE_NATIVE_VALIDATE for the swiftc-absent
 * case only — a Linux CI box legitimately can't run this gate.
 */
/**
 * The preamble `validateSwiftTypecheck` prepends. Exported so the verdict cache
 * can key on the bytes ACTUALLY compiled rather than on the caller's source:
 * changing this text must invalidate cached verdicts, and it can only do that
 * if the same function produces both the key and the file.
 */
export function _swiftTypecheckPreamble(source: string): string {
  const imports = source.includes('import SwiftUI') ? '' : 'import SwiftUI\nimport Foundation\n\n'
  return imports + swiftRuntimeHelpers(source)
}

/**
 * Free-function runtime helpers the emit calls by name, each with the real
 * file that declares it. `pyreonNumberString` formats every Double-typed
 * template interpoland; `pyreonSlice` gives a slice with a runtime bound
 * JavaScript's semantics. Both appear in ordinary emits AND in the generated
 * chart engine, so a typecheck against real SwiftUI needs them linked the way
 * the runtime package links them.
 *
 * A table rather than one function per helper: when a new helper is added to
 * the emit, every real-SDK typecheck needs it at once, and a helper wired into
 * only some call sites is exactly how ~20 chart-host specs broke together.
 */
const SWIFT_RUNTIME_HELPERS: readonly { readonly name: string; readonly file: string }[] = [
  // `Map` / `Set` / `Record` lower to the ordered collections.
  { name: 'PyreonMap', file: 'PyreonCollections.swift' },
  { name: 'PyreonSet', file: 'PyreonCollections.swift' },
  // `Object.keys(record)` / `Object.values(record)` (own-property order: array-index keys first).
  { name: 'pyreonRecordKeys', file: 'PyreonCollections.swift' },
  { name: 'pyreonRecordValues', file: 'PyreonCollections.swift' },
  { name: 'pyreonNumberString', file: 'PyreonNumber.swift' },
  // `!x` / `Boolean(x)` / a condition on a fractional number (truthiness.ts).
  { name: 'pyreonTruthy', file: 'PyreonNumber.swift' },
  { name: 'pyreonNumIndexOf', file: 'PyreonNumber.swift' },
  { name: 'pyreonNumLastIndexOf', file: 'PyreonNumber.swift' },
  { name: 'pyreonNumIncludes', file: 'PyreonNumber.swift' },
  // `n.toFixed(d)` lowers to it on both targets (the web's rounding of the exact value).
  { name: 'pyreonToFixed', file: 'PyreonNumber.swift' },
  // A whole-valued Double stored into an integer struct field (integer-field-coercion.ts).
  { name: 'pyreonInt', file: 'PyreonNumber.swift' },
  // `Math.round` lowers to it on both targets (JavaScript's rule, NaN / ±Infinity propagate).
  { name: 'pyreonRound', file: 'PyreonNumber.swift' },
  // `parseInt` / `parseFloat` / `Number(text)` on a string lower to these.
  { name: 'pyreonParseInt', file: 'PyreonNumber.swift' },
  { name: 'pyreonParseFloat', file: 'PyreonNumber.swift' },
  { name: 'pyreonToNumber', file: 'PyreonNumber.swift' },
  // An optional template interpoland / concat operand / `String(x)` argument (optional-text.ts).
  { name: 'pyreonOptionalText', file: 'PyreonNumber.swift' },
  // An always-absent value (a helper returning only nils, `Never?`) as an optional of the type its position needs.
  { name: 'pyreonAbsent', file: 'PyreonNumber.swift' },
  // A long chain of text parts as one call.
  { name: 'pyreonText', file: 'PyreonNumber.swift' },
  // Integer and bitwise operators with the web's results (integer-arithmetic.ts).
  { name: 'pyreonAdd', file: 'PyreonNumber.swift' },
  { name: 'pyreonSub', file: 'PyreonNumber.swift' },
  { name: 'pyreonMul', file: 'PyreonNumber.swift' },
  { name: 'pyreonNeg', file: 'PyreonNumber.swift' },
  { name: 'pyreonRem', file: 'PyreonNumber.swift' },
  { name: 'pyreonBitAnd', file: 'PyreonNumber.swift' },
  { name: 'pyreonBitOr', file: 'PyreonNumber.swift' },
  { name: 'pyreonBitXor', file: 'PyreonNumber.swift' },
  { name: 'pyreonBitNot', file: 'PyreonNumber.swift' },
  { name: 'pyreonShl', file: 'PyreonNumber.swift' },
  { name: 'pyreonShr', file: 'PyreonNumber.swift' },
  { name: 'pyreonUshr', file: 'PyreonNumber.swift' },
  { name: 'pyreonMax', file: 'PyreonNumber.swift' },
  { name: 'pyreonMin', file: 'PyreonNumber.swift' },
  // A JS `Date` lowers to these (date-lowering.ts).
  { name: 'pyreonDateFrom', file: 'PyreonDate.swift' },
  { name: 'pyreonDateGet', file: 'PyreonDate.swift' },
  { name: 'pyreonDateTimezoneOffset', file: 'PyreonDate.swift' },
  { name: 'pyreonDateISO', file: 'PyreonDate.swift' },
  { name: 'pyreonDateMake', file: 'PyreonDate.swift' },
  // A `Date` struct field's ISO-string codec (date-json.ts), named as an attribute (`@PyreonISODate var at`).
  { name: 'PyreonISODate', file: 'PyreonDate.swift' },
  { name: 'PyreonOptionalISODate', file: 'PyreonDate.swift' },
  { name: 'PyreonISODates', file: 'PyreonDate.swift' },
  { name: 'pyreonSlice', file: 'PyreonSlice.swift' },
  { name: 'pyreonSliceIndex', file: 'PyreonSlice.swift' },
  { name: 'pyreonSubstring', file: 'PyreonSlice.swift' },
  { name: 'pyreonCharAt', file: 'PyreonSlice.swift' },
  // A bounds-checked indexed read whose receiver or index cannot be named twice (destructure-absence.ts).
  { name: 'pyreonAt', file: 'PyreonSlice.swift' },
  { name: 'pyreonIndexOf', file: 'PyreonSlice.swift' },
  { name: 'pyreonStartsWith', file: 'PyreonSlice.swift' },
  { name: 'pyreonEndsWith', file: 'PyreonSlice.swift' },
  { name: 'pyreonSplit', file: 'PyreonSlice.swift' },
  { name: 'pyreonCodePoints', file: 'PyreonSlice.swift' },
  // `Intl.NumberFormat` / `Intl.DateTimeFormat` / `toLocale*String` construct these (intl-plugin.ts).
  { name: 'PyreonNumberFormat', file: 'PyreonIntl.swift' },
  { name: 'PyreonDateTimeFormat', file: 'PyreonIntl.swift' },
  // `setTimeout` / `setInterval` / `clearTimeout` / `clearInterval` lower to these.
  { name: 'PyreonTimers.setTimeout', file: 'PyreonTimers.swift' },
  { name: 'PyreonTimers.setInterval', file: 'PyreonTimers.swift' },
  { name: 'PyreonTimers.clear', file: 'PyreonTimers.swift' },
  // `JSON.parse(s)` lowers to `PyreonJSON.parse(T.self, s)`.
  { name: 'PyreonJSON.parse', file: 'PyreonJSON.swift' },
  // A fetch / query / stream body decodes through `PyreonJSON.decode(T.self, from:)` (document key order).
  { name: 'PyreonJSON.decode', file: 'PyreonJSON.swift' },
  // An emitted schema struct throws / returns these, and its callers convert typed input with `pyreonSchemaInput`.
  { name: 'PyreonSchemaError.failedRead', file: 'PyreonSchema.swift' },
  { name: 'PyreonSchemaError.missing', file: 'PyreonSchema.swift' },
  { name: 'PyreonSchemaError.wrongType', file: 'PyreonSchema.swift' },
  { name: 'pyreonSchemaPresent', file: 'PyreonSchema.swift' },
  { name: 'pyreonSchemaAbsent', file: 'PyreonSchema.swift' },
  { name: 'pyreonSchemaNilValue', file: 'PyreonSchema.swift' },
  { name: 'PyreonUndefined', file: 'PyreonSchema.swift' },
  { name: 'pyreonSchemaIsNull', file: 'PyreonSchema.swift' },
  { name: 'PyreonSchemaNils', file: 'PyreonSchema.swift' },
  { name: 'pyreonSchemaWithUndefined', file: 'PyreonSchema.swift' },
  { name: 'pyreonSchemaUntyped', file: 'PyreonSchema.swift' },
  { name: 'pyreonSchemaSpread', file: 'PyreonSchema.swift' },
  { name: 'pyreonSchemaOptional', file: 'PyreonSchema.swift' },
  { name: 'pyreonSchemaObject', file: 'PyreonSchema.swift' },
  { name: 'PyreonSchemaError.constraintViolation', file: 'PyreonSchema.swift' },
  { name: 'pyreonSchemaInput', file: 'PyreonSchema.swift' },
  { name: 'PyreonParseResult', file: 'PyreonSchema.swift' },
  // `@pyreon/validate`'s `.parse` / `.safeParse` and an adapter's `.parse` lower to these (their own `{ ok, value, issues }`).
  { name: 'pyreonValidateResult', file: 'PyreonSchema.swift' },
  { name: 'pyreonValidationResult', file: 'PyreonSchema.swift' },
  // A schema field value boxed for the validator (the validation native plugin's safe-parse emit).
  { name: 'pyreonSchemaValue', file: 'PyreonSchema.swift' },
]

/**
 * The real runtime file for each helper the source calls without declaring.
 * The real files, not stubs, so their behaviour is the one type-checked. Part
 * of the preamble, and therefore of the verdict-cache key.
 */
/**
 * The REAL ordered collections (`PyreonMap` / `PyreonSet`, `PyreonCollections.swift`) the emit spells every `Map`,
 * `Set` and `Record` with. Linked into the stub lane verbatim rather than mirrored: they are pure Swift, and a
 * hand-written mirror of a generic collection is exactly the kind of stub that drifts from the API it stands for.
 */
function swiftCollectionsRuntime(): string {
  const dir = _swiftRuntimeSourcesDir()
  const text = dir === undefined ? undefined : readIfPresent(join(dir, 'PyreonCollections.swift'))
  return text === undefined ? '' : `\n${text.replace(/^import Foundation\n/m, '')}\n`
}

/** Does `source` name a runtime helper (`PyreonMap<…>`, `pyreonSlice(…)`, `@PyreonISODate var …`) without declaring it? */
function namesRuntimeHelper(source: string, name: string): boolean {
  // A runtime TYPE is named in an annotation (`PyreonMap<String, Int>`) as often as it is constructed.
  const named = source.includes(`${name}(`) || source.includes(`${name}<`) || source.includes(`@${name} `)
  return named && !source.includes(`func ${name}`)
}

function swiftRuntimeHelpers(source: string): string {
  const dir = _swiftRuntimeSourcesDir()
  let out = ''
  const linked = new Set<string>()
  for (const { name, file } of SWIFT_RUNTIME_HELPERS) {
    if (!namesRuntimeHelper(source, name) || linked.has(file)) continue
    linked.add(file)
    const text = dir === undefined ? undefined : readIfPresent(join(dir, file))
    if (text !== undefined) out += `${text.replace(/^import Foundation\n/m, '')}\n`
  }

  return out
}

/** Resolve `@pyreon/native-runtime-swift`'s root the way Node would from `from` (a file path or URL), or undefined. */
function resolveRuntimeRoot(from: string): string | undefined {
  try {
    return dirname(createRequire(from).resolve('@pyreon/native-runtime-swift/package.json'))
  } catch {
    return undefined
  }
}

/**
 * Found runtime source dirs by `from` + `cwd`. Bounded: a process that validates from many project roots (a
 * workspace sweep) keeps the last `RUNTIME_DIR_CACHE_MAX`, and the oldest entry is EVICTED on insert. Only a hit is
 * cached, so installing the runtime during a long-running process (watch mode) is seen on the next lookup, and a hit
 * is dropped and resolved again when its directory has gone.
 */
const runtimeDirCache = new Map<string, string>()
const RUNTIME_DIR_CACHE_MAX = 16

/** The number of cached lookups — for the test that pins the bound. */
export function _swiftRuntimeDirCacheSize(): number {
  return runtimeDirCache.size
}

/**
 * Where `@pyreon/native-runtime-swift`'s Swift sources are, so a typecheck links the REAL runtime helpers the emit
 * names. Resolved BY PACKAGE NAME, never by a path relative to this file: the file is bundled into `lib/` (and may
 * land in `lib/_chunks/`), installed under `node_modules/@pyreon/native-compiler`, and only in this monorepo is the
 * runtime a sibling directory — named `runtime-swift`, not `native-runtime-swift`. Looking for a sibling meant every
 * installed consumer's typecheck ran without the runtime, and an emit naming `PyreonMap` failed with
 * `cannot find type 'PyreonMap' in scope` although the app's own build links it (#4924).
 *
 * First from the compiler itself (`from`; `@pyreon/native-runtime-swift` is its optional peer, so a strict
 * pnpm / isolated install links it there), then from the project (`cwd`).
 */
export function _swiftRuntimeSourcesDir(cwd = process.cwd(), from: string = import.meta.url): string | undefined {
  const key = `${from}\0${cwd}`
  const cached = runtimeDirCache.get(key)
  // A hit is re-checked: a package moved or removed while the process runs (watch mode, a reinstall) would otherwise
  // keep answering a directory that is gone, the helpers would read as empty, and `_missingSwiftRuntime` — which
  // trusts a defined dir — would let swiftc report the bare `cannot find type 'PyreonMap'` again.
  if (cached !== undefined) {
    if (existsSync(join(cached, 'PyreonCollections.swift'))) return cached
    runtimeDirCache.delete(key)
  }
  for (const root of [resolveRuntimeRoot(from), resolveRuntimeRoot(join(cwd, 'package.json'))]) {
    if (root === undefined) continue
    const sources = join(root, 'Sources', 'PyreonRuntime')
    if (!existsSync(join(sources, 'PyreonCollections.swift'))) continue
    if (runtimeDirCache.size >= RUNTIME_DIR_CACHE_MAX) runtimeDirCache.delete(runtimeDirCache.keys().next().value as string)
    runtimeDirCache.set(key, sources)

    return sources
  }

  return undefined
}

/**
 * A stub typecheck that would fail for want of the RUNTIME rather than because of the emit: the source names one of
 * the ordered collections (the one runtime file the stub lane links rather than mirrors, `swiftCollectionsRuntime`)
 * and `@pyreon/native-runtime-swift` cannot be found. Said so by name, instead of the bare
 * `cannot find type 'PyreonMap' in scope` swiftc would report against code that is correct.
 */
export function _missingSwiftRuntime(
  source: string,
  runtimeDir: string | undefined,
): ValidationResult | undefined {
  const named = SWIFT_RUNTIME_HELPERS.filter(
    ({ name, file }) => file === 'PyreonCollections.swift' && namesRuntimeHelper(source, name),
  ).map(({ name }) => name)
  if (named.length === 0 || runtimeDir !== undefined) return undefined

  return {
    ok: false,
    error:
      `[Pyreon] the emitted Swift uses ${[...new Set(named)].join(', ')} from @pyreon/native-runtime-swift, which was not found ` +
      '(neither beside @pyreon/native-compiler nor resolvable from this project), so it cannot be type-checked. ' +
      'Install @pyreon/native-runtime-swift (the iOS app links it anyway) and validate again.',
  }
}

/**
 * A real-SDK typecheck whose emit names a runtime helper that cannot be linked: `@pyreon/native-runtime-swift` is not
 * found, or the installed copy predates the helper (its file is missing or does not declare the name). swiftc would
 * report the bare `cannot find 'pyreonAdd' in scope` against an emit that is correct with the matching runtime, which
 * reads as a compiler bug. Said so by name, with the fix, instead.
 */
export function _unlinkedSwiftRuntime(
  source: string,
  runtimeDir: string | undefined,
  read: (path: string) => string | undefined = readIfPresent,
): ValidationResult | undefined {
  const texts = new Map<string, string | undefined>()
  const unlinked: string[] = []
  for (const { name, file } of SWIFT_RUNTIME_HELPERS) {
    if (!namesRuntimeHelper(source, name)) continue
    if (!texts.has(file)) texts.set(file, runtimeDir === undefined ? undefined : read(join(runtimeDir, file)))
    const text = texts.get(file)
    const base = name.split('.')[0] as string
    const declared = new RegExp(`\\b(?:func|struct|class|enum|typealias|protocol|actor)\\s+${base}\\b`)
    if (text === undefined || !declared.test(text)) unlinked.push(name)
  }
  if (unlinked.length === 0) return undefined
  const where =
    runtimeDir === undefined
      ? 'which was not found (neither beside @pyreon/native-compiler nor resolvable from this project)'
      : `but the installed copy at ${runtimeDir} does not declare ${unlinked.length === 1 ? 'it' : 'them'} (it is older than this compiler)`

  return {
    ok: false,
    error:
      `[Pyreon] the emitted Swift uses ${unlinked.join(', ')} from @pyreon/native-runtime-swift, ${where}, so it cannot be ` +
      'type-checked. Install the @pyreon/native-runtime-swift version that matches @pyreon/native-compiler and validate again.',
  }
}

/**
 * swiftc warnings that mean the emitted code COMPILES but behaves unlike the web — a silent miscompile, so a
 * validation that sees one fails. `"\(x)"` over an optional prints `Optional(3)` / `nil` where the web prints `3` /
 * `undefined`; the emitters route every optional interpoland through `pyreonOptionalText`, and this keeps any
 * position they miss from shipping. `"\(stamp)"` over a FUNCTION prints `(Function)` where the web called it: a call
 * the emit lost (a module function read as a bare reference, scope-resolve.ts).
 */
const SILENT_MISCOMPILE_WARNINGS: readonly RegExp[] = [
  /string interpolation produces a debug description for an optional value/,
  /string interpolation produces a debug description for a function value/,
]

/**
 * Run `swiftc` for a typecheck. A failed compile is `processFailure`'s, as before; a successful one is still
 * rejected when its warnings name a silent miscompile (`SILENT_MISCOMPILE_WARNINGS`), quoting the warning lines.
 */
function runSwiftcTypecheck(args: readonly string[], fallback: string): ValidationResult {
  try {
    const r = spawnSwiftToolSync('swiftc', args, { encoding: 'utf8', timeout: COMPILE_TIMEOUT_MS })
    if (r.error !== undefined || r.status !== 0) {
      // The shape `execFileSync` throws, so the transient classification stays the same.
      throw Object.assign(r.error ?? new Error(`swiftc exited with ${String(r.status)}`), {
        status: r.status,
        signal: r.signal,
        stdout: r.stdout,
        stderr: r.stderr,
      })
    }
    // Each matching warning with the source lines swiftc prints under it, so the failure names the code.
    const lines = (r.stderr ?? '').split('\n')
    const silent = lines.flatMap((line, i) =>
      /: warning: /.test(line) && SILENT_MISCOMPILE_WARNINGS.some((re) => re.test(line)) ? lines.slice(Math.max(0, i - 3), i + 5) : [],
    )
    if (silent.length > 0) {
      return {
        ok: false,
        error: `[Pyreon] the emitted Swift compiles but would behave unlike the web:\n${silent.join('\n')}\nFix the emitter so this position is lowered (an optional interpoland goes through pyreonOptionalText).`,
      }
    }

    return { ok: true }
  } catch (err) {
    return processFailure(err, fallback)
  }
}

export function validateSwiftTypecheck(source: string): ValidationResult {
  if (
    process.env.PYREON_SKIP_NATIVE_VALIDATE === '1' ||
    !isSwiftcAvailable() ||
    !isSwiftUIAvailable()
  ) {
    if (_swiftUIProbeFailure?.transient === true && process.env.PYREON_SKIP_NATIVE_VALIDATE !== '1')
      return _swiftUIProbeFailure

    return validateSwiftTypecheckUncached(source)
  }

  return withVerdictCache(
    'swift-typecheck' satisfies ValidateKind,
    swiftcVersion(),
    '',
    // The compiled bytes, not the caller's source — see _swiftTypecheckPreamble.
    _swiftTypecheckPreamble(source) + source,
    () => validateSwiftTypecheckUncached(source),
  )
}

function validateSwiftTypecheckUncached(source: string): ValidationResult {
  if (process.env.PYREON_SKIP_NATIVE_VALIDATE === '1') {
    return { ok: true, skipped: true, skipReason: 'PYREON_SKIP_NATIVE_VALIDATE=1' }
  }
  if (!isSwiftcAvailable()) {
    if (process.env.PYREON_REQUIRE_NATIVE_VALIDATE === '1') {
      return {
        ok: false,
        error: 'swiftc not found on PATH (PYREON_REQUIRE_NATIVE_VALIDATE=1 requested).',
      }
    }

    return { ok: true, skipped: true, skipReason: 'swiftc not on PATH' }
  }
  if (!isSwiftUIAvailable()) {
    if (_swiftUIProbeFailure?.transient === true) return _swiftUIProbeFailure
    // SwiftUI SDK absent (non-macOS). The cheap ubuntu PR gate falls
    // here — it can't type-check against an Apple framework. NOT an
    // error: the macOS device workflow + local macOS dev run this gate.
    return { ok: true, skipped: true, skipReason: 'SwiftUI SDK not available (non-macOS)' }
  }

  const unlinked = _unlinkedSwiftRuntime(source, _swiftRuntimeSourcesDir())
  if (unlinked !== undefined) return unlinked
  const preamble = _swiftTypecheckPreamble(source)
  const tempDir = mkdtempSync(join(tmpdir(), 'pyreon-native-typecheck-'))
  const filename = join(tempDir, 'input.swift')
  writeFileSync(filename, preamble + source, 'utf8')

  try {
    return runSwiftcTypecheck(
      ['-module-cache-path', swiftModuleCache(tempDir), '-typecheck', filename],
      'swiftc -typecheck failed with no output',
    )
  } finally {
    try {
      rmSync(tempDir, { recursive: true, force: true })
    } catch {
      // Cleanup best-effort.
    }
  }
}

/** The framework modules `SWIFT_UI_STUBS` replaces — stripped from the emit so
 *  its symbols resolve to the stubs (a single-module compile), never to the real
 *  Apple SDK (absent on Linux). `Foundation` is NOT here: it's real + available. */
const SWIFT_STUBBED_IMPORTS = /^import (?:SwiftUI|PyreonRuntime|PyreonRouter)\s*$/gm

/** Names of top-level types the emitted source declares (struct/enum/class/actor/protocol). */
function emitDeclaredTypeNames(source: string): Set<string> {
  const names = new Set<string>()
  const re =
    /(?:^|\n)[ \t]*(?:(?:public|private|internal|fileprivate|final|open)\s+)*(?:struct|enum|class|actor|protocol)\s+([A-Za-z_][A-Za-z0-9_]*)/g
  for (const m of source.matchAll(re)) names.add(m[1]!)

  return names
}

/**
 * Remove from `stub` every top-level `(public )?(struct|enum|class|actor|protocol)
 * NAME … { … }` block whose NAME is in `names`, matching braces so a multi-line
 * declaration is removed whole. Extensions are left alone (they add members, not a
 * conflicting type). Used to emulate real multi-module shadowing (see caller).
 */
function shadowStubDeclarations(stub: string, emit: string): string {
  const names = emitDeclaredTypeNames(emit)
  if (names.size === 0) return stub
  let result = stub
  for (const name of names) {
    const openRe = new RegExp(
      `(?:^|\\n)(?:public |private )?(?:struct|enum|class|actor|protocol)\\s+${name}\\b[^{]*\\{`,
    )
    // Loop in case (unlikely) more than one stub declaration shares the name.
    for (;;) {
      const m = openRe.exec(result)
      if (!m) break
      // Brace-match from the opening `{` at the end of the match.
      let depth = 0
      let end = -1
      for (let i = m.index + m[0].length - 1; i < result.length; i++) {
        const ch = result[i]
        if (ch === '{') depth++
        else if (ch === '}') {
          depth--
          if (depth === 0) {
            end = i + 1
            break
          }
        }
      }
      if (end === -1) break // unbalanced — leave as-is rather than corrupt
      result = result.slice(0, m.index) + result.slice(end)
    }
  }

  return result
}

/**
 * Validate Swift source via `swiftc -typecheck` against a minimal STUB of the
 * SwiftUI + PyreonRuntime surface (see swift-stubs.ts) — the Swift sibling of
 * `validateKotlin`. Unlike `validateSwiftTypecheck` (which needs the REAL SwiftUI
 * SDK, so it only runs on macOS), this needs ONLY `swiftc`, so it runs on the
 * plain Linux PR runner — closing the per-PR type-check gap that let a type error
 * like `.animation(_:value:)`-needs-Equatable ship past `swiftc -parse`.
 *
 * The emit's `import SwiftUI` / `import PyreonRuntime` / `import PyreonRouter` are
 * stripped and the stub is concatenated, so those symbols resolve within one
 * module (exactly how `validateKotlin` concatenates its Compose stubs). `import
 * Foundation` is guaranteed (kept if present, prepended if not) — Foundation is
 * real on the Linux toolchain, so `String.trimmingCharacters`, `Codable`, etc.
 * type-check for real rather than against a stub.
 *
 * SCOPE: the stub covers the surface the shipped example apps and compiler
 * fixtures emit. Emit that references symbols outside the stub will fail here
 * until the stub is expanded. Callers pass emit known to be within the stub surface.
 *
 * Honors PYREON_SKIP_NATIVE_VALIDATE (force skip) and PYREON_REQUIRE_NATIVE_VALIDATE
 * (fail-on-absent) identically to `validateSwift` / `validateKotlin`.
 */
/**
 * Conditional `FoundationNetworking` import for the EMIT file.
 *
 * Swift imports are per-FILE, so this belongs in the file that references
 * `URLSession` (the emit), NOT in the concatenated stub file — importing it
 * beside the stubs does nothing for the emit and leaves CI failing identically.
 * `canImport` makes it a no-op on Apple platforms.
 */
export const SWIFT_NETWORKING_SHIM =
  '#if canImport(FoundationNetworking)\nimport FoundationNetworking\n#endif\n'

/**
 * The import prelude prepended to the EMIT file. Pure + exported so the
 * per-file import contract is unit-testable without a Linux toolchain (on
 * macOS `canImport` is false, so a compile check cannot distinguish a present
 * shim from a missing one).
 */
export function _swiftInputPrelude(stripped: string, observation: string): string {
  const foundation = /^import Foundation\s*$/m.test(stripped) ? '' : 'import Foundation\n'
  return foundation + SWIFT_NETWORKING_SHIM + observation
}


function readIfPresent(p: string): string | undefined {
  try {
    return readFileSync(p, 'utf8')
  } catch {
    return undefined
  }
}

/** The answer when one of `texts` uses `@Observable` and this toolchain does not have it. */
function _missingObservation(texts: readonly string[]): ValidationResult | undefined {
  if (!texts.some(usesObservable) || isObservationAvailable()) return undefined
  if (_observationProbeFailure?.transient === true) return _observationProbeFailure
  if (process.env.PYREON_REQUIRE_NATIVE_VALIDATE === '1')
    return {
      ok: false,
      error: `[Pyreon] Observation is required for this source. Install a Swift 5.9+ toolchain with Observation and retry native validation. ${_observationProbeFailure?.error ?? ''}`,
    }

  return {
    ok: true,
    skipped: true,
    skipReason: 'Observation module unavailable on this toolchain',
  }
}

export function validateSwiftWithStubs(
  source: string,
  options?: ValidateOptions,
): ValidationResult {
  if (process.env.PYREON_SKIP_NATIVE_VALIDATE === '1') {
    return { ok: true, skipped: true, skipReason: 'PYREON_SKIP_NATIVE_VALIDATE=1' }
  }
  if (!isSwiftcAvailable()) {
    if (process.env.PYREON_REQUIRE_NATIVE_VALIDATE === '1') {
      return {
        ok: false,
        error: 'swiftc not found on PATH (PYREON_REQUIRE_NATIVE_VALIDATE=1 requested).',
      }
    }

    return { ok: true, skipped: true, skipReason: 'swiftc not on PATH' }
  }

  // Strip the stubbed-module imports so their symbols bind to the stub, and
  // guarantee `import Foundation` (real on Linux) for String/Codable/etc.
  const stripped = source.replace(SWIFT_STUBBED_IMPORTS, '')

  // URLSession is in Foundation on Apple platforms but in a SEPARATE
  // FoundationNetworking module on Linux, where plain Foundation only carries a
  // placeholder typealias to AnyObject. A `useFetch` emit calls
  // `URLSession.shared.data(from:)`, so on Linux it fails with "type
  // 'URLSession' (aka 'AnyObject') has no member 'shared'".
  //
  // This MUST be added to the EMIT file, not just the stub file: Swift imports
  // are per-FILE, so importing FoundationNetworking alongside the stubs does
  // nothing for the emit that actually references URLSession. (Putting it only
  // in the stub was the first attempt, and CI failed identically.)
  //
  // `canImport` keeps it a no-op on Apple platforms, so it is safe to add
  // unconditionally rather than sniffing the emit for `URLSession`.

  // The store/state-tree emit declares an `@Observable final class` but does NOT
  // `import Observation` (on Apple platforms it is implicit + SwiftUI re-exports
  // it; the stub build strips SwiftUI, and a non-Apple toolchain needs the
  // explicit import). Guarantee the import when the emit uses the macro. If the
  // toolchain lacks Observation, optional validation can skip; required validation
  // fails. Interrupted probes always fail and retry on the next call. macOS resolves
  // `@Observable` WITHOUT the import (implicit), so this guarantee is load-bearing
  // only on a toolchain that strips the implicit Observation (the Linux CI gate) —
  // the local bisect target is the PyreonStoreProtocol/PyreonModelProtocol stubs.
  // The stub text of a plugin can use the macro too, in a file of its own (`swiftAugmentation`).
  const augmentation = swiftAugmentation(options, stripped)
  const observationMissing = _missingObservation([stripped, augmentation])
  if (observationMissing !== undefined) return observationMissing
  const observation = observationImport(stripped)

  // A component the emit declares with the SAME name as a stubbed SwiftUI type
  // (e.g. a user component `Toggle`) SHADOWS that symbol in a real multi-module
  // build — the local module type wins for bare references. Our single-module
  // concat would instead see it as an "invalid redeclaration". Drop the stub's
  // copy of any type the emit declares so the concat behaves like real shadowing.
  const runtimeMissing = _missingSwiftRuntime(stripped, _swiftRuntimeSourcesDir())
  if (runtimeMissing !== undefined) return runtimeMissing
  const stub =
    shadowStubDeclarations(SWIFT_UI_STUBS + swiftCollectionsRuntime(), stripped) + augmentation

  // Everything above transformed the source; `stub` and `inputText` ARE the
  // bytes swiftc will see. Keying on them means every transform — import
  // stripping, the networking shim, the Observation import, stub shadowing — is
  // folded into the key for free, so editing any of that logic invalidates
  // cached verdicts without anyone remembering to bump a version.
  const inputText = _swiftInputPrelude(stripped, observation) + stripped

  return withVerdictCache(
    'swift-stubs' satisfies ValidateKind,
    swiftcVersion(),
    stub,
    inputText,
    () => compileSwiftStubs(stub, inputText),
  )
}

function compileSwiftStubs(stub: string, inputText: string): ValidationResult {
  const tempDir = mkdtempSync(join(tmpdir(), 'pyreon-native-swift-stubs-'))
  const stubsPath = join(tempDir, 'PyreonSwiftStubs.swift')
  const inputPath = join(tempDir, 'Input.swift')
  writeFileSync(stubsPath, stub, 'utf8')
  writeFileSync(inputPath, inputText, 'utf8')

  try {
    // Both files compiled as one module; the stubs satisfy SwiftUI/PyreonRuntime
    // references. -typecheck performs full name + type resolution (no codegen).
    // Keep Clang/Swift modules beside the disposable inputs. Sandboxed local
    // runs and hermetic CI workers may not be allowed to write the toolchain's
    // default user cache; typechecking must not depend on that ambient path.
    return runSwiftcTypecheck(
      ['-module-cache-path', swiftModuleCache(tempDir), '-typecheck', stubsPath, inputPath],
      'swiftc -typecheck (stubs) failed with no output',
    )
  } finally {
    try {
      rmSync(tempDir, { recursive: true, force: true })
    } catch {
      // Cleanup best-effort.
    }
  }
}

/**
 * Type-check SEVERAL emitted files as ONE Swift module, against the same stubs
 * `validateSwiftWithStubs` uses.
 *
 * Every other gate compiles one file at a time, and a per-file gate is
 * structurally blind to a cross-file collision: two schema-bearing modules
 * each declared `enum PyreonSchemaError`, each compiled cleanly on its own,
 * and together — the only way an app ever builds them — failed with
 * `invalid redeclaration`. This is the question a real Xcode target asks.
 *
 * Each file keeps its own imports and its own `private` scope (they are
 * written as separate files, not concatenated), so a file-private helper two
 * modules both declare is correctly NOT a collision.
 */
export function validateSwiftFilesWithStubs(
  sources: readonly string[],
  options?: ValidateOptions,
): ValidationResult {
  if (process.env.PYREON_SKIP_NATIVE_VALIDATE === '1') {
    return { ok: true, skipped: true, skipReason: 'PYREON_SKIP_NATIVE_VALIDATE=1' }
  }
  if (!isSwiftcAvailable()) {
    if (process.env.PYREON_REQUIRE_NATIVE_VALIDATE === '1') {
      return {
        ok: false,
        error: 'swiftc not found on PATH (PYREON_REQUIRE_NATIVE_VALIDATE=1 requested).',
      }
    }

    return { ok: true, skipped: true, skipReason: 'swiftc not on PATH' }
  }
  const stripped = sources.map((src) => src.replace(SWIFT_STUBBED_IMPORTS, ''))
  const all = stripped.join('\n')
  const augmentation = swiftAugmentation(options, all)
  const observationMissing = _missingObservation([...stripped, augmentation])
  if (observationMissing !== undefined) return observationMissing
  const runtimeMissing = _missingSwiftRuntime(all, _swiftRuntimeSourcesDir())
  if (runtimeMissing !== undefined) return runtimeMissing
  const stub =
    shadowStubDeclarations(SWIFT_UI_STUBS + swiftCollectionsRuntime(), all) + augmentation
  const inputs = stripped.map((s) => _swiftInputPrelude(s, observationImport(s)) + s)

  return withVerdictCache(
    'swift-stubs-module' satisfies ValidateKind,
    swiftcVersion(),
    stub,
    // NUL cannot occur in Swift source, so the file boundaries are unambiguous
    // in the key: moving a declaration between files changes it.
    inputs.join('\0'),
    () => compileSwiftFiles(stub, inputs),
  )
}

function compileSwiftFiles(stub: string, inputs: readonly string[]): ValidationResult {
  const tempDir = mkdtempSync(join(tmpdir(), 'pyreon-native-swift-module-'))
  const stubsPath = join(tempDir, 'PyreonSwiftStubs.swift')
  writeFileSync(stubsPath, stub, 'utf8')
  const paths = inputs.map((text, i) => {
    const p = join(tempDir, `Input${i}.swift`)
    writeFileSync(p, text, 'utf8')
    return p
  })
  try {
    return runSwiftcTypecheck(
      ['-module-cache-path', swiftModuleCache(tempDir), '-typecheck', stubsPath, ...paths],
      'swiftc -typecheck (stubs, multi-file) failed with no output',
    )
  } finally {
    try {
      rmSync(tempDir, { recursive: true, force: true })
    } catch {
      // Cleanup best-effort.
    }
  }
}

/**
 * Detect whether `kotlinc` is on PATH. Cheap probe via `kotlinc -version`.
 * Successful probes and deterministic absence are cached in-process;
 * interrupted probes retry on the next call. Only successes persist to disk.
 */
let _kotlincAvailable: boolean | undefined
let _kotlincVersion = ''

export function isKotlincAvailable(): boolean {
  if (_kotlincAvailable !== undefined) return _kotlincAvailable
  const cached = readToolProbe('kotlinc')
  if (cached?.available === true) {
    _kotlincAvailable = cached.available
    _kotlincVersion = cached.version
    return _kotlincAvailable
  }
  // `kotlinc -version` prints its version on STDERR and exits 0, and starts a
  // JVM (~1.4s warm, 10-20s cold under CI load) — hence the disk cache above:
  // with vitest isolating modules per file, this ran 123 times per suite.
  // Both streams are read: the version is a VERDICT-CACHE KEY component, and
  // reading stdout alone left it empty, so a kotlinc upgrade never invalidated
  // a single stored Kotlin verdict.
  const probe = spawnSync('kotlinc', ['-version'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    timeout: PROBE_TIMEOUT_MS,
  })
  if (probe.status === 0) {
    _kotlincVersion = `${probe.stdout ?? ''}${probe.stderr ?? ''}`.trim()
    _kotlincAvailable = true
  } else {
    // Same shape classification as a thrown execFileSync error: a spawn
    // failure (errno code), a signal or a timeout means "ask again"; a numeric
    // non-zero exit means the toolchain cannot run here.
    const shape = {
      status: probe.status,
      signal: probe.signal,
      code: (probe.error as { code?: unknown } | undefined)?.code,
    }
    _kotlincAvailable = isTransientProcessFailure(shape) ? undefined : false
    _kotlincVersion = ''
  }
  if (_kotlincAvailable === true)
    writeToolProbe('kotlinc', { available: true, version: _kotlincVersion })

  return _kotlincAvailable === true
}

/**
 * The `kotlinc` version string, for use as a cache-key component. Empty when
 * the tool is absent. Probing is what populates it, so probe first.
 */
function kotlincVersion(): string {
  if (_kotlincAvailable === undefined) isKotlincAvailable()
  return _kotlincVersion
}

/** The kotlinc version string, for the run-wide daemon's artefact keys (see kotlin-daemon.ts). */
export function kotlincVersionForDaemon(): string {
  return kotlincVersion()
}

/** For testing: reset the cached detection result. */
export function _resetKotlincCache(): void {
  _kotlincAvailable = undefined
  _kotlincVersion = ''
}

/**
 * Validate Kotlin source via `kotlinc` (full semantic analysis) against
 * the bundled Compose stubs (see kotlin-stubs.ts). Returns the same
 * structured result shape as `validateSwift`. Honors the same env vars.
 *
 * Unlike `swiftc -parse`, kotlinc has no parse-only flag — it always
 * performs name + type resolution. To validate without depending on
 * the real Jetpack Compose libraries (which would require Gradle +
 * Android SDK + minutes of bootstrap), we compile alongside a tiny
 * stubs file that mocks the API surface our emitter uses. A real
 * production deploy compiles against actual Compose, not against
 * these stubs.
 */
export function validateKotlin(source: string, options?: ValidateOptions): ValidationResult {
  // kotlinc prints its version on STDERR, so the captured version is '' even
  // when the tool is present; the presence check has to be explicit.
  if (process.env.PYREON_SKIP_NATIVE_VALIDATE === '1' || !isKotlincAvailable()) {
    return validateKotlinUncached(source, options)
  }

  return withVerdictCache(
    'kotlin' satisfies ValidateKind,
    kotlincVersion(),
    KOTLIN_COMPOSE_STUBS + kotlinAugmentation(options, source),
    source,
    () => validateKotlinUncached(source, options),
  )
}

function validateKotlinUncached(
  source: string,
  options: ValidateOptions | undefined,
): ValidationResult {
  if (process.env.PYREON_SKIP_NATIVE_VALIDATE === '1') {
    return { ok: true, skipped: true, skipReason: 'PYREON_SKIP_NATIVE_VALIDATE=1' }
  }
  if (!isKotlincAvailable()) {
    if (process.env.PYREON_REQUIRE_NATIVE_VALIDATE === '1') {
      return {
        ok: false,
        error: 'kotlinc not found on PATH (PYREON_REQUIRE_NATIVE_VALIDATE=1 requested).',
      }
    }

    return { ok: true, skipped: true, skipReason: 'kotlinc not on PATH' }
  }

  // The warm path: one compiler JVM per process, the stubs pre-compiled to a
  // jar, ~80ms per check instead of a ~4-6s cold `kotlinc` (see
  // kotlin-daemon.ts). Null means the daemon cannot run here (or died on
  // this request), and the per-check `kotlinc` below answers instead — the
  // verdict is the same either way; only the cost differs.
  const augmentation = kotlinAugmentation(options, source)
  const warm = compileKotlinViaDaemon(
    source,
    KOTLIN_COMPOSE_STUBS,
    augmentation,
    kotlincVersion(),
    COMPILE_TIMEOUT_MS,
  )
  if (warm) {
    return warm.code === 0
      ? { ok: true }
      : { ok: false, error: warm.output.trim() || 'kotlinc failed with no output' }
  }

  return compileKotlinCli([['Input.kt', source]], augmentation, 'pyreon-native-validate-kotlin-', 'kotlinc failed with no output')
}

/**
 * Compile SEVERAL emitted files together with `kotlinc`, against the same
 * stubs `validateKotlin` uses — the Kotlin twin of
 * `validateSwiftFilesWithStubs`. Files emitted into one Gradle source set
 * share a package, so two that each declare the same top-level class are a
 * `Redeclaration` no per-file compile can see. Written as separate files, so
 * a `private` top-level helper stays file-scoped exactly as in a real build.
 */
export function validateKotlinFiles(
  sources: readonly string[],
  options?: ValidateOptions,
): ValidationResult {
  if (process.env.PYREON_SKIP_NATIVE_VALIDATE === '1') {
    return { ok: true, skipped: true, skipReason: 'PYREON_SKIP_NATIVE_VALIDATE=1' }
  }
  if (!isKotlincAvailable()) {
    if (process.env.PYREON_REQUIRE_NATIVE_VALIDATE === '1') {
      return {
        ok: false,
        error: 'kotlinc not found on PATH (PYREON_REQUIRE_NATIVE_VALIDATE=1 requested).',
      }
    }

    return { ok: true, skipped: true, skipReason: 'kotlinc not on PATH' }
  }
  const augmentation = kotlinAugmentation(options, sources.join('\n'))
  const stubs = KOTLIN_COMPOSE_STUBS + augmentation

  return withVerdictCache(
    'kotlin-module' satisfies ValidateKind,
    kotlincVersion(),
    stubs,
    sources.join('\0'),
    () => {
      // The warm path first, as in `validateKotlinUncached`: same verdict, no
      // cold JVM. Null means the daemon cannot answer and `kotlinc` does.
      const warm = compileKotlinFilesViaDaemon(
        sources,
        KOTLIN_COMPOSE_STUBS,
        augmentation,
        kotlincVersion(),
        COMPILE_TIMEOUT_MS,
      )
      if (warm) {
        return warm.code === 0
          ? { ok: true }
          : { ok: false, error: warm.output.trim() || 'kotlinc (multi-file) failed with no output' }
      }

      return compileKotlinCli(
        sources.map((text, i) => [`Input${i}.kt`, text] as const),
        augmentation,
        'pyreon-native-kotlin-module-',
        'kotlinc (multi-file) failed with no output',
      )
    },
  )
}

/**
 * One `kotlinc` for a check: the inputs (and any per-input stub augmentation,
 * as source beside them) against the stubs JAR — the same jar the daemon
 * compiles against, so both paths give one verdict (see
 * `kotlinStubsJarViaCli`). When there is no jar the stubs are compiled as
 * source beside the inputs, as before, and kotlinc reports a stub error.
 */
function compileKotlinCli(
  inputs: ReadonlyArray<readonly [name: string, text: string]>,
  augmentation: string,
  prefix: string,
  fallback: string,
): ValidationResult {
  const tempDir = mkdtempSync(join(tmpdir(), prefix))
  const files = inputs.map(([name, text]) => {
    const p = join(tempDir, name)
    writeFileSync(p, text, 'utf8')
    return p
  })
  const jar = kotlinStubsJarViaCli(KOTLIN_COMPOSE_STUBS, kotlincVersion(), COMPILE_TIMEOUT_MS)
  const args = ['-nowarn', '-d', join(tempDir, 'out')]
  if (jar) {
    if (augmentation) {
      const aug = join(tempDir, 'PyreonStubsAugmentation.kt')
      writeFileSync(aug, augmentation, 'utf8')
      files.unshift(aug)
    }
    args.push('-cp', jar)
  } else {
    const stubsPath = join(tempDir, 'PyreonStubs.kt')
    writeFileSync(stubsPath, KOTLIN_COMPOSE_STUBS + augmentation, 'utf8')
    files.unshift(stubsPath)
  }
  try {
    // -nowarn drops style/dep warnings (the emit may use idioms kotlinc
    // considers improvable but is still valid); -d output is discarded.
    execFileSync('kotlinc', [...args, ...files], {
      stdio: 'pipe',
      encoding: 'utf8',
      timeout: COMPILE_TIMEOUT_MS,
    })

    return { ok: true }
  } catch (err) {
    return processFailure(err, fallback)
  } finally {
    try {
      rmSync(tempDir, { recursive: true, force: true })
    } catch {
      // Cleanup best-effort.
    }
  }
}
