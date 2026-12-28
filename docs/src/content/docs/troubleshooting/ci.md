---
title: "CI / Build Gate Mistakes"
description: "Common ci / build gate mistakes in Pyreon and how to fix them."
---

> **Generated** from `.agents/rules/anti-patterns.md` (the same source as MCP `get_anti_patterns`). Each entry is a real mistake + its fix; where a detector code is listed, the linter / `pyreon doctor` / MCP `validate` catches it automatically.

### A least-squares slope over a short window reads ONE allocation step as per-cycle growth

A step of `S` bytes in the middle of `n` samples has slope `1.5·S·n/(n²−1)`, a tenth of the step at 15 samples. The nightly leak sweep was red for six nights on `domConditionalToggle-1000` at 93,675 bytes/cycle ("91 KB") against a 50,000-byte threshold: the dev component registry's two `Map`s (constant live size, 1,001 entries churned per cycle) each doubled their table once, 2 × 458,752 bytes, and nothing grew over the next 40 cycles. With one such map the same journey had sat at 47,197 bytes, 94% of the threshold. Do not raise the threshold and do not drop the journey: confirm. A container that grew by `G` bytes has `G` bytes of headroom, so a journey leaking above the threshold `τ` must grow it again within `G/τ` cycles; run `2·⌈G/τ⌉` further cycles and clear the window only when their slope is at most `τ/2` (a one-time step reads zero; a real leak, linear or amortized through a geometric container, reads at least 0.55 τ). Diagnose the same way it was found: heap snapshots before and after the step, diffed by type — a byte delta with an object-count delta of zero is one backing store growing, and its retainer names the holder. Reference: `scripts/perf/leak-verdict.ts` (`judgeHeapGrowth`), `packages/internals/test-utils/src/tests/leak-verdict.test.ts`.

---

### A green retry report hides which spec flaked

Playwright's dot reporter lists names after its `N flaky` summary without `(retry #N)` markers. Parse anchored count lines and their bounded title block, retain names without inventing retry indices, and merge them with explicit retry titles. Inspect artifacts even when jobs pass. Reference: `scripts/ci-flake-report.ts`, `ci-flake-report.test.ts`.

---

### Archiving a live compiler cache after cancellation silently loses completed work

Native workers can outlive the cancelled test step and keep renaming verdicts. GNU tar then reports `file changed as we read it`; `actions/cache/save` warns and stays green without uploading anything. Snapshot complete atomic verdict/probe JSON records to a separate directory before saving, and hydrate the live directory on restore. Exclude temporary files, binaries and symlinks; keep the archived path identical in every lane. Verify an actual saved key/cache entry, not the step conclusion. Reference: `scripts/snapshot-native-verdict-cache.ts`; regression: `packages/internals/test-utils/src/tests/snapshot-native-verdict-cache.test.ts` archives and restores a stable snapshot while a real writer continues.

---

### A published `.d.ts` that is invalid or imports an undeclared package degrades to `any` SILENTLY — the default `skipLibCheck: true` hides it from every consumer

(2026-09, `check-declarations`). Three shipped instances, all green in-repo because the workspace resolves everything and nothing compiled the OUTPUT strictly: `s.string().iso.date()` returned `any` (an inferred `{ date: (…) => this }` put polymorphic `this` in an object type literal — TS2526 in a declaration, fine in source); `@pyreon/feature` emitted `import("@tanstack/table-core")`, a package only its dependency declares; and every `@pyreon/elements` props type violated `ComponentFn<P extends Record<string, unknown>>` once instantiated, because an `interface` has no implicit index signature (source passed only because the generic hid it). **Rules: (1) a props/theme bound should be `object`, not `Record<string, unknown>` — the latter rejects every `interface`; (2) give an inferred PUBLIC export a named type when the inference mentions `this` or a transitive package; (3) a declaration-emitting package must declare every package its `.d.ts` imports.** Gate: `bun run check-declarations` (imports declared + every `types` entry compiles with `skipLibCheck: false`). Probe gotcha: on macOS `/tmp` is a symlink — list the files by REAL path or core's global JSX types load twice and report `Duplicate identifier 'Element'`.
  - **A name in a `namespace` that is also a type outside of it points at itself once built.** `namespace JSX { export type HTMLAttributes<T> = Props.HTMLAttributes<T> }` is right in the source. The build puts `Props` into the same file and drops the prefix, so the declaration reads `type HTMLAttributes<T> = HTMLAttributes<T>` (TS2456), which is `any` in an app. Write a `declare namespace` and export the name there again: `export declare namespace JSX { export type { HTMLAttributes } }`. The gate names this shape (`strictFix`).
  - **`ElementType` or `LibraryManagedAttributes` that the namespace `JSX` only exports.** TypeScript looks at both without following an export. With `export type * as JSX from './names'` the build writes `declare namespace names { export { ElementType, … } }`: TypeScript 6 crashes on the first element of the app (`Cannot read properties of undefined (reading 'get')`), and every version ignores the `defaultProps` of a class. The declaration is valid and the source is right, so only an app sees it. Declare both names in the namespace itself. `bun run check-declarations` compiles a small app in the JSX of every layer (`jsxProblems`).

---

### An entry that only holds `declare module` blocks, written by the build

The build ends every declaration it writes with `export {}`, which makes the file a module. Each `declare module '*.jpg?optimize'` in it then extends a module that does not exist, and TypeScript ignores it without a word. The app that references the entry gets TS2307 for its imports, and a strict compile of the entry itself is green.
  - Write such a file by hand as `types/<name>.d.ts`, without an import or export of its own (use `import('…').Type` inside the blocks), let `exports` name it directly as a string (`"./image-types": "./types/image-types.d.ts"`; with a conditions object the build would write over it), and list `types` in `files`. Not in `src`: publishing drops that folder.
  - A test that reads the source of the entry cannot see this. Use the entry the way an app does: `bun run check-declarations` references every such entry by its package name and imports each module it declares.
  - Reference: `scripts/check-declarations.ts` (`ambientProblems`), `packages/zero/zero/types/`.

---

### A publish-time manifest rewrite that the distribution gate never models

`scripts/publish.ts` strips the `bun` export condition and drops `src` from `files` before `npm publish`, on the premise that nothing reaches `src/` after the strip. That premise is false for `@pyreon/native-runtime-kotlin` and `@pyreon/native-router-kotlin`: they have no JS, and Gradle reads `node_modules/…/src/main/kotlin` by path, so the tarball shipped only `package.json` + README + LICENSE. The Swift twins escaped only because SwiftPM names the directory `Sources`.
  - Decide per package with a positive check (`packageBuildsToLib`: does a surviving `main`/`module`/`exports`/`bin` target point into `lib/`?), not a list of directory names.
  - A distribution gate must check what publish ships, not the workspace manifest. `check-distribution` now applies the publisher's own transform (`orphanedByPublishStrip`, sharing functions with `publish.ts`) and fails when a needed path is dropped.
  - Reference: `scripts/strip-bun-condition.ts`, `scripts/check-distribution.ts`; test `packages/internals/test-utils/src/tests/publish-manifest.test.ts`.

---

### npm's 404-on-PUT means two things; do not route it to the lenient one

Npm answers a refused publish with `404 Not Found - PUT … could not be found or you do not have permission` both for a never-published package (first publish needs a classic token plus Trusted Publisher setup) and for an existing package this workflow may not publish to. Treating both as `needsBootstrap` (warn, skip, exit 0) let a native package stay a version behind with a green release.
  - Disambiguate with an independent observation: `npm view <name> version` says whether the package exists at all. 404-on-PUT for an existing package is `failed`. A lookup that cannot answer keeps the lenient route. Pure helper: `classifyPublishFailure(stderr, existsOnNpm)` in `scripts/publish-classify.ts`.
  - A scaffolder pins `^<own version>`, never `latest`: `latest` resolves each dep independently and silently mixes versions after a partial release. See `packages/zero/create-multiplatform/src/own-version.ts`.

---

### A compile-verdict cache must cache rejections too

A compiler verdict is a pure function of the key, whether it accepts or rejects. Only a process that never answered must not be cached. Decide that structurally from the thrown error — `status` not a number, a `signal`, or a string `code` (`isTransientProcessFailure`) — never from diagnostic text. Not caching rejections made the roughly half of the native suite that asserts "does NOT compile" run cold on every PR until the cell hit its time cap. Route every validator's catch through that one helper. A cell that suddenly runs 25 minutes with the cache restored is a key miss: diff `validate-cache.ts`, the stubs, and any runtime source the stubs concatenate. Reference: `packages/native/compiler/src/validate-cache.ts`; test `tests/validate-cache.test.ts`.

---

### One cache artifact, one key prefix, one writer

`~/.bun/install/cache` was saved under two prefixes by different workflows, doubling ~1 GB entries in the 10 GB actions-cache budget. LRU eviction then dropped the small valuable entries (bootstrap `lib/`, the native verdict store, Playwright browsers) and main paid ~60 min of cold `kotlinc`/`swiftc`.
  - Other workflows use `actions/cache/restore` under the writer's exact key, never `actions/cache`. Put lineage in the key suffix, not a second prefix.
  - `scripts/check-cache-key-sync.ts` enforces: one `hashFiles()` input set per prefix, one writing prefix per `path:`, every restore-only prefix has a writer, identical path lists at every site touching a prefix (`findPathListMismatches` — an `actions/cache` entry is versioned by its path list, so a differing restore never hits), and no save-only key nothing restores (`findOrphanSaves`). Key identity is the whole key with each `${{ … }}` normalised to `<expr>`; `restore-keys` entries match as prefixes.
  - "Save on main only" is for large stores. Main push runs are often cancelled by newer merges, so a small content-addressed store (the native verdicts) is saved from every run.

---

### Under a runner-slot cap, a seconds-long gate is a step, not a job

The org has 20 concurrent jobs org-wide. Under contention, wall-clock is set by DAG levels and throughput by job count, so each extra job is a queue entry every PR pays for.
  - A quick gate is a step of an existing job in the same tier (lib-free → `Fast Gates`, lib-needing → `Build`). A matrix gets one aggregator. A new job needs a written reason it cannot be a step (different OS, different toolchain lifecycle, a required name that must report independently).
  - Give step-based gates `if: ${{ !cancelled() && steps.setup.outcome == 'success' }}` so one push reports every red gate, not only the first.
  - Folding a gate into a required job changes its check name: drop the old name from both branch-protection authorities (classic and ruleset); never add a new required name, which hangs open PRs on "Expected".
  - `pr-gates.yml` stays separate only because its gates are label-sensitive and `ci.yml` must not trigger on `labeled`. See the job map at the top of `.github/workflows/ci.yml`.

---

### Record a package as built only on positive evidence for that package

The batched `bun run --filter=… build` exit code is one boolean for N packages, and the `lib/` mtime postcondition is blind when CI restores `lib/` newer than `src/` (and returns nothing for packages that emit no `lib/`). `scripts/bootstrap.ts` now tees bun's per-package `<name> build: Exited with code N` lines (`attributeBuildFailures` in `scripts/bootstrap-attribution.ts`); an attributed failure stays dirty, the retry uses its own exit status, and an unattributed non-zero exit records no hash. Wait on the batch's `exit`, not `close`: child builds inherit the pipe, so after a timeout kill an orphan keeps `close` from ever firing. Test: `packages/internals/test-utils/src/tests/bootstrap-attribution.test.ts`.

---

### A gate enforced only by the pre-push hook is not enforced

`Fast Gates` runs `validate-fast --ci-complement`, i.e. every validate-fast gate that no workflow `run:` line invokes (computed from `scripts/gate-wiring.ts`), and `scripts/check-gates-wired.ts` fails if that step disappears. "Wired" means some path CI cannot skip runs it.

---

### Release-script branches that only run under Actions must still be exercised

- A variable referenced outside its loop in a `GITHUB_STEP_SUMMARY` block typechecks as DOM `window.name` and throws only in CI.
  - `scripts/heal-release-chain.ts` must read `failed`/`blocked` from `publish-result.json`; an incomplete publish refuses the GitHub Release (with a `::error::` naming packages). Its registry retry must catch thrown fetches (DNS, ECONNRESET), not only bad statuses.
  - A successful npm publish can still be processing: npm recorded native-cli@0.52.0 about 156s after acceptance, but the gate checked after 11s. `check-published-state --wait-for-publish` gives only the current receipt's successfully submitted packages up to 15m to become visible, then runs the full gate. Bound requests and the outer wait; keep daily/resume-detection checks immediate and preserve real missing/lagging failures.
  - `scripts/cap-changeset-bumps.ts` caps `major` in the frontmatter only (`capChangesetText`); matching the whole file rewrites prose like `Impact: major` in the published changelog.
  - `git diff --name-only` quotes non-ASCII paths. Use the NUL-delimited reader `scripts/changed-files.ts` (`-z`).

---

### A notifier that tests `result === 'failure'` treats a timeout as green

A job killed by `timeout-minutes` reports `cancelled`. Use `result !== 'success'`, or a timing-out nightly stays silent and can auto-close its own alarm issue.

---

### A `fail-fast: false` publish matrix needs a per-item check

`check-published-state --native` reads the sentinel set from `@pyreon/compiler`'s `optionalDependencies` (all platform binaries), because one lagging target silently falls back to the slow JS transform. `release-native.yml` uses `cancel-in-progress: false`, and its publish job checks out the same ref as the build.

---

### A package published before the exact-version `optionalDependencies` it names

An install in between resolves without them and writes that into the lockfile. npm records entries without a version, and every later `npm ci`, `npm install` and `npm update <pkg>` stops with `Invalid Version`; Bun and pnpm install, but never add the missing packages. A later version of the parent repairs it, waiting does not. Publish the platform packages first and check that npm can INSTALL them (version listed, file there), not that it accepted them: `scripts/platform-packages.ts`, `scripts/release.ts`, `release-order.test.ts`.

---

### Grant write credentials per job, not per file

File-scope `id-token: write` / `pages: write` reaches every job, including build jobs running third-party actions. Keep `contents: read` at the top and put the credential on the one job that uses it (see `release-native.yml`, `docs.yml`).

---

### A type that exists only in a validation stub

Stubs let the Swift/Kotlin gates run without an SDK, so declaring a type there hides that the real runtime lacks it (`<Audio>` emitted `PyreonAudioPlayer`/`AVFoundationAudioEngine`/`Media3AudioEngine`, which existed only in stubs). Two checks: every owned type a stub declares and an emitter emits must exist in that language's real runtime (paired by language), and a probe must compile against the real SDK with the real runtime sources. A stub narrower than the runtime is the mirror defect: it rejects correct codegen. Tests: `packages/native/compiler/src/tests/{emitted-runtime-types-exist,real-runtime-typecheck}.test.ts`.

---

### A primitive no example uses is compiled by no gate

Device gates build examples, the only configuration without stubs. `scripts/check-native-primitive-coverage.ts` checks that every canonical primitive appears in an example; it derives the list from the package's own exports, not the compiler's `SWIFT_NAMES` map (which omits primitives with dedicated emitters).

---

### A probe that cannot fail; a diagnostic truncated at its tail

Grepping the emit for a signal's name "proves" nothing, because the declaration always contains it. Give every sweep a positive control it must report. Order failure messages by decisiveness, not narrative: runners truncate long messages, so put the deciding field first.

---

### Blank-text `STACK_TRACE_ERROR` is either a dead worker or a timeout

Vitest reports both without assertion text, and attributes a dead worker to whichever spec was running. Discriminate by peak RSS per test file and by duration versus the effective timeout; `check-coverage`'s message names both. A spec whose cost scales with repo size gets an explicit derived timeout with measured durations in a comment (`packages/tools/loom/src/tests/strip-equivalence.test.ts:WHOLE_REPO_SCAN_TIMEOUT_MS`), not the shared 20 s default; CI retries do not help under sustained load.

---

### A command that shells out to `vite build` inherits the caller's `NODE_ENV`

Vite sets `NODE_ENV` only when unset and derives `isProduction` from it, not from `mode`. A shell with `development`, or any test runner (`test`), gets a bundle with every dev branch retained. A command whose only job is the production artifact forces `NODE_ENV=production` and restores the caller's value (including unset) in `finally` (`packages/tools/loom/src/build/static-site.ts`). In tests, do not sanitise the child env — spawn with the hostile `NODE_ENV` and assert the output is production (a dev-only warning string is absent). Test: `packages/tools/loom/src/tests/static-site.test.ts`.

---

### A published bin that relies on `import.meta.main` is a silent no-op

Bundling drops a guarded top-level call from a library entry, and Node defines `import.meta.main` only from v24.2. Dev (`bun src/cli.ts`) and programmatic tests never exercise the shipped bin.
  - Ship a hand-written, unbundled `bin/<name>.js` that imports the entry and calls it explicitly (`packages/tools/lint/bin/pyreon-lint.js`).
  - When the bin is the bundled entry and must not self-run on import, use a cross-runtime check such as `matchesProcessEntry` in `packages/tools/mcp/src/index.ts` (compares the realpath'd `process.argv[1]` URL to `import.meta.url` when `import.meta.main` is undefined).
  - `scripts/check-bin-liveness.ts` (the `Check Bin Liveness` step in CI's `Build` job) spawns every published bin under real Node and requires non-empty `--version`/`--help` output, or a JSON-RPC `initialize` answer for the MCP stdio server.

---

### A decide output gating required checks must fail closed

A skipped required check reports success, so an empty decide output must not skip the heavy jobs.
  - Step level: `CODE=$(bun run scripts/affected.ts --code-changed …) || CODE=true; if [ "$CODE" != "false" ]; then CODE=true; fi`.
  - Job level: `if: ${{ (success() && needs.install.outputs.code == 'true') || (failure() && needs.install.result != 'success') }}` — runs when the decide job crashed, still skips when lint/typecheck failed. Plain `!cancelled() && code != 'false'` force-runs every heavy job on every lint-failing PR.

---

### A required workflow cannot use a trigger-level `paths:` filter or skip on `labeled`

A filtered-out PR creates no check run and branch protection waits on "Expected" forever, so path scoping must be a job-level skip from an always-running decide job. Do not trigger an expensive required workflow on `labeled` unless a label is one of its inputs: each label creates a new run on the same SHA, cancels the in-flight one and protection reads the latest (`native-device.yml` dropped `labeled` after 19 same-SHA device rebuilds in two days; its opt-in label is read on the next push, or a `workflow_dispatch` proves the commit at once). Where `labeled` is a trigger, the path-detect arm must run on every action including `labeled`, or adding any label launders a red run into a skipped green one. Every required workflow also needs a `merge_group` trigger and a concurrency key that is unique per queue ref (`github.event.pull_request.number || github.ref`); a job the queue need not repeat names `merge_group` in its own `if:` rather than relying on a skipped `needs` dependency, which a later `always()`/`failure()` arm would bypass. Reference: `.github/workflows/native-device.yml`, `pr-gates.yml`.

---

### Doc-input files must still trigger the tests that parse them

`scripts/affected.ts` treats `.agents/**`, `docs/**` and `*.md` as docs-only for the heavy jobs, but `DOC_INPUT_CONSUMERS` / `docInputConsumer` map files like `.agents/rules/anti-patterns.md` and `docs/patterns/**` to `@pyreon/mcp` (and `.agents/rules/browser-packages.json` to `@pyreon/lint`) as an additive leaf seed. It must be additive, not an else-fallback: `docs/patterns/**` is owned by `@pyreon/docs`, so a fallback never reaches mcp — and a test fixture that omits the owner hides that. Two outputs: `code` gates build-only jobs; `affected` (`--has-affected`) gates bootstrap and test/typecheck cells. Test: `packages/internals/test-utils/src/tests/affected.test.ts`.

---

### A path rule that matches a directory name matches its namesakes

`packages/<cat>/<pkg>/native/` also matches `packages/core/compiler/native/` (the napi crate), which ran hours of native lanes for compiler PRs. Check a name-based path rule against `ls -d` of every sibling using the name, keep the classifier in one unit-tested fail-closed script both workflows call (`scripts/native-surface-touched.ts`; test `native-surface-touched.test.ts`), and when you add a cache to a lane, add it to that lane's twins.

---

### A measuring gate must reject an invalid measurement

Under `sideEffects: false`, bundling a pure re-export barrel entry (rolldown's `_chunks` shape) drops the imported bindings and emits an un-importable module of a few hundred bytes, so budgets passed against numbers 50–128× too small. `scripts/check-bundle-budgets.ts:diagnoseMeasurement` uses two detectors, neither sufficient alone:
  - a proof: every export specifier must resolve to a local binding;
  - a scale-free heuristic: bundle bytes versus bytes the entry reaches over static relative imports, floored at 5% (lowest legitimate ratio measured ~0.20). It catches gutted but valid bundles and needs no exemption list for small packages.
  - Repair (re-measure via an `export * from <entry>` wrapper) only on proven breakage; it is wrong for entries with no named exports. `PYREON_BUDGETS_NO_REPAIR=1` exercises the detector with repair off. Test: `check-bundle-budgets-failures.test.ts`.

---

### An absolute size budget checked on every PR fails the wrong PR

Branch protection does not require an up-to-date branch, so several PRs each add bytes under the number against their own base and main ends over it; every open PR then fails for bytes it did not add, and each one raises the same line to a different value and conflicts. Judge a PR on its own delta against the commit it merges into (`scripts/size-base.ts`), and judge the absolute ceiling on main, where the sum is visible. A "minimum headroom" rule on PRs is the same defect: an unrelated merge uses the headroom and the next PR fails. Keep one ceiling file per owner (`scripts/size-budgets/`) so PRs on different packages cannot conflict. A byte constant asserted in an e2e spec is the same absolute budget in another place: the pyreon.dev page budgets lived in two site specs, `main` sat 31 B under one, and three PRs to unrelated packages failed a required e2e cell. A size belongs in a ceiling file judged by the policy (`check-site-budgets`); a spec asserts what a page loads, not how many bytes. Tests: `size-budget-policy.test.ts`, `size-budget-store.test.ts`, `site-budgets.test.ts`.

---

### Keep threshold gates at or below measured reality

A gate red on arrival (`Coverage (Full)`, in `.github/workflows/ci-main.yml`) cannot distinguish a regression and is dead. A job budget must include setup, its shared worker pool, every subsequent serial phase, and diagnostic upload: passing rows before cancellation are an incomplete measurement. Keep command deadlines below the composed job backstop, name packages in start/result logs, and verify infrastructure changes on their PR. A child deadline must escalate TERM to KILL for its owned process group and bound inherited-pipe waits; a printed summary from a timed-out, signalled or unexplained nonzero run cannot establish coverage. Vitest 5 writes JSON to a file and omits unhandled errors from its success field: use fresh owned JSON and companion `onTestRunEnd` reports, require a completed passing run with no unhandled errors, reject assertion/setup/teardown/runtime failures even when coverage is 100%, and accept exit 1 only with an all-green report plus an explicit coverage-threshold diagnostic. Ratchet thresholds up as tests land. Per package: exclude a file covered only by a `*.browser.test.*` via `coverageExclude` or targeted `/* v8 ignore */` with a comment naming that test (never a file with no coverage anywhere); write real tests for cheap gaps; otherwise re-baseline explicitly with a `BELOW_FLOOR_EXEMPTIONS` entry in `scripts/check-coverage.ts`. Give every new package explicit thresholds; the category default may differ from what the gate assumes.
  - Local pre-push native tests need their own budget: real-SDK fixtures compile outside the validator verdict cache and can exceed one hour under load. Keep typecheck and ordinary affected-check deadlines independent, preserve explicit overrides, and replay the clock failure to prove healthy native work finishes without weakening timeout failures.
  - A generated-code typecheck should diagnose the generated files against real imports, rather than fully checking the framework for every fixture and discarding those diagnostics. Keep strict options and real module resolution, assert an invalid consumer is rejected, and give compiler-backed suites a bounded per-case budget (`lathe/src/tests/generated-typecheck.test.ts`). Workspace typecheck covers the framework separately.

---

### `--update` must not silently lower ceilings

A stale or partial `lib/` measures small, so an unscoped relock commits ceilings below what CI measures. Unscoped, `--update` seeds new entries and raises ones that are over; lowering, and accepting growth still under the ceiling, requires naming the target (`--update=@pyreon/pkg`). All three size gates share this rule via `nextCeiling` in `scripts/size-budget-policy.ts`, and the value is a function of the measurement (`ceilingFor`), so two people accepting the same size write the same number. Parse `--update=X` explicitly — `args.includes('--update')` never matches it. Test the wiring, not only the pure helper: `bundle-budget-drop-guard.test.ts`, `import-budget-relock.test.ts`, `check-bundle-budgets-failures.test.ts`.

---

### A test importing a root script pulls in its Bun-only types

`@pyreon/test-utils` typechecks without `@types/bun`, so importing a gate that uses `Bun.build` or `import.meta.dir` fails typecheck (use standard `import.meta.dirname`). Put shared pure policy in a Bun-free module (`scripts/is-entry.ts`, `scripts/test-paths.ts`, `scripts/bundle-budget-policy.ts`) and give Bun-using scripts a minimal local `declare const Bun` (see `check-import-budgets.ts`, `serve-ssg.ts`). Neither `bun run test` nor `validate-fast` typechecks; a typecheck of `@pyreon/test-utils` catches this (the pre-push hook runs it when a `scripts/**` file changes; CI's typecheck cells always do).

---

### Aggregate gates must surface failed and empty items

`results.filter(r => !r.failed)` hides the failures a gate exists to catch, and an empty input set looks like a clean pass.
  - Emit `failures: [{ name, error }]` in JSON output, print failures to stderr, and exit non-zero on any failure.
  - An empty scan is a skip with a warning, never a pass: `pyreon doctor` resolves scan roots from the workspace's own globs, marks `meta.emptyScan`, and renders `—` plus fails `--ci` when nothing was measured (`report.measured`).
  - `scripts/check-coverage.ts` must not drop packages whose output it cannot parse, must distinguish `0/0` (nothing instrumented, often `src/index.ts` excluded as a barrel — set `includeIndexInCoverage: true`) from a real 0%, and parses the `Coverage summary` block, which the v8 reporter always prints (the `All files` row is omitted for single-file packages). Test: `check-coverage-parse.test.ts`.

---

### `core.hooksPath` set to git's default location is not a user override

`scripts/install-git-hooks.ts:getDefaultHooksPaths` treats `<git-dir>/hooks` and `<git-common-dir>/hooks` (worktrees) as defaults and installs `.githooks/pre-push`; any other value is a real override (husky, lefthook).

---

### Test script policy as a pure function, not through a subprocess

Export `doThing(cwd): StructuredResult` from the script (no `process.cwd()` inside policy) and let `main()` print. Two reasons:
  1. Captured subprocess output is lost under parallel load (`expected '' to contain 'X'`).
  2. Inside a git hook, `GIT_DIR`/`GIT_WORK_TREE`/`GIT_INDEX_FILE` override both `cwd` and `git -C`, so a test's `git config` can write to the outer repo.

  Fix: the script's git helper (`runGit` in `scripts/install-git-hooks.ts`) clears every `GIT_*` env var and also uses `-C`; test fixtures pass a cleaned env to their own git calls (`cleanGitEnv` in `install-git-hooks.test.ts`). Keep one smoke test that spawns the binary and asserts only the exit status.

  Reason 2 is now closed for every test, not per call site: the root `vitest.setup.ts` scrubs every `GIT_*` in each worker (`scrubGitEnv` in `@pyreon/vitest-config`), and `.githooks/pre-push` unsets the repository-locating variables before running gates. Per-test guards were not enough: a CLI test written without one (#3456) re-initialised this repo with `git -C <tmp> init` and wrote `T <t@t.local>` into `.git/config`, so every session committed under that identity for two weeks. Locked by `vitest-config/src/tests/git-env.test.ts`, which spawns vitest with a hook-like `GIT_DIR`.

---

### `CODE_SIGNING_ALLOWED=NO` breaks Keychain on simulator apps

An unsigned app carries no entitlements and securityd denies `SecItemAdd`, while local (ad-hoc signed) builds pass. Never pass the flag to `xcodebuild test` for an app using Keychain, app groups or any entitlement-gated service; ad-hoc signing is free. xcodegen's `entitlements:` key alone does not embed entitlements under ad-hoc signing; set `CODE_SIGN_ENTITLEMENTS`. To diagnose, render live state (`write-failed`/`read-failed`) into the failure message. Reference: `.github/workflows/native-device.yml`, `examples/native-router-demo/ios/project.yml`.

---

### A verifier that skips its behaviour half must not print a pass

`verify-kotlin` compiled and then ran the smoke `main()`, but with no `java` on `PATH` it printed the same ✓ after a typecheck only. Print a distinct `⚠ SKIPPED … put a JDK on PATH` marker. A skip message that names another job as the place the check runs must be true (grep that job), and a workflow verifying co-located sources must include them in its path filter. Before trusting a gate, inject a failing assertion and confirm it reds with that message. Reference: `packages/native/runtime-kotlin/scripts/verify-kotlin.ts`, `scripts/check-native-cosource.ts`, `.github/workflows/native-{device,validate}.yml`.

---

### A lint gate whose scan excludes the files a rule is about

`pyreon doctor` lints shipped `src/**` minus tests and configs, so rules about tests (`no-query-selector-cast-in-test`) or package configs (`vitest-config-uses-shared`) could never fire. A rule declares its surface (`RuleMeta.scanTarget: 'source' | 'test' | 'packageConfig'`, `packages/tools/lint/src/types.ts`); the gate runs each extra target as its own pass with only those rules on. `exemptPaths` is honoured centrally in the runner before `rule.create()`, and unknown rule ids in config report a diagnostic with a did-you-mean. Tests: `packages/tools/lint/src/tests/{exempt-paths-central,unknown-config-keys}.test.ts`.

---

### A gate that greps emitter SOURCE for the knowledge it polices goes blind when that knowledge moves into DATA — and a content hash over the IR makes the same move churn generated names

(PMTC service descriptors, 2026-10). Moving a hook's `Pyreon*` constructor from an `emit-*.ts` branch into a `services.ts` descriptor left `stub-coverage-ratchet` green while it silently stopped scanning every migrated type (`PyreonClipboard` vanished from its set — the one assertion that said so failed only because it happened to name that type). Rule: when emit knowledge becomes data, add the data file to every source-scanning gate in the SAME change, and give the gate a non-vacuity assertion naming a type that now lives ONLY in the data. Second half: `moduleTag` hashes the PARSED IR, so renaming a `DeclIR` kind renames every synthesized `__Obj0_<hash>` struct in every file using it — bytes equal, names different, and the golden gate (correctly) refuses it. Hash the legacy shape (`legacyKind`) instead of re-baselining, or the refactor stops being byte-identical by construction. Third: a lifecycle (`start()`) wiring that is now a LOOP over data must be gated as the loop PLUS the data (`check-native-lifecycle-wiring` asserts both), or deleting either half still passes. Reference: `packages/native/compiler/src/services.ts`, `scripts/check-native-lifecycle-wiring.ts`.

---

### A generated set copied into a SECOND consumer

(the web-only package map, 2026-10): the multiplatform audit lived in the WEB compiler and kept its own generated copy of the native compiler's `WEB_ONLY_PACKAGES`. Both blocks were regenerated by one gate, so they never drifted, but only because the gate was TOLD about both files. Rule: a derived set exists once and is imported; the gate must also FAIL on any unlisted marker block (`strayWebOnlyCopies`), since a staleness check only reads the files it is given. The audit now lives beside the set in `@pyreon/native-compiler/audit`, loaded lazily as an optional peer by cli/mcp, which SKIP loudly (never score 100) when it is absent.

---

### A verdict cache that decides "transient" from exit status and signal alone caches OOM kills as real rejections

(the native validate cache, 2026-10). The classifier treated only `signal !== null`, no status, or an `errno` as "the compiler never answered". Two toolchain shapes slip past it: `kotlinc` is a shell script around the JVM, so when the OOM killer takes the JVM the wrapper exits **137** (128 + 9) with no signal; and the **swiftc driver** exits an ordinary **1** and prints `error: compile command failed due to signal 15` when its child was killed. Both were stored as genuine rejections and replayed on every later run, so a test went red in 3 ms against a compile that passes — and re-running reproduced it, because the verdict was now in the cache (bypassing it with `PYREON_VALIDATE_NO_CACHE=1` is the tell: green). **Fix both halves: classify exit codes 129..192 and the driver\'s exact phrase as transient at WRITE time, and evict an already-stored rejection whose text is a kill notice at READ time** (a poisoned store, local or CI-restored, otherwise outlives the fix). Matching those phrases is the one place the classifier reads text; there is no structural alternative, and they are toolchain crash reports, not source diagnostics. Reference: `packages/native/compiler/src/validate-cache.ts` (`isTransientProcessFailure`, `KILL_NOTICE`); locked by `validate-cache.test.ts` (bisect-verified).

---
