---
title: "JSX Mistakes"
description: "Common jsx mistakes in Pyreon and how to fix them."
---

> **Generated** from `.agents/rules/anti-patterns.md` (the same source as MCP `get_anti_patterns`). Each entry is a real mistake + its fix; where a detector code is listed, the linter / `pyreon doctor` / MCP `validate` catches it automatically.

### `key` on `<For>`

Use `by`, not `key` — JSX reserves `key` for VNode reconciliation.

**Detected by:** `for-with-key` — surfaced by `@pyreon/lint` / `pyreon doctor` / MCP `validate`.

---

### Missing `by` on `<For>`

`by` is required: `<For each={...}>` without it throws a `` [Pyreon] <For> requires a `by` prop `` error when it mounts (client and server). Always supply `by={item => item.id}` (`by={item => item}` for unique primitives).

**Detected by:** `for-missing-by` — surfaced by `@pyreon/lint` / `pyreon doctor` / MCP `validate`.

---

### `.map()` in JSX

Use `<For>` for reactive list rendering, not `.map()`.

---

### A `<For>` row reading a field of an item that is replaced under the same key

On the web a keyed `<For>` runs a row's callback once per key, so `t` is the object the row mounted with. `list.map((t) => (t.id === id ? { ...t, done: !t.done } : t))` keeps the key, so the row is kept and `{t.done ? 'done' : 'todo'}` / `class={t.done ? …}` keep the FIRST value while a count derived from the list moves. iOS and Android re-evaluate the row (SwiftUI `ForEach`, Compose `items`), so a multiplatform source looked right on two targets and stale on web (`examples/native-tasks`, the playground `TodoList`). A checkbox hides it, because the browser flips `checked` itself; a label or class does not. Fix: give the changing field its own signal (`done: Signal<boolean>`, the tutorial's shape), or read the live value by id in a call (`isDone(t.id)`, which stays reactive on web and lowers to a plain lookup on native). The same holds for a destructured row param (`({ done }) => …`) and for the whole item passed to a child that reads `props.todo.done` (`examples/native-todomvc/ios`, visible on web once a second tab writes the same storage key). Caught statically by `for-stale-item-field` (`pyreon check`, MCP `validate`, the Reactivity Lens) and lint `pyreon/no-stale-for-item-field`, which fire only when the file ALSO replaces items under their key (`{ ...t, done }` in a `.map` callback, `.with`, `splice`, `xs[i] =`) and the read field is one the replacement overrides; a `<For>` whose `each` is a call inside a `{() => …}` accessor is rebuilt on every list change and is skipped. A value the `by` key reads never goes stale (a change to it changes the key, so the row is rebuilt), matched by exact path: a composite key (`` by={(t) => `${t.id}:${t.done}`} ``), an array `join`, a destructuring or a key function in scope covers the paths it reads, but a key on `t.node.id` does not cover `t.node.title`, and `${t.meta}` (an object) covers none of `meta`'s fields. A key that changes on any replacement (`(t) => t`, `JSON.stringify(t)`) skips the `<For>`; a key the check cannot see into (an imported `keyOf`, `(t) => keyOf(t)`, `keyBy('id')`) keeps reporting, and the message names the function, because a missed report is a row that stays wrong on the web. Locked by `e2e/native-tasks-web.spec.ts` (row label), `e2e/app.spec.ts` (TodoList row class) and `e2e/native-todomvc-web.spec.ts` (cross-tab toggle).

**Detected by:** `for-stale-item-field` — surfaced by `@pyreon/lint` / `pyreon doctor` / MCP `validate`.

---

### A VNode-returning call as a bare `{…}` child of a DOM element

`<div>{tab('all')}</div>` where `tab` returns JSX now mounts correctly on every path, so prefer the element form `<Tab f="all" />` for clarity (PascalCase does not change how a bare call is classified).
  - In-file JSX-returning helpers are tracked (`jsxFnVars`/`isJsxHelperCall` in `compiler/src/jsx.ts` + `native/src/lib.rs`) and emit `_mountSlot(() => (cell(x)), …)` (also for the accessor form `{() => cell(x)}`); array-literal and `.map()` consts take `_mountSlot` too.
  - Any other call (imported helper, `obj.render(x)`) lowers to `bindPolymorphicText`, which mounts a returned VNode/VNode[] at runtime.
  - `{sig()}` holding a VNode: `_bindText` is text-first and upgrades to a subtree mount on the first VNode value. `{() => sig()}` takes the same fast path (`tryDirectSignalRef` unwraps it). The dev warning fires only for a detached text node.
  - Locked by `compiler/src/tests/template-child-classification.test.ts`, `runtime-dom/src/tests/template-child-classification.test.tsx`, `runtime-dom/src/tests/bindtext-vnode-upgrade.test.tsx`.

---

### Expecting an `await` in JSX to stay reactive (#5006)

In an async component, `<List items={await load()} />`, `title={await t()}` and `{await x}` are VALUES, evaluated once when the body runs; the compiler never wraps them (it used to emit `_rp(() => await load())`, which does not parse). A signal read in the same expression is read once with it: `items={s() ? await load() : []}` does not follow `s`. Await into a `const` first and use that in the reactive expression. Compiler side: any new accessor the emit builds must keep a `containsSuspension` expression out of it (see the internals guide, "`await` / `yield` are values"). Locked by `compiler/src/tests/await-in-reactive-position.test.ts` and `runtime-dom/src/tests/compiled-await-in-prop.test.tsx`.

---

### Casting an accessor child or attribute `as never`

The compiler unwraps TS type layers and parens (`unwrapTypeLayers` at `processOneChild` and `emitAttrExpression`, both backends), so `{(() => name()) as never}` compiles like the uncast form. Still, never write the cast: accessor-typed children and attributes accept the function directly, and the cast hides real type errors. Locked by the `template-child-classification` tests above; the fuzz grammar generates cast/paren wrappers.

---

### Template sibling refs resolved after a `_mountSlot` mutated the clone

A dynamic child (`{arr.map(…)}`, `{cond && <x/>}`) before a static sibling with bindings used to shift `.nextSibling` walks (misbinds, `HierarchyRequestError`, and with two adjacent slots a silently lost subtree).
  - Rule: template-bind emission is two-phase. Phase 1 (`refLines`) captures every node reference on the pristine clone, including hoisted placeholder consts (`hoistPlaceholderRef`); phase 2 (`bindLines`) mutates by identity only. Reference: `compiler/src/jsx.ts:buildTemplateCall` + `native/src/lib.rs:TemplateBuilder.ref_lines`.
  - Old workarounds (static wrappers, always-rendered `--empty` wrappers in zero-content's `CodeBlock.tsx`, MiniMap-before-Controls ordering in `@pyreon/flow`) are no longer needed but are harmless; keep the e2e assertions that both flow overlays render.
  - Vitest-browser suites that use the oxc automatic JSX runtime do not exercise the real compiler. Gate template-codegen changes with `transformJSX` or a real-compiler e2e. Locked by `compiler/src/tests/template-ref-hoist.test.ts`, `runtime-dom/src/tests/slot-before-sibling-refs.test.tsx`, `e2e/docs.spec.ts`.

---

### Relying on the `h()`-path parity fuzz for compiled-path changes

`hydration-parity-fuzz.test.tsx` builds trees with `h()` and never exercises `_tpl`/`_mountSlot`/`_textSlot`. Its sibling `hydration-parity-fuzz-compiled.test.tsx` (grammar in `_hydration-fuzz-grammar.ts`) compiles one seeded source through `transformJSX` for both the SSR emit and the client emit and hydrates one over the other.
  - The server arm must be the compiled SSR emit, not the `h()` form: the compiler brackets a component's `{props.children}` slot with its own `$` range and `h()` does not, so mixing them duplicates content and looks like a runtime bug.
  - Root swaps and adoption bails are a retention ratchet, not a hard oracle (a template whose adoption bails takes the documented swap fallback).

---

### SSR and client emits disagreeing on reactive levels for a slot

Both emits must wrap `{props.children}` using the same `shouldWrap` predicate the `h()` path uses. When the client passed it bare, a function-valued `children` produced one level on the client and two in the markup, and hydration mounted the text twice. Element-valued consts (`{el}`) are deliberately not wrapped. Derive any marker count both sides must agree on from one predicate. Locked by `compiler/src/tests/template-slot-emit-parity.test.ts` + `runtime-dom/src/tests/compiled-slot-parity.test.tsx`.

---

### A template classification predicate reading direct children instead of flattened ones

`elementHasDynamic` must look through fragments, because the emit consumes the flattened child list. `<b><i/><>{x}</></b>` otherwise gets no phase-1 ref for `<b>`, and its phase-2 walk runs from an already-replaced placeholder (`null.replaceChild`). Mirrored in Rust.

---

### A guard on a branch designed for `null` that is not null-safe

`_mountSlot`'s marker-less branch is documented to receive `null` for an empty sole slot (accessor rendered `null`, markers elided). Guards added there (`isMidSlotText`) must accept `null`. A throw inside an adopt bind is caught by `hydrateComponent`, which keeps the server nodes but orphans every binding with no visible error. Treat a `console.error` from that catch as a failed adoption. Locked by `runtime-dom/src/tests/hydrate-empty-sole-slot.test.tsx`.

---

### A compiled template in component-child position evaluated before the component's setup

`<Provider><div>{useCtx()}</div></Provider>` passes `_tpl(…)` as an argument, so its `renderEffect`s would snapshot the pre-`provide()` context owner and read the default.
  - Fix: a component's sole child is emitted `{_lc(() => _tpl(…))}`, a memoized untracked thunk branded `REACTIVE_PROP`. `makeReactiveProps` turns it into a getter that returns the value, so structural consumers (`Switch`, kinetic `resolveChildren`, Iterator, compat `Children.*`) are unaffected.
  - A compiled template may only construct DOM. Any emitted work ordered against a component's setup (a binding, a context read, a nested mount) must be deferred until the component reads `props.children`.
  - Limitation: multi-child parents stay eager. A member-expression tag (`<Ctx.Provider>`) is a component like any other (#4368), so its sole child is `_lc`-deferred too.
  - Template-emission changes need the `ui-showcase-regression` e2e: this class needs a provider above a templatized element, which synthetic fixtures lack. Reference: `core/src/props.ts:_lc`, `compiler/src/jsx.ts:isSoleComponentChild`/`braceTemplateChild`, `native/src/lib.rs:brace_template_child`. Locked by `runtime-dom/src/tests/lazy-component-children.test.tsx` + the `_lc` block in `compiler/src/tests/native-equivalence.test.ts`.

---

### Absorbing component children into a template (`templatizeComponentChildren`)

The option bakes an element skeleton and mounts trailing component children into the clone. It is default on in `@pyreon/vite-plugin` and opt-in in the `@pyreon/compiler` primitive. Three requirements:
  - Ordering: a `_tpl` bind runs when its call expression evaluates. Under a component parent only the `_lc`-deferred sole child may absorb; every eager-argument position (multi-child component parent — identifier or member tag, one rule — namespaced tag, fragment, expression container) bails to `h()` (`templateMountIsEagerlyOrdered`).
  - The absorbed child is a preserved hole that is walked, never a source slice (a slice drops `_rp`, `_lc` and nested `_tpl`).
  - The absorbed child's element needs a phase-1 ref const (the two-phase rule above).
  - Only the shape `[element*][component+]` (components in one trailing run) is absorbed; any other arrangement emits byte-identically to the option being off. Locked by `runtime-dom/src/tests/templatize-component-children.test.tsx`.

---

### [FIXED, 2026-11] JSX inside a template hole sliced as raw source

An expression child of a templated element that builds JSX (`{items.map((x) => <li/>)}`, `{cond() ? <a/> : <b/>}`, `{() => …}`) was sliced into the `_tpl` bind, and the walk never visits a slice, so every element in it fell to `jsx()` (347 of the 616 element `jsx()` calls the example corpus compiled to). It is now a preserved hole, walked like an absorbed component child. Rules:
  - One predicate decides it, `clientWalksHole` / `client_walks_hole`, and the client emit, the SSR `h()`-path emit and the `_ssr` emit all read it. The server walks the same expression under no template (`SSR_CLIENT_NONE`, not `RAW`), so the nested templates' `<!>` placeholders get their server ranges. A `.map` inside a walked hole takes the `_ssr` `foritem` mode (a `<For>` row's semantics), not `mapitem` (value children).
  - A hole in SVG or MathML content (by JSX ancestry: `svg`, `math` or an SVG-only tag, `foreignObject` returning to HTML) stays a slice: each element a walked hole builds is a template ROOT, which `_tpl` namespaces by its own tag alone, so `<svg>{on && <a/>}</svg>` would build an HTML `<a>`. Lift this only when a template can carry its namespace.
  - Semantics move to the walked compile: a signal read inside a `.map` item binds the item's own effect instead of re-running the whole list, and a component inside gets `_rp` props. A component that destructures its props no longer refreshes by being re-created.
  - A generated `_ssr` item body slices its holes without walking the callback, so it must enter the callback's scope first (`inCallbackScope` / `in_callback_scope`): a parameter shadowing a signal was auto-called (`x()` on a number item, an SSR crash) and one shadowing a prop-derived alias was inlined. That was already true of `.map` and `<For>` rows before holes were walked.
  - The native walk set no callback flags for an optional call (`rows()?.map((r) => …)`), so `r` was registered as reactive props and `{r.label}` wrapped; the JS backend's parent check treats `?.(…)` as a call. Fixed with `walk_call_arguments`.
  - Reference: `compiler/src/jsx.ts:processOneChild` (`holeArg`), `clientWalksHole`, `inForeignContent`, `ssrSerializeExprChild` (+ `native/src/lib.rs`). Locked by `compiler/src/tests/template-hole-walk.test.ts` (shapes, both backends, example-corpus census ratchet), `runtime-dom/src/tests/template-hole-walk.test.tsx` (behaviour + SSR→hydrate) and the walked-hole cases of `ssr-placeholder-markers.browser.test.tsx`. `bun packages/core/compiler/scripts/template-bail-census.ts` prints what is still left to `jsx()`.

---

### [FIXED, 2026-12] A compiler walk that lists the container kinds it enters

The JS walk descends into every child of every node (type-only keys excepted); the Rust walk matched a list of statement and expression kinds and dropped the rest (`_ => {}`). JSX in any unlisted container shipped RAW on the default (Rust) backend, with no fallback: parameter and binding-pattern defaults (`({ icon = <b>{count()}</b> }) => …`), for-head / catch / assignment patterns, TS `namespace` / `module` bodies, decorators, the `extends` expression, `accessor` fields, computed keys, `import()` arguments, `#p in x`. The downstream JSX step then built it with plain `h()`, reading signals once. Each earlier fix (`walk_class_body`) closed one listed kind. **Rule: a walk that must reach every expression descends generically (oxc `Visit` / `walk::*`, the JS `forEachChild`) and overrides only the kinds whose semantics it tracks — scopes, component/callback classification, JSX. Never enumerate containers.** Reference: `native/src/lib.rs:GenericWalk`. Locked by `compiler/src/tests/corpus-parity.test.ts` (every tracked `.tsx`/`.jsx`/`.pyreon` file, JS ≡ Rust; `scripts/corpus-parity.ts --base=… --base-js=…` compares a base build), `compiler/src/tests/container-walk-parity.test.ts` (every container × 5 JSX shapes × client/SSR/Plain × 3 positions, plus a completeness check over oxc-parser's `visitorKeys` that fails on an unclassified node kind), the container arm of `fuzz-equivalence.test.ts`, and `runtime-dom/src/tests/compiled-container-walk.test.ts` (mounted and reactive). Open, same class:
  - (Fixed in a follow-up) the Plain Mode PRE-PASS (`plain.ts` / `plain.rs`) enumerated containers too: both left a read bare (`count` instead of `count()`) in binding-pattern defaults, decorators, class fields and static blocks, and disagreed on four more. Both now have explicit arms for those positions (no generic descent: guessing a statement kind from a type name broke hoisting), and every statement list is walked after one enter-a-body step. Namespace / module bodies and enum initializers are deliberately not walked (documented). Locked by `compiler/src/tests/plain-container-walk.test.ts`, `plain-scope-oracle.test.ts` (TypeScript checker as oracle), `plain-walk-structure.test.ts`, the container arm of `plain-native-equivalence.test.ts`, `runtime-dom/src/tests/compiled-plain-container-walk.test.ts`, and `scripts/plain-no-regression.ts` (wherever main agreed with the checker, a change must too).
  - (Fixed in #5149) a write site that matched only a bare `Identifier` target: `(count as any) = 1`, `count! = 1`, `(count satisfies T) = 1` and wrapped destructuring targets were treated as READS (`(count() as any) = 1` does not parse), `(<any>count) = 1` overwrote the signal variable, and `(count) = 1` lost a parenthesis (the target's span excludes it). **Rule: every write site asks one helper that sees through every wrapper TypeScript allows on a target (`as`, `!`, `satisfies`, `<T>`, parentheses) — `targetIdentifier` / `target_identifier` — and a rewrite that replaces a target starts at the assignment's own start, never the target's.** Also fixed there: a parameter default resolved against the body's `var` / function names; parameters now have their own scope. **Rule for destructured props: when `props.<key>` cannot compute what the local would (the prop or its rest is written, a body `var` re-declares it, or a free name of the PASTED text — the props variable, the default's names, a read prop's own props variable and default names, never the prop's local name — binds differently at the read site), keep the pattern as written with a warning — correct values over reactivity — never paste a default at a read site where its names mean something else, and never reference a binding the rewrite removed.** A value oracle alone passes a pattern kept for no reason: lock liveness too. Locks: `plain-props-kept.test.ts` (executes the output against a plain-`let` reference), the liveness check in `scripts/plain-no-regression.ts` and `plain-scope-oracle.test.ts`. Locks: `plain-assertion-writes.test.ts`, the use oracle in `plain-scope-oracle.test.ts`, the write class of `scripts/plain-no-regression.ts`.
  - **A name the compiler introduces shadows an enclosing one; a pasted props default reads a binding JS has not initialized yet.** The Plain Mode props rewrite named every component's synthetic parameter `props`, so a component nested in another one shadowed the outer's: `function A({ x }) { const B = ({ y = x }) => <i>{y}</i> }` emitted `B = (props) => (props.y ?? (props.x))`, reading B's props, `undefined`. **Rule: a name the compiler introduces is chosen free of every binding in the function (declarations, parameters, catch bindings, nested functions included) and of every enclosing scope, and is itself declared in the scope tracking so a pasted read that it would re-bind is seen.** The props variable is the first free of `props`, `__props`, `__props2`, … on both backends. Every parameter is declared before any default is walked, so `(props = { icon: count })` under a body-form `props` and `(g = () => count, count = 1)` read the parameter, as JS does. A default is pasted at each read site, where every binding is initialized, so a default that JS evaluates before a binding it reads is initialized would turn a TDZ `ReferenceError` into a value. **Rule: a props default that reads a binding not yet initialized where JS evaluates it (a later parameter, the pattern's own or a later key, its rest) keeps the pattern as written, so the output throws where JS throws — unless the read is inside a function that runs later. A function runs later only when it is stored as a value: it IS the default, or (at any depth) an element, property value or method of an object or array literal that is, through parentheses, TS wrappers, `?:`, `&&` / `||` / `??` and sequences, or an attribute value of a COMPONENT element (`<X r={() => b} />`, `<NS.X …>`: `jsx()` stores it in props, the component runs at mount); a class expression is not one (a decorator, static block or static initializer may run its methods while it is defined), so every function in it may run now. Anything else on the way — call, `new`, template (tagged or not), member access, assignment, operator, spread, `await`, computed key, a JSX child or spread attribute, any part of a DOM element — may run it now (a compiled DOM template runs its bindings when it is built, so `<u title={() => b} />`, `<u>{() => b}</u>` and `<u ref={…}>` throw in JS; on main the pasted default returned a value there) (`(() => b)()`, `[1].map(() => b)`, `{ get v() { return b } }.v`, `({ set v(x) { b } }).v = 1`, `+{ valueOf: () => b }`, `` `${{ toString: () => b }}` ``, `[...{ *[Symbol.iterator]() { yield b } }]`): those keep the pattern. A default that runs another prop (anything but storing it) keeps the pattern when that prop's default reads, inside a deferred function and transitively through other props, a binding still uninitialized for it (`{ f = () => b, a = f() }, b`, `{ f = () => b, g = f, a = g() }, b`).** This is an allow-list on purpose: a list of the nodes that run a function (calls, `new`, tags) missed getters, setters, coercion, iteration and other defaults, and each miss returned a value where JS throws. Accepted imprecision: a function that runs later but is not stored as a value (`{ a = computed(() => b) }, b`, a DOM `onClick` handler, a component child, `typeof f`, `delete o.v`, `f(1)` where `f`'s parameter default reads the later name, a class method) is read once, with the warning; a later rule that keeps one live is a precision gain. Both backends carry `asValue` (set per default, kept only through `VALUE_PATH` node types) and a per-prop `late` list. Locked by the TDZ, deferred and kept-without-throwing shapes of `plain-props-kept.test.ts` (executed, both backends), and for JSX by `runtime-dom/src/tests/compiled-plain-props-tdz.test.ts` (the real pre-pass, JSX transform and mount, both backends); the rest by the nested shapes of `plain-props-kept.test.ts` (executed, both backends), the nested-component binders of `livenessInputs` and the two nested-component containers of `plain-scope-oracle.test.ts`.
  - (Fixed in the same change) a `const s = signal()` declared in a `namespace` / `module` body stayed registered after it in the JS walk (TS module blocks were not a scope in `scopeBindingNames`), so a later module-level `{s}` was auto-called. Both walks now scope module blocks; `container-walk-parity.test.ts` checks the registration ends with every block-like container on both backends.

---

### A template mount hole without extent, hydrate counterpart and sweep

A template's skeleton is adoptable only while it fully describes the DOM it claims. For a trailing mount hole the compiler bakes `data-pyreon-hole` (`TPL_HOLE_ATTR`) on the element, which `_tpl` strips at parse time.
  - `matchDomAgainstTemplate` matches the template's own `k` children, then skips the hole range; `k` is read off the template (`el.children.length`), so no count crosses the compiler/runtime boundary.
  - The bind hydrates the range instead of mounting into it (`_mountChild` in hydrate mode), and sweeps whatever it did not claim.
  - The hole must be declared, never inferred: spread `innerHTML` also fills empty elements and does not hydrate. A verifier relaxation alone duplicates content. (`_setChild` now hydrates its own element: the next entry.)
  - The parent's closing tag supplies the extent, so SSR emits no extra markers. Anything static after a component is not absorbed.
  - Reference: `compiler/src/jsx.ts:TPL_HOLE_ATTR` + `processChildren` (both backends), `runtime-dom/src/template.ts`, `hydration-plan.ts:matchDomAgainstTemplate`. Locked by `runtime-dom/src/tests/hydrate-template-hole-limit.test.tsx` + `mount-hole-adoption.browser.test.tsx`. Bisect per backend: `transformJSX` prefers the native binary, so reverting only the JS side passes.

---

### [FIXED, 2026-11] Hydration that removes or positions server content it did not record (#4599).

An element the template leaves empty and `_setChild` fills holds the server's marker-less rendering of a structural value; the verifier used to refuse it, so the whole template was re-created. Adopting it has one rule: **hydration removes only what it recorded as server content, and claims by element identity, never by position.** A spread runs in the same bind BEFORE `_setChild` and can write content (a `ref` did too, until #4764 moved every ref to the template's ref tail, after the claims): earlier designs that claimed by position deleted the ref's node or crashed, and a sweep of nodes nobody recorded (plan-replayed `<For>` rows, sole `_mountSlot`) deleted client nodes. The fix records the ELEMENT (the #4385 park mark, never on a plain text cell), hides its server nodes in a fragment before user code runs (`_userCodeHook`), puts them back only into an element user code left empty, and otherwise mounts fresh after that code's nodes; a bind that throws gets every fragment back and loses nothing. Two corollaries a review found: (1) a fast path that skips the verify (`<For>` plan replay) must test the SAME predicate the verify marks by, or it lets an unmarked region through (an element-count check missed text plus range markers); (2) adopted content in an element that leaves with its template must not be REMOVED by its cleanup, because `hydrateComponent` stops the scope when a later bind line throws and a hydration cleanup removes what it adopted; suppress the removal (`_detachAsUnit` + `detachNode`), never undo it (removing then re-inserting disconnects and reconnects custom elements and reloads iframes on every unmount); (3) dev and production must make the same DOM decisions: a dev-only branch must not consume state the production path leaves. Reference: `runtime-dom/src/regions.ts`, `parked-text.ts`, `hydrate.ts:claimRegion`, `hydration-plan.ts:matchDomAgainstTemplate` (region branch), `replayAdoptPlan` (`emptySpots`). Locked by `runtime-dom/src/tests/setchild-empty-element-adoption.test.tsx` (every shape × ref × full verify, plan replay and `h()`) and its `.browser` twin.

---

### Container pointer/keyboard handlers that ignore interactive descendants

In `@pyreon/flow` (`flow-component.tsx`):
  - A node's drag `pointerdown` must bail when `target.closest('.pyreon-flow-node-toolbar, .nodrag, button, input, textarea, select, a')` matches, or `setPointerCapture` swallows the control's click (React Flow's `.nodrag` convention).
  - The pan `handlePointerDown` must also bail on the framework chrome (`.pyreon-flow-controls, .pyreon-flow-minimap, .pyreon-flow-panel`), or the zoom and fit-view buttons do nothing.
  - A container `keydown` that owns shortcuts (Delete, Cmd-A/C/V/Z) must return early when `e.target` is `INPUT`/`TEXTAREA`/`SELECT`/`isContentEditable`, for every branch.
  - A synthetic `el.click()` bypasses pointer capture and passes; only a real coordinate click reproduces the bug. Locked by `e2e/app-showcase-flow.spec.ts` + `flow/src/tests/edge-render.browser.test.tsx`.

---

### `<label onClick={toggle}>` around a hidden `<input onChange={toggle}>`

The label forwards its click to the input, and that click bubbles back, so `onChange` fires two or three times per click. Fix: `onClick={(e) => { e.preventDefault(); toggle() }}` on the label; the input stays in sync through its reactive `checked` binding. happy-dom forwards even past `preventDefault`, so put exact-count assertions under `describe.runIf(isBrowser)` (gate on `__vitest_browser__`). Reference: `@pyreon/ui-primitives` `CheckboxBase`/`RadioGroupBase`; locked by `ui/primitives/src/toggle-primitives-interaction.browser.test.tsx`.

---

### A `width/height: 100%` SVG overlay inside a 0×0 containing block

A zero-area SVG viewport paints nothing, even though its paths exist and `getTotalLength()` is positive. Give the containing block a definite size (`.pyreon-flow-viewport { width: 100%; height: 100% }`, `overflow: visible`). A full-size transformed viewport then needs `pointer-events: none`, re-enabled on nodes (`auto`) and edge paths (`stroke`). Assert a rendered box (`getBoundingClientRect().width > 0`), not a path count. Measure content-sized nodes (`ResizeObserver` via `measureRef`) and prefer `node.width ?? measured ?? 150` for edge geometry. Reference: `flow/src/components/flow-component.tsx`; locked by `e2e/app-showcase-flow.spec.ts` + `flow/src/tests/edge-render.browser.test.tsx`.

---

### Attribute bake escaping diverging from text bake escaping

Both must encode line terminators (`\n`, `\r`, U+2028/9) as `&#N;`, preserve well-formed entities, and use the cooked template-literal value. `escapeHtmlAttr` (JSX string, entity-aware `&`) and `escapeLiteralAttr` (JS string, unconditional `&`) mirror `escapeLiteralText`. Without this a multi-line attribute breaks the build (`Unterminated string`) and `title="a&quot;b"` double-escapes. When a seam has two consumers of one contract, fix both. Locked by `compiler/src/tests/template-escape-audit.test.ts` + `runtime-dom/src/tests/template-escape-audit.test.tsx`.

---

### A plain attribute after a spread on a templated element

`<a {...p} rel="noopener">` means the later key wins, but the template baked the static value and then applied the spread over it. `hasBailAttr` bails such elements to `h()`. A plain attribute before the spread keeps the template (the spread legitimately wins).

---

### Entity-escaping raw-text elements (`<script>`/`<style>`)

Their content is not parsed for entities, so escaping corrupts CSS/JS. The compiler bails raw-text elements with content to `h()` in both `_tpl` and `_ssr` emitters (`RAW_TEXT_ELEMENTS`; `<iframe>` is excluded because its fallback never renders). `runtime-server` picks the escape by the NAMESPACE the parser will be in. **HTML**: script rewrites the first letter of `<script` and of every raw-text/RCDATA end tag (`</script`, `</style`, `</title`, `</textarea`, `</noscript`, `</noembed`, `</noframes`, `</iframe`, `</xmp`) as a `\uXXXX` escape — a script nested in `<noscript>`/`<textarea>`/`<title>`/… sits in the ANCESTOR's raw text, which the ancestor's end tag closes; style escapes every tag-opening `<` as the CSS escape `\3c `. **Foreign content** (`<svg>`/`<math>`): raw text is not raw there — it is tokenized as markup (`<img onerror>` is a breakout tag; `<!--` opens a comment that a later sink's `-->` closes) and entities decode — so both use `escapeHtml`, which round-trips exactly. The namespace is tracked (`_nsAls`, `nsCode`/`stepNs`): `<svg>` enters SVG (stays MathML inside `<math>`), `<math>` enters MathML, `<foreignObject>` returns to HTML only from SVG (a MathML `foreignobject` is not an integration point); tags compare ASCII-case-insensitively (`h('SVG')` is an `<svg>`); every uncertain case (other integration points, breakout tags) resolves toward foreign, which can only over-escape. The compiled `_ssr` path bakes those tags into statics, so every CHILD hole under them carries the baked path (`_escSole(x, "sf")`; `_esc`, `_escSole`, `_ssrNode`, both backends) and the runtime folds it onto its own namespace. Residual: an element compiled to `_ssr` OUTSIDE child position (a JSX prop value or a `const`) renders where it is EVALUATED, not where the component places it, so a `<script>`/`<style>` VNode in its hole that the component places inside `<svg>` keeps the HTML escape. Lock: `runtime-server/src/tests/escaping-matrix.test.ts` (contexts × h/JS/Rust × string/stream × payloads, parse5 oracle). A void element written with children (`<br>x</br>`) also bails. happy-dom decodes entities inside `<style>`, so rely on the compiler emit spec and `runtime-dom/src/tests/raw-text-template.browser.test.tsx`.

---

### A scope pass that recognises only some binding forms

Signal auto-call must not rewrite a name shadowed by any binding: `catch (x)`, `for (const x of …)`, nested/default/rest destructuring, block-scoped `let`, function or class declarations. `collectFunctionBindings` (both backends) walks params and every declaration at any block depth; the over-approximation can only skip an auto-call, never mis-call. Enumerate the language's binding grammar, not the shapes you have seen.

---

### SSR fast-path attribute seams diverging from `renderProp`

In `ssrSerializeAttr` (both backends):
  - Skip every event-handler spelling in `SSR_EVENT_HANDLER_ATTRS` (mirrored from the runtime, identity-locked like `SSR_URL_ATTRS`), including lowercase `onclick`; otherwise the handler is invoked during server render.
  - A boolean `aria-*` literal follows the runtime string rule (`aria-hidden={false}` → `aria-hidden="false"`).
  - `ssrProvablyString` may prove a string only from the value's own syntax (literal, template, concat with a literal side) or a global the module provably does not rebind, never from a method name like `x.join()`.
  - Locked by `compiler/src/tests/ssr-fast-path-attr-parity.test.ts`, `runtime-dom/src/tests/ssr-template-differential.test.tsx` and the SSR render fuzz grammar.

---

### Plain Mode total tracking hoisting reads it does not own

The prologue (`void (a());`) may hoist a read only at the effect's own function depth and only for a name not declared inside the effect (`hoistable(frame, name)`). Reads inside nested callbacks (`setTimeout`, cleanups) are never hoisted, matching classic code. A hoisted member path is optionally chained (`s()?.items?.[0]?.id`) because it runs before the author's guards. Change the JS oracle (`compiler/src/plain.ts:recordRead`/`recordPath`) and the Rust mirror (`native/src/plain.rs`) together; `plain-native-equivalence.test.ts` locks byte equality.

---

### A classification probe that invokes an accessor and then re-renders the original children

SSR calls a function child exactly once. Resolve children once into a list, classify the resolved values, and render those. Reference: `runtime-server/src/index.ts:rawTextChildren`/`rawTextContent`.

---

### `className`/`htmlFor`

Use `class` and `for` — standard HTML attributes.

---

### `onChange` on inputs

Use `onInput` for keypress-by-keypress updates (native DOM events).

---

### A conditional that rebuilds where you expected it to be kept

A compiled `{T ? A : B}`, `{T && A}` or `{() => (T ? A : B)}` child keeps its branch while the truthiness holds ONLY when the compiler lowers it to `_cond`, which it does only when building each branch makes no read the compiler can see. Still rebuilt on every re-run of anything the expression reads: a conditional the compiler cannot prove reads nothing reactive while its branch is built (in a position evaluated then — an attribute or child the compiler leaves bare, `key` / `ref` / `on*`, a static component prop — any member access such as `store.label` or `row.id`, a call, `new`, a tagged template, an optional chain, a spread, or a member tag `<ui.Panel/>`), an `async` arrow child, `||` and `??` arms, nested ternaries, branches that are a call or an identifier, conditionals inside SVG/MathML content, and accessors written by hand with `h()`: the compiled `{() => (T ? A : B)}` keeps its branch, while the same accessor passed through `h()` (`h('div', null, () => c() ? h(A) : h(B))`) is a plain reactive child and rebuilds on every re-run. `<Show>` / `<Switch>` are unchanged: on a same-truthiness re-run `<Show>` keeps one or several compiled-template children and rebuilds a component child, an `h()` child (a self-closing `<input />`) and several children that include one; `<Switch>` rebuilds its picked branch, a templated one included. Read the signal inside the handler instead (`onClick={() => handle(x())}`), keep a JSX prop free of render-time reads, or write the branch as a compiled template. **What lowers:** a branch lowers when everything evaluated while it is built is a literal, a plain identifier (a local, a parameter, an import), a function / array / object literal of those, or JSX that passes the same test. Signal calls in props and children (`label={row.label()}`, `{count()}`) are wrapped by the compiler and are fine. **What does not:** an eager member read such as `id={row.id}` or `title={store.label}`, a call or `new` in `key` / `ref` / `on*`, or a member tag such as `<ui.Panel/>` keeps today's `_mountSlot` behaviour (the branch is rebuilt on every re-run). The compiler refuses every SYNTACTIC read in those positions; a read hidden behind coercion of a user object is not detected: an operator, a template literal or a text child converting an object whose `toString` / `valueOf` / `Symbol.toPrimitive` reads a signal (`title={'$' + p}`, `{`$&#123;p&#125;`}`) is evaluated once, so the kept branch does not update where `_mountSlot` re-ran. Workaround: make the read a call (`{String(p)}` is a call, so the branch is not lowered) or read a signal.

---

### Wrapping signal reads in String()

`{String(count())}` is unnecessary; `{count()}` works in JSX text and numbers auto-coerce.

---

### Function accessors for dimension props

Rocketstyle dimension props (`state`, `size`, `variant`) take string values. Write `state={expr}` and let the compiler wrap it with `_rp()`, not `state={() => expr}`.

---

### Treating a `<For>`/render-callback param as reactive props (compiler-internal)

A JSX-child render callback (`<For each={rows}>{(row) => <td>{row.id}</td>}</For>`, also `<Index>`, `<Show>`, `<Switch>`) receives a per-row item, not props. `maybeRegisterComponentProps` must skip it, or every `row.id` read becomes a per-row `renderEffect` instead of a one-time static write. Skip condition: parent is a `JSXExpressionContainer` whose grandparent is a `JSXElement`/`JSXFragment`. Do not skip attribute-value functions (`component={(p) => …}`), which can be real components. Rust mirror: `Ctx.in_jsx_child_callback`. Locked by `compiler/src/tests/static-text-baking.test.ts` (`<For> render-callback item params`).

---

### An `id` beside a form `register()` spread

`<input id="email" {...form.register('email')} />`. `register()` (from `@pyreon/form`) returns its own `id`, which `labelProps()` and focus-on-error use, so in either order something misses the field (spread last: your `<label for>`; `id` last: `labelProps().for` and `focusFirstError`). The error's `aria-describedby` names the error element and is unaffected. No runtime warning is possible on a spread. Drop the `id` and label with `<label {...form.labelProps('email')}>`. Lint: `pyreon/no-id-with-register-spread`.

**Detected by:** `register-spread-with-id` — surfaced by `@pyreon/lint` / `pyreon doctor` / MCP `validate`.

---

### Boolean ARIA-state attributes

Emit ARIA state as the strings `'true'`/`'false'` (or `'mixed'`), never booleans: `aria-checked={checked() ? 'true' : 'false'}`; for optional state use `x ? 'true' : undefined`.
  - Runtime safety nets exist: `setStaticProp` (`runtime-dom/src/props.ts`, SSR-mirrored) coerces a boolean `aria-*` to `"true"`/`"false"` before the generic boolean-presence branch, and the compiled template path routes dynamic attributes through `_setAttr` (= `applyAttrProp`), which removes the attribute for `null`/`undefined`. Do not lean on the nets in source.
  - All `@pyreon/ui-primitives` aria-state emissions are strings. Keep new helpers that way.
  - Assert the value and absence (`getAttribute('aria-checked') === 'true'`), never `hasAttribute`, which passes for `""`. Locked by `ui/primitives/src/aria-state.browser.test.tsx`. See `.agents/rules/code-style.md` "Render-function primitives provide ARIA helpers".

---

### Passing a signal method by reference: `ref={el.set}`, `onInput={value.set}`, `promise.then(count.set)`.

Signal methods live on a shared prototype and read `this`, so a detached reference has no signal (own bound methods per signal were declined for memory). **Inside JSX the compiler binds it** (#4356): wherever the auto-call pass reaches a known signal (any function depth, every element path, client and SSR) that is the object of an uncalled `set`/`update`/`peek`/`trigger`/`subscribe`/`direct`/`debug`/`dispose` member, including `sig?.set`, `(sig.set as T)` and `(sig).set`, it emits `sig.set.bind(sig)`. The edit is recorded over the whole member and the shared suffix helper (`signalEditSuffix` / `signal_edit_suffix`) turns it into `.bind(sig)` where a read gets `()`. A selector's `subscribe` is an own closure and stays as written. Not provable, so not bound: a method reached through props or an object (`ref={props.sig.set}`) and anything outside JSX (`promise.then(sig.set)`). Calling one of those detached throws `[Pyreon] signal.set() was called without its signal` in dev. Pass an arrow: `(v) => sig.set(v)`. Earlier history: the auto-call once emitted `el().set` (the value's field), then left the member detached with a `signal-method-reference` warning; that warning is gone because every form it reported is now compiled correctly. Locks: `compiler/src/tests/signal-method-bind.test.ts` (parsed-output oracle: no uncalled, unbound method member on a known signal, every shape × client/SSR × backend), the `rnd6` method-reference arm of `fuzz-equivalence.test.ts`, `runtime-dom/src/tests/compiled-signal-method-ref.test.tsx` (mounted, both backends), `runtime-server/src/tests/signal-method-ref-ssr.test.ts`.

---
