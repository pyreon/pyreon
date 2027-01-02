---
title: "Lifecycle & Cleanup Mistakes"
description: "Common lifecycle & cleanup mistakes in Pyreon and how to fix them."
---

> **Generated** from `.agents/rules/anti-patterns.md` (the same source as MCP `get_anti_patterns`). Each entry is a real mistake + its fix; where a detector code is listed, the linter / `pyreon doctor` / MCP `validate` catches it automatically.

### Lowering a web input whose value can be EMPTY onto a native control that cannot be — the "no value" state has to be designed, not inherited

(`<Field kind="date">`, #3980): `<input type="date">` holds `""` until the user picks, but SwiftUI's `DatePicker` and Compose's `DatePickerState` always hold a date. Binding the empty string straight through has no faithful outcome: the picker shows a date the user never chose, or the parse fails. **Rule: when the web control's value domain includes "nothing", the native lowering needs an explicit empty state — a placeholder control that only becomes the picker on first interaction, plus a clear action back to `""` — and that state must be a device-tested path of its own.** The same audit applies to bounds: Material's `TimePicker` has no way to disable hours, so a `min`/`max` that the web enforces in the control is applied on CONFIRM on Android; say so in the docs rather than implying parity. Reference: `packages/native/runtime-swift/Sources/PyreonRuntime/PyreonDateField.swift` + `runtime-kotlin/.../PyreonDateField.kt`.

---

### A "keep it mounted" accessor that re-runs on every switch rebuilds its subtree anyway

The `<Tabs>` web panel first returned `seen ? content : null` from an accessor that read the selection, expecting the second run's IDENTICAL `content` array to be left alone. It was not — `mountReactive` skips a re-run only for a `_tpl` NativeItem (or an array of them), because identity cannot tell "unchanged" from "mutated in place" (`signal.trigger()`). Every tab switch tore the visited panel down and rebuilt it, dropping typed text; caught by a node-identity assertion (`expected <input> to be <input> // Object.is`). **Fix: make the accessor depend only on a latch that changes ONCE** — `computed(() => (seen ||= selected() === v), { equals: Object.is })` — so the boundary runs twice in its life (null → content) and never again. Rule: a subtree that must survive must not sit under an accessor whose dependencies keep changing; "returns the same value" is not a contract a reactive boundary honours. Reference: `packages/core/primitives/src/web/Tabs.tsx`; bisect in `tests/navigation.test.tsx`.

---

### Nesting a second `NavigationStack` (or `NavigationSplitView`) inside the router's

SwiftUI does not support nested stacks, and every Pyreon screen is already inside the one `RouterProvider` creates. A primitive that wants push navigation (`<Split>`'s compact detail) must reuse the enclosing stack (`navigationDestination(isPresented:)` on its content) and create its own only when there is none. The router publishes `\.pyreonRouter` in the environment, which is the only reliable "am I inside a stack?" signal — the reason `PyreonSplit` lives in router-swift, not PyreonRuntime. Reference: `packages/native/router-swift/Sources/PyreonRouter/PyreonNavigation.swift`.

---

### Focusing an element from an effect that runs before the binding which un-hides it

`<Split>` moved focus to its back button when `showDetail` flipped, from a `renderEffect` created at setup — which runs BEFORE the root's `data-split-pane` attribute binding re-applies, so the button was still under `display:none` and real Chromium silently refused the focus. happy-dom does not model it (the unit test passed). Defer the focus to a microtask, and assert focus in real Chromium. Reference: `packages/core/primitives/src/web/Split.tsx` + `tests/navigation.browser.test.tsx`.

---

### A shared counter that numbers views in mount order cannot say where a view is

A counter that every `RouterView` bumps at setup fits one chain that mounts once, not N tab panels that mount lazily, a part of a layout that is set up later, or a hook that asks which record its component belongs to. The place comes from context: each view provides its depth, its router and its tab (`ViewScopeContext`, `packages/core/router/src/tab-context.ts`), and the views and hooks inside read them with `viewScopeOf(router)`. Related: a per-tab route computed must return the SAME object when a recompute finds the same top path (memoize on the string), or a fresh `ResolvedRoute` passes the equality gate and remounts the hidden tab's page. Locked in `tests/view-scope.test.tsx` and `tests/tab-stacks.test.tsx`.

---

### [FIXED, 2026-10] A "nothing removed" shortcut that compares COUNTS (`cache.size === n`) is fooled by a duplicate key.

`<For>`'s pure-reorder fast path skipped its stale-row scan when no row was added and the cache held `n` entries. `[1,2,3] → [2,2,1]` satisfies that (n stays 3) while key 3 is gone, so the removed row stayed in the DOM — a production-visible ghost row (duplicates only warn in dev). Fix: count the DISTINCT cached entries the update keeps (a per-update generation stamp on each entry, set in the `cache.get` pass that already ran) and take the shortcut only when that equals `cache.size`. **Rule: "set A is a superset of set B" can be decided by counting only when the counted side is duplicate-free.** Reference: `runtime-dom/src/nodes.ts:mountNewForEntries`; bisect-locked in `tests/for-duplicate-key-stale-row.test.ts`.

---

### [FIXED, 2026-11] Index-addressed passes over a raw key list that repeats a key.

`<For>` promises first-wins for duplicate keys (the row appears once, at its FIRST position), but only the fresh render kept it. On an update the LIS and small-k placement walked the raw `newKeys`, so a duplicated row was moved twice and landed at its LAST position; replace-all mounted a duplicate twice, overwriting the first row's cache entry and stranding its DOM; and the contiguous-insertion fast path skipped a repeat of a suffix key that first-wins needed moved up. Fix: every update path stores a deduplicated order — the general path detects a repeat for free (`keptDistinct + added !== n`) and dedupes only then; replace-all skips cached keys; the insertion path finishes with the LIS when it skipped one. **Rule: a list that addresses rows by INDEX must see each key once; dedupe before any positional pass, not after.** Reference: `runtime-dom/src/nodes.ts:mountFor`; bisect-locked in `tests/for-duplicate-keys-fuzz.test.tsx` (each of the three paths reverted alone fails it).

---

### [FIXED, 2026-11] A JSX-building expression the emit SLICES loses the JSX rules.

Wherever the compiler copies source text into a generated accessor without walking it, the JSX inside never gets the rules every other JSX element gets: `{row.label()}` is not made an accessor, a component's `label={row.label()}` gets no `_rp`. In a keyed `.map()` the read then runs in the LIST's accessor, the reconciler keeps the row for the unchanged key, and the cell never updates. Four slice sites, all walked in place now: the `_mountSlot(() => (…))` hole of a compiled template (walked WITH templates, `clientWalksHole`); the same hole in SVG/MathML content (`<svg>{rows().map(…)}</svg>`; a `_tpl` root is namespaced by its own tag, so this hole is walked with its JSX kept on the h() path, `hPathHoles` / `h_path_holes`); the `() => (…)` an h()-path child or DOM attribute gets (`<Comp>{rows().map(…)}</Comp>`, the inner `.map` of a keyed row); and a component prop's `_rp(() => …)` (both `wrapWalked` / `wrap_walked`, JSX kept on the h() path so a component receiving it still gets vnodes). **Rule: an expression that builds JSX is never copied into an accessor as a slice. It is walked in place, with templates only where the consumer is a template hole outside foreign content; everywhere else its JSX stays on the h() path.** The fifth site was an attribute value the h() path neither wraps nor hoists, plus the template bind code of attribute values and spreads (#4797): `render={() => <For each={items}>…</For>}` was sliced, the auto-call turned `each={items}` into a one-time `items()` with no `_rp`, and the list never updated. 0.53 kept such a value verbatim (the prop received the signal); #4536 started slicing it for the auto-call. The fix splits by intent. **Declarative** values that build JSX (a render prop, any non-`on*`, non-`ref` attribute value, each such property of a spread object, a non-object spread argument) are walked (`walkHPath` / `walk_h_path`, `walkSpreadArg` / `walk_spread_arg`), and a template element carrying one bails to h() (`hasBailAttr` / `has_bail_attr`). **Imperative** values (`on*` handlers and `ref`, also as spread-object properties and as peeled rocketstyle-collapse handlers) stay a slice on every path (`sliceHandlerValue` / `slice_handler_value`): their JSX is built at event time, so an explicit read (`row={selected()}`) is the event-time value as written, and an exactly-bare signal that is a prop value or child of ANY element in that JSX stays bare (`isBareDomBinding` under `inHandlerSlice`), so `show(<For each={items}>)` passes the signal as 0.53 did. Walking a handler instead would have made `openModal(<Edit row={selected()} />); selected.set(null)` hand the dialog `_rpd(selected)`, which reads null after the click. The Rust backend also walked a spread argument AND replaced it whole, which panicked on a component spread that builds JSX (`byte range starts at … but ends at …`, then a silent JS fallback) and diverged from JS on a DOM spread's SSR. **Rule: JSX in a slice is allowed only in imperative code (handlers, refs), where it keeps written semantics plus the bare-signal pass-through; declarative JSX is walked.** Walking a value must not change what its functions mean: a function that IS an attribute value or a spread-object property (`children={(item) => …}`) is called by the receiving component, so its parameter is NOT registered as reactive props (the same skip as the child form `<For>{(item) => …}</For>`); registering it wrapped `{item.text}` per row and inlined `const id = item.id ?? Math.random()` at each use (label `for` ≠ input `id`). A shorthand property (`{ items }`) is never auto-called (`{ items() }` is a syntax error). Reference: `compiler/src/jsx.ts:wrapWalked`, `processOneChild` (`hPathHoles`); locked by `compiler/src/tests/wrap-walked-jsx.test.ts`, `template-hole-walk.test.ts` and `runtime-dom/src/tests/keyed-map-row-reactivity.test.tsx` (JS and Rust each reverted alone fail them); the attribute-value site by `compiler/src/tests/attr-value-jsx-walk.test.ts` and `runtime-dom/src/tests/compiled-render-prop-signal-prop.test.tsx`.

---

### [FIXED, 2026-11] A binding that picks its machinery for life must not pick on a value that carries no evidence.

The accessor dispatcher (`mountAccessorChild`) chooses keyed reconciler, general reactive mount or text once. It chose on the first value, so a keyed list whose first value was `[]` (or `undefined`, `rows()?.map(…)`) was pinned to the general path and re-created every row on every later update — focus, typed input and transitions lost — in the common data-arrives-after-mount case; hydration over an empty server list chose `mountReactive` directly. Fix: an empty array or nullish value is UNDECIDED (`isUndecidedChild`): the dispatcher mounts a placeholder and classifies again on its next run; hydration over an empty range mounts that same dispatcher (`mountOverEmpty`). The keyed reconciler also takes a non-array value (nullish → no rows, anything else → one row), which it threw on before. **Rule: defer a once-only classification until a value can decide it; keep a placeholder for the position meanwhile.** Reference: `runtime-dom/src/mount.ts:mountAccessorChild`, `hydrate.ts:mountOverEmpty`; locked by `tests/keyed-map-undecided-first.test.tsx` (+ `.browser` twin for focus and input value).

---

### [FIXED, 2026-10] An `effect()` / `computed()` created in a `<For>` row callback had no owner.

The callback runs after the surrounding component's setup, when no scope is current, so the effect registered nowhere: a removed row kept running it, and so did every row after the list unmounted. Each row callback now runs under a pooled collector scope that the row keeps (and stops on removal) only when something registered — zero allocation otherwise, no measurable cost on the fair board. **Rule: any framework construct that runs a user callback outside component setup must give that callback an owner, or effects created in it are unowned.** Reference: `runtime-dom/src/nodes.ts:runRowCallback`; locked by `for-row-effect-scope.test.tsx` (bisect-verified).

---

### [FIXED, 2026-11] A pooled module-level slot read without being claimed is shared by a re-entrant caller

(#4800). `runRowCallback` read the pooled row collector and cleared the slot only AFTER the callback, when it knew the row kept it. A `<For>` inside an outer `<For>`'s row runs its rows' callbacks INSIDE the outer row's callback, so the inner list's first row got the collector the outer row was still filling, kept it, and stopped it on removal: whatever the outer row had registered was disposed with an unrelated row. In 0.54 that was the inner `<For>`'s own effect (the list stopped updating after it replaced or removed its first row); after `_effectOwned` (#4778) it was still an `effect()` in the outer row callback. Only the FIRST inner row was affected, because it emptied the slot for every later one. **Rule: a pooled object taken from a module-level slot is claimed (the slot cleared) before any user code runs, and goes back to the pool only when the taker is done and it is reusable: empty AND not handed out (`getCurrentScope()` pins a scope, and its holder may register later, so the pool checks `_isDroppable()`, not `_isEmpty()`). Same family as leak Class A: re-entrancy turns "the current one" into "someone else's".** Locked by `runtime-dom/src/tests/nested-for-row-collector.test.tsx` (real compiler; reverted: the outer-row effect cases fail, plus the report's repro with the inner `<For>`'s effect scope-registered as in 0.54).

---

### [FIXED, 2026-11] A node disposed while its own run is on the stack kept what the rest of that run registered.

`dispose()` releases what the node holds at that moment, but the run goes on: an effect whose body disposes it (directly, or by synchronously unmounting the component that owns it — a modal calling the `mount()` disposer it was handed, an owning `scope.dispose()`) still created inner effects, registered `onCleanup`, returned a cleanup and read signals afterwards. Nothing disposed those again, so inner effects kept running after their owner was gone, cleanups never ran, and later reads re-subscribed the dead node (a read at a confirmed position past the emptied dep list also threw, through `divergeVerify` "repairing" holes). A `computed` disposed during its own evaluation and a `renderEffect` disposed during a re-run had the same subscription leak, and an effect whose FIRST run stopped its scope registered with the stopped scope, which dropped it, live. **Rule: a run that finds its node disposed at its end releases everything it collected (one `disposed` check where the run's registrations are gathered: `effect`'s `finally` — which `_effectOwned` shares —, `renderEffect`'s re-run, `computed`'s evaluation), and a stopped `EffectScope` disposes anything registered with it instead of dropping it.** A signal WRITE inside a run that hides its owner does not reach this shape (writes made in a run flush after it). Reference: `reactivity/src/effect.ts` (`run`), `computed.ts` (the evaluation's `finally`), `scope.ts` (`add`), `tracking.ts` (`divergeVerify` clamp); locked by `reactivity/src/tests/dispose-during-own-run.test.ts` and `runtime-dom/src/tests/effect-disposed-during-own-run.test.ts` (bisect-verified).

---

### [FIXED, 2026-11] Resetting the current effect scope to `null` instead of restoring it.

`mountComponent` and `hydrateComponent` ended setup with `setCurrentScope(null)`. A component can mount while another scope is current: inside a parent's `onMount` (`runInScope`) when a signal write flips a `<Show>`, inside a `<For>` row's collector, inside a parent's compiled template. The reset left everything that owner created afterwards with no owner, so an effect created later in the same `onMount` kept running after the parent unmounted. **Rule: code that sets the current scope saves the previous one and restores it on every exit path (`runInScope`, `runRowCallback`), never a constant.** Reference: `runtime-dom/src/mount.ts`, `hydrate.ts`; locked by `mount-restores-scope.test.ts` (h(), hydration, and both compiler backends; bisect-verified).

---

### [FIXED, 2026-11] A hydration walk that lets a subtree throw escape.

`mountComponent` contains a throw from its subtree (stop the component's scope, restore the owner, route to the nearest error boundary or log, continue), but `hydrateComponent`'s `hydrateChild` call had no try/catch. A throw during hydration escaped `hydrateRoot`, so the caller got no cleanup and everything already hydrated (a sibling's effects) could never be disposed, and the context owner stayed pointing at the dead component, so the next mount chained to it. **Rule: the hydrate path contains a throw exactly where and how the mount path does, and every root entry restores the ambient walk state (flags AND context owner) in `finally`.** Reference: `runtime-dom/src/hydrate.ts` (`hydrateComponent`, `hydrateRoot`); locked by `hydrate-throw-disposes.test.ts` (bisect-verified).

---

### [FIXED, 2026-11] An `effect()` / `computed()` created during server rendering had no owner.

The server never mounts, so no component scope exists and nothing disposed what a component created. Each one reading a signal that outlives the request (module state, a cache, `systemColorMode()` under `<ColorModeProvider mode="system">`) kept one subscriber per request, forever, and its closure pinned props, children and request data. **Rule: on the server the REQUEST owns every node created with no current scope.** `@pyreon/runtime-server` keeps an `EffectScope` on the request's AsyncLocalStorage store; reactivity reads it (`_setRequestOwnerReader`) only where a node registers and only when no scope is current; the request's last hold (the call that opened it, plus every render or stream inside it until that ends, so a streamed body outlives the handler's `runWithRequestContext` callback) stops it. Never make a request scope current with `setCurrentScope` around a render: renders interleave across `await`s, and a slot held over one hands one request's nodes to another. A per-request registry whose entries own their own scope (a store's `effectScope` and plugin cleanups) must publish a disposer the renderer calls at request end (`__PYREON_STORE_DISPOSE_REGISTRY__`); dropping the map is not disposing it. Corollary, the same as on the client: a module-level singleton created lazily inside a render must build its nodes under its own `effectScope()`, or the first request disposes them. Reference: `runtime-server/src/index.ts` (`RequestCtx`, `releaseRequest`); locked by `ssr-reactive-ownership.test.ts` (includes two interleaved async renders) and store `ssr-request-dispose.ssr.test.ts` (bisect-verified).

---

### Measuring layout in a `ref` inside `<For>`

`<For>` mounts its initial rows into a fragment and moves them into the document afterwards, so a row's `ref` fires on a detached element and `getBoundingClientRect()` returns zeros. Recording that size breaks consumers (in `@pyreon/virtual`, TanStack compensated scroll for the 0 → 40px corrections and the window rendered from the wrong row). A layout read in a `ref` must check `el.isConnected` and defer (a microtask is enough for `<For>`). Reference: `packages/fundamentals/virtual/src/detached-measure.ts` + `tests/detached-measure.test.ts`.

---

### Per-node removers for a static child of a freshly-cloned template

The question is "does this node leave with its parent?", not "who created it". A compiled `<div>{children}</div>` lowers to `_mountSlot(children, __root, <!>)`; passing a static row array to `mountChild` at `_elementDepth === 0` gave every row its own `removeChild`, so disposing a 500-row list removed rows one by one before removing the container that already held them. `mountChildAsUnit` gives a static slot value (and `_mountChild`'s non-accessor absorbed component) effect-only cleanup, like the clone's own children. An accessor slot is a reactive boundary that re-renders into the live clone, so it keeps the full remover or its previous render is stranded on every flip. Branch on `typeof children === 'function'`, never on parent depth. Reference: `packages/core/runtime-dom/src/mount.ts:mountChildAsUnit` + `template.ts:_mountSlot`; locked by `tests/slot-children-unit-teardown.test.tsx`.

---

### A stored, unformatted `Error` pins every captured frame's closure

V8 defers stack formatting, and until `.stack` is read the Error holds a call-site record per frame, each holding that frame's function and closure. The dev devtools registry kept one per signal/computed/effect in a strong Map, so nodes were never collected and their FinalizationRegistry never fired. Keep a pending Error in a `WeakMap` keyed by the node (an ephemeron value cannot keep its key alive) and cap `Error.stackTraceLimit` to the frames the parser reads. Treat any stored Error as a strong reference to every function on its stack. A retention test must build the deep chain in its own scope: closures in one function share one V8 context, so a sibling closure pins the variable regardless. Reference: `packages/core/reactivity/src/reactive-devtools.ts:_captureCallerLocation`; `tests/devtools-deferred-location-retention.test.ts`.

---

### A binding that adopts a node must still remove it on dispose

A cleanup's job depends on whether anything else will remove the node, not on whether this code created it. `bindPolymorphicText` leaves its text node in place in `text` mode, but every hydration call site binds a node in an already-live parent, so the binding owns it. Once accessors adopt their server range instead of swapping it, a nested accessor's adopted text survives its parent's re-render (`x<b>…</b>` instead of `<b>…</b>`). Hydrate sites use the `bindOwnedText` wrapper; the `<For>` row-plan caller keeps the non-removing form because its row element is removed as a unit. Re-audit child cleanups whenever a parent switches from rebuild to adopt. Reference: `packages/core/runtime-dom/src/hydrate.ts:bindOwnedText` + `tests/hydrate-accessor-adoption.test.tsx`.

---

### A compat `onCleanup` bound to one owner kind

Solid-compat's `onCleanup` always meant "component unmount", so a cleanup registered inside `createEffect` never ran between runs (per-run listeners, timers and sockets piled up) and one inside `createRoot` never ran. Resolve the owner at call time like the real library: running effect (`pyreonOnCleanup`, tracked by an effect-depth counter) → compat component (unmount) → active scope (`onScopeDispose`). Test: `solid-compat/src/tests/on-cleanup-owner.test.ts`.

---

### A component instance looked up by the ORDER of `jsx()` calls

A compat wrapper that finds a child's kept instance by "the third call in this render" gives a sibling inserted before it the wrong state, and needs a second owner to decide when a kept instance ends. One owner for one lifetime: the instance belongs to the POSITION in the tree. It is made when that position is mounted, kept while the same component with the same key stands there, and ended when that position is unmounted. React- and preact-compat do this through `packages/core/runtime-dom/src/compat-instance.ts`; do not add a registry, a claim counter or a `WeakMap` of instances to a layer. Tests: `runtime-dom/src/tests/compat-instance.test.ts`, and the cases both layers run, `packages/internals/test-utils/src/compat/`.

---

### A compat rebuild that runs removal cleanups

Solid- and svelte-compat re-render a parent by tearing down and rebuilding its subtree, while a kept child's instance (hooks, `onMount` that already ran) lives on. Running the child's `onCleanup` / `onDestroy` / `onMount` cleanup / effect disposers / store unsubscribes on that teardown released live resources (an effect or store subscription in a kept child went dead after the first parent re-render), and a cleanup that writes the parent's state re-rendered the parent, which ran it again: the solid-compat example app never finished loading (#5260). A teardown is a removal only if no newer MOUNT claims the instance: each mount of the child's wrapper bumps `ChildInstance.claims`, and the teardown checks the count after the synchronous rebuild. Claim at mount, not when the parent calls `jsx()`: a child created but never mounted (hidden by `<Show>`, an unselected tab, a render that threw) would hold a claim and the mount it replaced would never be cleaned up. A removed instance is never reused. Unit tests whose cleanups only counted calls could not see the loop; test a child whose `onMount` and cleanup write the parent's state, bounded so the broken version fails instead of hanging. Test: `{solid,svelte}-compat/src/tests/child-instance-identity.test.tsx`.

---

### A write from an element ref that asks for a render, in a compat layer that makes its elements again

Solid-, svelte- and vue-compat render a component by running its body and making its elements again, so a ref that writes state (`ref={setNode}`, a Vue template ref) is called in every render, and its write asked for the next one: an endless loop in microtasks, which also starves every timer. Skipping every such write that comes from a render that refs asked for ends the loop but leaves old text: the element that appears in that render is news. Rule: each layer makes its `scheduleRerender` with `createRerender` and wraps the ref of every host element in `elementRef` (`packages/core/core/src/compat-rerender.ts`); a write asks for a render only when an element appeared or went, not when one was replaced. Test with a counter that throws in the body (`@pyreon/test-utils/render-counter`): a test cannot time out of a microtask loop. Tests: `core/src/tests/compat-rerender.test.ts`, `{solid,svelte}-compat/src/tests/render-loops.test.ts`, `vue-compat/src/tests/template-ref.test.ts`.

---

### Letting one more kind of write ask for a render, in a compat layer that makes its elements again

The render takes the field away under the typing hand. After the first letter the focus is gone and the rest of the word goes nowhere, while every test that changes the state once is green. A deep `ref()` in vue-compat did this to each form that writes `form.value.name`, and one shared proxy per object did it to fields of a store that a component also held. Rule: before a write asks for a render that did not ask for one before, type a whole word into a field that makes it, letter by letter into `document.activeElement`. Tests: `vue-compat/src/tests/typing.test.ts`, and with real keys `vue-compat/src/vue-compat.browser.test.ts`.

---

### A hook of ours that holds something between two events, made without `_lasting()`

A timer, a socket, a place in an order, a form, a query, or a signal that something outside writes. In the compat layers a body runs again and calls the hook again, so without it the debounced save is lost, the form is empty again, and a body that reads `useQuery()` asks the server without end. Three helpers of `@pyreon/reactivity/internal` make what lasts, once per component: `_lasting(useThing, args, make)` for one part of a hook, `_lastingWith(useThing, options, make)` for a hook that is one part as a whole, and `_lastingOn(useThing, options, make)` for a query or a table that follows an options function: `make` calls the `follow(use)` it gets once, and `use` receives the options of each run and after each signal they read. With `_lastingWith` read an option where you use it: it is always that of the last run, and a function keeps its identity and calls the newest one. `now()` is tracked: read it in an effect or a callback, never in an accessor that the body calls (each run gives new closures, so the body would ask for the next run each time). `make(options, now, changed)`: `changed()` is told only when one can see that the options are others (a function is compared by its name, an element of the page and a component by what they are), so use it where a new list or a new registration would ask the body to run again. With `true` as the last argument of `_lastingWith` such a change makes another part, as for a shortcut. The first argument tells parts apart, and may be a list of the hook and what the part is for (`[useEditorSignal, editor, signal]`): another record, editor or script is another part. Gate: `scripts/check-lasting-hooks.ts`. Tests: `react-compat/src/tests/pyreon-hooks-last*.test.ts` (one row per hook) and `hooks/src/tests/body-runs-again.test.ts`.

---

### A compat primitive that starts work in every run of the body

A compat component's body runs again on every update, so a primitive that the original calls once has to keep what its first run made. solid-compat's `createResource` without a source function sent a request per run, and the answer asked for the next run, without end; `from()` subscribed per run. Make such a thing with `instanceSlot(ctx, create)`: one hook slot, its own effect scope, ended with the component. A microtask loop starves timers, so a test cannot time out of it: count with `renderCounter()` from `@pyreon/test-utils/render-counter`, which throws in the body. Tests: `solid-compat/src/tests/component-resource.test.ts`.

---

### An effect wrapper storing its per-run cleanup in a closure

`watch(source, cb)` used to park a returned cleanup in a local `let`, so it ran only on the next re-run or an explicit `stop()` — never when the owning scope disposed the effect, which is how components use `watch`. Kinetic's `useAnimationEnd` then left a 5s timer and `transitionend`/`animationend` listeners pinning an unmounted subtree. Any wrapper whose callback may return a cleanup must hand it to the effect: `watch` calls `onCleanup(result)` inside the effect body, so it runs before each re-run, on `dispose()`, and untracked. Reference: `packages/core/reactivity/src/watch.ts`; `tests/watch.test.ts` ("per-run cleanup runs when the OWNING scope disposes").

---

### A compat `ref` whose every write renders the component

Each render stores the new element in the template ref, so vue-compat rendered without end. Skip that one write only: an element (or nothing) replaces an element (or nothing), written by the element itself (`inElementRef()` in vue-compat's `jsx-runtime.ts`), and no render has read the ref (`noteRead()` in its `index.ts`; a watcher's read does not count, a `computed`'s counts once a render reads that `computed`). Do not skip any other write because nobody seems to read the ref, not even a number that an element measures: Pyreon runs some readers from an effect, outside of a render (a `<TransitionGroup>` row function, a `<Suspense>` fallback, a `computed` of `@pyreon/reactivity`), so they leave no trace and keep old text. A microtask loop starves timers, so a test cannot time out of it: count with `renderCounter()` from `@pyreon/test-utils/render-counter`, which throws in the body. Tests: `vue-compat/src/tests/template-ref.test.ts`.

---

### Side indexes and guards that outlive the entries they describe (Class C)

The ISR memory store capped its cache at `maxEntries` but its tag index only grew (`setTags` added; `delete()` and LRU eviction never pruned), `createFsStore`'s `_tags.json` likewise, and `createISRHandler` kept one invalidation epoch per key EVER passed to `revalidateNow`, though an epoch only guards a render in flight. Rules: every index keyed by a cached entry is pruned on EVERY path that removes the entry (delete, eviction, clear), via a reverse key → index map; a guard for in-flight work lives exactly as long as that work (refcounted ticket, released in `finally`); a read-only lookup must not refresh LRU order. Reference: `packages/zero/zero/src/isr-store.ts` (`createMemoryStore`) and `isr.ts` (`RenderTicket`); locked by `isr-store-bounds.test.ts`, which also caught `revalidateAll` missing a cold render in flight.

---

### Keeping a block whose CONTENT changes under a stable identity in an append-only, content-keyed store

`<PyreonUI>` under `cssVariables` injected each theme's `:root { --px-… }` block with `sheet.injectRules([css], css)`. The variable NAMES depend only on the theme path, so every block redefined the same names and the last INSERTED one won: theme A -&gt; B -&gt; A inserted nothing the third time (A's text was already "injected") and the page kept showing B, while the sheet (and, server side, the process-lifetime rule map) grew by one block per distinct theme. After `clearCache()`, SSR also stopped emitting the block (the dedup set survived, the rules did not). Rule: a block that represents CURRENT state ("the theme now") gets one owned, replaceable slot keyed by its role, not by its content: `sheet.setRootVariables(css)`. Reference: `packages/ui-system/styler/src/sheet.ts`, `packages/ui-system/ui-core/src/PyreonUI.tsx`; locked by `rocketstyle/src/__tests__/css-variables-theme-swap.browser.test.tsx` and `styler/src/__tests__/sheet-root-variables.test.ts`.

---

### A refcounted module cache whose async load writes back unconditionally (Class F)

`@pyreon/zero-content` search released its MiniSearch when the last `<Search>` unmounted, but a load still in flight then assigned `_instance = ms`, re-pinning the whole index with zero subscribers; a rejected load stayed cached as `_loading`, so every later load of that URL failed until the last subscriber left; and a slow load for an older catalog URL overwrote the current one. Rule: a load settles only the cache entry it belongs to (one entry object per key, dropped from the cache on release), and a failed load leaves the entry empty so the next call loads again. **A caller must not keep its own copy of the cached promise**: `useSearch` did, so the retry the cache allowed was never reached, and one failed load left every later search on `searching`. A promise kept in a variable needs a failure path at the variable, not behind it. Reference: `packages/zero/zero-content/src/search/search-runtime.tsx` (`CachedIndex`), `packages/zero/zero-content/src/pipeline/highlighter.ts` (`getHighlighter`); locked by `src/tests/search-load-race.test.ts`, `src/tests/search-recovery.test.ts` and `src/tests/highlighter-init.test.ts`.

---

### A resource held for the component's LIFETIME when it belongs to a STATE, and released by writing a constant

`useOverlay({ type: 'modal' })` took the page scroll lock in `setupListeners` (on mount) and released it with `document.body.style.overflow = ''`, so a closed modal blocked page scrolling while its trigger was on the page, and its release wiped the value `@pyreon/hooks` `useScrollLock` (its own counter) had saved under an open `ModalBase`. Rules: acquire when the state that needs it begins (open) and release when it ends (close) AND on unmount if still held; release by restoring what the first hold saved, never by writing a default; one shared resource gets ONE counter for the whole framework. Page and element scroll locks go through `lockScroll()` from `@pyreon/core`. Reference: `packages/core/core/src/scroll-lock.ts`, `packages/ui-system/elements/src/Overlay/useOverlay.tsx`; locked by `Overlay-modal-scroll-lock.browser.test.tsx` (every older modal test mounted with `isOpen: true`, which is why mount-time locking passed).

---

### A hold on someone else's counter released only by the opposite EVENT, never by teardown

A nested `useOverlay` blocked its parent in `showContent` and unblocked only in `hideContent`. A child removed while open (conditional render, route change) never hid, so the parent stayed blocked and never again closed on outside click or Escape; a child shown twice double-counted, and a hide on a never-opened child released someone else's block. Rule: each holder records whether it holds (at most one hold per holder), takes it when its state begins, and releases it exactly once — on the opposite event OR on detach, whichever comes first. Reference: `packages/ui-system/elements/src/Overlay/useOverlay.tsx` (`blockParent` / `releaseParent`); locked by `Overlay-nested-unmount-block.browser.test.tsx`.

---

### A disk-backed cache is a cache too (Class C)

`createFsStore` wrote one file per cache key and never evicted, so under the default `pathname + search` key an anonymous visitor could fill the disk with distinct query strings; it also rewrote one shared `_tags.json` index on every tagged miss (O(N) bytes per miss). Rules: a persistent cache gets the same cap as its in-memory sibling, and the cap is enforced against what is ON DISK — count the directory at start and trim, so a restart (or an older version's directory) cannot reset it; eviction removes the entry and every file that references it; keep per-entry metadata in per-entry files so a write costs O(1), not O(cached); write tmp+rename so a crash leaves no torn file, and sweep leftover temp files at start; serialize fs mutations per key so a later `delete` cannot be overtaken by an earlier `set`. Reference: `packages/zero/zero/src/isr-fs-store.ts`; locked by `isr-fs-store-bounds.test.ts`.

---

### A refcounted shared resource created inside the FIRST consumer's `onMount` is owned by that consumer

Zero's `initColorMode()` ran its shared setup (matchMedia listener + the effect that keeps `<html data-theme>` following the colour mode) when the refcount went 0 -&gt; 1, inside the first `<ColorModeToggle>`'s `onMount`. An `effect()` created there registers with that component's scope, so unmounting the first toggle disposed the effect while the others still held the refcount, and `data-theme` stopped following changes. Rule: anything whose lifetime is a refcount must be created in its own `effectScope()` (`scope.runInScope(...)`) and stopped by the refcount's teardown, never left to the ambient owner. Reference: `packages/zero/zero/src/color-mode.tsx` (`_setupShared`); locked by `src/tests/theme-shared-effect-owner.test.tsx`.

---

### Two sources suspending one timer through one shared flag

`<Toaster>` paused auto-dismiss on hover and focus through a single `_paused` boolean, so `mouseleave` cleared a keyboard user's focus hold and the toast dismissed under them. Key holds by source identity (`'hover' | 'focus' | 'hidden'`), release individually, restart the clock only when the set is empty. Do not use a depth counter: removing a focused element need not fire `focusout`, so a count can stick above zero and freeze every later toast, while a stranded `'focus'` hold is cleared by the next `focusout`. Pause while the tab is hidden (`visibilitychange`), make the handler idempotent against its own last-known state, read `document.visibilityState` at setup, and release a held hold in `onCleanup`. `document.visibilityState` is read-only in a real browser, so the spec redefines it — read it back before asserting. Reference: `packages/fundamentals/toast/src/toast.ts` (`PauseSource`, `_pauseHolds`) + `toaster.tsx` (`syncVisibility`); `tests/pause-sources.test.ts` + `tests/toaster.browser.test.tsx`.

---

### Trusting the shipped implementation as the oracle of a differential test

When a differential disagrees, check both sides against the specification. `@pyreon/charts`' old `lttb` indexed buckets one place to the right: the first interior bucket was never considered, the last bucket was empty so the pinned final row was emitted twice (`maxPoints={N}` drew `N - 1` distinct rows), and the third triangle vertex averaged the wrong bucket beside a comment saying "next bucket". A comment describing intent next to indices that do otherwise is a strong smell in numeric code. An algorithm whose output is a selection needs invariant assertions: strictly increasing, exactly `threshold` entries, endpoints pinned. `Math.floor(i * (span / count))` is not `Math.floor(i * span / count)`; bucket edges advance by integer accumulation, which is exact and lowers to native. Reference: `packages/fundamentals/charts/src/engine/decimate-values.ts`; `decimate-parity.test.ts`.

---

### A ResizeObserver callback that writes signals after detach

`disconnect()` stops future observations, but an already-queued batch can still deliver a tick, writing a 0×0 size into the reactive graph mid-teardown or re-adding a measurement for an unmounted node. Start every signal-writing RO callback with `if (!el.isConnected) return`. Reference: `@pyreon/flow` `flow-component.tsx` (container `updateSize`, per-node `measureRef`).

---

### A detach/write/reattach window over shared subscriber state that is not exception-safe

`@pyreon/store`'s `patch()` fast path suspends each field's change detector, writes, then resumes. Three throws broke it: a throwing getter on the patch object read after suspension, a throwing wrapped `sig.set`, and a raw `subscribe` listener throwing past the drain, which left `patchInProgress` stuck and buffered every later event. Rules: read everything that can throw before the window, resume in `finally`, and reset in-progress flags plus flush buffered work in `finally` so a partial patch still emits one notification. The suspension is an O(1) Set swap (`_suspendSoleSubscriber`) guarded by `detectorEpoch`, so a mid-patch side effect that rewires detectors falls back to the per-listener path instead of suspending a user listener. Reference: `packages/fundamentals/store/src/index.ts` (`patch()`); `tests/patch-exception-safety.test.ts`.

---

### Content mounted into a live parent with no explicit remover

`mountChild` returns a no-op cleanup for element children when `_elementDepth > 0`, which is valid only when the parent is removed as a unit. A portal target such as `document.body` never is, so portaled modals and toasts stayed in the document after their owner unmounted. `<Portal>` brackets its content with `<!--portal-->…<!--/portal-->`, mounts before the end marker, and removes the whole range on dispose. Any code mounting into a parent it does not own must return a real remover. Reference: `packages/core/core/src/portal.ts` (`mountPortal`); `tests/portal-dispose.test.tsx`.
  - The same holds for anything a REACTIVE BOUNDARY mounts from its effect and later removes itself: the range of a `() => …` child or `<Show>` (`mountReactive`), the keyed `.map()` reconciler, the polymorphic text core's subtree, `TransitionGroup` items, `KeepAlive` children. A boundary's effect does not only run at top level: a component that writes a signal during its setup re-runs an earlier sibling boundary right then, inside the parent element's children loop, so the run inherited `_elementDepth > 0` and its content got no-op cleanups; a later run that rendered nothing left the old nodes in the document (fixed 2026-11, pre-existing). **Rule: every boundary mounts through `mountOwned` (`mount.ts`), which forces depth 0 — never pass bare `mountChild` to `mountReactive` / `mountKeyedList` or call it from an effect.** `<For>` removes its rows by range and uses the depth deliberately. Tests: `runtime-dom/src/tests/reactive-range-reentrant-render.test.tsx` (h() and compiled), `reactive-range-reentrant-render.browser.test.tsx` (TransitionGroup).

---

### Module-level `WeakSet`/`WeakMap` on a per-item hot path (Class C)

Weak keys do not make the table weak. V8 never shrinks an ephemeron table after growth, so a registry every list row passes through keeps its high-water table (e.g. 32768 slots, ~256KB) for the page's lifetime. Carry the answer on the owning record instead: `ForEntry.end`/`KeyedEntry.end` record each entry's DOM extent, so `moveEntryBefore` moves the exact range with no registry. Invisible to the heap-slope leak sweep and to WeakRef tests; only heap-snapshot retainer analysis finds it. Reference: `packages/core/runtime-dom/src/nodes.ts`; `tests/for-entry-range-move.test.tsx`.

---

### Reference-typed scratch arrays kept after their pass (Class H)

A per-instance scratch buffer overwritten only on `[0..newN)` retains the stale tail when the list shrinks — here removed rows' `ForEntry`, DOM subtree and cleanup closures. Null it at the end of the pass (`scratch.fill(undefined, 0, n)`); typed-array scratch can stay as capacity. The leak sweep runs at constant size and cannot see this; the lock is a GC-observable test (WeakRefs + `--expose-gc` via the vitest config's `overrides: { test: { execArgv } }`). Reference: `packages/core/runtime-dom/src/nodes.ts:forLisReorder` + `tests/for-lis-scratch-release.test.tsx`.

---

### Introspection registries holding strong refs to DOM (Class H)

The devtools component registry stored `el` captured at mount and cleaned up only at unmount, but a reactive re-render can replace that DOM while the component lives, pinning the detached original. Back such fields with a `WeakRef` and a getter (`get el() { return elRef?.deref() ?? null }`). A diagnostic registry must never be a GC root for DOM or app objects; end-of-life cleanup does not cover mid-life replacement. Reference: `packages/core/runtime-dom/src/devtools.ts:registerComponent`; `tests/devtools-el-weakref.test.tsx`.

---

### Storing a native engine's collection on an `@Observable` class

An `@Observable` array is one tracked property, so a node move invalidates every view reading any node — O(N) per drag frame. Per-element `@Observable` boxes fix invalidation, but each read goes through the ObservationRegistrar (~2.6 µs), so engine loops that read boxes become ~100× slower. Keep engine state in `@ObservationIgnored` storage keyed by id, write each change to the store and to that node's box, expose one observable version counter for whole-collection readers, and never read boxes inside engine code. Compose's `mutableStateMapOf` is already per-key, so the Kotlin twin needs no boxes. Locked by the observation-granularity spec in `packages/fundamentals/flow/native/tests/PyreonFlowStateTests.swift`.

---

### Tearing down a per-key registry with one hashed `Map.delete` per key

N × (`Map.get` + `Map.delete`) is real cost on long lists, and in `createSelector.subscribe` it was a second registry duplicating the reconciler's own key map. Put each value behind a holder (`Map<K, {fn}>`) so unsubscribing is one field write, keep the identity guard (`h.fn === updater`, so a stale dispose cannot unsubscribe the key's new owner), `clear()` the map when the live count reaches 0, and reclaim dead holders on insert, not during teardown (a dispose-path trigger rebuilds the map repeatedly mid-teardown). Profiling notes: probe a path by making it cheap, not by no-oping it (a no-op teardown leaks and skews other frames); V8 inlines disposer chains, so read self-time as a tree; a GC test must watch the object actually retained (the keys, not the updaters). Reference: `packages/core/reactivity/src/createSelector.ts`; `tests/createSelector-bound-holder.test.ts`.

---

### Position-based pop for error-boundary stack frames

Sibling boundaries unmount in renderer order (keyed `<For>` removals, `<Show>` flips, route changes), so a `stack.pop()` in `onUnmount` removed another boundary's handler and later errors went to a disposed boundary and were swallowed. `popErrorBoundary(handler)` removes by identity (`lastIndexOf` + `splice`). Whenever code pushes at setup and pops at cleanup on a module-level array, ask whether removal can be out of order. Reference: `packages/core/core/src/{component.ts,error-boundary.ts}`; `packages/core/runtime-dom/src/tests/error-boundary-stack-leak-repro.test.tsx`.

---

### [FIXED, 2026-11] "Nearest" read off a module-level stack at DISPATCH time (#4831)

A frame pushed at setup and popped at UNMOUNT stays on the stack for the component's whole life, so the top at any later moment is the last frame MOUNTED, not the one enclosing the code that failed. `<ErrorBoundary>` used exactly that: a component throwing next to a mounted boundary rendered the sibling's fallback, an async component's rejection went to whichever boundary mounted last, and a rejected `<Defer>` chunk (rethrown from a reactive re-run) reached none. **Rule: resolve "nearest" through the owner chain (`provide` + `useContext`), which mirrors the tree; code that fails LATER captures the resolution at setup (`nearestErrorBoundary()` in `Defer`) or re-enters the owner (`runWithContextOwner(asyncOwner, …)` for async components).** A setup-time stack read is safe only while the frame is pushed for the duration of the subtree's synchronous mount. Locks: `runtime-dom/src/tests/error-boundary-nearest.test.ts` (bisect-verified: restoring the stack fails the sibling/async/fallback specs; dropping Defer's capture fails the Defer specs).

---

### Position-based pop on SSR and compat context stacks

Client context is owner-based (`provide()` writes onto the component's `EffectScope`), so this does not apply to client `provide()`/`useContext()`. It does apply to the SSR request-scoped stack (`pushContext`/`popContext`) and the `*-compat` layers' own stacks: capture the pushed frame and remove it by identity with `removeContextFrame`. Reference: `packages/core/core/src/context.ts:removeContextFrame`; `packages/core/runtime-dom/src/tests/ctx-stack-growth-repro.test.tsx`.

---

### A per-view `dispose()` destroying a shared, cached resource

A view over a keyed/shared resource (a `WeakMap<Y.Doc, Awareness>`, a connection pool, a ref-counted singleton) must tear down only what it added. Pyreon calls `dispose` on unmount, so one component unmounting would kill the resource for the whole app. Ownership stays with whatever created or keys the resource: `syncedAwareness().dispose()` only detaches its listener, and the doc tears down awareness (`YjsCrdtDoc.dispose()` → `destroyDocAwareness`). Smell: a `dispose()` calling `.destroy()` or `.delete(key)` on something it looked up rather than allocated. Reference: `packages/fundamentals/sync/src/tests/awareness.test.ts`.

---

### A create-if-missing CRDT seed written before the transport syncs

A pre-sync default is concurrent with every unreceived peer op, and Yjs breaks `Y.Map` ties by random clientId, so a fresh peer's default can permanently overwrite a real value. It shows up in CI as a bimodal "timeout flake". `syncedSignal` seeds immediately only when there is no transport or it has synced; otherwise it waits for sync, re-checks `map.has(key)`, and seeds only if still absent, cancelably on dispose. `initial` is still shown locally. The doc owns the seam (`crdt/doc-sync.ts`: `registerDocTransport`, `docHasUnsyncedTransport`, `whenDocSynced`); `WebSocketTransport` exposes `synced` and `whenSynced()`. Limitation: two fresh peers seeding an empty room with different defaults still tie-break — gate app defaults on `await transport.whenSynced()`. Reference: `packages/fundamentals/sync/src/{synced-signal.ts,crdt/doc-sync.ts,crdt/yjs-ws-transport.ts}`; `tests/seed-deferral.test.ts` (asserts convergence on both clientId orderings).

---

### Calling `close()` before nulling a socket's handlers

`close()` only starts the closing handshake; a buffered frame can still reach an attached handler and write into a disposed scope. Null the handlers first, then call `close()` — assigning `null` to an event-handler attribute just detaches it and nothing throws. Same for `EventSource`. Enforced by `pyreon/no-close-before-handler-teardown`.

---

### `intentionalClose` reset on reactive dependency change

If a user explicitly calls `close()` on a WebSocket subscription and a reactive dependency (URL, enabled) changes, do not silently reconnect. Respect the explicit close unless `enabled` was explicitly provided and transitions to `true`.

---

### Silent plugin/init error swallowing

`catch (_err) { /* silent */ }` in plugin runners or async initialization hides bugs. Log in dev and call user-provided `onError` callbacks. Reference: `store/src/index.ts` (plugins), `storage/src/indexed-db.ts` (IndexedDB init).

---

### An async `_mount` that lazy-loads an engine, with `dispose()` gated on `view.peek()`

Between `await import(...)` and `view.set(editor)`, `view` is null. Three bugs live there: (1) `dispose()` no-ops and the engine created after the await leaks; (2) `void instance._mount(el)` turns a mount failure into an unhandled rejection and the editor silently never mounts; (3) re-mounting the same instance from the config-time content drops every edit. Fix in `_mount`/`dispose`: a `mountToken` generation counter captured before the awaits and checked after each (destroy an engine already built); `try/catch` routing to `onError` (dev `console.error` otherwise); seed a re-mount from the live document signal (`baseJson.peek()` / `value.peek()`). `<DiffEditor>` is per-render, so it uses an `unmounted` flag set in `onUnmount` and checked after the await. Reference: `packages/fundamentals/rich-text/src/editor.ts`, `packages/fundamentals/code/src/editor.ts`, `code/src/components/diff-editor.tsx`; specs in `rich-text.browser.test.tsx` and `code.browser.test.tsx`.

---

### Untracked `requestAnimationFrame` loops

An animation function that does not store its frame ID leaks frames when called again or disposed mid-animation. Store the ID, cancel the previous one before starting, and cancel in `dispose()`. Reference: `flow/src/flow.ts` (`_layoutFrameId`, `_viewportFrameId`).

---

### [FIXED, 2026-11] A cancel that covers the work a frame STARTS but not the frame itself.

`<Transition>` set its cancel (listeners, safety timer) inside the `requestAnimationFrame` callback, so an unmount before the frame left the frame to run on a detached element and fire `onAfterEnter`/`onAfterLeave` 5s later. **Rule: the cancel is installed when the work is scheduled (cancel the frame id), and the frame replaces it with the cancel for what it starts.** Reference: `runtime-dom/src/transition.ts`; locked by `transition-unmount-before-frame.test.ts` (bisect-verified).

---

### Bare `requestAnimationFrame` in async animation paths

An async path (`await computeLayout(...)`) can reach its rAF call after the test environment is torn down, throwing `ReferenceError: requestAnimationFrame is not defined` as an unhandled error that fails the run with all tests green. Wrap rAF/cAF in helpers that no-op when the global is not a function: `const _raf = (cb) => typeof requestAnimationFrame === 'function' ? requestAnimationFrame(cb) : 0`. Applies to SSR and workers too. Reference: `flow/src/flow.ts` (`_raf`, `_caf`); `flow/src/tests/raf-teardown-safety.test.ts`.

---

### `Date.now()` + `Math.random()` for unique IDs

Under rapid operations (paste, clone), `Date.now()` repeats within a millisecond and `Math.random().toString(36).slice(2, 6)` has only ~1.67M values. Use a monotonic counter. Reference: `flow/src/flow.ts` (`_pasteCounter`).

**Detected by:** `date-math-random-id` — surfaced by `@pyreon/lint` / `pyreon doctor` / MCP `validate`.

---

### Raw `addEventListener` / `removeEventListener` in component or hook bodies

Bypasses lifecycle cleanup, so listeners leak on unmount. Use `useEventListener` from `@pyreon/hooks`. The detector only flags bare `window` / `document` / common DOM identifiers (`el`, `element`, `node`, `target`), so host chains like `view.dom.ownerDocument.addEventListener(...)` are left alone.

**Detected by:** `raw-add-event-listener` · `raw-remove-event-listener` — surfaced by `@pyreon/lint` / `pyreon doctor` / MCP `validate`.

---

### `effect()` doing imperative work at component setup

[`pyreon/no-imperative-effect-on-create`]: `effect(() => fetch(...))`, `effect(() => document.addEventListener(...))`, `effect(() => setTimeout(...))` run synchronously during setup, per instance, and accumulate across many instances. `effect()` is for reactive subscriptions (signal reads and writes); put one-shot DOM, IO and scheduling in `onMount`, and create an effect that must re-run on a signal change inside `onMount` (`onMount(() => { effect(...) })`; `no-effect-in-mount` accepts an imperative effect there and flags only a pure one). Set `document.title` with `useHead` from `@pyreon/head`. The rule flags `fetch` / `setTimeout` / `setInterval` / `requestAnimationFrame` / `requestIdleCallback` / `queueMicrotask` calls and `document.X` / `window.X` / `localStorage.X` / `sessionStorage.X` access inside effect bodies. `@pyreon/hooks` and `@pyreon/rx` are exempted via `exemptPaths`, since they are the layer that wraps timers and listeners.

---

### Static import of a heavy module used only in handlers

[`pyreon/no-heavy-import-only-in-handler`]: `import { renderChart } from '@pyreon/charts'` used only inside `onClick` or an `onMount`/`onUnmount`/`onCleanup` callback puts the chunk in the initial bundle. Use `await import('@pyreon/charts')` inside the handler. Unlike `pyreon/no-eager-import` (info, every heavy import), this rule fires only when every reference is in a deferred scope; one eager reference suppresses it. `effect`/`renderEffect` bodies are not deferred scopes (they run during setup). The heavy set defaults to `@pyreon/charts|code|flow|document` and extends via `heavyModules`. Run a new lint rule against the real example corpus before merging; synthetic specs miss scope semantics. Reference: `packages/tools/lint/src/rules/performance/no-heavy-import-only-in-handler.ts`.

---

### Closure-captured `parent` in a reactive mount loop

A reactive region is often built inside a detached container (a `DocumentFragment`, or an outer element that is not yet attached) and then moved into the live parent, carrying markers along, but an inner mount's closure still holds the empty fragment as `parent`. The next re-run's `parent.insertBefore(node, marker)` throws `NotFoundError` and the subtree is lost. Any mount loop inside an effect must read `marker.parentNode` (or `tailMarker.parentNode`) on each run and thread that live parent through every helper that inserts, falling back to the captured `parent` only when the marker is detached. Fixed in `mountReactive`; `mountFor` (which also reconciles keyed `.map()` arrays — `mountKeyedList` is a thin wrapper over it) uses `startMarker.parentNode`, and `KeepAlive`/`TransitionGroup`/`Transition` use live element refs. Reference: `packages/core/runtime-dom/src/nodes.ts`; `tests/keyed-array-in-for-batched-toggle.browser.test.ts`, `tests/show-of-for-batched-toggle.browser.test.ts`; `bun run perf:leak-sweep --app perf-dashboard --journeys domConditionalToggle-1000`.

---

### Reactive-render entry points missing `runUntracked` around child mounts

A primitive whose effect body mounts children (`mountFor`, `mountKeyedList`, `KeepAlive`, `TransitionGroup`) must wrap that work in `runUntracked(() => ...)`, as `mountReactive` does. Otherwise signal reads in a child's setup subscribe the parent effect; when that signal flips, the parent re-runs, disposes every child effect, and skips re-mounting unchanged keys, so child reactivity is gone. Reference: `packages/core/runtime-dom/src/{nodes.ts,keep-alive.ts,transition-group.ts}`; `tests/fanout-repro.test.tsx`.

---

### Recording a new row's logical index as its position before a position-based reorder

`mountFor`'s LIS reconciler treats `ForEntry.pos` as the current DOM position, but new entries are mounted at the tail. Recording their logical index made a row between two survivors look already in order, so `[1,2,3,4] → [1,5,3]` rendered `[1,3,5]` (LIS path only, taken on length changes when `trySmallKReorder` bails). `mountNewForEntries` gives a new entry with a survivor after it a sentinel `pos` of -1, which `computeForLis` skips and `applyForMoves` threads before its successor; the trailing all-new run gets increasing `pos` above every survivor so append does zero moves. Assigning a high `pos` to every new entry is correct but pushes prepend into binary-search probes, which the `@pyreon/perf-harness` `big-list` counter lock catches — run both `@pyreon/runtime-dom` and `@pyreon/perf-harness` tests after reconciler changes. A reorder must never be fed a position that lies about what it assumes. Reference: `packages/core/runtime-dom/src/nodes.ts` (`mountNewForEntries`, `computeForLis`); `tests/for-add-into-vacated-slot.test.tsx`, `packages/internals/perf-harness/src/tests/big-list.test.ts`.

---

### [FIXED, 2026-12] The end of a list row kept in a node the row can remove.

A slot without a value is held by a comment that goes when the value is there. `mountFor` kept that comment as the end of a row whose slot was still empty, and the next reorder looked for it forever. **Rule: keep only nodes that nothing inside can replace or remove**: an element, or the boundary `mountReactive` leaves (the comment named `pyreon`, a name for boundaries that stay). Anything else gets a comment of its own behind it (`rowEnd` in `nodes.ts`). A loop that walks to a node it was given first checks that the node is still there (`moveEntryBefore`). Locked by `row-end.test.tsx` and its Chromium run, `for-entry-range-move.test.tsx`.

---

### Re-entrant signal write inside an effect's own flush

An effect that writes a signal it depends on must re-fire on the next pass. The batch flush in `packages/core/reactivity/src/batch.ts` has two tiers: tier 1 (`recomputeQueue`) settles computeds, marked via `_markRecompute`, before any effect runs; tier 2 runs effects in passes (`curEffects`, then `nextEffects`), so an already-run effect is re-queued for the next pass. `MAX_PASSES` (64) caps the passes that only repeat effects. A pass that gets to an existing `effect()` for the first time does not count, so a long chain of effects runs to its end. `ErrorBoundary`'s handler relies on this: it calls `error.set(err)` synchronously and the boundary re-renders with its fallback on the next pass.

---

### An "already running" flag checked before the await that acquires a resource

A hook that checks `if (active()) return`, awaits a permission or device, then sets the flag lets concurrent calls each acquire a resource and orphan the first (`useWakeLock` sentinel, `useAudioRecorder` microphone stream, `useDeviceMotion` listener). The window lasts as long as the permission prompt. Share the in-flight promise (`if (starting) return starting`), and after the await re-check a generation counter that every teardown bumps (unmount, `release()`/`stop()`, a superseding call) and release what you just acquired if you lost. Test state after unmount (released sentinel, stopped tracks), not listener call counts. `pyreon/no-unguarded-async-signal-write` accepts an in-flight promise as a guard, including one in an enclosing scope.

---

### A settle-once flag does not cover settle-never

The file pickers (`useCamera`, `useFilePicker`, `useImagePicker`) append a hidden `<input type="file">` and remove it in `settle`. If neither `change` nor `cancel` fires (older browsers, or unmount while the OS sheet is open), the node, its listeners and the `resolve` closure are retained forever and the promise never settles. A resource acquired from an event handler has no reactive scope to own it, so the hook registers `onCleanup` during setup and settles whatever is still in flight. Async iterables have the same settle-never risk: `.return()` queues behind an in-flight `.next()`, and an abort signal alone cannot settle a transport or parser that ignores it. Cancel the owned reader, abort the connection/parse wait, cancel late response bodies, detach external listeners before iteration too, and make terminal status idempotent. Check that a guard actually implements the invariant its comment claims. References: `packages/fundamentals/hooks/src/file-picker.ts`; `hooks/src/tests/file-picker-unmount.test.ts`; `packages/fundamentals/http/src/stream.ts`; `http/src/tests/stream-release-regressions.test.ts`.

---

### [FIXED, 2026-11] A client convenience fallback written and read on the server.

`<RouterProvider>` also stored its router in a module-level fallback (`setActiveRouter`), and every router hook read `useContext(RouterContext) ?? _activeRouter`. On a server that slot held the LAST page request's router, so a server-island fragment (rendered with no provider) resolved `useRoute()` / `useParams()` / `useSearch()` to another user's path and query: a cross-request data exposure. **Rule: a module-level "current X" fallback is client-only; on the server, resolve through request-scoped context or fail.** All router reads go through one resolver (`resolveRouter` in `router/src/router.ts`), which ignores the slot when `isClient` is false, and `setActiveRouter` stores nothing on a server. Locked by `server/src/tests/server-island-router-bleed.test.ts` (node environment; bisect-verified).

---

### [FIXED, 2026-11] A wrapper `ReadableStream` that does not forward `cancel`.

The streaming handler copied the app stream into the response body from `start()` with no `cancel`, so a client disconnect never reached the render: it ran until every Suspense boundary settled or timed out (forever with `suspenseTimeoutMs: Infinity`), and its next write into the cancelled body threw and was logged and reported to `onError` as a render failure. **Rule: a stream that pumps another must implement `cancel` by cancelling its source reader, stop writing once cancelled, and never report a consumer disconnect as an error.** Reference: `server/src/handler.ts:renderStreamResponse`; locked by `handler-stream-cancel.test.ts` (bisect-verified).

---

### [FIXED, 2026-11] `{ once: true }` on a CALLER's signal is not a cleanup (Class D).

`renderToStream({ signal })` chained the caller's signal with `addEventListener('abort', …, { once: true })`, which removes the listener only if that signal fires. A caller sharing one long-lived signal across operations (a shutdown signal, a reused connection signal) gained one listener, and the stream it closed over, per render. **Rule: a listener on a signal or target you do not own comes off on every end of your operation (success, error, cancel), through an idempotent detach.** Reference: `runtime-server/src/index.ts:chainCallerSignal`; locked by `stream-abort-listener.test.ts` (bisect-verified).

---

### [FIXED, 2026-11] Ref-dependent DOM work scheduled from setup with `queueMicrotask` / a timer.

`<Link prefetch="viewport">` called `observer.observe(ref.current)` from a microtask queued at setup. A link unmounted in the same tick had its ref cleared first, so `observe(null)` threw an uncaught TypeError. **Rule: work that needs a component's DOM runs in `onMount` (the ref is set there) and is undone in that hook's returned cleanup; never in a microtask or timer queued from the body, which can outlive the component.** Reference: `router/src/components.tsx` (Link); locked by `router-link-viewport-unmount.test.ts` (bisect-verified).

---

### A module-scoped store reached on the server

A module-level `Map` is correctly app-wide in a browser, where one process serves one user, but on a server it is shared by every request. `useDatabase` and `useSecureStorage` returned one request's records and secrets to another under SSR. Their server arms are now inert (consistent within a render, nothing carried across requests). Before reusing a module-scoped cache on the server, ask what one process means there. A `/* v8 ignore */` claiming a branch is untestable, while sibling files test the same shape, signals an unexamined branch. Reference: `packages/fundamentals/hooks/src/{useDatabase,useSecureStorage}.ts`; `hooks/src/tests/server-store-isolation.ssr.test.ts`.

---

### An opt-in seam only the application author can call

`configureStoreIsolation(setter)` swaps `@pyreon/store`'s registry for an AsyncLocalStorage-backed one, but neither `@pyreon/server` nor `@pyreon/zero` depends on the store, so by default nothing called it and concurrent SSR requests shared store state. If a seam's shape means no framework layer can call it, its default is production behaviour, and a cross-user data property needs a safe default. The fix inverts the seam: `@pyreon/runtime-server` publishes one per-request resolver, `globalThis.__PYREON_REQUEST_REGISTRY__(name)`, and the store (like storage and state-tree) asks it on EVERY access, so load order does not matter and nothing has to be wired; `configureStoreIsolation` is kept for existing callers and changes nothing, and a provider set with `setStoreRegistryProvider` wins where it returns a map. Reference: `packages/fundamentals/store/src/registry.ts`, `packages/core/runtime-server/src/index.ts`; `store/src/tests/registry-seam.ssr.test.ts`, `runtime-server/src/tests/store-isolation-autowire.test.ts`.

---

### PMTC: unmapped member calls falling through to a verbatim emit

Both emitters dispatch member calls through a `switch (prop)` with no `default:`, so an unmapped method (`xs.toSorted()`) was re-emitted verbatim and failed swiftc/kotlinc with no warning, in statement and expression position alike (one emitter serves both). A blanket fallthrough warning is wrong because many methods (`map`, `filter`, `reduce`, `split`, `padStart`, …) compile unchanged. The gate is an explicit set of JS array/string methods with no lowering (`UNMAPPED_ARRAY_METHODS`, `UNMAPPED_STRING_METHODS`), checked only against a provably array or string receiver. A mapped method whose shape does not match can still break out of its case, so `xs.sort()` warns inside its own case (`unloweredSortWarning`). A method the native stdlib spells the same way but answers differently is lowered through a runtime helper with the web's semantics, never left verbatim (`codePointAt`: Java's throws out of bounds where JS returns `undefined`; `lastIndexOf('')`: Kotlin answers `length - 1`). A method that changes its receiver (`splice`, ranged `fill`, `copyWithin`) lowers only through the in-place gate (`in-place-methods.ts`), so a receiver the function does not own stays named. Reference: `packages/native/compiler/src/unlowered-props.ts`; `native-emit-correctness.test.ts`, `closed-set-totality.test.ts` (no set member has a `case`), `native-idiom-sweep.test.ts`. The named warning is an INTERIM state for ordinary TypeScript, not the fix: a standard method has a web meaning, so it gets a lowering on both targets, proven by running it (`native-copying-methods.test.ts` covers `toReversed`, `toSorted`, `findLastIndex`, the comparator-less `sort()` that compares JS text by UTF-16 unit, a multi-character `padStart`/`padEnd`, and n-ary `concat`). When you lower one, remove it from `UNMAPPED_*` and update the tests that asserted its refusal.

---

### Native runtime: reading a long `String(format:)` back by position

Foundation writes at most 510 characters for one format and cuts the rest off without an error, so `%.800e` loses its exponent and `text.split(separator: "e")[1]` stops the app. It type-checks, and every short number works. Ask for no more digits than the caller reads (`%.400e` for `toPrecision`, whose count is at most 100), and check the parts before reading them by position. A formatter's test runs the Swift code over the smallest, the largest and ordinary numbers for every count; a type check proves nothing here. Reference: `packages/native/runtime-swift/Sources/PyreonRuntime/PyreonNumber.swift`; `native-number-format-parity.test.ts`.

---

### PMTC: an IR sentinel read as a value.

A multi-statement arrow keeps its statements in `stmts` and an empty-literal `body` sentinel; every accessor position unwrapped a zero-parameter arrow to `body`, so a block-bodied accessor (`each={() => { const kept = …; return kept }}`, `when`, a text child) lowered to `""` on both targets with no warning (#4950). A sentinel field must never reach an emitter as data: read the real field, or name the shape. Fix: `block-accessor-lift.ts` lifts a component-scope block accessor (every path returning a non-JSX value) into a synthetic `computed`; every reader of a zero-parameter arrow's value — in the compiler AND in every package plugin — goes through ONE helper, `accessorBody` (exported from `plugin-api`; a plugin passes its context's `warnOnce`), which names whatever is left. Five compiler readers had each taken `.body` themselves, and fixing one left four silent; the review then found five more in the charts and flow plugins (`"".enumerated()`, `svgPath: ""`). `native-block-accessor-readers.test.ts` parses the compiler's and every `native-plugin` source and fails on any `.body` (or `{ body }`) read of a value narrowed to `kind === 'arrow'` with zero params, outside the helper. A block arrow on a user component's prop the component declares as a VALUE is named on both targets (`blockOnValuePropWarning`). Related: a Kotlin `derivedStateOf` that reads a prop or a plain `value` binding must be `remember`ed keyed on them, or it keeps the first composition's values. Lock: `native-block-accessor.test.ts`, `native-block-accessor-readers.test.ts`.

---

### PMTC: a copy of IR that drops what the parser left on it.

A node keeps facts beside its fields: what its name stands for (a symbol key, `binding.ts`), where it was written (weak side tables, `source-location.ts`). `structuredClone`, a JSON round trip and a rebuild from `Object.entries` return a node that looks the same and has lost them, and no type or snapshot says so. Copy with `cloneIr`; make a node with `madeIdentifier` / `madeElement`, or take over the binding of the node it replaces. Lock: `plugin-boundary.test.ts` (no plain copy in the compiler or a plugin), `binding.test.ts` (every name of the golden sources still has its binding at the emitters).

---

### PMTC: a same-named native primitive with a narrower or different contract

A lowering inherits the native primitive's rounding, units, locale and nullability, and the result compiles and silently differs on one target. Look up the primitive's contract; do not infer from the name. Instances: Kotlin's `String.substring` throws for a bound past the end or `start > end` where JS clamps and swaps (`title.substring(0, 10)` crashed Android; the generated chart engine's date formatter threw near the end of every pattern) — `pyreonSubstring`; Swift's `map`/`filter`/`reduce` are `rethrows`, so a throwing callback propagates, and lowering it to `fatalError` made iOS alone terminate (`RETHROWING_ARRAY_METHODS`).

---

### PMTC: an untyped callback parameter silently picks every type-dependent lowering's untyped spelling

Kotlin seeded no array-callback params, so `names.map((n) => n.length)` left `String.length` an `Int` against `List<Long>` (kotlinc error, no warning); seeding the element then exposed an outer `const k` typing the INDEX param, so seed both. Same evidence rule at the other end of a call: a `number` param a caller feeds a Double must widen (`call-site-param-floats.ts`). Lock: `native-web-divergences-0-54.test.ts`.

---

### PMTC: a "callable names" set seeded only where components start

Zero-argument calls emit BARE (a signal read) unless the name is known callable, and the set was seeded per component — so module scope (one helper calling another, `String(k())`) emitted `k` on both targets with no warning. Seed every scope that emits calls, including module scope (`moduleFunctionNames*`). Lock: `native-review-0-54-emit-fixes.test.ts`.
  - `Math.round`: Swift `.rounded()` rounds ties away from zero; JS rounds ties toward +∞. Swift emits `((Double(x)) + 0.5).rounded(.down)`. Kotlin's `java.lang.Math.round` is specified as `floor(x + 0.5)` and already matches.
  - `String.length`: Swift `String.count` counts grapheme clusters (`"👍"` is 1, JS/Kotlin say 2). Emit `.utf16.count` for a provably string receiver; an array keeps `.count`.
  - String POSITIONS (`slice`, `substring`, `charAt`, `indexOf`, positioned `includes`/`startsWith`/`endsWith`, `padStart`): fixing `.length` alone left every position-taking method counting Characters, so `'a👍b'.slice(0, 3)` cut at a different place than `.length` measured. Swift routes them all through the UTF-16 runtime (`pyreonSlice`/`pyreonCharAt`/`pyreonIndexOf`, `PyreonSlice.swift`); a literal `dropFirst`/`suffix` fast path is Character-based and is no longer used for strings. Lock: `native-web-divergences-0-54.test.ts` (executes both targets against the web's own answer).
  - `toFixed`: Kotlin's 1-arg `"%.2f".format(x)` uses the device locale (`1234,57` under German). Emit `"%.2f".format(java.util.Locale.ROOT, x)`. Swift's `String(format:)` is already invariant.
  - `Record<K, V>` index: native dictionary subscripts are optional on both targets; this is inherent to the lowering.
  When a correction lands at one call site, apply the invariant everywhere it holds. Reference: `emit-swift.ts`, `emit-kotlin.ts`; `native-emit-correctness.test.ts`.

---

### Treating every function-valued prop as an event handler (`@pyreon/atlas`)

Discovery marks any callback prop `reactive`, and the generated catalog injected a logger for each, including optional `children` and `renderItem`. `Combobox` then took its render-prop path, got `undefined`, and every preview rendered empty with no error. Instrument only props matching the event contract `/^on[A-Z]/`, and never synthesize an absent callback. Assert both halves (`onSelect` instrumented, `children`/`renderItem` absent) and prove the mount in a browser. Navigation tests must also assert zero `pageerror` events. Keep an object meant to retain identity (`props.model`) in a `let`, which prop-derived inlining skips. Reference: `packages/tools/atlas/src/dev/catalog-module.ts`, `packages/tools/atlas/src/ui/views/docs/DocsView.tsx`, `catalog-module.test.ts`.

---

### Generated scenarios with no content, and a preview gate that passes on an empty element (`@pyreon/atlas`)

Scenarios derived from props and dimension axes mounted `h(Button, { state, size })` with no children, `src` or `placeholder`, so every component rendered as an empty shell while the scan reported everything verified. Derive content from what the component renders as — the tag from the rocketstyle attrs chain (`__rs_attrs`, `__rs_component`): text tags get the component name, `<img>` a local placeholder `src` + `alt`, fields a `placeholder`, layout containers placeholder blocks, `<hr>` nothing. Authored args always win. One `materializeContent` turns content into vnodes for the mount harness, the SSR-parity check and the generated workbench. A "renders" assertion must measure area or text, not child count. Limitations found alongside: `createUniqueId()` was a process-wide counter that nothing reset per request, so SSR, hydrate and client mount minted different ids and a later `aria-controls` could point at the wrong id (fixed: see the `createUniqueId` entry under SSR-rendering Mistakes); a static a11y check gated on required props skips rocketstyle components, so it also checks name-like props the scenario supplies; and `applyProps`' getter branch must resolve a function value inside the tracked frame, as `applyProp` does. Reference: `packages/tools/atlas/src/core/content.ts`, `discover/rocketstyle.ts:readTag`, `plugins/content.ts`; `core/tests/content.test.ts`, `plugins/tests/{mount,ssr-parity,content}.test.ts`, root `e2e/atlas-build.spec.ts`.

---

### Catalog identity keyed only by an export name (`@pyreon/atlas`)

Static discovery preserved same-named components in different files, but runtime rocketstyle discovery still used a name-only set and static claims excluded that name across the whole package. Distinct contracts silently vanished. Static claims must use `name@source`; runtime re-exports deduplicate only when both the export name and component value match. Track file-qualified claims across the whole scan so a barrel encountered before its defining file is still excluded, and preserve the legacy name-wide skip for explicit callers. The maps are owned by one scan, with constant-time identity lookups and no persistent cache. Reference: `atlas/src/discover/{discover,rocketstyle}.ts`; regression: `discover/tests/rocketstyle-identity.test.ts` (real rocketstyle chains).

---

### A compat store write that replaces where the real library merges

Solid-compat's `setStore('user', { name })` replaced `user` (Solid shallow-merges, so the other fields vanished), and the one-argument object / returned-value / root `produce` forms were silent no-ops. One writer (`assignAt`) applies Solid's rule at every path end: plain object over plain object merges; `produce` / `reconcile` are branded to replace. Test: `solid-compat/src/tests/set-store-solid-parity.test.ts`.

---

### Notifying subscribers in a loop that a re-entrant write can interleave

Svelte-compat's `writable.set` called every subscriber with the CURRENT value; a `set` from inside a subscriber ran its own loop, then the outer loop resumed with the newer value, so later subscribers saw `0, 2, 2` instead of `0, 1, 2`. Queue (subscriber, value) pairs and drain only from the outermost write, emptying the queue in `finally` (Svelte's `subscriber_queue`). Test: `svelte-compat/src/tests/store-reentrant-set.test.ts`.

---

### A keyed mapping helper that re-maps every item on every change

Solid-compat's `mapArray` re-ran `mapFn` for the whole list, so per-item state and effects were rebuilt (and never disposed) on each change. Map by reference, reuse the kept items' results, give each mapping its own root and dispose it when the item leaves. Test: `solid-compat/src/tests/memo-setter-maparray-parity.test.ts`.

---

### [FIXED, 2026-11] A binding that mounts content must expect its OWN mount to re-run it.

A ref callback or a nested boundary that writes a signal the enclosing accessor read (kinetic's `appear` ref moves the stage that `<Show when={shouldMount}>` reads) re-runs that accessor's binding synchronously while its first mount is still on the stack. `mountAccessorChild` classified the value again and built a second `mountReactive`, and the polymorphic text core mounted the subtree again and then overwrote the nested run's cleanup, so the content appeared twice and one copy had no cleanup. **Rule: a dispatcher marks itself handed-off BEFORE building the machinery that mounts, and a mount that can be superseded checks a generation counter after it returns and discards its own result (as `mountReactive` already did).** Locked by `runtime-dom/src/tests/reentrant-accessor-mount.test.ts`.

---

### A template binding with two owners, or a statement helper with none

A render binding built inside a compiled template is owned by the cleanup it is returned to. Registering it with the component's `EffectScope` as well (as `_bind` and runtime-dom's render effects once did) kept a `[dispose]` array per component and hid ownership bugs: `_setChild(el, accessor)` is emitted as a STATEMENT, dropped `mountChild`'s cleanup, and was disposed only because its inner effect happened to register with the scope. **Rule: every binding has exactly one owner. A helper that returns a disposer uses a non-registering binding (`_renderBind`); a helper that cannot return one hands its cleanup to the scope explicitly (`ownByScope` in runtime-dom `mount.ts`); a structural boundary whose effect's disposer is returned (`mountReactive`, `mountFor`) builds it with `_effectOwned`, not `effect()`; and any code that builds bindings but may throw before handing their cleanup out opens an owner frame (`_openOwnerFrame`, closed or aborted exactly once).** A list row must be MOUNTED, not only rendered, inside its row collector: a keyed `.map()` row builds lazily at its mount, and mounting it after the window sent its `ownByScope` work to the component's scope (first render) or to no scope (later runs, never disposed). Locks: `template-owned-bindings.test.tsx`, `owner-frame.test.ts`, `effect-owned.test.ts`, `for-clear-bulk-dom-ops.test.tsx`. The `ownByScope` fallback is NOT enough for a compiled template's static setters: a `_cond` arm or a `_mountSlot` re-run builds its template with no component scope, so a static twin (`_setAttrStatic`, `_setClassStatic`, `_setHtmlStatic`, `_setStyleOnce`, `_setPropStatic`) or `_setChild` / `_setChildAt` that started a live binding there leaked one binding per re-run on a detached node. They now RETURN their disposer (`_noopDispose` when nothing bound) and the compiler collects it like a reactive binding's, except where the value can never be a function or mount anything. Lock: the `#5182 review` block in `named-accessor-attr.test.tsx`.

---

### [FIXED, 2026-12] Content that outlives the run that built it, registered with that run

An effect run disposes on its NEXT run every effect and `onCleanup()` registered during it. A boundary that keeps its content when its answer is the same must therefore not build that content in its own window. `_cond` did: `{user() ? <p>{user().admin ? <A/> : <B/>}</p> : null}` built the inner condition during the outer one's run, the next run kept the DOM and disposed the inner effect, and the inner condition never updated again: a wrong page and no error (0.57.0 to 0.59.0). An `effect()` in a ref stopped and an `onCleanup()` ran with its element on the page. **Rule: a boundary that can keep content builds it in a keeping effect (`_effectOwned(run, true)`) and ends it with `dispose(true)` before it builds other content.** The effect stays the owner, so every path that disposes it (a sibling that throws, an owner frame, a row that fails, an unmount in the middle of a run) ends the content too. Two shapes that look right and are not: `runUntracked` around the build closes the effect window only (a cleanup still fires early) and leaves an effect made in a ref to nobody, so it survives every flip; a `_captureRun` that only the boundary's returned cleanup disposes leaks on every path that never calls that cleanup. Test shape: re-run the boundary with the SAME answer first, then change what is inside. Locks: `compiled-cond-nested.test.tsx`, `compiled-cond-nested.browser.test.tsx`.

---

### A cleanup closure created inside the template's bind function

`return () => { __d0(); __d1() }` lives in the bind arrow's context, whose parent is the component function's context, so the template kept the component's `props` and every captured local alive while mounted. Combine disposers through a module-level helper (`_dispose2/3/4/N`) so the closure's context holds only the disposers. The same applies to any long-lived closure a compiled bind returns. Lock: `template-cleanup-context.test.tsx` (real V8 GC; dev builds keep the bind function reachable through devtools creation-site records by design, so the test mounts under `NODE_ENV=production`).

---

### A `provide()` after the component's children chained past it

A component becomes its children's context owner only on its first `provide()`. A child mounted earlier in the body, or any `provide()` in `onMount` or an effect, leaves those children resolving through the parent's owner, so they never see the value; a `provide()` in an effect re-run writes onto whatever owner the effect restored (the nearest provider's), never onto a component that happens to be mid-setup when the re-run fires: `runWithContextOwner` clears the pending frame. Dev warns on the late claim. Because a component is an owner only once it provides, `mount()` / `hydrateRoot()` install a contextless ROOT owner when none is current: without it a tree with no provider above ran with a null owner in production, effects skip restoring a null owner, and a re-run fired inside another subtree's mount resolved context (and built compiled children) under that subtree's provider. A layer whose component BODY runs later inside a render effect (svelte-compat's wrapper) must claim ownership in its setup (`_claimContextOwner()`), or `setContext` leaks to siblings. Lock: `lazy-context-owner.test.tsx`, svelte-compat's "sibling never sees it" spec.

---

### Reading the current scope through the public getter in framework code

`getCurrentScope()` PINS the scope (a component scope empty at the end of its mount is otherwise dropped, and a holder could register into it later). Framework code that only registers synchronously reads `_currentScope()`; anything that keeps the scope to register later (solid-compat `getOwner`, a hook that `scope.add`s on a later tick) must use the public getter. Dev must not pin where production does not: the reactive devtools owner reader uses `_currentScope`. Lock: `lazy-context-owner.test.tsx` ("a scope handed out through getCurrentScope() is kept").

---
