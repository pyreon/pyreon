# Testing Rules

Environment choice (happy-dom vs real browser vs e2e) and browser smoke tests live in `.agents/rules/test-environment-parity.md`.

## Runner and configs

- Run `bun run test` (all packages) or `bun run --filter='@pyreon/<pkg>' test`. Never `bun test` — the suites are vitest.
- Every package `vitest.config.ts` uses `defineNodeConfig` from `@pyreon/vitest-config`; every `vitest.browser.config.ts` uses `defineBrowserConfig`. They apply the shared base in one fixed merge order: 20s `testTimeout`, CI `retry: 2`, the bun condition, and per-category coverage defaults. Hand-rolled `mergeConfig` chains are rejected by the lint rule `pyreon/vitest-config-uses-shared`. Shape: `defineNodeConfig({ category: 'core' | 'fundamentals' | 'ui' | 'tools' | 'zero' | 'internals', environment: 'happy-dom' })`. See `packages/internals/vitest-config/README.md`.
- The root `vitest.config.mts` is a router, not a config: its `test.projects` maps every package and example config, so `bunx vitest run <path>` from the root runs each file under its own package's config (otherwise it would run on vitest defaults — 5s timeout, parallel files). `packages/internals/test-utils/src/tests/root-vitest-projects.test.ts` asserts the mapping is total.
- Update one file's snapshots with the file first: `bunx vitest run <file> -u`. `bunx vitest run -u <file>` reads the file as the value of `-u` and runs the whole suite.
- Vitest globals are on; do not import `describe`/`it`/`expect`/`vi`.
- Every root-level Playwright config uses `definePlaywrightConfig` from `@pyreon/playwright-config`. It supplies `testDir: './e2e'`, `retries: process.env.CI ? 2 : 0`, headless Chromium, and per-webServer `reuseExistingServer: !process.env.CI` plus a default timeout. A project's `port` becomes its `baseURL`; use `viteDevServer(filter, port)` for the common dev-server boot and a raw `{ command, port, cwd?, env?, timeout? }` for anything else. The package (private) exports `src/index.ts` under a `default` condition because Playwright's config loader resolves through Node CJS. See `packages/internals/playwright-config/README.md`.

## Organization

- Tests live in `packages/<cat>/<name>/src/tests/` as `*.test.ts(x)`; real-browser tests are `*.browser.test.ts(x)` anywhere under `src/`.
- Name a test file after the module it tests (`signal.test.ts` for `signal.ts`).
- Group with `describe` by feature, one case per `it`.
- In happy-dom, `typeof window !== 'undefined'` is always true, so SSR-only branches need a node-environment test file.

## Coverage

Two layers enforce coverage:

- **Vitest thresholds** (a package's own `bun run test` fails below them). Defaults come from `CATEGORY_DEFAULTS` in `packages/internals/vitest-config/src/thresholds.ts`: core and internals 90 on all four metrics; fundamentals 85/80/85/85; ui, tools, zero 80/75/80/80 (statements/branches/functions/lines). A `coverageThresholds` override merges over the category default.
- **`scripts/check-coverage.ts`** (the `Coverage` gates). Reads each package's declared thresholds; an undeclared metric counts as 95 (`DEFAULT_THRESHOLD`), and 95 is also the floor. A package below the floor needs an explicit threshold plus a `BELOW_FLOOR_EXEMPTIONS` entry with the reason.

Rules:

- **Declare every metric the package does not meet.** A partial override leaves each omitted key at the default, which you are then claiming without having measured it. A partial override reads as "thresholds are set", so reviewers stop looking.
- **Classify a real shortfall before acting.** It is one of: an accounting artifact (a file covered only by a `*.browser.test.*` → add to `coverageExclude` naming the covering suite; never exclude a file covered nowhere), a cheap real gap (write the test), or an honest re-baseline (declare the measured value plus a `BELOW_FLOOR_EXEMPTIONS` entry). Floors only tighten.
- **Exclude lists drift when the files they name move.** When you split or rename a directory, grep coverage excludes, lint scopes and gate allowlists that name it.
- V8 counts both sides of `??`, `||` and ternaries. Use `as Type` or `!` on provably-safe paths to avoid uncoverable branches.
- A module-level capture (`const _isBrowser = typeof window !== 'undefined'`) moves a branch from per-call to module-load time.
- Run: `cd packages/<cat>/<name> && bun run test -- --coverage`.

## Test the shipped entry, not the export

Unit tests call the exported function; users run a bin, a Dockerfile `CMD`, a platform-mandated output path or a scaffolded config. Bugs in that gap survive every unit test (a published bin that was a no-op; a Dockerfile `CMD` naming a file no adapter emits; an adapter writing output where the platform never looks, with a test that read back the path the adapter chose).

- Any shipped entry point needs a test that exercises the entry itself. Reference: `packages/tools/lint/src/tests/bin-invokes-cli.test.ts` spawns the real bin.
- For spawned processes, assert exit codes only. Captured stdout is non-deterministic under parallel load (see "Subprocess testing as a default" in `.agents/rules/anti-patterns.md`).
- Assert paths against the producer's exported constants, never a literal retyped in the test. `packages/zero/zero/src/adapters/contract.ts` (`*_ADAPTER_OUTPUT`) is keyed on by both the adapters and `create-zero`'s scaffolded configs.
- A module is tested in its OWN package. Coverage is measured per package, so a shared helper that only other packages' suites exercise (`@pyreon/test-utils/llms-txt`, tested only from `@pyreon/zero` and the docs) reads as 0% where it lives and fails that package's floor on the default branch.
- Guard a suite that needs a built artifact with `hasBuiltLib(path, what)` from `@pyreon/test-utils/built-lib`, not a bare `existsSync`. It skips loudly in a fresh worktree (no `lib/`) and throws under `PYREON_REQUIRE_BUILT_LIB=1`, which the CI test cells set because they guarantee `lib/`. A skipped suite must never pass as coverage.

### A spawn-based test reads `lib/`

A test that spawns a package's `bin` runs the built output, so a source edit is invisible until `bun scripts/bootstrap.ts` rebuilds — and the suite stays green against the previous behaviour. Run such suites after a bootstrap; the bisect recipe is edit source → bootstrap → run. The same holds for tests that assert on `lib/` bytes or boot a nested Vite SSR build (the "lib-needing" category in `.agents/guides/ci/README.md`). Mark the `BIN` constant in such a file with a comment saying so.

## A registry needs a per-item "fires" proof

A rule, detector or codemod that reports nothing passes every structural test (unique ids, grouping, total count). A count assertion only detects that an item was added; the reader's fix is to bump the number, and an inert item ships green.

For every item, assert:

1. a fixture that must produce that item's diagnostic, and
2. a corrected counterpart that must produce nothing from it (without this, an item that reports unconditionally passes).

Enable only the item under test so a neighbour cannot stand in for it, and assert the fixture map is total over the registry so a new item fails until it proves it fires. Reference: `packages/tools/lint/src/tests/rule-fires.test.ts`.

## A test that encodes the bug is worse than no test

Specs can assert broken behaviour (a `??` that swallowed an explicit `null`; an adapter output asserted at the wrong path; `props.children` compared to an eagerly-read value). When an existing test blocks your fix, find the invariant it protects, keep that invariant, rewrite only the assertion, and say so in the PR body.

### An `expect` inside a mock can be swallowed

Code that handles the mock's rejection (`router.push(to).catch(report)`) handles the failed assertion too, and the test passes without the feature. Record what the mock saw and assert on it after the call.

## `expect(() => s.set(x)).not.toThrow()` proves nothing about the page

An error in a binding, a listener or an effect goes to the error handler, never to the code that writes the signal, so the write returns while the page is broken. Use `expectCleanUpdate(() => s.set(x))` from `@pyreon/test-utils`: it runs the update and throws the first error that anything had in it. A test that expects the error collects it with `setErrorHandler`. 23 cases in runtime-dom had the empty form.

## A test never names the current version

An expected text such as `'^0.60.0'` for something that follows the package's own version is right on every PR and wrong on the Version PR, the one that raises it. Take the value from the function or the `package.json` that decides it, and give a version as fixed text only where the test passes that version in itself. To check a suite, raise `version` in its `package.json` for one run and put it back.

## Timeouts and CI-only failures

- Tests of timing helpers must exercise policy with an injected monotonic clock and deterministic work, rather than run microbenchmarks inside the required coverage pool. `measureComplexity` accepts `clock`; its controls count real linear/nested-loop work, calibration, fastest samples, resampling and flat-growth stops. The default clock is `cpuClock` (this process's CPU time), so waiting for a core under load is not counted. Ratios reduce sensitivity to machine speed, but cache and allocation contention can still skew them; do not claim load independence or retry the helper's own unit tests into passing.
- **Prove complexity by counting before you reach for a clock.** A no-backtracking or linear-scan claim (every ReDoS fix) is locked with `countStringOps` from `@pyreon/test-utils`: assert the regex executions (none, or an allow-list of reviewed linear patterns) and that the string-method count is the same at two input sizes (or grows linearly, for a scan), then bisect with the vulnerable regex restored. A cursor that re-searches from every position makes a linear number of `indexOf` calls but reads a quadratic number of characters, so a scan also bounds `indexOfScanned`, which counts those characters. A claim about the regex itself (a format check that keeps its pattern) is locked with `superLinearInput(run, validSamples)` from `@pyreon/test-utils/regex-steps`, which counts matcher steps and searches for the input (`format-linear-time.test.ts` in validate runs every built-in format through it). A wall-clock test of such a claim can flip under load and often never reaches the vulnerable input at all (`isMarkdownId`'s and `deriveSlug`'s did not). A remaining single-shot "did not hang" budget measures `cpuClock()` deltas, not `performance.now()`/`Date.now()`, and a "settles promptly" claim is an ordering against a timer, not a duration.

- For browser debounce/quiet-period contracts, install Playwright's clock before navigation, pause after hydration, and advance the exact delay. Assert the pre-deadline state and timer restart on a later input. A generous wall-clock assertion still depends on hosted timer delivery; increasing it does not prove cancellation or the quiet period. Run reliability controls with `--retries=0`.

Reference: `packages/fundamentals/sync/src/tests/ws-relay.test.ts`.

- A stream-resume fixture must wait for the consumer to receive its first complete event before dropping the socket. A fixed disconnect timer races receipt and may never exercise `Last-Event-ID` resume under load. Register the stream's cleanup with the test context's `onTestFinished` so even a test timeout closes it.
- Generated runtime fixtures must remain immutable after import. Use a unique directory per client graph, finish importing its shared configuration module before dependent modules, and reset runtime settings between cases instead of deleting and rewriting imported files. Retain the graph only for the suite and remove its owned directories and references at teardown. File-change invalidation can otherwise separate configured state from endpoints that retain an earlier module instance; a passing isolated rerun does not prove the cause of a sporadic failure.
- An observer that schedules an animation frame is not flushed by `setTimeout(0)`. Wait for the observable verdict with `vi.waitFor`, and detach the observer/DOM in test cleanup rather than guessing an event-loop delay.

- **The wall-clock backstop must exceed the composed internal budgets.** A test that awaits three sequential `waitFor`s needs a vitest timeout above three budgets, or vitest kills it with an opaque "test timed out" that hides the descriptive error.
- Use one constant (`WAIT_BUDGET_MS`) for both the `waitFor` default and the backstop, and derive the backstop: `MAX_SEQUENTIAL_WAITS × WAIT_BUDGET_MS + headroom`, set once at `describe` level (`describe(name, { timeout }, fn)`). Per-test magic-number overrides fall below the sum as soon as the budget grows.
- Prove a timeout option is applied by forcing it to `1` and seeing `Test timed out in 1ms`.
- A load-dependent flake is usually not locally reproducible. State the structural argument as the proof instead of claiming a repro.
- **The failure message is the only artifact of a CI-only failure.** Give every wait a name and a state snapshot:

  ```ts
  await waitFor('both transports synced', () => ta.synced() && tb.synced(), {
    describe: () => `ta.synced=${ta.synced()} tb.synced=${tb.synced()} …`,
  })
  // → waitFor: timed out waiting for both transports synced — observed: …
  ```

  - `describe` is a thunk evaluated only on failure, so it costs nothing on the passing path.
  - Wrap the `describe()` call in try/catch; a throwing snapshot turns a diagnosable timeout into an opaque one.
  - Force a timeout once and read the message; an unseen diagnostic is a guess.

  This applies to any assertion that fails only remotely (CI, device, load): print the observed state, not just the expectation.

## Never assert a `history.length` delta in a shared-tab browser suite

Chromium caps `history.length` at 50. A browser suite runs its files in one tab, so once earlier tests have pushed 50 entries a `+ 1` assertion fails and an "unchanged" assertion passes whatever the code did. Spy on `history.pushState` and `history.replaceState` and count the calls, or assert the URL or `history.state`.

## `toEqual` does not see that an element was replaced

`toEqual` compares DOM nodes with `isEqualNode`, also inside a list, so an element that was made again with the same content passes as the old one. A test that says "keeps its nodes" compares the nodes themselves: `toBe(el)` for one, `now.every((el, i) => el === nodes[i])` together with the length for a list, or an event on the old node.

## `mountInBrowser` takes a VNode

`mountInBrowser(() => Comp(props))` passes a function child, i.e. a general reactive accessor, which runs twice at mount (untracked classification sample, then the tracked bind). The sampled instance is never mounted, but its setup already ran, so its effects, observers and timers are live. Use `mountInBrowser(h(Comp, props))` whenever the component owns a timer, observer or subscription.

## Bisect-verify regression tests

Mandatory for every regression test:

1. Save the fix.
2. Revert the fix temporarily.
3. Run the test; it must fail with the expected error.
4. Restore the fix.
5. Run the test; it must pass.

If step 3 passes, the test is not load-bearing (for example, a minifier can fold dead code regardless of the gate under test). Record the result in the PR description: "Bisect-verified: reverted to broken, test failed with `<error>`, restored, test passed."

### A changed plugin and Vitest's module cache

Vitest keeps compiled files in `node_modules/.vitest-cache`. The key holds the file, the resolve options, the text of the config file and the NAMES of the plugins. It does not hold a plugin's code, its options or environment variables. `defineNodeConfig` therefore turns the cache off (`test.fsModuleCache: false`) for a config with `overrides.plugins`; browser tests do not use it. A red proof that switches a plugin by an environment variable needs the cache off as well: in a config that does not come from `defineNodeConfig`, or that turns the cache on, pass `--no-fsModuleCache`. Otherwise the second run can serve the output of the first.

The source of a package that compiles its JSX with our own compiler (`architecture.md`, "The JSX of our own packages") is compiled the same way in every test, of any package. The name of that plugin holds the version of the compiler and the list, so the cache can stay on.

### A component follows its props

A component whose prop is read once looks right in every test that mounts it with a constant. `follows` from `@pyreon/test-utils/follows` puts a signal behind one prop after the other, as JSX (through the real compiler) and with `h()`, changes it, takes it away and gives it back, and compares the page with a fresh mount. Give it one sample per prop, typed `Samples<Props>`, so that a new prop without a sample is a type error, or a sentence that says why the prop has none ("the flow that it shows, provided once"). Models: `packages/fundamentals/flow/src/tests/follows.test.ts`, `packages/ui-system/elements/src/__tests__/follows.test.ts`. Vitest does not compile the JSX of the test file itself, so a live prop in a test is a getter: `h(Row, { get class() { return name() } })`.

### Route sweeps need independent budgets

Parameterize direct-route boot checks as one test per navigation destination. A loop over every cold route shares one test timeout; longer per-navigation timeouts and retry backoffs cannot extend it. Use the real navigation list, fresh pages, the hydration barrier and visible route content before checking captured page errors. Keep client-side navigation contracts in their own interaction tests. Reference: `e2e/fundamentals/playground.spec.ts`.

### Compat e2e

A page in a compat e2e uses the hooks of the framework it stands for (`useState`, `ref`, `createSignal`), not Pyreon's signals. A signal also works in a component the layer never wrapped: the suite was green for months while the first `useState` in a page threw. `scripts/compat-hook-pages.ts` holds such pages for the scaffolds.

### Dev-server e2e

Vite's config bundler resolves plugin packages (`@pyreon/vite-plugin`, `@pyreon/zero`) through the `node` condition, i.e. `lib/`. A source edit to plugin code is invisible to a running dev server until `lib/` is rebuilt (user-runtime code loaded through `ssrLoadModule` does reload from `src/`). Locally, `reuseExistingServer` also reuses a stale server.

1. Save the fix, then revert the source.
2. `bun run --filter='@pyreon/zero' build` (and any other plugin package you edited).
3. Kill the dev server: `lsof -ti tcp:<port> | xargs -r kill -9`.
4. `bunx playwright test --project=<name> --grep "<spec>"` — it must fail.
5. Restore the fix, repeat steps 2–3, re-run — it must pass.

Skipping steps 2–3 makes the spec pass against the old built code. Any new package that runs inside Vite's plugin chain follows the same recipe.

### Never bisect an env-hygiene guard with the hostile variable exported

Tests that shell out to `git` must strip `GIT_*`, because those variables override `cwd` and `-C`. Do not prove that guard by reverting it and exporting `GIT_DIR`/`GIT_INDEX_FILE`: the fixture's `git init`/`add`/`commit` then run against the real repository and can commit a deletion of the whole worktree onto your branch (recoverable via `git reflog` only if unpushed). Instead:

- run the reverted state in a throwaway clone (`git clone --depth 1 . /tmp/x`), or
- assert the mechanism with the guard in place (`process.env.GIT_DIR` is undefined in the test; `git rev-parse --git-dir` reports the fixture repo), and
- run the fixed suite with the hostile variable exported — green there is the claim you want.

When a guard's failure mode damages something outside the test, never run the bisect where that thing is real.

### Dependency-version bisect

Bun's incremental install can leave stale peer-hash directories in `node_modules/.bun`, so the resolved version disagrees with the lockfile. Local-pass/CI-fail on an identical commit is the signature. For each step:

1. Edit the version (package.json / overrides).
2. `mv node_modules /tmp/<trash-N>` (neither a plain `bun install` nor `bun install --force` clears stale peer-hash dirs).
3. `bun install`.
4. Verify the resolved link: `readlink node_modules/.bun/<consumer>@<ver>*/node_modules/<dep>` must point at the version under test. If it disagrees with the lockfile, the data point is invalid.
5. Run the failing suite.

## Cross-tab Playwright specs against Vite dev

When a spec opens a second tab (`context.newPage()`) against a Vite dev server, the new client can trigger an HMR update that reloads tab 1 and destroys listeners the test registered (`storage` events, window globals, signal subscriptions). Symptoms: `page.waitForFunction` timeouts or "Execution context was destroyed". Suppress the HMR client for the whole context:

```ts
test.beforeEach(async ({ context }) => {
  // context.route covers tabs opened mid-test; page.route would miss tab 2.
  await context.route('**/@vite/client*', (route) => route.fulfill({ status: 204, body: '' }))
})
```

- Apply it only to multi-tab specs that rely on long-lived per-page listeners.
- Do not apply it to click-driven specs: suppressing `@vite/client` also breaks click delegation in the fundamentals-playground dev build. `networkidle` suffices for single-tab read-and-update.
- References: `e2e/fundamentals/storage.spec.ts` (suppressed, no clicks) vs `e2e/fundamentals/storage-hydration.spec.ts` (clicks, no suppression).
- The race is load-dependent and does not reproduce locally; the structural argument is the proof.

Any functional test can lose component state when another worker's cold imports trigger a dev reload. Keep `@vite/client` loaded for input/click delegation. Use `page.routeWebSocket` before navigation, connect to the real server, and filter only `update` / `full-reload` messages on the `vite-hmr` subprotocol; forward other messages and leave application sockets untouched. Scope this to functional contracts, never HMR proofs. Bisect with a real `server.ws.send({ type: 'full-reload', path: '*' })` message and assert the document stays stable. Apply the filter before navigation for the whole functional spec file, rather than rediscovering the same reload race one assertion at a time. References: the shared hook, debounce and Feature-delete checks in `e2e/fundamentals/new-demos.spec.ts`.

## A heap harness must not hold Playwright handles

`page.waitForSelector()` returns an ElementHandle, and an undisposed handle is a GC root for the whole browser session.
A heap-slope harness that waits for a "ready" marker every cycle therefore pins one marker per cycle, plus everything
reachable from it. That reads exactly like a framework leak: the nightly leak sweep was red on 5 journeys for twelve
days (from 2026-10-16) after a correct runtime change (#3902) left an unmounted `<For>`'s rows attached to their
detached parent. The marker had pinned only an empty shell before; now it reached the whole list. Nothing in the
framework held anything, and bisecting the runtime pointed at a commit that was right.

Rules: wait with `page.locator(sel).waitFor()`, which creates no handle; pass journeys a page through an explicit
adapter (`scripts/perf/page-like.ts`), never `page as unknown as PageLike`. The cast is what hid it: the interface said
`Promise<void>` while the real method returned a handle. When a leak bisects to a commit that only changes WHEN or
WHETHER DOM is detached, suspect the harness's own references before the framework's.

## The native compile-validation suite is verdict-cached

`@pyreon/native-compiler`'s `validate.ts` spawns real `swiftc`/`kotlinc`. Verdicts are content-addressed on disk (`validate-cache.ts`), keyed on validator kind, compiler version, exact stub text and the exact bytes compiled. The real-SDK compiles with the shipped runtime sources in the module go through the same cache (`src/tests/real-runtime-swift.ts`, kind `swift-real-runtime`, keyed on `swiftc --version`, the iOS simulator SDK version and build, every runtime source by path and content, and the emitted files): use `typecheckAgainstRealRuntime`, never a hand-rolled `execFileSync('xcrun', …)`, which the cache cannot see. Fixtures that BUILD AND RUN a binary still invoke the compilers directly; a warm validator cache does not make those free.

Kotlin cache misses are served by warm compiler JVMs, one per vitest worker slot (`src/kotlin-daemon.ts`): the package's `globalSetup` starts `maxWorkers` of them and passes their spool directories to workers via `PYREON_KOTLIN_DAEMON_SPOOL`; a worker takes the one its `VITEST_POOL_ID` names (`sharedSpoolFor`). A daemon compiles one request at a time and a caller's deadline starts when it enqueues, so two workers must not share one. Every failure path falls back to per-check `kotlinc`; `kotlin-daemon.test.ts` asserts both paths agree on accepted and rejected emits. `PYREON_KOTLIN_DAEMON=0` forces the plain path — use it when you distrust a verdict.

- A timing claim in this package is meaningless without the cache state. Compare warm with warm, or both with `PYREON_VALIDATE_NO_CACHE=1`.
- The key is the bytes handed to the compiler, not the caller's `source`. `validateSwiftTypecheck` and `validateSwiftWithStubs` transform before compiling; if you add a transform, key on its output or the cache serves stale verdicts.
- Editing a stub file invalidates correctly, because stub text is in the key. A stale `ok` after a stub edit would mask real breakage.
- A fast re-run is not a failed invalidation: after a Swift-only key change, `kotlinc` verdicts legitimately still hit. Check which keys should have moved.
- `PYREON_VALIDATE_NO_CACHE=1` bypasses both tiers; `PYREON_VALIDATE_CACHE_DIR` relocates the store (CI restores it).
- The tool-availability probe is keyed on the binary AND the environment it answered in (`PATH`, `JAVA_HOME`). `kotlinc`/`swiftc` are launcher scripts: the same binary on a `PATH` without `/usr/bin` cannot start. When the probe ignored the environment, a stripped-`PATH` run reused a healthy probe, failed at launch, and cached that numeric-exit failure as a REJECTION that later healthy runs served (about 700 false failures locally). If a local run fails in a few milliseconds per compile, suspect a poisoned store: re-run with `PYREON_VALIDATE_NO_CACHE=1` before reading the failures as real.
- The Kotlin key's compiler version comes from `kotlinc -version`'s STDERR (it prints nothing on stdout). It was read from stdout until 2026-10, which left it empty, so a `kotlinc` upgrade never invalidated a Kotlin verdict; `cov-misc2-validate-process.test.ts` locks the stderr read.
- The nightly `schedule` run is deliberately uncached, to catch a new compiler release changing strictness.
- On pull requests the macOS real-SDK lane runs only the macOS-specific files (`scripts/native-macos-test-files.ts`: files referencing `validateSwiftTypecheck`, SwiftUI/Observation availability, `xcrun`/`xcodebuild`/`xcodegen`, `darwin`/`process.platform`/`macOS`). kotlinc is shimmed out on macOS, and the other files' Swift stub-validation duplicates the Linux lane. A NEW macOS-only test must reference one of those markers or it will only run nightly. The nightly `schedule` and `workflow_dispatch` runs keep the FULL suite, uncached (180-minute timeout). The selector exits 1 on an empty selection.
- Native-compiler test files run in parallel in every lane (`maxWorkers: min(4, cores)` in the package config; `--maxWorkers` overrides it and the daemon count follows). They were serial while all workers shared one Kotlin JVM, which left three of a runner's four cores idle through a 37-60 minute cold run. A test file must therefore own its temporary directories (`mkdtemp`) and never write into the repository tree. Keep the real compiles and existing deadlines; report the cache state with any timing.
