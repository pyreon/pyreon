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
  - Use the `tracking.ts` frame helpers (`runCollect` / `runVerify`); `runWithHooks` saves `getCurrentHooks()` and restores it (`packages/core/core/src/component.ts`).
  - Tests: `reactivity/src/tests/verify-deps.test.ts` ("frame-restore regressions"), `core/src/tests/lifecycle-frame.test.ts`, `runtime-dom/src/tests/nested-setup-hooks-frame.test.tsx` (compiled through the real `transformJSX`; vitest's JSX transform never emits `_tpl`).

---

### Dispatching a computed's direct subscribers during an inline recompute

An inline write-time recompute may mark dirty and propagate, but direct (`_d1`/`_d`) subscribers must fire in the batch drain.
  - Inside `batch(() => { a.set(); b.set() })` the value is torn between writes, so an inline dispatch fires on half-updated values (`[12, 30]` instead of `[30]`) and a torn eval that throws reports a phantom error.
  - `computed.ts:propagateEagerChange` defers the dispatch via `enqueuePendingNotification`; the `_dirty` guard keeps it idempotent.
  - The write-time dirty cascade must stay depth-bounded: `batch.ts` recurses while `_cascadeDepth` is below `MAX_CASCADE_RECURSION`, then switches to an explicit stack. An overflow caught downstream would otherwise clear `_dirty` with a stale value (a silent lost update).
  - Test: `reactivity/src/tests/batch-glitch-freedom.test.ts` (includes a 10,001-deep chain).

---

### Trusting a pulled dep's cache during a subscription-order drain

Tier-1 drains in subscription order, not topological order, so a queued evaluator must never read a dep that was queued but not marked dirty.
  - Dirty-mark every computed inline during the write's notify phase, so a pull-read evaluates a dirty dep in place.
  - Clear an entry's queue-membership flag before running it, so a re-notify after its visit re-queues it instead of being deduped away. A DAG settles in at most depth sweeps.
  - The old direct inline eager path was faster because it was wrong (torn and stale); do not chase that speed.
  - Never end the write walk early while computeds remain below the marked node (a runner sighting, a direct updater, an `{ equals }` notify). Mark them STRICT CHECK instead (resolve deps first, never evaluate on a guess): a skipped computed keeps its clean flag and a pull before the owner's refresh returns its stale cache, while a DIRTY mark makes a fresh-object computed re-run its effects. Tests: `staleness-fuzz.test.ts`.
  - Code: `computed.ts:createComputed` (the read's dirty branch is the single evaluator) + `batch.ts` (`enqueueEagerRefresh`, `recomputeQueue`). Test: `reactivity/src/tests/tier1-topo-staleness.test.ts`.

---

### A queue routing rule that is only valid while a pass runs

The effect drain parks a re-enqueue of an effect that "already ran this pass" in `nextEffects`, which is promoted once at the end of each pass.
  - If that rule is still in force BETWEEN passes (a tier-1 refresh after the pass re-queues an effect that ran in it), the entry lands after the promotion, the loop sees its live queues empty and exits, and the effect never re-runs: a silent lost update. `runEffectPass` closes its generation (`_b.g++`) on exit, so outside a running pass every enqueue goes to the current queue.
  - Any new queue or routing flag must answer: who drains an entry added after the loop's last look? Test: `contract/bug-regressions.test.ts` (B1).

---

### Notifying the reader that pulled the change

A read that re-evaluates a changed computed propagates the change to the computed's subscribers. The reader doing the read is one of them, and it is reading the new value right now.
  - Re-queueing it ran every such effect twice per change (twice at creation, the second time nested inside the first). `computed.ts:pullReader` skips that reader unless it already read the computed earlier in the same run, when its earlier read is stale and the re-run is real. Test: `contract/bug-regressions.test.ts` (B2).

---

### [FIXED, 2026-12] Entering a run inside itself

(#5499): a write during an effect's or a binding's FIRST run ran it again in the middle of that run (later runs are started with a batch open, so there the write was queued). Two runs then built the same content: a list whose row writes the list showed rows 1,2,3,1, and one stayed when the list was cleared. A first run that is asked for another one now only notes it (`runAgain` in `batch.ts`), and the next run comes right after it. A new kind of runner (`run` plus its own first call) has to do the same; guarding each caller, as the list and range mounts did with generation counters, leaves the next caller open.
  - `onCleanup` callbacks registered before a throw are kept the same way (they used to be dropped).
  - Test: `contract/bug-regressions.test.ts` (B3).

---

### Running content before the boundary that is about to remove it

`<Show when={has}><p>{user().name}</p></Show>` with a computed `has` read `null.name` on sign-out, because the text reads `user` directly and was queued at once, the boundary only after its computed was evaluated. Subscribing the boundary first does not help: queue order is not ownership.
  - Every new kind of runner captures `_b.o` when it is created and calls `_waits(owner, run)` before a re-run; every new kind of boundary that keeps its content must BE the owner while it mounts (an `effect()` is; a direct updater goes through `_ownContent`). What the queue holds and what owns the content must be the same function, in development too: `direct()` wraps its updater there.
  - A binding of a template that subscribes with `source.direct(run)` passes `true` as the second argument, and so does everything that forwards `direct` (`_rpd`, `wrapSignal`). Without it the run counts as a listener of the application: it does not rest in content that leaves, no `<ErrorBoundary>` shows what its computed throws, and each binding carries a field that `direct()` writes. `DirectSource` in `runtime-dom/src/template.ts` makes the argument required; use that type. Tests: the tables of parts in `update-errors-boundary.test.ts` and `content-that-leaves.test.ts` (a new helper of the compiler gets a line in both).
  - Do not fix a report of this kind with a `?.` in the content, a `try` around the binding, or by running all boundaries before all effects: an effect that measures the page needs the bindings before it to have run.
  - A test that only looks for an error is not enough, because the error of removed content is dropped: count the runs as well. Tests: `runtime-dom/src/tests/owner-first.test.tsx`, `contract/content-waits.test.ts`.

---

### Stale closures

`signal.peek()` captured in long-lived closures loses reactivity.

---

### An effect that reads a counter it also writes

The write re-queues the effect, and the batch re-runs it up to `MAX_PASSES` (64) times before dropping it with only a generic MAX_PASSES console warning.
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

### Dropping a schema error whose key matches no field

Code that maps a validator's keyed errors onto a fixed field set must route unmatched keys, never drop them. "Matched no field" means invalid.
  - Adapters flatten nested issues to dot-path keys (`"address.city"`) and whole-form errors to `""`.
  - `packages/fundamentals/form/src/use-form.ts`: `matchSchemaErrorForField(schemaErrors, name, fieldNames)` routes to the most specific registered field (an exact leaf field wins over its ancestor object field); `orphanSchemaErrorKeys` marks leftover keys as the form's `error`. Both the submit `validate()` and blur paths use them.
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
  - Third-party code cannot be asked to use `Object.hasOwn`, so a compat layer hands out props with the usual prototype: vue-compat one object for the whole life of a component (live props stay getters in it), react- and preact-compat an ordinary copy per render. solid/svelte-compat already hand the user component a rest-destructured copy. `nativeCompat` components keep Pyreon semantics.

---

### JSX spread on a component copies getter props by value

An object spread fires every getter, so `<Comp {...source}>` would freeze reactive props.
  - The compiler emits `<Comp {..._wrapSpread(source)}>` (`compiler/src/jsx.ts:handleJsxSpreadAttribute` + `native/src/lib.rs:handle_jsx_spread_attribute`). `_wrapSpread` (`core/src/props.ts`) re-brands getters as `_rp` thunks via `Reflect.ownKeys`; getter-free sources pass through unchanged. An element takes `_wrapSpread(source, 1)`, or `_applyProps` on a template root (see the next entry).
  - Framework packages are not compiled by Pyreon's compiler, so a JSX spread there is a plain object spread; use `h(Comp, mergeProps(a, b))`.

---

### [FIXED, 2026-12] A spread on an element was live only on the template path (#5405)

An element that does not compile to a template (an attribute after the spread, self-closing, a component child, a `key`, a spread below the root) reached `h()` with a plain `{...source}`, so every live attribute was read once, on mount and on hydration.
  - One rule: a spread behaves like the same props by name. An object goes through `_wrapSpread(source, 1)` on the h() path and `_applyProps` on a template root; both resolve a getter's handler per event through `_liveAttr`. A dynamic ARGUMENT (`{...getInputProps()}`) can change its names, so it takes `_liveSpread`, never a template. The exception is an element that holds an `await` or `yield`: there the call is made once, where it stands.
  - `h('input', { ...props })` in uncompiled code is still a plain object spread: pass the object itself, or `mergeProps(a, b)`.
  - A handler BY NAME stays evaluated once (`onClick={debounce(save)}`); do not "fix" that to match.
  - A getter over a whole object that is made anew tells EVERY reader of every change. Compare before writing: the same `value`, `checked` or `open` again undoes what the user did, the same `src` or HTML loads again (`contentOf` in `runtime-dom/src/props.ts`; `class`, `style` and HTML objects are made anew too, so compare what they say, not their identity). But compare ONLY when the object was made anew: when the value's own source changed, write it even if it is equal, as by name, or an app that corrects what the user types (`value: () => digits(text())`) leaves the wrong text in the field. An event may change both, and the binding then runs once, so a new object does not say that the value's own source stayed: let that source mark the change itself. `children` are built again and lose the typed text and the focus. Put them in a signal of their own, which tells its reader only about another value, filled by a binding that ends with the element. A `computed` does the same, but no mount bundle has it otherwise (0.9 kB).
  - A getter that stands in for an attribute uses up one level of function: it must call a function value itself, or `title={props.title}` with an accessor writes the function's source text.
  - Ask for a name with `Object.hasOwn`, never `in`: `'constructor' in {}` is true.
  - When a feature has two emit paths, the table test runs every shape over both, on mount, hydration and the server, and on value, handler and removal. Locks: `runtime-dom/src/tests/element-spread.test.ts` + `.browser.test.tsx`, `compiler/src/tests/element-spread-emit.test.ts`.

---

### Wrappers that copy props by value

`result[key] = source[key]`, `{...a, ...b}`, `Object.assign` and rest-destructuring all fire getters and freeze reactive props.
  - Copy descriptors: use `mergeProps` / `splitProps` / `removeUndefinedProps` from `@pyreon/core`, or `Object.getOwnPropertyDescriptors` + `Object.defineProperty`. Never hand-roll a copy loop.
  - A getter that joins two values reads BOTH when it is asked. The styler's class getter read the user's class live and kept the generated one from setup, so the next change of the user's class brought the first style back (#5430).
  - Write companion keys (`ref`, overrides) with `Object.defineProperty`; plain assignment to a getter-only key is a no-op (sloppy) or throws (strict).
  - Fixed instances: `rocketstyle` (`utils/attrs.ts`), `styler/src/forward.ts:buildProps`, `ui-core/src/utils.ts:omit`/`pick`, `kinetic/src/kinetic/createKineticComponent.tsx` (`splitProps` with `KINETIC_KEYS`; renderers pass `mergeProps(htmlProps, { ref, style })`). Test: `kinetic/src/__tests__/kinetic.browser.test.tsx`.
  - Compat component wrappers too: `solid-compat` and `svelte-compat` stripped their internal child-instance symbol with a rest-destructure, so every getter prop from a Pyreon-native parent froze at mount (now `splitProps(props, [_CHILD_INSTANCE])[1]`, which also keeps `Object.prototype`). Test: `*-compat/src/tests/reactive-props-wrapper.test.ts`.
  - The runtime's own children merge too: `mountComponent` was fixed to `mergeProps` but `hydrateComponent` kept `{ ...vnode.props, children }`, so `h(Inner, props, 'label')` (a component forwarding its own getter props with a positional child) stayed live when mounted and froze when hydrated. Both now call ONE builder, `componentProps` (`runtime-dom/src/mount.ts`). Rule: when mount and hydrate do the same job, share the function — a fix to one copy leaves the other open. Compiled JSX does not reach this branch with a getter (`_wrapSpread`; the automatic runtime puts children in props). Tests: `runtime-dom/src/tests/hydrate-children-merge-getters{,.browser}.test.tsx`.
  - The same split hit user teardown callbacks: `mountComponent` caught a throwing `onUnmount` (log + `reportError`), `hydrateComponent` ran the hooks bare, so removing a hydrated `<For>` row whose component threw escaped as "Unhandled effect error" and left the rows on screen. The class is wider than the hooks: any USER code a teardown reaches can throw (an `onMount` cleanup, an `onCleanup` in `onMount` that `scope.dispose()` runs, a ref callback receiving `null`, an effect's cleanup), and before the fix several of them aborted the teardown on BOTH paths. Rule: every teardown step that can reach user code continues past a throw and reports it. Mechanism: guard at the SOURCE, where the user code runs, not in the loops that reach it (a loop guard covers one shape and hides nothing new): `guardTeardown` / `releaseRef` (`runtime-dom/src/teardown.ts`) for unmount hooks, `onMount` cleanups and ref releases (callback refs, an object ref's `current` setter; a falsy ref is no ref and is never touched); `EffectScope.dispose()` guards each registered cleanup (`reactivity/src/scope.ts`, reported through the effect error handler, so as `phase: 'effect'` with no component name); effect cleanups were already guarded. Test: `runtime-dom/src/tests/hydrate-unmount-hook-throw.test.tsx` (every source × mount and hydrate × row removed, list cleared, root disposed).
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

### Checking subscribers by reading `_d` or `_s` alone

Both subscriber channels are tiered, so a one-field presence check misses single-subscriber signals.
  - Direct channel: `_d1` (inline) then `_d` (Set). Tracking channel: `_s1` (inline), then `_s` holding a second inline subscriber as a function, then a Set in `_s` (with `_s1 === null`) for 3+.
  - Use `_hasSubscribers(sig)` / `_tierCount` from `@pyreon/reactivity`; inside reactivity use `addSubscriber` / `removeSubscriber` from `tracking.ts`. Never call `.size`/`.delete`/iterate on `_s` directly.
  - `addSubscriber` must stay idempotent, and code adding to the tiers must promote inline occupants first, or a subscriber is stranded. `@pyreon/store` wires field detectors on the first `api.subscribe()`, after components already tracked the field (test: `store/src/tests/subscribe-after-tracked-read.test.ts`).
  - Fixed readers: `dropUnused` in the store of `solid-compat`, the devtools graph, `createSelector`'s sweep.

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

### Re-reading tiered subscriber storage after dispatching

A dispatched subscriber can add a third subscriber, promoting the inline slots into a Set, so an identity check against the inline slots skips a live subscriber.
  - Snapshot the subscribers, then ask "still subscribed?" with a predicate covering every shape (`createSelector.ts:isSubscribed`, whose `typeof s !== 'function'` discriminator mirrors `removeSubscriber`).
  - `signal.ts`'s `_set`/`_trigger` and `batch.ts:propagateLazyDirty` never re-read, so they are safe. Test: `reactivity/src/tests/createSelector-tier-promotion.test.ts`.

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
