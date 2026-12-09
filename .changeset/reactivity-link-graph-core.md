---
'@pyreon/reactivity': minor
'@pyreon/mcp': patch
'@pyreon/runtime-dom': patch
'@pyreon/atlas': patch
'@pyreon/store': patch
---

A new propagation core for `@pyreon/reactivity`, behind the same API. A write now only marks what may be stale; a read re-evaluates a computed only when a value it read really changed, resolving its dependencies bottom-up. Computeds, effects and render bindings are graph nodes with one small edge object per dependency, so they retain less memory: signal + computed 672 → 504 B and signal + effect 690 → 418 B (node, `NODE_ENV=production`), and a mounted 2,047-component tree 353.5 → 313.1 KB (Chromium). A signal is unchanged at 152 B.

A computed below one whose value did not change is no longer re-evaluated (before, every computed between an unchanged node and the effect above it evaluated once per write).

Changes you can observe:

- **`computed(fn, { equals })` is lazy, like every computed.** It used to re-evaluate on every dependency change even when nothing read it. It now evaluates only when read (directly or through something that depends on it). `equals` still decides whether a re-evaluated value counts as changed, and an unchanged value still stops everything below it. Code that relied on an `equals` computed's body running without a reader must read it, or use `effect()`.
- **Run order within one flush is depth-first subscription order.** An effect behind a computed can now run before an effect subscribed later to the signal itself; before, all directly subscribed effects ran first. Neither order is a contract.
- **`subscribe()` listeners run with the direct updaters, before the effects of the same write** (they ran after earlier-subscribed effects before).
- **An effect whose first run writes a signal it already read re-runs right after that first run**, still before `effect()` returns, instead of nested inside it.
- **Effects reached by a selection change run after the `createSelector` source effect**, not nested inside it.
- **An owner runs before what it owns.** An effect or binding created during another watcher's run (an inner effect, the bindings a `<Show>`, `<For>` or reactive child mounts) never runs while that owner is still queued in the same flush; the owner runs first, and a child its run disposes does not run at all. Fixed: `user.set(null)` under `<Show when={() => user() !== null}>` no longer runs the child's `user()!.email` first and throws, whichever edge was linked first (main threw when `when` read a module-level computed). Each effect and binding records the run it was created in (one field, +8 B); unrelated watchers keep their order. An async component's resolved subtree and a lazily hydrated one stay owned by the boundary they were created under. **Behaviour change:** an effect or binding that its owner disposes in the same flush (a `<Show>` going false, a `<For>` row removed, a re-mounted view) no longer runs one last time with the new value first. Do not rely on that last run for a side effect (a refocus, a save, a measurement): put teardown work in `onCleanup` / `onUnmount`, and keep state that must survive a re-mount above the boundary. Watchers it does not own keep their order. Not covered: a `subscribe()` listener or `.direct()` updater (the direct tier, which runs before effects) created in an owned child still runs before its owner and can throw if it reads state the owner is about to tear down, as before.
- **A throwing render binding or listener no longer drops the rest of the flush.** Every other queued effect still runs; the first such error is rethrown to the writer once the queue is empty, and later ones go to the error handler (main dropped the rest of the queue).
- **A throwing effect keeps the dependencies of its last completed run.** A run that throws drops nothing, so a later write to a source only the earlier run read still re-runs it (and it may throw and report again).
- **Computeds are lazy with `equals` too, so a computed body or an `equals` comparator with a side effect no longer runs until something reads the computed.** Move side effects into `effect()`, or make sure something reads the computed. Checked in this repo: `@pyreon/atlas` live args (its comparator recorded changed keys; fixed), the charts facet `keys` computed (writes each panel's rows; the panel list reads it on every change), flow's `nodeMap`/`edgeMap` cache sweeps and calendar's layout memo (no `equals`; lazy before too), styler's class computed (the class binding reads it, so the sheet insert happens in the same flush).
- **`effect().dispose` and `computed.dispose` are stable** (`e.dispose === e.dispose`), made on first read. An effect handle is the graph node itself now: spreading it (`{ ...e }`) does not copy `dispose` (a prototype getter), and `Object.keys(e)` lists the node's internal fields.

Fixed: a `renderEffect`, `_bind` or `_renderBind` whose first run throws is disposed (it used to stay subscribed and re-run on every write, with no disposer anyone could call). Work started from inside another run no longer links its reads to that run: a static binding's first-run re-settle, a signal's sole direct updater run by a write made while a computed evaluates, an effect's teardown when another run disposes it, and the error handler of an effect, a computed or a stopping scope. `EffectScope.stop()` runs a bare function it holds even when that function was also queued as a listener. Dev only: the reactive devtools record at most 256 distinct reads per write segment of one binding's first run (the rest is dropped silently; production pays nothing).

A `subscribe()` listener or `direct()` updater that a write of one source queued, and that was removed from THAT source earlier in the same flush (its binding disposed by the boundary that removed its node), no longer runs. It still runs when another source also queued it, and when it is added back before its turn (a store `patch()` suspending and resuming a field's detector). In production `signal.subscribe === signal.direct` (the two were the same code). The production duplicate-instance error is shorter: `[Pyreon] Multiple instances of <pkg> detected.` followed by both locations and the `pyreon doctor --only check-dedup` pointer (the full guide is still in development builds).

`@pyreon/runtime-dom`: what a `<Show>`, `<For>`, reactive child or compiled conditional mounts is owned by that boundary, so on a write that re-renders or removes it, its old bindings and effects are disposed without running with the new value (see the behaviour change above). An async component's resolved subtree and a lazily hydrated one are owned by the boundary they were created under. A compiled direct binding with an updater (`{n().toFixed(2)}`) created inside a boundary or list row is a tracked render binding now, so it runs after its owner like any binding instead of in the direct tier ahead of it.

`@pyreon/atlas`: Controls reports a prop whose value changed even when the component read it once at setup (the changed keys come from the values, not from a comparator that no longer runs eagerly).

Fixed: an effect disposed during its own run now tears down what that run registered after the dispose (its `onCleanup` callbacks and returned cleanup run, its inner effects are disposed); they used to leak, and the inner effects kept running.

Upgrade: nothing to change for documented API. Internal fields changed (`_s1`/`_s` → graph edges in `_sh`, `_dirty` → `_f`; a graph edge's fields are `nd`/`ps`/`ns`, a subscriber's `_dh`/`_dt`, a source's `_sh`/`_sl`); code that read them (tests, devtools) must use `_hasSubscribers` or the public API.

`@pyreon/runtime-dom`: its reactive ranges and keyed lists dispose their boundary effect through the disposer `_effectOwned` now returns (internal), so clearing a list allocates nothing per row for it. Code that never creates a `computed()` no longer ships the computed evaluation code.

A computed that re-reads a source after a branch flipped (`head() % 2 ? a() : b()` in a loop) keeps one edge per source during the run instead of adding one per read.

Fixed: when a flush hits the 32-pass limit (an effect ping-pong), a computed with `direct()` updaters that was still queued kept the value from before the dropped writes, and later reads returned it; it is now brought up to date. `_openBatch`/`_closeBatch` (`@pyreon/reactivity/internal`, used by `@pyreon/store`'s `patch()`) are `batch`'s own prologue and epilogue on this core.

`@pyreon/store`: no behaviour change; a direct-change notification with no subscriber left is skipped by one condition instead of an early return (that path is unreachable now that a removed, queued detector no longer runs).

Fixed: an effect or binding whose creation threw from the flush that closes its first run's window (another queued listener threw) is no longer left subscribed with no way to dispose it: `effect()` registers with its scope before the first run, a binding is disposed. A queued listener that cannot take the queue flag (a frozen function) throws once and leaves the queue clean; every later write works.
