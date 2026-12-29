---
title: "@pyreon/core — API Reference"
description: "VNode, h(), Fragment, lifecycle, context, JSX runtime, Suspense, ErrorBoundary, lazy(), Dynamic, cx(), splitProps, mergeProps, createUniqueId"
---

> **Generated** from `core`'s `src/manifest.ts` — the same source that powers `llms.txt` and MCP `get_api`. Do not edit this page by hand; edit the manifest. For the conceptual guide, see [core](/docs/core).

Component model and lifecycle for Pyreon. Provides the VNode type system, `h()` hyperscript function, JSX automatic runtime (`@pyreon/core/jsx-runtime`), lifecycle hooks (`onMount`, `onUnmount`), two-tier context system (`createContext` for static values, `createReactiveContext` for signal-backed values), control-flow components (`Show`, `Switch`/`Match`, `For`, `Suspense`, `ErrorBoundary`), code-splitting via `lazy()`, dynamic rendering via `Dynamic`, and props utilities (`splitProps`, `mergeProps`, `cx`, `createUniqueId`). Components are plain functions (`ComponentFn<P> = (props: P) => VNodeChild`) that run ONCE — reactivity comes from reading signals inside reactive scopes, not from re-running the component.

## Multiplatform

**Tier:** Shared — the same source runs on web, iOS and Android

the JSX authoring surface PMTC compiles — For/Show/Suspense/ErrorBoundary lower; Switch/Match/Dynamic/Portal/Index warn with concrete alternatives

See [Multiplatform](/docs/multiplatform) for the capability matrix and [Multiplatform libraries](/docs/multiplatform-libraries) for every package's tier.

## Features

- Native compiler tooling: corePlugin from @pyreon/core/native-plugin owns hook recognition and Swift/Kotlin lowering; the native CLI discovers it through pyreon.native.plugin, and direct compiler callers install it explicitly
- h() — hyperscript function producing VNodes, JSX compiles to h() or _tpl()
- Fragment — group children without a wrapper DOM element
- onMount / onUnmount — lifecycle hooks, onMount supports cleanup return
- createContext / createReactiveContext — two-tier context system
- provide / useContext — push and read context values
- Show / Switch+Match — reactive conditional rendering
- For — keyed reactive list rendering with by prop
- Suspense / ErrorBoundary — async and error boundaries
- lazy() / Dynamic — code splitting and dynamic component rendering
- splitProps / mergeProps / removeUndefinedProps — reactivity-preserving props utilities
- cx() — class value combiner (strings, objects, arrays, nested)
- createUniqueId — hydration-stable unique ID generation (per-request on the server, one namespace per island)
- Async — pending/error/empty/data over any structural AsyncLike source (query results or your own)
- use() — compose element directives (plain (el) =&gt; cleanup | void functions) into a single ref callback
- elementRef() — one value that is both a ref and the () =&gt; T | null accessor element-consuming hooks take
- UserScope — the part of the page that belongs to the signed-in user: leaves while a sign-out clears, and follows a sign-out in another tab

## Complete example

A full, end-to-end usage of the package:

```tsx
import { h, Fragment, onMount, onUnmount, provide, createContext, createReactiveContext, useContext, Show, Switch, Match, For, Suspense, ErrorBoundary, lazy, Dynamic, cx, splitProps, mergeProps, createUniqueId } from "@pyreon/core"
import { signal, computed } from "@pyreon/reactivity"

// Context — static (destructure-safe) vs reactive (must call to read)
const ThemeCtx = createContext<"light" | "dark">("light")
const ModeCtx = createReactiveContext<"light" | "dark">("light")

const App = (props: { children: any }) => {
  const mode = signal<"light" | "dark">("dark")
  provide(ThemeCtx, "dark")                    // static — safe to destructure
  provide(ModeCtx, () => mode())               // reactive — consumer must call

  return <>{props.children}</>
}

// Lifecycle
const Timer = () => {
  const count = signal(0)
  onMount(() => {
    const id = setInterval(() => count.update(n => n + 1), 1000)
    return () => clearInterval(id)  // cleanup runs on unmount
  })
  return <div>{count()}</div>
}

// Control flow — reactive conditional rendering
const Page = (props: { items: { id: number; name: string }[]; loggedIn: () => boolean }) => (
  <div>
    <Show when={props.loggedIn()} fallback={<p>Please log in</p>}>
      <For each={props.items} by={item => item.id}>
        {item => <li>{item.name}</li>}
      </For>
    </Show>
  </div>
)

// Props utilities — preserve reactivity
const Button = (props: { class?: string; size?: string; onClick: () => void; children?: any }) => {
  const [local, rest] = splitProps(props, ["class", "size", "children"])
  const merged = mergeProps({ size: "md" }, local)
  const id = createUniqueId()
  return <button id={id} class={cx(["btn", `btn-${merged.size}`, local.class])} {...rest}>{local.children}</button>
}

// Code splitting
const HeavyPage = lazy(() => import("./HeavyPage"))
const LazyApp = () => (
  <Suspense fallback={<div>Loading...</div>}>
    <HeavyPage />
  </Suspense>
)

// Async data boundary — pending / error / empty / data from any AsyncLike source
import type { AsyncLike, Directive } from "@pyreon/core"
declare const todos: AsyncLike<{ id: number; title: string }[]>
const TodoList = () => (
  <Async of={todos} empty="No todos yet." error={(e) => <p>{String(e)}</p>}>
    {(rows) => <ul><For each={rows} by={(r) => r.id}>{(r) => <li>{r.title}</li>}</For></ul>}
  </Async>
)

// Directive composer — compose element behaviours into one ref
const clickOutside = (cb: () => void): Directive => (el) => {
  const h2 = (e: Event) => { if (!el.contains(e.target as Node)) cb() }
  document.addEventListener("mousedown", h2)
  return () => document.removeEventListener("mousedown", h2)
}
const Popover = (props: { close: () => void }) => (
  <div ref={use(clickOutside(props.close))} />
)

// elementRef — one value that is both the ref AND the () => T | null accessor
const Card = () => {
  const cardEl = elementRef<HTMLDivElement>()
  onMount(() => cardEl()?.focus())  // the card is in the page
  return <div ref={cardEl} tabIndex={0} />
}
```

## Exports

| Symbol | Kind | Summary |
| --- | --- | --- |
| [`h`](#h-function) | function | Create a VNode from a component function, HTML tag string, or symbol (Fragment, Portal). |
| [`Fragment`](#fragment-constant) | constant | Symbol used as the type for fragment VNodes that group children without producing a wrapper DOM element. |
| [`onMount`](#onmount-function) | function | Register a callback that runs once, in the browser. |
| [`onUnmount`](#onunmount-function) | function | Register a callback that runs when the component is removed from the DOM. |
| [`onUpdate`](#onupdate-function) | function | Register a callback that runs after the component updates (reactive dependencies change and DOM patches complete). |
| [`onErrorCaptured`](#onerrorcaptured-function) | function | Register an error handler that captures errors thrown by descendant components. |
| [`createContext`](#createcontext-function) | function | Create a static context. |
| [`createReactiveContext`](#createreactivecontext-function) | function | Create a reactive context. |
| [`provide`](#provide-function) | function | Push a context value for all descendant components. |
| [`useContext`](#usecontext-function) | function | Read the nearest provided value for a context. |
| [`Show`](#show-component) | component | Reactive conditional rendering. |
| [`Async`](#async-component) | component | Shows an async source: `pending` until it has data, `error` when it failed without data, `empty` when there is nothing… |
| [`use`](#use-function) | function | Composes element behaviours into a single ref. |
| [`Switch`](#switch-component) | component | Multi-branch conditional rendering. |
| [`Match`](#match-component) | component | A branch inside a `<Switch>`. |
| [`For`](#for-component) | component | Keyed reactive list rendering. |
| [`Suspense`](#suspense-component) | component | Async boundary that shows `fallback` while any `lazy()` component or async component inside is loading — at ANY depth: a… |
| [`ErrorBoundary`](#errorboundary-component) | component | Catches errors of what it encloses in the tree (never of a sibling): what a component throws while it is created, now or… |
| [`lazy`](#lazy-function) | function | Wrap a dynamic import for code splitting. |
| [`Dynamic`](#dynamic-component) | component | Renders a component by reference or string tag name. |
| [`cx`](#cx-function) | function | Combine a class value into a single string. |
| [`useControllableState`](#usecontrollablestate-function) | function | The controlled/uncontrolled state pattern, as one primitive. |
| [`lockScroll`](#lockscroll-function) | function | The ONE scroll lock every package shares. |
| [`useColorMode`](#usecolormode-function) | function | The framework-wide light/dark mode, as an accessor — the ONE source every package reads, so `<PyreonUI>`, charts, flow… |
| [`useLocaleSource`](#uselocalesource-function) | function | The locale and time zone in scope, one source for every package that reads them (`@pyreon/ambient`, and through it… |
| [`splitProps`](#splitprops-function) | function | Split a props object into two parts: the picked keys and the rest. |
| [`mergeProps`](#mergeprops-function) | function | Merge multiple props objects with last-source-wins semantics. |
| [`removeUndefinedProps`](#removeundefinedprops-function) | function | Copy a props object, dropping keys whose DATA value is exactly `undefined` while preserving every getter-shaped… |
| [`createUniqueId`](#createuniqueid-function) | function | Generate a unique string ID ("pyreon-1", "pyreon-2", ...) that is consistent between server and client when called in… |
| [`Portal`](#portal-component) | component | Render children into a DOM element outside the component tree: `document.body`, or the `target` you pass (an element or… |
| [`mapArray`](#maparray-function) | function | Low-level reactive array mapping used internally by `<For>`. |
| [`createRef`](#createref-function) | function | Create a mutable ref object (`{ current: T \| null }`) for holding DOM element references. |
| [`elementRef`](#elementref-function) | function | A single value that is BOTH a ref and the `() => T \| null` accessor element-consuming hooks take (`useElementSize`,… |
| [`nativeCompat`](#nativecompat-function) | function | Mark a Pyreon component as "self-managing" so compat layers (`@pyreon/{react,preact,vue,solid,svelte}-compat`) skip… |
| [`Defer`](#defer-component) | component | Client-side lazy-load a chunk on ONE of three triggers (exactly one is provided): `when` loads once the condition… |
| [`registerErrorHandler / reportError`](#registererrorhandler-reporterror-function) | function | `registerErrorHandler` is the telemetry hook for Sentry/Datadog/custom error reporting — called whenever a component… |
| [`isClient / isServer`](#isclient-isserver-constant) | constant | Re-exported from `@pyreon/reactivity` for convenience — `isServer = typeof document === 'undefined'`, `isClient` its… |
| [`escapeJsonForScript`](#escapejsonforscript-function) | function | Neutralise JSON TEXT for the body of an inline `<script>`: every `<` becomes `\u003C` (so `</script`, `<!--` and… |
| [`defineComponent`](#definecomponent-function) | function | An identity wrapper — returns `fn` unchanged. |
| [`ExtractProps`](#extractprops-type) | type | Extracts the props type from a `ComponentFn`. |
| [`HigherOrderComponent`](#higherordercomponent-type) | type | Typed HOC pattern where `HOP` is the props the HOC adds and `P` is the wrapped component's own props. |
| [`state / state.raw / state.from`](#state-stateraw-statefrom-function-experimental) | function | Plain Mode (experimental subpath `@pyreon/core/plain`): declare reactive state you read and assign like a variable. |
| [`derived / derived.from`](#derived-derivedfrom-function-experimental) | function | Plain Mode (experimental subpath `@pyreon/core/plain`): a value derived from state, read like a variable. |
| [`signalOf`](#signalof-function-experimental) | function | Plain Mode (experimental subpath `@pyreon/core/plain`): the underlying signal of a plain `state` / `derived` binding,… |
| [`UserScope`](#userscope-component) | component | The part of the page that belongs to the signed-in user. |

## API

### `h` `function`

```ts
h<P extends Props>(type: ComponentFn<P> | string | symbol, props: P | null, ...children: VNodeChild[]): VNode
```

Create a VNode from a component function, HTML tag string, or symbol (Fragment, Portal). Low-level API — prefer JSX which compiles to `h()` calls (or `_tpl()` + `_bind()` for template-optimized paths). Children are stored in `vnode.children`; components must merge them via `props.children = vnode.children.length === 1 ? vnode.children[0] : vnode.children`.

**Example**

```tsx
const vnode = h("div", { class: "container" },
  h("h1", null, "Hello"),
  h(Counter, { initial: 0 })
)
```

**Common mistakes**

- `h("div", "text")` — second arg is always props (or null). Text children go in the third+ positions: `h("div", null, "text")`
- `h(MyComponent, { children: <span /> })` — children go as rest args, not a prop: `h(MyComponent, null, <span />)`
- `h("input", { className: "x" })` — use `class` not `className` (Pyreon uses standard HTML attributes)
- `h("input", { onChange: handler })` — use `onInput` for keypress-by-keypress updates (native DOM events)

**See also:** `Fragment` · `Dynamic` · `lazy`

---

### `Fragment` `constant`

```ts
Fragment: symbol, also a JSX tag that takes `key` and `children`
```

Symbol used as the type for fragment VNodes that group children without producing a wrapper DOM element. In JSX, `<>...</>` compiles to `h(Fragment, null, ...)`. Useful when a component needs to return multiple sibling elements. Write `<Fragment key={id}>` when the group needs a key, because `<>` cannot take one.

**Example**

```tsx
// JSX:
<>
  <h1>Title</h1>
  <p>Content</p>
</>

// With a key, inside a list:
{terms.map((term) => (
  <Fragment key={term.id}>
    <dt>{term.name}</dt>
    <dd>{term.meaning}</dd>
  </Fragment>
))}

// h() API:
h(Fragment, null, h("h1", null, "Title"), h("p", null, "Content"))
```

**See also:** `h`

---

### `onMount` `function`

```ts
onMount(fn: () => CleanupFn | void): void
```

Register a callback that runs once, in the browser. `onMount` runs when the new content is in the page: first all its components are set up, then it is inserted, then the hooks run, children before their parents. So an element can take the focus there, and it has its size. Inside `<Suspense>` it waits until the content is shown. The callback can optionally return a cleanup function that runs on unmount — this is the idiomatic pattern for event listeners, timers, and subscriptions. Must be called during component setup (the synchronous function body), not inside effects or async callbacks. In an async component, call it before the first `await`: it runs when the promise has answered and the elements are in the page, and not at all when the component is removed before that.

**Example**

```tsx
const Timer = () => {
  const count = signal(0)

  onMount(() => {
    const id = setInterval(() => count.update(n => n + 1), 1000)
    return () => clearInterval(id)  // cleanup on unmount
  })

  return <div>{count()}</div>
}
```

**Common mistakes**

- Forgetting cleanup: `onMount(() => { const id = setInterval(...) })` leaks the interval. Return cleanup: `return () => clearInterval(id)`
- Using `onMount` + separate `onUnmount` for paired setup/teardown — prefer returning cleanup from `onMount` instead
- Calling `onMount` inside an `effect()` or async callback — it only works during synchronous component setup
- Focusing or measuring in a `ref` callback: the element exists, but it may not be in the page yet, so `focus()` does nothing and its size is 0. Do it in `onMount`: `onMount(() => ref.current?.focus())`
- Reading in the body of a parent or a sibling what a child sets in its `onMount`: all components are set up before the first hook runs. Read it in `onMount`, or as a signal in the JSX

**See also:** `onUnmount` · `onUpdate`

---

### `onUnmount` `function`

```ts
onUnmount(fn: () => void): void
```

Register a callback that runs when the component is removed from the DOM. For paired setup/teardown, prefer returning a cleanup function from `onMount` instead — it co-locates the cleanup with the setup. `onUnmount` is useful when cleanup needs to reference state computed separately from the mount callback.

**Example**

```tsx
onUnmount(() => {
  console.log("Component removed from DOM")
})
```

**See also:** `onMount`

---

### `onUpdate` `function`

```ts
onUpdate(fn: () => void): void
```

Register a callback that runs after the component updates (reactive dependencies change and DOM patches complete). Rarely needed — most update logic belongs in `effect()` or `computed()`. Useful for imperative DOM measurements that need to run after all reactive updates have flushed.

**Example**

```tsx
onUpdate(() => {
  console.log("Component updated, DOM is current")
})
```

**See also:** `onMount` · `onUnmount`

---

### `onErrorCaptured` `function`

```ts
onErrorCaptured(fn: (error: unknown) => boolean | void): void
```

Register an error handler that captures errors thrown by descendant components. Return `false` to prevent the error from propagating further up the tree. Works alongside `ErrorBoundary` for programmatic error handling.

**Example**

```tsx
onErrorCaptured((error) => {
  console.error("Caught:", error)
  return false  // stop propagation
})
```

**See also:** `ErrorBoundary`

---

### `createContext` `function`

```ts
createContext<T>(defaultValue: T): Context<T>
```

Create a static context. `useContext()` returns the value directly (`T`), so it is safe to destructure. Use this for values that do not change after being provided (theme name, locale string, config object). For values that change reactively (mode signal, locale signal), use `createReactiveContext` instead — otherwise consumers capture a stale snapshot at setup time.

**Example**

```tsx
const ThemeCtx = createContext<"light" | "dark">("light")

// Provide:
const App = () => {
  provide(ThemeCtx, "dark")
  return <Child />
}

// Consume:
const Child = () => {
  const theme = useContext(ThemeCtx)  // "dark" — safe to destructure
  return <div class={theme}>...</div>
}
```

**Common mistakes**

- `provide(ThemeCtx, () => modeSignal())` with a static context — the consumer receives the function itself, not the signal value. Use `createReactiveContext` for dynamic values
- Destructuring a reactive context value: `const { mode } = useContext(reactiveCtx)` captures once. Keep the object reference and access lazily
- Calling `useContext` outside a component body — it reads from the component context stack, which only exists during setup

**See also:** `createReactiveContext` · `provide` · `useContext`

---

### `createReactiveContext` `function`

```ts
createReactiveContext<T>(defaultValue: T): ReactiveContext<T>
```

Create a reactive context. `useContext()` returns `() => T` — an accessor that must be called to read the current value. Use this for values that change over time (mode, locale, user). The accessor subscribes to updates when read inside reactive scopes (`effect()`, JSX thunks, `computed()`).

**Example**

```tsx
const ModeCtx = createReactiveContext<"light" | "dark">("light")

// Provide:
const App = () => {
  const mode = signal<"light" | "dark">("dark")
  provide(ModeCtx, () => mode())
  return <Child />
}

// Consume:
const Child = () => {
  const getMode = useContext(ModeCtx)  // () => "dark"
  return <div class={getMode()}>...</div>
}
```

**See also:** `createContext` · `provide` · `useContext`

---

### `provide` `function`

```ts
provide<T>(ctx: Context<T> | ReactiveContext<T>, value: T): void
```

Push a context value for all descendant components. Auto-cleans up on unmount. Must be called during component setup (synchronous function body). Preferred over manual `pushContext`/`popContext`. For reactive values, provide a getter function to a `ReactiveContext`: `provide(ModeCtx, () => modeSignal())`.

**Example**

```tsx
const ThemeCtx = createContext<"light" | "dark">("light")

function App() {
  provide(ThemeCtx, "dark")
  return <Child />
}
```

**Common mistakes**

- `provide(ctx, "static")` for a value that changes — use `createReactiveContext` + `provide(ctx, () => signal())`
- Calling `provide` inside `onMount` or `effect`, or after the component already mounted a child — a component becomes its children's context owner on its FIRST `provide()`, so children mounted before it resolve through the parent and never see the value (dev warns). Call it before building or returning children
- Providing the same context twice in one component — the second `provide` shadows the first for that subtree

**See also:** `createContext` · `createReactiveContext` · `useContext`

---

### `useContext` `function`

```ts
useContext<T>(ctx: Context<T>): T
```

Read the nearest provided value for a context. For static `Context<T>`, returns `T` directly. For `ReactiveContext<T>`, returns `() => T` — must call the accessor to read. Falls back to the default value if no ancestor provides the context.

**Example**

```tsx
const theme = useContext(ThemeContext)  // static: returns T
const getMode = useContext(ModeCtx)    // reactive: returns () => T
```

**See also:** `provide` · `createContext` · `createReactiveContext`

---

### `Show` `component`

```ts
<Show when={condition} fallback={alternative}>{children}</Show>
```

Reactive conditional rendering. Mounts children when `when` is truthy, unmounts and shows `fallback` when falsy. On a re-run that keeps the truthiness, one or several compiled-template children are kept (DOM and an input's value survive); a component child, an `h()` child (a self-closing `<input />`) and several children that include one are rebuilt. `<Switch>` does the same with its picked branch. A compiled `{cond() ? <A /> : <B />}` / `{() => (cond() ? <A /> : <B />)}` child whose branches the compiler can prove pure to evaluate (lowered to `_cond`) keeps ANY branch, a component included, until the truthiness flips. `when` accepts BOTH a value (`when={true}`, `when={signal()}`) and an accessor (`when={() => signal()}`) — the framework normalizes via `typeof === "function"`. The accessor form is required for true reactivity (the framework re-evaluates it on signal change); a bare `when={signal}` reference works because the compiler's signal auto-call rewrites it to `when={signal()}`.

**Example**

```tsx
<Show when={isLoggedIn()} fallback={<LoginForm />}>
  <Dashboard />
</Show>
```

**Common mistakes**

- `{cond() ? <A /> : <B />}` with a branch whose `on*` / `ref` / `key` value reads a signal at render (`onClick={make(x())}`) — it compiles to a rebuilding `_mountSlot`; move the read into the handler (`onClick={() => handle(x())}`)
- `<Show when={items().length}>` — works (truthy check), but be explicit: `<Show when={items().length > 0}>`
- `<Show when={signal}>` (bare reference) — relies on the compiler's signal auto-call to rewrite to `when={signal()}`. Works defensively but use `when={() => signal()}` for explicit accessor semantics across the entire reactive lifecycle.

**See also:** `Switch` · `Match` · `For`

---

### `Async` `component`

```ts
<Async of={source} pending={…} error={(e) => …} empty={…}>{(data) => …}</Async> // or of={[a, b]} with {(a, b) => …}
```

Shows an async source: `pending` until it has data, `error` when it failed without data, `empty` when there is nothing to show, else the content. The content function gets an ACCESSOR per source (`rows()`), is built once, and updates in place when new data arrives, so list rows keep their elements and what was typed in them. Data stays on screen while a reload runs and when it fails; read `error()` of the source to mention that. The accessor never returns null or undefined, and its type says so. `of` also takes an array: the content shows once every source has data, and gets one accessor per source in the same order. `of` is STRUCTURAL: anything with `pending` / `error` / `data` accessors is an `AsyncLike<T>` (`error()` is undefined when nothing failed), so `@pyreon/query` results (`useQueries` too) and hand-rolled sources all work without `@pyreon/core` importing any of them. `empty` covers null/undefined data and an empty array (with several sources: all of them empty arrays). Without `empty`, an empty array goes to the content, so a list that renders its own empty state keeps working, and null/undefined shows nothing. A source that waits for its input, such as a query with `enabled: false`, is pending.

**Example**

```tsx
import { For, type AsyncLike } from '@pyreon/core'

// any source with pending(), error() and data(), e.g. a useQuery() result
declare const todos: AsyncLike<{ id: number; title: string }[]>
declare const user: AsyncLike<{ name: string }>

<Async of={todos} pending="Loading…" empty="No todos yet." error={(e) => <p>{String(e)}</p>}>
  {(rows) => (
    <ul>
      <For each={rows} by={(r) => r.id}>{(r) => <li>{r.title}</li>}</For>
    </ul>
  )}
</Async>

// several sources: one accessor each
<Async of={[user, todos]} error={(e) => <p>{String(e)}</p>}>
  {(me, rows) => <p>{me().name} has {rows().length} todos</p>}
</Async>
```

**Common mistakes**

- Reading the accessor OUTSIDE the JSX of the content: `{(rows) => rows().length > 3 ? <A /> : <B />}` and `{(rows) => { const first = rows()[0]; … }}` run the whole function again on new data and rebuild the content, as any `{() => …}` does. Read it inside the JSX (`<p>{rows().length}</p>`, `<For each={rows} …>`) and only that place updates
- `rows.map(…)` or `{user.name}`: the parameter is an accessor. Call it (`user().name`), or hand it to `<For each={rows}>` as it is
- `of={todos.data()}`: `of` takes the source itself, `of={todos}`; development throws and says so
- Omitting `error`: a failed first load then shows nothing and warns ONCE in development. An `<ErrorBoundary>` does not show it: the source reports the error and does not throw it. Pass `error={(e) => …}`
- Passing `empty` and expecting it for `0`, `false`, `""`, an array of empty arrays (a week without events, `useQueries` over empty lists) or an object with an empty list inside (`{ pages: [] }` of `useInfiniteQuery`): those are data. Put a `<Show>` with a `fallback` into the content
- A query with `enabled: false` in `of`: it is pending until it is switched on, so `pending` stays on screen. Wrap it: `<Show when={() => userId() !== null} fallback="Choose a user."><Async …></Show>`
- Expecting a default for `pending`: it renders nothing, so the framework never puts English into your UI

**See also:** `Show` · `For` · `Switch` · `ErrorBoundary` · `Suspense`

---

### `use` `function`

```ts
use<T extends Element>(...directives: DirectiveEntry<T>[]): RefCallback<T>
```

Composes element behaviours into a single ref. A `Directive` is a plain `(el) => cleanup | void` function, so attaching N behaviours costs one attribute instead of a ref declaration, N hook calls and a ref attach. Nothing here is special-cased by the compiler or the renderer — `use()` returns an ordinary `RefCallback`, which the runtime already invokes with the element on mount and `null` on unmount. Cleanups run in REVERSE attach order (LIFO), so a directive whose setup depends on an earlier one tears down first. Falsy entries are skipped, so a directive can be applied conditionally inline. Behaviour bundles are plain arrays: `use(...dialogBehaviours, autoFocus)`.

**Example**

```tsx
const clickOutside = (cb: () => void): Directive => (el) => {
  const h = (e: Event) => { if (!el.contains(e.target as Node)) cb() }
  document.addEventListener('mousedown', h)
  return () => document.removeEventListener('mousedown', h)
}

<div ref={use(autoFocus, clickOutside(close), hotkey({ Escape: close }))} />
```

**Common mistakes**

- Returning a cleanup from a directive and expecting it on EVERY render — it runs on unmount (or before a re-attach), not per reactive update. A directive attaches once per element.
- Passing `use(...)` to something other than `ref` — it is a ref callback, not a prop object; it does not spread.
- Assuming a second attach stacks behaviours — a re-attach without an intervening detach tears the previous registration down FIRST, so listeners cannot pile up (leak class D).
- Writing a directive that captures a value at attach time and expecting it to track — a directive receives the element, not a reactive scope. Read a signal inside the event handler, or pass an accessor.

**See also:** `createRef` · `Ref`

---

### `Switch` `component`

```ts
<Switch fallback={default}>{Match children}</Switch>
```

Multi-branch conditional rendering. Renders the first `<Match>` child whose `when` prop is truthy. If no match, renders the `fallback`. More readable than nested `<Show>` for multi-way conditions. A `<Match>` can also come from a list (`{tabs().map((tab) => <Match …>)}`), a fragment or a condition (`{isAdmin() && <Match …>}`); the first one in document order wins, the same on the server and after hydration.

**Example**

```tsx
<Switch fallback={<p>Unknown status</p>}>
  <Match when={status() === "loading"}>
    <Spinner />
  </Match>
  <Match when={status() === "error"}>
    <ErrorDisplay />
  </Match>
  <Match when={status() === "success"}>
    <Results />
  </Match>
</Switch>
```

**Common mistakes**

- Putting `<For>`, an element or a component of your own around the `<Match>` — `<Switch>` does not look into them and shows its `fallback` (a warning in development names it). Write the list with `.map()`

**See also:** `Match` · `Show`

---

### `Match` `component`

```ts
<Match when={condition}>{children}</Match>
```

A branch inside a `<Switch>`. Renders its children when `when` is truthy and it is the first truthy `<Match>` in the parent `<Switch>`. Stands in the `<Switch>` itself, or there in a list, a fragment or an expression, but not inside another element or component. `when` accepts both a value and an accessor (same normalization as `<Show>`).

**Example**

```tsx
<Switch>
  <Match when={tab() === "home"}><Home /></Match>
  <Match when={tab() === "settings"}><Settings /></Match>
</Switch>
```

**See also:** `Switch` · `Show`

---

### `For` `component`

```ts
<For each={items} by={keyFn}>{renderFn}</For>
```

Keyed reactive list rendering. Uses the `by` prop (not `key`) for the key function because JSX extracts `key` as a special VNode reconciliation prop. The render function receives each item (no index). Internally uses an LIS-based reconciler for minimal DOM mutations when the list changes.

**Example**

```tsx
const items = signal([
  { id: 1, name: "Apple" },
  { id: 2, name: "Banana" },
])

<For each={items()} by={item => item.id}>
  {(item, index) => <li>{item.name}</li>}
</For>
```

**Common mistakes**

- `<For each={list}>` with a value read once (a destructured array, `items.peek()`) — the list never updates; pass the signal itself (`each={items}`) or a call the compiler tracks (`each={items()}`)
- `<For each={items()} key={...}>` — use `by` not `key` (JSX reserves `key` for VNode reconciliation)
- `{items().map(...)}` without a `key` on each row — an unkeyed `.map()` re-creates every row on each change; use `<For by>` (or give each row a `key`)
- `<For each={items()} by={index}>` — using array index as key defeats the reconciler; use a stable identity like `item.id`

**See also:** `Show` · `mapArray`

---

### `Suspense` `component`

```ts
<Suspense fallback={loadingUI}>{children}</Suspense>
```

Async boundary that shows `fallback` while any `lazy()` component or async component inside is loading — at ANY depth: a still-loading descendant registers with the NEAREST boundary through context. While it waits, the content stays mounted off-screen (not torn down), so the descendant's ancestors keep their DOM and state and set up once; a descendant that starts loading after the boundary resolved brings the fallback back the same way. SSR mode streams the fallback immediately and swaps in the resolved content when ready (30s timeout); hydration never shows the fallback over server content. Nested Suspense boundaries are independent — an inner boundary resolving does not affect the outer.

**Example**

```tsx
const LazyPage = lazy(() => import("./HeavyPage"))

<Suspense fallback={<div>Loading...</div>}>
  <LazyPage />
</Suspense>
```

**See also:** `lazy` · `ErrorBoundary`

---

### `ErrorBoundary` `component`

```ts
<ErrorBoundary fallback={(err, reset) => VNodeChild}>{children}</ErrorBoundary>
```

Catches errors of what it encloses in the tree (never of a sibling): what a component throws while it is created, now or later; what fails in a later update (an expression in JSX, an attribute, a `<Show>` condition, a list, an `effect` of a component, a `computed`, for which every boundary around a reader shows its fallback); and what an `onMount` hook throws. NOT an event handler, a `subscribe()` listener, `onUnmount` or another cleanup, or an `effect` made outside a component. Several parts that fail in one update give one fallback and one report, with the first error. What fails in content that is out of view (a `<Transition>` that leaves, a hidden `<KeepAlive>`) is reported and does not replace the page. Also receives a `<Defer>` chunk that fails to load and an async component that rejects, whenever that happens. An error thrown while the boundary already shows its fallback (the fallback threw) goes to the next boundary out. `redirect()` and `notFound()` from `@pyreon/router` are flow control and pass through to the boundary outside (`NotFoundBoundary` takes `notFound()`). It also works during a SERVER render (string and stream): the fallback renders in the failed part's place, the rest of the page is unchanged, the error is reported once per request (`registerErrorHandler`, the handler's `onError`, the server log), and nothing the failed children rendered or registered (`useHead`, `provide`) is kept. Status: a route's own error page (`errorComponent`) answers 500, a `NotFoundBoundary` 404, any other boundary keeps the page's status. A stream holds a boundary's children back only until the shell's next real wait (an awaited async child); after that release a failure leaves the component out in place until the children finish, then an inline script swaps the boundary's whole range for the fallback (the document ends as string mode renders it, and hydration adopts the fallback). Such a page is never kept as the page: it answers `Cache-Control: no-store` when the fallback showed before its headers (string mode always; stream mode before the first chunk), zero's ISR does not store it and prerendering fails that path. In production the server fallback receives a generic `Error`, never the thrown one, so no detail reaches the HTML. Hydration adopts the server fallback (the boundary starts in its error state, no mismatch, the failed children are not re-run) and `reset()` renders the children in the browser. The `fallback` receives the caught error (typed `unknown`) and a `reset()` function — calling `reset()` clears the error and re-renders children. Without an ErrorBoundary, uncaught errors propagate to the nearest `registerErrorHandler` or crash the app. There is no `onCatch` prop — for logging/telemetry, log inside `fallback` or use `registerErrorHandler`.

**Example**

```tsx
<ErrorBoundary
  fallback={(err, reset) => (
    <div>
      <p>Error: {String(err)}</p>
      <button onClick={reset}>Retry</button>
    </div>
  )}
>
  <App />
</ErrorBoundary>
```

**Common mistakes**

- Passing an `onCatch` prop — it does not exist. `fallback` is the only prop (besides children); log the error inside it or via `registerErrorHandler`
- Reading `err.message` directly — `err` is typed `unknown`; narrow it (`err instanceof Error ? err.message : String(err)`) or `String(err)`
- Branching on the error type in `fallback` for a SERVER-rendered page in production (`err instanceof AuthError`): the server fallback receives a generic `Error` there, so the thrown value never reaches the HTML. Decide such cases in a loader instead
- Wrapping a `redirect()` / `notFound()` in an ErrorBoundary to catch it — they pass through; use `NotFoundBoundary` for `notFound()`, and throw `redirect()` from a loader

**See also:** `Suspense` · `registerErrorHandler`

---

### `lazy` `function`

```ts
lazy(loader: () => Promise<{ default: ComponentFn }>): LazyComponent & { preload: () => Promise<void> }
```

Wrap a dynamic import for code splitting. Returns a component that integrates with `Suspense` — the parent Suspense boundary shows its fallback until the import resolves. The loader is NOT called by `lazy()` itself: the chunk is requested on first use (the first render, a `Suspense` / SSR / hydration loading check, or `preload()`, which starts it early and returns a promise that settles when the load has). The loaded component is cached after first resolution. A FAILED load is retried: the render that meets the failure throws it (so an `ErrorBoundary` shows its fallback), and the next use — the boundary's `reset()`, a later mount, the next server request — calls the loader again (a chunk a deploy removed keeps failing until the page reloads). In the browser every place that waited for a load shares its failure: each shows it, and none of those renders calls the loader again. A lazy first rendered inside another lazy's chunk starts loading only after that chunk renders — `preload()` it to fetch both at once. Takes no options; `@pyreon/router`'s `lazy(loader, { loading, error })` is a different function for route components. On the SERVER a still-loading lazy is WAITED for like an async component: `renderToStream` resolves it inside the Suspense boundary after flushing the fallback, and `renderToString` renders the loaded content. The loader runs outside of the request, because the chunk is loaded once for all requests. If the client chunk has not landed when hydration reaches it, the server nodes are KEPT in place and hydrated once it lands (node identity, focus and typed input survive); preloading only makes the page interactive sooner. A lazy mounted while loading renders its component once the chunk lands, with or without a `Suspense`.

**Example**

```tsx
const Settings = lazy(() => import("./pages/Settings"))

// Use in JSX (wrap with Suspense):
<Suspense fallback={<Spinner />}>
  <Settings />
</Suspense>
```

**Common mistakes**

- Expecting a module-level `lazy()` to prefetch its chunk — nothing loads until the component renders. Call `Settings.preload()` (on hover, on idle) to start it early
- Passing an options object (`lazy(load, { loading })`) — that is `@pyreon/router`'s route `lazy`; use `<Suspense fallback>` and `<ErrorBoundary>` around a core `lazy`

**See also:** `Suspense` · `Dynamic`

---

### `Dynamic` `component`

```ts
<Dynamic component={comp} {...props} />
```

Renders a component by reference or string tag name. Useful when the component to render is determined at runtime (tab panels, plugin systems, polymorphic containers). When `component` changes, the previous component unmounts and the new one mounts.

**Example**

```tsx
const components = { home: HomePage, about: AboutPage }
const current = signal("home")

<Dynamic component={components[current()]} />
```

**See also:** `lazy` · `h`

---

### `cx` `function`

```ts
cx(value: ClassValue): string
```

Combine a class value into a single string. Takes ONE `ClassValue` — a string, boolean (falsy ignored), object (`{ active: true }`), or (possibly nested) array. To combine multiple values, pass them as an ARRAY (`cx(["btn", active && "on"])`), not as separate arguments — `cx` is single-arg. The `class` prop on JSX elements already accepts `ClassValue` directly, so explicit `cx()` is only needed when building class strings outside JSX.

**Example**

```tsx
cx(["foo", "bar"])                       // "foo bar"
cx(["base", isActive && "active"])       // conditional
cx({ base: true, active: isActive() })   // object syntax
cx(["a", ["b", { c: true }]])            // nested arrays

// class prop accepts ClassValue directly:
<div class={["base", cond && "active"]} />
```

**Common mistakes**

- Calling `cx("a", "b")` with multiple arguments — `cx` takes ONE `ClassValue`. Wrap in an array: `cx(["a", "b"])`

**See also:** `splitProps` · `mergeProps`

---

### `useControllableState` `function`

```ts
useControllableState<T>(options: { value: () => T | undefined; defaultValue: T; onChange?: (value: T) => void }): [() => T, (next: T | ((prev: T) => T)) => void]
```

The controlled/uncontrolled state pattern, as one primitive. Returns a `[getter, setter]` pair that reads an external `value` prop when one is supplied and falls back to internal signal state when it is not, calling `onChange` on every write either way. `value` MUST be a getter (`() => own.checked`) so the controlled prop is read lazily inside reactive scopes — an eager read captures it once and the component stops tracking the owner. Every component with a `checked`/`value`/`open`-style prop needs this; it lives beside `splitProps` because it is a props primitive, not a hook (it owns no lifecycle). Re-exported from `@pyreon/hooks` for back-compat.

**Example**

```tsx
const Switch = (props: { checked?: boolean; onChange?: (v: boolean) => void; children?: VNodeChild }) => {
  const [own, rest] = splitProps(props, ["checked", "onChange", "children"])
  const [checked, setChecked] = useControllableState({
    value: () => own.checked,
    defaultValue: false,
    onChange: own.onChange,
  })
  return <button type="button" role="switch" aria-checked={checked()} onClick={() => setChecked(!checked())} {...rest}>{own.children}</button>
}
```

**Common mistakes**

- Passing a VALUE instead of a getter — `value: own.checked` reads once at setup and freezes; it must be `value: () => own.checked`
- Hand-rolling `const isControlled = props.value !== undefined` + a parallel signal — that is exactly this primitive, and the hand-rolled version usually forgets to call `onChange` in the uncontrolled branch
- Writing to the setter and expecting a CONTROLLED component to update itself — it will not; the owner decides. The setter only reports via `onChange`
- Assuming `defaultValue` still applies once `value` is supplied — controlled wins for the whole lifetime of the component

**See also:** `splitProps` · `mergeProps`

---

### `lockScroll` `function`

```ts
lockScroll(element?: HTMLElement | null): () => void
```

The ONE scroll lock every package shares. `lockScroll()` takes a hold on the PAGE (`overflow: hidden` on `<body>` and `<html>`, `<body>` padded by the scrollbar width); `lockScroll(el)` holds one element's `overflow`. Holds are counted per target: the first saves the target's inline styles, the last release restores them, and each returned release function releases its own hold once. `@pyreon/hooks` `useScrollLock` and `@pyreon/elements` `useOverlay({ type: 'modal' })` both go through it, so a closing modal never unlocks the page under another dialog. No-op on the server.

**Example**

```tsx
import { lockScroll } from '@pyreon/core'

let release: (() => void) | null = null
const open = () => { release ??= lockScroll() }
const close = () => { release?.(); release = null }
```

**Common mistakes**

- Writing `document.body.style.overflow = 'hidden'` / `''` by hand — it clobbers every other owner's lock and the value the page had; take a hold instead
- Taking the hold when a modal MOUNTS rather than when it OPENS — a closed modal then blocks page scrolling for as long as it is on the page
- Dropping the release function — the page stays locked; release it on close AND on unmount

**See also:** `useScrollLock`

---

### `useColorMode` `function`

```ts
useColorMode(): () => 'light' | 'dark'  // + provideColorMode(mode), <ColorModeProvider mode>, systemColorMode()
```

The framework-wide light/dark mode, as an accessor — the ONE source every package reads, so `<PyreonUI>`, charts, flow and the code editor agree. Resolution, nearest first: a `<ColorModeProvider mode>` / `provideColorMode(mode)` above the component (`<PyreonUI mode>` calls it), else the page's scheme (the CSS `color-scheme` `<html>` declares, when it names exactly one — a site's own theme toggle), else `prefers-color-scheme`; light on the server. `mode` is `'light'`, `'dark'` or `'system'`, or an accessor over one. `systemColorMode()` is the page/OS half alone, a document-lifetime singleton. On native a literal `mode` is a compile-time scope; a reactive one follows the platform scheme.

**Example**

```tsx
import { ColorModeProvider, useColorMode } from '@pyreon/core'

const Badge = () => {
  const mode = useColorMode()
  return <span class={() => (mode() === 'dark' ? 'badge-dark' : 'badge-light')}>new</span>
}

<ColorModeProvider mode="dark">
  <Badge />
</ColorModeProvider>
```

**Common mistakes**

- Calling `useColorMode()()` once at setup — it returns an ACCESSOR; read it inside JSX, an effect or a computed so a flip re-renders
- Adding a separate mode prop to each library component — `<PyreonUI mode>` or `<ColorModeProvider mode>` sets it for everything below; a component that takes its own mode prop should treat it as an override of `useColorMode()`, not the source
- Reading `matchMedia('(prefers-color-scheme: dark)')` directly — it ignores both an app's pinned mode and the page's declared `color-scheme`
- Calling it in an event handler, a timer or after an `await` — no component is active there, so it returns the mode of the page and the system, not a provider's (dev warns once); call it in setup and call the accessor in the handler

**See also:** `createReactiveContext` · `provide`

---

### `useLocaleSource` `function`

```ts
useLocaleSource(): LocaleSource | undefined  // + provideLocaleSource(source)
```

The locale and time zone in scope, one source for every package that reads them (`@pyreon/ambient`, and through it `@pyreon/format`, `@pyreon/time` and `@pyreon/calendar`). A `LocaleSource` is a set of optional, read-only accessors, `locale` and `timeZone`: it says which locale is in scope, and changing it stays with its owner. Whoever owns the locale provides it with `provideLocaleSource(source)` (zero's i18n routing, `<I18nProvider>` and `@pyreon/ambient`'s `provideLocale` / `provideTimeZone` do); readers treat every field as optional and keep their own default when it is absent, so each package still works alone and none depends on another. `locale` and `timeZone` are checked where they are provided, so every reader gets the same valid value: tags are canonical (`de_DE` reads as `'de-DE'`), a malformed tag reads as `'en'` and an unknown or empty zone as `'UTC'`, with a development warning. A nested provider merges over the outer one: an absent field is inherited. Owner-based on the client and request-scoped on a server: provide the same locale on both sides. Web-only: native apps use the host locale.

**Example**

```tsx
import { provideLocaleSource, useLocaleSource } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

const lang = signal('de')
// in the component that owns the locale
provideLocaleSource({ locale: lang })

// anywhere below
const Price = (props: { value: number }) => {
  const source = useLocaleSource()
  return <span>{() => props.value.toLocaleString(source?.locale?.() ?? 'en')}</span>
}
```

**Common mistakes**

- Calling `useLocaleSource()` in an event handler — it reads context; capture it in the component setup and call its accessors later
- Reading `navigator.language` for a value the server also renders — the server cannot see it, so hydration mismatches; provide the locale on both sides and read the source

**See also:** `useColorMode` · `provide`

---

### `splitProps` `function`

```ts
splitProps<T, K extends keyof T>(props: T, keys: K[]): [Pick<T, K>, Omit<T, K>]
```

Split a props object into two parts: the picked keys and the rest. Both halves preserve signal reactivity — reads through either half still track the original reactive prop getters. This is the Pyreon replacement for `const { x, ...rest } = props` destructuring, which captures values once and loses reactivity.

**Example**

```tsx
const Button = (props: { class?: string; onClick: () => void; children: VNodeChild }) => {
  const [local, rest] = splitProps(props, ["class", "children"])
  return <button class={cx(["btn", local.class])} {...rest}>{local.children}</button>
}
```

**Common mistakes**

- `const { class: cls, ...rest } = props` — destructuring captures once, loses reactivity. Use `splitProps(props, ["class"])`
- Passing a non-props object — `splitProps` relies on reactive getter descriptors that the compiler creates on props objects
- Forgetting that symbol-keyed props are preserved — `splitProps` uses `Reflect.ownKeys` so symbols (like `REACTIVE_PROP`) survive
- Calling `props.hasOwnProperty(k)` or `props.toString()` — a component that receives ANY reactive (compiler-wrapped) prop gets a NULL-prototype props object, while a component with only static props gets the plain object it was passed; the prototype depends on the call site. Use `Object.hasOwn(props, k)` or `k in props`, and `String(props.x)`. The `*-compat` layers restore `Object.prototype` before third-party code sees props

**See also:** `mergeProps` · `cx`

---

### `mergeProps` `function`

```ts
mergeProps<T extends object[]>(...sources: T): MergedProps<T>
```

Merge multiple props objects with last-source-wins semantics. Reads are lazy — the merged object delegates to the source objects via getters, so signal reactivity is preserved. Commonly used to inject default props: `mergeProps({ size: "md" }, props)`. Forces `configurable: true` on copied descriptors to prevent "Cannot redefine property" errors.

**Example**

```tsx
const Button = (props: { size?: string; variant?: string }) => {
  const merged = mergeProps({ size: "md", variant: "primary" }, props)
  return <button class={`btn-${merged.size} btn-${merged.variant}`} />
}
```

**Common mistakes**

- `Object.assign({}, defaults, props)` — loses reactivity. Use `mergeProps(defaults, props)` instead
- `mergeProps(props, defaults)` — wrong order. Defaults go FIRST, actual props last (last source wins)

**See also:** `splitProps` · `cx`

---

### `removeUndefinedProps` `function`

```ts
removeUndefinedProps<T>(props: T): { [K in keyof T as T[K] extends undefined ? never : K]: T[K] }
```

Copy a props object, dropping keys whose DATA value is exactly `undefined` while preserving every getter-shaped (reactive) prop verbatim. The descriptor-aware filter a prop-forwarding HOC runs before `mergeProps`: an `undefined` consumer prop must not shadow a default, but a compiler-emitted reactive prop must survive with its subscription intact. Copies property descriptors (never values) — a value-copy would fire each getter at setup time and collapse the live signal to a static snapshot. `null` / `0` / `""` / `false` are kept; only `undefined` data props are dropped, and getter descriptors are always kept (cannot peek without firing).

**Example**

```tsx
const filtered = removeUndefinedProps(props) // undefined keys gone, getters live
const merged = mergeProps(defaults, filtered)
```

**Common mistakes**

- `result[key] = props[key]` to filter — fires getter-shaped reactive props, collapsing the subscription. Use this helper (it copies descriptors)
- Expecting `null` / `0` / `false` to be dropped — only `undefined` data values are removed
- Calling on `undefined` — `Object.getOwnPropertyDescriptors(undefined)` throws; guard the input

**See also:** `mergeProps` · `splitProps` · `makeReactiveProps`

---

### `createUniqueId` `function`

```ts
createUniqueId(): string
```

Generate a unique string ID ("pyreon-1", "pyreon-2", ...) that is consistent between server and client when called in the same order. Hydration-stable — the server counts per request, so every request restarts at 1; an island hydrates in its own namespace (`pyreon-i1-…`) that the server writes to `data-id-prefix`, so a component in an island gets the id it was rendered with. The content of a `<Portal>`, which the server does not render, has its own too (`pyreon-p1-…`). It holds while the components that call it render in the same order on both sides (the synchronous page render and each island do); a streamed Suspense boundary that resolves out of order is the exception. Make an id in the body of the component, `const id = createUniqueId()`, not inside the JSX: an id that is asked for in the JSX can differ between server and browser. Use for `id`/`for`/`aria-*` attribute pairing in components.

**Example**

```tsx
const LabeledInput = (props: { label: string }) => {
  const id = createUniqueId()
  return (
    <>
      <label for={id}>{props.label}</label>
      <input id={id} />
    </>
  )
}
```

**See also:** `splitProps`

---

### `Portal` `component`

```ts
<Portal target?={element | () => element}>{children}</Portal>
```

Render children into a DOM element outside the component tree: `document.body`, or the `target` you pass (an element or a shadow root, or a function that returns it when the Portal mounts). Useful for modals, tooltips, and overlays that need to escape parent overflow/z-index stacking contexts. Context values from the Portal source tree are preserved. The server renders nothing for a Portal and does not run its content; hydration mounts it in the browser.

**Example**

```tsx
<Portal>
  <div class="modal-overlay">
    <div class="modal">Content</div>
  </div>
</Portal>

// An element of your own, looked up when the Portal mounts:
<Portal target={() => document.getElementById('modals')}><Toolbar /></Portal>
```

**Common mistakes**

- `target={document.body}` in a component that also renders on the server — the prop is evaluated before the Portal exists and throws "document is not defined". Leave `target` out, or pass a function
- A `target` function whose element is not in the document yet, e.g. one created by the same first render as the Portal — the Portal renders nothing. Put the element in `index.html`, or open the Portal later
- Relying on `useHead()` or a query inside a Portal for the server response — the content first runs in the browser. Put it outside the Portal

**See also:** `Dynamic`

---

### `mapArray` `function`

```ts
mapArray<T, U>(source: () => T[], getKey: (item: T) => string | number, map: (item: T) => U): () => U[]
```

Low-level reactive array mapping used internally by `<For>`. Maps a reactive array through a transform, caching results per KEY so unchanged items reuse their mapped value. Takes THREE args — the source accessor, a `getKey` identity function, and the `map` transform. Prefer `<For>` in JSX — use `mapArray` only when you need a reactive derived array outside of rendering.

**Example**

```tsx
const items = signal([{ id: 1, n: 2 }, { id: 2, n: 3 }])
const doubled = mapArray(() => items(), (item) => item.id, (item) => item.n * 2)
// doubled() → [4, 6] — updates reactively, keyed by id
```

**Common mistakes**

- Omitting the `getKey` argument — `mapArray` requires 3 args (source, getKey, map); without a key function it cannot cache per-item across updates

**See also:** `For`

---

### `createRef` `function`

```ts
createRef<T>(): Ref<T>
```

Create a mutable ref object (`{ current: T | null }`) for holding DOM element references. Pass as the `ref` prop on JSX elements — the runtime sets `.current` after mount and clears it on unmount. Callback refs (`(el: T | null) => void`) are also supported via `RefProp<T>`.

**Example**

```tsx
const inputRef = createRef<HTMLInputElement>()
onMount(() => inputRef.current?.focus())
return <input ref={inputRef} />
```

**See also:** `onMount`

---

### `elementRef` `function`

```ts
elementRef<T = HTMLElement>(): ElementRef<T>
```

A single value that is BOTH a ref and the `() => T | null` accessor element-consuming hooks take (`useElementSize`, `useClickOutside`, `useDraggable`, and ten others across `@pyreon/hooks`/`@pyreon/dnd`). The runtime already invokes a function ref as `ref(el)` on mount and `ref(null)` on unmount, so `elementRef` reads that call shape directly: called WITH an argument means SET (a ref attach/detach), called with NO argument means READ (the accessor hooks want). Without it, wiring N hooks to one element costs three touchpoints (a local variable, a hand-written `() => el` thunk per hook, a callback ref wiring the local back) — `elementRef` collapses that to two, and N hooks on the same element add none of them. `.current` is kept so it drops into code written against `createRef`.

**Example**

```tsx
import { elementRef } from '@pyreon/core'
import { useElementSize } from '@pyreon/hooks'

function Card() {
  const el = elementRef<HTMLDivElement>()
  const size = useElementSize(el)   // el IS the () => T | null accessor
  return <div ref={el}>{size().width}px</div>
}
```

**Common mistakes**

- Using `elementRef` where TWO different elements are involved — it is one value FOR one element; a second element needs its own `elementRef()`, not a second read of the same one.
- Treating `null` as a "no value yet" read — `null` is a legal SET (exactly what unmount passes). The discriminator is `undefined` (zero-arg call), not truthiness — `el()` reads, `el(null)` still writes.
- Passing `elementRef()` to a hook that expects a PLAIN `T | null` value instead of an accessor — it is callable, not a value; hooks that take `() => T | null` (the convention every element-consuming hook in `@pyreon/hooks`/`@pyreon/dnd` follows) accept it directly, a hook expecting a raw element needs `el()`.
- Re-declaring a local `let` + manual thunk alongside `elementRef` "to be safe" — that reintroduces the exact three-touchpoint duplication `elementRef` exists to remove.

**See also:** `createRef` · `use`

---

### `nativeCompat` `function`

```ts
<T>(fn: T) => T
```

Mark a Pyreon component as "self-managing" so compat layers (`@pyreon/{react,preact,vue,solid,svelte}-compat`) skip their wrapping and route the component through Pyreon's mount path. Use on every `@pyreon/*` JSX component whose setup body uses `provide()` / lifecycle hooks / signal subscriptions, and on your own Pyreon components. In a React or Preact app an unmarked body runs again with each render: its hooks and effects start again, and a signal made in it goes back to its first value. A marked one runs once. In a Vue, Solid or Svelte app every child, marked or not, is mounted again when its parent renders again, so keep state that has to last outside of it. Idempotent; non-function inputs pass through unchanged. The marker is a registry symbol (`Symbol.for("pyreon:native-compat")`), so framework and compat sides share it without an import dependency between them. The compat layers read it through `isNativeCompat()` from `@pyreon/core/compat`, an internal subpath with no semver promise.

**Example**

```tsx
// In a framework package:
export const RouterView = nativeCompat(function RouterView(props) {
  provide(RouterContext, ...)
  return <div>{children}</div>
})
```

**Common mistakes**

- Forgetting to mark a new framework JSX export — in a React or Preact app its body runs again with each render, so `onMount()` runs again and a signal made in the body loses its value.
- Marking a component written for the framework of the layer, with `useState`, `ref()` or `createSignal` — it is SUPPOSED to be wrapped (that's how it gets re-render-on-state-change semantics), and the hooks of the layer fail in a marked component.

**See also:** `createContext` · `provide`

---

### `Defer` `component`

```ts
<Defer chunk={() => import('./X')} when={boolean | (() => boolean)} | on='visible'|'idle' fallback? rootMargin?>{(Component) => VNodeChild}</Defer>
```

Client-side lazy-load a chunk on ONE of three triggers (exactly one is provided): `when` loads once the condition becomes truthy (the modal-open pattern) and, like `<Show when>`, takes a value or an accessor — `when={open}` with a component-local signal/computed, `when={open()}` and `when={() => open()}` are all reactive; `on="visible"` loads when the wrapper scrolls into the viewport (`IntersectionObserver`, `rootMargin` default `'200px'` so it's typically ready before the user scrolls to it); `on="idle"` loads during browser idle time (`requestIdleCallback`, falling back to `setTimeout(1)`). The chunk fetch fires EXACTLY ONCE per `Defer` instance — a `when` accessor oscillating true/false/true does not re-fetch. Two authoring forms: the EXPLICIT render-prop form shown above (works everywhere), and an INLINE JSX form (`<Defer when={x}><Modal/></Defer>`) that `@pyreon/compiler`'s `transformDeferInline` rewrites into the explicit form at BUILD time — the inline form requires `@pyreon/vite-plugin`; without it, `Defer` throws a clear dev-mode error naming the fix. `fallback` renders while the chunk loads (default `null`). A chunk-load failure (offline, a deploy replaced the hashed file) goes to the enclosing `<ErrorBoundary>` like any other render error — on mount or on a later load — so its fallback and `reset()` (which remounts the `Defer` and retries) handle it; with no boundary it is reported to `registerErrorHandler`, dev-logged, and the slot renders nothing.

**Example**

```tsx
// Signal-driven (modal) — explicit form:
<Defer chunk={() => import('./ConfirmDeleteModal')} when={open} fallback={<Spinner/>}>
  {Modal => <Modal onClose={() => setOpen(false)} />}
</Defer>

// Viewport-driven (below-fold), with @pyreon/vite-plugin — inline form:
<Defer on="visible">
  <Comments postId={id} />
</Defer>
```

**Common mistakes**

- Using the inline JSX form WITHOUT `@pyreon/vite-plugin` enabled — the compiler pass that rewrites `<Defer on="visible"><Comments/></Defer>` into the chunk-prop form never runs, so `Defer` throws a clear "`<Defer>` has no `chunk` prop" error the moment the trigger fires; use the explicit render-prop form instead in a non-Vite build
- Expecting the chunk to re-fetch when a `when` accessor flips false then true again — it loads exactly once per mounted `Defer`; unmount and remount the `<Defer>` itself if you need a fresh fetch
- Forgetting the module needs a `default` export — `Defer` accepts either `{ default: Component }` or a bare `ComponentFn`, matching `lazy()`'s contract; a module with neither dev-warns and renders nothing

**See also:** `lazy` · `Suspense` · `ErrorBoundary`

---

### `registerErrorHandler / reportError` `function`

```ts
registerErrorHandler(handler: (ctx: ErrorContext) => void) => () => void · reportError(ctx: ErrorContext) => void
```

`registerErrorHandler` is the telemetry hook for Sentry/Datadog/custom error reporting — called whenever a component throws in ANY lifecycle phase (setup/render/mount/unmount) OR an `effect()` of `@pyreon/reactivity` throws, or a computed, a binding or a `subscribe()` listener throws in an update, also when an `<ErrorBoundary>` takes it (bridged via a `globalThis.__pyreon_report_error__` sink, since reactivity can't depend on core). Returns an unregister function; multiple handlers can be registered simultaneously (all fire). `redirect()` and `notFound()` from `@pyreon/router` are answers of a page, not errors: no handler gets them. The `ErrorContext` passed to your handler carries `component`/`phase`/`error`/`timestamp`/`props`, plus (dev-only, tree-shaken in production) `reactiveTrace` — the last ~50 signal writes leading up to the error, answering "what reactive state changed in the run-up?" for free. `reportError` is the lower-level function the RUNTIME calls to dispatch a caught error through the registered handlers — call it directly only from custom framework-adjacent code (a hand-rolled error boundary, a compat-layer bridge) that catches an error the normal mount pipeline won't see.

**Example**

```tsx
import { registerErrorHandler } from '@pyreon/core'
import * as Sentry from '@sentry/browser'

registerErrorHandler((ctx) => {
  Sentry.captureException(ctx.error, {
    extra: { component: ctx.component, phase: ctx.phase, reactiveTrace: ctx.reactiveTrace },
  })
})
```

**Common mistakes**

- Registering more than one handler and expecting only the LAST one to run — every registered handler fires for every error; deduplicate reporting inside your own handler if you register from multiple places
- Expecting `ctx.reactiveTrace` to be populated in production — it is dev-only by design (the recorder tree-shakes out of prod bundles for zero cost); do not branch production telemetry logic on its presence
- Calling `reportError` from ordinary application code instead of just throwing — a thrown error inside a component/effect ALREADY reaches every registered handler via the normal mount/effect error paths; `reportError` is for framework-adjacent code catching an error OUTSIDE those paths

**See also:** `ErrorBoundary` · `onErrorCaptured`

---

### `isClient / isServer` `constant`

```ts
isClient: boolean · isServer: boolean
```

Re-exported from `@pyreon/reactivity` for convenience — `isServer = typeof document === 'undefined'`, `isClient` its inverse. Plain runtime constants evaluated ONCE at module load (not an export-condition fold), so they work correctly in any bundler regardless of whether it sets a `browser` condition. Use for small environment guards (module-level singletons, lazy globals, render output that differs server vs client); for DOM access INSIDE a component prefer `onMount` (which never runs during SSR) over branching on `isClient` yourself. An `effect` does run during SSR, once, and `onUnmount` does not, so an effect that opens a connection, starts a timer or adds a listener starts with `if (isServer) return`. And for large server-only code prefer a `/server` subpath export over a runtime branch.

**Example**

```tsx
import { isClient } from '@pyreon/core'

if (isClient) {
  // module-level singleton setup safe here — never runs during SSR
}
```

**Common mistakes**

- Hand-rolling `const isBrowser = typeof window !== "undefined"` instead of importing `isClient`/`isServer` — `typeof document` (what this uses) is the more reliable discriminator than `typeof window`, and a hand-rolled local const is NOT recognized by the `no-window-in-ssr` lint rule's SSR-guard detection the way `isClient`/`isServer` imported from `@pyreon/core`/`@pyreon/reactivity` are
- Using `isClient` to gate DOM access inside a component body when `onMount` would do — it never runs during SSR, which is simpler and doesn't need the guard

**See also:** `onMount`

---

### `escapeJsonForScript` `function`

```ts
(json: string) => string
```

Neutralise JSON TEXT for the body of an inline `<script>`: every `<` becomes `\u003C` (so `</script`, `<!--` and `<script` cannot form) and U+2028/U+2029 are escaped. Every escape is a valid JSON escape, so the block still `JSON.parse`s to an identical value — unlike the `<\/` / `<\!--` rewrite, where `\!` is not a JSON escape. The one recipe `@pyreon/head` uses for JSON data blocks (JSON-LD, speculation rules, import maps) and `@pyreon/zero`'s `jsonLd()` uses. For a JSON block or response only: an executable `window.X=…` assignment also needs the `__proto__`-key handling of `@pyreon/router`'s loader-data serializer, and script CODE must not take it (`\u003C` outside a string breaks `<` operators).

**Example**

```tsx
import { escapeJsonForScript } from '@pyreon/core'

const tag = `<script type="application/ld+json">${escapeJsonForScript(JSON.stringify(data))}</script>`
```

**Common mistakes**

- Interpolating a bare `JSON.stringify` into a `<script>` — a string value containing `</script>` or `<!--<script>` breaks out of the element
- Escaping with `<\/` and `<\!--` inside a JSON block — `\!` is not a JSON escape, so the block no longer parses and its data is dropped
- Passing JavaScript SOURCE instead of JSON text — `\u003C` outside a string literal is a syntax error

---

### `defineComponent` `function`

```ts
<P>(fn: ComponentFn<P>) => ComponentFn<P>
```

An identity wrapper — returns `fn` unchanged. Purely a TYPE-LEVEL / tooling annotation: marks a function as a Pyreon component for IDE tooling and potential future compiler optimizations. Has ZERO runtime effect today (no wrapping, no registration, no different behavior from an unwrapped component function).

**Example**

```tsx
const Button = defineComponent((props: { label: string }) => <button>{props.label}</button>)
// Identical behavior to: const Button = (props: { label: string }) => <button>{props.label}</button>
```

**Common mistakes**

- Expecting `defineComponent` to do anything at runtime (memoization, registration, special reactivity handling) — it is a no-op identity function; components work identically with or without it

---

### `ExtractProps` `type`

```ts
type ExtractProps<T> = /* matches up to 4 overloads, unions the props */ T extends ComponentFn<infer P> ? P : T
```

Extracts the props type from a `ComponentFn`. Passes through unchanged if `T` is not a `ComponentFn`. **Multi-overload aware** — matches up to 4 call signatures and produces the UNION of their first-argument types. Critical for multi-overload primitives (Iterator, List, Element) whose loosest overload is last; without overload-aware extraction, HOC wrapping (`rocketstyle()`, `attrs()`) silently downgraded their public prop surface. Single-overload functions still work — the union of 4 copies of the same props type dedupes back to the single shape.

**Example**

```tsx
function Iterator<T extends SimpleValue>(p: { data: T[]; valueName?: string }): VNodeChild
function Iterator<T extends ObjectValue>(p: { data: T[]; component: ComponentFn<T> }): VNodeChild
type Props = ExtractProps<typeof Iterator>
// → { data: SimpleValue[]; valueName?: string }
//  | { data: ObjectValue[]; component: ComponentFn<ObjectValue> }
```

**Common mistakes**

- Assuming `ExtractProps<T>` returns only the LAST overload — pre-fix it did, post-fix it returns the UNION of up to 4 overloads. Functions with more than 4 overloads still drop the extras.
- Using `T extends (props: infer P) => any ? P : never` directly in user code — that pattern captures only the LAST overload of a multi-overload function. Use `ExtractProps<T>` to get the full union.

**See also:** `HigherOrderComponent`

---

### `HigherOrderComponent` `type`

```ts
type HigherOrderComponent<HOP, P> = ComponentFn<HOP & P>
```

Typed HOC pattern where `HOP` is the props the HOC adds and `P` is the wrapped component's own props. The resulting component accepts both sets of props.

**Example**

```tsx
function withLogger<P>(Wrapped: ComponentFn<P>): HigherOrderComponent<{ logLevel?: string }, P> {
  return (props) => {
    console.log(`[${props.logLevel ?? "info"}] Rendering`)
    return <Wrapped {...props} />
  }
}
```

**See also:** `ExtractProps`

---

### `state / state.raw / state.from` `function` — **experimental**

```ts
state<T>(initial: T): T · state.raw<T>(initial: T): T · state.from<T>(source: Signal<T>): T  (from '@pyreon/core/plain')
```

Plain Mode (experimental subpath `@pyreon/core/plain`): declare reactive state you read and assign like a variable. A compile-time marker: the compiler lowers `let count = state(0)` to `const count = signal(0)`, every read to a tracked call and every assignment (`=`, `+=`, `++`) to `.set(...)`. A literal object/array initializer is DEEP (`signal(createStore(...))`: `todos.push(t)`, `user.name = x` notify per key); `state.raw` keeps a literal shallow (replace semantics); `state.from(sig)` adopts an existing signal. `export let x = state(0)` exports the live signal. Needs the `pyreon()` Vite plugin (in tests too).

**Example**

```tsx
import { state } from '@pyreon/core/plain'

let count = state(0)
let todos = state([{ text: 'ship', done: false }]) // deep: push / member writes notify
let snapshot = state.raw({ rows: [] as string[] }) // shallow: replace to notify

export function Counter() {
  const inc = () => {
    count = count + 1
    todos.push({ text: `#${count}`, done: false })
    snapshot = { rows: [...snapshot.rows, 'x'] }
  }
  return <button onClick={inc}>{count} / {todos.length}</button>
}
```

**Common mistakes**

- Calling the binding (`count()`) in a plain file — a plain read is a read: write `count`; the compiler adds the call
- Calling `.set()` on it — assign instead (`count = 5`); `count.set(5)` is a call on a number
- Mutating `state.raw` state or a non-literal initializer (`cfg.key = v`) — shallow state does not notify on member writes (the compiler warns); replace the object (`cfg = { ...cfg, key: v }`)
- Compound assignment or `++` on a DEEP binding (`todos += …`) — unsupported shape, the compiler warns; assign a new value or mutate a member
- Assigning to an imported plain export (`count = 1` in another module) — warns; export a function that writes it
- Running plain code without the `pyreon()` plugin (a test runner with only a generic JSX setting) — the marker throws `[Pyreon] state() … reached the runtime`

**See also:** `derived / derived.from` · `signalOf` · `signal`

---

### `derived / derived.from` `function` — **experimental**

```ts
derived<T>(expr: T | (() => T)): T · derived.from<T>(source: () => T): T  (from '@pyreon/core/plain')
```

Plain Mode (experimental subpath `@pyreon/core/plain`): a value derived from state, read like a variable. Compiles to `computed(() => expr)`; `derived(() => expr)` is the same with a thunk. `derived.from(source)` adopts an existing read-only reactive value (a `computed`, a query field, any `() => T`). Assigning to a derived binding is a compile-time error.

**Example**

```tsx
import { derived, state } from '@pyreon/core/plain'

let price = state(10)
let qty = state(2)
const total = derived(price * qty)

export function Cart() {
  return <p>Total: {total}</p>
}
```

**Common mistakes**

- Assigning to it (`total = 5`) — derived values are read-only; write the state it reads
- Calling it (`total()`) in a plain file — read it as `total`
- Expecting `derived(expr)` to run once — the expression re-evaluates whenever a state it mentions changes

**See also:** `state / state.raw / state.from` · `signalOf` · `computed`

---

### `signalOf` `function` — **experimental**

```ts
signalOf<T>(binding: T): Signal<NoInfer<T>>  (from '@pyreon/core/plain')
```

Plain Mode (experimental subpath `@pyreon/core/plain`): the underlying signal of a plain `state` / `derived` binding, for an API that needs signal IDENTITY rather than the value (`useStorage`, a store field, a two-way-bound child, a value stored for later). Compiles to the bare signal (no read, no subscription). Only a binding declared with `state` / `derived` (or an imported plain export) is accepted; anything else warns at compile time and throws at runtime.

**Example**

```tsx
import { signalOf, state } from '@pyreon/core/plain'

let email = state('')
const fields = { email: signalOf(email) } // the signal itself

export function EmailInput() {
  return <input value={email} onInput={(e) => (email = e.currentTarget.value)} />
}
```

**Common mistakes**

- Passing the plain binding where a signal is expected (`useThing(email)`) — that passes the current VALUE; pass `signalOf(email)`
- Calling `signalOf` on a non-plain value (a prop, a classic signal) — warns and throws at runtime; a classic signal is already a signal

**See also:** `state / state.raw / state.from` · `derived / derived.from`

---

### `UserScope` `component`

```ts
<UserScope>{children}</UserScope>
```

The part of the page that belongs to the signed-in user. When `resetScope('user')` (from `@pyreon/reactivity`) runs, everything inside is unmounted first and built again once the state is cleared, so no component keeps a value it read at setup. Its page also follows a sign-out in another tab and starts over. `<RouterView>` takes the pages off by itself: wrap what lives outside it, the app shell with its header, menu and dialogs. `@pyreon/zero` wraps the `layout` it is given, and a `_layout.tsx` is inside `<RouterView>`.

**Example**

```tsx
<RouterProvider router={router}>
  <UserScope>
    <Header />
    <RouterView />
  </UserScope>
</RouterProvider>
```

**Common mistakes**

- Putting it outside `<RouterProvider>` — the provider ends its router when it unmounts, and the next build would start with a router that is gone.
- Expecting it to clear state — it takes the page off and builds it again; `resetScope()` clears.

**See also:** `Show` · `resetScope (in @pyreon/reactivity)`

---

## Package-level notes

> **Components run once:** Pyreon components are plain functions that execute a single time. Reactivity comes from reading signals inside reactive scopes (JSX expression thunks, `effect()`, `computed()`), not from re-running the component function. `if (!cond()) return null` at the top level runs once and is static — use `return (() => { if (!cond()) return null; return <div /> })` for reactive conditional rendering.

> **Destructuring props kills reactivity:** `const { name } = props` captures the value at setup time — it becomes static. Use `props.name` inside reactive scopes, or `splitProps(props, ["name"])` for rest patterns. The compiler handles `const x = props.y; return <div>{x}</div>` by inlining `props.y` back at the use site, but only for `const` (not `let`/`var`).

> **Two context types:** `createContext<T>` returns `T` from `useContext()` — safe to destructure. `createReactiveContext<T>` returns `() => T` — must call to read. Using the wrong one is a common source of stale-value bugs (static context for dynamic values) or unnecessary ceremony (reactive context for constants).

> **For uses by, not key:** The `<For>` component uses the `by` prop for its key function because JSX extracts `key` as a special VNode reconciliation prop. Writing `<For each={items()} key={fn}>` silently passes the key to the VNode system instead of the list reconciler.

> **JSX uses standard HTML attributes:** Use `class` not `className`, `for` not `htmlFor`, `onInput` not `onChange` for per-keystroke updates. Pyreon maps to native DOM events, not the React synthetic event system.
