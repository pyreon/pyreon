/**
 * Coverage threshold checker.
 * Runs test coverage for all packages and reports failures.
 *
 * Usage:
 *   bun scripts/check-coverage.ts              # all testable packages
 *   bun scripts/check-coverage.ts --floor-only # config check only (~5s)
 *
 * Reads coverage thresholds from each package's vitest.config.ts.
 * If no threshold is configured, uses DEFAULT_THRESHOLD.
 * Supports parallel execution and CI-friendly output.
 *
 * ## --floor-only mode (P3a)
 *
 * Runs `enforceFloor()` and exits. No test execution. Used as the
 * PR-time fast gate (~5s) — proves the floor / exemption invariant holds
 * but does NOT detect actual coverage regressions in a PR's changes.
 *
 * The full run (no flag) is the canonical safety net on main.
 * Coverage-infrastructure PRs also execute it; ordinary PRs
 * measure only their directly changed packages.
 *
 * ## Coverage floor (PR #323 → #324 → #1266 → #1279 → THIS PR)
 *
 * MINIMUM_FLOOR is the lowest STATEMENT threshold any package may
 * configure without an explicit entry in BELOW_FLOOR_EXEMPTIONS.
 * MINIMUM_BRANCH_FLOOR is the same for branch coverage. Trajectory:
 *   PR #323 established the 85% statement floor;
 *   PR #324 raised it to 90% + added an explicit 80% branch floor;
 *   PR #1266 raised statements 90 → 94 + branches 80 → 85;
 *   PR #1279 raised statements 94 → 95 (cov-95 floor);
 *   THIS PR raises branches 85 → 95 (cov-95-branches floor).
 *
 * The packages below 95 branches each get an explicit
 * BELOW_FLOOR_EXEMPTIONS entry carrying their current branch
 * threshold + reason. Same structural pattern PR #1279 used for
 * statements: aspiration is clearly 95, each below-95 package is
 * visible debt with documented justification, new packages can't
 * silently slip in below 95. Lifting each package to 95 branches
 * is per-package multi-PR work tracked separately.
 *
 * BELOW_FLOOR_EXEMPTIONS is the visible-debt list — every entry must
 * carry the package's currently-configured statement + branch
 * thresholds and a reason. Drift detection: if either configured
 * threshold differs from what's listed, the check fails so the
 * exemption is updated in lockstep with real package improvements.
 */
import { spawnSync } from 'node:child_process'
import { readdirSync, existsSync, readFileSync, appendFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { captureCoverageProcess, type CoverageExecution } from './coverage-process'
import { isModuleEntry } from './is-entry'
import { isTestPath } from './test-paths'

const PACKAGE_DIRS = [
  'packages/core',
  'packages/fundamentals',
  'packages/ui-system',
  'packages/tools',
  'packages/zero',
  // The component library, its behavior primitives, and theme. Previously
  // UNSCANNED by this gate — so ui-components/ui-primitives coverage was
  // never enforced and sat RED locally with nobody catching it.
  'packages/ui',
  // Previously UNSCANNED, the same class as the `packages/ui` note above, one
  // category over: test-utils, manifest, perf-harness, ansi, vitest-config.
  // `@pyreon/test-utils` declares an explicit 95/95/95 that nothing was
  // checking.
  //
  'packages/internals',
  // `@pyreon/native-compiler` is the most-changed package in this release at
  // 55k lines, and PUBLISHED — and its coverage had never been measured. Its
  // suite spawns real swiftc/kotlinc, so the run is dominated by the VERDICT
  // CACHE: cold it exceeds ten minutes, warm it is fast. The cache lives in
  // `node_modules/.cache/pyreon-native-validate`, i.e. per checkout, which is
  // why a fresh worktree measures cold and CI (which restores it via
  // `PYREON_VALIDATE_CACHE_DIR`) does not. See `NATIVE_TIMEOUT_MS`.
  'packages/native',
]
const DEFAULT_THRESHOLD = 95
const MINIMUM_FLOOR = 95
const MINIMUM_BRANCH_FLOOR = 95
const CONCURRENCY = 4

/**
 * Packages whose suites spawn NESTED VITE BUILDS, run one at a time.
 *
 * The `PACKAGE_TIMEOUT_MS` comment below suspected 4-way concurrency as the
 * reason `@pyreon/zero` / `@pyreon/mcp` / `@pyreon/vite-plugin` were absent
 * from every CI coverage table, and said so was "not proven here". It is
 * proven now, and the mechanism is memory, not wall clock:
 *
 *   CI  ->  "@pyreon/zero: 20 test(s) FAILED", first named spec reported as
 *           `Error: STACK_TRACE_ERROR` with NO assertion text
 *   local, same commit, after a bootstrap
 *       ->  Tests 1787 passed | 2 skipped (1789), exit 0
 *
 * `STACK_TRACE_ERROR` with no assertion is an OOM'd worker, and vitest blames
 * whichever spec was in flight — which is why the reported name (`dev 404 —
 * mode: 'ssg'`) is a red herring, and why twenty "failures" arrive at once:
 * assertions do not fail in blocks of twenty, a worker dies once and takes its
 * whole file with it.
 *
 * These suites boot real Vite SSR builds — the heaviest thing in this repo —
 * and V8 coverage instrumentation sits on top of that. Four of them beside
 * three other packages is what exhausts the runner.
 *
 * Serial, not excluded: the point of this gate is that a package IS measured.
 * Dropping them would recreate the hole the timeout comment describes, where a
 * threshold silently stops being enforced.
 *
 * In CI they have a job of their own, `Coverage (Nested builds)` in ci-main.yml.
 */
export const SERIAL_PACKAGES: ReadonlySet<string> = new Set(['@pyreon/zero', '@pyreon/mcp', '@pyreon/vite-plugin'])
/**
 * Per-package wall-clock ceiling.
 *
 * Three packages — `@pyreon/zero`, `@pyreon/mcp`, `@pyreon/vite-plugin` — are
 * absent from every CI coverage table, so their thresholds have never actually
 * been enforced (two BELOW_FLOOR_EXEMPTIONS entries say as much, attributing it
 * to this timeout when it was 120s). Measured serially on an M3 Max they take
 * 20s / 17s / 38s and all three PASS, which means the local run cannot
 * reproduce whatever CI hit — 4-way concurrency on a slower runner is the
 * likely cause but is not proven here.
 *
 * So this number is deliberately generous rather than tuned: the point is that
 * a package must be measured, and a run that blows even this budget is now
 * REPORTED with its cause instead of vanishing. Whichever mechanism it was, the
 * next CI run says so in the table rather than leaving it to be guessed at.
 *
 * GitHub's machines differ: `@pyreon/runtime-dom` took 383s in run 51758039244 and
 * 809s in run 51965760408, the slowest so far. Hence about 1.5 times the slow one.
 */
const PACKAGE_TIMEOUT_MS = 1_200_000
/**
 * `@pyreon/native-compiler` spawns real `swiftc`/`kotlinc` — hundreds of them —
 * so its wall time is a function of the VERDICT CACHE, not of the suite. Warm
 * it is fast; cold it exceeds the shared budget, which is what a fresh checkout
 * always is. CI restores the cache (`PYREON_VALIDATE_CACHE_DIR`), so this
 * headroom is for the cold local run rather than the normal path. A cold
 * runner takes about 2,600s of Kotlin compilation alone; changing validation
 * stubs invalidates every verdict, so a 30-minute ceiling guaranteed a failure
 * on a valid release. Allow one hour while keeping each compile bounded.
 *
 * A timeout here is still a LOUD failure that says the thresholds were not
 * enforced — raising it buys a measurement, it does not paper over one.
 */
const NATIVE_TIMEOUT_MS = 3_600_000
/** Set once at entry from `--deadline-minutes=` (see `parseDeadlineMinutes`). */
let deadlineOverrideMs: number | null = null
const timeoutFor = (pkg: string): number =>
  deadlineOverrideMs ??
  (pkg === '@pyreon/native-compiler' ? NATIVE_TIMEOUT_MS : PACKAGE_TIMEOUT_MS)

/**
 * `--deadline-minutes=N`: a BOUNDED ATTEMPT. Every selected package gets N
 * minutes, and a run whose only problem is that a package ran out of time exits
 * `COVERAGE_EXIT_DEADLINE_ONLY` (3) instead of 1, so the caller can fall back
 * to an uninstrumented test run and keep the job inside its own budget.
 *
 * Exists for the required `Validate emitted Swift + Kotlin` job
 * (`native-validate.yml`), which measures `@pyreon/native-compiler` on pull
 * requests: there a deadline means "the floor was not measured on this run",
 * not "a test failed", and a PR whose tests all pass must not go red for it.
 * Without the flag nothing changes: the default deadlines apply and a timeout
 * fails the run, as `Coverage (Native)` / `Coverage (Full)` need.
 */
export function parseDeadlineMinutes(arg: string | undefined): number | null {
  if (arg === undefined) return null
  const raw = arg.slice('--deadline-minutes='.length)
  if (!/^[1-9]\d*$/.test(raw)) {
    throw new Error(
      `[Pyreon] --deadline-minutes takes a positive whole number of minutes, got "${raw}". ` +
        'Pass e.g. --deadline-minutes=40, or leave it out for the default deadlines.',
    )
  }
  return Number(raw) * 60_000
}

export const COVERAGE_EXIT_DEADLINE_ONLY = 3

/**
 * The process exit code. 3 only under `--deadline-minutes` and only when every
 * problem is a package that ran out of time: nothing was measured below its
 * floor, no test was seen failing, no wiring is broken. Anything else that
 * fails is 1, with or without the flag.
 */
export function coverageExitCode(input: {
  failingResults: boolean
  problems: readonly Pick<CoverageProblem, 'timedOut'>[]
  otherFailures: boolean
  bounded: boolean
}): 0 | 1 | 3 {
  const { failingResults, problems, otherFailures, bounded } = input
  if (!failingResults && !otherFailures && problems.length === 0) return 0
  if (bounded && !failingResults && !otherFailures && problems.every((p) => p.timedOut)) {
    return COVERAGE_EXIT_DEADLINE_ONLY
  }
  return 1
}

/**
 * The vitest CLI entry, run under `node` (see the spawn comment in
 * `runCoverage` for why the runtime must be explicit). Resolved from the
 * workspace root — bun hoists it there — and verified up front so a missing
 * binary or a node-less environment fails ONCE with a message, not 72 times
 * with per-package noise.
 */
const VITEST_ENTRY = join(import.meta.dirname, '..', 'node_modules', 'vitest', 'vitest.mjs')

/**
 * Packages whose coverage floor was set with a NATIVE BINARY loaded, so a run
 * without it measures a different suite rather than the same suite worse.
 *
 * `@pyreon/compiler`'s JS≡Rust differential suites (`describeNative` in
 * fuzz-equivalence, native-equivalence, plain-native-equivalence, …) skip when
 * the binary is absent, and they are what drive most of `jsx.ts` through the
 * JS backend. The binary is built by `build-native.ts`, which SOFT-FAILS when
 * `cargo` is missing (correct for `bun install`). So the floor verdict used to
 * depend on whether the runner happened to have cargo on PATH: PR #4752's
 * `Coverage (Full)` logged `cargo not found — skipping native build` and
 * measured 96.77% against the 97% floor, while the default branch's run on the
 * same image built the binary and measured 97.11%.
 *
 * A binary the floor depends on is therefore REQUIRED, never optional: a run
 * that selects one of these packages without its binary fails here, once, with
 * the fix — and the suite is told to fail if the binary exists but does not
 * LOAD (`PYREON_REQUIRE_NATIVE_COMPILER`, honoured by the compiler's specs).
 */
export const NATIVE_BINARY_REQUIREMENTS: Readonly<
  Record<string, { readonly binary: string; readonly env: Readonly<Record<string, string>> }>
> = {
  '@pyreon/compiler': {
    binary: 'packages/core/compiler/native/pyreon-compiler.node',
    env: { PYREON_REQUIRE_NATIVE_COMPILER: '1' },
  },
}

/**
 * Packages whose suites hand generated Swift/Kotlin to the REAL `swiftc` /
 * `kotlinc` (through `@pyreon/native-compiler`'s validators) only to get a
 * compile VERDICT — code that is not the package's own, run in child
 * processes V8 cannot instrument. Their coverage run sets
 * `PYREON_SKIP_NATIVE_VALIDATE=1`, which makes the validators answer
 * `skipped` without spawning anything; the verdicts themselves still gate in
 * the ordinary Test cells, which run these suites with the toolchain on PATH.
 *
 * Membership needs a MEASURED proof, recorded in the entry: the same tree's
 * coverage with and without the flag, equal down to the covered/total counts.
 * A package whose own source reacts to a compile outcome does not qualify, and
 * `@pyreon/native-compiler` (whose source IS the validators) never does.
 *
 * Why it exists: `@pyreon/lathe`'s coverage spawned a cold Kotlin compiler JVM
 * per native test file on a four-core runner already running three other
 * instrumented suites. Single kotlinc checks took 60-95 s there, the package
 * measured 388-575 s on green main and crossed the 600 s deadline on
 * 9cd77ca2f, a commit that did not touch it — leaving its thresholds unenforced.
 */
export const TOOLCHAIN_VERDICT_ONLY: Readonly<Record<string, string>> = {
  '@pyreon/lathe':
    'identical with and without the toolchain: 8476/8715 statements, 6545/7062 branches, ' +
    '1257/1290 functions, 7141/7268 lines (2026-11-25)',
  '@pyreon/create-multiplatform':
    'identical with and without the toolchain: 101/103 statements, 36/37 branches, ' +
    '11/11 functions, 95/96 lines (2026-11-25)',
  // NOT `@pyreon/native-cli`: one of its specs fails without a real compile
  // (measured 2026-11-25), so its suite reacts to the outcome.
}

/** The env a package's coverage run gets for its toolchain verdicts. */
export function toolchainVerdictEnv(pkgName: string): Readonly<Record<string, string>> {
  return pkgName in TOOLCHAIN_VERDICT_ONLY ? { PYREON_SKIP_NATIVE_VALIDATE: '1' } : {}
}

/**
 * The selected packages whose required native binary is missing, as one
 * message per package naming the fix. Pure over `exists` so it is testable
 * without touching the real tree.
 */
export function missingNativeBinaries(
  selected: readonly string[],
  exists: (relPath: string) => boolean,
): string[] {
  const out: string[] = []
  for (const name of selected) {
    const req = NATIVE_BINARY_REQUIREMENTS[name]
    if (!req || exists(req.binary)) continue
    out.push(
      `${name}: its coverage floor is measured with the native binary loaded, and ${req.binary} ` +
        `is missing (build-native.ts skips silently without cargo). Build it with ` +
        `\`bun run --filter='${name}' build:native\` (needs Rust: https://rustup.rs; in CI, ` +
        `restore or build it before this step as ci-main.yml's Coverage (Full) does), ` +
        `or leave the package out with --skip=${name}.`,
    )
  }
  return out
}

/**
 * Packages that legitimately have NO instrumentable source, so a coverage run
 * measuring zero files is the correct outcome rather than a misconfiguration.
 *
 * This list must stay tiny and each entry must argue why. It exists because
 * "measured nothing" is otherwise a hard failure — which is the right default
 * (it is how `@pyreon/config` was caught reporting 0% with full coverage), but
 * a pure re-export barrel genuinely has nothing to instrument and must not be
 * given `includeIndexInCoverage: true` to fake a number.
 *
 * An entry here is NOT "coverage does not apply to this package": the package
 * must still have tests, and they still run. It only says the coverage
 * PERCENTAGE is not a meaningful signal for it.
 */
const NO_INSTRUMENTABLE_SOURCE: Record<string, string> = {
  '@pyreon/meta': [
    'A pure re-export barrel: `src/index.ts` is 337 lines of `export { … } from`',
    'and there is no other source file. The one failure mode a barrel has —',
    'does it export every symbol it claims — is exactly what its 149-assertion',
    'export test checks, and that runs. Setting `includeIndexInCoverage` here',
    'would report 100% for "the module evaluated", which is a number that',
    'cannot go down and therefore protects nothing.',
  ].join(' '),
}

/**
 * Packages allowed to configure thresholds below the floor. Each
 * entry carries `currentStatements` + `currentBranches` (matching
 * the package's vitest.config.ts) and a reason. The floor enforcement
 * skips the package when its name appears here; the package's own
 * configured thresholds still apply. **Remove the entry the same PR
 * that raises both thresholds to ≥ floor.**
 *
 * Drift detection: any change to either configured threshold without
 * updating the exemption fails the check.
 */
interface FloorExemption {
  currentStatements: number
  currentBranches: number
  reason: string
}
const BELOW_FLOOR_EXEMPTIONS: Record<string, FloorExemption> = {
  '@pyreon/native-compiler': {
    currentStatements: 96,
    currentBranches: 94,
    reason:
      'Ratcheted 95/92 -> 96/94 (2026-09) after the gate went red at 94.01/89.72 under the flow native port, charts parity and render-props waves: seven cov-*-2026-09 suites took a CI-shaped run (no swiftc/kotlinc) from 93.84/89.53 to 97.21/95.17/96.40/98.22; the floor sits below that because which validate specs execute depends on toolchain availability and the verdict cache. PRIOR: PMTC compiler (parse.ts + emit-swift.ts + emit-kotlin.ts + the expr/type/style helpers). Ratcheted 88/82 -> 95/92 by the 92%+ campaign (measured 95.84/93.31/95.35/97.06 on a full run, all 475 files, 6511 specs). Nine parallel cov-* suites over parse.ts (three line ranges), emit-swift.ts (two ranges), emit-kotlin.ts (two ranges), expr-utils.ts/style-to-native.ts/infer-type.ts, and the validators/theme/rocketstyle/chart-hosts group. Each pairs the TSX/TS source shape a branch acts on with the neighbour that must not, asserting emitted Swift AND Kotlin. NOT deterministic: which validate specs run depends on toolchain availability (swiftc/kotlinc) and the verdict cache, so the floor sits below the observed range rather than at the best run, matching the prior entry\'s own caveat.\n\nSeven real product bugs found and fixed on the way, each bisect-verified: a sparse array literal ([1, , 2], valid TS) crashing transform() with an opaque uncaught TypeError; a computed object key ({[k]: v}) emitted under its VARIABLE NAME instead of skipped, in both parse-theme.ts and parse-rocketstyle.ts; an unresolvable Text color/fontWeight/textAlign value vanishing with zero warning; a degenerate \'0 / N\' aspectRatio emitting a real 0 ratio; @pyreon/validate\'s wrapper-less s DSL unable to lower ANY nested schema shape (a synthesized re-entry wrapper built an Identifier callee literally named null); and a CSS template segment with an unparseable escape (\\2014, the ordinary em-dash) silently dropping every OTHER declaration sharing that segment. Several more are locked as self-retiring it.fails specs naming the fix (a Swift-only value-const inliner substituting through a shadowing parameter; a nested-struct name collision keyed on field names only; swift-stubs/kotlin-stubs missing real SDK members, rejecting correct emits) -- tracked as follow-up, not papered over.',
  },
  '@pyreon/native-cli': {
    currentStatements: 95,
    currentBranches: 92,
    reason:
      'Newly MEASURED for the same reason as its sibling above — published, never scanned. The first measurement was 76.37/70.68/82.17/78.05; #3454 took it to 89/82/94/91; the 92%+ campaign then took it to 95/92/96/96 (measured 96.62/93.21/97.02/97.06 on macOS) with two suites: the CLI paths a real invocation takes that nothing had driven (the space-separated flag form, --fonts, --target=all\'s worst-exit contract, the build report\'s skipped/warning sections, wire\'s json/ios-out/co-located modes, the LSP\'s didSave/shutdown turns) and one spec per content-keyed Kotlin import arm — the class where a predicate keyed on the wrong call shape is invisible to the kotlinc stub gate and costs a device build. Statements clear the bar; branches sit under the 95 floor. Ratchet up; never lower to absorb a regression. Watch the platform skew when re-measuring: `check.test.ts` gates four specs on `isSwiftUIAvailable()`, true on macOS and false on every runner, so a Mac reads HIGHER than the machine that gates this — the ~1% headroom is for that; take the figure from CI, not from a local run.',
  },
  '@pyreon/manifest': {
    currentStatements: 95,
    currentBranches: 94,
    reason:
      'Newly MEASURED, not newly regressed: `packages/internals` was outside PACKAGE_DIRS, so none of the five internals packages had ever been scanned by this gate. Four of them pass outright — ansi 100%, perf-harness 100%, test-utils 99.3%, and vitest-config has no instrumentable source. This one measures 98.12% statements / 94.39% branches, i.e. 0.61pp under the branch floor, and is recorded at the MEASURED actual so the widened scan root can land without lowering anything. Ratchet it back to 95 with the branch specs; do not raise this to absorb a regression.',
  },
  '@pyreon/lathe': {
    currentStatements: 96,
    currentBranches: 92,
    reason:
      'Spec-to-client codegen. Arrived at 84.46/72.22, ratcheted to 90.69/80.51 in its own PR, and now 96/92 in the 2026-09 campaign (measured 96.21/92.14). The suites that closed it cover the surfaces where a mistake is silent because the output is CODE someone else runs: the first-party YAML reader and what it refuses, the OpenAPI reduction and its notes channel, the faker/docs/client emitters, the contract diff `--fail-on-breaking` gates on, the CLI parser, and the layered entry graph. Three bugs fell out of it. The residual is the watch loop, the vite plugin host and the nested-emitter plumbing — surfaces reached by a real build rather than a unit run. Raise as tests land; never lower to absorb a regression.',
  },

  // ── Statements + branches < floor ───────────────────────────────────
  '@pyreon/flow': {
    currentStatements: 99,
    currentBranches: 92,
    reason:
      'Node-graph canvas. Statements are ABOVE the 95 floor (99.15 measured); only branches sit under it, at 92.72. ' +
      'Ratcheted 98/90 -> 99/92 by the 92%+ campaign: the shortfall named here was `layout-engine.ts` at 75.63% branches ' +
      '(the in-house engine that replaced elkjs in #2933), and three new suites took it to 83.97 — malformed graphs ' +
      '(dangling edges, cycles, self-loops, forests, across all SEVEN algorithms; the prior tests ran five and only ever ' +
      'passed well-formed input), the `direction` option including the UP/LEFT axis flip, and the edge API no-op guards ' +
      'driven through the undo stack. The residual is the engine\'s numeric ordering/crossing-reduction arms plus ' +
      'flow.ts interaction paths the real-Chromium suites drive. Raise in lockstep as tests land; never lower.',
  },
  '@pyreon/compiler': {
    currentStatements: 97,
    currentBranches: 93,
    reason:
      'JSX compiler. Ratcheted 93/86 -> 97/93 by the 92%+ campaign (measured 97.47/93.54, functions 99.86, lines 98.65). Twenty cov-* suites (1,096 specs) over jsx.ts (the template emitter: attr setters, SSR fast-path bail catalogue, collapse detectors, prop-derived inlining and its shadow set, signal auto-call, templatize-component-children, text fusion), plain.ts + plain-migrate.ts (every Plain Mode shape asserted BYTE-EQUAL across the JS and Rust backends), and the audits/detectors/scanner. Each pairs the source shape that takes an arm with the neighbour that must not. Two product bugs surfaced: the Rust plain-mode mirror forced JSX on for `.ts` files (a generic arrow or angle-bracket cast made the whole module silently not-plain), and the on-change-input probe could not read a non-self-closing `<input>`. MEASURED RESIDUAL, 406 arms: ~130 `?? []` / `?? \'\'` fallbacks on AST fields oxc always supplies, ~60 `if (!node)` presence guards, position-guard operands short-circuited by an earlier operand, ESTree-legacy case labels oxc never emits (StringLiteral/NumericLiteral), the `needsCxImport` vestige (never assigned true since class routes through _setClass), and the native-binary fallback arms (the binary is loaded in-process, so the JS fallback side cannot run). Lifting further means synthesising malformed ASTs, which asserts nothing about the product.',
  },
  '@pyreon/loom': {
    currentStatements: 95,
    currentBranches: 92,
    reason:
      'Dependency observatory. Statements, functions and lines all clear the floor comfortably (98.31 / 99.09 / 99.27) and are NOT exempted — only branches is, now at 92.65, which clears the 92%+ campaign bar though not the gate\'s 95. Ratcheted 90 -> 92 by covering `core/detect.ts`, where every uncovered arm was a RECOGNITION rule present because the naive detector produced wrong warnings on a real monorepo: the `@types/*` twin (including the scoped `@scope/x` -> `@types/scope__x` mapping, which is not the obvious one), type-only-counts-as-used, and private-vs-published severity. Writing them surfaced a real gap — `if (!prod) continue` skipped the WHOLE package, so one whose runtime imports are all relative or all declared never had its `import type` specifiers checked at all, making `phantom-type-dep` unreachable for exactly the shape where it is the only finding available. The residual is defensive `??` fallbacks spread thin across files that are otherwise 96-99%.',
  },
  '@pyreon/ui-components': {
    currentStatements: 98,
    currentBranches: 94,
    reason:
      '67-component rocketstyle library, and the package that was furthest below the bar. Baselined at 49/72 when packages/ui first came under this gate, ratcheted to 62/75 as per-component wirings landed, and now 62/75 -> 98/94 by the 92%+ campaign (measured 98.86/94.39, functions 97.99, lines 98.80). The lift is almost entirely one test — `every-component-mounts` — because the shortfall was never thin coverage of tested components but a LONG TAIL of components rendered by no spec at all: files sitting at 25-60% statements with 100% branches, i.e. definition chains that had evaluated but never run. A rocketstyle chain with a bad `.theme()` key or a missing base throws on first mount, so without that smoke the first person to find it is a consumer at runtime. The list derives from the barrel, so a new export is covered the day it lands. Writing it also surfaced a real bug in RingProgress (a NaN percentage escaped the clamp and the ring silently vanished). Residual: six branches in styles callbacks that need specific resolved theme values.',
  },
  '@pyreon/ui-primitives': {
    currentStatements: 95,
    currentBranches: 92,
    reason:
      '12 headless behavior primitives (SelectBase/ComboboxBase/CalendarBase/TreeBase/…). Ratcheted across several waves from a 62/54 first baseline — 78/71, then 81/75 (the run that surfaced and locked the CheckboxBase + RadioBase label-to-input double-toggle fix), then 86/81 (Combobox + Tree state machines through the headless state objects) — and now 89 -> 92 by the 92%+ campaign (measured 95.92/92.13), which clears that bar though not the gate\'s 95. The lift is four edge-behaviour suites: TreeBase\'s roving tab stop (without the fallback an untouched tree renders ZERO tab stops and is unreachable by keyboard) and its string-valued ARIA state; NumberInputBase against non-numbers, where the surface promises `value()` is never NaN; PinInputBase\'s paste distribution and length fallback; ModalBase\'s dismissal and its three-step initial-focus chain; ComboboxBase with an empty option list. Plus TreeBase typeahead, the rule PAIR nothing asserted: a repeated character CYCLES from after the current item while a longer buffer REFINES from at it, and getting either backwards still moves focus — just somewhere the user did not intend, which reports as \'the tree feels broken\'. Residual is spread across the remaining primitives (Calendar, RangeSlider, TagsInput, Tabs) rather than concentrated. Raise in lockstep; never lower.',
  },
  // ── Branch < MINIMUM_BRANCH_FLOOR=95 (statements OK at ≥95) ─────────
  // Each entry's `currentBranches` mirrors the package's vitest.config.ts
  // branches threshold. Drift detection enforces both stay in sync.
  // Per-package roadmaps:
  // - Compat layers: residual gaps are React/Vue/Solid/Svelte API surface
  //   covered by real-Chromium e2e (`e2e/compat-layers/*.spec.ts`).
  // - Build/dev infra (vite-plugin, zero, lint, cli): residual gaps are
  //   cross-process integration paths hard to drive from happy-dom vitest.
  // - UI layer (styler, runtime-dom, elements, kinetic, router):
  //   residual gaps are compiler-emitted fast paths and timing-sensitive
  //   animation/transition arms, covered by real-Chromium e2e.
  '@pyreon/cli': {
    currentStatements: 97,
    currentBranches: 92,
    reason:
      'CLI tool. Re-baselined 95/85 -> 88/76 at the 2026-07 gate restoration, then ratcheted 88/76 -> 93/83 -> 97/92 by the 92%+ campaign (measured 97.73/92.50, functions 100, lines 98.01). BOTH bars now clear; the entry stays only because branches sit under MINIMUM_BRANCH_FLOOR=95. The second half of the lift targeted the doctor — the part of this package that renders a verdict about SOMEONE ELSE\'s project, where an untested branch is a wrong answer they act on: the three lockfile readers behind check-dedup (a parser that silently reads nothing reports no duplicates, certifying the exact state it exists to catch), the report renderer\'s refusal to print a score for a run that measured nothing, the doc-claims gate end to end (including the escaped-em-dash JSON claim and the count repeated five times with four bumped), the scan-surface predicates that decide what is audited at all, and the --ci exit code contract. What remains is ~80 scattered arms: colour-only ternaries, defensive type narrowings TypeScript cannot see through, and the two gates that shell out to real repo scans. Raise in lockstep; never lower.',
  },
  '@pyreon/server': {
    currentStatements: 98,
    currentBranches: 92,
    reason:
      'SSR server. Statements are ABOVE the 95 floor (98.48 measured); only branches sit under it, at 92.11. ' +
      'Ratcheted 95/86 -> 98/92 by the 92%+ campaign. The reason this entry previously gave — "the client-side island() ' +
      'path is browser-only and unreachable from node-process vitest" — was true of the hydration SCHEDULING and wrongly ' +
      'generalised to the whole client half: the server-island client path (self-activation ref, fragment fetch, the ' +
      'idempotency stamp shared by two activation paths, all three failure modes) had ZERO coverage purely because its ' +
      'only suite runs under `node`, where `isClient` is false. Under happy-dom it is entirely reachable. Also added: the ' +
      'island props codec against a malformed `data-props` attribute, and prerender resilience incl. the leak-class-I ' +
      'timer clear. The residual IS genuinely browser-only (islands.browser.test.tsx in real Chromium) plus two arms the ' +
      'source documents as unreachable.',
  },
  '@pyreon/zero': {
    currentStatements: 96,
    currentBranches: 92,
    reason:
      'Full-stack meta-framework. Ratcheted 94/85 → 96/92 in the 2026-09 coverage campaign (measured 96.78/92.23); statements now clear the 95 floor outright and the entry remains only for branches. The residual sits in the Vite plugin chains (ssg/ssr/image/font-import), the `https()` plugin wiring and the `perf-advisor` build hook — surfaces a Node-side vitest run reaches only through a real `vite build`, and which `verify-modes` + the ssg/ssr/isr e2e already gate. Raise as tests land; never lower to absorb a regression.',
  },
  '@pyreon/zero-content': {
    currentStatements: 96,
    currentBranches: 92,
    reason:
      'Markdown content layer. Ratcheted 86/79 → 96/92 in the 2026-09 coverage campaign (measured 96.56/92.17). The prior entry recorded the dev-server search middleware and the build-mode index emission as unreachable from node vitest; they were not — a Vite plugin hook is a function on an object, and driving `configureServer` / `transform` / `closeBundle` directly is what surfaced four shipped bugs. What genuinely stays out of reach is the optional-peer success path: katex and mermaid are imported through a specifier assembled at RUNTIME so no bundler resolves it, which also puts it beyond `vi.doMock`. Raise as tests land; never lower to absorb a regression.',
  },
  '@pyreon/runtime-dom': {
    currentStatements: 97,
    currentBranches: 92,
    reason:
      "DOM renderer. Ratcheted 92/83 -> 97/92 by the 92%+ campaign (measured 97.43/92.03, functions 99.27, lines 98.11), so it now clears 92 on both axes; the entry stays because branches remain under the 95 floor. Two passes. The first targeted the hydration machinery, where this package's failures are silent: the row-plan bail contract on its VNODE side (a plan compiled from row 0 replayed over rows whose vnodes differ), the compiled-template adopt verifier, mismatch recovery, async-component hydration, and the dev overlays that install global capture-phase listeners on the user's own app. The second targeted the paths a WRONG-SHAPED list or a STALE server page reaches. Between them they surfaced seven shipped defects, each rendering something visibly wrong with nothing in the console: a tag mismatch recovering at the END of the child list; an unparseable <For> rendering its list twice; a <For> row returning null throwing and rendering the WHOLE list as nothing; a keyed list silently deleting the row whose key went missing; a duplicate key wedging the next reorder into a no-op; a diverged reactive text leaving the server's stale copy on the page beside the corrected one; and a bound <input value> going nullish clearing its reset default instead of the field. The residual (~190 arms) is production-only NODE_ENV gates (46, structurally unreachable under vitest) plus TypeScript-forced defensive narrowings (`?? parent`, `if (!entry) continue`) the public API cannot produce. Raise in lockstep; never lower.",
  },
  '@pyreon/vue-compat': {
    currentStatements: 97,
    currentBranches: 92,
    reason:
      'Vue compat layer. Ratcheted 95/86 -> 97/92 (measured 97.92/92.72). The gap was the COMPONENT-RENDER-CONTEXT half of `watch`: every existing watch test called it at module scope, which takes a different branch entirely, so the hook-slot path (register once, reuse across re-renders, stop on unmount) was unreached for both the single-source and array forms — and the array form of `watch([a, b], cb)` had no test at all. Covering it surfaced a real bug: an `immediate` watcher fired TWICE at setup, `(5, undefined)` then a spurious `(5, 5)`, so every immediate watcher with a side effect did it twice on mount; fixed across all four watch variants in the same change. Also covers readonly/shallowReadonly enforcement (a proxy that accepts a write is worse than no proxy) and the twelve Vue-to-Pyreon Transition class mappings, of which the suite passed two.',
  },
  '@pyreon/store': {
    currentStatements: 100,
    currentBranches: 92,
    reason:
      'Composition-store engine. The prior 98% thresholds were VACUOUS — the default `src/**/index.ts` barrel coverage-exclude dropped the entire implementation (index.ts IS the module, not a re-export barrel), so the gate measured only ~42 registry/hydration statements. Un-excluded at the 2026-07 excellence pass (PR #2167): statements/functions/lines now at a true 100%, branches at 92% — the residual is the prod side of `process.env.NODE_ENV !== \'production\'` dev-warning gates (unknown-patch-key + same-id-redefinition warnings), which never executes under the vitest `development` NODE_ENV. Those arms are structurally uncoverable from node vitest without a second production-mode bundle-inspection pass; lift to 95 is not meaningful debt.',
  },
  '@pyreon/router': {
    currentStatements: 96,
    currentBranches: 92,
    reason:
      'Router. Ratcheted 91/85 → 96/92 (measured 96.59/92.19) by covering the error paths of whole features that had none: the single-fetch server-loader pipeline on BOTH sides (including the three generation checks that stop a stale response overwriting a newer navigation, and the chain-INDEX keying that a path-keyed version silently collided), the pending-loader timing machine (delay, minimum-display floor, timer teardown), the not-found trie tiebreakers on both the layout and page tracks, the shared beforeunload refcount, SWR background revalidation, and a NODE-environment file for the isServer arms happy-dom makes unreachable by construction. Every guard bisect-verified individually. The residual is two-tier and deliberately not chased: ~20 env-gate arms a node run cannot reach, and ~10 Link external/target/rel branches covered by routerlink-external.browser.test.tsx — duplicating those in node would move the number without reducing risk. Aspiration stays 95 branches.',
  },
  '@pyreon/vite-plugin': {
    currentStatements: 96,
    currentBranches: 92,
    reason:
      'Vite plugin. 94/87 → 95/90 → 96/92 across two passes of the 92%+ campaign (measured 96.08/92.01). The first pass covered the transform hook\'s early-exit LADDER, the SSR compile-to-string capability gate the anti-pattern catalog records shipping broken once, the balanced-args parser and the auto-import merge. The second closed what that pass called integration-tier and was not: `configureServer` and `watchChange` are functions on an object, so the dev SSR handler, the LPIH cache write, the per-delete cache sweep and the boot islands audit are all driven directly. Also the source-masking scanner, whose failure corrupts a user STRING rather than losing a name — its one unsafe gap (a template literal nested inside an interpolation) is pinned as a documented limit rather than closed, because rewriting the scanner the whole dev transform depends on is the larger risk. The residual is the rocketstyle-collapse resolver, which boots a NESTED Vite build, plus arms that need `typeof process === \'undefined\'`. Raise as tests land; never lower to absorb a regression.',
  },
  '@pyreon/solid-compat': {
    currentStatements: 96,
    currentBranches: 92,
    reason:
      'Solid compat layer. Ratcheted 95/89 -> 96/91 by covering `setStore`\'s path forms, `createResource`\'s staleness guards on both arms, and the store proxy over a vanished path — which surfaced a real bug (the proxy target was a plain `{}` regardless of the value, so a store-wrapped ARRAY threw on `JSON.stringify` and reported false for `Array.isArray`, while `.length`, indexing and `.map()` all worked). Then 91 -> 92 by the 92%+ campaign, clearing that bar: the deciding arm is the unmount guard inside `scheduleEffects`, which defers into a microtask so a component can go away before its effects run — an effect that runs anyway subscribes, times, or writes into a disposed owner and says nothing about it. The arms still uncovered are UNREACHABLE through the shipped API rather than untested: nothing pushes to `pendingLayoutEffects`, `onMount`\'s wrapper returns undefined unconditionally so a stored cleanup is never a function, and `safeAssign`\'s zero-length path cannot be reached because `setStore` dispatches either the draft form or a path form with >= 1 segment. Raise when one becomes reachable, not by calling internals.',
  },
  '@pyreon/svelte-compat': {
    currentStatements: 98,
    currentBranches: 92,
    reason:
      'Svelte compat shim. Ratcheted 95/89 -> 98/92 by the 92%+ campaign (measured 98.89/92.30), clearing that bar. Two contracts got it there, both previously unasserted: the unmount guard inside `scheduleEffects` — effects are deferred to a microtask, so a component can unmount first, and one that runs anyway leaks silently — and the CHILDLESS shape of the hardcoded native-component bypass (`<Show when={x} fallback={y} />` with the content passed as a prop rather than as children). The residual is store-contract derived/readable edge arms plus the Svelte 5 runes adapter; real-Chromium e2e covers production shapes.',
  },
  '@pyreon/lint': {
    currentStatements: 96,
    currentBranches: 92,
    reason:
      'Lint engine. Ratcheted 95/90 -> 96/92 by the 92%+ campaign (measured 96.85/92.32). Three more shape-matrix suites (`rule-shape-matrices-4/5/6`, 101 specs) took branches from 90.12 to 92.32: each pairs a shape a rule must act on with the corrected form it must leave alone, so an unconditional rule fails as surely as an inert one. The last batch covered the seams AROUND the rules that had no spec at all — the runner\'s extension gate and error-severity option diagnostics, `applyFixes` over an empty edit list, the reporter\'s totals pluralization, the `why-off` did-you-mean, unknown `settings` keys, the relative `routes/` and `entry-client` file-role shapes, and the manifest readers\' refusals (no package.json, non-string name, `.cjs` by extension). MEASURED RESIDUAL: 329 arms uncovered, the majority defensive narrowings over AST nodes (nullish array fallbacks, node-presence guards, type-tag guards, depth caps) that a real parse cannot produce; lifting further means synthesising malformed ASTs, which asserts nothing about the product. Branches stay below the 95 floor by design.',
  },
  '@pyreon/mcp': {
    currentStatements: 96,
    currentBranches: 92,
    reason:
      'MCP server. Ratcheted 94/86 → 96/92 in the 2026-09 coverage campaign (measured 96.32/92.91), closing the atlas + content arms the 2026-08-04 entry flagged as owing specs. The residual is tool-handler orchestration — the thin `index.ts` layer that turns a request into one of these renderer calls — plus docs-parsing arms against document shapes the repo does not contain. Raise as tests land; never lower to absorb a regression.',
  },
  '@pyreon/runtime-server': {
    currentStatements: 97,
    currentBranches: 94,
    reason:
      'SSR string/stream renderer. Coverage is ENVIRONMENT-DEPENDENT: CI linux measures 98.05/95.19, a macOS run of the identical tree measures 97.84/94.89 (platform-gated arms in the streaming/abort paths). Thresholds sit at the cross-environment MINIMUM (97/94) so `bun run coverage` is green on a green tree everywhere; aspiration stays 98/95.',
  },
  '@pyreon/validate': {
    currentStatements: 97,
    currentBranches: 94,
    reason:
      'Validator runtime. Ratcheted 96/91 -> 97/94 by the 92%+ campaign (measured 97.62/94.58): the interpreter-path corpus tracked as follow-up in the previous entry has since landed, so the measured value is simply recorded. Residual 68 arms, concentrated in core/schema.ts (18) and core/jit.ts (14): the JIT compiles most check verdicts inline, so the INTERPRETER failure arms of the newer check/composition waves no longer execute under parse() — their contracts are locked via the compiled path (jit-differential + emit-equivalence). Below the 95 floor by that one point; raise in lockstep when the interpreter arms are covered, never lower.',
  },
}

interface CoverageResult {
  package: string
  statements: number
  branches: number
  functions: number
  lines: number
  pass: boolean
  threshold: number
  /** Declared-but-previously-unenforced metrics that came in under. */
  shortfalls: MetricShortfall[]
}

type CoverageVerdict = Pick<CoverageResult, 'pass' | 'shortfalls'>

function isFailingResult(r: CoverageVerdict): boolean {
  return !r.pass || r.shortfalls.some((sf) => sf.regressed)
}

/** A ratchet pass still falls short of a declared target and must remain visible. */
export function coverageResultStatus(r: CoverageVerdict): string {
  if (isFailingResult(r)) return '\u274c'
  return r.shortfalls.length > 0 ? '\u26a0\ufe0f ratchet' : '\u2705'
}

/**
 * The CI `::error::` line for a failing package, naming EVERY metric that
 * failed — or null when the package passed.
 *
 * Two independent rules can fail a package: the long-standing hard statements
 * comparison (`pass`) and a declared metric falling below its ratchet floor
 * (`regressed`). The annotation used to name statements unconditionally, so a
 * `@pyreon/native-compiler` run that failed on BRANCHES (92.73% vs a 94% floor)
 * surfaced in the PR checks UI as "95.55% statements" — pointing whoever read
 * it at the wrong metric.
 */
export function coverageErrorAnnotation(
  r: Pick<CoverageResult, 'package' | 'statements' | 'threshold' | 'pass' | 'shortfalls'>,
): string | null {
  const parts: string[] = []
  if (!r.pass) parts.push(`statements ${r.statements}% (need ${r.threshold}%)`)
  for (const sf of r.shortfalls) {
    if (!sf.regressed) continue
    // A statements shortfall is already covered by the hard comparison above.
    if (sf.metric === 'statements' && !r.pass) continue
    parts.push(`${sf.metric} ${sf.measured}% (floor ${sf.floor}%)`)
  }
  return parts.length > 0 ? `${r.package} coverage below threshold: ${parts.join('; ')}` : null
}

export function formatCoverageShortfall(pkg: string, sf: MetricShortfall): string {
  return `${pkg}: ${sf.metric} ${sf.measured}% is below declared ${sf.declared}% ` +
    `(ratchet floor ${sf.floor}%, tolerance ${FLOOR_TOLERANCE_PP}pp)`
}

/** Includes measurement/wiring failures, even when every measured row is green. */
export function coverageRunSummary(results: readonly CoverageVerdict[], otherFailures: boolean): string {
  if (otherFailures || results.some(isFailingResult)) return '\u274c Coverage gate failed'
  const known = results.filter((r) => r.shortfalls.length > 0).length
  return known > 0
    ? `\u26a0\ufe0f Coverage gate passed with ${known} package(s) below declared targets; ratchet floors enforced`
    : '\u2705 All packages meet their coverage thresholds'
}

/**
 * What a package's coverage run actually produced.
 *
 * The three cases are deliberately distinct, because conflating them is how
 * this gate went dead. A package that MEASURED NOTHING is not a package with
 * bad coverage, and a package whose run never finished is not a package that
 * passed — but before this, the first was reported as `0%` (sending you to
 * write tests that already existed) and the second was printed once mid-run
 * and then dropped from the table, the exit code, and CI entirely.
 */
export type CoverageOutcome =
  | { kind: 'measured'; statements: number; branches: number; functions: number; lines: number }
  /** The run succeeded but ZERO files were instrumented — `( 0/0 )`. */
  | { kind: 'empty' }
  /** The run timed out, crashed, or printed nothing parseable. */
  | { kind: 'unparseable' }

/**
 * Read the istanbul `text-summary` block, which is the authoritative and
 * always-present output:
 *
 * ```
 * Statements   : 99.18% ( 365/368 )
 * ```
 *
 * The ASCII `All files | …` table is NOT a reliable parse target: when a
 * package measures exactly one file the reporter omits the aggregate row, so
 * the old regex silently failed to match and the package was dropped. The
 * summary block also carries the RATIO, which is the only way to tell
 * `0% of 500 statements` (real, terrible) from `0/0` (nothing measured at all).
 *
 * Pure — unit-tested.
 */
const TAIL_LENGTH = 700

/**
 * The first error a child printed, with the text under it up to its stack: `Error: Build failed with 1 error:` alone does not
 * say which one. Report lines (JSON) are left out, they are read by {@link extractVitestFailures}.
 */
function firstErrorOf(output: string): string | undefined {
  const lines = output.split('\n').filter((line) => line.trim() !== '' && !line.trimStart().startsWith('{'))
  const start = lines.findIndex((line) => /\b\w*Error\b[^:]*: \S/.test(line))
  if (start === -1) return undefined
  const end = lines.findIndex((line, i) => i > start && /^\s+at /.test(line))

  return lines.slice(start, Math.min(end === -1 ? start + 3 : end, start + 3)).join('\n').slice(0, 500)
}

/** The end of a child's output for a failure record, ANSI-stripped, after its first error when the end no longer holds it. */
function tailOf(stdout: string): string {
  // oxlint-disable-next-line no-control-regex -- deliberately matching ESC to strip ANSI color codes
  const clean = stdout.replace(/\x1b\[[0-9;]*m/g, '').trimEnd()
  if (clean.length <= TAIL_LENGTH) return clean
  const tail = clean.slice(-TAIL_LENGTH)
  const error = firstErrorOf(clean)

  return error === undefined || tail.includes(error.split('\n')[0]!) ? `…${tail}` : `${error}\n…${tail}`
}

/** A test the child's `--reporter=json` blob recorded as failed. */
export interface VitestFailure {
  name: string
  message: string
}

/**
 * Pull failing-test names out of the child's `--reporter=json` output.
 *
 * The spawn asks vitest for the json TEST reporter precisely so the output is
 * machine-readable — and then, until 2026-08, the gate never read it. When a
 * test failed under the coverage run, vitest exited 1 and (with
 * `coverage.reportOnFailure` at its false default) skipped the coverage
 * report entirely, so the error read "produced no parseable coverage summary
 * (child ended with exit=1 signal=none)" with a tail of raw coverageMap JSON —
 * structurally undiagnosable, while the SAME captured output carried the
 * failing test's name and assertion message a few hundred KB earlier.
 * (Observed on main run 30946924730: @pyreon/mcp, load-dependent — green on
 * macOS, green in an idle Linux container, red only under the runner.)
 *
 * The blob is one giant line: Jest-shaped `{ testResults: [ {
 * assertionResults: [...] } ] }` with a trailing coverageMap. Parse the LAST
 * `{`-prefixed line that yields `testResults`; cap what we keep so a mass
 * failure doesn't flood the gate's error line. Vitest 5 file reports are
 * appended here as compact JSON without their coverage map. Pure — unit-tested.
 */
export function extractVitestFailures(stdout: string): VitestFailure[] | null {
  const lines = stdout.split('\n').filter((l) => l.trimStart().startsWith('{'))
  for (let i = lines.length - 1; i >= 0; i--) {
    let parsed: unknown
    try {
      parsed = JSON.parse(lines[i]!)
    } catch {
      continue
    }
    const doc = parsed as {
      success?: boolean
      numFailedTests?: number
      numFailedTestSuites?: number
      numRuntimeErrorTestSuites?: number
      testResults?: Array<{
        name?: string
        status?: string
        message?: string
        assertionResults?: Array<{
          fullName?: string
          title?: string
          status?: string
          failureMessages?: string[]
        }>
      }>
    }
    if (!Array.isArray(doc.testResults)) continue
    const failures: VitestFailure[] = []
    for (const tr of doc.testResults) {
      const before = failures.length
      for (const a of tr.assertionResults ?? []) {
        if (a.status !== 'failed') continue
        const message = usefulFailureMessage(a.failureMessages?.[0], stdout)
        failures.push({ name: a.fullName ?? a.title ?? '(unnamed test)', message })
      }
      // Setup/teardown failures can fail a suite after every assertion passed.
      if (tr.status === 'failed' && failures.length === before) {
        failures.push({
          name: tr.name ?? '(failed suite)',
          message: usefulFailureMessage(tr.message, stdout),
        })
      }
    }
    if (
      failures.length === 0 &&
      (doc.success === false ||
        (doc.numFailedTests ?? 0) > 0 ||
        (doc.numFailedTestSuites ?? 0) > 0 ||
        (doc.numRuntimeErrorTestSuites ?? 0) > 0)
    ) {
      failures.push({
        name: '(Vitest run)',
        message:
          'Vitest reported failed tests, suites, or runtime errors without a named assertion.',
      })
    }
    return failures
  }
  return null
}

/**
 * The assertion text for a failed spec — or the best available substitute.
 *
 * vitest's json reporter usually carries the real assertion in
 * `failureMessages[0]`. Under the instrumented run it sometimes carries the
 * sentinel `Error: STACK_TRACE_ERROR` plus a runner-internal stack instead:
 * the error could not be serialised. Observed on main run 31788903029, where
 * @pyreon/loom's failure reported exactly that and nothing else — a
 * load-only failure whose ONE artifact is its message, reduced to a
 * placeholder.
 *
 * When that happens, fall back to the first real assertion line in the
 * child's human-readable output, which vitest still prints.
 */
export function usefulFailureMessage(raw: string | undefined, stdout: string): string {
  const flat = (s: string): string => s.replace(/\s+/g, ' ').trim().slice(0, 240)
  const isSentinel = (s: string): boolean =>
    s.length === 0 || /^Error:\s*STACK_TRACE_ERROR\b/.test(s.trim())
  if (raw !== undefined && !isSentinel(raw)) return flat(raw)
  // `[\s\S]` rather than `.` so a multi-line assertion diff survives; the
  // first match is the failing spec's, since vitest prints failures in order.
  const m = stdout.match(/(AssertionError|TypeError|ReferenceError|Error):[\s\S]{0,400}/)
  if (m) return `${flat(m[0])} [recovered from output — the json reporter returned STACK_TRACE_ERROR]`
  return raw === undefined ? '' : flat(raw)
}

export function parseCoverageOutput(stdout: string): CoverageOutcome {
  const read = (label: string): { pct: number; total: number } | null => {
    // `Unknown%` is what istanbul prints for 0/0, so the percent is optional.
    const m = stdout.match(
      new RegExp(`${label}\\s*:\\s*(?:([\\d.]+)%|Unknown%)\\s*\\(\\s*\\d+/(\\d+)\\s*\\)`),
    )
    if (!m) return null
    return { pct: m[1] ? Number(m[1]) : 0, total: Number(m[2]) }
  }

  const s = read('Statements')
  const b = read('Branches')
  const f = read('Functions')
  const l = read('Lines')

  if (!s || !b || !f || !l) return { kind: 'unparseable' }
  if (s.total === 0) return { kind: 'empty' }

  return {
    kind: 'measured',
    statements: s.pct,
    branches: b.pct,
    functions: f.pct,
    lines: l.pct,
  }
}

/** Extract coverage threshold from a package's vitest.config.ts if present. */
function getPackageThreshold(pkgDir: string): number {
  const configPath = join(pkgDir, 'vitest.config.ts')
  if (!existsSync(configPath)) return DEFAULT_THRESHOLD

  try {
    const content = readFileSync(configPath, 'utf-8')
    const match = content.match(/statements:\s*(\d+)/)
    if (match?.[1]) return Number(match[1])
  } catch {
    // Fall through to default
  }

  return DEFAULT_THRESHOLD
}

/** Extract branch threshold from a package's vitest.config.ts. Defaults to DEFAULT_THRESHOLD if absent. */
function getPackageBranchThreshold(pkgDir: string): number {
  const configPath = join(pkgDir, 'vitest.config.ts')
  if (!existsSync(configPath)) return DEFAULT_THRESHOLD

  try {
    const content = readFileSync(configPath, 'utf-8')
    const match = content.match(/branches:\s*(\d+)/)
    if (match?.[1]) return Number(match[1])
  } catch {
    // Fall through to default
  }

  return DEFAULT_THRESHOLD
}

/**
 * Every threshold a package DECLARES, not just the one the gate used to read.
 *
 * The blind spot this closes: pass/fail was `outcome.statements >= threshold`,
 * so `branches`, `functions` and `lines` were declared in each package's
 * `vitest.config.ts` and never compared by CI. Measured on a green main run,
 * 17 packages sat below a threshold they themselves declare -- 20 floors in
 * total. `vitest run --coverage` fails locally on them while CI reported the
 * package green, which is a declared-but-unenforced threshold: the same family
 * as the gate holes closed in #3126.
 */
export interface DeclaredThresholds {
  statements: number
  branches: number
  functions: number
  lines: number
}

export type Metric = keyof DeclaredThresholds

const METRICS: readonly Metric[] = ['statements', 'branches', 'functions', 'lines']

export function parseDeclaredThresholds(
  configSource: string | null,
  fallback: number,
): Partial<DeclaredThresholds> {
  // ONLY what the config actually states. Substituting a default for an absent
  // metric INVENTS a threshold the package never declared, and this gate's
  // whole claim is that it compares what a package declares. It shipped with
  // the fallback applied to all four and immediately blocked three unrelated
  // PRs: `@pyreon/atlas` declares no `lines` (judged against 95, measures
  // 81.44) and `@pyreon/server` declares no `functions` (against 95, measures
  // 92.85). Neither had a ratchet floor either, because the SEEDING pass
  // correctly recorded only declared metrics -- so the two halves disagreed.
  //
  // `statements` keeps its own long-standing fallback via `getPackageThreshold`,
  // unchanged: every package is expected to have one, and that comparison
  // predates this function.
  const out: Partial<DeclaredThresholds> = {}
  for (const metric of METRICS) {
    const m = configSource?.match(new RegExp(`${metric}:\\s*(\\d+(?:\\.\\d+)?)`))
    if (m?.[1] !== undefined) out[metric] = Number(m[1])
  }
  if (out.statements === undefined) out.statements = fallback
  return out
}

/** Ratchet floors for metrics a package declares but measured below. */
const BASELINE_FLOORS: Record<string, Partial<Record<Metric, number>>> = (() => {
  const path = join(import.meta.dirname, 'coverage-threshold-baseline.json')
  if (!existsSync(path)) return {}
  const parsed = JSON.parse(readFileSync(path, 'utf-8')) as {
    packages?: Record<string, Partial<Record<Metric, number>>>
  }
  return parsed.packages ?? {}
})()

/** Every threshold a package's vitest config actually STATES (absent = not compared). */
function declaredThresholdsFor(pkgDir: string): Partial<DeclaredThresholds> {
  const configPath = join(pkgDir, 'vitest.config.ts')
  const src = existsSync(configPath) ? readFileSync(configPath, 'utf-8') : null
  return parseDeclaredThresholds(src, DEFAULT_THRESHOLD)
}

export interface MetricShortfall {
  metric: Metric
  measured: number
  declared: number
  /** The ratchet floor: the value recorded when this gap was seeded. */
  floor: number
  /** Below the floor is a REGRESSION (fails); at-or-above is a known gap (warns). */
  regressed: boolean
}

/**
 * Compare every declared metric, honouring the ratchet.
 *
 * No baseline entry means the package must MEET its declaration. An entry means
 * it may sit at the recorded value but never drop below it -- identical
 * semantics to `lint-baseline.json`, so a known gap cannot quietly widen while
 * the aspiration in the package's own config stays visible as the target.
 */
/**
 * How far under a recorded floor is still the same measurement.
 *
 * A floor seeded at the EXACT measured value has zero tolerance, and coverage
 * is not bit-stable: worker count, a timing-dependent skip, or a test that
 * touches one more line all move it a fraction. Shipped without this, a
 * 0.25pp drift in `@pyreon/compiler` functions (91.06 -> 90.81) failed the gate
 * on a PR that does not touch that package. The bundle-budget gate reached the
 * same conclusion for gzip variance and says so in its own failure text.
 *
 * Deliberately small: it absorbs noise, not a real regression. A package losing
 * a whole percentage point of coverage still fails.
 */
/** `a, b,,c` → `['a','b','c']` — the shape both `--only` and `--skip` take. */
export function parseNameList(raw: string): Set<string> {
  return new Set(
    raw
      .split(',')
      .map((n) => n.trim())
      .filter(Boolean),
  )
}

export interface PackageSelection<T extends { name: string }> {
  /** What this run measures. */
  selected: T[]
  /** Names removed by `--skip` that DID match — printed so the omission is visible. */
  skipped: string[]
  /** `--skip` names matching no testable workspace — a misconfiguration, not a no-op. */
  unknownSkips: string[]
}

/**
 * Apply `--only=` then `--skip=` to the collected package list.
 *
 * `--skip` exists so a package whose suite is toolchain-bound
 * (`@pyreon/native-compiler`: hundreds of real swiftc/kotlinc spawns) can be
 * measured in its OWN job with the verdict cache restored and an honest cap,
 * while `Coverage (Full)` measures the remaining packages. Before
 * it, that one package sat inside the shared 4-way pool with a cold cache and
 * pinned the whole job at its cap on every main push — a dead gate.
 *
 * An unknown `--skip` name is reported rather than ignored: the caller meant to
 * move a package elsewhere, and silently keeping it here would recreate the
 * exact cap-pinning the flag was added to end.
 */
export function selectPackages<T extends { name: string }>(
  all: readonly T[],
  onlyArg: string | null,
  skipArg: string | null,
): PackageSelection<T> {
  const onlyNames = onlyArg ? parseNameList(onlyArg.slice('--only='.length)) : null
  const skipNames = skipArg ? parseNameList(skipArg.slice('--skip='.length)) : new Set<string>()
  const afterOnly = onlyNames ? all.filter((p) => onlyNames.has(p.name)) : [...all]
  const known = new Set(all.map((p) => p.name))
  return {
    selected: afterOnly.filter((p) => !skipNames.has(p.name)),
    skipped: afterOnly.filter((p) => skipNames.has(p.name)).map((p) => p.name),
    unknownSkips: [...skipNames].filter((n) => !known.has(n)),
  }
}

export const FLOOR_TOLERANCE_PP = 0.5

export function findShortfalls(
  measured: DeclaredThresholds,
  declared: Partial<DeclaredThresholds>,
  floors: Partial<Record<Metric, number>> | undefined,
): MetricShortfall[] {
  const out: MetricShortfall[] = []
  for (const metric of METRICS) {
    const value = measured[metric]
    const want = declared[metric]
    // Not declared -> not compared. See parseDeclaredThresholds.
    if (want === undefined) continue
    if (value >= want) continue
    const floor = floors?.[metric]
    // Statements keep their own long-standing hard comparison elsewhere; a
    // package with no recorded floor for a metric must simply meet it.
    const effective = floor ?? want
    out.push({
      metric,
      measured: value,
      declared: want,
      floor: effective,
      regressed: value < effective - FLOOR_TOLERANCE_PP,
    })
  }
  return out
}

/**
 * A package whose coverage could NOT be established. Never silently dropped:
 * these fail the gate, because a gate that cannot tell "not measured" from
 * "measured and fine" protects nothing.
 */
interface CoverageProblem {
  package: string
  kind: 'empty' | 'unparseable' | 'tests-failed'
  timedOut: boolean
  error?: string
  /** For `tests-failed`: the failing tests named by the json reporter blob. */
  failedTests?: VitestFailure[]
  /**
   * The tail of what the child actually printed, ANSI-stripped.
   *
   * A failure record without it is undiagnosable from CI: the 2026-08-04
   * incident printed 72 × "NO COVERAGE OUTPUT" and NOTHING else, so the real
   * cause (`Error: Coverage APIs are not supported` — vitest running under
   * bun) was only recoverable by rebuilding the environment in Docker. The
   * message is the artifact; it must carry the evidence.
   */
  outputTail?: string
}

/** Run coverage for a single package asynchronously. */
export async function runCoverage(
  pkgDir: string,
  pkgName: string,
  threshold: number,
  timeoutMs = timeoutFor(pkgName),
): Promise<CoverageResult | CoverageProblem> {
  // Vitest runs under NODE, explicitly — never under whatever the shebang
  // happens to resolve to.
  //
  // `@vitest/coverage-v8` drives coverage through `node:inspector`'s
  // Profiler API. Bun's inspector does not implement it: under bun the run
  // dies in ~2s with `Error: Coverage APIs are not supported`, ZERO tests
  // execute, the coverage table prints 0% for every file, and the
  // text-summary block never prints (thresholds abort first). That is not
  // hypothetical — it is exactly what turned every main push red on
  // 2026-08-04 (72/72 packages "NO COVERAGE OUTPUT"): the previous spawn was
  // `bun run test`, which leaves the vitest binary's `#!/usr/bin/env node`
  // shebang to decide the runtime from ambient PATH. Locally that found
  // node; on the runner, between two pushes five hours apart with no
  // relevant repo change, it stopped finding it — an environmental flip we
  // do not control. Every measured package's test script is exactly
  // `vitest run` (verified across all six package dirs), so invoking the
  // vitest entry directly is faithful, and pinning the runtime removes the
  // whole class instead of depending on PATH luck.
  // `--coverage.reporter=text-summary` EXPLICITLY, for the same reason the
  // runtime is explicit: the parser reads the istanbul text-summary block,
  // and whether the AMBIENT default reporter set includes it turned out to
  // vary by environment (observed 2026-08-04: the identical vitest version
  // printed the block on macOS and not on Linux). A gate must ask for the
  // output it parses, not hope the default includes it. Side benefit: the
  // CLI list REPLACES the default ['text','html','clover','json'], so
  // children stop writing html/clover/json reports nobody reads — less work
  // per package.
  // `--coverage.reportOnFailure` because its false default couples two
  // independent facts: one failing test (vitest exit 1) suppresses the
  // ENTIRE coverage report, so the gate reads "no parseable summary" when
  // the truth is "measured fine, one test flaked". With the flag, a
  // failing-test run still prints the summary — the gate then reports BOTH
  // the named failure and the measured numbers instead of a mystery.
  // Vitest 5 writes JSON to a file even when no outputFile was configured.
  // An owned, fresh path prevents a prior run's report from establishing success.
  const reportDir = mkdtempSync(join(tmpdir(), 'pyreon-coverage-report-'))
  const reportPath = join(reportDir, 'results.json')
  const statusPath = join(reportDir, 'status.json')
  try {
    const execution = await captureCoverageProcess(
      'node',
      [
        VITEST_ENTRY,
        'run',
        '--coverage',
        '--reporter=json',
        `--reporter=${join(import.meta.dirname, 'coverage-reporter.ts')}`,
        `--outputFile=${reportPath}`,
        '--coverage.reporter=text-summary',
        '--coverage.reportOnFailure',
      ],
      {
        cwd: pkgDir,
        timeoutMs,
        // Tell the suite it is running UNDER coverage instrumentation. A
        // handful of specs measure TIME (a growth ratio, a wall-clock
        // ceiling); V8 coverage adds a per-basic-block cost plus GC pressure
        // that is not proportional to input size, so under instrumentation
        // those numbers describe the instrumenter rather than the code. They
        // skip on this flag and still gate in the ordinary Test cell, which
        // runs on every PR. Set here rather than sniffed inside the test:
        // vitest exposes no env var for "coverage is on", so guessing one
        // silently never skips (verified — neither VITEST_COVERAGE nor
        // NODE_V8_COVERAGE is set by vitest).
        env: {
          ...process.env,
          PYREON_COVERAGE_RUN: '1',
          PYREON_COVERAGE_STATUS_FILE: statusPath,
          // A required binary that exists but fails to LOAD must fail the
          // suite, not quietly shrink it (see NATIVE_BINARY_REQUIREMENTS).
          ...NATIVE_BINARY_REQUIREMENTS[pkgName]?.env,
          // Real swiftc/kotlinc verdicts that measure none of the package's
          // own source (see TOOLCHAIN_VERDICT_ONLY).
          ...toolchainVerdictEnv(pkgName),
        },
      },
    )

    if (!execution.timedOut && !execution.error && !execution.signal) {
      try {
        const report = JSON.parse(readFileSync(reportPath, 'utf8')) as {
          testResults?: unknown[]
          success?: boolean
          numFailedTests?: number
          numFailedTestSuites?: number
          numRuntimeErrorTestSuites?: number
        }
        if (!Array.isArray(report.testResults) || typeof report.success !== 'boolean')
          throw new Error('missing testResults or success verdict')
        const status = JSON.parse(readFileSync(statusPath, 'utf8')) as {
          reason?: string
          errors?: Array<{ name: string; message: string }>
        }
        if (
          !Array.isArray(status.errors) ||
          !['passed', 'failed', 'interrupted'].includes(status.reason ?? '')
        ) {
          throw new Error('missing run completion or unhandled-error verdict')
        }
        if (status.reason === 'interrupted') throw new Error('Vitest run was interrupted')
        const succeeded = report.success && status.reason === 'passed' && status.errors.length === 0
        const testResults = [...report.testResults]
        for (const slow of slowestTests(report.testResults)) {
          console.log(
            `    slow under coverage: ${pkgName} "${slow.name}" ${(slow.ms / 1000).toFixed(1)}s`,
          )
        }
        if (status.errors.length) {
          testResults.push({
            assertionResults: status.errors.map((error) => ({
              fullName: `Unhandled ${error.name}`,
              status: 'failed',
              failureMessages: [error.message],
            })),
          })
        }
        if (
          execution.code !== 0 ||
          !succeeded ||
          (report.numFailedTests ?? 0) > 0 ||
          (report.numFailedTestSuites ?? 0) > 0 ||
          (report.numRuntimeErrorTestSuites ?? 0) > 0
        ) {
          // Compact the file for the existing parser; omit the large coverage map.
          execution.output += `\n${JSON.stringify({ testResults, success: succeeded, numFailedTests: report.numFailedTests, numFailedTestSuites: report.numFailedTestSuites, numRuntimeErrorTestSuites: (report.numRuntimeErrorTestSuites ?? 0) + status.errors.length })}`
        }
      } catch (error) {
        execution.error = `fresh Vitest JSON report could not be read: ${String(error)}`
      }
    }
    return classifyCoverageExecution(execution, pkgName, threshold)
  } finally {
    rmSync(reportDir, { recursive: true, force: true })
  }
}

/** A test at or above this duration under coverage is named in the log. */
export const SLOW_TEST_LOG_MS = 5000

/**
 * The slowest tests of one package's coverage run, from vitest's JSON report.
 *
 * A test's duration under coverage, with four packages sharing the runner, is
 * several times its duration in the Test cells, and a timeout is the first
 * anyone hears of it (the charts M4 fuzz: 2s uninstrumented, over 60s here).
 * The log line is the measurement a derived timeout needs. It names at most
 * `limit` tests at or above `minMs` (a quarter of the shared 20s default), so
 * a healthy package prints nothing.
 */
export function slowestTests(
  testResults: readonly unknown[],
  minMs: number = SLOW_TEST_LOG_MS,
  limit = 3,
): Array<{ name: string; ms: number }> {
  const slow: Array<{ name: string; ms: number }> = []
  for (const file of testResults) {
    const assertions = (file as { assertionResults?: unknown }).assertionResults
    if (!Array.isArray(assertions)) continue
    for (const assertion of assertions) {
      const { fullName, duration } = assertion as { fullName?: unknown; duration?: unknown }
      if (typeof fullName !== 'string' || typeof duration !== 'number') continue
      if (duration >= minMs) slow.push({ name: fullName, ms: duration })
    }
  }
  return slow.sort((a, b) => b.ms - a.ms).slice(0, limit)
}

/** Incomplete executions cannot establish coverage, even if a summary printed. */
export function classifyCoverageExecution(
  execution: CoverageExecution,
  pkgName: string,
  threshold: number,
): CoverageResult | CoverageProblem {
  const { output: stdout, code, signal, timedOut, error } = execution
  if (timedOut || error || signal) {
    return {
      package: pkgName,
      kind: 'unparseable',
      timedOut,
      error:
        error ??
        `${timedOut ? 'coverage deadline exceeded; ' : ''}` +
          `child ended with exit=${code ?? 'null'} signal=${signal ?? 'none'}`,
      outputTail: tailOf(stdout),
    }
  }
  const outcome = parseCoverageOutput(stdout)
  // A non-zero exit with named test failures is its OWN outcome — even
  // when the summary parsed. Without this branch, `reportOnFailure` would
  // quietly LAUNDER a main-branch test failure into a green coverage row
  // (the Test cells run the same specs uninstrumented, so a failure that
  // only reproduces under coverage load would vanish entirely).
  // An all-green report and an explicit coverage-threshold diagnostic can
  // explain exit 1. Other nonzero exits cannot establish coverage. This gate
  // applies its own declared/ratcheted floors to threshold-only measurements.
  const failures = extractVitestFailures(stdout)
  if (failures && failures.length > 0) {
    const named = failures
      .slice(0, 3)
      .map((f) => `"${f.name}"${f.message ? ` — ${f.message}` : ''}`)
      .join('; ')
    const measuredNote =
      outcome.kind === 'measured'
        ? ` Coverage WAS measured (${outcome.statements}% stmts / ${outcome.branches}% branch).`
        : ''
    return {
      package: pkgName,
      kind: 'tests-failed',
      timedOut: false,
      failedTests: failures,
      error:
        `${failures.length} test(s) FAILED under the coverage run (exit=${code ?? 'null'}): ` +
        `${named}${failures.length > 3 ? `; +${failures.length - 3} more` : ''}.${measuredNote}`,
      outputTail: tailOf(stdout),
    }
  } else if (
    code !== 0 &&
    !(
      code === 1 &&
      failures !== null &&
      /ERROR: Coverage for .+ does not meet .+ threshold/.test(stdout)
    )
  ) {
    // A parsed percentage cannot explain an unknown process failure. Only a
    // fresh all-green report plus Vitest's threshold diagnostic is eligible.
    return {
      package: pkgName,
      kind: 'unparseable',
      timedOut: false,
      error: `child ended with exit=${code ?? 'null'} without a proven threshold-only failure`,
      outputTail: tailOf(stdout),
    }
  } else if (outcome.kind === 'measured') {
    return {
      package: pkgName,
      statements: outcome.statements,
      branches: outcome.branches,
      functions: outcome.functions,
      lines: outcome.lines,
      pass: outcome.statements >= threshold,
      threshold,
      // Filled by the caller, which owns the declared-threshold policy.
      shortfalls: [],
    }
  } else {
    // How the child ENDED is the first diagnostic for an unparseable run.
    // A signal or a deadline already returned above (`timedOut || error ||
    // signal`), so by here the child exited on its own: the signal is always
    // none, and a SIGKILL/137 — the runner OOM-killing the coverage remap,
    // which reads as "printed the json report, then nothing" (main run
    // 30922462710) — was named by that earlier branch.
    return {
      package: pkgName,
      kind: outcome.kind,
      timedOut,
      error: `child ended with exit=${code ?? 'null'} signal=none`,
      outputTail: tailOf(stdout),
    }
  }
}

interface PackageInfo {
  dir: string
  name: string
  threshold: number
  branchThreshold: number
}

/**
 * Every instrumentable TypeScript source a package carries (tests excluded).
 *
 * `isTestPath` is the repo's single definition of a test path, shared with
 * `check-changeset-required` and `check-diagnose-catalog` — so this cannot
 * drift into disagreeing with them about what counts as source.
 */
function instrumentableSources(pkgDir: string): string[] {
  const srcDir = join(pkgDir, 'src')
  if (!existsSync(srcDir)) return []
  const out: string[] = []
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules') continue
        walk(full)
      } else if (/\.tsx?$/.test(entry.name) && !isTestPath(full)) {
        out.push(full)
      }
    }
  }
  walk(srcDir)
  return out
}

/**
 * A package whose `test` script does not run vitest.
 *
 * The four `@pyreon/native-{runtime,router}-{swift,kotlin}` packages ship
 * Swift/Kotlin SOURCE consumed by SPM and Gradle. Their `test` script runs
 * `swift test` / `verify-kotlin.ts`, and they contain ZERO TypeScript — so a
 * JS coverage pass over them measures 0/0 files. This gate rightly refuses to
 * call 0/0 a pass, but for these packages "measured nothing" is the TRUTH
 * rather than a failure: there is no JS to cover, and their real gate is the
 * Swift/Kotlin toolchain plus the device jobs.
 *
 * Two things make this a classification rather than a hole:
 *
 * 1. The discriminator is the CONFIG FILE, never a name list. A package that
 *    runs vitest has a `vitest.config.ts`; one that doesn't, doesn't. A name
 *    list would need editing every time a package is added, and the edit that
 *    gets forgotten is the one that hides a package.
 * 2. The claim is VERIFIED, not trusted. A package with no vitest config that
 *    nonetheless carries instrumentable TypeScript is a REAL hole — someone
 *    shipped JS with no suite wired — and is reported as a problem instead of
 *    skipped. Checking a skip list in only one direction is exactly how it
 *    rots into a place where packages hide.
 */
export function classifyNonVitestPackage(
  pkgDir: string,
): { kind: 'vitest' } | { kind: 'no-js'; sources: 0 } | { kind: 'unwired'; sources: number } {
  if (existsSync(join(pkgDir, 'vitest.config.ts'))) return { kind: 'vitest' }
  const sources = instrumentableSources(pkgDir)
  return sources.length === 0
    ? { kind: 'no-js', sources: 0 }
    : { kind: 'unwired', sources: sources.length }
}

/** Packages skipped because they run no vitest at all, for the report. */
const nonVitestPackages: string[] = []
/** Packages with TypeScript source but NO vitest config — a real hole. */
const unwiredPackages: { name: string; sources: number }[] = []

/** Collect all testable packages. */
function collectPackages(): PackageInfo[] {
  const packages: PackageInfo[] = []

  for (const dir of PACKAGE_DIRS) {
    if (!existsSync(dir)) continue
    const entries = readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => join(dir, d.name))

    for (const pkgDir of entries) {
      const pkgJson = join(pkgDir, 'package.json')
      if (!existsSync(pkgJson)) continue

      const pkg = JSON.parse(readFileSync(pkgJson, 'utf-8'))
      if (!pkg.scripts?.test) continue
      if (pkg.scripts.test.startsWith('echo')) continue // skip placeholder scripts

      const classified = classifyNonVitestPackage(pkgDir)
      if (classified.kind === 'no-js') {
        nonVitestPackages.push(pkg.name)
        continue
      }
      if (classified.kind === 'unwired') {
        unwiredPackages.push({ name: pkg.name, sources: classified.sources })
        continue
      }

      packages.push({
        dir: pkgDir,
        name: pkg.name,
        threshold: getPackageThreshold(pkgDir),
        branchThreshold: getPackageBranchThreshold(pkgDir),
      })
    }
  }

  return packages
}

/** Run packages with bounded concurrency using async spawn. */
async function runWithConcurrency(
  packages: PackageInfo[],
): Promise<{
  results: CoverageResult[]
  problems: CoverageProblem[]
  staleDeclarations: string[]
}> {
  const results: CoverageResult[] = []
  const problems: CoverageProblem[] = []
  const staleDeclarations: string[] = []
  const queue = [...packages]

  async function worker() {
    while (queue.length > 0) {
      const pkg = queue.shift()
      if (!pkg) break

      const started = performance.now()
      const wallStarted = Date.now()
      console.log(`  Starting coverage: ${pkg.name} at ${new Date(wallStarted).toISOString()}`)

      // Every progress/result line names its package, even with four workers.
      //
      // This was a newline-less `Testing <name>...` followed by the result in
      // a separate log after the await. With four workers that interleaves:
      // worker A opens a line, worker B opens another, then A's percentage
      // lands on B's line — so the log confidently attributes one package's
      // number to a different package. Reading it during this very change,
      // `@pyreon/atlas`'s 79.72% appeared beside `@pyreon/zero`, which reads
      // as a real finding about entirely the wrong package.
      const outcome = await runCoverage(pkg.dir, pkg.name, pkg.threshold)
      console.log(
        `  Finished coverage: ${pkg.name} (${((performance.now() - started) / 1000).toFixed(1)}s active; ${((Date.now() - wallStarted) / 1000).toFixed(1)}s wall) at ${new Date().toISOString()}`,
      )
      if ('statements' in outcome) {
        // Compare the three metrics the gate used to ignore. Done HERE rather
        // than inside runCoverage so the measurement stays a pure function of
        // the child process and the POLICY lives in one place.
        outcome.shortfalls = findShortfalls(
          {
            statements: outcome.statements,
            branches: outcome.branches,
            functions: outcome.functions,
            lines: outcome.lines,
          },
          declaredThresholdsFor(pkg.dir),
          BASELINE_FLOORS[pkg.name],
        )
        results.push(outcome)
        const regressed = outcome.shortfalls.filter((s) => s.regressed)
        const mark = coverageResultStatus(outcome)
        console.log(`  ${pkg.name}: ${outcome.statements}% ${mark}`)
        for (const s of regressed) {
          console.log(
            `    \u274c ${s.metric} ${s.measured}% is BELOW its ratchet floor ${s.floor}% ` +
              `(package declares ${s.declared}%)`,
          )
        }
        for (const s of outcome.shortfalls.filter((sf) => !sf.regressed)) {
          console.log(`    \u26a0\ufe0f ${formatCoverageShortfall(pkg.name, s)}`)
        }
        if (NO_INSTRUMENTABLE_SOURCE[pkg.name]) {
          // The declaration has gone stale: the package now HAS measurable
          // source, so the exemption is hiding a real threshold. Without this
          // the entry would quietly outlive its reason \u2014 which is the same rot
          // that made this gate worth fixing in the first place.
          staleDeclarations.push(pkg.name)
        }
      } else if (outcome.kind === 'empty' && NO_INSTRUMENTABLE_SOURCE[pkg.name]) {
        // Declared to have nothing to instrument \u2014 its tests still ran.
        console.log(`  ${pkg.name}: \u2014 (no instrumentable source, by declaration)`)
      } else {
        problems.push(outcome)
        const why =
          outcome.kind === 'empty'
            ? 'MEASURED NOTHING'
            : outcome.kind === 'tests-failed'
              ? `${outcome.failedTests?.length ?? '?'} TEST(S) FAILED`
              : outcome.timedOut
                ? 'TIMED OUT'
                : 'NO COVERAGE OUTPUT'
        console.log(`  ${pkg.name}: \u274c ${why}`)
        // Preserve actionable diagnostics even if a later suite or the job
        // deadline prevents the final table from being printed.
        console.log(describeProblem(outcome))
      }
    }
  }

  // Nested-build packages run AFTER the pool drains, one at a time — see
  // SERIAL_PACKAGES. Partitioning the queue rather than lowering CONCURRENCY
  // globally keeps the other packages parallel while bounding the memory
  // peak to one nested-build suite. A run of both must budget for BOTH phases;
  // ci-main.yml measures them in two jobs.
  const serial = queue.filter((p) => SERIAL_PACKAGES.has(p.name))
  const parallel = queue.filter((p) => !SERIAL_PACKAGES.has(p.name))
  queue.length = 0
  queue.push(...parallel)

  const workers = Array.from({ length: Math.min(CONCURRENCY, queue.length) }, () => worker())
  await Promise.all(workers)

  if (serial.length > 0) {
    console.log(`\n  (${serial.length} nested-build package(s) run serially — see SERIAL_PACKAGES)`)
    queue.push(...serial)
    await worker()
  }

  return { results, problems, staleDeclarations }
}

/**
 * Explain a package whose coverage could not be established, and say what to
 * do about it. The `empty` case is the one that has burned three packages now
 * (`@pyreon/store` #2167, `@pyreon/runtime-server`, `@pyreon/config`), and the
 * old gate reported it as `0% statements (need 95%)` \u2014 which reads as "write
 * some tests" when in fact the tests exist and pass, and the real problem is
 * that not one file was handed to the instrumenter.
 */
export function describeProblem(p: CoverageProblem): string {
  if (p.kind === 'empty') {
    return (
      `${p.package}: coverage ran and measured ZERO files ( 0/0 ).\n` +
      `    This is a MEASUREMENT failure, not a coverage failure \u2014 the tests may all pass.\n` +
      `    Almost always: the package's logic lives in src/index.ts, which the shared\n` +
      `    vitest config excludes as a re-export barrel. Fix by setting\n` +
      `    \`includeIndexInCoverage: true\` in the package's vitest.config.ts.`
    )
  }
  if (p.kind === 'tests-failed') {
    // `STACK_TRACE_ERROR` with no assertion text is a DEAD WORKER, not a failed
    // assertion — vitest attributes it to whichever spec was in flight, which
    // is reliably the longest-running one in the package. Telling the reader to
    // "deflake the NAMED test" then sends them at an innocent spec: this gate
    // has done exactly that once already, naming `strip-equivalence` when the
    // real cause was a 3.9 GB build under a 4-way-parallel job, and named the
    // same spec again on 2026-08-28.
    const deadWorker = /STACK_TRACE_ERROR/.test(p.error ?? '')
    if (deadWorker) {
      return (
        `${p.package}: ${p.error ?? 'tests failed under the coverage run'}\n` +
        `    \u26a0 STACK_TRACE_ERROR with no assertion text means the WORKER DIED \u2014 almost\n` +
        `    always out-of-memory under this job's 4-way parallelism, NOT a defect in the\n` +
        `    named spec. vitest blames whichever test was in flight, which is reliably the\n` +
        `    package's longest-running one.\n` +
        `    Attribute by measuring peak RSS per test FILE (/usr/bin/time -l bunx vitest\n` +
        `    run <file>), never by reading the name above. Do NOT re-run past it. SECOND mechanism with the IDENTICAL symptom: a per-test TIMEOUT — a vitest timeout rendered through the JSON reporter also drops its text. Discriminate by BOTH peak RSS and the spec's duration vs its effective timeout (shared default 20s): on 2026-09-06 @pyreon/loom's whole-repo scan measured ~630 MB but ran 3.6s quiet vs 26.4s under this job's 4-way load — a timeout, not OOM, and this text sent the investigation down the memory path first. A repo-size-bound spec needs an explicit DERIVED timeout; see strip-equivalence.test.ts.`
      )
    }
    return (
      `${p.package}: ${p.error ?? 'tests failed under the coverage run'}\n` +
      `    This test failed on the measured checkout. If the same spec is green in\n` +
      `    the Test cells, compare its diagnostics and coverage environment to fix\n` +
      `    the underlying cause (see testing.md "the message is the artifact"); do\n` +
      `    not re-run past it.`
    )
  }
  if (p.timedOut) {
    return (
      `${p.package}: coverage run exceeded ${timeoutFor(p.package) / 1000}s and was killed.\n` +
      `    Its thresholds were NOT enforced. Speed the suite up or revise its measurement deadline \u2014\n` +
      `    do not leave it unmeasured.`
    )
  }
  return (
    `${p.package}: produced no parseable coverage summary${p.error ? ` (${p.error})` : ''}.\n` +
    (p.outputTail
      ? `    The child printed:\n${p.outputTail
          .split('\n')
          .map((l) => `      | ${l}`)
          .join('\n')}`
      : `    Run \`bun run test -- --coverage\` in the package to see what it printed.`)
  )
}

/**
 * Enforce the floor. Returns a list of misconfigured-threshold
 * errors: any package whose configured `statements` or `branches`
 * threshold falls below the respective floor without an explicit
 * exemption, OR any exempt entry whose listed `currentStatements`/
 * `currentBranches` no longer match the actual configured thresholds
 * (drift detection — keeps the exemption list honest as packages
 * are improved).
 */
function enforceFloor(packages: PackageInfo[]): string[] {
  const errors: string[] = []
  const seenExemptions = new Set<string>()

  for (const pkg of packages) {
    const exemption = BELOW_FLOOR_EXEMPTIONS[pkg.name]
    if (exemption) {
      seenExemptions.add(pkg.name)
      const meetsFloor =
        pkg.threshold >= MINIMUM_FLOOR && pkg.branchThreshold >= MINIMUM_BRANCH_FLOOR
      if (
        exemption.currentStatements !== pkg.threshold ||
        exemption.currentBranches !== pkg.branchThreshold
      ) {
        errors.push(
          `${pkg.name}: BELOW_FLOOR_EXEMPTIONS lists currentStatements=${exemption.currentStatements}/currentBranches=${exemption.currentBranches} but vitest.config.ts has statements=${pkg.threshold}/branches=${pkg.branchThreshold}. ` +
            (meetsFloor
              ? 'Drop the exemption — package now meets both floors.'
              : `Update the exemption entry to currentStatements=${pkg.threshold}, currentBranches=${pkg.branchThreshold}.`),
        )
      }
      continue
    }
    if (pkg.threshold < MINIMUM_FLOOR) {
      errors.push(
        `${pkg.name}: configured statements threshold ${pkg.threshold}% is below MINIMUM_FLOOR (${MINIMUM_FLOOR}%) and no exemption is registered. ` +
          `Either raise the threshold in ${pkg.dir}/vitest.config.ts, or add a BELOW_FLOOR_EXEMPTIONS entry with a reason.`,
      )
    }
    if (pkg.branchThreshold < MINIMUM_BRANCH_FLOOR) {
      errors.push(
        `${pkg.name}: configured branches threshold ${pkg.branchThreshold}% is below MINIMUM_BRANCH_FLOOR (${MINIMUM_BRANCH_FLOOR}%) and no exemption is registered. ` +
          `Either raise the threshold in ${pkg.dir}/vitest.config.ts, or add a BELOW_FLOOR_EXEMPTIONS entry with a reason.`,
      )
    }
  }

  // Stale exemptions — listed but the package no longer exists.
  for (const exemptName of Object.keys(BELOW_FLOOR_EXEMPTIONS)) {
    if (!seenExemptions.has(exemptName)) {
      errors.push(
        `${exemptName}: BELOW_FLOOR_EXEMPTIONS entry is stale (no matching package). Remove it.`,
      )
    }
  }

  return errors
}

// ─── Main ──────────────────────────────────────────────────────────────────

/**
 * Run the gate only when this file IS the process entry.
 *
 * Without this, importing the module for its pure helpers RUNS the whole gate:
 * under vitest the cwd is the importing package, so no `packages/*` directory
 * resolves, every exemption looks stale, and the import dies on `process.exit(1)`
 * before a single test executes.
 *
 * `import.meta.main` is Bun-and-Node-≥24.2 only, so it is a hint, not the test —
 * the repo hit exactly that with `@pyreon/mcp`'s bin, which started nothing
 * under Node LTS. Falling back to comparing the resolved entry path keeps this
 * working on every runtime.
 */
// The reasoning above now lives ONCE, in `./is-entry` — a second copy of a
// subtle runtime check is a drift source, and this file's copy was already being
// re-derived by hand elsewhere.
const isEntry = isModuleEntry(import.meta)

if (!isEntry) {
  // Imported for `parseCoverageOutput` — export surface only, no gate.
} else {

const isCI = !!process.env.CI
const isFloorOnly = process.argv.includes('--floor-only')

/**
 * `--only a,b` restricts the run to named packages.
 *
 * This exists so coverage can be enforced at PR time for the packages a PR
 * actually touches. Full measurement ordinarily lands on main; that cadence is why
 * this gate has now rotted twice inside a month: nothing measures coverage
 * while a change is still reviewable, so drift lands freely and surfaces on
 * main, where a red gate blocks nobody and gets re-run past.
 */
const onlyArg = process.argv.find((a) => a.startsWith('--only='))
const skipArg = process.argv.find((a) => a.startsWith('--skip='))
const onlyNames = onlyArg ? parseNameList(onlyArg.slice('--only='.length)) : null
deadlineOverrideMs = parseDeadlineMinutes(
  process.argv.find((a) => a.startsWith('--deadline-minutes=')),
)
const isBounded = deadlineOverrideMs !== null

const allPackages = collectPackages()
const selection = selectPackages(allPackages, onlyArg ?? null, skipArg ?? null)
const packages = selection.selected
if (selection.skipped.length > 0) {
  // Name the omission so a smaller table is never mistaken for a full one.
  console.log(`  Skipped by --skip (measured by their own job): ${selection.skipped.join(', ')}`)
}
if (selection.unknownSkips.length > 0) {
  // A `--skip` naming nothing is a misconfiguration, not a no-op: the
  // package the caller meant to move to its own job is still in THIS run.
  console.error(
    `[check-coverage] FAILED — --skip names no testable workspace: ${selection.unknownSkips.join(', ')}`,
  )
  process.exit(1)
}

if (onlyNames && packages.length === 0) {
  // Nothing to measure is a legitimate outcome here (a docs-only PR), but say
  // so explicitly rather than printing an empty table that reads like a pass.
  console.log(
    `\n\u2705 Coverage (affected): no packages from --only matched a testable workspace ` +
      `(${[...onlyNames].join(', ') || 'none given'}) — nothing to measure.\n`,
  )
  process.exit(0)
}

// Enforce the floor BEFORE running coverage so misconfigured
// thresholds surface even if coverage execution times out / skips.
const floorErrors = enforceFloor(allPackages)
if (floorErrors.length > 0) {
  console.error(
    `\n❌ Coverage floor violations (MINIMUM_FLOOR=${MINIMUM_FLOOR}% statements, ` +
      `MINIMUM_BRANCH_FLOOR=${MINIMUM_BRANCH_FLOOR}% branches):\n`,
  )
  for (const err of floorErrors) console.error('  - ' + err)
  console.error(
    '\nFix by either raising the package threshold in vitest.config.ts ' +
      'or by adding a BELOW_FLOOR_EXEMPTIONS entry with a reason. See ' +
      'scripts/check-coverage.ts for the canonical list.\n',
  )
  process.exit(1)
}

// P3a — floor-only mode: pure config gate, no test execution. Used as
// the PR-time fast path; infrastructure PRs also execute the full gate.
if (isFloorOnly) {
  console.log(
    `\n✅ Floor-config check passed (${packages.length} packages, ` +
      `MINIMUM_FLOOR=${MINIMUM_FLOOR}% / MINIMUM_BRANCH_FLOOR=${MINIMUM_BRANCH_FLOOR}%, ` +
      `${Object.keys(BELOW_FLOOR_EXEMPTIONS).length} exemptions current).\n` +
      `Full coverage runs on push:main and coverage-infrastructure PRs.\n`,
  )
  process.exit(0)
}

// Preflight ONCE, loudly. A node-less environment (or a missing vitest
// entry) must fail here with a sentence, not as 72 per-package
// "NO COVERAGE OUTPUT" rows a reader has to reverse-engineer.
const nodeVersion = (() => {
  const nodeCheck = spawnSync('node', ['--version'], { encoding: 'utf8' })
  if (nodeCheck.error || nodeCheck.status !== 0) {
    console.error(
      '[check-coverage] FAILED — `node` is not runnable in this environment. ' +
        'Coverage REQUIRES node: @vitest/coverage-v8 drives the V8 profiler through ' +
        "node:inspector, which bun does not implement ('Coverage APIs are not supported'). " +
        'Install node (CI: pass node-version to setup-pyreon).',
    )
    process.exit(1)
  }
  if (!existsSync(VITEST_ENTRY)) {
    console.error(
      `[check-coverage] FAILED — vitest entry not found at ${VITEST_ENTRY}. ` +
        'Run from the workspace root after `bun install`.',
    )
    process.exit(1)
  }
  return nodeCheck.stdout.trim()
})()

const missingBinaries = missingNativeBinaries(
  packages.map((p) => p.name),
  (rel) => existsSync(join(import.meta.dirname, '..', rel)),
)
if (missingBinaries.length > 0) {
  for (const msg of missingBinaries) console.error(`[check-coverage] FAILED — ${msg}`)
  process.exit(1)
}

console.log(
  `\nRunning coverage for ${packages.length} packages (${CONCURRENCY} parallel, vitest under node ${nodeVersion})...\n`,
)

const { results, problems, staleDeclarations } = await runWithConcurrency(packages)
const sorted = results.sort((a, b) => a.package.localeCompare(b.package))
const sortedProblems = problems.sort((a, b) => a.package.localeCompare(b.package))
const hasFailures =
  sorted.some(isFailingResult) ||
  sortedProblems.length > 0 ||
  staleDeclarations.length > 0 ||
  unwiredPackages.length > 0
const exitCode = coverageExitCode({
  failingResults: sorted.some(isFailingResult),
  problems: sortedProblems,
  otherFailures: staleDeclarations.length > 0 || unwiredPackages.length > 0,
  bounded: isBounded,
})

// Build report
const reportLines: string[] = [
  '',
  '## Coverage Report',
  '',
  '| Package | Stmts | Branch | Funcs | Lines | Threshold | Status |',
  '|---------|-------|--------|-------|-------|-----------|--------|',
]

for (const r of sorted) {
  // A row must not read \u2705 while the run fails. Before the declared-metric
  // comparison existed this was `r.pass` alone, so a package failing on a
  // ratcheted metric printed a green row beside a red gate.
  const status = coverageResultStatus(r)
  reportLines.push(
    `| ${r.package} | ${r.statements}% | ${r.branches}% | ${r.functions}% | ${r.lines}% | ${r.threshold}% | ${status} |`,
  )
}

// Unmeasured packages appear in the SAME table. Before this they were printed
// once mid-run and then dropped \u2014 so a package whose thresholds were never
// enforced looked exactly like a package that did not exist.
for (const p of sortedProblems) {
  const what =
    p.kind === 'empty'
      ? 'MEASURED NOTHING'
      : p.kind === 'tests-failed'
        ? 'TESTS FAILED'
        : p.timedOut
          ? 'TIMED OUT'
          : 'NO OUTPUT'
  reportLines.push(`| ${p.package} | \u2014 | \u2014 | \u2014 | \u2014 | \u2014 | \u274c ${what} |`)
}

const knownShortfalls = sorted.flatMap((r) =>
  r.shortfalls.filter((sf) => !sf.regressed).map((sf) => formatCoverageShortfall(r.package, sf)),
)
if (knownShortfalls.length > 0) {
  reportLines.push('', '\u26a0\ufe0f Declared coverage targets still unmet:', '', ...knownShortfalls.map((s) => `- ${s}`))
}

if (sortedProblems.length > 0) {
  reportLines.push(
    '',
    `\u274c ${sortedProblems.length} package(s) could not be measured \u2014 their thresholds were NOT enforced:`,
    '',
    ...sortedProblems.map((p) => `  ${describeProblem(p)}`),
  )
}

if (nonVitestPackages.length > 0) {
  // Visible, never silent: a skipped package must be nameable from the report,
  // or "not measured" is indistinguishable from "measured and fine" — the
  // exact confusion this gate exists to remove.
  reportLines.push(
    '',
    `\u2139\ufe0f  ${nonVitestPackages.length} package(s) run no vitest and carry no TypeScript, ` +
      `so a JS coverage percentage is not a signal for them:`,
    ...nonVitestPackages
      .slice()
      .sort()
      .map((n) => `  ${n} — ships Swift/Kotlin source; gated by its own toolchain + the device jobs.`),
  )
}

if (unwiredPackages.length > 0) {
  reportLines.push(
    '',
    `\u274c ${unwiredPackages.length} package(s) have TypeScript source but NO vitest.config.ts — ` +
      `their coverage is not measured by anything:`,
    ...unwiredPackages
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(
        (p) =>
          `  ${p.name}: ${p.sources} instrumentable source file(s), no vitest config. ` +
          `Add one (see @pyreon/vitest-config), or the package ships JS nothing measures.`,
      ),
  )
}

if (staleDeclarations.length > 0) {
  reportLines.push(
    '',
    `\u274c ${staleDeclarations.length} NO_INSTRUMENTABLE_SOURCE declaration(s) are STALE — ` +
      `these packages now have measurable source, so the exemption is hiding a real threshold:`,
    ...staleDeclarations.map(
      (n) => `  ${n}: remove its NO_INSTRUMENTABLE_SOURCE entry in scripts/check-coverage.ts.`,
    ),
  )
}

reportLines.push('', coverageRunSummary(sorted, hasFailures))

const report = reportLines.join('\n')
console.log(report)

// CI: write GitHub Actions annotations and step summary
if (isCI) {
  for (const r of sorted) {
    const annotation = coverageErrorAnnotation(r)
    if (annotation) console.log(`::error::${annotation}`)
    for (const sf of r.shortfalls.filter((s) => !s.regressed)) {
      // Statements below the hard threshold is an ERROR above, not a warning.
      if (sf.metric === 'statements' && !r.pass) continue
      console.log(`::warning::${formatCoverageShortfall(r.package, sf)}`)
    }
  }
  for (const p of sortedProblems) {
    // A bounded attempt that only ran out of time is the caller's to handle
    // (exit 3): an error annotation would mark a job red that then passes.
    const level = exitCode === COVERAGE_EXIT_DEADLINE_ONLY ? 'warning' : 'error'
    console.log(`::${level}::${describeProblem(p).replace(/\n\s*/g, ' ')}`)
  }

  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + '\n')
  }
}

if (hasFailures) {
  process.exit(exitCode)
}

} // end `isEntry` gate
