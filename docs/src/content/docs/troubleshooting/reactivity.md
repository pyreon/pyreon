---
title: "Reactivity Mistakes"
description: "Common reactivity mistakes in Pyreon and how to fix them."
---

> **Generated** from `.agents/rules/anti-patterns.md` (the same source as MCP `get_anti_patterns`). Each entry is a real mistake + its fix; where a detector code is listed, the linter / `pyreon doctor` / MCP `validate` catches it automatically.

### Bare signal in JSX text

`{count()}` → wrap in `{() => count()}` or let the compiler handle it.

---

### [FIXED, 2026-10] A fixed-dependency fast path (`_bind`) handed an expression whose dependency set is not provably stable — the conditional-read class (#3782).

The template emitter combined every general reactive attr (`disabled={() => pending() && !failed()}`) into one `_bind(() => …)`, which tracks ONLY on its first run (re-runs call `fn()` untracked). Any read the first run did not reach — behind `&&`/`||`/`??`/`?:`/`?.`, inside a user function that reads conditionally, or through a props getter whose own body does — never subscribes, so the DOM goes stale after the short-circuit flips (shipped since `_bind` existed; `renderEffect` re-verifies deps each run, `_bind` never does). **Fix at the choke point, not per shape**: `hasFixedDeps`/`has_fixed_deps` (jsx.ts + lib.rs, byte-identical verdicts, locked by a native-equivalence block) admits `_bind` only when every tracked read is UNCONDITIONAL and from a known signal/computed call (or a pure builtin); an arm with no tracked read (`a() ? "x" : "y"`) is still stable; unknown calls, props member reads, prop-derived consts, tagged templates, block/function accessors are never provable and emit a per-expression `renderEffect`. A false "no" costs a verify-mode re-run; a false "yes" ships a stale UI, so the check is conservative. **Rule: any helper that skips re-tracking is only valid for expressions whose dependency set the CALLER can prove constant — "compiler-emitted" is not that proof.** Bisect-verified per backend in `runtime-dom/src/tests/bind-conditional-deps.test.tsx` (compiled through the real transform; 12 specs fail with the classifier bypassed in either backend).

---

### Resetting module-level frame state to a constant instead of restoring it

Tracking collectors, owners and the lifecycle frame nest, so frame exit must restore the value captured at entry, never reset to `null`.
  - Reset-to-null at depth 2 silently drops work: a nested `effect()` dropped the outer effect's later `onCleanup()` calls; a computed's first eval inside an effect left the effect's later reads subscribed but unrecorded (retained after `dispose()`); `runWithHooks` dropped every `onMount`/`onUnmount`/`onUpdate`/`onErrorCaptured` registered after a nested child mount.
  - Nesting is not visible in the calling code: `_tpl(html, bindFn)` runs `bindFn` synchronously, so `const box = <div>{show && <Child/>}</div>` runs `Child`'s whole setup inside the parent's.
  - Save the tracking frame at run entry and restore it at exit, as every run in `@pyreon/reactivity` does (`updateComputed` in `graph.ts`, `EffectNode._x` / `BindingNode._track` in `effect.ts`); `runWithHooks` saves `getCurrentHooks()` and restores it (`packages/core/core/src/component.ts`).
  - Tests: `reactivity/src/tests/verify-deps.test.ts` ("frame-restore regressions"), `core/src/tests/lifecycle-frame.test.ts`, `runtime-dom/src/tests/nested-setup-hooks-frame.test.tsx` (compiled through the real `transformJSX`; vitest's JSX transform never emits `_tpl`).

---

### Dispatching a computed's direct subscribers during a mid-batch evaluation

A computed may be evaluated mid-batch (a pull), but its direct (`_d1`/`_d`) subscribers must fire in the flush, once, on the settled value.
  - Inside `batch(() => { a.set(); b.set() })` the value is torn between writes, so an inline dispatch fires on half-updated values (`[12, 30]` instead of `[30]`) and a torn eval that throws reports a phantom error.
  - `graph.ts:computedChanged` only sets `F_DIRECT_STALE`; the computed sits in the flush queue as a watcher and `runComputedWatcher` fires the updaters at its turn, if the settled value changed.
  - Marking and resolution must stay iterative (`propagate` / `checkDirty` use explicit stacks): a recursive walk overflowed around 8,000 deep, and an overflow caught downstream cleared a stale node's mark with a stale value (a silent lost update).
  - Test: `reactivity/src/tests/batch-glitch-freedom.test.ts` (includes a 10,001-deep chain).

---

### A write walk that both marks and schedules, and stops marking where it schedules

The pre-graph core's walk ended early at every node that booked its own refresh (a gated fan-out, a computed with direct updaters, an `{ equals }` computed), so everything below stayed unmarked and a pull inside `batch()` returned a stale cache (393 stale reads per 1,000 fuzz graphs); its refresh queue drained in subscription order, so a queued evaluator could read a dep that was queued but not yet marked.
  - Marking must be TOTAL (stop only at an already-marked node) and must run no user code; scheduling only queues watchers; evaluation is a separate pull that resolves "maybe stale" bottom-up. That is the graph core (`graph.ts`: `propagate`, `checkDirty`, `refreshComputed`).
  - A "maybe stale" mark (PENDING) is not "certainly stale" (DIRTY): PENDING resolves its deps before deciding, so a fresh-object computed below an unchanged node is not re-run on a guess.
  - Tests: `staleness-fuzz.test.ts`, `tier1-topo-staleness.test.ts`, `contract/differential-fuzz.test.ts`.

---

### A queue routing rule that is only valid while a pass runs

The pre-graph drain parked a re-enqueue of an effect that "already ran this pass" in a second queue promoted once per pass; a re-enqueue between passes landed after the promotion, the loop saw its live queues empty and exited, and the effect never re-ran (a silent lost update, B1).
  - The graph core has ONE queue that the flush re-reads to its end; passes are counted, not queued (`F_RAN`: an entry that already ran opens the next pass).
  - Any new queue or routing flag must answer: who drains an entry added after the loop's last look? Test: `contract/bug-regressions.test.ts` (B1).

---

### Dropping queued work without clearing its marks

Marking stops at an already-marked node, so in the graph core a flush cut short (a throw escaping a raw listener or render binding, `MAX_PASSES`) that left its unrun watchers, and the computeds above them, marked would stop every later write there, and the effect would never run again. `graph.ts:settleDropped` resolves a dropped watcher's marked deps and clears its marks; any new early exit from the flush must do the same. Tests: `contract/errors.test.ts` ("leaves no mark behind"; bisect-verified against `settleDropped`).

---

### A write-path shortcut that is not the queue in disguise

An unbatched write whose only subscriber is one watcher runs it in place (`graph.ts:deliver`) instead of pushing and draining. It is correct only because it leaves EXACTLY the state the queue would: the watcher is marked as marking marks it (DIRTY) and as the flush marks the entry it dispatches (RAN, not QUEUED), it runs inside the window with no tracking frame, what it queues runs after it through the same loop (`drainFrom`, where it counts as pass 0's first entry for `MAX_PASSES`), and a throw drops the rest with `settleDropped`, itself first. Any further shortcut must state which queue state it reproduces and test it against the queued path. Test: `write-dispatch.test.ts` (differential, unbatched vs `batch()`; each spec bisect-verified).

---

### Inferring a walk's level from its stack depth when pushes are conditional

The single-walk `propagate` pushes a continuation only when one exists, so after level 0 descends from its last node a deeper level's continuation lands at the same depth and was marked DIRTY (a wasted re-evaluation below an unchanged node). The walk records that level 0 is exhausted (`zero = -1`). Caught by the differential fuzz; deterministic test in `write-dispatch.test.ts`.

---

### A graph node that is a callable function object

The walks (`propagate`, `checkDirty`, `updateComputed`) load `_f` / `_sh` / `_dh` on every node they visit. On a function object those fields live OUT of object (V8 `%DebugPrint`: `location: properties[i]`, a `PropertyArray`), one more dependent load per field, and on V8 that cost the chain rows 1.2–1.3× alien-signals. The computed's node is a plain class instance (`ComputedNode` in `graph.ts`, every field `in-object`); the callable the user holds is a BOUND function over it (no closure context) whose one own property `_n` points at the node, so a computed stays ≤ its old size (signal + computed 504 B). The scope, the queue and every edge hold the NODE: a scope that received the callable would CALL it on `stop()` (a read, not a dispose). Test: `first-run-and-node.test.ts`; evidence `bench-results-2026-11-23/rc3-v8-node-shape.txt`.

---

### A watcher running before the run that owns it

One write reaches a boundary (`<Show when>`) and a binding it mounted; if the binding runs first it sees the state the boundary is about to tear down (`user()!.email` after `user.set(null)`) and throws out of the write. Which one is queued first depends on which edge to the source was linked first (a computed a header read earlier, a module-level `when` computed), so ordering rules per shape leave another shape broken (review of #4715: main and the PR each broke a different 2×2 cell). The class collapses at the flush, and the rule is about OWNERSHIP, not depth: every effect and binding records the run it was created in (`_o`; set from `_t.e`, through `runUntracked` via `_t.u`, for a sampled first run re-pointed by `_releaseRun`), and `drainFrom` never runs a watcher while a watcher in its owner chain is queued: it moves that watcher to just after the outermost queued owner. Nothing else moves (pulling the owner up instead reordered it ahead of unrelated watchers and broke `@pyreon/calendar`'s focus-follow effect). Consequence for app code: an effect or binding its owner disposes in the same flush no longer runs one last time with the new value, so never rely on a last run for a side effect; do teardown work in `onCleanup`/`onUnmount` and keep state that must survive a re-mount above the boundary. An earlier "shallower creation depth first" rule was both too strong and too weak: it reordered unrelated readers ahead of deeper writers (each re-queue opened a new pass, so a 100-row `<For>` whose rows write a counter hit MAX_PASSES and dropped 67 rows), and it stamped a continuation that mounts after its owner's run at depth 0. A mount that continues after its owner's run (async component, lazy hydration) must re-enter the owner with `_runWithOwner(captured, …)`, exactly as it re-enters the context owner. Direct-tier functions (`subscribe` listeners, `.direct` updaters, `_bindText`) have no owner and run BEFORE effects: one in an owned child that reads other state can still run, and throw, before its owner removes it (as on main); runtime-dom's `_bindDirect`, which evaluates code on the value, becomes a render binding when created under an owner. Tests: `ownership-fuzz.test.ts` (DOOMED / OWNER_PENDING / RUN_COUNT oracles, a many-deep-writers axis), runtime-dom `show-owner-first.test.tsx` (h() and compiled `_tpl`, the direct-binding case, async components on mount and hydrate), bisect-verified.

---

### A dev-only branch inside a small hot core function

`if (process.env.NODE_ENV !== 'production') hook()` is free only where a minifier deletes it. `@pyreon/vite-plugin` folds the expression to a same-length literal in Node SSR builds, and the core micro-benchmark's folded arm does the same, so V8 keeps the dead branch. One dev-only call in `graph.ts:link` measured +18% on a 1 signal → 1 effect re-run (node 26, 2026-12-08, process medians 1,162 → 1,391 ns per 100 writes; lost inlining is the likely cause, not verified). Put dev reporting in a function the dev gate SELECTS at creation (the development signal read closure in `signal.ts`, `readComputedDev` in `computed.ts`), never inside `link`, `trackSubscriber`, `unlinkSub` or `readComputed`. Test: `no-dev-branch-in-hot-read.test.ts` (bisect-verified).

---

### A repeated read after a flipped branch must not add an edge.

When the previous run read something else at the cursor, `link` cannot use "nothing unconfirmed is left"; it must still find the source's newest edge from this subscriber at or before the cursor (`isConfirmed`). Without it each repeated read (`head() % 2 ? a() : b()` in a loop) inserted an edge that the end of the run dropped again: kairo `unstable` 3x slower, mostly GC. The shape is measured (node 26): `link` holds only the two allocation-free checks (adjacent repeat `prev.dep === dep` first, then the steady state `next.dep === dep`) and calls `linkSlow` for the rest. Any slow-path code left inside `link` (even hoisting `dep._sl` above the checks) made 1 signal → 1 effect +28% (1,160 → 1,490 ns per 100 writes), most likely lost inlining; checking `next.dep` before `prev.dep` cost kairo `repeatedObservers` +20%. Test: `repeated-read-after-flip.test.ts` (bisect-verified, 42 → 5 edges).

---

### A first run that pays for re-run bookkeeping

A binding's first run has no previous dependencies, so `purgeDeps` and `settleUnread` can never find anything and the context snapshot need not be restored. In the board page's context V8 did not inline the five-call `_track` → `_call` → `purgeDeps` → `settleFirstRun` → `endBatch` chain, which cost the deep-tree mount +3–4%. `firstRun` in `effect.ts` is one frame and calls `settleFirstRun` only when the run re-queued itself. Keep hot one-per-binding paths to the work they can actually need. Test: `first-run-and-node.test.ts` (unbatched vs `batch()`, bisect-verified).

---

### Clearing a mark that was upgraded during its own resolution

Resolving a node evaluates its dependencies, and an evaluated computed may WRITE a signal the node (or a computed between them) reads. That write upgrades the already-marked node from PENDING to DIRTY without queueing it, because a marked node is assumed queued. A walk that then concludes "not dirty" and clears only PENDING leaves the node DIRTY and unqueued, and since marking stops at marked nodes, it never runs again (B4).
  - `graph.ts:checkDirty` re-reads `F_DIRTY` on every node it pops and on the root before deciding; any new resolution path must do the same.
  - Test: `contract/bug-regressions.test.ts` (B4; bisect-verified).

---

### Registrations made after an effect disposed itself

A run that disposes its own effect and then registers `onCleanup` callbacks, a returned cleanup or inner effects stores them on a node whose `dispose` already ran, so they leaked (inner effects kept re-running). `EffectNode._x` runs its teardown (`_td()`) at the end of a run that ended disposed. Test: `contract/bug-regressions.test.ts` (B5; present on main before the graph core).

---

### Notifying the reader that pulled the change

A read that re-evaluates a changed computed propagates the change to the computed's subscribers. The reader doing the read is one of them, and it is reading the new value right now.
  - Re-queueing it ran every such effect twice per change (twice at creation, the second time nested inside the first). In the graph core the computed links to its reader only AFTER resolving, and a found change only upgrades readers already marked PENDING (`shallowPropagate`), so the reader is reached only if it read the computed earlier in the same run — when its earlier value is stale and the re-run is real. A mark reaching a RUNNING subscriber re-queues it only through an edge its current run already read (`isConfirmed`). Test: `contract/bug-regressions.test.ts` (B2).

---

### Assigning per-run effect state that a re-entered run already set

An effect that wrote a signal it read during its first run used to re-run NESTED inside that run, and the enclosing run overwrote what the inner run stored (inner effects, `onCleanup` callbacks, the returned cleanup), leaking inner effects that not even `scope.stop()` reached. Since design D9 a first run is serialised (it runs in its own batch window; `settleFirstRun` re-runs it right after), so runs never nest, and `EffectNode._x` assigns the run's registrations (its teardown `_td` emptied them before the run). Reintroducing any path that re-enters a node's run must bring merging back.
  - `onCleanup` callbacks registered before a throw are kept the same way (they used to be dropped).
  - Test: `contract/bug-regressions.test.ts` (B3).

---

### Stale closures

`signal.peek()` captured in long-lived closures loses reactivity.

---

### An effect that reads a counter it also writes

The write re-queues the effect, and the batch re-runs it up to `MAX_PASSES` (32) times before dropping it with only a generic MAX_PASSES console warning.
  - Write a counter that exists for other readers with `.peek()`: `version.set(version.peek() + 1)`.
  - The symptom may not look like a loop: in `packages/fundamentals/charts/src/engine/canvas-host.tsx` each re-run called `draw()`, which cancelled the tween the first run started, so the animation snapped.

---

### Missing batch

3+ signal updates without `batch()` → unnecessary re-renders.

---

### Nested effects

`effect()` inside `effect()` → use `computed()` for derived values.

---

### Signals in hot paths

Creating signals inside render functions or loops → create once at component setup.

---

### Reading `.peek()` in effects/computeds

Bypasses tracking, creates stale reads.

---

### One version counter for both content and selection events

When wrapping an imperative engine (ProseMirror/TipTap, CodeMirror) in signals, a single counter bumped by both update and selection events re-evaluates every content computed on each cursor move.
  - Split by event: `docVersion` (content) and `selectionVersion`; content computeds read only `docVersion`.
  - Better: derive content values from the document signal, not the engine. `@pyreon/rich-text`'s `characterCount`/`wordCount`/`isEmpty` walk the `baseJson` signal, so they work before mount too.
  - Code: `packages/fundamentals/rich-text/src/editor.ts`. Tests: `rich-text.browser.test.tsx` ("a pure selection move does NOT re-run content computeds"), `rich-text.test.ts`.

---

### Ternary short-circuit hides a signal read

In `{() => touched() ? error() ?? '' : ''}`, `error()` is never read while `touched` is false, so the accessor never subscribes to it.
  - If the validator sets `error` in the same batch that flips `touched`, the error never renders. Same for `cond && sig()`.
  - Fix: read both first: `{() => { const t = touched(); const e = error(); return t ? e ?? '' : '' }}`.
  - This is normal fine-grained reactivity (Solid, Preact signals, MobX behave the same). Not statically detectable without false positives. See `docs/src/content/docs/reactivity-rules.md` "Conditional Reads Hide Tracking".

---

### Dropping a schema error whose key matches no field

Code that maps a validator's keyed errors onto a fixed field set must route unmatched keys, never drop them. "Matched no field" means invalid.
  - Adapters flatten nested issues to dot-path keys (`"address.city"`) and whole-form errors to `""`.
  - `packages/fundamentals/form/src/use-form.ts`: `matchSchemaErrorForField(schemaErrors, name, fieldNames)` routes to the most specific registered field (an exact leaf field wins over its ancestor object field); `orphanSchemaErrorKeys` marks leftover keys as a form-level `submitError`. Both the submit `validate()` and blur paths use them.
  - Orphan detection must use the same match logic as routing (exact field, `nearestAncestorField`), or it flags already-routed leaf errors.
  - A declarative schema (Standard Schema or `@pyreon/validation` adapter) over a form with dot-path fields receives the nested value shape (`getSchemaInput` via `nestValues`); a plain `SchemaValidateFn` always gets the flat values.
  - `values()`/`onSubmit` stay flat (dot-path keys); `nestValues`/`flattenValues` convert. Limitation: types are flat, so a nested declarative schema needs an `as never` cast.
  - Tests: `form/src/tests/schema-error-routing.test.tsx`, `nested-paths.test.tsx`, `nested-schema-split.test.tsx`, `path.test.ts` (includes a `__proto__` pollution guard).

---

### Accessor interpolated UNCALLED in a template literal

`` `${itemWidth}%` `` with `itemWidth = computed(...)` renders the function source. The compiler's auto-call covers JSX only, not template literals.
  - Fix: `` `${itemWidth()}%` ``, built inside a tracking scope if it must update.
  - The detector fires only on tracked bindings (`signal`/`computed`, or a `useX()` result the file also calls as `x()`); it skips tagged templates (`css`/`styled` take functions) and names re-declared by a non-accessor binding.

**Detected by:** `accessor-uncalled-in-template` — surfaced by `@pyreon/lint` / `pyreon doctor` / MCP `validate`.

---

### Accessor used BARE as an `if`/ternary condition (outside JSX)

A function is always truthy, so `if (!has)` is dead code.
  - Fix: `if (!has())`. The component body runs once, so render-time branching belongs in `<Show when={() => has()}>` or a returned accessor.
  - Inside JSX the compiler auto-calls known signals, so the detector fires outside JSX only. It skips nullable hook results (`if (!router)`), `typeof x === 'function'`, `x == null`, property access, and statements that also call the name.

**Detected by:** `accessor-uncalled-in-condition` — surfaced by `@pyreon/lint` / `pyreon doctor` / MCP `validate`.

---

### Destructuring props

(parameter shape) `[detector: props-destructured-body]` (body shape): `({ state }) => …` or `const { state } = props` reads the prop getters once, so the locals never update.
  - Use `props.state` inside a reactive scope, or `splitProps(props, ['state'])`.
  - `detectPropsDestructured` / `detectPropsDestructuredBody` in `packages/core/compiler/src/pyreon-intercept.ts`. The body detector covers PascalCase components and a returned `(props) => …` HOC arrow (`isReturnedPropsComponent`); it only flags `= props` at the component body's top scope (nested functions re-read `props` and are fine).
  - Not flagged: `const { x } = props.nested`, destructuring another object, destructuring inside `onMount`. The Reactivity Lens (`analyzeReactivity`, LSP inlay hints via `@pyreon/lint --lsp`) shows `static` on such reads.

**Detected by:** `props-destructured` — surfaced by `@pyreon/lint` / `pyreon doctor` / MCP `validate`.

---

### Calling `Object.prototype` methods on `props`

(`props.hasOwnProperty(k)`, `props.toString()`, `` `${props}` ``): a component that receives any reactive (compiler-wrapped `_rp`) prop gets a NULL-prototype props object from `makeReactiveProps`, while a component with only static props gets the plain object it was passed. The prototype is call-site dependent, so the bug shows up on one usage and not another (`TypeError: props.hasOwnProperty is not a function`; the diagnose catalog maps it).
  - Use `Object.hasOwn(props, k)` or `k in props`, and `String(props.x)`. Spread, `Object.keys`, `in`, JSON and descriptor copying are unaffected.
  - Why: a per-instance getter on `{}` makes V8 build a new hidden class per component; the null prototype skips it (deep-tree mount −0.11 to −0.15 ms, 2026-11).
  - The react/preact/vue-compat wrappers call `_compatProps` once per instance to re-link `Object.prototype` in place (getters stay live) — third-party code cannot be asked to use `Object.hasOwn`. solid/svelte-compat already hand the user component a rest-destructured copy. `nativeCompat` components keep Pyreon semantics.

---

### JSX spread on a component copies getter props by value

An object spread fires every getter, so `<Comp {...source}>` would freeze reactive props.
  - The compiler emits `<Comp {..._wrapSpread(source)}>` (`compiler/src/jsx.ts:handleJsxSpreadAttribute` + `native/src/lib.rs:handle_jsx_spread_attribute`). `_wrapSpread` (`core/src/props.ts`) re-brands getters as `_rp` thunks via `Reflect.ownKeys`; getter-free sources pass through unchanged. DOM-element spreads use `_applyProps` instead.
  - Framework packages are not compiled by Pyreon's compiler, so a JSX spread there is a plain object spread; use `h(Comp, mergeProps(a, b))`.

---

### Wrappers that copy props by value

`result[key] = source[key]`, `{...a, ...b}`, `Object.assign` and rest-destructuring all fire getters and freeze reactive props.
  - Copy descriptors: use `mergeProps` / `splitProps` / `removeUndefinedProps` from `@pyreon/core`, or `Object.getOwnPropertyDescriptors` + `Object.defineProperty`. Never hand-roll a copy loop.
  - Write companion keys (`ref`, overrides) with `Object.defineProperty`; plain assignment to a getter-only key is a no-op (sloppy) or throws (strict).
  - Fixed instances: `rocketstyle` (`utils/attrs.ts`), `styler/src/forward.ts:buildProps`, `ui-core/src/utils.ts:omit`/`pick`, `kinetic/src/kinetic/createKineticComponent.tsx` (`splitProps` with `KINETIC_KEYS`; renderers pass `mergeProps(htmlProps, { ref, style })`). Test: `kinetic/src/__tests__/kinetic.browser.test.tsx`.
  - Compat component wrappers too: `solid-compat` and `svelte-compat` stripped their internal child-instance symbol with a rest-destructure, so every getter prop from a Pyreon-native parent froze at mount (now `splitProps(props, [_CHILD_INSTANCE])[1]`, which also keeps `Object.prototype`). Test: `*-compat/src/tests/reactive-props-wrapper.test.ts`.
  - The runtime's own children merge too: `mountComponent` was fixed to `mergeProps` but `hydrateComponent` kept `{ ...vnode.props, children }`, so `h(Inner, props, 'label')` (a component forwarding its own getter props with a positional child) stayed live when mounted and froze when hydrated. Both now call ONE builder, `componentProps` (`runtime-dom/src/mount.ts`). Rule: when mount and hydrate do the same job, share the function — a fix to one copy leaves the other open. Compiled JSX does not reach this branch with a getter (`_wrapSpread`; the automatic runtime puts children in props). Tests: `runtime-dom/src/tests/hydrate-children-merge-getters{,.browser}.test.tsx`.
  - The same split hit user teardown callbacks: `mountComponent` caught a throwing `onUnmount` (log + `reportError`), `hydrateComponent` ran the hooks bare, so removing a hydrated `<For>` row whose component threw escaped as "Unhandled effect error" and left the rows on screen. The class is wider than the hooks: any USER code a teardown reaches can throw (an `onMount` cleanup, an `onCleanup` in `onMount` that `scope.stop()` runs, a ref callback receiving `null`, an effect's cleanup), and before the fix several of them aborted the teardown on BOTH paths. Rule: every teardown step that can reach user code continues past a throw and reports it. Mechanism: guard at the SOURCE, where the user code runs, not in the loops that reach it (a loop guard covers one shape and hides nothing new): `guardTeardown` / `releaseRef` (`runtime-dom/src/teardown.ts`) for unmount hooks, `onMount` cleanups and ref releases (callback refs, an object ref's `current` setter; a falsy ref is no ref and is never touched); `EffectScope.stop()` guards each registered cleanup (`reactivity/src/scope.ts`, reported through the effect error handler, so as `phase: 'effect'` with no component name); effect cleanups were already guarded. Test: `runtime-dom/src/tests/hydrate-unmount-hook-throw.test.tsx` (every source × mount and hydrate × row removed, list cleared, root disposed).
  - The same freeze hides in other shapes (fixed in `@pyreon/elements`): body/parameter destructures; render-prop objects built with eager reads (pass `_rp(() => active())` so `aria-expanded` stays live without re-rendering the trigger); styling bundles computed at setup (`elements/src/utils.ts:hasGetterProps` switches to an accessor bundle that `styler/src/styled.tsx` treats as a reactive axis, bypassing class caches and CPSE via `isReactiveEl`/`bypassElCacheAndCpse`); slot-existence checks at setup (run the body in an accessor when slots are getters).
  - A reactive list body must not return fully keyed vnode arrays built from plain props: `mountKeyedList` never re-renders surviving keys, so the rows freeze. A value a hand-written `h()` row reads EAGERLY (`h('li', { key }, row.label())`) is captured once per key, exactly as in a `<For>` row; make it an accessor (`() => row.label()`). Compiled JSX gets the accessor from the compiler, wherever the JSX sits (see "A JSX-building expression the emit slices" below).
  - Tests: `elements/src/__tests__/reactive-prop-class.test.tsx`, `reactive-prop-class-sweep.browser.test.tsx`.

---

### Fixing one frozen prop when every prop has the same shape

`_rp` is not prop-specific, so when one setup-read prop freezes, audit every prop read off the same holder.
  - Separate live from tracked. In `@pyreon/kinetic`, `show` is the state machine's input and is read tracked (`showAccessorFrom`); every other prop is read live but untracked (`readLive` / `readCallbacks` / `readLiveValue` in `kinetic/src/live-prop.ts`). `watch(source, cb)` runs `cb` inside the effect's tracking scope, so a tracked config read would restart the animation whenever an easing string changes.
  - `readLive` must not auto-call functions: a callback prop's value is a function.
  - Decide per prop and comment the reason at the site: `appear` is a first-mount question; a stagger `interval` is baked into resolved child styles and stays a plain read.
  - Tests: `kinetic/src/__tests__/live-props.test.tsx`, `kinetic.browser.test.tsx`.

---

### Resolving a `children ?? content ?? label` fallback at setup

The `??` fires each getter once, so `<Text label={sig()} />` never updates.
  - Pass an accessor: `children: () => own.children ?? own.content ?? own.label`.
  - A JSX-child accessor (`<Comp>{sig()}</Comp>`) is unaffected; this is about getter-valued props.
  - A unit test asserting `result.props.children` equals the resolved value encodes the broken shape; assert `props.children()` and flip the signal in a real mount.
  - Code: `elements/src/Text/component.tsx` (matches `Element/component.tsx:getChildren`). Test: `elements/src/__tests__/reactive-prop-through-element.browser.test.tsx`.

---

### Checking subscribers by reading one field alone

A source has two subscriber channels, and the direct one is tiered, so a one-field presence check misses subscribers.
  - Direct channel (compiled bindings, `subscribe()` listeners): `_d1` (inline) then `_d` (Set). Tracked channel (computeds, effects, render bindings): graph edges from `_sh`.
  - Use `_hasSubscribers(sig)` from `@pyreon/reactivity`; inside reactivity use `_addDirect` / `_removeDirect` (`signal.ts`) and `link` / `unlinkAllDeps` (`graph.ts`). Never call `.size`/`.delete`/iterate on `_d` directly.
  - `_addDirect` must stay idempotent, and code adding to the tier must promote the inline occupant first, or a subscriber is stranded. `@pyreon/store` wires field detectors on the first `api.subscribe()`, after components already tracked the field (test: `store/src/tests/subscribe-after-tracked-read.test.ts`).
  - Fixed readers: `solid-compat`'s `sweepUnusedSignals`, the devtools graph, `createSelector`'s sweep.

---

### Component props on the direct subscriber tier

`<Row value={sig()} />` read as `{props.value}` binds without a tracking effect.
  - The compiler lowers a bare signal/computed call prop to `_rpd(sig)` (a `REACTIVE_PROP` thunk carrying `.direct`/`._v`/`.peek`) and a template text child reading a prop to `_bindProp(props, "value", node, parent)`, which takes `_bindText`'s direct tier when the getter has `.direct`, else the tracked path.
  - Only the exact bare call qualifies; `sig() + 1`, `String(sig())`, a shadowed name keep `_rp`, and `props.a.b` keeps `bindPolymorphicText`.
  - Limitation: `const props = mergeProps(p, …)` is a plain local to the classifier, so `{props.value}` is static and never updates.
  - Tests: `compiler/src/tests/reactive-prop-direct-tier-emit.test.ts`, `runtime-dom/src/tests/reactive-prop-direct-tier.test.tsx`.

---

### Storing `() => sig()` instead of the signal

`_bindText`/`_bindDirect` use the O(1) direct tier only when the source has `.direct` (a signal or computed). A bare arrow falls back to a `renderEffect` with dep verification and a hashed `Set.delete` on teardown.
  - Store the signal, or a `computed(() => …)` for derived values.
  - This is about what a field holds: `value={sig}` is auto-called to `_rp(() => sig())` (the prop carries the value), while `value={row.value}` forwards whatever the field holds. Check with `transformJSX`. Probe: `examples/benchmark/probe-disposecensus.ts`.

---

### Signal-like wrapper callables missing the internal `_v` field

(enforced by `pyreon/storage-signal-v-forwarding`): `_bindText`/`_bindDirect` read `source._v` directly, so a wrapper that forwards `.direct`/`.peek`/`.subscribe` but not `_v` renders `''` forever.
  - Use `wrapSignal(base, { set })` from `@pyreon/reactivity`; it forwards `_v`, `.direct`, `.peek`, `.subscribe`, `.label`. `@pyreon/storage` (`createStorageSignal`) and `@pyreon/state-tree` (`trackedSignal`) use it.
  - Calling `wrapper()` in a unit test does not exercise the fast path. Test: `state-tree/src/tests/tracked-signal-bind-contract.test.ts`.

---

### Re-reading subscriber storage after dispatching

A dispatched subscriber can add or remove subscribers (promoting an inline slot into a Set), so a walk that dispatches while it iterates can skip a live subscriber or fire a new one.
  - Walk first, run later: graph marking (`propagate`) runs no user code and only queues; the selector marks its two buckets the same way, so the rows run after the source effect. A direct-tier Set is snapshotted into the queue before anything in it runs.
  - Test: `reactivity/src/tests/createSelector-tier-promotion.test.ts`.

---

### Normalizing a prop to an accessor at setup

`toAccessor(props.show)` reads the getter once and wraps a frozen value.
  - Read inside the returned accessor from the live holder: `() => normalize(holder.x)`, as `<Show>` does with `callWhen(props.when)`. A helper that takes `props.x` instead of `props` has already lost the getter.
  - `show={isOpen}` lowers to an `_rp` getter; tests that only pass `show={() => sig()}` cannot see this. Test with an `_rp`-branded prop plus the accessor form as control.
  - Code: `kinetic/src/show-accessor.ts:showAccessorFrom`. Tests: `kinetic/src/__tests__/show-reactive-prop.test.tsx`, `kinetic.browser.test.tsx`.

---

### Reading `useLoaderData()` once in the component body (#4814)

`useLoaderData<T>()` returns a reactive accessor `() => T`, like `useRoute()` and `useMiddlewareData()`. `RouterView` keeps a page mounted while its record, params and loader key are unchanged, so data that changes under the same key (`router.revalidate()`, `staleWhileRevalidate`, `gcTime: 0`, a server loader re-run on a query-only navigation, a client-only cold start filling in after mount) arrives in place and only reactive readers see it.
  - Wrong: `const { post } = useLoaderData()` (destructures a function), `const post = useLoaderData()().post` or `if (!data()) return null` in the body (snapshots), `provide(Ctx, data().page)` with a plain context.
  - Right: `const data = useLoaderData<T>()`, then `{data().title}` in JSX, `<For each={() => data().items} by={…}>`, `<Show when={() => data().post}>`, `useHead(() => ({ title: data().title }))`, an `effect` / `computed`, or return an accessor (`return () => (data() ? <Page view={data()!} /> : null)`) when a whole branch or a plain-context provider depends on it.
  - Code: `packages/core/router/src/loader.ts:useLoaderData`; the remount rule is `sameDepth` in `router/src/components.tsx`. `pyreon doctor diagnose` teaches the symptoms (`useLoaderData … is not a function`, `Property 'x' does not exist on type '() => T'`).

---

### A Plain Mode line the compiler cannot give its apparent meaning

Mutating a property of SHALLOW plain state (`state.raw` / a non-literal initializer), assigning to a `derived` value or a prop, a `signalOf(x)` whose `x` is not a plain binding. The pre-pass compiles these but only WARNS in the Vite terminal, and the running app is silently wrong (a mutation that notifies nobody). **Fix**: replace shallow state wholesale (`cfg = { ...cfg, open: true }`) or use a literal initializer for deep state; lift writes to the owner. The same warnings surface in the editor via the `pyreon/plain-mode-footgun` lint rule and in `validate` / `pyreon check` via this detector — all three read the pre-pass itself, so they cannot disagree with the build. Plain files are also covered by the classic reactivity lint rules that opt into `meta.plainLowered` (they run on the file's compiled form).

**Detected by:** `plain-mode` — surfaced by `@pyreon/lint` / `pyreon doctor` / MCP `validate`.

---

### A pre-pass lowering that the next pass re-interprets

Plain Mode lowered `signalOf(count)` (the identity escape hatch) to the bare `count`, and the JSX pass auto-calls a bare known signal inside JSX — so `<Comp v={signalOf(count)} />`, `onClick={() => watch(signalOf(count))}` and every other JSX position passed the VALUE, on every element path, in both backends (they agreed, so equivalence gates were blind). **Rule: when a pre-pass emits a form whose meaning the next pass decides by shape, carry the intent across explicitly and honour it at every site that decides** — here `SIGNAL_OF_MARK` (`/*@pyreon:signal*/count`, written by `plain.ts` / `plain.rs`) and `isSignalRead` / `is_signal_read` at each bare-signal-as-read site of `jsx.ts` / `lib.rs`. A comment keeps PMTC, source maps and classic emit unchanged. Locks: `compiler/src/tests/plain-signalof-identity.test.ts`, `runtime-dom/src/tests/compiled-plain-signalof.test.tsx`.

---

### A sync effect that writes with `setX((prev) => …)`

The updater reads the library's own atom, so the effect subscribes to what it writes and re-runs forever. Track only your own inputs (`options()`) and wrap the library write in `untrack`.

---

### Partially untracked per-item lookups

Every navigation step in a reactive library (`getRowModel()`, `getVisibleCells()`, `getContext()`) is an atom read. If the per-item signal should be the only subscription, untrack the whole lookup, not just the first call.

---

### Comparing user collections by array identity

Call sites inline literals (`columns: [...]`), so identity changes on every sync and everything invalidates. Compare a cheap structural signature.

---

### "Nothing changed → invalidate everything" fallbacks

Such effects re-run more than once per change as atoms settle, and later passes see advanced baselines. Invalidate only on a detected change; a re-run that detects nothing does nothing.

---

### Not matching the reference bindings' default compare

Read the reference bindings' defaults (compare, laziness, scheduling) and match them.
  - TanStack Store's `createAtom` defaults `compare` to `Object.is`; the adapter passes `computed(fn, { equals: options?.compare ?? Object.is })`. Without it, every options write re-notified every slice subscriber with an unchanged value.
  - Per-row cell lists go through the fine-grained `visibleCells` accessor (row signal + column-geometry slices, lookup untracked); a tracked `each={() => row.getVisibleCells()}` re-runs every row on a single-cell edit.
  - Count re-runs of the loop accessor, not only cells. Tests: `table/src/tests/reactivity.test.ts`, `fine-grained-cell.test.tsx`.

---

### Keeping hand-rolled machinery after adopting the seam

When a dependency gains a reactivity seam, delete the workarounds it replaces (the table adapter dropped its version counter, whole-state diff and `onStateChange` interception).

---
