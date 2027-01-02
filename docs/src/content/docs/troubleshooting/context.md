---
title: "Context & Provider Mistakes"
description: "Common context & provider mistakes in Pyreon and how to fix them."
---

> **Generated** from `.agents/rules/anti-patterns.md` (the same source as MCP `get_anti_patterns`). Each entry is a real mistake + its fix; where a detector code is listed, the linter / `pyreon doctor` / MCP `validate` catches it automatically.

### A component reading context bare while sibling hooks use a fallback

Route every consumer of a context+singleton pair through one resolver.
  - `@pyreon/router` hooks and `LinkImpl` resolve through `getActiveRouter()` (context, then the active router). A bare `useContext` read made `<Link>` render a `#/path` href and swallow clicks after `setActiveRouter(router)` with no provider.
  - A component that cannot resolve its dependency degrades to native behaviour (plain `href`, unintercepted click, dev warning). Guard-bails run before `preventDefault()`.
  - Test: `packages/core/router/src/tests/link-dx.test.ts`.

---

### Destructuring context values

`const { mode } = useContext(ctx)` fires provider getters once. Keep the object and read `ctx.mode` inside reactive scopes.

---

### Static provide for dynamic values

`provide(ctx, "dark")` is static. Provide an object with getters or an accessor: `provide(ModeCtx, () => modeSignal())`.

---

### signal(newValue) to write

`signal(5)` reads and ignores the argument. Use `signal.set(5)` or `signal.update(n => n + 1)`. Dev mode warns; the detector flags `X(value)` where `X` is a `signal(...)`/`computed(...)` const.

**Detected by:** `signal-write-as-call` — surfaced by `@pyreon/lint` / `pyreon doctor` / MCP `validate`.

---

### onClick=&#123;undefined&#125;

A nullish handler is legal and ignored (`applyEventProp` in `runtime-dom/src/props.ts` returns early for non-functions and warns only for wrong types).
  - `onClick={cond ? handler : undefined}` is the intended pattern.
  - The risk is a silent dead control when a handler you expected is `undefined`. The detector flags only the literal `onClick={undefined}` (omit the attribute instead).

**Detected by:** `on-click-undefined` — surfaced by `@pyreon/lint` / `pyreon doctor` / MCP `validate`.

---

### Pyreon-flavored helper components in compat-mode apps without `nativeCompat()`

The `*-compat` JSX runtimes wrap user components in `wrapCompatComponent`, and in React and Preact mode a wrapped body runs again when its parent renders again or a signal it reads changes. `onMount()` / `onUnmount()` / `effect()` begin and end with each run, and a signal made in the body starts over (`provide()` works); what a `use…` of ours makes lasts (`_lasting`).
  - In Vue, Solid and Svelte mode every child is mounted again when its parent renders again, a marked one too (#5256): state that has to last belongs outside of the component.
  - Call `nativeCompat(MyHelper)` from `@pyreon/core` (`core/src/compat-marker.ts`) so compat runtimes route it through `h()`. Framework components (`RouterView`, `PyreonUI`, `FormProvider`, …) are already marked.
  - A test that renders once cannot see this; the compat runtime suite (`e2e/cpa-app-compat.spec.ts`, run by the `cpa-smoke-app-<x>-compat` cells of `scripts/scaffold-smoke.ts` against fresh `--compat` scaffolds) catches it.

---

### Mounting a component you were GIVEN with a bare `h()`

In a compat app the hooks of an app component live in its layer's wrapper. `RouterView`, `lazy()`, `styled(Own)` and slots mounted it with core's `h()`, so the first `useState` of a page threw "Hook called outside of a component render".
  - Write `h(_appComponent(C), props)` (`@pyreon/core/internal`). To call a given component in your own body, use `_renderAppComponent`. A component of ours that takes this way needs `nativeCompat`. In the React and Preact layers a given component without a hook of the layer runs again only for a changed prop its body read, and never when the body registered something (`run()` in `compat-instance.ts`).
  - Gate: `check-app-components` finds every `h(X)` / `<X>` whose `X` its file does not know. Tests: `{react,preact}-compat/src/tests/given-components.test.ts`.
  - A function without parameters among the children can be such a component or a value to follow: `_childInLayer(read, show)` (`core/src/app-component.ts`). The layer runs it as the body of a component and follows every signal in it. Each text of a function is a component of its own: with one for all, `B` of `{flag ? A : B}` went on with the state of `A`, and with one for each function object a function in the JSX started new in each render. Test: `elements/src/__tests__/in-other-frameworks.test.ts`.

---

### A compat bail-out that compares the live props object with itself

A compat wrapper that hands the SAME props object to every render of an instance makes `memo` compare that object with itself: always equal, so it returned the cached result on the component's own `useState` update and the update was silently dropped. React skips only a parent-driven render with shallow-equal props.
  - Give each render its own props object, and never skip a render that the component asked for itself (`x.self` in `compat-hooks.ts`). A bail-out calls `keepLast(x, shown)`: the hooks of the skipped body count as called, and the signals its last run read are still followed.
  - Test: `{react,preact}-compat/src/tests/memo-and-ref-parity.test.ts`.

---

### Context-reading hooks after an `await` in an async component

`useHead`, `useContext`, `onMount` and friends must run in the synchronous part of setup. On the client, code after the first `await` has no current component, so `useHead` finds no head context and silently does nothing — `renderToString` keeps the context across the await, so SSR output looks right and only the hydrated/client-navigated page is wrong.
  - Register before awaiting with the reactive form, then fill it: `const input = signal({}); useHead(() => input()); const data = await load(); input.set(build(data))`.
  - `defineContentRoute` shipped this bug (every content page kept the layout's `<title>` after hydration). Test: `packages/zero/zero-content/src/tests/_define-content-route.test.tsx` ("head on the CLIENT").
  - **[FIXED, #4377] The resolved subtree itself lost context too.** `mount`/`hydrate` render it in a `.then()` microtask, which ran with no context owner (every descendant `useContext()` read the default; a nested `<PyreonUI>` under an async route body took itself for the root and flipped `<html data-theme>`), and the hydrate microtask also ran with the hydrating flag off (a `<Suspense>` inside replaced server content with its fallback). **Rule: any deferred mount/hydrate continuation re-enters the walk's ambient state: `runWithContextOwner(<owner>, …)`, plus `setHydrating(true)` for hydration (see `hydrateDeferredLazy`); a deferred MOUNT also runs in `batch()` and inserts relative to its placeholder's LIVE parent.** Seeing the owner makes the subtree see the enclosing `<Suspense>`: a still-loading `lazy()` in it registers and the boundary moves its content off-screen synchronously, which without a batch happened mid-`mountChild` (`insertBefore` NotFoundError, empty route on client navigation); effect-driven mounts never hit this because they already run inside the effect flush. A setup-time `parent` is also stale once the boundary is off-screen for another load. Test: `runtime-dom/src/tests/async-component-context.test.ts`.

---

### A path through the mount of a component that returns before its hooks run

The branch for an async component in `mountComponent` had its own `return` and its own cleanup, and ran neither `onMount` nor `onUnmount`. Nothing failed; the head tags of a content page just stayed after it was left. A new branch there runs both, once: `onMount` when the elements exist and only while the component is there, `onUnmount` also when it leaves before its promise answers. The same branch had its own way to fail: no `reportError`, and nothing in the console of a production app. It uses `reportFailure` and `logFailure` like a setup that throws. `async-component-hooks.test.ts` holds this for each place an async component can stand in.

---
