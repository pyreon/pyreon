// check-native-cosource — verify CO-LOCATED native runtime sources.
//
// The co-location architecture ships each cross-platform package's native
// runtime beside its `src/`: `@pyreon/<pkg>/native/{swift,kotlin}/` (declared
// via the package.json `pyreon.native` field), aggregated into a native app
// build by `pyreon-native wire`. That means the native code is NO LONGER under
// `@pyreon/native-runtime-*`'s own `src/`, so the runtime packages' own
// `swift test` / `verify-kotlin --service` chains don't cover it — this gate
// does, so a co-located `.swift`/`.kt` can't rot silently.
//
// For each package with a `pyreon.native` field (EXCEPT the base
// `@pyreon/native-*` runtime/router packages, which self-verify via their own
// build/test):
//   - Kotlin: `verify-kotlin.ts --source=<file> --test=<file> --service=<Name>`
//     — reuses the runtime-kotlin stub harness (the `--service` selects the
//     stub bundle by the file's basename); typechecks + smoke-runs.
//   - Swift: `swiftc -typecheck` the source; if a `native/tests/*.swift`
//     exists, compile source+test and run it.
//
// Skips gracefully when a toolchain is absent (CI Linux has kotlinc but no
// SwiftUI SDK). An EMPTY scan is a SKIP + warning, never a silent clean pass.

import { execSync, spawnSync } from 'node:child_process'
import {
  readVerdict,
  verdictKey,
  writeVerdict,
} from '../packages/native/runtime-kotlin/scripts/verdict-cache'
import {
  kotlinOutcomeLabel,
  smokeSkipped,
} from '../packages/native/runtime-kotlin/scripts/smoke-marker'
import {
  existsSync,
  mkdtempSync,
  rmSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { resolveJava } from '../packages/native/runtime-kotlin/scripts/java-runtime'
import { spawnSwiftToolSync } from '../packages/native/compiler/src/swift-tool'
import { runSwiftSmoke } from './swift-cosource-smoke'
import { isCompanionRef, resolveCompanion, type CompanionContext, type CompanionPackage } from './native-companions'

const ROOT = resolve(import.meta.dirname, '..')

interface CoSourcePkg {
  name: string
  dir: string
  swiftDir?: string
  kotlinDir?: string
  testsDir?: string
  // Explicit per-service file GROUPS for a package whose Kotlin runtime is
  // SEVERAL independent services needing mutually-exclusive stubs (storage =
  // one Storage/SecureStorage/Backends common group; hooks = ~21). Each group
  // KEY is the `--service` stub bundle; the value lists the group's `.kt` files
  // (relative to native/kotlin/com/pyreon/runtime). `*Android.kt` files that
  // need the real Android SDK are omitted here — the device gate verifies them.
  // Omitted → whole-dir mode.
  kotlinServices?: Record<string, string[]>
  // Files DELIBERATELY outside the stub harness because they import the real
  // Android SDK (android.webkit, android.hardware, ...) — the device gate
  // verifies those. Declared rather than inferred: an implicit omission and a
  // forgotten one look identical, which is how PyreonWebView.kt went
  // unverified without anyone choosing that.
  kotlinSdkOnly?: string[]
  // Use-gated Kotlin dirs (`pyreon.native.kotlinOptIn`, package-relative). Their
  // files are declared in kotlinServices / kotlinSdkOnly by their PACKAGE-relative
  // path (`native/kotlin-webview/com/pyreon/runtime/X.kt`), and the completeness
  // check covers them too: `wire` compiles them into every app that uses the
  // capability, so a file here verified by nothing is the same hole as one in
  // `native/kotlin`.
  kotlinOptInDirs?: string[]
  // Use-gated Swift dirs (`pyreon.native.swiftOptIn`, absolute). `wire` compiles each into every app that uses the
  // capability, so they are verified with the package's always-wired Swift, exactly as the Kotlin opt-ins are.
  swiftOptInDirs?: string[]
  // Files from the base runtime or another package that the Swift sources
  // compile AGAINST (`@base/PyreonHttp.swift`, `@pyreon/storage/PyreonSecureStorage.swift`)
  // — see native-companions.ts.
  swiftCompileWith?: string[]
  dependencies: string[]
}

function has(cmd: string): boolean {
  try {
    execSync(`command -v ${cmd}`, { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

/** All `.kt`/`.swift` files under a dir, recursively. */
function filesUnder(dir: string, ext: string): string[] {
  const out: string[] = []
  const walk = (d: string): void => {
    for (const e of readdirSync(d)) {
      const p = join(d, e)
      if (statSync(p).isDirectory()) walk(p)
      else if (p.endsWith(ext)) out.push(p)
    }
  }
  if (existsSync(dir)) walk(dir)

  return out
}

/** Scan `packages/<cat>/<pkg>/package.json` for a `pyreon.native` field. */
function scanCoSourcePackages(): CoSourcePkg[] {
  const found: CoSourcePkg[] = []
  const pkgRoot = join(ROOT, 'packages')
  for (const cat of readdirSync(pkgRoot)) {
    const catDir = join(pkgRoot, cat)
    if (!statSync(catDir).isDirectory()) continue
    for (const pkg of readdirSync(catDir)) {
      const dir = join(catDir, pkg)
      const manifestPath = join(dir, 'package.json')
      if (!existsSync(manifestPath)) continue
      let manifest: {
        name?: string
        pyreon?: {
          native?: {
            swift?: string
            kotlin?: string
            kotlinServices?: Record<string, string[]>
            kotlinSdkOnly?: string[]
            kotlinOptIn?: { dir: string }[]
            swiftOptIn?: { dir: string }[]
            swiftCompileWith?: string[]
          }
        }
        dependencies?: Record<string, string>
      }
      try {
        manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
      } catch {
        continue
      }
      const native = manifest.pyreon?.native
      if (!native) continue
      // The base runtime/router packages self-verify (swift build / the
      // verify-kotlin --service chain); this gate is for FEATURE co-location.
      if ((manifest.name ?? '').startsWith('@pyreon/native-')) continue
      const swiftDir = native.swift ? join(dir, native.swift) : undefined
      const kotlinDir = native.kotlin ? join(dir, native.kotlin) : undefined
      const testsDir = join(dir, 'native', 'tests')
      found.push({
        name: manifest.name ?? pkg,
        dir,
        ...(swiftDir && existsSync(swiftDir) ? { swiftDir } : {}),
        ...(kotlinDir && existsSync(kotlinDir) ? { kotlinDir } : {}),
        ...(existsSync(testsDir) ? { testsDir } : {}),
        ...(native.kotlinServices ? { kotlinServices: native.kotlinServices } : {}),
        ...(native.kotlinSdkOnly ? { kotlinSdkOnly: native.kotlinSdkOnly } : {}),
        ...(native.kotlinOptIn ? { kotlinOptInDirs: native.kotlinOptIn.map((o) => o.dir) } : {}),
        ...(native.swiftOptIn ? { swiftOptInDirs: native.swiftOptIn.map((o) => join(dir, o.dir)) } : {}),
        ...(native.swiftCompileWith ? { swiftCompileWith: native.swiftCompileWith } : {}),
        dependencies: Object.keys(manifest.dependencies ?? {}),
      })
    }
  }

  return found
}

/** A kotlinServices / kotlinSdkOnly entry naming a file of a use-gated dir by its package-relative path. */
function isOptInRef(ref: string): boolean {
  return ref.startsWith('native/')
}

/** `PyreonToast.kt` → `PyreonToast` (the verify-kotlin --service stub key). */
function serviceName(file: string): string {
  return file.replace(/^.*\//, '').replace(/\.(kt|swift)$/, '')
}

// ── The base runtime as a module ─────────────────────────────────────────
// In an iOS app the base runtime is its own SwiftPM module, `PyreonRuntime`, and the co-located sources compile into
// the app target, which links it. A co-located file can therefore use base types through `import PyreonRuntime` —
// and only through it, and only their `public` surface. Compiling base files ALONGSIDE the package's would accept
// code a real build rejects (an `internal` member, a missing import), so the gate builds the module once, as SwiftPM
// does, and hands its search and link paths to every package that imports it.
const IMPORT_BASE = /^import PyreonRuntime$/m
const BASE_RUNTIME_DIR = join(ROOT, 'packages', 'native', 'runtime-swift', 'Sources', 'PyreonRuntime')
const baseRuntimeFiles = (): string[] => filesUnder(BASE_RUNTIME_DIR, '.swift').sort()
let baseModule: { ok: true; args: string[] } | { ok: false; error: string } | undefined
let baseModuleDir: string | undefined

function baseRuntimeModule(): { ok: true; args: string[] } | { ok: false; error: string } {
  if (baseModule !== undefined) return baseModule
  baseModuleDir = mkdtempSync(join(tmpdir(), 'pyreon-base-module-'))
  const r = spawnSwiftToolSync(
    'swiftc',
    [
      '-parse-as-library',
      '-emit-library',
      '-static',
      '-emit-module',
      '-module-name',
      'PyreonRuntime',
      '-emit-module-path',
      join(baseModuleDir, 'PyreonRuntime.swiftmodule'),
      '-o',
      join(baseModuleDir, 'libPyreonRuntime.a'),
      ...baseRuntimeFiles(),
    ],
    { encoding: 'utf8', cwd: baseModuleDir },
  )
  baseModule =
    r.status === 0
      ? { ok: true, args: ['-I', baseModuleDir, '-L', baseModuleDir, '-lPyreonRuntime'] }
      : { ok: false, error: `${r.stderr ?? ''}${r.error?.message ?? ''}` }

  return baseModule
}

process.on('exit', () => {
  if (baseModuleDir !== undefined) rmSync(baseModuleDir, { recursive: true, force: true })
})

let failures = 0
const pkgs = scanCoSourcePackages()

const companionPackages = new Map<string, CompanionPackage>(
  pkgs.map((p) => [
    p.name,
    {
      name: p.name,
      ...(p.swiftDir ? { swiftDir: p.swiftDir } : {}),
      ...(p.kotlinDir ? { kotlinDir: p.kotlinDir } : {}),
    },
  ]),
)

const companionCtx = (pkg: CoSourcePkg): CompanionContext => ({
  root: ROOT,
  owner: { name: pkg.name, dependencies: pkg.dependencies },
  packages: companionPackages,
})

if (pkgs.length === 0) {
  console.warn('[check-native-cosource] no co-located native packages found (pyreon.native) — SKIP')
  process.exit(0)
}

const kotlinc = has('kotlinc')
const swiftc = has('swiftc')

// On Linux CI `swiftc` EXISTS but the Apple SDK frameworks the co-located
// runtimes import (SwiftUI, Observation) do NOT — a co-located `import SwiftUI`
// file fails to compile there. Swift is verified on a real SDK by the macOS
// "Validate emitted Swift (real-SDK typecheck)" job + the device gate; here we
// only run the Swift half when the full SDK is present (macOS). Probe once.
const swiftFullSdk =
  swiftc &&
  (() => {
    try {
      // Secure temp dir (mkdtemp → unique, 0700, random suffix) rather than a
      // predictable `join(tmpdir(), 'fixed-name')` — the latter is a symlink/race
      // vector (js/insecure-temporary-file).
      const probeDir = mkdtempSync(join(tmpdir(), 'pyreon-swift-probe-'))
      const probe = join(probeDir, 'probe.swift')
      writeFileSync(probe, 'import SwiftUI\nimport Observation\n')
      // `-typecheck`, NOT `-parse`: parse is syntax-only and accepts `import
      // SwiftUI` even when the module is absent (Linux). Typecheck RESOLVES the
      // import, so it fails on Linux and succeeds only with the real SDK (macOS).
      try {
        return spawnSwiftToolSync('swiftc', ['-typecheck', probe], { encoding: 'utf8' }).status === 0
      } finally {
        rmSync(probeDir, { recursive: true, force: true })
      }
    } catch {
      return false
    }
  })()

console.log(
  `[check-native-cosource] ${pkgs.length} co-located package(s); kotlinc=${kotlinc} swiftc=${swiftc} swiftFullSdk=${swiftFullSdk}`,
)

const verifyKotlin = join(
  ROOT,
  'packages',
  'native',
  'runtime-kotlin',
  'scripts',
  'verify-kotlin.ts',
)

// ── Verdict cache ─────────────────────────────────────────────────────────
// A co-source verification is a pure function of (compiler version, the
// harness whose bytes carry the stubs, the exact source + test bytes, the
// mode) — the same contract verify-all.ts and validate-cache.ts document. This
// script used to spawn every compile fresh: 307 s on the Linux lane (Kotlin)
// and 206 s on macOS (Swift) per native PR, both re-deriving verdicts nothing
// had changed. Only OK verdicts are stored (a failure re-runs so its output
// is printed); a missing toolchain never reaches the cache. Honors
// PYREON_VALIDATE_CACHE_DIR / PYREON_VALIDATE_NO_CACHE like its siblings.
const readOr = (f: string): string => {
  try {
    return readFileSync(f, 'utf8')
  } catch {
    return ''
  }
}

const bytesOf = (files: readonly string[]): string =>
  files.map((f) => `${f.slice(ROOT.length)}\0${readOr(f)}`).join('\0')

const toolVersion = (bin: string, flag: string): string => {
  const p = bin === 'swiftc' ? spawnSwiftToolSync(bin, [flag], { encoding: 'utf8' }) : spawnSync(bin, [flag], { encoding: 'utf8' })
  if (p.status !== 0) {
    console.error(`[check-native-cosource] ${bin} ${flag} failed:\n${p.stderr ?? ''}${p.error?.message ?? ''}`)
    process.exit(1)
  }

  return `${p.stdout ?? ''}${p.stderr ?? ''}`.trim() || 'unknown'
}

const kotlincVersion = kotlinc ? toolVersion('kotlinc', '-version') : ''

/**
 * Can the Kotlin SMOKE actually run here?
 *
 * `verify-kotlin` builds a JAR and runs its `main()` through `java`. With no
 * JDK it degrades to typecheck-only, warns on stdout, and exits 0 — and this
 * script discards a successful child's stdout, so the warning was invisible and
 * the line below reported "(compiled + ran test)" purely because a `*Test.kt`
 * FILE existed. Every Kotlin behaviour assertion in the repo was then
 * typecheck-only on any machine without a JDK, while the log said otherwise.
 * (The @pyreon/flow port shipped a real selectAll/deleteSelected divergence
 * exactly this way.)
 *
 * macOS ships a `/usr/bin/java` stub that satisfies `command -v` and then fails
 * with an install prompt, so the probe has to EXECUTE it, not just find it.
 */
// Never a bare `java`: on a Mac whose JDK is Homebrew's keg-only openjdk, `java` on PATH is the stub while kotlinc
// runs fine (`resolveJava` asks kotlinc which JVM it uses).
const javaPath = resolveJava()
const javaProbe = javaPath === null ? undefined : spawnSync(javaPath, ['-version'], { encoding: 'utf8' })
const javaRuns = javaProbe?.status === 0
// kotlinc may use JAVA_HOME; the PATH java that executes the smoke is a
// separate runtime and its version must also determine the verdict key.
const javaVersion = javaRuns ? `${javaProbe?.stdout ?? ''}\0${javaProbe?.stderr ?? ''}` : ''

/** A skipped smoke is a broken runner under the same flag the toolchains use. */
const requireNativeValidate = process.env.PYREON_REQUIRE_NATIVE_VALIDATE === '1'

const swiftcVersion = swiftc ? toolVersion('swiftc', '--version') : ''
// Runner semantics also determine whether an exit-0 child actually ran its
// smoke. Invalidate older records that could mislabel a child skip as a run.
const kotlinHarness = [readOr(verifyKotlin), readOr(join(ROOT, 'scripts/check-native-cosource.ts'))].join('\0')
const kotlinSmokeHarness = `${kotlinHarness}\0java\0${javaVersion}`
const swiftHarness = readOr(join(ROOT, 'scripts', 'swift-cosource-smoke.ts'))
let cacheHits = 0

/** Run `compute` unless an OK verdict for exactly these inputs is cached; store an OK result. */
function cachedKotlin(
  key: string,
  label: string,
  hasTest: boolean,
  compute: () => boolean | 'skipped',
): boolean {
  // Environment requirements precede cache acceptance. A non-strict run can
  // cache a typecheck-only verdict with smokeRuns=false; the same broken JDK
  // environment must not turn that weaker verdict into a strict success.
  if (hasTest && !javaRuns && requireNativeValidate) {
    console.error(
      `  ✗ ${label}: the behaviour test cannot run — no working JDK on PATH, and PYREON_REQUIRE_NATIVE_VALIDATE=1.`,
    )

    return false
  }
  if (readVerdict(key)?.ok === true) {
    cacheHits++
    console.log(
      `  ✓ ${label} (cached verdict)` +
        (hasTest && !javaRuns ? ' ⚠ typecheck-only — smoke SKIPPED, no JDK' : ''),
    )

    return true
  }
  const outcome = compute()
  const ok = outcome !== false
  // A child can lose Java after our probe; its skip must not populate the
  // stronger smokeRuns=true key. Known compile-only results remain reusable.
  if (ok && (outcome !== 'skipped' || !javaRuns)) writeVerdict(key, { ok: true })

  return ok
}

for (const pkg of pkgs) {
  // --- Kotlin ---
  // A package whose Kotlin is all use-gated (`@pyreon/primitives`) has no always-wired dir and is verified all the same.
  if (pkg.kotlinDir || (pkg.kotlinOptInDirs?.length ?? 0) > 0) {
    if (!kotlinc) {
      if (requireNativeValidate) {
        failures++
        console.error(`  ✗ ${pkg.name} [kotlin]: kotlinc absent, and PYREON_REQUIRE_NATIVE_VALIDATE=1.`)
      } else {
        console.log(`  ${pkg.name} [kotlin]: kotlinc absent — skipped`)
      }
    } else if (pkg.kotlinServices) {
      // PER-SERVICE-GROUP: a package whose Kotlin runtime is SEVERAL independent
      // services, each needing a DIFFERENT stub bundle (two `package
      // android.content` stubs can't concatenate — they redeclare `Context`).
      // Compile each declared group's files together with its own `--service`;
      // `--files` SUPPRESSES the monolith companion append. Every group `.kt`
      // whose `<Basename>Test.kt` exists RUNS its smoke test (each test re-uses
      // the same compiled group); a group with no tests typecheck-only's.
      // A group file may reference a framework-BASE runtime that STAYS in the
      // monolith (a shared persistence/codec primitive like
      // PyreonStorageBackends or PyreonJson) via a `@base/<File>.kt` prefix —
      // the co-located runtime compiles against it but does not own it.
      // `@base/<File>` (a base runtime file) and `@pyreon/<pkg>/<File>` (a declared
      // dependency's co-located file) compile with the group without being owned by
      // it — see native-companions.ts.
      const companionErrors: string[] = []
      const resolveGroupFile = (f: string): string => {
        // A file of a use-gated dir, named by its package-relative path.
        if (isOptInRef(f)) return join(pkg.dir, f)
        if (!isCompanionRef(f)) return join(pkg.kotlinDir ?? join(pkg.dir, 'native', 'kotlin'), 'com', 'pyreon', 'runtime', f)
        const r = resolveCompanion(f, 'kotlin', companionCtx(pkg))
        if (r.ok) return r.path
        companionErrors.push(r.error)

        return f
      }
      const ktTests = pkg.testsDir ? filesUnder(pkg.testsDir, '.kt') : []

      // COMPLETENESS, the direction this gate was missing. It already fails on
      // a DECLARED file that does not exist; without the mirror, a file that
      // exists but is declared NOWHERE is silently never verified — and a
      // hand-maintained list beside a real directory drifts by construction.
      // Every `.kt` must be in a group or in kotlinSdkOnly; neither is a pass.
      const runtimeDir = pkg.kotlinDir === undefined ? undefined : join(pkg.kotlinDir, 'com', 'pyreon', 'runtime')
      const declared = new Set(
        Object.values(pkg.kotlinServices)
          .flat()
          .filter((f) => !isCompanionRef(f)),
      )
      for (const f of pkg.kotlinSdkOnly ?? []) declared.add(f)
      const unlisted = [
        ...(runtimeDir === undefined ? [] : filesUnder(runtimeDir, '.kt').map((f) => f.slice(runtimeDir.length + 1))),
        ...(pkg.kotlinOptInDirs ?? []).flatMap((d) =>
          existsSync(join(pkg.dir, d)) ? filesUnder(join(pkg.dir, d), '.kt').map((f) => f.slice(pkg.dir.length + 1)) : [],
        ),
      ]
        .filter((f) => !declared.has(f))
        .sort()
      if (unlisted.length > 0) {
        failures++
        console.error(
          `  ✗ ${pkg.name} [kotlin]: ${unlisted.length} runtime file(s) are in no service group and not declared SDK-only, so nothing verifies them:\n    ${unlisted.join('\n    ')}\n` +
            `    fix: add each to pyreon.native.kotlinServices (stub-verifiable) or pyreon.native.kotlinSdkOnly (imports the real Android SDK; the device gate covers it).`,
        )
      }

      for (const [svc, files] of Object.entries(pkg.kotlinServices)) {
        companionErrors.length = 0
        const abs = files.map(resolveGroupFile)
        if (companionErrors.length > 0) {
          failures++
          console.error(`  ✗ ${pkg.name} [kotlin ${svc}]:\n    ${companionErrors.join('\n    ')}`)
          continue
        }
        const missing = abs.filter((f) => !existsSync(f))
        if (missing.length > 0) {
          failures++
          console.error(
            `  ✗ ${pkg.name} [kotlin ${svc}]: declared file(s) not found:\n    ${missing.join('\n    ')}`,
          )
          continue
        }
        // Tests whose base (minus "Test") matches a group file's base.
        const groupBases = new Set(files.filter((f) => !isCompanionRef(f)).map((f) => f.replace(/^.*\//, '').replace(/\.kt$/, '')))
        const tests = ktTests.filter((t) => {
          const base = t.replace(/^.*\//, '').replace(/Test\.kt$/, '')
          return t.endsWith('Test.kt') && groupBases.has(base)
        })
        const runs =
          tests.length > 0
            ? tests.map((t) => ({ label: t.replace(/^.*\//, ''), extra: [`--test=${t}`] }))
            : [{ label: 'typecheck-only', extra: ['--typecheck-only'] }]
        for (const run of runs) {
          const args = [verifyKotlin, `--files=${abs.join(',')}`, `--service=${svc}`, ...run.extra]
          const typecheckOnly = run.extra.includes('--typecheck-only')
          const testFile = run.extra.find((e) => e.startsWith('--test='))?.slice('--test='.length)
          const key = verdictKey({
            compilerVersion: kotlincVersion,
            harness: typecheckOnly ? kotlinHarness : kotlinSmokeHarness,
            source: bytesOf(abs),
            test: testFile ? bytesOf([testFile]) : '',
            typecheckOnly,
            // A typecheck-only outcome must never be REPLAYED as a behaviour
            // pass: without this the same key covers both, so one JDK-less run
            // caches an "ok" that every later run (JDK or not) reuses.
            smokeRuns: typecheckOnly ? false : javaRuns,
          })
          const ok = cachedKotlin(key, `${pkg.name} [kotlin ${svc} · ${run.label}]`, !typecheckOnly, () => {
            const r = spawnSync('bun', args, { encoding: 'utf8' })
            if (r.status !== 0) {
              console.error(
                `  ✗ ${pkg.name} [kotlin ${svc} · ${run.label}]:\n${r.stdout}\n${r.stderr}`,
              )

              return false
            }
            const skipped = !typecheckOnly && smokeSkipped(r.stdout ?? '')
            if (skipped && requireNativeValidate) {
              console.error(
                `  ✗ ${pkg.name} [kotlin ${svc} · ${run.label}]: the behaviour test only TYPECHECKED — no JDK on PATH, and PYREON_REQUIRE_NATIVE_VALIDATE=1.\n${r.stdout}`,
              )

              return false
            }
            console.log(
              `  ✓ ${pkg.name} [kotlin ${svc} · ${run.label}] (${files.length} file(s))` +
                (skipped ? ' ⚠ typecheck-only — smoke SKIPPED, no JDK' : ''),
            )

            return skipped ? 'skipped' : true
          })
          if (!ok) failures++
        }
      }
    } else if (!pkg.kotlinDir) {
      // Use-gated dirs are verified per group, through `--files`; there is no single dir to hand whole-dir mode.
      failures++
      console.error(`  ✗ ${pkg.name} [kotlin]: its Kotlin is all use-gated (kotlinOptIn) but it declares no kotlinServices groups to verify it with.`)
    } else {
      // WHOLE-DIR: a single-concept runtime (or interdependent files sharing ONE
      // stub bundle — PyreonForm + PyreonFieldArray). `--service` (from the
      // primary runtime's basename) selects the stub bundle.
      const ktFiles = filesUnder(pkg.kotlinDir, '.kt')
      const svc = serviceName(ktFiles[0] ?? `${pkg.name}.kt`)
      // EVERY behaviour test runs. This used to take the first `*Test.kt` only, so a package with two (form:
      // PyreonFieldArrayTest + PyreonFormTest) silently never ran the second — a green gate over a test that was
      // never executed. Each test compiles with the whole dir, which is what whole-dir mode means.
      const tests = pkg.testsDir ? filesUnder(pkg.testsDir, '.kt').filter((f) => f.endsWith('Test.kt')) : []
      const runs: (string | undefined)[] = tests.length > 0 ? tests : [undefined]
      for (const test of runs) {
        const args = [verifyKotlin, `--source-dir=${pkg.kotlinDir}`, `--service=${svc}`]
        if (test) args.push(`--test=${test}`)
        else args.push('--typecheck-only')
        const key = verdictKey({
          compilerVersion: kotlincVersion,
          harness: test ? kotlinSmokeHarness : kotlinHarness,
          source: bytesOf(ktFiles),
          test: test ? bytesOf([test]) : '',
          typecheckOnly: !test,
          // See the sibling branch: a typecheck-only outcome and a real
          // behaviour pass must not share a cache key.
          smokeRuns: test ? javaRuns : false,
        })
        const label = test ? `${pkg.name} [kotlin · ${test.replace(/^.*\//, '')}]` : `${pkg.name} [kotlin]`
        const ok = cachedKotlin(key, label, Boolean(test), () => {
          const r = spawnSync('bun', args, { encoding: 'utf8' })
          if (r.status !== 0) {
            console.error(`  ✗ ${label}:\n${r.stdout}\n${r.stderr}`)
            return false
          }
          const skipped = Boolean(test) && smokeSkipped(r.stdout ?? '')
          if (skipped && requireNativeValidate) {
            console.error(
              `  ✗ ${label}: the behaviour test only TYPECHECKED — no JDK on PATH, and PYREON_REQUIRE_NATIVE_VALIDATE=1.\n${r.stdout}`,
            )

            return false
          }
          // Report what HAPPENED, not what the file layout implies. The old line
          // said "compiled + ran test" whenever a `*Test.kt` existed, whether or
          // not a JVM was there to run it.
          console.log(`  ✓ ${label}` + kotlinOutcomeLabel({ hasTest: Boolean(test), smokeSkipped: skipped }))

          return skipped ? 'skipped' : true
        })
        if (!ok) failures++
      }
    }
  }

  // --- Swift ---
  if (pkg.swiftDir || (pkg.swiftOptInDirs?.length ?? 0) > 0) {
    if (!swiftFullSdk) {
      console.log(
        `  ${pkg.name} [swift]: SKIPPED — full Swift SDK (SwiftUI/Observation) absent here; the macOS \`validate-swift-typecheck\` job runs this script with the real SDK`,
      )
    } else {
      const ownFiles = [pkg.swiftDir, ...(pkg.swiftOptInDirs ?? [])].flatMap((d) => (d === undefined ? [] : filesUnder(d, '.swift')))
      const companions = (pkg.swiftCompileWith ?? []).map((ref) => resolveCompanion(ref, 'swift', companionCtx(pkg)))
      const companionErrors = companions.flatMap((r) => (r.ok ? [] : [r.error]))
      const companionFiles = companions.flatMap((r) => (r.ok ? [r.path] : []))
      for (const f of companionFiles) if (!existsSync(f)) companionErrors.push(`${f}: not found`)
      if (companionErrors.length > 0) {
        failures++
        console.error(`  ✗ ${pkg.name} [swift]:\n    ${companionErrors.join('\n    ')}`)
        continue
      }
      // The package's own files plus what an app build compiles them with.
      const srcFiles = [...ownFiles, ...companionFiles]
      const testFiles = pkg.testsDir ? filesUnder(pkg.testsDir, '.swift') : []
      // A file that `import PyreonRuntime` sees the base runtime the way the app target does: as a separate,
      // already-built module (its `public` surface only).
      const importsBase = [...srcFiles, ...testFiles].some((f) => IMPORT_BASE.test(readOr(f)))
      // Typecheck the source alone; if a test exists, compile source+test and RUN it.
      const swiftKey = verdictKey({
        kind: 'swift-cosource',
        compilerVersion: swiftcVersion,
        harness: swiftHarness,
        source: bytesOf(importsBase ? [...srcFiles, ...baseRuntimeFiles()] : srcFiles),
        test: bytesOf(testFiles),
        typecheckOnly: testFiles.length === 0,
      })
      const base = importsBase && readVerdict(swiftKey)?.ok !== true ? baseRuntimeModule() : undefined
      if (base !== undefined && !base.ok) {
        failures++
        console.error(`  ✗ ${pkg.name} [swift]: the base runtime module (PyreonRuntime) does not build:\n${base.error}`)
        continue
      }
      const moduleArgs = base?.ok === true ? base.args : []
      if (readVerdict(swiftKey)?.ok === true) {
        cacheHits++
        console.log(`  ✓ ${pkg.name} [swift] (cached verdict)`)
      } else if (testFiles.length > 0) {
        const result = runSwiftSmoke(srcFiles, testFiles, undefined, moduleArgs)
        if (result.status !== 0) {
          failures++
          console.error(
            `  ✗ ${pkg.name} [swift] ${result.phase}:\n${result.stdout ?? ''}\n${result.stderr ?? ''}${result.error?.message ?? ''}`,
          )
        } else {
          console.log(`  ✓ ${pkg.name} [swift] (compiled + ran tests)`)
          writeVerdict(swiftKey, { ok: true })
        }
      } else {
        const r = spawnSwiftToolSync('swiftc', ['-typecheck', ...moduleArgs, ...srcFiles], { encoding: 'utf8' })
        if (r.status !== 0) {
          failures++
          console.error(`  ✗ ${pkg.name} [swift] typecheck:\n${r.stderr}`)
        } else {
          console.log(`  ✓ ${pkg.name} [swift] (typecheck)`)
          writeVerdict(swiftKey, { ok: true })
        }
      }
    }
  }
}

if (failures > 0) {
  console.error(`[check-native-cosource] ${failures} failure(s)`)
  process.exit(1)
}

console.log(
  `[check-native-cosource] ✓ all co-located native sources verified (${cacheHits} cached verdict(s))`,
)
