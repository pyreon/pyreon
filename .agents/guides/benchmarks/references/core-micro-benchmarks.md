# Core micro-benchmarks

Bun-run cross-library micro-benchmarks under `scripts/bench/` (`bench:reactivity`, `bench:router`, `bench:head`, `bench:ssr`, `bench:ssr-cross`, `bench:validate`, …) plus per-package `bench` scripts for the fundamentals head-to-heads. They are separate from the browser DOM suite in `examples/benchmark`.

**Current figures live in the repo root `BENCHMARKS.md` (§5, §8–§11).** This file defers to it; it records the protocol, the traps, the mechanisms behind the standings, and the levers already measured and declined.

## Protocol

- Force `NODE_ENV=production` before any framework value import. Dev mode's always-on reactive-devtools registry dominates otherwise. ESM hoists static imports above a top-level assignment, so use a self-re-exec guard (see `scripts/bench/core/runtime-server.ts`), not an assignment at the top of the file.
- Resolve competitor imports to the build that does the work. Bare `solid-js` resolves to the inert SSR stub; import `solid-js/dist/solid.js`.
- One process per cell (op × library), rotated order, adaptive warmup, a correctness gate before timing, and result sinks so reads cannot be dead-code-eliminated. The reactivity harness reports the median over all windows with a **cluster-bootstrap** CI95 over processes (`scripts/bench/core/micro-stats.ts`, which imports `examples/benchmark/cluster-bootstrap.ts`); other per-cell-process harnesses that still pool windows overstate certainty the same way and should move to it.
- Never force GC in bun/JSC micro-benches: `Bun.gc(true)` jettisons compiled code and adds re-tier noise. Pool small samples across process spawns instead.
- Never run benches concurrently. Stamp machine load before and after.
- Allocations in a micro-bench must escape, or JSC escape-analyzes them away (a `new Signal()` arm once read an impossible ~1.6 ns).
- Fundamentals benches run on JavaScriptCore; only the reactivity bench has a V8 (Node) pass. Profile anything that ships to Node (SSR) on Node, not Bun.
- `ns` figures are machine-dependent; the ratio is the portable signal.

## `process.env.NODE_ENV` is expensive in Node

A read costs ~1 ns in Bun (fast-pathed) and ~145 ns in Node (a real getter over the environment). Bundlers fold it, so browser apps and Vite production builds pay nothing. An unbundled Node process importing `lib/` pays it on every dev-gated hot path — `BENCHMARKS.md` §8's "unbundled" column is 10–20× the bundled one. Bun-run micro-benches cannot show this cost.

For genuinely unbundled server paths, gate with a module-init ternary whose condition is the bare inline expression: `const f = process.env.NODE_ENV === 'production' ? () => {} : realImpl`. A define folds the condition and the dev branch tree-shakes. A `const __DEV__` alias does not fold (`dev-gate-treeshake.test.ts` catches it).

## Router (`scripts/bench/core/router.ts`)

8-router protocol with per-cell process isolation, input rotation, and a correctness gate. Standings are in `BENCHMARKS.md` §9: Pyreon averages 1.00–1.01× of the fastest at 50 and 200 routes; Hono leads the 10-route table. Hono's arm times `router.match` plus building the params object from its raw captures (stash + ParamIndexMap), because every other arm returns params inside its timed call; the correctness gate reads the same function.

- Static resolve is flat O(1) across route counts.
- Dynamic matching reuses `scanCleanPath`'s recorded first-slash offset and skips re-comparing segment 0, which the dispatch key already proved (`packages/core/router/src/match.ts`). It is byte-identical to the previous matcher over a random-path differential.
- Miss → catch-all uses a first-char fail-fast mask built by `buildRouteIndex`: a path whose first char no route starts with jumps straight to the wildcard/not-found tail. The mask disables itself for dynamic-first routes and non-ASCII route first-chars; `%`- and `/`-first paths fall through. Locked by `packages/core/router/src/tests/first-char-mask.test.ts`.
- find-my-way/radix3 can edge param-heavy scenarios via radix-tree short-circuiting while returning less than Pyreon's full `ResolvedRoute` (params, parsed query, merged meta, matched chain).

## Reactivity (`scripts/bench/core/reactivity.ts`)

Standings are in `BENCHMARKS.md` §8. Pyreon leads effect propagation and batching; it loses signal creation (~5× vs Preact), computed diamond, deep chains, and (on V8) wide fan-out.

> **Not re-measured since the link-graph core (2026-11-19, stage ii of `reactivity-core.md`).** That change replaced the propagation mechanisms listed under "Mechanisms in place" below (inline `_s1` tracking slots, verify-mode dep arrays, the two-tier queue with `_eq`/`_vg`/`_rc`, `propagateLazyDirty`, `propagateEagerChange`) with one `Link` per edge, total marking, an iterative bottom-up `checkDirty` and one flush queue (`graph.ts`). Every standing and per-mechanism timing in this section is for the PRE-GRAPH core. The stage's timing gate (both engines, two ABBA runs, real Chromium deciding) has not run; until it does, quote none of these rows for the current core. Retained heap was re-measured: see the internals guide, "Retained heap".

- **Diamond and deep chain are the cost side of a deliberate trade.** `computed` compares its value with `Object.is` at the runner boundary, so a downstream cascade stops when a derived value is unchanged (the memo-wall win). This bench changes every value every tick, so the gate never short-circuits and only adds a compare per hop. Do not revert it to win this bench.
- **A pulled computed that changed used to open and close a batch window per hop.** `propagateEagerChange` now exits first when there is nothing to propagate: no direct updaters and a sole subscriber that is a lazy computed already dirty or disposed (`computed.ts`). That is every hop of a pull through a chain or diamond, because the reader is the dirty computed evaluating right now. Measured −17% deep chain and −18% diamond on V8, −12% / −22% on JSC (diamond now ties Preact there). The direct-updater guard is load-bearing; `eager-change-fast-exit.test.ts` fails without it.
- **Signal creation is bound by `Object.setPrototypeOf`** (re-confirmed 2026-11-05: a bare closure + six fields is 15 ns on V8, 64 ns with the prototype swap; fields-first is 2× worse at 138 ns; dropping `label` changes nothing) — the price of the callable-with-methods API. Per-instance method copies were measured and declined: they save a little once per signal, make every `.set()` dispatch ~2× slower (prototype dispatch beats own-property loads on a function object), and add ~95 B per signal. Fields-first ordering, `__proto__` assignment and rest-args removal also measured neutral. Re-measured 2026-10-15 on V8: `setPrototypeOf` is ~47 of the ~57 ns create (the six field writes ~10 ns); per-instance methods cost +72 B per signal (169 → 241 B) and make `.set()`+`.peek()` ~40% slower on both engines. A bound-function variant (one base function with the prototype set once, `base.bind(holder)` per signal — a bound function inherits its target's prototype) creates 13% faster on V8 but is slower to create and ~2× slower to read on JSC: declined.
- **Wide fan-out** is engine-dependent: a loss on V8 (1.76× behind Preact) and a narrow lead on JSC (1.09×). Its sign is sensitive to machine load; check both engines before calling it a regression or a win.
- Memory: signal 152 B, + computed 913 B, + effect 929 B. Effect-queue flags are created lazily, so idle effects stay lean.
- Compiled apps use `_bindText` direct-subscriber bindings, not raw `effect()`, which is why DOM `partial update` wins while this bench's raw-effect rows are closer.
- **js-reactivity-benchmark shapes** (`unstable`, `manyToOne`, `createComputed`, added 2026-12-09) run over one primitive adapter (`ShapePrims`) for Pyreon, Preact, alien-signals, Solid and Vue. First `--quick --runtime node` reading on the link-graph draft (2 processes, load 4–8, provisional): `unstable` Pyreon-bundled 22.2 µs vs Preact 19.6, alien 21.2, Vue 27.1; `manyToOne` Pyreon-bundled 52 µs, fastest (alien 80, Preact and Vue 128); `createComputed` Pyreon-bundled 27 µs vs Preact, alien and Vue ~12 µs. The creation gap is the callable's `setPrototypeOf` (the same cost as signal creation above) plus registering each computed with its scope, which those three do not do. The third-party run (README, "Third-party reactivity gate") is the source to quote.

### Process count and CI (2026-11-25)

Windows from one process share its JIT tiering and heap layout, so the harness resamples processes first, then windows within each. `--processes N` sets the count (default 6; `--quick` uses 2 and prints that its verdicts are provisional); `--sections` and `--libs` narrow the cells; `--json` keeps every process's windows (`processes`) with the pooled CV, the between-process CV and the within-process CV, which `scripts/bench/ab/analyze.ts` reads.

Why 6: one bun/JSC run of 12 processes × 10 windows for `pyreonFolded` and `alien` on all nine sections (17 cells, load1 2.4–2.8, load5 5.4 → 3.8 from earlier builds). The median between-process CV was 2.4% against a within-process CV of 0.75%; for diamond, effect and cutoff the between-process spread was 4–7× the within-process spread. An A/A test split each cell's 12 processes into two disjoint random groups of k (40 draws per cell) and counted how often the two CI95s came out disjoint, i.e. a false win or loss between identical code:

| k processes | pooled bootstrap (old) | cluster bootstrap | median CI half-width (cluster) |
| --- | --- | --- | --- |
| 2 | 24.7% | 16.5% | 0.97% |
| 3 | 22.9% | 5.6% | 1.41% |
| 4 | 25.3% | 3.1% | 1.58% |
| 5 | 23.1% | 1.5% | 1.52% |
| 6 | 26.0% | 0.4% | 1.49% |

The old harness (3 processes, pooled) called about one identical pair in four a win or a loss; 3 clustered processes still about one in eighteen. At 6 the single-run false rate is under 1% and the CI half-width is about 1.5%, so a gap below roughly 3% reads as a tie. One engine, one run: re-measure under node (`--runtime node`) before relying on it there.

Mechanisms in place in the PRE-GRAPH core (all in `packages/core/reactivity/src/`; see the note above):

- `_tpl()` clone + `_bind()` static-dep tracking; `TextNode.data` for reactive text.
- Hot module state on `const` holder objects (`_t` tracking frame, `_b` batch state, `_c` cleanup frame, `_sc` scope frame, `_tr` trace list), never module-level `let`s: V8 pays a context-slot load + TDZ hole check per module-`let` access and hoists neither across calls (~1.9 ns vs ~0.1 ns per three-variable save/set/restore; JSC no difference). Measured 2026-11-05 vs main, holders only, interleaved processes, n=25: V8 diamond −32% (6,692 → 4,551 ns, now ahead of Preact's 6,075), deep chain −26% (146,993 → 108,644 ns), wide fan-out −8%, effect propagation −21%, batch −10%; JSC diamond −8%, fan-out −8%, batch −6%. Zero bytes per instance. One-letter field names because a minifier never renames a property (+79 B gz vs +146 B for descriptive names). Locked by `no-hot-module-let.test.ts`.
- Inline single-subscriber slots (`_d1` direct, `_s1` tracking) promoting to a `Set` on the next subscriber.
- `_set` inline-batch direct dispatch, and a no-subscriber write fast path that skips the batch window.
- Verify-mode dep reuse (`tracking.ts:runVerify`): a steady-state effect/computed re-run verifies its previous deps positionally instead of rebuilding them — zero Set ops and zero allocations per re-run.
- Effect queue (`batch.ts`): an array + intrusive per-effect membership flag (`_eq`) + pass-generation counter (`_vg`), instead of Sets. The drain never truncates an already-empty queue (`arr.length = 0` costs ~16 ns even on an empty array, on V8 AND JSC) and empties a one-entry effect pass with `pop()` (V8's `length = 0` on a non-empty array costs ~25 ns and drops the backing store). Measured 2026-11-05 vs main: a diamond read by an effect −39% V8 / −19% JSC, batch −12% / −7%. Popping in the tier-1 loop too regressed a 50-deep effect-read chain +11% on V8 and was rejected.
- Computed-notify discrimination (`batch.ts`): an own `_rc` flag stamped by `_markRecompute`, not a `WeakSet`. Every notify an enqueue or dirty walk sees is checked; for an effect the answer is "no", and an absent-property read on effects that all share one shape is an inline-cache hit where `WeakSet.has` is a hash lookup. Measured on V8: wide fan-out −13%, batch-50 −14%, diamond −9%; JSC neutral (effect propagation is bimodal in both arms, chain within 1%).
- Lazy computeds propagate dirtiness inline during the write's notify phase (`propagateLazyDirty`). Single-subscriber chains are walked iteratively via the `notify._c` back-ref stamped by `_markRecompute` — no closure call or WeakSet lookup per hop, no stack growth at any depth. Eager `{ equals }` computeds settle in the tier-1 queue before effects.

**Deep chain after the holders (2026-11-05): the remaining ~1.4× on V8 is mostly the READ pull.** A no-inline profile on main put `runVerify` + computed `read` + `trackSubscriber` + `propagateEagerChange` at ~68% and the write cascade (`propagateLazyDirty`) at ~10%. Measurement-only ablations of the read path each moved ≤4% (no `try/catch` 0%, direct `Object.is` 0%, inlined verify fast path 0%, `runVerify` inlined into `read` +4% worse, no `propagateEagerChange` −4%, no shrink check −3%). The Preact-style versioned pull for unobserved computeds removes only the write share, costs +24 B per signal and +8 B per edge, and re-opens the tier-1 topo-staleness class; it was evaluated and NOT built. Re-open only with an explicit memory budget, behind a fuzz of observed↔unobserved transitions mid-batch, and measure an effect-read chain too — the redesign does nothing for an observed chain.

Declined micro-optimizations (measured on JSC; the current code was already fastest):

- Sole-subscriber extraction: `subs.values().next().value` is fastest (`for…of`+break 1.4× slower, `Set.forEach` 3.1×).
- Hoisting `Set.prototype.size` in `notifySubscribers`: no measurable delta; JSC folds the getter.
- Replacing `Object.is` in `_set`'s equality gate with an inlined expression: slower; `Object.is` is intrinsified.
- Part of the per-hop deep-chain cost is the Set-iterator extraction above; subscriber storage is a `Set` shared by verify-mode deps, `_set` dispatch, `subscribe()` and devtools, so an intrusive-list rewrite is a declined cross-cutting trade.

## Head, styler, validate

Figures in `BENCHMARKS.md` §9. The head comparison is fair only when both sides serialize to the HTML string (Pyreon's resolve-only path against unhead's resolve-and-serialize overstates the lead).

## Fundamentals head-to-heads

All figures, wins and losses, are in `BENCHMARKS.md` §10. Notes that affect how to read them:

- **store** vs Zustand/Jotai: the hot path keeps `[key, signal, initial]` per field in ONE stride-3 array (three parallel arrays cost −360 B per two-field store on V8, where each `[]` reserves 16+ slots on its first push). Object-form `patch` runs its loop inside an inline batch window (`_openBatch`/`_closeBatch` from `@pyreon/reactivity/internal`, ≡ `batch(fn)` without the closure) and allocates its events array as `[ev]` on the first change; measured 2026-12-09 (lab harness, bundled + NODE_ENV-folded, 2 runs × 10 processes, disjoint CI95): V8 patch with subscriber −14/−15%, without −10/−11%, store creation −7/−8%; JSC ties. Two harness traps on the `store` row: `bench/store-bench.ts` runs unbundled source, so in bun every dev gate on the subscribed path is a live `process.env` read (+20 ns on patch-with-subscriber, which folded beats Zustand); and its `setup` ids are never hashed before the timed lookup (−56 ns V8 / −23 ns JSC when pre-hashed, as a source literal is). The setup gap itself is the per-field signals the user's setup creates plus the id registry; the gap to nanostores on patch is its replace-not-merge contract with no per-key events. With-subscriber `patch` suspends the store's change detector with an O(1) `_s` field swap (`_suspendSoleSubscriber` / `_resumeSoleSubscriber`) when the detector is the sole raw subscriber, guarded by a `detectorEpoch` counter that falls back to per-listener delete/add when user listeners share the field or a mid-patch side effect re-wired the detectors (`packages/fundamentals/store/src/index.ts`). "Leave detectors attached and ride the batch queue" was measured slower. `setup` is an architectural loss (per-field signals + registry, paid once per store id); its store ids are pre-built outside the timed loop so no arm builds a string inside it. The public methods are arrow closures over `this`, not `.bind(this)`: a JSC bound function is the heavier object, and the switch measured −34% per store created (525 [490–550] → 350 [339–371] ns, interleaved, disjoint CI95) and −272 B retained per store (1,624 → 1,352 B); per-op process isolation and untimed between-run resets keep harness heap from inflating it.
- **i18n**: `Intl.PluralRules` is memoized per locale (the bench caught a plural regression).
- **permissions**: only the fair resolver-race rows compare resolvers; memo-hit rows are a cache read.
- **query** vs `@tanstack/react-query`: both wrap the same `@tanstack/query-core`, so this measures the adapter. On a data-only change, an intra-component reader of 8 fields re-runs 1 field derivation and 0 components in Pyreon vs 8 derivations + 1 re-render in react-query. Cross-component (one component reads `status`, another `data`) is a tie — react-query's tracked props are field-aware across components. Mount is a tie. Runs in happy-dom.
- **http** vs ky/ofetch/redaxios/axios (`bun run --filter='@pyreon/http' bench:http`): every client goes through one stubbed `globalThis.fetch`, so rows isolate wrapper JS; the `bare` column is a floor, not a competitor. Static header objects are folded lazily at first request (an eager fold at creation measured slower; client creation still trails ofetch/redaxios) and snapshot there; function header sources stay live per request. Base clients disable Pyreon's and ky's default timeouts to match ofetch/redaxios/axios; the `GET → decoded JSON (library defaults)` row keeps every client at its out-of-the-box config, so the default timeout cost (Pyreon 30 s, ky 10 s) is measured too. This is CPU wrapper overhead: invisible for one request over a real network, relevant at SSR/loader fan-out volume.

## SSR harnesses

- `bench:ssr` (`scripts/bench/core/runtime-server.ts`) is Pyreon-only throughput, not a comparison. It forces production via the self-re-exec guard, pools windows with a bootstrap CI (flags `~noisy` when the half-width exceeds 10% of the median), warms adaptively, randomizes scenario order, and gates correctness. Running it in dev mode makes results swing ~100× between identical runs as the devtools registry grows.
- `bench:ssr-cross` (`scripts/bench/core/ssr-crossframework.ts`) renders the same tree through Pyreon/React/Preact/Solid behind a byte-identical output gate, one bun child per scenario. A shared process lets scenarios contaminate each other through the JSC heap (a byte-identical emit moved 22%). `--scenario=<label>` is the A/B unit; `--no-isolate` restores the shared sweep.
- The `examples/benchmark` `bench-ssr.ts` compares compiled SSR idiomatically against Vue/Svelte/React (`BENCHMARKS.md` §5).

### SSR `h()`-path floor

Self-time on the `h()` path is structural: `renderChildList`, GC, `escapeHtml`, `renderNode`, `renderElement`. The GC is VNode allocation inherent to `h()`. Rejected:

- Replacing `acc += r` with an array join in `renderChildList`: concat wins at every size (V8 builds ropes).
- Chasing the GC on the `h()` side: nothing removes per-render VNode allocation.

Headroom lives in widening compile-to-string `_ssr` eligibility (5–6× faster than `h()` on `bench:ssr-cross`).

### `_ssr` eligibility rules

- Self-closing roots, nested self-closing elements, and `.map`/`<For>` item bodies are eligible in both backends. A void element given explicit children still bails (the runtime drops them).
- A DOM wrapper holding a component child is eligible via `_ssrDeferred(() => _ssr(...))` (`packages/core/runtime-server/src/index.ts`). An `_ssr` hole is an eagerly evaluated argument; rendering a component has context side effects, so the whole call is deferred to its render position. Otherwise `<Provider><div><Consumer/></div></Provider>` renders `Consumer` before `provide()` runs and reads the context default. Rule: a compile-to-string hole may contain a pure value read, never a render with context side effects, unless the construct is deferred.
- Test compile-to-string changes in component-children and module-const positions, not only at top level, where eager and deferred evaluation coincide.
- Before trusting a green e2e on this path, confirm `ssrTemplate` was on: it auto-enables only when `@pyreon/runtime-server` resolves from the app.
- `transformJSX` prefers the native backend. A JS-only edit measures as "no change", and `bun run build` does not rebuild the `.node` binary — use `build:native`.
- Assert on the root element's emit, not on `_ssr(` substring presence; a salvaged sibling makes a substring check false-positive.
- Measure eligibility changes on `bench:ssr-cross`, not a bespoke harness (an async-promoted `h()` arm against a synchronous `_ssr` arm once reported 97×).

### Client `_tpl` self-closing roots

The client template path pre-gates self-closing roots out of `_tpl` (`tryTemplateEmit`). Closing that gate is a no-op: for a single element `cloneNode` and `createElement` do the same DOM work (measured 1.01×). `_ssr` wins by replacing VNode allocation with string concatenation; `_tpl` wins only by amortizing a subtree parse. Measure before porting a fix across gates that look alike.

## Declined DOM-path levers

- The per-row `NativeItem` wrapper `_tpl` returns is the largest JS allocator on create-10k, but the op is dominated by the harness's deliberate forced layout and GC, and `NativeItem` is a compiler↔runtime contract consumed by `mountChild`, `hydrateRoot`, and `<For>`. The win is below measurement.
- For create and clear ops, profile before optimizing. `getBoundingClientRect` dominating a profile is the harness working as designed. See `.agents/guides/benchmarks/README.md` ("Create/replace gap", "Clear rows") for the current decomposition.
