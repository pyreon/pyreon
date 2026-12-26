---
title: "Architecture Mistakes"
description: "Common architecture mistakes in Pyreon and how to fix them."
---

> **Generated** from `.agents/rules/anti-patterns.md` (the same source as MCP `get_anti_patterns`). Each entry is a real mistake + its fix; where a detector code is listed, the linter / `pyreon doctor` / MCP `validate` catches it automatically.

### Styling an Element's layout with theme flex overrides instead of Element props

Theme `display:'flex'`/`flexDirection`/`alignItems` on a rocketstyle(Element) component fights the flex CSS Element's wrapper already emits and cannot reach the button/fieldset/legend inner fix layer, so UIs stack into columns. An attrs `css` string is worse: a per-instance `css` prop replaces it wholesale. The contract (also in `.agents/rules/code-style.md` and the elements manifest):
  - Simple elements (no slots) read `contentDirection` (`'inline'`/`'rows'`) and `contentAlignX`/`contentAlignY`. The bare `direction`/`alignX`/`alignY` trio is the slot axis of compound elements.
  - Alignment is axis-fixed: X is always horizontal, Y always vertical, `block` = stretch.
  - `gap` is a prop, wired on the simple path and the inner fix layer.
  - Use `block: true` for full-width elements and app roots; Element defaults to shrink-wrapping `inline-flex`.
  - Theme layout is correct only for `flexWrap` (no prop), CSS grid components, and `display:'block'` for text ellipsis.

  Locked by `elements/src/__tests__/element-gap.test.tsx`.

---

### A coordinate transform centralized in only one direction

`@pyreon/charts` `rtl` mirrors chart→pixels and pointer→chart, but DOM overlays also need chart→screen. Without a named function for it, overlays wrote chart-space x straight into `style.left` (the tooltip appeared mirrored), and the SVG export (captured before the mirror) disagreed with the PNG export. Make every direction of a coordinate transform a named function in one module, and grep `style.left`/`style.transform` for outbound sites. A box mirrors by its far edge (`width - x - boxWidth`), so the point and rect forms differ (`screenX`/`screenRectX`, exported from `@pyreon/charts/plot`). happy-dom has no layout, so assert placement in real Chromium. Reference: `packages/fundamentals/charts/src/engine/rtl.ts`; tests `engine/prerelease-fixes.test.tsx` + `engine/rtl.browser.test.tsx`.

---

### A bulk descriptor copy or excluded-key rest-destructure on a per-element path

`Object.getOwnPropertyDescriptors(props)` (one descriptor object per key plus the container) followed by `const { children, ...rest } = props` measured ~390 ns per `jsx()` call on Node 26, and was 57% of a zero SSR request rendering a 100-row list. Where a value copy is exact for the common shape, scan `Object.getOwnPropertyNames` with one `Object.getOwnPropertyDescriptor` per key, copy in the same pass, and hand any shape you cannot prove (getter, setter, non-enumerable, symbol key, own `__proto__`) to the general descriptor copy. Reference: `packages/core/core/src/jsx-runtime.ts` (`jsx` / `jsxSlow`) and `_wrapSpread`'s `hasOwnGetter` in `props.ts`; equivalence tests in `core/src/tests/jsx-runtime.test.ts`.

---

### Breaking a package cycle with a registration seam

Ui-core owns the `PyreonTheme` type and a slot (`theme-engine.ts`: `setThemeEngine`/`getThemeEngine`); `@pyreon/unistyle` registers its engine at module load. Same shape as `setStyleExtraction`/`setSnapshotCapture`/`_setDefaultChromeLayout`. Rules for any such seam:
  - Put the type and slot in the package that must not depend upward; register from the package that already depends downward.
  - Read the seam lazily at use sites, never at setup. The root `<PyreonUI>` sets up before children that import unistyle have loaded. A vitest `setupFiles: import '@pyreon/unistyle'` hides ordering bugs; only a real boot catches them.
  - Declare the registering entry in `sideEffects` (`["./src/index.ts","./lib/index.js"]`), or tree-shaking drops the registration. Dev keeps the import and only a production build drops it, so nothing fails before the app is deployed: `import '@pyreon/runtime-dom/sanitizer'` and `import '@pyreon/code/languages-all'` did nothing in every build until `sideEffects` listed them. `check-distribution` reads every import without a name in our sources, docs and messages; `vite-plugin/src/tests/side-effect-imports.test.ts` builds and runs both.
  - The reader degrades instead of throwing when nothing registered: `getThemeEngine()` returns `FALLBACK_ENGINE` (identity enrich, no CSS vars/CPSE) and dev-warns once. A rocketstyle-only app never loads unistyle. Tests asserting real unistyle theming must `import '@pyreon/unistyle'` explicitly.

  Reference: `packages/ui-system/ui-core/src/theme-engine.ts`, `ui-core/src/tests/theme-engine.test.ts`.

---

### Handling browser Back/Forward with a bare state sync instead of the navigation pipeline

A popstate/hashchange handler that only sets `currentPath` skips loaders (loader data for the left route is pruned, so the `useLoaderData()` accessor reads `undefined`), guards, blockers, middleware, `afterEach` (route announcements), scroll and `meta.title`. `@pyreon/router` runs browser traversals through `navigate()` with replace-commit semantics:
  - A traversal cancelled by a guard or blocker restores URL and position via `history.go(-delta)` using the per-entry `history.state.__pyreonIdx` stamp (`replaceState` for unstamped entries). A superseded traversal restores nothing.
  - Only the owning router (`_navOwner`, the newest live instance) writes the URL back.
  - Browser traversals run the ScrollManager only when `scrollBehavior` is configured; otherwise native scroll restoration applies.
  - A browser-initiated commit never writes the URL; the browser owns it.
  - The echo guard compares against `_pendingBrowserTarget ?? currentPath.peek()`, not the last committed path, so a second Back arriving mid-flight is not dropped as an echo.

---

### `history.replaceState(null, …)` from code that does not own the entry

A replace rewrites the URL of the CURRENT entry, and its state belongs to whoever created it — `@pyreon/router` stamps `{ __pyreonIdx }` on every entry it owns (the stamp its cancelled-traversal restore needs), other libraries keep their own. Passing `null` erases it. url-state did this on every write of a cell without a router, and zero-content's `<Toc>` did it on every smooth-scroll click (#4388). A URL-only replace passes `history.state`; only a `pushState` starts a new entry with fresh state. Reference: `pageHost` in `packages/fundamentals/url-state/src/store.ts`; tests `url-state/src/tests/history-state-preserved.test.ts`, `zero-content/src/tests/_pr-i-widgets.test.tsx`.
  - `push()`/`replace()` resolve with `NavigationResult` (`'committed' | 'cancelled' | 'superseded'`).

  Any handler mirroring external state (history, storage events, reconnects) into app state must run the app's full transition pipeline. Tests: `packages/core/router/src/tests/popstate-pipeline.test.ts` (incl. "rapid double-Back").

---

### A loop cap that counts only the hops it sees returned

`@pyreon/router` caps a redirect chain at 10, but a `push()` from a guard started a NEW navigation at depth 0, so guards that push each other (or a guard that pushes its own route) looped forever in microtasks: on the server one request pegged a core and starved every timer (#5112), and in the browser the tab locked. On the SERVER the chain is now the navigation in flight: a navigation started while its steps run (`_stepGen === _navGen`: route `redirect`, middleware, guard, loader, commit with `afterEach`) inherits its depth + 1; `_approveInitial` waits for the chain a guard started (nothing runs detached after the answer) and fails the request at the cap. The CLIENT does not inherit: a timing-based client cap (a macrotask window) cancelled legitimate app code with a false "redirect loop" (an `afterEach` that normalises the URL with `replace()` during a run of awaited pushes; a run of `replace()` calls separated by microtasks), and real loops escaped it anyway (blockers, View Transitions, timer-awaiting guards). On the client only returned redirects are capped; guards that `push()` each other still loop there (#5146). `coldStart` is decided by the explicit hop count, not the inherited depth. A loop cap that infers causality from timing is wrong in both directions: count only hops you can attribute. Tests: `router/src/tests/guard-push-loop.test.tsx`, `guard-push-loop-ssr.test.ts`, `server/src/tests/guard-push-loop-render.test.ts`.

---

### A counter signal bumped as a re-render trigger

`router.loading()` is a navigation COUNTER. RouterView bumped it (+1, never −1) to re-render after a lazy route chunk loaded, and a throw from a step `navigate()` did not wrap (route `redirect` function, blocker, middleware, commit) skipped its decrement: either way `loading()`/`useTransition()` stayed true for the page's life (#5104, #5109; HMR had the same bug before). Rule: a counter has ONE increment and ONE `finally` decrement per operation; a re-render goes through its own tick (`_viewTick`). Tests: `router/src/tests/loading-balance.test.tsx`.

---

### Opening a gate outside the batch that moves what it guards

The router's initial gate (RouterView renders nothing while it is set) was cleared before the commit moved the path, so for one render every reader saw "gate open, path still on the refused route" and the guarded layout's component ran (#5108). The gate, the initial error, the tab stacks, the not-found state and the path change in ONE `batch` in `commitNavigation`. While the gate is set, `currentRoute()` carries the URL but no `matched`/`meta`, and the gate is armed at `createRouter` for a route with steps to run. Test: `router/src/tests/initial-gate-commit.test.tsx` (the guarded component never runs; no `currentRoute()` value ever carries the refused chain).

---

### Letting page data open the initial gate before the browser's guards decide

A flag in the loader-data blob ("the server approved this route") that opens the gate at hydration so the first render adopts the server's DOM. It runs the guarded route's components (setup, effects, `onMount` and their fetches) before the browser's guards decide, and tears them down only after a refusal; a redirect runs the refused page first; a guard that never settles leaves it live; a navigation that supersedes the initial one and is cancelled leaves a page its own guard would refuse. A prerendered, ISR- or CDN-cached page behind a client-only guard (`isServer ? true : check()`), or an edited blob, triggers it. Tried and cut for #5262. Contract: nothing in the page switches the gate off; a host adopts a guarded page by hydrating AFTER `router.preloadComponents(location)` (components loaded, initial guards decided), with the server's markup left untouched meanwhile, as zero's client and `@pyreon/server`'s `startClient` do. Test: `server/src/tests/guarded-route-hydration.cases.ts` (real Chromium, through both client entries, string and stream: adopted on approval; nothing of the route runs while a guard is pending, refuses, redirects, throws, never settles, is superseded and cancelled, or its lazy `search` fails; a blob with an approval flag changes nothing).

---

### A wrapper that spreads consumer props, then sets its own handler

`h('a', { ...rest, onClick: handleClick })` silently overwrites the consumer's `onClick`. Fixing one prop (`class`) and leaving the others is not a fix; the class is every prop the wrapper also sets. Destructure the consumer's handler and compose, user first; the internal handler bails on `e.defaultPrevented`, so a consumer `preventDefault()` suppresses navigation. A test that mocks the wrapper encodes what the author believes it does and can hide this. Reference: `packages/core/router/src/components.tsx` (`composedClick`/`composedMouseEnter`/`composedFocus`) + `tests/link-dx.test.ts`. `ref` is a member of the same class: `mergeProps(htmlProps, { ref: internalRef })` replaces the consumer's ref, so a callback ref is never called (kinetic's scroll-reveal `useIntersection(() => node)` never saw an element). Merge the consumer's ref into the internal one, read when the element attaches. Reference: `packages/ui-system/kinetic/src/utils.ts` (`consumerRef`) + `src/__tests__/consumer-ref.test.tsx`.

---

### A gate that exists but is never invoked

A `test:e2e:*` script and config protect nothing until the CI matrix runs them (`scripts/e2e-affected.ts`); unrun specs rot. Check the registry, not `package.json`. Write specs against structure (read the first sidebar group's label) rather than copy. Scope a browser suite's triggers to the code that builds the site, not every markdown page.

---

### Using `innerRef` where `ref` belongs

`@pyreon/elements` Element treats `innerRef` as first-class (`own.ref ?? own.innerRef`), because a plain `ref` could land on a wrapper layer. `@pyreon/styler`'s `styled()` renders one DOM node, forwards `ref` to it, and aliases `innerRef` → `ref` (`styler/src/styled.tsx`). Prefer `ref` on `styled()` components. A null scroll-container ref makes a `@pyreon/virtual` list render zero rows while `totalSize()` still looks right; `e2e/app-showcase-virtual.spec.ts` asserts rows actually mount.

---

### Delegated handlers inside `<Portal>` content never firing

Common bubbling events use one listener per mount container (`setupDelegation`), with per-element `__ev_<event>` expandos, and portal content lives outside that container. The runtime's Portal mount branch now calls `setupDelegation(target)` (`packages/core/runtime-dom/src/mount.ts`). Delegating an ancestor of the app root is safe: the per-dispatch `DELEGATED_ELEMENTS` set prevents double-firing. Mount-only tests cannot see this class; click in a real browser. Tests: `runtime-dom/src/tests/portal-delegation.browser.test.tsx`, `toast/src/tests/toaster.browser.test.tsx`.

---

### Positioning an overlay only from window resize/scroll listeners

Then nothing positions it when it opens, and portaled content renders wherever body flow drops it. `useOverlay` repositions on open (`repositionOnOpen`: subscribes to `active` + `isContentLoaded` inside `setupListeners()`, measures one rAF later with a re-check) and exposes `setContentPosition` for content that resizes while open. The hook auto-attaches its listeners in `onMount` (idempotent: a second `setupListeners()` returns the cached cleanup) and dev-warns if `showContent()` runs with listeners never attached. Assert coordinates in real Chromium through a real `<Portal>`; inline content lands near the trigger by flow and false-passes. Reference: `packages/ui-system/elements/src/Overlay/useOverlay.tsx`; test `Overlay-position-on-open.browser.test.tsx`.

---

### A mount accessor reading display-only signals as values

`{() => active() ? <Portal>{render(children, { alignY: alignY() })}</Portal> : null}` subscribes to `alignY`, so a viewport-edge flip remounts the whole content (double `onMount`, lost input state). A mount/conditional accessor reads only the signals that decide structure; pass display values as `_rp()`-branded accessors so they update in place. Related: listeners attached once at setup miss content that mounts lazily; rebind them when `isContentLoaded` flips. Reference: `packages/ui-system/elements/src/Overlay/{component.tsx,useOverlay.tsx}`; tests `Overlay-content-reactive-align`, `Overlay-hover-content` (browser).

---

### Passing `layout` to `createApp` / `startClient` with fs-router

Fs-router already emits `_layout.tsx` as a parent route, so an explicit `layout` mounts it twice (and SSR/CSR disagree). `createApp` ignores a `layout` that is also a top-level route component and dev-warns (`hasLayoutInRoutes` in `packages/zero/zero/src/app.ts`). Do not pass `layout` with fs-router.

---

### Skipping `makeReactiveProps` outside the CSR mount path

The compiler emits `<Comp prop={sig()}>` as `h(Comp, { prop: _rp(() => sig()) })`; without `makeReactiveProps` a component reads the raw `_rp` function (e.g. `href="() => props.path"`). SSR (`mergeChildrenIntoProps`) and `hydrate.ts` call it before `runWithHooks`, like `mount.ts`. When a component merges a user `class` with its own, combine them with `cx([userClass, internalClass])` in one accessor rather than overriding.

---

### Reading sibling computeds that share an upstream in one accessor

When upstream notifies, the accessor can run before B recomputes and see `(A_new, B_old)`. Collapse A and B into one computed returning the pair, with `equals` comparing both fields. Reference: `RouterView`'s `depthEntry: { rec, comp, errored }` in `packages/core/router/src/components.tsx`.

---

### Effects that read context across re-runs capture and restore the owner

Client context is owner-based. A component's `EffectScope` becomes a context owner on its FIRST `provide()` (`_claimContextOwner`, lazily — a non-providing component is not in the chain and its children link straight to the nearest provider); `provide()` writes onto `scope._contexts`, `useContext()` walks `scope._parent`, and context dies with the scope; there is no client context stack. `_bind` / `renderEffect` / `effect` capture the active owner at setup via the `setSnapshotCapture` hook (`getContextOwner` / `runWithContextOwner`, registered by `@pyreon/core`) and restore it on every re-run after the first. Deferred boundaries (`<Show>`/`<For>`) capture and restore the owner the same way. SSR keeps a request-scoped stack (`pushContext`/`popContext`); the `*-compat` layers keep their own. Reference: `packages/core/core/src/context.ts`, `packages/core/reactivity/src/effect.ts`, `packages/core/reactivity/src/scope.ts`.

---

### Name-keyed compiler registries outliving their scope — prop-derived aliases, `props` names, signal vars (#3815)

The reactive-props inliner kept `const label = props.label` in a module-wide map keyed by NAME, so a sibling's own `const label = 'x'`, an import, or a module const spelled `label` was rewritten to `props.label` — `ReferenceError: props is not defined` at mount, no warning (the native backend had NO enclosing-scope shadowing; JS only treated a sibling's local redeclaration as one, and an unrelated module-level `const label` declared AFTER the component even shadowed the component's OWN alias). `signalVars` leaked the same way (a function-local `signal()` made a same-named import auto-call: `x is not a function`) and so did `propsNames` (a sibling's `v` param made `v.x` read as props). **One rule at one layer: the single lexical walk keeps these registries as push/undo frames** — each registration records what it displaced (`propDerivedLog` / Rust `ScopeLog`), every scope boundary (function params, block declarations, catch param, for-head, switch) first HIDES same-named aliases and un-registers on exit, so visibility is the lexical environment itself in BOTH backends byte-identically; module-level registrations (no frame) persist. The old per-span `shadowed` set in `resolveIdentifiersInText` now applies only to scopes INSIDE the rewritten span (counting enclosing scopes there was the post-component-module-const bug). **Rules: (a) a name-keyed set filled during a lexical walk must be popped at scope exit, never grown for the whole module; (b) cache per BINDING (init span), not per name; (c) a differential fuzz grammar needs a SIBLING function re-using the generated names — a single-component grammar can never see a leak.** Still name-keyed and harmless-by-construction (mount polymorphically / deopt only): `elementVars`, `jsxFnVars`. Locks: `compiler/src/tests/prop-alias-lexical-scope.test.ts` (88 specs, every case JS + native + byte-equality) + `runtime-dom/src/tests/prop-alias-lexical-scope.test.tsx` (mounted) + the sibling-function fuzz arm; bisect-verified per backend (JS reverted → the JS specs fail; Rust reverted → the native specs, the mounted spec (`props is not defined`) and the fuzz fail). Reference: `compiler/src/jsx.ts:enterPropDerivedScope` + `native/src/lib.rs:walk_block_stmts`/`pd_hide`.

---

### Circular prop-derived const chains

`const a = b + props.x; const b = a + 1` makes the compiler emit a `circular-prop-derived` warning and leave the cyclic identifier as a static reference, so that part is not reactive. Make every const read `props.*` or a non-cyclic predecessor.

---

### Inlining a prop-derived `const` that holds JSX (#4300).

Inlining splices the initializer's ORIGINAL source into each use site, so JSX inside it is never lowered: `const imgEl = <img alt={props.alt} />` used as `{imgEl}` became `_mountSlot((<img alt={props.alt} />), …)`, a plain `h()` reading `props.alt` once, while the const's own emit is the live `alt={() => props.alt}`; inside an accessor (a component prop) the copy was re-created per read, so a component in it lost its state on every prop change. The "inlining keeps it reactive" premise (the Round-15 characterization) was false: the element's own bindings carry the reactivity. The backends also disagreed: JS skipped JSX initializers only under SSR, with a deep walk; native with a shallow one (`<b/>`, `[<b/>]`, `.map`), so `props.f ? <b/> : <i/>` / `props.f && <b/>` / `() => <b/>` diverged under SSR, and the client emit of the issue shape diverged until the native gates became full walks. No corpus case or fuzz initializer held JSX. **Rule: an initializer with JSX anywhere (function bodies included) is never inlined, on any path** (`containsJsx` in jsx.ts, `contains_jsx_in_expr` in lib.rs, both full walks). A branch chosen by a prop is then picked at setup; write the choice at the use site (`{() => (props.f ? <b/> : <i/>)}`, `<Show>`) or make the const a function. Locks: `compiler/src/tests/prop-derived-jsx-init.test.ts` (11 initializer forms × 11 use sites × client/SSR/ssrTemplate × backend; oracle: the initializer's marker appears exactly once in the output), the JSX entries of `PQ_INITS` in `fuzz-equivalence.test.ts`, `runtime-dom/src/tests/compiled-jsx-const-not-inlined.test.tsx` (mounted: the attribute follows the prop on the same element, a component keeps its state).

---

### Prop-derived `const` holding a stateful call re-invoked at each use site

Reactive-props inlining substitutes a prop-derived `const`'s initializer at every JSX use site. For `const m = createModel(props.catalog)`, `<A model={m}/><B model={m}/>` would create two disconnected instances: writes land in one, reads subscribe to the other, with no error. The check once looked only at the initializer's ROOT call, so `const count = props.shared ?? signal(0)` — the documented standalone `<Example>` counter, and 31 docs-site examples — was inlined and minted a fresh signal per read (the click updated one, the text read another). **Rule: an initializer is not inlined if evaluating it twice is observable, judged ANYWHERE in it** (`initMintsState` in `packages/core/compiler/src/jsx.ts`, `init_mints_state` in `native/src/lib.rs`): a stateful call (`useX`/`createX` names, identifier or member callee, via `isFactoryConventionName`, plus `STATEFUL_CALLS`: `signal`, `computed`, `effect`, `batch`, `defineStore`), a `new` other than a value constructor (`Date`, `URL`, `RegExp`, `Intl.*` — `isValueConstructor`), a class expression, a write (`=`, `++`, `delete`), `await`/`yield`. A nested function counts only where evaluation can invoke it (call/`new` callee or argument, through parens and TS layers); a function that is only created (the initializer itself, an object method, a `??` operand) runs nothing. An unrecognised call stays inlined (staleness is not traded for state bugs in the other direction). Locks: `compiler/src/tests/prop-derived-stateful-init.test.ts` (shape × use site × client/SSR, AST-classified, native byte-equal), `runtime-dom/src/tests/compiled-prop-derived-stateful.test.tsx` (both backends, mounted), `runtime-dom/src/tests/compiled-prop-derived.browser.test.tsx` (Chromium), the `rnd5`/`PQ_INITS` arm of `fuzz-equivalence.test.ts`.

---

### Inlining that is not hygienic

Splicing an initializer's text at a use site re-resolves every name in it there, so `const lbl = props.label + tag` inlined under `items.map((tag) => …)` (or a handler parameter, a local in a handler body, a nested `(props) =>`) read the inner binding — wrong value, no error, on the template path since inlining existed. **Rule: an alias is not inlined where a name its inlined text mentions (initializer identifiers plus those of the aliases it references, `aliasFreeNames` per init span) is re-bound between declaration and use**: hidden for the scope by the same frame that hides a same-named binding (`enterPropDerivedScope` / `pd_hide`), and dropped inside a sliced span that binds the name (`propDerivedEdits` / `prop_derived_edits` / `resolve_var_to_string`). The use keeps the captured value — never another binding's. Locks: the hygiene block of `prop-derived-stateful-init.test.ts`, the mounted hygiene spec, the `tag`-rebinding sites of the `rnd5` fuzz arm.

---

### Prop-derived const inlining had four position-specific holes (fixed 2026-10)

`const h = foo(props.n)` is inlined at each use site (`(foo(props.n)).c()`) so every binding re-reads the props getter. (1) The `_bindText`/`_bindDirect` member-receiver and callee fast paths evaluate `ref`/`receiver` ONCE at bind time, so an inlined prop-derived root froze the setup value on both backends (native also passed the bare `h`); such a root now takes the general path (a function-expression initializer, `const f = () => props.x`, stays on the fast path — it is live when called). (2) Native's `accesses_props` gate enumerated a subset of expression kinds (no `new`, tagged template, TS wrappers, `await`, update, nested JSX), leaving the stale bare name where JS inlined; its REGISTRATION gates `reads_from_props` / `references_prop_derived` did the same (no `new`, `await`, tagged template, sequence, spread argument, object key, class body), so ``const d = tag`${props.x}` `` was inlined by JS and captured by native — now `Visit` walks matching the JS child walk. (3) The signal auto-call pass rebuilt text from the ORIGINAL source over text the inliner had lengthened: a slot mixing a bare signal and a prop-derived const emitted `s() ? h : 1}</div> } …` (JS) or panicked past the end of the file (Rust); it now addresses the resolved text through the inliner's length shifts. **Rule: two passes editing one expression must share a coordinate system (one splice over source positions, or an explicit offset map) — never let the second re-read source the first already rewrote; and a gate that enumerates node kinds must match the collector it gates.** Locked by `prop-derived-position-grammar.test.ts`, `runtime-dom/src/tests/prop-derived-receiver-reactive.test.tsx` (mount, flip prop, read DOM) and the `ph` grammar in `fuzz-equivalence.test.ts`. Residual: a JSX element spread into a DOM element (`<div {...(<b title={h.c()}/>)}/>`) still differs between backends (nonsensical input).

---

### Substituting text for a name at a STATEMENT START changes how the previous line parses (ASI), and the source was valid un-compiled

(#3987): inlining swaps a prop-derived name for `(<initializer>)`, so in a semicolon-free body a statement beginning with that name now begins with `(`, and ASI never inserts a `;` before `(`. `start.set(x)` then `loadItems()` became `start.set(x)(() => {…})()` (a runtime `is not a function`); `const seq = ++counter` then `api.fetchItems()` a parse error. The fix is positional: `resolveIdentifiersInText` / `resolve_var_to_string` prefix `;` only when the identifier is the FIRST token of an expression statement in a statement LIST, with a preceding sibling that does not already end itself (`;` or a closing block). Semicolon-style code is byte-identical, a block's first statement gets nothing, and a sole-child body (`if (c) api.x()`) is never touched: a `;` there would end the `if` with an empty statement and run the call unconditionally. Two traps for the next substitution site: a PARSE check cannot gate this (`api.a()` then `(props.client).b.c()` parses fine, as a call, and is silently wrong), so assert the separators; and any new place that writes `(` + resolved text into source must use the same helper. Locked in both backends by `inline-statement-start-asi.test.ts` (bisect-verified per backend); Rust mirror `needs_leading_semicolon`.
  - Unrecognised callees (`cx(props.a)`, `formatDate(props.d)`) are still inlined, which keeps them reactive.
  - The guard checks only a top-level call. A call nested in another expression (`props.instance ?? useContext(FlowContext)`) is still inlined. If a handler at component-body scope reads such a binding, it re-runs `useContext` outside setup and gets `null`. Declare it `let` (the inliner skips `let`/`var`), as `packages/fundamentals/flow/src/components/minimap.tsx` does. Handlers created inside a render thunk are safe because render effects restore the context owner.
  - Detection: transform the file and compare per-callee call counts between source and emit; a count that grew is an inlined initializer.

  Tests: `compiler/src/tests/prop-derived-factory-call.test.ts`, `runtime-dom/src/tests/prop-derived-factory-instance.test.tsx` (compiled through the real transform), `flow/src/tests/pointer-paint.browser.test.tsx`.

---

### Reading a never-mounted child's `props` raw ignores compiler-branded `_rp` thunks

`<Bar stack={hidden}/>` with `const hidden = props.hide` compiles to `_rp(() => props.hide)`; only mounting runs `makeReactiveProps`. `<Chart>` reads mark `vnode.props` structurally, so `thunk === true` was false and the flag was silently ignored (#3822; `let hidden` worked).
  - Fix at ONE read point: `makeReactiveProps(v.props)` inside the resolving computed (getters fire there, so signals re-resolve). Discriminate by the `REACTIVE_PROP` brand, never `typeof === 'function'` — channel accessors, `format` and `onX` are legitimate functions. Reference: `charts/src/engine/grammar.tsx:propsOf`, locked by `grammar-branded-props.test.tsx`.

---

### Iterating or cloning `props.children` without unwrapping a compiler accessor

Prop inlining can rewrite `<Comp>{children}</Comp>` (a `const` derived from a getter, e.g. after `splitProps`) as `children: () => x.children`. `mountChild` handles a function child, but a library that iterates children (`(Array.isArray(c) ? c : [c]).filter(…)` → `[]`) or calls `cloneVNode(props.children, …)` (→ `<undefined>` tags) breaks. Resolve at body entry with `resolveChildren` (`packages/ui-system/kinetic/src/utils.ts`) or `typeof c === 'function' ? c() : c`; this is safe when children are snapshotted at render. Enforced by `pyreon/no-iterate-children-without-resolve` (error; in `recommended`/`strict`/`app`/`lib`):
  - Detects `cloneVNode(EXPR, …)`, `(Array.isArray(EXPR) ? EXPR : [EXPR]).METHOD(…)` (inline or variable-bound) and `EXPR.props` where `EXPR` ends in `.children`.
  - Mitigations count per source path in the same or an ancestor function scope: a `resolveChildren(…)` call, a `typeof X === 'function' ? X() : X` ternary, or a `typeof X === 'function'` guard. An outer `resolveChildren(props.children)` does not cover an inner component's `innerProps.children`.
  - Out of scope: spreading into `h()` rest args, and `if (Array.isArray(x))`-guarded iteration. The react-compat `Children.*` and preact-compat `toChildArray` helpers unwrap function children themselves.

  Reference: `packages/tools/lint/src/rules/reactivity/no-iterate-children-without-resolve.ts`.

---

### Circular imports

Keep dependency order (reactivity → core → runtime-dom → router → server).

---

### Build before dev

Unnecessary; workspace resolution via the `"bun"` condition reads `src/`.

---

### `[key: string]: unknown` catch-all

Use `data-*`/`aria-*` template-literal index signatures.

---

### Detaching methods

`_bindText(obj.method, node)` loses `this`; the compiler only emits it for simple identifiers.

---

### Duplicate module augmentation

When a library (e.g. `@pyreon/ui-theme`) already augments an interface (`StylesDefault extends ITheme`), do not re-augment it in the app with a different type (TS2320). Remove the app-level `pyreon.d.ts` augmentation.

---

### Using non-existent dimension props in demos

Check the component definition before passing `state`, `size` or `variant`; a dimension the component does not define (e.g. Loader has no `.variants()`) is a type error (`never[]`).

---

### Assuming `<Portal>` renders directly into `document.body`

`@pyreon/elements` Portal creates a per-instance wrapper (default `<div>`, `tag` prop) inside `DOMLocation` (default `document.body`) and renders children inside it, so sibling portals stay isolated. DOM assertions must go one level deeper. Reference: `packages/ui-system/elements/src/Portal/component.tsx`.

---

### Measuring `<Element equalBeforeAfter>` slots only once

Element equalizes before/after slot widths on mount and keeps them equal via `ResizeObserver` (late fonts, lazy text, resize), falling back to a one-shot measure when `ResizeObserver` is absent. Reference: `packages/ui-system/elements/src/Element/component.tsx`.

---

### Re-emitting unchanged declarations in `@media` breakpoints

Mobile-first `min-width` queries inherit smaller breakpoints, so `makeItResponsive` runs `optimizeBreakpointDeltas()` and emits only deltas. Output that fails to stringify (foreign engine result) falls back to the unoptimized path. Reference: `packages/ui-system/unistyle/src/responsive/optimizeBreakpointDeltas.ts`.

---

### No render-output cache for stable theme objects in `makeItResponsive`

With the same internal and outer theme, return the previous render. The `themeCache` entry holds `rendered: WeakMap<theme, unknown[]>` keyed by the outer theme; CSS results are immutable. Reference: `makeItResponsive.ts:ThemeCacheEntry`.

---

### Hiding a broken mobile menu also removes primary navigation

When desktop links collapse, every route needs a functioning replacement, including the homepage and 404. Share destinations between desktop and mobile; include the section sidebar only on its routes. Verify phone widths, keyboard/dismissal behavior and desktop layout in real browsers, rather than asserting the trigger is absent. Reference: `docs/src/components/PrimaryNavigation.tsx`, `e2e/docs.spec.ts`.

---

### Conditionally emitting CSS in responsive style callbacks

`${t.block && 'align-self: stretch;'}` emits nothing for `block: false` at a larger breakpoint, and the delta optimizer cannot synthesize a reset, so the xs value cascades. Always emit both branches: `align-self: ${t.block ? 'stretch' : 'auto'};`. The optimizer drops unchanged values, so this is free. Applies to any responsive boolean/enum (`block`, `equalCols`, `alignY === 'block'`). Reference: `packages/ui-system/elements/src/helpers/Wrapper/styled.ts:styles`; test `elements/src/__tests__/wrapper-block-cascade.test.ts`.

---

### Reusing a rocketstyle chain after `.config({ component: NewBase })`

`cloneAndEnhance` resets the `attrs`/`priorityAttrs`/`filterAttrs`/`compose` chains when the component changes, since they target the old component's props; `theme`/`styles`/dimension chains are kept. Re-chain attrs explicitly: `Button.config({ component: 'a' }).attrs(sharedAttrs)`. Reference: `packages/ui-system/rocketstyle/src/rocketstyle.ts:cloneAndEnhance`.

---

### A fast-path index that misses keys its handler reads

Unistyle's `keyToIndices` resolves property descriptors by key. `kind: 'special'` descriptors carry only `d.id`, and some read extra theme keys (`animation` reads `t.keyframe` and `t.animation`). An unindexed key works alone (the fallback full scan runs) but is silently dropped when paired with any indexed key, because the fallback is skipped. The builder indexes `d.id` plus the optional `keys?: readonly (keyof InnerTheme)[]` on special descriptors (animation declares `keys: ['keyframe']`; `_seen` dedups). Index every key a handler consults, and test each trigger key paired with a sibling. Reference: `packages/ui-system/unistyle/src/styles/styles/{index.ts,propertyMap.ts}`; test `unistyle/src/__tests__/special-keys.test.ts`.

---

### Naive CSS rule splitting and `@layer` flattening

A hand-rolled splitter must model strings, comments and `url(…)` before counting braces. `@pyreon/styler`'s `sheet.ts` (`splitTopLevelRules`/`unwrapLayers`/`splitAtRules`) handles:
  - `@layer` nested in `@media`/`@supports`/`@container` (flattened inside the wrapper);
  - `@layer a, b;`, `@import …;` and `@namespace …;` statements (their own slices; an ordering statement is dropped with a dev warning when flattening);
  - `}` inside strings, comments and unquoted `url(…)` (a state machine via `skipQuoted`/`isUrlOpen`);
  - anonymous `@layer { … }` blocks, and unbalanced input (dev warning naming the dropped tail).

  Flattening changes cascade semantics in engines without `@layer`; it is a fallback, not an emulation. Test a stress matrix across the container grammar, not only reported shapes: `__tests__/global-layer-happydom.test.ts`, `sheet-split-atrules.test.ts`, `styler.browser.test.tsx`.

---

### Assigning the CSS `transition` shorthand clobbers `transition-delay`

`el.style.transition = '…'` resets every omitted longhand, including the stagger delay, in real browsers. happy-dom does not model this, so test in real Chromium. `@pyreon/kinetic` assigns through `setTransition`, which re-applies the delay from a stable `--pyreon-kinetic-delay` custom property (a plain inline delay is also wiped by kinetic's `transition = ''` reset). Never assign a shorthand (`transition`, `animation`, `background`, `font`, `border`) when a longhand must survive. Kinetic's `nextFrame` batches same-burst callbacks into one double-rAF, keyed to the scheduling `requestAnimationFrame`; a callback registered after the batch's outer frame fired opens a new batch, so its "from" state still paints; cancel removes the callback from its batch, which works in every phase and needs no browser API. Reference: `packages/ui-system/kinetic/src/utils.ts`; test `__tests__/stagger-delay-preserved.browser.test.tsx`.

---

### Building cache keys from raw props before normalization

Rocketstyle keyed its memo on `propsRec[dimName]` before boolean shorthand was resolved, so under `useBooleans: true` `<Btn primary/>` and `<Btn secondary/>` both keyed `undefined` and shared styles. Key on the normalized output (`_resolveRsEntry`, including an `Array.isArray` branch for multi-value dimensions). Tests: `rocketstyle/src/__tests__/cache-key-boolean-collision.test.ts` + `rocketstyle.browser.test.tsx`.

---

### Treating a compiler-emitted accessor prop as a raw value

An inline reactive dimension prop (`state={sig() ? 'a' : 'b'}`) arrives as a bare accessor, not `_rp`-branded. `calculateStylingAttrs` resolves `typeof x === 'function' ? x() : x` inside its reactive computed, so the dimension tracks the signal. Any helper that reads a specific prop must accept the accessor form. Related: `.states()`/`.variants()`/`.sizes()` take the callback form `.states((t) => ({ active: { … } }))` (an object of functions yields empty themes), and dimension values should use structured unistyle keys (`backgroundColor`), not an `extendCss` blob, which replaces the base's on merge. Reference: `packages/ui-system/rocketstyle/src/utils/attrs.ts`; tests `__tests__/attrs.test.ts`, `e2e/atlas-workshop.spec.ts`.

---

### Mixed data shapes on `Iterator` / `List`

`@pyreon/elements` ships four overloads: `SimpleProps<T>` (primitive arrays, `valueName` allowed), `ObjectProps<T>` (object arrays, no `valueName`/`children`), `ChildrenProps`, and a `LooseProps` fallback for forwarding patterns (`<Iterator {...wrapperProps} />`), which rocketstyle's wide `ExtractProps` union otherwise breaks (TS2769). List reuses them and blocks Element's `label`/`content`. Reference: `packages/ui-system/elements/src/helpers/Iterator/types.ts`; test `__tests__/Iterator.types.test.ts`.

---

### `ExtractProps<T>` keeping only the last overload

`T extends ComponentFn<infer P> ? P : T` matches only the last call signature. Match up to four signatures and union them (a single-overload function dedupes to one shape). Keep the four copies in sync: `@pyreon/core/src/types.ts`, `@pyreon/elements/src/types.ts`, `@pyreon/attrs/src/types/utils.ts`, `@pyreon/rocketstyle/src/types/utils.ts`. Test: `packages/core/core/src/tests/extract-props-overloads.types.test.ts`.

---

### `as unknown as VNodeChild` on JSX returns

Unnecessary, since `JSX.Element` is assignable to `VNodeChild`; remove it. The exception is a nullable union in `h()` rest position (`child: VNodeChild | null`, TS2769 without the cast; `RouterView` is the instance). The detector has no type checker, so that site carries a reasoning comment plus `// pyreon-lint-ignore pyreon-patterns/as-unknown-as-vnodechild`, which `detectPyreonPatterns`/`detectReactPatterns` honour. Suppress by code, never bare.

**Detected by:** `as-unknown-as-vnodechild` — surfaced by `@pyreon/lint` / `pyreon doctor` / MCP `validate`.

---

### Duplicating controlled/uncontrolled state

Use `useControllableState` from `@pyreon/hooks` instead of hand-written `isControlled + signal + getter`.

---

### Static return null for conditional rendering

`if (!isActive()) return null` runs once, because components run once. Return a reactive accessor: `return (() => { if (!isActive()) return null; return <div>...</div> })`.

**Detected by:** `static-return-null-conditional` — surfaced by `@pyreon/lint` / `pyreon doctor` / MCP `validate`.

---

### Static early-return with a signal condition

`if (loading()) return <Skeleton/>` in a component body pins the component to that branch forever; neither the compiler nor TS2774 flags it. Use `<Show when={() => loading()} fallback={<Skeleton/>}>` or `return (() => loading() ? <Skeleton/> : <Content/>)`. The detector fires only when the condition calls a tracked `signal`/`computed` binding or a `useX` hook-result const; helper and env conditions are legitimate setup guards, and prop conditions have their own code (next bullet). The `return null` shape belongs to `static-return-null-conditional`, so the two never double-fire.

**Detected by:** `static-early-return-conditional` — surfaced by `@pyreon/lint` / `pyreon doctor` / MCP `validate`.

---

### Static early-return on a prop

`if (props.loading) return <Skeleton/>` (or `return null`) at the top of a component body reads the prop once, at mount. When the parent passes a reactive value (`loading={isLoading()}`) the prop is a getter this `if` never re-reads, so the component is pinned to the first branch. Use `<Show when={() => props.loading} fallback={…}>` or `return () => (props.loading ? <A/> : <B/>)`.
  - A separate code from the signal one because a single-file detector cannot see whether the parent passes a reactive value: a structural prop that never changes for the instance (a tree `depth`, a fixed variant) is a correct read. Silence that line with `// pyreon-lint-ignore props-early-return-conditional`.
  - Not flagged: reads inside a handler, effect or returned accessor; a condition that also calls a tracked signal (the signal code owns it); a destructured parameter (`props-destructured` owns it); Plain Mode files.

**Detected by:** `props-early-return-conditional` — surfaced by `@pyreon/lint` / `pyreon doctor` / MCP `validate`.

---

### Copying props into a plain object

`Object.assign({}, props, { extra: 1 })` or `{ ...props, extra: 1 }` in a component's setup scope reads every getter once and stores the values, so the copy never updates. Use `mergeProps(props, { extra: 1 })` (defaults: `mergeProps({ size: 'md' }, props)`) or `splitProps(props, ['a'])`; both copy the getters.
  - Not flagged: JSX spreads (`<div {...props}>`, `<Child {...props}>` — attributes, not object literals), anything inside JSX, copies inside a nested function (they re-read per call), `Object.assign(props, …)` (props as the target).

**Detected by:** `props-object-copy` — surfaced by `@pyreon/lint` / `pyreon doctor` / MCP `validate`.

---

### Styles through props

`<Card css={…}>` / `css="…"` / an inline `style={{ padding: 4 }}` on a themed component. Nothing checks the text, it skips the theme (no breakpoints, tokens or dark mode), and every call site restates the look. One rule: a caller-chosen VALUE is a `.params()` param (`Grid.params({ columns: (n: number) => ({ gridTemplateColumns: … }) })` → `columns={{ xs: 1, md: 3 }}`); a one-off LOOK is a named `.multiple()` modifier (`Grid.multiple({ threeUp: { gridTemplateColumns: { md: 'repeat(3, minmax(0, 1fr))' } } })`, applied as `multiple="threeUp"` or `multiple={['threeUp', compact() && 'dense']}`); a product-wide look is a variant. A modifier is a theme slice, so it cannot lose to `.theme()` (#4354) and a responsive modifier keeps the theme value below its first breakpoint (rocketstyle `mergeTheme`). `css` stays only as the escape hatch for a selector or an at-rule, as a tagged template or callback (no raw string type), with a lint suppression saying why. Lint: `pyreon/prefer-style-modifier` (warn), `pyreon/no-raw-css-string` (error), `pyreon/no-theme-props-in-style` (opt-in). Never read a prop in `.styles()` to vary CSS per instance: that path is not part of the memo key (see the styler class-cache entry). Tests: `ui/components/src/style-modifier.browser.test.tsx`, `ui/components/src/tests/style-params-ssr.test.ts`, `rocketstyle/src/__tests__/{modifier-responsive-merge,params}.test.ts`.

**Detected by:** `css-prop-on-component` — surfaced by `@pyreon/lint` / `pyreon doctor` / MCP `validate`.

---

### Empty `.theme({})`

Never chain `.theme({})` as a no-op; omit `.theme()` when there is no base theme.

**Detected by:** `empty-theme` — surfaced by `@pyreon/lint` / `pyreon doctor` / MCP `validate`.

---

### Escaping for the wrong context

`<style>` and `<script>` are raw-text elements, so character references (`&quot;`) are never decoded inside them. `</` → `<\/` alone does not stop the tokenizer entering script-data-double-escaped state on `<!--` + `<script`, after which the page's own `</script>` no longer closes the element. The WebView host builders in `packages/fundamentals/{code,rich-text,flow,charts}/src/webview.ts` use:
  - `cssValueSafe`: drop `<>"'` (no valid colour or gradient contains them);
  - `scriptSafe`: break `<!--` and `</` with identity escapes (`\/`, `\-`), leaving the JS unchanged;
  - `attrSafe`: escape `&` first, then `"` and `<`.

  An inline script is defence-in-depth for a developer-supplied bundle, never a sanitizer. Tests: each package's `tests/webview-escape.test.ts`.

---

### Unguarded `decodeURIComponent` on request text

It throws `URIError` on `%`, `%zz` or a truncated escape. `@pyreon/router`'s matcher runs on path segments and query keys/values before auth (via `preloadRoute` in the SSR handler), so `GET /?q=%` returned 500 even for static routes. The matcher cannot answer 400, so `safeDecodeURIComponent` keeps an undecodable segment literal; `@pyreon/zero`'s island-fragment middleware answers 400. Params may contain a literal `%`, so decode once at the edge. Every decode reachable from request text needs an explicit raw-or-400 decision; grep for sibling decodes. Reference: `packages/core/router/src/match.ts`; test `tests/malformed-url-decode.test.ts`.

---

### A computed field nobody reads (fail-open in authorization)

`permissionsProviderSeed` returned `deniedUnderWildcard`, but no caller read it. The native permissions container is grant-only, so `{ 'billing.**': true, 'billing.refunds.**': false }` granted `billing.refunds.export` on device and denied it on web. Grep every returned field for a reader. When a capability cannot cross platforms, warn and state the direction of the divergence, and only where it changes the answer (a wildcard is present). Reference: `packages/native/compiler/src/{permissions-provider.ts,emit-swift.ts,emit-kotlin.ts}`; test `tests/native-permissions-wildcard-deny.test.ts`.

---

### User-controlled data in HTML comment content

Comments end on `-->`, `--!>`, or in some parsers any `--`. URL-encode interpolated values and replace `-` with `%2D` so no terminator can form. Reference: `packages/core/runtime-server/src/index.ts:safeKeyForMarker`. Applies to every SSR marker carried to hydration.

---

### An allowlist sanitizer that enumerates only HTML tags

Non-allowlisted elements become text nodes, so `<svg>` content vanished silently. `@pyreon/runtime-dom`'s fallback sanitizer adds a curated `SAFE_SVG_TAGS` profile (shapes, gradients, clip, mask, text, filter primitives; lowercase, compared via `tagName.toLowerCase()`) and excludes `<script>`, `<foreignObject>`, `<style>`, and SMIL `<animate>`/`<set>`/`animate*`. The URL guard also checks `attr.localName === 'href'` so `xlink:href="javascript:…"` is caught. Any allowlist over multiple namespaces must enumerate each one it permits. Assert real `SVGElement` nodes in Chromium (`instanceof SVGPathElement`, `namespaceURI`), not string contents. Reference: `packages/core/runtime-dom/src/sanitizer.ts`; tests `tests/props.test.ts`, `tests/innerhtml-svg.browser.test.tsx`.

---

### Augmenting a module-scope interface through the JSX namespace

`SvgAttributes` is a module-scope export in `@pyreon/core`. Augment it with `declare module '@pyreon/core' { interface SvgAttributes { … } }`. The form `declare global { namespace JSX { interface SvgAttributes { … } } }` declares a separate interface that does not merge and produces thousands of errors. Verify the augmentation form before accepting a report that something "cannot be augmented". Reference: `packages/core/core/src/jsx-runtime.ts:SvgAttributes` JSDoc; test `tests/svg-attributes.types.test.ts`.

---

### `Object.defineProperty` without `configurable: true` on props

A later `mergeProps`/`splitProps` override throws `Cannot redefine property`. `mergeProps` forces `configurable: true` on copied descriptors, but set it when authoring getters (`_rp` wrappers, rocketstyle attrs, getter bridges).

---

### Bundler-coupled dev gates

Libraries are compiled by any bundler (Vite, Webpack, Rolldown, esbuild, Rollup, Parcel, Bun). Two broken gates:
  1. `typeof process !== 'undefined' && process.env.NODE_ENV !== 'production'` is dead in Vite browser bundles, which do not polyfill `process`.
  2. `import.meta.env.DEV` is Vite/Rolldown-only and undefined elsewhere.

  Use bare `process.env.NODE_ENV !== 'production'`; every bundler replaces it. Reference: `packages/fundamentals/flow/src/layout.ts:warnIgnoredOptions`. Enforced by `pyreon/no-process-dev-gate` (auto-fix); `pyreon/dev-guard-warnings` accepts `if (process.env.NODE_ENV === 'production') return` as an early-return guard. Server-only packages (`zero`, `runtime-server`, `server`, `vite-plugin`) are exempt.

**Detected by:** `process-dev-gate` — surfaced by `@pyreon/lint` / `pyreon doctor` / MCP `validate`.

---

### Bare top-level component-brand assignments

[guard: `no-bare-component-brand.test.ts`]: `Component.displayName = name` (or `.pkgName`, `.PYREON__COMPONENT`, `.isText`) at module top level must run whenever any binding of the module is used, so components in the package pin each other into every bundle. Brand on the export: `export default /* @__PURE__ */ Object.assign(Component, { displayName: name, … })` (nest `nativeCompat(...)` if needed). The aggregate is locked by the `portal` and `element` import ceilings in `scripts/size-budgets/packages/elements.json`.

---

### Local `__DEV__` const alias prevents tree-shaking

`const __DEV__ = process.env.NODE_ENV !== 'production'` then `if (__DEV__)` keeps dev strings in production under Bun.build and several esbuild configs, which do not fold through the alias. Write the bare check inline at every site in a published library. `pyreon/dev-guard-warnings` accepts `__DEV__`/`isDev`/`IS_DEV` only for cross-module imports.

---

### Early prod-return in a public dev-only reader keeps its machinery

Tree-shaking runs before the minifier removes unreachable code, so module-level machinery referenced in the dead tail survives. Wrap the body instead: `if (process.env.NODE_ENV !== 'production') { … } return empty` folds to `if (false)` and is dropped at parse time with its references. The early return is fine when the tail references only locals or already-retained exports. Module-level `new FinalizationRegistry(cb)`-style consts also need `/* @__PURE__ */`. Reference: `packages/core/reactivity/src/reactive-devtools.ts:getReactiveGraph`; test `reactive-devtools-treeshake.test.ts`.

---

### A call in a class field initializer defeats `/* @__PURE__ */` on a module-level singleton

`export const sheet = /* @__PURE__ */ new StyleSheet(...)` shakes away only while the class's field initializers are provably pure. Object literals and `new Map()`/`new Set()` qualify; an arbitrary call (`= freshSSRState()`) does not, and every minimal import retains the whole class. `@pyreon/styler` inlines the object in the field and calls `freshSSRState()` only from methods (`packages/ui-system/styler/src/sheet.ts`). Measure bundle size with the bun version pinned in `.bun-version`; a newer global bun may shake better and hide the regression. A large local-vs-CI gap is a tool difference, not gzip variance. Install the pinned bun side by side (`BUN_INSTALL=<scratch> curl -fsSL https://bun.sh/install | bash -s bun-v<pinned>`). Find out why a minimal import grew before relocking a budget.

---

### Measuring bundle size without the production define

A size script must match what consumers ship. `scripts/check-bundle-budgets.ts` passes `define: { 'process.env.NODE_ENV': '"production"' }` to `Bun.build`; without it, dev-warning strings inflate every measurement.

---

### Relying on `parent` in oxc visitor callbacks

`VisitorCallback = (node: any) => void`; oxc does not pass `parent`, so `parent?.type === '…'` is always `undefined` and the check is silently inert. Track parent context with enter/exit depth counters, or pre-mark children in a `WeakSet` when visiting the parent.

---

### Hooks defining event-listener callbacks outside `onMount`

A handler declared at hook body scope that touches `document`/`window` cannot be proven browser-only by the SSR lint rule. Define it inside `onMount` and return the cleanup from `onMount` instead of registering a separate `onUnmount`.

---

### Browser-only helpers called from event handlers without an SSR guard

`no-window-in-ssr` cannot trace indirect calls, so it flags each `window`/`document` access in a module-level helper. Inline the helper into `onMount`, or start it with `if (typeof window === 'undefined') return <fallback>`, which the rule treats as guarding the whole body. Reference: `packages/ui-system/elements/src/Overlay/useOverlay.tsx`.

---

### Tree-shake regression tests for dev gates

When migrating a dev gate, bundle with esbuild (`define: { 'process.env.NODE_ENV': '"production"' }`, `minify`, `treeShaking`) and assert the dev strings are absent, then with `"development"` and assert they are present. Reference: `packages/fundamentals/flow/src/tests/integration.test.ts` ("warnIgnoredOptions — gate pattern regression").

---

### Framework APIs that accept only the accessor form of a prop

The compiler auto-calls bare signals (`when={sig}` → `when={sig()}`), so an API typed `() => X` receives a value. Accept `X | (() => X)` and normalize with `typeof === 'function'` (`packages/core/core/src/show.ts:callWhen`), reading `props.x` INSIDE the effect or accessor so a compiler getter still tracks. Apply to every control-flow component and signal-shaped prop. `<Defer when>`, `<Transition show>`, `<KeepAlive active>` and `<TransitionGroup items>` had missed it (#4830: `props.when is not a function`, chunk never loaded); locked through both compiler backends by `runtime-dom/src/tests/compiled-value-or-accessor-props.test.tsx`. Related trap: a component declared inside a call-argument callback (`test('…', () => { function Page() {…} })`) used to skip signal tracking, so a test passed where the app failed. A capitalized component now starts its own tracking frame in both backends (`compiler/src/tests/component-in-callback-tracking.test.ts`).

---

### Wrappers leaking `{undefined}` child slots into void elements

`{own.children}` with `undefined` still produces `children: [undefined]`, which trips runtime-dom's void-element warning. Branch on `getShouldBeEmpty(own.tag)` and render `<Styled />` with no slot. Reference: `packages/ui-system/elements/src/helpers/Wrapper/component.tsx`.

---

### Listing a prop in a wrapper's `OWN_KEYS` without forwarding it

Every prop `splitProps` moves into `own` must be consumed (structural: `tag`, layout) or re-attached (content/passthrough: `dangerouslySetInnerHTML`, `style`, `children`, `ref`). Wrapper dropped `dangerouslySetInnerHTML`, rendering an empty `<div>`; it now renders `<Styled … dangerouslySetInnerHTML={own.dangerouslySetInnerHTML} />` without children. Reference: `packages/ui-system/elements/src/helpers/Wrapper/component.tsx`.

---

### Mutable `let handler = null` assigned inside `if (_isBrowser)`

The lint rule cannot trace it, forcing `if (_isBrowser && handler)` everywhere. Write `const handler = _isBrowser && condition ? () => … : null`; `no-window-in-ssr` treats it as typeof-derived, so `if (handler)` suffices. Reference: `packages/core/router/src/router.ts` (`_popstateHandler`/`_hashchangeHandler`).

---

### `const handleClick = () => router.push(…); handleClick()` in render body

Calling a navigating function synchronously in the component body loops just like a direct `router.push()`; the lint rule catches both. Storing it for later (JSX handler, `setTimeout`, `onMount`) is fine.

---

### Using `document`/`window` globals inside a CodeMirror plugin

Use the host view's document and window: `view.dom.ownerDocument.createElement(...)`, `view.dom.ownerDocument.defaultView?.cancelAnimationFrame(...)`. It is SSR-safe and correct in iframes and shadow roots. Reference: `packages/fundamentals/code/src/editor.ts` (`CustomGutterMarker.toDOM`), `minimap.ts`.

---

### `node:*` imports reachable from an entry a browser loads

(gate: `check-client-bundle-node-imports`, which walks every published entry across `@pyreon/*` imports): any `node:*` import in the graph breaks the browser bundle and hydration. An entry that holds a hook next to server code (`@pyreon/zero/session`, `./csp`) counts: the dev server sends modules whole, so a page that imports the hook loads all of it. Type-only imports are safe; dead-code elimination does not help, because static imports are evaluated for side effects. Fixes:
  1. Split the Node code into a server-only module that registers through a setter on the client-safe module (`_setActionSnapshotReader` in `packages/zero/zero/src/form.tsx`, registered by the server entry).
  2. Export server helpers from a `/server` subpath.
  3. A lazy `await import('./node-module')` still emits a client chunk (a build warning plus a dead chunk) if the import site is reachable from the client entry. Move the import site itself into a server-only module exported from a `/server` subpath (zero's `i18nRouting()` once held such an import of an `AsyncLocalStorage` locale store; the store is gone since locale negotiation moved into the shared pipeline, #5086).

  The gate follows only static imports, so the dynamic shape is locked by a scoped reachability test: `packages/zero/zero/src/tests/i18n-routing-client-safe.test.ts`. A `vite build` inside vitest does not reproduce the consumer build's chunking.

---

### Intentional `.peek()` inside `effect`/`computed`

`.peek()` is correct for loop prevention (`if (next === editor.value.peek()) return`), imperative refs, and one-off reads. `pyreon/no-peek-in-tracked` flags every site; annotate intentional ones with `// pyreon-lint-disable-next-line pyreon/no-peek-in-tracked` (or `// pyreon-lint-ignore …`). Reference: `packages/fundamentals/code/src/bind-signal.ts`.

---

### `isBrowser()` / `isClient()` / `isServer()` / `isSSR()` as cross-module SSR guards

`no-window-in-ssr` treats calls to these names as typeof guards because it cannot follow imports. Keep their bodies honest (a real environment check); other names (`isReady()`) are not recognised. Local typeof-bound consts and local functions returning a typeof check are recognised under any name.

---

### Duplicating root layouts under `prefix-except-default` i18n

`expandRoutesForLocales` must not duplicate the root `_layout.tsx` (`route.isLayout && route.dirPath === ''`), since hierarchical matching already wraps `/de/about` in it; a duplicate mounts the layout twice. Group layouts (`(app)/_layout.tsx`, also urlPath `/`) and non-root layouts (`/dashboard/_layout`) are duplicated, and under `prefix` every locale gets its own root layout. Only rendered-DOM checks catch the double mount. Reference: `packages/zero/zero/src/i18n-routing.ts`.

---

### Keying the route tree on the URL path instead of the directory path

`(group)` segments are URL-invisible but must stay in the tree key. `parseFilePath` keeps group segments in `dirPath` (only `urlPath` strips them); otherwise `(app)/_layout.tsx` and the root `_layout.tsx` share a node and one silently replaces the other (same for `_error`/`_loading`/`_404` and sibling groups). `placeRoute` warns `[Pyreon] fs-router: two <slot> files resolved to the same route-tree node`: two such files in one directory already stop the build (`assertRouteFileShapes`), so the warning means that route expansion put two directories on one node. Reference: `packages/zero/zero/src/fs-router.ts`; test `tests/fs-router-group-layouts.test.ts` (asserts resolved `route.matched` chains).

---

### A VNode walker dispatching only on `typeof type`

A Fragment's `type` is a symbol, so a string/function-only dispatch drops the whole subtree silently; a component returning a bare array is dropped the same way. Treat `Symbol.for('Pyreon.Fragment')` as a transparent container (the global-registry symbol is safe across duplicate `@pyreon/core` instances) and flatten array returns. Test with real `h()` and real primitives, not hand-rolled fixtures. Reference: `packages/ui-system/connector-document/src/extractDocumentTree.ts` (`FRAGMENT_TYPE`); tests `src/__tests__/{extractDocumentTree,real-primitive-extraction}.test.ts`.

---

### An open-redirect guard that blocks only `//host`

The URL parser treats `\` as `/` in the authority position, so `\\evil.com`, `/\evil.com` and `\/evil.com` also resolve off-site. `classifyRedirectTarget` (whose verdict `@pyreon/server` emits as `Location:`) blocks any leading run of two characters from `[/\]` (anchored, fixed-length); a single leading `\` stays internal because it resolves same-origin. `sanitizePath` delegates to it. `classifyHref` returns `external` for the same shapes, because a ctrl-click or new-tab open bypasses the click handler. Use `new URL(accepted, base).origin` as the test oracle, not another regex. Test: `packages/core/router/src/tests/redirect-authority-delimiters.test.ts`.

---

### Writing URLs from `location.search` beside a hash-mode router

In `@pyreon/router`'s default `mode: 'hash'`, the route and its query live in the fragment and `location.pathname` already contains `base`. A `useUrlState` cell asks the router above its component for the address (a cell made in a module asks the active router), so in hash mode it reads and writes the query in the fragment. In history mode it keeps the fragment. It uses the address of the page only when there is no router (`connect` and `storeOf` in `packages/fundamentals/url-state/src/store.ts`). `Router` exposes `mode` publicly. A hand-written router shim only confirms your own model; wire the real router. Test: `router.test.ts`.

---

### A pending OAuth flow looked up by `state` alone (login CSRF and OAuth mix-up)

The `state` travels in the callback URL, so a store keyed by it cannot tell WHO started the flow or IN WHICH BROWSER. Login CSRF: an attacker starts a sign-in on a server, finishes it at the provider as themselves and sends the callback URL to a victim, whose browser completes it (PKCE does not help; the verifier is on the server). Mix-up (RFC 9700 §4.4): with two providers on one redirect URI, a malicious or compromised provider bounces the user to an honest one that sends no `iss` (GitHub, Facebook and many others), and the honest code plus the verifier reach the attacker's token endpoint, because the flow really is the attacker instance's. "Hand a foreign flow back to the store" is not a fix either: it races with the owner's `take`. The fix in `@pyreon/auth`: the store key is a digest of state + issuer + client id + redirect URI + browser binding (`flowKey` in `packages/fundamentals/auth/src/oidc.ts`), so no other party ever reads the flow. A server binds the browser with a `__Host-` cookie (`createFlowBinding` / `readFlowBinding`). Providers are registered PROCESS-WIDE by normalised redirect target (`claimRedirect` in `redirects.ts`, `PyreonRedirectClaims` natively) — not per store object: two `memoryFlowStore()`s, or a fresh store object per request over one backing store, share callbacks just the same. Sharing is allowed only between providers that send RFC 9207 `iss`, and a callback on a shared target must carry it. Native apps share one scheme, so the same rule holds there (the compiler warns about two issuers on one `nativeRedirectUri` per file; the runtime enforces). The registry cannot see a provider that is not alive at that moment — a page that builds only the chosen provider — so one redirect URI per provider stays the rule. The callback must arrive at the flow's own redirect URI (`redirect_mismatch`, web, Swift and Kotlin). Test the attack shapes, not the honest-second-instance shape: `state.test.ts`, "flows are bound to their client, redirect URI and browser".

---

### An unsafe default documented only in a comment, or only warned about

A warning in a log is easy to miss, so the unsafe choice has to be written down in code. `createSyncServer` does not start without `authorize`; an open relay says `authorize: 'everyone'`. Make the option required in the type and check it at runtime, because untyped code passes `undefined`. When a strict test assertion (`expect(warnSpy).not.toHaveBeenCalled()`) breaks on an unrelated warning, give the test a production config rather than weakening the assertion. Reference: `packages/fundamentals/sync/src/server.ts`; test `server-authorize-required.test.ts`.

---

### A tool argument passed to `git` or the filesystem without validation

An MCP tool's arguments are written by a model that may be reading untrusted text, so treat them as attacker input. An argv element that can start with `-` is an OPTION to the child process (`git show --output=<file>:x` writes a file), and a path argument that is read and echoed back (even inside a parse error) leaks any file the process can read. **Rules: (1) a git revision passes a ref/revision charset that cannot start with `-`, and the argv puts `--end-of-options` before it; (2) a path argument must resolve, after `realpath`, inside the project root (the server's cwd) or the tool returns a `[Pyreon]` error; (3) route every such argument through ONE funnel per package, not a per-call-site check.** Code: `packages/tools/mcp/src/tool-input.ts` (`parseGitRevSpec`, `gitShowArgs`, `resolveInsideProject`), `packages/tools/lathe/src/cli/run.ts:readInput` + `cli/main.ts:gitShow`. Tests: `mcp/src/tests/lathe.test.ts` (`tool arguments that reach git or the filesystem`), `lathe/src/tests/contract-diff.test.ts` (`refuses a <rev>:<path> whose revision git would parse as an option`).

---

### Inferring a singleton member in the surrounding component scope

A fractional store/model field was unknown to its computed/view/action body, leaving an `Int` return around a `Double` expression. Seed inference from the declaration’s own fields, carry cumulative computed/view types, and restore emitter context in `finally`. Refine default parameter types before return inference and coerce integer callers against the known signature. Keep syntactic parameter guards independent of successful return inference; unsupported array/rest helper parameters still require a named decline. Validate with real Swift/Kotlin compilers; unchanged golden output can preserve invalid code. Reference: `native-compiler/src/tests/singleton-fractional-members.test.ts`.

---

### Stringifying a text value in JS, static or reactive

JS-side Number→String (`String(n)`, `n + ''`, a template literal) of more than ~200 distinct integers grows V8's `smi_string_cache`, a GC-root cache, to its full ~64 KB, and the page never gets it back. The DOM's own conversion (`Text.data = n`, `createTextNode(n)`, `append(n)`, `replaceChildren(n)`; WebIDL `DOMString`, the same characters) does not touch it. #4560 routed `_setChild`/`_setChildAt` through `_childText` and the row board's retained heap rose 64 KB. A static text sink hands a number to the DOM as a number. Into an empty element that write is `textContent = n`: in Chromium it is the cheapest of the DOM's text writes (row board, 1,000 id cells: ~56 µs vs `replaceChildren(n)` ~77, `append(n)` ~67, `createTextNode(n)` + `appendChild` ~87, a template placeholder's `.data = n` ~70). happy-dom renders nothing for `textContent = 0` / `NaN`; the root `vitest.setup.ts` applies the spec conversion there, so never bend a production sink around it. Check a heap delta for a GC-root `smi_string_cache` entry before attributing it to framework objects. The REACTIVE sinks follow the same rule (`_bindText` both tiers, `_bindProp`, `bindPolymorphicText` and its lazy text phase, the poly core, the h() accessor child): the value is `textValue(v)` (a string or a number as is, everything else `_childText`), the binding remembers the RAW value it wrote, and `textChanged` decides whether to write: values compare raw (`-0` equals `0`), and a number against a string (a value that changed type, or an adopted node's server text) is compared by the DOM's own conversion (`domText`: `document.createTextNode(v).data`, the DOM's `DOMString` conversion; not `new Text(v)`, which atlas's server-side DOM does not define), so the same text is never rewritten and hydration adopts matching server text without a write or a report. Where a number's text is needed as a JS string (hydration's expected text, `splitText` lengths, a mismatch report), take it from `domText(textValue(v))`, never `String(n)`. 20,000 distinct updates through each reactive sink: `smi_string_cache` 65,544 B before, 1,032 B after; each live text binding also retains ~27 B less (no string kept per binding). Not covered, by design: a fused text run (`{a()}{b()}`, `x{n()}` → `_fuse`) and a template literal build a string from several parts, which is the point of them. Code: `packages/core/runtime-dom/src/text-value.ts`, `_replaceText` in `template.ts`; tests `tests/number-text-unconverted.test.tsx`, `tests/reactive-number-text-unconverted.test.tsx` and their `.browser` twins.

---

### A command that prints and then calls `process.exit()`

(#4799): on a pipe, stdout and stderr are written asynchronously (macOS, Node and Bun), so `process.exit` drops whatever the reader has not taken yet. `pyreon doctor --ci --json | jq` got the first 64 KiB of the report, while the same run redirected to a file was whole; `pyreon check --json`, `pyreon lint` and `pyreon-lint --format json` had the same cut. Exit through `exitAfterFlush(code)` from `@pyreon/ansi` (it sets `process.exitCode` and exits once stdout and stderr have flushed, so a command that holds a worker pool or a server open still ends), or set `process.exitCode` and return when nothing holds the process open. A hand-written `bin/*.js` cannot import the private `@pyreon/ansi`, so the package re-exports `exitAfterFlush` from its own `./internal` entry (`lib/internal.js`; an `@internal` export may not sit on a public entry). Each runtime breaks the other's flush: on Node `stdout.end()` shuts down a socket the process shares with its parent (`zero create`, a test worker, which then get `EPIPE`), so Node waits on an empty `write('', cb)`; Bun calls that callback before the queued data is out, so Bun waits on `end()`. A reader that closed early leaves Bun's stdout `errored` and not writable but not `destroyed`, and `end()` on it never emits: both helpers treat `isClosed(stream)` as flushed (that hung `bun pyreon check | head`), and a 30 s fallback bounds the wait. Locked by `packages/tools/cli/src/tests/no-bare-exit-after-output.test.ts` (every command entry), `piped-output-whole.test.ts` (the shipped bin, a slow reader; importing `@pyreon/cli` runs nothing) and `packages/internals/ansi/src/tests/exit-after-flush.test.ts`. Print the report itself with `writeOut(text)` (same package), not `console.log`: under Bun a `console.log` larger than the pipe buffer loses its tail once `process.stdout` has been touched, with or without an exit, while `process.stdout.write` queues it whole (`writeOut` also waits for `drain`). `piped-output-whole.test.ts` runs `bun bin/pyreon.js` over a &gt;1 MB report.

---

### A lowering that merges two source values a later reader must tell apart (PMTC: `undefined` → the `null` literal).

Swift and Kotlin have one nil, so lowering the `undefined` identifier to `{ kind: 'literal', value: null }` is right for every emitter, but a schema `parse({ f: undefined })` / `{ f: c ? x : undefined }` then reads an absent key as `null` and rejects what zod accepts, silently. **Rule: keep the distinction as an additive flag on the merged node (`undefined: true`; `optionalMember` on the `undefined` a `?` adds to `x?: T | null`), have every emitter ignore it, and make `moduleTag`'s replacer (`hashServiceDeclsAsLegacy`) hash the node without it** so no synthesized name moves; then decide in the reader (the schema plugin walks ternary / `??` / `||` / `&&` branches, `native-plugin/safe-parse.ts`). Locks: `native-schema-null-presence.test.ts` (literal `undefined` + litexpr paths), `native-schema-nil-sources.test.ts`, `optional-member-text.test.ts`.

---

### Fixing a value-semantics class one SYNTAX at a time, or letting the unproven case default to a wildcard (PMTC: which nil reaches a schema parse).

A schema parse must read each nil as the web does, an absent key (`undefined`) or a `null`. A fix per argument form (`{ ...q, f: undefined }`, `c ? { … } : q`, `m ?? { … }`, a literal stored in a `const` first) leaves every other form open; and a fallback that ACCEPTS when the kind is unknown (a "typed nil" that both `.optional()` and `.nullable()` take) turns every form not yet handled into a silent wrong answer, where a fallback of one fixed meaning fails loudly for the other reader. **Rule: an unproven nil is an absent key; null only where the source proves null.** Give each point where the class collapses ONE implementation every shape goes through: one nil rule (`nil-kind.ts`, shared through `plugin-api`), one recursive lowering of argument forms (`structural` in `native-plugin/safe-parse.ts`), one struct-literal check per emitter (`warnStructLiteralNil` / `warnStructLiteralNilKotlin`), one settle step per runtime (`pyreonSchemaSettled`: every nil no rule names is removed), and a literal matched to a struct by subset only where TypeScript lets it omit the property (`typeAdmitsAbsent`, never a `T | null` one). Prove closure with a matrix GENERATED over the shape axis and judged per cell: a difference from zod is excused only by a coded warning (`[nil-<code>: <subject>]`) about an operand that cell's run takes. Locks: `native-schema-nil-shapes.test.ts`, `native-schema-nil-bindings.test.ts` (stored literal, synthesized struct, helper return, nil whole input), `native-struct-literal-nil-funnel.test.ts`.

---
