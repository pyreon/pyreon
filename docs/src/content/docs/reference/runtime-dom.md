---
title: "@pyreon/runtime-dom — API Reference"
description: "DOM renderer, mount, hydrateRoot, Transition, TransitionGroup, KeepAlive, SVG/MathML namespace, custom elements"
---

> **Generated** from `runtime-dom`'s `src/manifest.ts` — the same source that powers `llms.txt` and MCP `get_api`. Do not edit this page by hand; edit the manifest. For the conceptual guide, see [runtime-dom](/docs/runtime-dom).

Surgical signal-to-DOM renderer with zero virtual DOM overhead. The compiler emits `_tpl()` (cloneNode-based template instantiation) + `_bind()` (per-node reactive bindings) calls that mount directly to the DOM without VNode diffing. Reactive text uses `TextNode.data` assignment (not `.textContent`) for minimal DOM mutation. Supports SVG/MathML namespace auto-detection (67 tags), custom elements (a property when the element has one or the value is an object, else an attribute), CSS transitions via `<Transition>` / `<TransitionGroup>`, and component caching via `<KeepAlive>`. Dev-mode warnings use the bundler-agnostic bare `process.env.NODE_ENV` production gate (auto-replaced by every modern bundler) so they tree-shake to zero bytes in production Vite builds.

## Multiplatform

**Tier:** Web-only — the browser package; the native story is stated below

the DOM renderer — on native, PMTC emits SwiftUI/Compose instead of running a renderer; `<Transition>` / `<TransitionGroup>` DO cross, but import them from `@pyreon/primitives` (this package is web-only, so importing them from here warns)

See [Multiplatform](/docs/multiplatform) for the capability matrix and [Multiplatform libraries](/docs/multiplatform-libraries) for every package's tier.

## Features

- mount() — mount VNode tree into container, returns unmount function
- hydrateRoot() — hydrate SSR-rendered HTML, preserving existing DOM
- Transition — CSS-based enter/leave animations driven by a `show` accessor
- TransitionGroup — animate list item additions and removals
- KeepAlive — cache and restore component state across mount/unmount cycles
- _tpl() + _bind() — compiler-driven template instantiation with zero VNode overhead
- SVG/MathML — 67 tags auto-detected, correct namespace URI, setAttribute-only
- Custom elements — a property when the element has one or the value is an object or function, else an attribute its observedAttributes sees
- Event delegation — synthetic event system for performance
- Dev-mode warnings — container validation, output validation, duplicate keys, text-binding coercion ("[object Object]" / function-source), reactive-prop-call setup diagnosis

## Complete example

A full, end-to-end usage of the package:

```tsx
import { mount, hydrateRoot, Transition, TransitionGroup, KeepAlive } from "@pyreon/runtime-dom"
import { signal } from "@pyreon/reactivity"
import { Show } from "@pyreon/core"

// Mount — clears container, returns unmount function
const unmount = mount(<App />, document.getElementById("app")!)

// Hydrate SSR-rendered HTML (preserves existing DOM) — container FIRST
hydrateRoot(document.getElementById("app")!, <App />)

// Transition — CSS-based enter/leave, visibility driven by the required show accessor
const visible = signal(true)
const FadeExample = () => (
  <Transition name="fade" show={() => visible()}>
    <div>Content</div>
  </Transition>
)
// CSS: .fade-enter-active, .fade-leave-active { transition: opacity 0.3s }
//      .fade-enter-from, .fade-leave-to { opacity: 0 }

// TransitionGroup — drives the list itself via items / by / render (not <For> children)
const items = signal([1, 2, 3])
const ListExample = () => (
  <TransitionGroup
    name="list"
    items={() => items()}
    by={(i) => i}
    render={(i) => <div>{i}</div>}
  />
)

// KeepAlive — cache component state across mount/unmount cycles
const tab = signal<"a" | "b">("a")
const TabExample = () => (
  <KeepAlive>
    <Show when={tab() === "a"}><ExpensiveA /></Show>
    <Show when={tab() === "b"}><ExpensiveB /></Show>
  </KeepAlive>
)
```

## Exports

| Symbol | Kind | Summary |
| --- | --- | --- |
| [`mount`](#mount-function) | function | Mount a VNode tree into a container, an element or a shadow root. |
| [`hydrateRoot`](#hydrateroot-function) | function | Hydrate server-rendered HTML. |
| [`Transition`](#transition-component) | component | CSS-based enter/leave animation wrapper. |
| [`TransitionGroup`](#transitiongroup-component) | component | Animate list item additions and removals with CSS transitions. |
| [`KeepAlive`](#keepalive-component) | component | Mount children ONCE and keep them alive when hidden — when `active` is false the children are CSS-hidden… |
| [`_tpl`](#_tpl-function) | function | Compiler-internal: instantiate a cached template and run its bindings. |
| [`_tplNs`](#_tplns-function) | function | Compiler-internal: `_tpl` for a template that needs to know its namespace. |
| [`_bindText`](#_bindtext-function) | function | Compiler-internal: bind a SIGNAL (anything carrying `._v` + `.direct`) to a text node via `TextNode.data` assignment,… |
| [`sanitizeHtml`](#sanitizehtml-function) | function | Sanitize an HTML string. |
| [`onHydrationMismatch`](#onhydrationmismatch-function) | function | Register a handler for every hydration mismatch, for telemetry (Sentry, Datadog) without parsing `console.warn`. |
| [`trackInputLimits`](#trackinputlimits-function) | function | Keep the value of an `<input>` right when its `type`, `min`, `max` or `step` is written after it or changes later. |
| [`trackSelectOptions`](#trackselectoptions-function) | function | Let a `<select value>` wait for its option. |
| [`trackVisitorChanges`](#trackvisitorchanges-function) | function | Keep what a visitor typed, ticked or chose before the page was hydrated, and tell the app: the field gets its `input`… |
| [`__PYREON_DEVTOOLS__`](#__pyreon_devtools__-constant) | constant | Browser devtools hook, installed automatically on the first `mount()` (no-op on the server). |

## API

### `mount` `function`

```ts
mount(root: VNodeChild, container: Element | ShadowRoot): () => void
```

Mount a VNode tree into a container, an element or a shadow root. Clears the container first, sets up event delegation, then mounts the given child. Returns an `unmount` function that removes everything and disposes all effects. In dev mode, throws if `container` is null/undefined with an actionable error message.

**Example**

```tsx
import { mount } from "@pyreon/runtime-dom"

const dispose = mount(<App />, document.getElementById("app")!)

// To unmount:
dispose()
```

**Common mistakes**

- `createRoot(container).render(<App />)` — Pyreon uses a single function call: `mount(<App />, container)`
- `mount(<App />, document.getElementById("app"))` without `!` — getElementById returns `Element | null`. The runtime throws in dev if null, but TypeScript needs the assertion
- `mount(<App />, document.body)` — mounting directly to body is discouraged; use a dedicated container element
- Forgetting to call the returned unmount function — leaks event listeners and effects. Store and call it on cleanup

**See also:** `hydrateRoot`

---

### `hydrateRoot` `function`

```ts
hydrateRoot(container: Element | ShadowRoot, root: VNodeChild): () => void
```

Hydrate server-rendered HTML. Walks the existing DOM and attaches reactive bindings without recreating elements. Where the server HTML differs from what the client renders, hydration corrects it: what fits stays, what is missing is created, what is left over is removed, and dev mode warns. What a visitor typed, ticked or chose in a form field before that is kept, and the app hears of it (`trackVisitorChanges`). Returns an unmount function. NOTE the argument order is `(container, root)` — the CONTAINER comes first, which is the REVERSE of `mount(root, container)`.

**Example**

```tsx
import { hydrateRoot } from "@pyreon/runtime-dom"

// Hydrate SSR-rendered HTML — container FIRST, then the app:
hydrateRoot(document.getElementById("app")!, <App />)
```

**Common mistakes**

- Passing arguments in `mount` order — `hydrateRoot(container, root)` takes the container FIRST (opposite of `mount(root, container)`)
- Filling an element from a script before hydration — an element the client renders without children is emptied. Fill it in a `ref`, or in the `onMount` of the component that renders it, or give it `dangerouslySetInnerHTML={{ __html: "" }}` so that hydration keeps what it holds

**See also:** `mount` · `@pyreon/runtime-server`

---

### `Transition` `component`

```ts
<Transition name={name} show={boolean | (() => boolean)} appear={boolean} onAfterEnter={fn} onAfterLeave={fn}>{children}</Transition>
```

CSS-based enter/leave animation wrapper. Visibility is driven by the REQUIRED `show` prop — a value or an accessor, like `<Show when>` (`show={open}` with a component-local signal, `show={open()}` and `show={() => open()}` are all reactive) — the child animates in when it flips true and out when it flips false (do NOT wrap the child in a `<Show>`; `show` is the toggle). Applies `{name}-enter-from`/`-enter-active`/`-enter-to` classes on enter and the corresponding `-leave-*` classes on leave. `appear` runs the enter transition on initial mount; an element that hydration takes over does not enter, because the visitor already sees it. A phase ends when every CSS transition and animation it started, on the element or inside it, has finished; if it started none (no CSS, or CSS that turns motion off for `prefers-reduced-motion`), it ends in the next frame. `onAfterEnter`/`onAfterLeave` fire when each phase settles. While it leaves, the content rests: no text, attribute, list or `effect()` in it runs, so it may read what is gone (`show={() => user() !== null}` around `{user().name}`). A cancelled leave runs once what has missed a change. The class names (`name`, `enterFrom` …) are read when a phase starts.

**Example**

```tsx
const visible = signal(true)

<Transition name="fade" show={() => visible()}>
  <div>Content</div>
</Transition>

/* CSS:
.fade-enter-active, .fade-leave-active { transition: opacity 0.3s }
.fade-enter-from, .fade-leave-to { opacity: 0 }
*/
```

**Common mistakes**

- Omitting `show` — it is REQUIRED; Transition drives visibility itself, so a plain child with no `show` will not animate
- Wrapping the child in a `<Show>` — `show` already toggles visibility; a nested `<Show>` double-gates it
- Missing CSS classes — `<Transition name="fade">` does nothing without `.fade-enter-active` / `.fade-leave-active` CSS
- Passing a `mode` prop — Transition has no `mode`; for sequenced list moves use TransitionGroup
- Putting the direction of the animation into a reactive class on the child — the child rests while it leaves. Put it into `name`, which is read when a phase starts: `name={isForward() ? "slide-left" : "slide-right"}`

**See also:** `TransitionGroup` · `@pyreon/kinetic`

---

### `TransitionGroup` `component`

```ts
<TransitionGroup items={T[] | (() => T[])} by={(item, i) => key} render={(item, i) => VNode} name={name} tag={tag} />
```

Animate list item additions and removals with CSS transitions. Unlike `<Transition>`, it does NOT take `<For>` children — it drives the list itself via three required props: `items` (an accessor or an array — `items={list}` with a component-local signal stays reactive), `by` (a stable key extractor), and `render` (returns ONE DOM-element VNode per item, whose `type` must be a string tag like `"li"` so a ref can be injected). Each item gets enter/leave classes on mount/unmount; `-move` classes FLIP-animate reordering. An item that leaves rests, as in `<Transition>`: nothing in it runs, so its data may go together with it. `tag` sets the wrapper element (default `"div"`).

**Example**

```tsx
const items = signal([{ id: 1, name: "a" }, { id: 2, name: "b" }])

<TransitionGroup
  name="list"
  tag="ul"
  items={() => items()}
  by={(item) => item.id}
  render={(item) => <li>{item.name}</li>}
/>

/* CSS:
.list-enter-active, .list-leave-active { transition: all 0.3s }
.list-enter-from, .list-leave-to { opacity: 0; transform: translateY(10px) }
.list-move { transition: transform 0.3s }
*/
```

**Common mistakes**

- Passing a `<For>` as children — TransitionGroup owns iteration via `items`/`by`/`render`, it is not a `<For>` wrapper
- A `render` that returns a component or fragment — it must return a single DOM-element VNode (string `type`) so the group can inject a ref

**See also:** `Transition` · `For`

---

### `KeepAlive` `component`

```ts
<KeepAlive active={boolean | (() => boolean)}>{children}</KeepAlive>
```

Mount children ONCE and keep them alive when hidden — when `active` is false the children are CSS-hidden (`display: none`) but stay mounted, so their signals, effects, scroll position, and form inputs are PRESERVED. This is the opposite of conditional rendering (`<Show>`/ternary), which destroys component state when its condition flips (a compiled `_cond` conditional keeps its branch while the truthiness holds; `<Show>` keeps only compiled-template children). `active` defaults to `true` (always visible). Use one KeepAlive per slot you want cached (e.g. one per route or tab).

**Example**

```tsx
// One KeepAlive per route — each keeps its own subtree mounted + hidden.
<KeepAlive active={() => route() === "/a"}><RouteA /></KeepAlive>
<KeepAlive active={() => route() === "/b"}><RouteB /></KeepAlive>
```

**Common mistakes**

- KeepAlive CSS-HIDES when inactive, it does NOT unmount — the hidden component's effects, timers, subscriptions, and signals keep RUNNING (memory + side-effect cost); use it ONLY for expensive-to-recreate state, not as a default wrapper
- It is the OPPOSITE of `<Show>`/ternary — those DESTROY + recreate state on toggle; reach for KeepAlive precisely when you need state PRESERVED across hide/show (form drafts, scroll, heavy trees)
- Each KeepAlive slot keeps its OWN children mounted — wrapping N routes in N KeepAlives keeps ALL N subtrees mounted + their effects live simultaneously, not just the active one
- There is NO `include`/`exclude`/`max`/name-based cache or LRU eviction (that is Vue's KeepAlive) — visibility is driven solely by the `active` accessor

**See also:** `Transition` · `Show`

---

### `_tpl` `function`

```ts
_tpl(html: string, bind: (root: Element) => (() => void) | undefined, flags?: number, key?: string | number | null): NativeItem
```

Compiler-internal: instantiate a cached template and run its bindings. The html string is parsed into a `<template>` ONCE per distinct string (module-level cache); every call `cloneNode(true)`s the content and invokes `bind(root)` — which wires reactive bindings and returns the cleanup. Returns a `NativeItem` (the element and its cleanup) that `mountChild`/`hydrateRoot` consume directly. Sole-dynamic-text children arrive with a BAKED `" "` placeholder text node in the html (grabbed via `.firstChild` — no createTextNode/appendChild per instantiation). The optional third argument is a bit set the compiler computes: `1` when the element is built where it is mounted, once for each mount, and not where its JSX stands: one with a `key`, a direct child of an element, a fragment or a component, and any other element that is a value (a `const`, a prop) when it shows only what the compiler knows (fixed text, components, signals that the file makes); `8` marks a part of a root fragment that has something in front of it, so that hydration does not give it the server node of that. A template that is SVG or MathML content, or that something is mounted into such content of, is made by `_tplNs` instead; `_tpl` with one of its flags (output of an older compiler) throws. The optional fourth argument is the JSX `key` of a keyed root (`<tr key={row.id}>`, flag `1` always set): the item carries it as `key`, the same field a VNode carries its key in, so the keyed `.map()` reconciler and components reading the keys of their children see it unchanged. `bind` reads what it reads when the element is built. A plain value that belongs to the place where the JSX stands is an argument of a function around the call: `((__v0) => _tpl(html, (__root) => { … __v0 … }, 1))(n)`. Not intended for direct use — the JSX compiler emits `_tpl()` calls automatically.

**Example**

```tsx
// Compiler output for <div class="box">{text()}</div>:
_tpl("<div class=\"box\"> </div>", (__root) => {
  const __t0 = __root.firstChild as Text
  const __d0 = _bindText(text, __t0)
  return () => { __d0() }
})
```

**Common mistakes**

- COMPILER-EMITTED — never hand-write `_tpl()`; the html string + the bind walks (`.firstChild`/`.nextSibling` captures) are generated to match the JSX exactly, and a hand-written mismatch corrupts the ref walks
- The html is parsed + cached per DISTINCT string (module-level) then `cloneNode(true)`d — a dynamically-built html string defeats the cache (a `<template>` parse per unique string)
- Bindings run against the CLONE after ALL node references are captured (the two-phase ref-hoist) — this is what keeps a dynamic slot before static siblings from corrupting their walks; the capture-before-mutate ordering is load-bearing, not cosmetic

**See also:** `_tplNs` · `_bindText` · `_bindDirect`

---

### `_tplNs` `function`

```ts
_tplNs(html: string, bind: (root: Element) => (() => void) | undefined, flags?: number, key?: string | number | null): NativeItem
```

Compiler-internal: `_tpl` for a template that needs to know its namespace. An app whose templates are all HTML, icons with their whole `<svg>` included, does not carry it. It takes the flags of `_tpl` and four more: `2` when the template is rooted at a bare SVG element such as `<g>` or `<path>` (the string is parsed inside an `<svg>` wrapper so it lands in the SVG namespace); `4` when it is rooted at a bare MathML element such as `<mi>` or `<mrow>` (parsed inside a `<math>` wrapper); `16` when an expression or a component stands in an `<svg>` or `<math>` of the template; `64` when the root is a tag HTML shares with SVG (`<a>`, `<title>`, `<script>`, `<style>`, `<font>`): it is built in the namespace of the parent that is being mounted into (each template string is cached once per namespace), so the same component is HTML under a `<div>` and SVG under an `<svg>`, as the browser reads the server's markup. The compiler decides all of this from the tags, so the runtime carries no tag list. Not intended for direct use.

**Example**

```tsx
// Compiler output for <path d="M0 0h8" />, a component of its own:
_tplNs("<path d=\"M0 0h8\"></path>", () => null, 2)
```

**Common mistakes**

- COMPILER-EMITTED — never hand-write `_tplNs()`; write the JSX, or use `h()`, which asks the parent for its namespace
- A library that ships compiled output has to be built with the compiler of the same release: older output asks `_tpl` for these templates, and that throws

**See also:** `_tpl`

---

### `_bindText` `function`

```ts
_bindText(source: Signal-like, node: Text, caller?: () => unknown, receiver?: object): () => void
```

Compiler-internal: bind a SIGNAL (anything carrying `._v` + `.direct`) to a text node via `TextNode.data` assignment, returning a dispose function. The fast path BYPASSES the effect system entirely — it subscribes via the signal's `.direct()` single-subscriber slot (no Set, no deps array, no tracking-stack push); `renderEffect` is only the fallback for bare callables. Writes the initial value synchronously at bind time (which is why the baked `" "` template placeholder never renders). Each text node gets its own independent binding for fine-grained reactivity.

**Example**

```tsx
// Compiler output for <div>{count()}</div>:
_tpl("<div> </div>", (__root) => {
  const __t0 = __root.firstChild as Text
  const __d0 = _bindText(count, __t0) // the SIGNAL, not a thunk
  return () => { __d0() }
})
```

**Common mistakes**

- COMPILER-EMITTED — don't hand-write `_bindText`; write JSX `{signal()}` or `{row.label()}` and let the compiler emit it (bare identifiers AND non-computed member chains qualify; computed access like `row[k]()` stays on the general path)
- The `source` MUST expose `._v` (read DIRECTLY for the initial value, not via a call) — a custom signal-wrapper that forwards `.direct`/`.peek` but NOT `_v` binds `''` and never updates (the `storage-signal-v-forwarding` bug class); build wrappers with `wrapSignal(base, { set })`, which forwards `_v` by construction
- Hand-writing a member-chain bind without the receiver/caller argument loses `this` — for `{row.label()}` the compiler emits `_bindText(row.label, node, undefined, row)`, passing the RECEIVER in slot 4 so the slow path can `.call()` it (a detached `obj.method` alone would lose `this`). The FAST path never reads it, which is why the receiver is passed instead of a `() => row.label()` thunk that would be allocated per row and discarded. The receiver has its OWN slot because a receiver can itself be callable, so one shared slot could not be disambiguated from a thunk. Deeper chains (`row.data.name()`) keep the slot-3 thunk, since re-evaluating their receiver could double-fire a getter.
- A signal whose VALUE later becomes a VNode / VNode[] UPGRADES the binding to a subtree mount at the text node's position (the polymorphic upgrade); plain string/number values stay on the `.data` fast path

**See also:** `_tpl` · `_bindDirect`

---

### `sanitizeHtml` `function`

```ts
sanitizeHtml(html: string): string
```

Sanitize an HTML string. If a custom sanitizer was registered via `setSanitizer()` (e.g. DOMPurify) it is used; OTHERWISE a built-in DOMParser-based tag-allowlist runs (strips unsafe elements + attributes; `@pyreon/vite-plugin` adds it to a module that uses the `innerHTML` prop; for `sanitizeHtml()` on its own, `import '@pyreon/runtime-dom/sanitizer'` once, or the call throws) — it is NOT an identity passthrough, and it never uses the browser Sanitizer API (that lives only in the runtime's `innerHTML` PROP sink, which uses a registered custom sanitizer first, then native `el.setHTML()` where the browser has it, then the built-in allowlist). DOM-only: the runtime invokes it only on the client `innerHTML` prop path — `dangerouslySetInnerHTML` is intentionally RAW (never sanitized; React parity), and SSR never calls it.

**Example**

```tsx
import { setSanitizer, sanitizeHtml } from "@pyreon/runtime-dom"
setSanitizer(DOMPurify.sanitize)
const clean = sanitizeHtml(userInput)
```

**Common mistakes**

- Assuming `dangerouslySetInnerHTML` is sanitized — it is NOT: the runtime assigns `__html` RAW (React parity — the developer owns sanitization), and no `setSanitizer` policy applies to it; sanitize untrusted HTML yourself, e.g. `dangerouslySetInnerHTML={{ __html: sanitizeHtml(userHtml) }}`
- WITHOUT `setSanitizer` it is NOT a passthrough — a built-in tag-allowlist sanitizer strips unsafe elements/attributes; but that allowlist is CONSERVATIVE, so legitimate-but-uncommon markup may be stripped — register a policy via `setSanitizer(DOMPurify.sanitize)` if you need specific tags
- `setSanitizer(fn)` is GLOBAL and wins over the browser: the `innerHTML` prop and `sanitizeHtml()` both use it in every browser, including those with native `el.setHTML()`. It does not apply to `dangerouslySetInnerHTML`, `<iframe srcdoc>`, `createTemplate(html)` or a write through a `ref`, which are never sanitized
- It is DOM-only (uses DOMParser) — never call it during SSR; the runtime only invokes it on the client innerHTML prop path
- `setSanitizer(null)` RESTORES the built-in allowlist fallback — it does NOT disable sanitization

**See also:** `setSanitizer`

---

### `onHydrationMismatch` `function`

```ts
onHydrationMismatch(handler: (ctx: HydrationMismatchContext) => void): () => void — ctx: { type: "tag" | "text" | "missing"; expected: unknown; actual: unknown; path: string; timestamp: number }
```

Register a handler for every hydration mismatch, for telemetry (Sentry, Datadog) without parsing `console.warn`. It is called in development AND production, independent of `enableHydrationWarnings()` / `disableHydrationWarnings()`, which only control the development console line (`[Pyreon] Hydration mismatch (tag): expected h1, got h2 at root > div > span`). Several handlers may be registered; each runs in registration order, a throwing handler is swallowed so it cannot break hydration, and the returned function unregisters it. In practice `type` is `tag` or `text`: the union also has `missing`, which nothing reports today. Compiled-template mismatches are reported in development only, so production handlers see the mismatches of `h()` content.

**Example**

```tsx
import { onHydrationMismatch } from "@pyreon/runtime-dom"

const stop = onHydrationMismatch((mismatch) => {
  // mismatch: { type, expected, actual, path, timestamp }
  reportToTelemetry("hydration-mismatch", mismatch)
})

// later, e.g. in a test or on teardown:
stop()

declare function reportToTelemetry(name: string, data: unknown): void
```

**Common mistakes**

- Registering it after `hydrateRoot()` ran — mismatches are reported while hydration walks the DOM, so register before hydrating or the first page load reports nothing
- Expecting `disableHydrationWarnings()` to silence the handler — it only gates the development console line; handlers always run
- Expecting compiled-template (`_tpl`) mismatches in production — those reports are development-only; production handlers receive `h()`-path mismatches
- Branching on `type === "missing"` — no code path reports it; every corrected mismatch is `tag` or `text`
- Never calling the returned function in tests — handlers are module-level and accumulate across test cases
- Treating a report as a failure — hydration has already corrected the DOM; the report says the server and client rendered different output (time, locale, random ids, client-only state), which is the bug to fix

**See also:** `hydrateRoot`

---

### `trackInputLimits` `function`

```ts
trackInputLimits(): void
```

Keep the value of an `<input>` right when its `type`, `min`, `max` or `step` is written after it or changes later. A range ends at 100 until it has another `max`, so the browser cuts a value of 150 that comes first; with this on, the app's value is written again after each of these attributes, until the user changes the field. The compiler emits the call for a module with such an `<input>`, also in `h()` or as `tag="input"`, and for a component with `type="range"`, such as a styled input. Call it yourself only for a field that the compiler cannot see: `type: 'range'` in a spread, or an app that is not compiled or uses a compat package. Once when the app starts; calling it again does nothing. In development a warning says when a range was cut for that reason.

**Example**

```tsx
import { h } from "@pyreon/core"
import { mount, trackInputLimits } from "@pyreon/runtime-dom"

trackInputLimits()
mount(h("input", { value: 150, type: "range", max: 200 }), document.body) // shows 150, not 100
```

**Common mistakes**

- Calling it in an app that writes `<input type="range">` in JSX: the compiler does that already, also with a spread beside the literal `type`
- Expecting it to bring back a value that the limits forbid: a range shows the nearest allowed value, and the app's value returns when the limits allow it

**See also:** `trackSelectOptions` · `mount`

---

### `trackSelectOptions` `function`

```ts
trackSelectOptions(): void
```

Let a `<select value>` wait for its option. Setting the value selects an option only if it exists at that moment, so a list that loads after the mount would leave the first option selected. With this on, the select takes the value once the option arrives, unless the user has picked one before. It also gives the option of the first value the `selected` attribute, as the server does, so `form.reset()` goes back to it. The compiler emits the call for a module with a `<select value>` or a `<select {...spread}>`, also in `h()` or as `tag="select"`, and for one that makes a component of it: `styled('select')`. Call it yourself, once when the app starts, only in an app that is not compiled or uses a compat package.

**Example**

```tsx
import { h, For } from "@pyreon/core"
import { signal } from "@pyreon/reactivity"
import { mount, trackSelectOptions } from "@pyreon/runtime-dom"

const names = signal<string[]>([])

trackSelectOptions()
mount(
  h("select", { value: "b" }, h(For, { each: names, by: (n: string) => n, children: (n: string) => h("option", { value: n }, n) })),
  document.body,
)
names.set(["a", "b"]) // selects "b"
```

**Common mistakes**

- Calling it in an app that writes `<select value={…}>` in JSX: the compiler does that already
- Expecting it to undo a choice: once the value was applied or the user picked an option, the selection is the user's; set the signal to select something else

**See also:** `trackInputLimits` · `mount`

---

### `trackVisitorChanges` `function`

```ts
trackVisitorChanges(): void
```

Keep what a visitor typed, ticked or chose before the page was hydrated, and tell the app: the field gets its `input` and `change` events once the handlers are attached. The compiler emits the call for a module with an `<input>`, a `<textarea>` or a `<select>`, also in `h()`, as `tag="input"`, or for one that makes a component of it: `styled('input')`. A field of `@pyreon/primitives` or of a feature counts too. A compat package turns it on by itself. Call it yourself, once before `hydrateRoot()`, in an app that is not compiled, or whose only fields have a tag that is known when the app runs: `<Dynamic component={kind} />`. A development build warns about such a field. An app that only mounts does not carry the code.

**Example**

```tsx
import { h } from "@pyreon/core"
import { signal } from "@pyreon/reactivity"
import { hydrateRoot, trackVisitorChanges } from "@pyreon/runtime-dom"

const name = signal("")

trackVisitorChanges()
hydrateRoot(
  document.getElementById("app")!,
  h("input", { value: name, onInput: (e: InputEvent) => name.set((e.target as HTMLInputElement).value) }),
)
name() // what the visitor had typed by now
```

**Common mistakes**

- Calling it in an app that writes `<input>` in JSX: the compiler does that already
- Expecting a `click` handler to run for a box that was ticked before hydration: listen to `change`

**See also:** `hydrateRoot` · `trackSelectOptions`

---

### `__PYREON_DEVTOOLS__` `constant`

```ts
window.__PYREON_DEVTOOLS__: { version; getComponentTree(); getAllComponents(); highlight(id); onComponentMount(cb); onComponentUnmount(cb); enableOverlay(); disableOverlay(); reactive: PyreonReactiveDevtools }
```

Browser devtools hook, installed automatically on the first `mount()` (no-op on the server). Exposes the component tree + an element-picker overlay (also `Ctrl+Shift+P`) for the `@pyreon/devtools` Chrome extension, plus a `$p` console helper. The `reactive` namespace bridges `@pyreon/reactivity`’s opt-in graph: `reactive.activate()` / `deactivate()` start/stop tracking, `reactive.getGraph()` returns the live signal/computed/effect nodes + dependency edges, `reactive.getFires()` the bounded fire timeline — powering the extension’s Signals / Graph / Effects / Profiler / Console tabs. **Dev-only and tree-shaken from production builds**; `reactive` is zero-cost until `activate()` is called by an attached panel.

**Example**

```tsx
// In the browser console (after the app has mounted):
$p.tree()                              // root component entries
window.__PYREON_DEVTOOLS__.reactive.activate()
window.__PYREON_DEVTOOLS__.reactive.getGraph()  // { nodes, edges }
```

**Common mistakes**

- Reading it before the first `mount()` — it is installed by mount; it is `undefined` until then (and always `undefined` on the server / in production builds)
- Expecting `reactive.getGraph()` to return data without calling `reactive.activate()` first — tracking is opt-in (zero-cost until a panel attaches)
- Depending on it in app code — it is a dev-tooling hook, tree-shaken in production; never branch runtime behavior on its presence

**See also:** `mount`

---

## Package-level notes

> **SVG/MathML uses setAttribute only:** SVG and MathML elements ALWAYS use `setAttribute()` for prop forwarding, never property assignment. Many SVG properties (`markerWidth`, `refX`, etc.) are read-only `SVGAnimatedLength` getters — `el[key] = value` crashes. Detected by `el.namespaceURI !== "http://www.w3.org/1999/xhtml"`.

> **Custom elements: property or attribute:** On a hyphenated tag (a custom element), a prop is a JS property when the value is an object or function, or when the element has a real property of that name (on its prototype, or an own property its class made, such as a class field; Pyreon deletes only an own property it created itself); otherwise it is an attribute (removed for null/undefined/false), so an element that reads `observedAttributes` sees it. A text, a boolean or `undefined` for an attribute every element has (`title`, `hidden`, `translate`) is written as on every other element, unless the class defines that property itself. Hyphenated names (`data-*`, `aria-*`, `camera-orbit`) are always attributes, and so is `tabindex` (the property is `tabIndex`). Decided at each write, the same on the compiled and h() paths, so an element defined after mount gets its properties from the next update.

> **When a transition ends:** `<Transition>` and `<TransitionGroup>` read the running animations from the browser (`getAnimations`), so no duration is passed. All that the phase started, children included, are waited for; endless ones are not. With none, the phase ends in the next frame. Only a browser without `getAnimations` waits for the first end event, 5 seconds at most.

> **Dev warnings use bare process.env.NODE_ENV:** All dev-mode diagnostics — the `mount()` null-container error, invalid component-output warning, duplicate `<For>` keys, the text-binding coercion warnings (a VNode or raw function String()-coerced by `_bindText` → the "[object Object]" / function-source silent-render shapes), and the setup-throw diagnosis for a compiler-wrapped reactive prop called as a function — are gated on the bundler-agnostic bare `process.env.NODE_ENV !== "production"` (NOT `typeof process`, NOT `import.meta.env.DEV`). Every modern bundler literal-replaces it at consumer build time; production bundles contain zero warning bytes.

> **Event delegation:** `setupDelegation(container)` is called by `mount()` — common events are delegated to the container root for performance. Direct event binding (non-delegated) is used for events that do not bubble (focus, blur, scroll, etc.).
