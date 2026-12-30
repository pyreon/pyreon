#!/usr/bin/env bun
/**
 * validate-fast — run every CI gate that takes < 30 seconds locally.
 *
 * The pre-push hook runs lint + affected-typecheck + affected-tests.
 * Those catch most regressions but miss the gates that have repeatedly
 * tripped freshly-pushed PRs:
 *
 *   - check-doc-claims      (AGENTS.md doc page count drifted)
 *   - check-docs-content-drops (a docs page renders with text MISSING)
 *   - check-multiplatform-matrix (matrix headline drifted from its own table)
 *   - gen-native-crossing-table (per-package native crossing table drifted from the coverage registry)
 *   - gen-package-reexports (a package passes on another set of exports than the native compiler's table says)
 *   - check-changeset-required (no changeset for published-pkg source change)
 *   - check-diagnose-catalog (a new or edited user-visible message no ERROR_PATTERNS entry explains)
 *   - check-no-major-changesets (a `major` bump needs APPROVED_MAJOR in scripts/major-release.ts)
 *   - check-bundle-budgets   (local mode: a package that fails to bundle or has no
 *                             ceiling; over-ceiling sizes are printed, CI judges them)
 *   - check-distribution    (sideEffects / source-map invariants)
 *   - check-declarations    (published .d.ts: imports declared + strict compile)
 *   - check-esm-only        (no CJS-enabling export condition)
 *   - check-one-name        (a public type calls something by another name than the other packages do)
 *   - check-vnode-shape-tests (a package decides by an object's keys, not by the mark, that it is a VNode)
 *   - check-props-follow    (a component of a package reads a prop once, so a signal behind it does nothing)
 *   - check-lasting-hooks   (a `use…` makes something that a body which runs again would make anew)
 *   - check-shipped-src-imports (no shipped file imports a src/ the publish strips)
 *   - check-export-entries  (subpath export has a build entry — release-build guard)
 *   - check-release-readiness (publishConfig.access / fixed-group coverage)
 *   - check-manifest-depth  (LOCKED package density regressed)
 *   - check-manifest-examples (a manifest api[].example no longer typechecks vs the shipped export)
 *   - check-manifest-since  (a manifest `since` is not a version its package was published at, or a `'next'`
 *                            sentinel the Version PR's rewrite cannot reach or already missed)
 *   - check-client-bundle-node-imports (node: import leaked into client entry)
 *   - check-ios-signing-policy (unsigned test step -> CI-only Keychain denial; xcodebuild without -derivedDataPath)
 *   - check-shared-source-deps (tri-target shared source unbuildable for web)
 *   - check-native-srcdirs-drift (an example's Gradle srcDirs disagree with `wire`)
 *   - check-lathe-fresh     (committed generated client drifted from its OpenAPI spec)
 *   - check-mcp-docs        (MCP tool added without docs/src/content/docs/mcp.md section)
 *   - loom-scan             (dependency-fabric errors: phantom deps, runtime cycles, drift)
 *   - check-advisory-comment-steps (advisory PR-comment step that can turn a check red)
 *   - check-main-red-watchlist (a workflow the red-default-branch alarm does not watch)
 *   - check-workflow-triggers (a PR workflow without superseded-run cancellation, or a draft skip with no ready_for_review)
 *   - check-leak-ratchet    (a leak-class finding grew above its committed baseline)
 *   - check-counter-catalog (a dev counter emitted with no COUNTERS.md row, or a stale row)
 *   - check-scripts-typecheck (a script in scripts/ has a tsc diagnostic: a broken import or a type error)
 *   - check-e2e-webservers  (an e2e webServer waits for a port it does not open itself)
 *   - check-zero-feature-coverage (a documented zero feature has no real-build test)
 *   - check-breaking-changeset-codemod (a zero minor changeset lacks an `Upgrade:` line)
 *   - check-lint-ratchet    (oxlint warn-finding count grew above baseline)
 *   - check-multiplatform-tier (published pkg without a declared multiplatform story)
 *   - check-stability-tier  (published pkg tier, README status, stable→experimental deps, meta, @deprecated)
 *   - check-support-matrix  (engines.node, native platform floors and the documented support matrix agree)
 *   - check-native-coverage (an app-runtime pkg that should cross to native regressed)
 *   - check-native-golden   (the native compiler's emitted Swift/Kotlin changed for the golden corpus)
 *   - check-compiler-boundary (library knowledge inside a compiler grew above its committed baseline)
 *   - check-native-plugin-types (a library-owned plugin names a Swift/Kotlin type nothing declares)
 *   - check-pyreon-lint-ratchet (@pyreon/lint advisory-finding count over framework src grew above baseline)
 *     — the same run also gates readable-baseline.json: a file gained a `readable` style finding
 *   - check-readable-oxlint-ratchet (a file gained a finding of @pyreon/lint/oxlint/readable.json)
 *   - check-site-design     (pyreon.dev: a docs/src file gained a design-token literal, a styled
 *                            component outside the kit, a kit-boundary break, a gallery gap or an a11y gap)
 *   - check-krausest-entry  (the staged js-framework-benchmark entry drifted from upstream's rules)
 *   - gen-docs --check      (manifest edited but generated files stale)
 *   - check-generated-fresh (the OTHER half of the pair: `anti-patterns.md` /
 *                            manifest edits leave the docs-site reference,
 *                            troubleshooting and examples pages stale)
 *
 * 79 gates, ~4-15s warm on an unloaded machine. The point is: catch ALL the
 * cheap-to-detect failures locally with ONE command before pushing.
 *
 * That number is worth keeping honest, because it is what decides whether
 * people run this or reach for `--no-verify`. It was ~19s until two changes:
 * `check-manifest-examples` stopped rebuilding a 3,191-file TypeScript program
 * four times per run (74% of the wall on its own), and the gates stopped
 * running one at a time.
 *
 * Run:
 *   bun run validate-fast              # all gates, exit 1 on any fail
 *   bun run validate-fast --json       # machine-readable result
 *
 * Gates run CONCURRENTLY (they are independent — see the runner below), but
 * their results print in declaration order, so the output still reads top-down.
 * `--serial` forces one-at-a-time when you need to isolate a gate.
 *
 * NOT included (too slow for "fast"):
 *   - verify-modes (~90s)
 *   - audit-types --all --strict (~15s but mostly redundant with manifest-depth)
 *   - test:e2e (3-5 min)
 *   - scaffold-smoke (~3 min)
 *   - bench:* (varies)
 *
 * Run those separately when the change actually warrants it.
 */
import { ciComplementGates } from './gate-wiring'
import { spawn } from 'node:child_process'
import { availableParallelism } from 'node:os'

interface Gate {
  name: string
  cmd: string
  /** When to skip — e.g. only run if a specific file changed. */
  skipIf?: () => boolean
}

const GATES: Gate[] = [
  { name: 'lint', cmd: 'bun run lint' },
  // The advisory ratchet excludes errors; enforce the same zero-error gate as CI.
  { name: 'lint:pyreon', cmd: 'bun run lint:pyreon' },
  // Tests intentionally permit unused callback/fixture parameters, but unused
  // imports are almost always review churn. Keep that narrower invariant hard.
  { name: 'check-unused-test-imports', cmd: 'bun scripts/check-unused-test-imports.ts' },
  { name: 'check-lint-ratchet', cmd: 'bun scripts/check-lint-ratchet.ts' },
  { name: 'check-leak-ratchet', cmd: 'bun scripts/check-leak-ratchet.ts' },
  // Every feature documented in zero.md has an e2e spec or verify-modes cell,
  // or a reasoned entry in the shrink-only uncovered allowlist.
  { name: 'check-zero-feature-coverage', cmd: 'bun scripts/check-zero-feature-coverage.ts' },
  // A new `@pyreon/zero` minor (= breaking, while 0.x) changeset says how
  // users upgrade: `Upgrade: none | codemod <id> | manual — <reason>`.
  { name: 'check-breaking-changeset-codemod', cmd: 'bun scripts/check-breaking-changeset-codemod.ts' },
  { name: 'check-multiplatform-tier', cmd: 'bun scripts/check-multiplatform-tier.ts' },
  // Published package tiers (Stable / Experimental): field, README status line,
  // dependency direction, @pyreon/meta, @deprecated → manifest removeIn.
  { name: 'check-stability-tier', cmd: 'bun scripts/check-stability-tier.ts' },
  // The support matrix (Node, Bun, browsers, iOS, Android): engines.node on every
  // published package, the SwiftPM / minSdk / deployment-target floors, and the
  // stability page + SECURITY.md all match SUPPORT_MATRIX.
  { name: 'check-support-matrix', cmd: 'bun scripts/check-support-matrix.ts' },
  // The finish-line ratchet: every app-runtime/feature-building package that
  // SHOULD cross to native either lowers clean through PMTC or ships a native
  // runtime — regressions (a snippet that starts warning, a co-source that
  // vanished) fail here. Runs the real compiler over ~22 snippets (~1-2s).
  { name: 'check-native-coverage', cmd: 'bun scripts/check-native-coverage.ts' },
  // Also gates readable-baseline.json (per-file `readable` style findings may
  // only go down) from the SAME doctor run — no second lint pass.
  { name: 'check-pyreon-lint-ratchet', cmd: 'bun scripts/check-pyreon-lint-ratchet.ts' },
  // The oxlint half of `readable` (size, complexity, depth, params, import
  // placement), frozen per file in readable-oxlint-baseline.json. ~1s.
  { name: 'check-readable-oxlint-ratchet', cmd: 'bun scripts/check-readable-oxlint-ratchet.ts' },
  // pyreon.dev's design system: per (file, rule) counts of design-token literals,
  // styled components outside the kit, kit-boundary and island-runtime breaks,
  // gallery gaps and a11y gaps in docs/src may only go down. Static, ~0.1s.
  // Contract: .agents/guides/ui-system/site-design-system.md.
  { name: 'check-site-design', cmd: 'bun scripts/check-site-design.ts' },
  // App-side line count across the reference apps — the framework's "write
  // less code" claim, ratcheted so it cannot quietly drift the wrong way.
  { name: 'check-app-loc', cmd: 'bun scripts/check-app-loc.ts' },
  // The committed create-zero e2e fixtures (examples/cpa-pw-*) equal what the
  // scaffolder emits today; a template change regenerates them in the same PR.
  { name: 'check-cpa-fixtures', cmd: 'bun scripts/scaffold-cpa-fixtures.ts --check' },
  // Every dev counter emitted in any package's src has a COUNTERS.md row and
  // every row an emitter. perf-harness's drift test enforces the same, but
  // only runs when perf-harness is in a PR's test closure; #4236 added a
  // counter that passed its own CI and turned main red.
  { name: 'check-counter-catalog', cmd: 'bun scripts/check-counter-catalog.ts' },
  // `scripts/` is not a package, so no per-package typecheck sees it: a script
  // importing a renamed or removed workspace export broke only when someone ran
  // it (bench:loom on the retired detectPeerMismatch). Fails on ANY tsc
  // diagnostic in scripts/. ~15s, the slowest gate here.
  { name: 'check-scripts-typecheck', cmd: 'bun scripts/check-scripts-typecheck.ts' },
  // Every e2e webServer owns its port: no placeholder entry waiting for a port
  // another entry's command opened (CI refuses a taken port; locally
  // reuseExistingServer hid it, #4751), no two entries on one port.
  { name: 'check-e2e-webservers', cmd: 'bun scripts/check-e2e-webservers.ts' },
  // IP: every workspace carries the root LICENSE byte-for-byte and declares
  // "license": "MIT". A published package without either ships with no stated
  // terms; an example without either is code people copy with none.
  { name: 'check-license-coverage', cmd: 'bun scripts/check-license-coverage.ts' },
  // Every tracked stylesheet closes the blocks it opens. A `}` lost in a merge
  // shipped @pyreon/calendar's styles.css with its timeline rules print-only,
  // and broke `vite build` for any app importing CSS after it.
  { name: 'check-css-balanced', cmd: 'bun scripts/check-css-balanced.ts' },
  // examples/README.md is the index of every example (curated, fixture,
  // native host, benchmark); an add, move or removal updates it in the same PR.
  { name: 'check-examples-index', cmd: 'bun scripts/check-examples-index.ts' },
  // The entry staged for krausest/js-framework-benchmark (contrib/krausest) is
  // not a workspace member, so nothing else notices when it stops meeting
  // upstream's rules: exact pins, an npm lockfile in sync with package.json,
  // the metadata block, the row markup the real compiler emits, and the same
  // row idioms as the local bench arm. Offline, ~0.1s.
  { name: 'check-krausest-entry', cmd: 'bun scripts/check-krausest-entry.ts' },
  { name: 'gen-docs --check', cmd: 'bun run gen-docs --check' },
  // The OTHER half of the generator pair. `gen-docs` regenerates llms/api-reference;
  // `gen-all.ts` regenerates the docs-site reference/troubleshooting/examples pages
  // from `anti-patterns.md` and the manifests. Running only the first leaves the
  // second stale, which is exactly what the `Docs Generated Fresh` CI job catches —
  // and it caught it FOUR times in one day, each costing a CI round trip, because
  // validate-fast checked one half and not the other. 0.3s.
  { name: 'check-generated-fresh', cmd: 'bun docs/scripts/check-generated-fresh.ts' },
  { name: 'check-doc-claims', cmd: 'bun scripts/check-doc-claims.ts' },
  { name: 'check-docs-content-drops', cmd: 'bun scripts/check-docs-content-drops.ts' },
  // The multiplatform capability matrix's headline must equal its own table's
  // Σ(weight × fraction) — the page once carried three disagreeing self-ratings.
  { name: 'check-multiplatform-matrix', cmd: 'bun scripts/check-multiplatform-matrix.ts' },
  { name: 'gen-native-crossing-table', cmd: 'bun scripts/gen-native-crossing-table.ts --check' },
  // Which package declares each export the packages pass on: the native compiler lowers an export by it.
  { name: 'gen-package-reexports', cmd: 'bun packages/native/compiler/scripts/gen-package-reexports.ts --check' },
  { name: 'check-no-legacy-playground', cmd: 'bun scripts/check-no-legacy-playground.ts' },
  { name: 'check-changeset-required', cmd: 'bun scripts/check-changeset-required.ts' },
  // A new or edited user-visible message in framework source needs a matching
  // `ERROR_PATTERNS` entry (diagnose.ts). Diffs against the merge-base with
  // origin/main; skips with a line when the clone has no origin/main. The
  // `Diagnose Catalog` job in pr-gates.yml stays the required gate (it also
  // honours the skip label); this copy only moves the failure before the push
  // (#5243 went red in CI after a green local run).
  { name: 'check-diagnose-catalog', cmd: 'bun scripts/check-diagnose-catalog.ts' },
  { name: 'check-lockfile-version', cmd: 'bun scripts/check-lockfile-version.ts' },
  // A tracked file that .gitignore excludes stays tracked (the rule does not
  // apply to it), so a test artifact committed once keeps churning (#4571).
  { name: 'check-no-tracked-ignored', cmd: 'bun scripts/check-no-tracked-ignored.ts' },
  { name: 'check-no-conflict-markers', cmd: 'bun scripts/check-no-conflict-markers.ts' },
  // Pairs with the one above: having a changeset is not enough, its SEVERITY
  // must be legal for 0.x. Pure file read, milliseconds — and without it the
  // only feedback on a `major` bump is a CI round trip.
  { name: 'check-no-major-changesets', cmd: 'bun scripts/check-no-major-changesets.ts' },
  { name: 'check-bundle-budgets', cmd: 'bun scripts/check-bundle-budgets.ts' },
  { name: 'check-distribution', cmd: 'bun scripts/check-distribution.ts' },
  // Every bare import a published entry reaches (through its built lib) must be declared: an optional peer imported by the root
  // entry crashes a clean install on load (the @pyreon/ambient / @pyreon/core failure). Reads lib/, like check-bundle-budgets.
  { name: 'check-app-components', cmd: 'bun scripts/check-app-components.ts' },
  { name: 'check-declared-imports', cmd: 'bun scripts/check-declared-imports.ts' },
  // The compiler knows the components of our packages that are a form field by name.
  { name: 'check-field-components', cmd: 'bun scripts/check-field-components.ts' },
  { name: 'check-declarations', cmd: 'bun scripts/check-declarations.ts' },
  { name: 'check-esm-only', cmd: 'bun scripts/check-esm-only.ts' },
  // `pending`, `error`, `by`, `dispose`, `…Ms`: what one package calls a thing, all of them do.
  { name: 'check-one-name', cmd: 'bun scripts/check-one-name.ts' },
  // A plain object is text whatever its keys are, which holds only while every package asks core's shared VNode tests.
  { name: 'check-vnode-shape-tests', cmd: 'bun scripts/check-vnode-shape-tests.ts' },
  // `class={wide() ? 'wide' : ''}` follows its signal in every component that we publish.
  { name: 'check-props-follow', cmd: 'bun scripts/check-props-follow.ts' },
  // What a hook makes lasts as long as its component, also in an app from React, whose bodies run again.
  { name: 'check-lasting-hooks', cmd: 'bun scripts/check-lasting-hooks.ts' },
  { name: 'check-shipped-src-imports', cmd: 'bun scripts/check-shipped-src-imports.ts' },
  { name: 'check-export-entries', cmd: 'bun scripts/check-export-entries.ts' },
  { name: 'check-tsconfig-presets', cmd: 'bun scripts/check-tsconfig-presets.ts' },
  { name: 'check-release-readiness', cmd: 'bun scripts/check-release-readiness.ts' },
  { name: 'check-manifest-depth', cmd: 'bun scripts/check-manifest-depth.ts' },
  { name: 'check-manifest-examples', cmd: 'bun scripts/check-manifest-examples.ts' },
  { name: 'check-manifest-since', cmd: 'bun scripts/check-manifest-since.ts' },
  {
    name: 'check-client-bundle-node-imports',
    cmd: 'bun scripts/check-client-bundle-node-imports.ts',
  },
  { name: 'check-mcp-docs', cmd: 'bun scripts/check-mcp-docs.ts' },
  // Milliseconds — it reads two markdown files and one .ts, no scan. This is
  // the half of the docs problem that CANNOT be derived (semantics stay
  // hand-written); the gate makes the one checkable claim about them, that
  // every prop name the prose cites actually exists.
  { name: 'check-prose-props', cmd: 'bun scripts/check-prose-props.ts' },
  { name: 'check-native-runtime-parity', cmd: 'bun scripts/check-native-runtime-parity.ts' },
  // Every native lifecycle container (reactive start()/connect()) is either
  // auto-started by BOTH emits or explicitly registered MANUAL. Catches the
  // "never-wired class": a container whose start() nobody calls ships frozen
  // at its initial value (useOnline true / usePush / useAppState all did).
  { name: 'check-native-lifecycle-wiring', cmd: 'bun scripts/check-native-lifecycle-wiring.ts' },
  // Co-located native runtimes (@pyreon/<pkg>/native/{swift,kotlin}) left the
  // monolith's own test chains — this compiles + smoke-runs them against the
  // stub harness. Skips gracefully when kotlinc/swiftc are absent (CI Fast
  // Gates), so it protects on every local push where the toolchains exist.
  { name: 'check-native-primitive-coverage', cmd: 'bun scripts/check-native-primitive-coverage.ts' },
  { name: 'check-native-cosource', cmd: 'bun scripts/check-native-cosource.ts' },
  { name: 'check-native-srcdirs-drift', cmd: 'bun scripts/check-native-srcdirs-drift.ts' },
  // The published tarballs of the source-shipping native runtimes must be consumable
  // (#3787: a Package.swift testTarget with no shipped Tests/ broke every consumer).
  { name: 'check-native-tarballs', cmd: 'bun scripts/check-native-tarballs.ts' },
  // Refactor locks for the native compiler: emitted Swift/Kotlin must stay byte-identical across
  // the boundary refactor (golden), and library knowledge inside either compiler may only shrink.
  { name: 'check-native-golden', cmd: 'bun scripts/check-native-golden.ts' },
  { name: 'check-compiler-boundary', cmd: 'bun scripts/check-compiler-boundary.ts' },
  // A library owns its native lowering (e.g. @pyreon/hooks' native-plugin.ts); the compiler keeps a
  // GENERATED copy so zero-config transform() needs no library. Stale copy = silently old lowering.
  // Every Swift/Kotlin type a library-owned plugin names is declared in shipped sources (no phantom capability).
  { name: 'check-native-plugin-types', cmd: 'bun scripts/check-native-plugin-types.ts' },
  { name: 'check-gates-wired', cmd: 'bun scripts/check-gates-wired.ts' },
  { name: 'check-skip-guards', cmd: 'bun scripts/check-skip-guards.ts' },
  { name: 'check-component-docs', cmd: 'bun scripts/check-component-docs.ts' },
  // NOT here: `check-atlas-guide`. It MOUNTS 108 components through Vite, and
  // measured cold it costs ~48s — which would take this list from ~19s to ~66s
  // and turn the pre-push hook into something people reach for `--no-verify` to
  // avoid. A gate everyone bypasses protects nothing. It runs in CI instead
  // (`Fast Gates` → "Atlas Agent Guide"), and locally on demand via
  // `bun run atlas-guide`.
  // A workflow step that RUNS an iOS app must not disable code signing: an
  // unsigned app has no entitlements and securityd denies SecItemAdd, so any
  // Keychain use fails ONLY in CI while passing on every developer machine.
  {
    name: 'check-ios-signing-policy',
    cmd: 'bun scripts/check-ios-signing-policy.ts',
  },
  // A CI job that restores the bootstrap cache (~6 min) must budget for it.
  // Four REQUIRED gates sat at `timeout-minutes: 5`, so setup consumed the
  // whole budget and the check never ran — and a timed-out job reports
  // `cancelled`, which satisfies no required context and shows no red X. The
  // PR just sits at BLOCKED with nothing failing and nothing to fix.
  {
    name: 'check-ci-job-timeouts',
    cmd: 'bun scripts/check-ci-job-timeouts.ts',
  },
  {
    name: 'check-ci-fail-fast',
    cmd: 'bun scripts/check-ci-fail-fast.ts',
  },
  // Light PR CI (`vars.PR_CI_MODE == 'light'`) skips heavy jobs on a PR and
  // leaves them to the merge queue and main. A skip is sound only if the job
  // really runs on merge_group + push and every required context is still
  // posted in the queue; this gate pins both.
  {
    name: 'check-light-pr-ci',
    cmd: 'bun scripts/check-light-pr-ci.ts',
  },
  // Shell has no hoisting, and `bash -n` cannot see it — the script is
  // syntactically valid and the failure is ordering. A helper defined below an
  // EARLY-EXIT branch is a path no pull request exercises, so it stays green on
  // every PR and exits 127 on the first push to main.
  {
    name: 'check-workflow-shell-order',
    cmd: 'bun scripts/check-workflow-shell-order.ts',
  },
  // A bare `timeout` is the uutils rewrite on Ubuntu 26.04, which cannot kill a process group: a surviving grandchild
  // keeps a `| tee` open and the step hangs to the job's kill, uploading no logs. Every bounded command goes through
  // scripts/gnu-timeout.sh.
  {
    name: 'check-gnu-timeout',
    cmd: 'bun scripts/check-gnu-timeout.ts',
  },
  // Its sibling for the OTHER language a workflow embeds. Two different actions
  // here take an input named `script:` -- the emulator runner's is shell, and
  // `actions/github-script`'s is JavaScript -- so a snippet pasted into the
  // wrong one leaves the YAML valid and dies at runtime with a SyntaxError. It
  // did: the nightly sticky-issue NOTIFIER, i.e. the thing that reports a red
  // device build, could not parse.
  {
    name: 'check-github-script-syntax',
    cmd: 'bun scripts/check-github-script-syntax.ts',
  },
  // A cache SAVE key and its RESTORE key must hash the same inputs. hashFiles()
  // is a pure function of its argument list, so two different lists can never
  // produce a matching digest — the restore just misses, silently, forever.
  // Measured cost of the drift this caught: 228 of one CI run's 401
  // runner-minutes spent rebuilding artifacts cached minutes earlier.
  {
    name: 'check-cache-key-sync',
    cmd: 'bun scripts/check-cache-key-sync.ts',
  },
  // A tri-target shared source must be buildable for the WEB target too. The
  // two native targets compile it through PMTC and never read node_modules,
  // so they stay green while the web build cannot resolve a new import —
  // which is how @pyreon/elements + @pyreon/coolgrid shipped as a red e2e
  // ~50 minutes into CI, reported as a blank page rather than a missing dep.
  // Generated client code is COMMITTED, so a spec edit without a regeneration
  // leaves the repo describing an API that no longer exists — and the stale
  // client typechecks perfectly against itself, so nothing else notices.
  // Imports the generator from source (never spawns the bin, which reads
  // `lib/` and would report a false GREEN against an unbuilt tree).
  {
    name: 'check-lathe-fresh',
    cmd: 'bun scripts/check-lathe-fresh.ts',
  },
  {
    name: 'check-shared-source-deps',
    cmd: 'bun scripts/check-shared-source-deps.ts',
  },
  // AGP's minimum Gradle vs the version native-device.yml pins. They live in
  // different files with nothing linking them, and disagreeing costs ~6
  // minutes into a native-labelled-only job for a one-line mismatch:
  // "Minimum supported Gradle version is 8.13. Current version is 8.10.2."
  {
    name: 'check-agp-gradle-lockstep',
    cmd: 'bun scripts/check-agp-gradle-lockstep.ts',
  },
  // Dogfood: the workspace's own dependency fabric, gated by @pyreon/loom.
  // Errors only (phantom deps, runtime cycles, cross-major drift, internal-
  // range lies); warnings stay advisory. ~1s over the whole repo.
  { name: 'loom-scan', cmd: 'bun packages/tools/loom/src/cli/run-scan-gate.ts' },
  {
    name: 'check-advisory-comment-steps',
    cmd: 'bun scripts/check-advisory-comment-steps.ts',
  },
  // `workflow_run` has no wildcard: a workflow missing from the alarm's list
  // can be red on the default branch with nobody told.
  {
    name: 'check-main-red-watchlist',
    cmd: 'bun scripts/check-main-red-watchlist.ts',
  },
  // Every pull_request workflow cancels its superseded runs, and a job that
  // skips drafts runs when the draft is marked ready.
  {
    name: 'check-workflow-triggers',
    cmd: 'bun scripts/check-workflow-triggers.ts',
  },
]

interface Result {
  name: string
  ok: boolean
  durationMs: number
  output: string
}

const startTotal = Date.now()
const json = process.argv.includes('--json')
const serial = process.argv.includes('--serial')
// `--ci-complement`: run ONLY the gates no GitHub workflow `run:` block
// invokes on its own (directly or through a root package.json alias).
// validate-fast is the pre-push hook's gate wall, and a hook is bypassed by
// `PYREON_SKIP_PRE_PUSH=1`, `--no-verify`, or any merge that never came
// through a local push — so a gate that lived ONLY here was enforced by
// nobody (26 of 46, 2026-09). The Fast Gates job runs this mode as one step,
// which makes "in validate-fast" mean "enforced in CI" by construction,
// without duplicating the gates ci.yml already runs.
const ciComplement = process.argv.includes('--ci-complement')

const CWD = new URL('..', import.meta.url).pathname

/**
 * Why these run CONCURRENTLY.
 *
 * The gates are independent by construction — every one of them either only
 * READS the tree, or writes somewhere no other gate touches. The four that can
 * write a shared file (`check-lint-ratchet`, `check-pyreon-lint-ratchet`,
 * `check-leak-ratchet`, `check-bundle-budgets`) do so only behind
 * `--update` / `--write-table`, which
 * this runner never passes; `check-manifest-examples` owns `.cache/manifest-
 * examples` exclusively. So there is no ordering constraint to respect, and
 * running them one at a time just serialises ~30 process startups behind one
 * long gate.
 *
 * Output ordering is preserved exactly: results are printed in DECLARATION
 * order as a cursor advances over completed gates, so the transcript reads
 * top-down the same way it always has. Concurrency changes when work happens,
 * not how it is reported.
 *
 * `--serial` restores one-at-a-time execution. Keep it: when a gate misbehaves
 * only under load, being able to take concurrency out of the picture is the
 * difference between a diagnosis and a guess.
 */
const POOL = serial ? 1 : Math.max(2, Math.min(8, (availableParallelism?.() ?? 4) - 1))

function runGate(gate: Gate): Promise<Result> {
  if (gate.skipIf?.()) {
    return Promise.resolve({ name: gate.name, ok: true, durationMs: 0, output: '(skipped)' })
  }
  return new Promise((resolveGate) => {
    const start = Date.now()
    const child = spawn('sh', ['-c', gate.cmd], { cwd: CWD, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let settled = false
    // Every exit path must resolve exactly once. A pool worker awaits this
    // promise, so an unhandled spawn failure would not fail the run — it would
    // HANG it, with no output and nothing to read. Worse than a red gate.
    const finish = (ok: boolean, text: string) => {
      if (settled) return
      settled = true
      resolveGate({ name: gate.name, ok, durationMs: Date.now() - start, output: text.trim() })
    }
    child.stdout.on('data', (c: Buffer) => (out += c))
    child.stderr.on('data', (c: Buffer) => (out += c))
    child.on('error', (err) => finish(false, `${out}\nfailed to start: ${err.message}`))
    child.on('close', (code) => finish(code === 0, out))
  })
}

const RUN: Gate[] = ciComplement
  ? ciComplementGates(GATES, new URL('../.github/workflows', import.meta.url).pathname)
  : GATES
const results: Result[] = new Array(RUN.length)

async function runAll(): Promise<void> {
  let next = 0
  // The print cursor. A gate is only printed once every gate declared before it
  // has finished, which is what keeps the output identical to the serial run.
  let printed = 0
  const flush = () => {
    if (json) return
    while (printed < RUN.length && results[printed] !== undefined) {
      const r = results[printed]!
      const time = `${(r.durationMs / 1000).toFixed(1)}s`
      console.log(`${r.ok ? '✓' : '✗'} ${r.name.padEnd(38)} ${time.padStart(7)}`)
      if (!r.ok) console.log(`\n${r.output}\n`)
      printed++
    }
  }
  const worker = async (): Promise<void> => {
    while (next < RUN.length) {
      const index = next++
      results[index] = await runGate(RUN[index]!)
      flush()
    }
  }
  await Promise.all(Array.from({ length: Math.min(POOL, RUN.length) }, worker))
}

await runAll()

const totalMs = Date.now() - startTotal
const failed = results.filter((r) => !r.ok)

if (json) {
  console.log(JSON.stringify({ ok: failed.length === 0, totalMs, results }, null, 2))
  process.exit(failed.length > 0 ? 1 : 0)
}

console.log()
if (failed.length === 0) {
  console.log(`✓ all ${results.length} gate(s) passed in ${(totalMs / 1000).toFixed(1)}s`)
  process.exit(0)
}

console.log(
  `✗ ${failed.length} of ${results.length} gate(s) failed in ${(totalMs / 1000).toFixed(1)}s`,
)
console.log()
console.log('Failed gates:')
for (const f of failed) console.log(`  - ${f.name}`)
console.log()
console.log('Fix the failures above and re-run `bun run validate-fast`. Or run a')
console.log('single gate to iterate: `bun run check-doc-claims`, `bun run gen-docs --check`, etc.')
process.exit(1)
