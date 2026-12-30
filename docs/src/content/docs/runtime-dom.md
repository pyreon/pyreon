---
title: '@pyreon/runtime-dom'
description: Surgical signal-to-DOM renderer with no virtual DOM diffing, hydration, transitions, and template cloning.
---

`@pyreon/runtime-dom` is Pyreon's browser renderer. It mounts VNode trees directly to the DOM using surgical signal-driven updates -- no virtual DOM diffing. It supports hydration, CSS transitions, template cloning, and keep-alive caching.

<PackageBadge name="@pyreon/runtime-dom" href="/docs/runtime-dom" />

## Installation

:::code-group

```bash [npm]
npm install @pyreon/runtime-dom
```

```bash [bun]
bun add @pyreon/runtime-dom
```

```bash [pnpm]
pnpm add @pyreon/runtime-dom
```

```bash [yarn]
yarn add @pyreon/runtime-dom
```

:::

## Entry points

Everything is exported from the main entry. Three subpaths exist alongside it:

| Import | Exports |
| --- | --- |
| `@pyreon/runtime-dom` | Everything below, plus `mount`, `hydrateRoot` and the rest of the renderer. |
| `@pyreon/runtime-dom/transition` | `Transition`, `TransitionGroup`. |
| `@pyreon/runtime-dom/keep-alive` | `KeepAlive`. |
| `@pyreon/runtime-dom/sanitizer` | `defaultSanitize` — the allowlist sanitizer the `innerHTML` prop uses. |

### The main entry already tree-shakes

The obvious reading — "import from the subpath to get the small bundle" — is **wrong**, and worth stating plainly because it costs people time. Measured with `Bun.build`, minified, gzipped, `@pyreon/*` externalized, `NODE_ENV=production`:

| What you import | Size |
| --- | --- |
| `mount` | 10,602 B gz |
| `mount` + `Transition` + `TransitionGroup` + `KeepAlive` | 13,336 B gz |
| `mount` + `hydrateRoot` | 20,845 B gz |
| The whole namespace (`import * as`) | 29,205 B gz |

And the two spellings are the same, give or take a few bytes:

| | Size |
| --- | --- |
| `import { mount, Transition } from '@pyreon/runtime-dom'` | 12,107 B gz |
| `mount` from the main entry + `Transition` from `/transition` | 12,106 B gz |

So the subpaths are not a size lever. Import from the main entry and let your bundler do its job; reach for a subpath when you want the boundary stated in the import rather than inferred from a bundler's behaviour.

`/sanitizer` is the one that stands alone — **1,213 B gz** with nothing else pulled in — because sanitizing a string of HTML has no reason to drag in a renderer.

:::note{title="Numbers are measured, not estimated"}
Reproduce them with `bun run check-import-budgets`, which gates `mount` and `mount + hydrateRoot` against the ceilings in `scripts/size-budgets/packages/runtime-dom.json`. Sizes move as the renderer changes; the shape of the finding — main entry and subpath are equivalent — is what to rely on.
:::

## Core Concepts

Pyreon's runtime-dom takes a fundamentally different approach from virtual-DOM frameworks like React or Vue. Instead of diffing a virtual tree on every update, Pyreon creates DOM nodes once and uses fine-grained reactive effects to update only the specific text nodes, attributes, or properties that depend on changed signals. This means:

- **No re-renders**: Components run their setup function exactly once. There is no "render cycle."
- **Surgical updates**: When a signal changes, only the specific DOM operation tied to that signal executes.
- **Zero overhead for static content**: Static elements have no ongoing runtime cost after initial mount.

## Mounting

### mount

Mount a VNode tree into a container: an element or a shadow root. Clears the container first, then mounts the given child. Returns an `unmount` function that removes everything and disposes all effects.

```tsx
import { mount } from '@pyreon/runtime-dom'

const unmount = mount(<App />, document.getElementById('app')!)

// Later: unmount and clean up everything
unmount()
```

The `mount` function performs three steps internally:

1. Installs DevTools integration (if available).
2. Clears the container via `innerHTML = ""`.
3. Calls `mountChild` to recursively mount the VNode tree.

The returned `unmount` function is safe to call multiple times -- subsequent calls are no-ops after the first.

<Example file="./examples/runtime-dom/mount-reactive-children" title="mount() + reactive children" />

### mount with JSX

If you are using the Pyreon JSX transform, mounting looks like this:

```tsx
import { mount } from '@pyreon/runtime-dom'

function App() {
  return <h1>Hello Pyreon</h1>
}

const unmount = mount(<App />, document.getElementById('app')!)
```

Components run **once** and return JSX directly — there is no render-thunk wrapper. Reactivity is handled per-binding by the compiler (signal reads inside JSX text positions become reactive accessors automatically); the component body never re-runs.

### Mounting Lifecycle

When `mount` is called, the following lifecycle occurs:

1. **Container cleared** -- All existing DOM children are removed.
2. **VNode tree walked** -- `mountChild` recursively processes each node.
3. **Components initialized** -- Each component function is called once. An `EffectScope` is created for the component so all signals and effects are tracked. If a component throws during setup or render, the error is logged via `console.error` instead of being silently swallowed.
4. **DOM elements created** -- `document.createElement` for element VNodes (or `cloneNode` for template-optimized elements).
5. **Props applied** -- Event listeners registered, reactive effects created for dynamic attributes.
6. **Children mounted** -- Recursive depth-first mount of child VNodes.
7. **Refs set** -- `ref.current` is the element. It may not be in the document yet.
8. **onMount hooks run** -- `onMount` runs when the new content is in the page: first all its components are set up, then it is inserted, then the hooks run, children before their parents. A function that a hook returns runs at the unmount.
9. **DevTools registration** -- Component entries registered for the Pyreon DevTools panel.

### How mountChild Works

The `mountChild` function is the core dispatcher. It handles all VNode types:

| Input                        | Behavior                                          |
| ---------------------------- | ------------------------------------------------- |
| `() => VNodeChild`           | Reactive: re-mounts whenever the accessor changes |
| `null`, `undefined`, `false` | Nothing rendered                                  |
| `string`, `number`           | Static text node                                  |
| VNode with string type       | DOM element created with `createElement`          |
| VNode with function type     | Component: function called once, output mounted   |
| VNode with Fragment symbol   | Transparent wrapper: children mounted directly    |
| VNode with ForSymbol         | Efficient keyed list reconciliation               |
| VNode from `<Portal>`        | Children mounted into the portal target           |
| NativeItem                   | Pre-built template clone inserted directly        |

#### Reactive Text Fast Path

When a reactive accessor returns a primitive (string, number, boolean), Pyreon uses a text-node fast path: it creates a single `Text` node and updates `.data` in-place via a `renderEffect`. This saves a comment marker node and reduces DOM operations from 3 to 1 per update compared to the generic `mountReactive` path.

```tsx
function Counter() {
  const count = signal(0)
  return <p>Count: {() => count()}</p>
  // The reactive binding {() => count()} uses the text fast path.
  // Only text.data is updated -- no DOM node replacement.
}
```

#### Keyed Array Detection

When a reactive accessor returns an array where every VNode carries a `key`, Pyreon automatically uses its keyed list reconciler. This reconciler uses a Longest Increasing Subsequence (LIS) algorithm to minimize DOM moves:

```tsx
function KeyedList() {
  const items = signal([
    { id: 1, text: 'Alpha' },
    { id: 2, text: 'Beta' },
    { id: 3, text: 'Gamma' },
  ])

  return <ul>{() => items().map((item) => <li key={item.id}>{item.text}</li>)}</ul>
}
```

#### Element Depth Optimization

Pyreon tracks element nesting depth during mount. When a child is nested inside a parent element, its cleanup function can skip DOM removal (since removing the parent handles that). This avoids allocating a `removeChild` closure for every nested element, significantly reducing memory overhead in large trees.

### Unmounting

The cleanup function returned by `mount` performs:

1. **Effect disposal** -- All `renderEffect` and `effect` instances created during mount are stopped.
2. **onUnmount hooks** -- Component `onUnmount` callbacks are fired in reverse mount order.
3. **onMount cleanup** -- Return values from `onMount` callbacks are called.
4. **DOM removal** -- All mounted DOM nodes are removed from the container.
5. **Ref cleanup** -- `ref.current` is set back to `null`.
6. **DevTools unregistration** -- Component entries removed from the DevTools panel.

```ts
const unmount = mount(<App />, document.getElementById("app")!)

// Perform a full teardown
unmount()
// The container is now empty, all effects are stopped,
// all event listeners are removed.
```

## Hydration

### hydrateRoot

Hydrate a server-rendered container with a Pyreon VNode tree. Reuses existing DOM elements for static structure, attaches event listeners and reactive effects without re-rendering. Falls back to fresh mount for dynamic content.

```tsx
import { hydrateRoot } from '@pyreon/runtime-dom'

const unmount = hydrateRoot(document.getElementById('app')!, <App />)
```

#### How Hydration Works

The hydration strategy is "walk-and-claim" -- it walks the VNode tree in parallel with the live DOM and:

- **Static elements** are matched by tag position, with props (events + reactive effects) attached.
- **Static text** is reused as-is.
- **Reactive text** is reused with a reactive effect attached to `.data`.
- **Components** are called, and their output is matched against the DOM subtree.
- **For lists** use SSR hydration markers (`<!--pyreon-for-->`) for boundary detection.
- **Fragments** are transparent -- children matched directly against DOM nodes.
- **Portals** always remount into their target container.

#### Reactive children ADOPT the server DOM, they don't rebuild it

A **reactive child** — an accessor (`{() => cond() ? <A/> : <B/>}`), a component's sole child, a `<Show>`/`<Match>` branch, anything that can re-render a variable range of DOM — has a runtime-unknowable extent (zero nodes, one, or many), so SSR wraps its range in comment markers (`<!--$-->…<!--/$-->`). Older Pyreon versions used those markers only to find the range and **discard** it: hydration always mounted a fresh client-side tree and threw the server's DOM away.

Both hydration paths for a reactive accessor — the marker-delimited range path and the sole-child path used when an accessor is the ONLY child of its element (whose tag boundary already delimits the extent, so SSR elides the markers entirely) — now **adopt** the server's existing nodes instead, exactly when the client's first render *agrees* with what the server produced. Concretely: if you reload a page whose reactive region rendered `<b>hello</b>` on the server and the client's first render also produces `<b>hello</b>`, hydration reuses that very DOM node rather than removing it and mounting a new one. The practical difference is real and observable:

- Text a user typed into an uncontrolled input *before* the JS bundle finished loading is **not** wiped by hydration. For fields that your app gives a value, see [What a visitor did before hydration](#what-a-visitor-did-before-hydration).
- Focus and scroll position inside the adopted region are preserved.
- Any DOM listener a non-Pyreon script attached to that region before hydration survives.

**The client's first render is still the source of truth.** Adoption is an optimization that fires only when server and client agree — if the client's first render produces something DIFFERENT (or renders nothing, e.g. an accessor guarded by client-only state), the server's range is discarded and rebuilt exactly as before. You don't configure this; it's automatic and falls back safely. `_tpl()`-compiled component-root templates get the same treatment — a component whose entire output is one compiled template can adopt its SSR nodes rather than clone a fresh template instance.

#### What a visitor did before hydration

On a slow connection a visitor can fill in a form before your JavaScript is there. What they typed, ticked or chose counts as if they did it right after hydration: the field keeps it, and gets its `input` and `change` events once your handlers are attached. So a signal behind the field has it too.

```tsx
const email = signal('')

// The visitor has typed "ada@" by the time this hydrates: the field and the signal both have it.
return <input type="email" value={email()} onInput={(e) => email.set(e.currentTarget.value)} />
```

- **The visitor wins.** Over the value the server rendered, and over a stored value that the app sets while it hydrates.
- **A text that is still being typed** keeps its caret. It gets `input` now, and `change` when the visitor leaves the field, as always.
- **A part that hydrates later**, an island, a `lazy` or an async component, does the same when its own turn comes. Every handler of your app hears of a change once: those around the part when the page is hydrated, those inside when the part is.
- **A choice that your app does not have**, an `<option>` that only the server rendered, is dropped, without an event.

The compiler turns this on when it sees a field in your source: `<input>`, `<textarea>` and `<select>`, the same with `h('input')`, `<Element tag="input">`, `<Dynamic component="input">` or `styled('input')`, and a component of `@pyreon/*` that is a field: `Field`, `Select` and `Toggle` of `@pyreon/primitives`, or the `Field` of a feature. A compat package turns it on by itself, whatever your source looks like.

It cannot see a tag that is only known when the app runs, like `<Dynamic component={question.kind} />`, or a field inside a package that was built without the compiler. If your app has no other field, call it yourself, once before `hydrateRoot()`. An app that is not compiled does the same. In development a warning names such a field.

If you write a package that is built without the compiler, call `trackVisitorChanges()` at the top of the module that holds the field. An app that uses the field then needs nothing.

```tsx
import { hydrateRoot, trackVisitorChanges } from '@pyreon/runtime-dom'

trackVisitorChanges()
hydrateRoot(document.getElementById('app')!, <App />)
```

The events are new ones, so a listener that was on the page before hydration, such as a script for statistics, hears the change a second time. `event.isTrusted` is `false` for them.

Not carried over:

- A field that does not look changed: one that ends with the value it began with, or that the browser filled in again after Reload or Back.
- A text in a `contenteditable` element. It stays or goes with the element, and no event is sent for it.
- A click. A checkbox whose handler only listens to `click` keeps its tick, but the handler does not run: use `onChange`.
- A field in a part that is mounted new because it does not match the server's HTML.
- Anything in a browser without the CSS selector `:user-valid` (before Chrome 119, Firefox 88 and Safari 16.5). There the field gets the value of the app.

#### DOM Cursor Helpers

During hydration, the walker skips comment nodes and whitespace-only text nodes to find "real" DOM nodes. This ensures that formatting whitespace in server-rendered HTML does not cause mismatches.

#### Styles

When the browser renders a `style` for an element, it replaces the whole `style` the server sent, also what a script or a library wrote there before hydration. What a `ref`, `onMount` or a library sets afterwards stays as long as your style is an object: an update writes the names the object has and removes the ones it no longer has. A style given as text replaces everything. An element without a `style` in the browser's JSX keeps what it has.

#### Hydration with JSX

```tsx
import { hydrateRoot } from '@pyreon/runtime-dom'

// Server-rendered HTML is already in #app
const unmount = hydrateRoot(document.getElementById('app')!, <App />)
```

#### SSR + Hydration Full Example

```tsx
// --- server.ts ---
import { renderToString } from '@pyreon/runtime-server'

const html = await renderToString(<App />)
const page = `
  <!DOCTYPE html>
  <html>
    <body>
      <div id="app">${html}</div>
      <script src="/client.js"></script>
    </body>
  </html>
`

// --- client.ts ---
import { hydrateRoot } from '@pyreon/runtime-dom'

hydrateRoot(document.getElementById('app')!, <App />)
```

#### Compiled templates: an empty element filled by a value

A compiled template leaves an element empty when its only child is a value the compiler cannot type, `<td>{row.cell}</td>` or `<span>a{vNode}b</span>`. When that value is structure (a VNode, an array, a fragment, a component, or an accessor returning one), the server renders it there with no markers, and hydration adopts those nodes: node identity is kept, handlers and live children inside stay connected. The element is claimed by identity, never by position. A `ref` runs once the value is adopted, so it sees the element's content exactly as a fresh client render's ref does. A spread on that element or one of its ancestors runs before the value is set, and sees the element empty, as it does on a fresh client render. If it puts nodes into the element (`dangerouslySetInnerHTML`), the value mounts fresh after them and the server's nodes for it are dropped. Hydration removes only server content it recorded, so nothing a ref inserted is ever removed.

#### Hydration Mismatch Handling

When the server's HTML is not what the client renders, Pyreon reports the difference and corrects it node by node: what fits stays (the element, its text, what a visitor typed), what the server did not have is created, and what the client does not render is removed. A compiled template that differs is replaced as a whole.

Every element, row of a list, accessor (`{() => …}`) and async component has bounds of its own. A difference inside one never touches what stands beside it.

An attribute that only the server sent stays, and a different attribute is not reported.

Two things keep the server's content although the client did not render it: a component that threw without an `<ErrorBoundary>` around it, and one that is still loading. The content stays until the component is there or the part of the page it is in renders again. While a component is loading, what the server sent for it is not connected: a click on it does nothing. Once it has loaded, it is compared with what the component renders, also where the server rendered something else.

Common causes of hydration mismatches:

- **Date/time rendering** that differs between server and client.
- **Browser-specific APIs** (e.g., `window.innerWidth`) used during render.
- **Random values** or UUIDs generated during render.
- **Conditional rendering** based on client-only state.

#### An element that a script fills

An element that the client renders without children is empty after hydration, as it is after a client-side navigation. What a script put into it before hydration (a map, a widget, a page of its own with `hydrateRoot`) is removed and reported.

Fill it in a `ref`, or in the `onMount` of the component that renders it. Both run after the element was emptied, and what they put in stays:

```tsx
<div ref={(el) => el && startMap(el)} />
```

If the content has to be there before, say that the page does not know it. Hydration then leaves the element alone:

```tsx
<div id="map" dangerouslySetInnerHTML={{ __html: '' }} />
```

Not emptied are a custom element (a name with a dash, which fills itself), a `<textarea>` (its text is its value), an element with `contenteditable` and what is in it (a visitor may have written there), `<html>`, `<head>`, `<body>` and the container that you hydrate. In a compiled element without children, one text with nothing beside it stays too, and is not reported.

### Hydration Debug

Enable or disable hydration mismatch warnings:

```ts
import { enableHydrationWarnings, disableHydrationWarnings } from '@pyreon/runtime-dom'

enableHydrationWarnings() // log warnings when DOM doesn't match VNode
disableHydrationWarnings() // silence warnings (production)
```

Warnings are enabled automatically in development (`NODE_ENV !== "production"`). Each warning includes:

- **Mismatch type**: `tag` (an element where the tree expected another element or text) or `text` (different text)
- **Expected value**: What the VNode tree expected
- **Actual value**: What the DOM contained
- **Path**: Human-readable location in the tree, e.g. `root > div > span`

Example warning output:

```
[Pyreon] Hydration mismatch (tag): expected h1, got h2 at root > div > span
```

The `HydrationMismatchType` union also contains `'missing'`, but nothing reports it today: every mismatch the hydrator corrects is reported as `tag` or `text`.

#### Debugging Hydration Issues

```tsx
import { enableHydrationWarnings } from '@pyreon/runtime-dom'

// Enable during development
if (import.meta.env.DEV) {
  enableHydrationWarnings()
}

// Now hydrate -- mismatches will be logged to console
hydrateRoot(document.getElementById('app')!, <App />)
```

#### onHydrationMismatch — telemetry hook

For wiring hydration-mismatch reports into Sentry / Datadog / observability tooling without depending on `console.warn` parsing, register a structured callback:

```ts
import { onHydrationMismatch } from '@pyreon/runtime-dom'

onHydrationMismatch((mismatch) => {
  // mismatch: { type, expected, actual, path, timestamp } (type is 'tag' or 'text' in practice)
  reportError({
    component: 'hydration',
    phase: 'mismatch',
    error: new Error(`Hydration ${mismatch.type} mismatch at ${mismatch.path}`),
    metadata: mismatch,
  })
})
```

The hook fires on every hydration mismatch (in addition to the dev-mode console warning when `enableHydrationWarnings()` is on), so a single call surfaces the full mismatch flow to your telemetry pipeline. Returns a disposer that unregisters the listener.

#### Compiled JSX (`_tpl`) reports in development

Most JSX compiles to `_tpl` templates that adopt the server's DOM in place. In development, a compiled template reports what it corrects with the same message and handler payload as `h()` content: text it rewrites (`root > p > text` for a static child, `> reactive` for a bound one), and an element it cannot adopt because the server rendered a different tag or text there (the first difference, as `tag` or `text`). The rule is that a mismatch is reported exactly when hydration changes what the server rendered. A value the server already rendered is never reported, and any rewrite is, whitespace-only included, as on the `h()` path. Attribute differences are not reported on either path.

These compiled-path reports are development-only, so they cost production bundles nothing. So are the ones for a text in a row of an `h()` list. In production, `onHydrationMismatch` still receives every other `h()`-path mismatch.

## Template Cloning

Template cloning is Pyreon's optimization for repetitive DOM structures. Instead of creating elements one by one with `createElement` + `setAttribute`, it parses HTML once into a `<template>` element and clones it via `cloneNode(true)` -- approximately 5-10x faster.

### createTemplate

Creates a row/item factory backed by HTML template cloning. The HTML string is parsed exactly once via `<template>.innerHTML`. Each call to the returned factory clones the root element via `cloneNode(true)`.

```ts
import { createTemplate } from '@pyreon/runtime-dom'

interface Row {
  id: number
  label: Cell<string>
}

const rowFactory = createTemplate<Row>('<tr><td></td><td></td></tr>', (el, row) => {
  const td1 = el.firstChild as HTMLElement
  const td2 = td1.nextSibling as HTMLElement
  td1.textContent = String(row.id)
  const text = document.createTextNode(row.label.peek())
  td2.appendChild(text)
  const unsub = row.label.subscribe(() => {
    text.data = row.label.peek()
  })
  return unsub // cleanup function
})

// Usage: rowFactory(row) returns a NativeItem for direct DOM insertion
```

#### createTemplate API

```ts
function createTemplate<T>(
  html: string,
  bind: (el: HTMLElement, item: T) => (() => void) | null,
): (item: T) => NativeItem
```

**Parameters:**

| Parameter | Type                            | Description                                                                                                                                                           |
| --------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `html`    | `string`                        | HTML string for the template. Parsed once.                                                                                                                            |
| `bind`    | `(el, item) => cleanup \| null` | Wiring function. Receives the cloned element and the item data. Should set up text content, event listeners, and reactive effects. Return a cleanup function or null. |

**Returns:** A factory function `(item: T) => NativeItem` that clones the template and wires it up.

#### NativeItem

The `NativeItem` type is a lightweight container for pre-built DOM elements:

```ts
interface NativeItem {
  el: HTMLElement
  cleanup: (() => void) | null
  // plus the mark that tells the renderer this is a NativeItem
}
```

Only `createTemplate` and compiled JSX create one. A plain object with the same keys is text, like any other object.

When `mountChild` encounters a `NativeItem`, it inserts the element directly without VNode processing -- zero allocation overhead.

#### Real-World Example: High-Performance Table

```ts
import { createTemplate } from '@pyreon/runtime-dom'
import type { Signal } from '@pyreon/reactivity'

interface Product {
  id: number
  name: Signal<string>
  price: Signal<number>
  inStock: Signal<boolean>
}

const productRow = createTemplate<Product>(
  `<tr class="product-row">
    <td class="id"></td>
    <td class="name"></td>
    <td class="price"></td>
    <td class="stock"><span></span></td>
  </tr>`,
  (el, product) => {
    const cells = el.children
    const idCell = cells[0] as HTMLElement
    const nameCell = cells[1] as HTMLElement
    const priceCell = cells[2] as HTMLElement
    const stockSpan = cells[3]?.querySelector('span') as HTMLElement

    // Static binding
    idCell.textContent = String(product.id)

    // Reactive bindings
    const nameText = document.createTextNode(product.name.peek())
    nameCell.appendChild(nameText)

    const priceText = document.createTextNode('')
    priceCell.appendChild(priceText)

    const cleanups = [
      product.name.subscribe(() => {
        nameText.data = product.name.peek()
      }),
      product.price.subscribe(() => {
        priceText.data = `$${product.price.peek().toFixed(2)}`
      }),
      product.inStock.subscribe(() => {
        stockSpan.textContent = product.inStock.peek() ? 'In Stock' : 'Out of Stock'
        stockSpan.className = product.inStock.peek() ? 'badge-green' : 'badge-red'
      }),
    ]

    return () => cleanups.forEach((fn) => fn())
  },
)
```

### \_tpl (Compiler Internal)

The compiler-emitted template instantiation function. Parses the HTML once (cached globally), clones for each call, and runs the bind function to wire up dynamic parts. You do not call this directly -- the compiler generates `_tpl` calls automatically.

```js
// Compiler output example, for <div class="box"><span>{text()}</span></div>:
_tpl('<div class="box"><span> </span></div>', (__root) => {
  const __e0 = __root.firstElementChild
  const __t1 = __e0.firstChild
  const __d0 = _bindText(text, __t1)
  return __d0
})
```

Note the template bakes a single space (`<span> </span>`) rather than an empty tag — that's what gives the sole dynamic text node an existing `firstChild` to bind to in the clone, instead of having to insert one. `_bindText` subscribes directly to the source (a signal or a plain function) and writes to the text node's `.data` — no intermediate `renderEffect` allocation. See [`@pyreon/compiler`'s Reactive Text Nodes](/docs/compiler#reactive-text-nodes) for the full set of binding shapes (sole dynamic text, fused mixed content, and mixed element/expression children each compile differently).

#### How the Compiler Uses \_tpl

When the Pyreon compiler detects a static JSX element tree, it emits `_tpl(html, bindFn)` instead of nested `h()` calls. Benefits:

- `cloneNode(true)` is approximately 5-10x faster than sequential `createElement` + `setAttribute`.
- Zero VNode / props-object / children-array allocations per instance.
- Static attributes are baked into the HTML string (no runtime prop application).

**Before optimization (h calls):**

```tsx
<div class="box">
  <span>{text()}</span>
</div>
```

**After optimization (\_tpl):**

```ts
_tpl('<div class="box"><span> </span></div>', (__root) => {
  const __e0 = __root.firstElementChild as HTMLElement
  const __t1 = __e0.firstChild as Text
  const __d0 = _bindText(text, __t1)
  return __d0
})
```

#### Template Cache

`_tpl` uses a global `Map<string, HTMLTemplateElement>` cache. The same HTML string always reuses the same parsed template, so even components that appear thousands of times (e.g., list items) only parse the HTML once.

## Props

### applyProp / applyProps

Apply props to a DOM element. Handles event listeners, reactive values, static attributes, classes, styles, and innerHTML sanitization.

```ts
import { applyProp, applyProps } from '@pyreon/runtime-dom'

// Apply all props at once
const cleanup = applyProps(el, {
  class: () => (active() ? 'on' : 'off'),
  onClick: handleClick,
  disabled: () => loading(),
})

// Apply a single prop
const cleanup = applyProp(el, 'class', () => theme())
```

#### applyProps API

```ts
function applyProps(el: Element, props: Props): (() => void) | null
```

Iterates all props (except `key` and `ref`) and calls `applyProp` for each. Returns a single chained cleanup function, or `null` if no props need teardown. Uses `for-in` instead of `Object.keys()` to avoid allocating a keys array.

#### applyProp API

```ts
function applyProp(el: Element, key: string, value: unknown): (() => void) | null
```

Returns a cleanup function if the prop creates a subscription (event listener or reactive effect), or `null` for static props.

### Prop Handling Rules

#### Event Listeners

Props matching `onXxx` (e.g., `onClick`, `onInput`, `onMouseEnter`) are registered via `addEventListener`. The handler is automatically wrapped in `batch()` so multiple signal writes from one handler coalesce into a single DOM update.

```tsx
function Counter() {
  const count = signal(0)
  const name = signal('')

  return () => (
    <div>
      {/* batch() wraps the handler -- both signal writes
          produce only one DOM update */}
      <button
        onClick={() => {
          count.update((c) => c + 1)
          name.set(`Count ${count.peek()}`)
        }}
      >
        Increment
      </button>
      <p>{name()}</p>
    </div>
  )
}
```

The event name is derived by lowercasing the third character and taking the rest: `onClick` becomes `click`, `onMouseEnter` becomes `mouseenter`.

#### Typed Event Targets

Event handlers receive a `TargetedEvent<E>` where `currentTarget` is typed to the element. No more manual casts:

```tsx
// currentTarget is typed as HTMLInputElement -- no cast needed
<input onInput={(e) => name.set(e.currentTarget.value)} />

// currentTarget is typed as HTMLSelectElement
<select onChange={(e) => choice.set(e.currentTarget.value)}>
  <option value="a">A</option>
  <option value="b">B</option>
</select>
```

The `TargetedEvent` type is exported from `@pyreon/core` for use in explicit type annotations.

#### Supported Events

In addition to standard DOM events (`onClick`, `onInput`, `onChange`, `onKeyDown`, etc.), Pyreon supports:

- `onBeforeInput` -- fires before the input value changes, with access to `inputType` and `data`
- `onInvalid` -- fires when a form element fails constraint validation
- `onResize` -- fires when the element is resized (useful with `ResizeObserver`-backed elements)
- `onToggle` -- fires when a `<details>` element is opened or closed

#### Reactive Props

Any non-event function prop is treated as reactive. A `renderEffect` re-evaluates it whenever its signal dependencies change:

```tsx
<button
  class={isActive() ? 'active' : 'inactive'}
  style={() => ({ color: theme() === 'dark' ? 'white' : 'black' })}
  aria-label={() => `Item ${index()}`}
  data-count={() => String(count())}
  disabled={() => isLoading()}
/>
```

Each reactive prop creates one lightweight `renderEffect`. When the signal changes, only that specific DOM operation runs -- no diffing, no reconciliation.

#### Classes

The `class` prop accepts strings, arrays, objects, or nested combinations. Under the hood, values are resolved using `cx()` (exported from `@pyreon/core`). Both static and reactive values are supported:

```tsx
// Static string
<div class="card shadow" />

// Reactive string
<div class={`card ${selected() ? "selected" : ""}`} />

// Array of classes (falsy values are filtered out)
<div class={["card", isActive() && "active", size() && "large"]} />

// Object syntax (keys with truthy values are included)
<div class={{ card: true, active: isActive(), disabled: isDisabled() }} />

// Nested mix of strings, arrays, and objects
<div class={["base", { active: isActive() }, size() && "lg"]} />

// Using className (alias)
<div className="container" />
```

You can also use `cx()` directly for composing class names outside of JSX:

```ts
import { cx } from '@pyreon/core'

// one argument: a string, an array or an object
const className = cx(['btn', props.variant && `btn-${props.variant}`, { disabled: props.disabled }])
```

#### Styles

The `style` prop accepts a string or an object:

```tsx
// String style
<div style="color: red; font-size: 14px" />

// Object style
<div style={{ color: "red", fontSize: "14px" }} />

// Reactive object style
<div style={() => ({
  color: theme() === "dark" ? "white" : "black",
  backgroundColor: theme() === "dark" ? "#1a1a1a" : "#fff",
  transform: `translateX(${offset()}px)`,
})} />
```

Object styles are applied per-property via `el.style.setProperty(kebabKey, cssValue)` — **not** `Object.assign(el.style, value)`. This matters for two behaviors `Object.assign` can't give you:

- **Stale-key removal.** The runtime remembers the declarations it wrote on the last pass, per element and only as long as the element lives. If a key present in the *previous* style object is absent from the *new* one, it's explicitly `removeProperty`'d — the property doesn't just linger with its old value. `Object.assign` would leave it stale, since assignment only ever adds/overwrites.
- **A value that is not set.** `null`, `undefined` and a boolean mean that the object does not set the property: `style={{ background: active() ? 'red' : null }}` and `style={{ background: active() && 'red' }}` remove the `background` declaration entirely when `active()` is false, also one that somebody else has set. `String(null)` is the string `"null"`, an invalid CSS value the browser would otherwise silently ignore (leaving the *previous* value in place) — the runtime calls `removeProperty` for such a value instead.

Object keys are converted from camelCase to kebab-case (`fontSize` → `font-size`) before being set, except custom properties (`--my-var`), which pass through unchanged.

**Auto-px for numeric values:** When a style property expects a length and you pass a number, Pyreon automatically appends `px`. This applies to properties like `width`, `height`, `padding`, `margin`, `fontSize`, `borderRadius`, `top`, `left`, etc. Properties that are unitless (like `opacity`, `zIndex`, `flex`, `lineHeight`) are left as-is.

```tsx
// Numbers are auto-converted to px for length properties
<div style={{ width: 200, height: 100, padding: 16, opacity: 0.5 }} />
// Equivalent to: style="width: 200px; height: 100px; padding: 16px; opacity: 0.5"
```

#### Data Attributes

Data attributes work like any other attribute:

```tsx
<div
  data-testid="user-card"
  data-user-id={String(userId())}
  data-active={() => String(isActive())}
/>
```

#### ARIA Attributes

ARIA attributes are set as standard attributes. A boolean is written as the word `"true"` or `"false"` (see [`true` and `false` as Words](#true-and-false-as-words)), so you can pass one directly:

```tsx
<button
  aria-label={isOpen() ? 'Close menu' : 'Open menu'}
  aria-expanded={() => isOpen()}
  aria-controls="nav-menu"
  role="button"
/>
```

#### Boolean Attributes

On an HTML boolean attribute, a boolean toggles its **presence**: `true` adds the attribute (empty string), `false` removes it:

```tsx
<input
  disabled={isSubmitting()}
  readOnly={() => !canEdit()}
  required
/>
```

#### `true` and `false` as Words

Some attributes take the words `true` and `false`, and there a boolean is written as its word. A missing or an empty value means something else on them: `draggable=""` leaves the choice to the browser, `spellcheck=""` turns the check on, and a screen reader takes `aria-checked=""` for "not set".

| Attribute | `true` | `false` |
| --- | --- | --- |
| `aria-*` | `aria-expanded="true"` | `aria-expanded="false"` |
| `draggable`, `spellcheck`, `contenteditable`, `writingsuggestions` | `draggable="true"` | `draggable="false"` |
| `preserveAlpha` (SVG) | `preserveAlpha="true"` | `preserveAlpha="false"` |
| `value` | `value="true"` | `value="false"` |
| every other attribute | present, `hidden=""` | missing |

`null` and `undefined` remove any attribute. A text is written as you give it: `translate="no"`, `<img width="100%">`. The rule is the same for `h()`, in compiled templates and on the server, so hydration finds what it expects.

#### DOM Properties

When a key exists as a property on the element (e.g., `value`, `checked`, `selected`), Pyreon generally sets the DOM property directly instead of using `setAttribute`. This ensures correct behavior for form elements:

```tsx
<input
  value={inputValue()}
  type="text"
/>

<select>
  <option selected={() => choice() === "a"} value="a">A</option>
  <option selected={() => choice() === "b"} value="b">B</option>
</select>
```

Some important qualifications to "sets the property directly":

- **`data-*` and `aria-*` are ALWAYS attribute semantics**, even when the tag happens to have a same-named JS property (custom elements in particular). Setting them as attributes keeps `getAttribute`/`dataset`/CSS attribute selectors/SSR-rendered HTML all in agreement.
- **`value` on `<input>`/`<textarea>` also reflects `defaultValue` on the first write.** A property assignment alone (`el.value = x`) never updates the element's content attribute, but `form.reset()` restores from that attribute — so without this, a client-mounted page's `form.reset()` would clear a field that a *hydrated* page's `form.reset()` correctly restored, purely because SSR could only ever have emitted an attribute. Pyreon establishes `defaultValue` once (not on every keystroke of a controlled input, which would drag the reset target along with typing) so `form.reset()` behaves identically whether the page was hydrated or client-mounted.
- **`checked` and `selected` work the same way.** The property is the live state, so a signal moves it also after the user has clicked. Its first value becomes the attribute, which is what `form.reset()` returns to.
- **The order of `value`, `type`, `min`, `max` and `step` does not matter.** A range ends at 100 until it has another `max`, so the browser cuts `value={150}` when it comes first. Pyreon remembers the value and writes it again after each of these attributes: `<input type="range" value={150} max={200} />` shows 150, also when a `max` that comes from a signal rises later. Once the user changes the field, their choice stays until you write another value. A `defaultValue` comes back in the same way. Like the late options of a `<select>` below, this ships only with apps that need it: the compiler emits a `trackInputLimits()` call in each module with a range whose limits can change or stand after its value, or with a `type` that can change. A component with `type="range"`, such as a styled input, counts as well. It cannot look into a spread, so write `type="range"` on the element itself: `<input type="range" {...props} />`. An app that gets the type from a spread, is not compiled, or uses a compat package calls `trackInputLimits()` once itself. A warning in development says so when a range was cut for that reason.
- **Name radio groups by id, not by position.** With `` name={`answer-${index()}`} `` a new first row shares its name with an old one until all rows are renamed, and the browser keeps only one checked button for each name, so some rows lose their answer. `` name={`answer-${row.id}`} `` avoids it.
- **A property that would change a text is not used.** `el.translate = "no"` turns translation on, and `img.width = "100%"` sets 0. Where the property is a boolean or a number, a text is written as the attribute.
- **`<select value>` is a special case (works correctly, but the mechanics are worth knowing).** `<select>` has no `value` CONTENT attribute at all — the HTML parser ignores one if you write it — and the `.value` PROPERTY setter selects the matching `<option>`, so it can only work correctly once the `<option>` children exist. The compiler defers a select's `value` binding until AFTER its children are mounted (both statically and reactively), and SSR marks the matching `<option selected>` instead of emitting a dead `value=` attribute. The value is applied at mount and, if its option is not there yet (a `<For>` over a list that loads after mount, options swapped in by `<Show>`, inside an `<optgroup>` too), again as soon as a matching option arrives, unless the user has picked an option before that. After it has been applied, the select is uncontrolled: a user's pick, an `onChange` that declines the change, or a removed option is not undone on later option updates, and a value with no matching option leaves the browser's default selection. To select something else from code, set the signal. A nullish `value` leaves the selection to the options' own `selected`, and a `multiple` select is left to the browser. The late-option handling ships only with apps that use it: the compiler emits a `trackSelectOptions()` call (from `@pyreon/runtime-dom`) in each module that renders `<select value>` or a `<select {...spread}>` (a spread may carry `value`), or that makes a select from the tag's name: `styled('select')`, `h('select', { value })`, a component with `tag="select"`, a rocketstyle component with `tag: 'select'`. It does not see a name that comes from a variable or a function (`h(tag, …)`, `component={() => 'select'}`), `styled['select']`, `Pyreon.h('select')` of a namespace import, or a library that was not compiled; such an app, one that is not compiled itself, or one with a compat package calls `trackSelectOptions()` once when it starts. You don't need to do anything differently — `<select value={choice()}>...</select>` just works — but if you're debugging a select that shows the wrong initial option, this ordering is usually why.
- **A property that turns out to be read-only never crashes the mount.** A handful of DOM properties that look assignable are actually getter-only IDL accessors (`input.list`, `input.form`, `select.options`, `table.rows`, `video.buffered`, …). Pyreon tries the property assignment and falls back to `setAttribute` if it throws — so `<input list="my-datalist">` (an ordinary, documented prop) works correctly instead of crashing strict-mode code with "Cannot set property list which has only a getter".
- **The parts of a link's URL are attributes.** `protocol`, `username`, `password`, `host`, `hostname`, `port`, `pathname`, `search` and `hash` are properties of `<a>` and `<area>` that rewrite `href`. As props they are written as plain attributes, as on the server; build the whole URL in `href`.
- **SVG and MathML elements always use `setAttribute`**, never property assignment — many of their properties (`SVGRectElement.x`, `SVGMarkerElement.refX`, …) are read-only `SVGAnimated*` accessors, so property assignment would throw for those elements categorically. This matches React, Vue, and Solid.

#### URL Attribute Security

Pyreon blocks `javascript:` and `vbscript:` URIs (and `data:text/html`, script-bearing `data:image/svg+xml`, and similar executable `data:` payloads) in URL-bearing attributes — `href`, `src`, `action`, `formaction`, `poster`, `cite`, `data`, and SVG's `xlink:href` (checked under either the `xlink:href` or plain `href` spelling, and both `formaction`/`formAction` casings). This logic is shared verbatim between the client `h()` path, the compiled-template path, and SSR — one guard, so a URL that's blocked client-side can never sneak through as raw SSR HTML. The value is converted to a string once, the guard decides on that string, and that string is what is written, so an array or an object is judged by the text it becomes. A blocked URL means no attribute, on the first render and on an update alike. In development mode, a warning is logged:

```tsx
// This will be blocked:
<a href="javascript:alert('xss')">Click me</a>
// [Pyreon] Blocked unsafe URL in "href" attribute: javascript:alert('xss')

// These are safe:
<a href="https://example.com">Safe link</a>
<a href="/relative/path">Relative link</a>
<img src="https://example.com/image.png" />
```

`data:image/...` is a narrower, deliberate exception: on `src`/`poster` of an image-context tag (`<img>`, `<picture>`'s `<source>`, `<video poster>`, …) a raster `data:` URI, or an `image/svg+xml` one decoded and scanned for embedded `<script>`/event-handler content, is allowed through — this is what lets `@pyreon/zero`'s own `<Image>` blur/color placeholders (`data:image/webp;base64,…`) render at all. `data:text/html` and any other non-image `data:` scheme stay blocked everywhere.

Two more details:

- **`TrustedScriptURL`.** On a page that enforces Trusted Types, pass the trusted object to `<script src>`. Its text is checked like any other, and the object itself is what is written. Mounting parses markup, so such a page also needs a `default` policy with `createHTML`.
- **SVG animation values are not URL attributes.** The guard does not read `values`, `from`, `to` and `by` of `<animate>` and `<set>`, also when `attributeName` is `href`. Do not build an animation from untrusted text. (The built-in sanitizer removes both elements.)

### innerHTML and dangerouslySetInnerHTML

#### innerHTML (Sanitized)

The `innerHTML` prop is automatically sanitized **in the browser**:

```tsx
// Automatically sanitized -- safe (client-side)
<div innerHTML={userContent} />
```

It uses the first of these that is there:

1. **Your sanitizer**, when one is registered with `setSanitizer`.
2. **The browser's Sanitizer API** (`el.setHTML()`).
3. **The built-in allowlist sanitizer** (below).

**Server-side (SSR / SSG / streaming): `innerHTML` FAILS LOUD.** Its sanitizer is
DOM-based (`DOMParser`) and cannot run in Node, so the server renderers throw a
clear `[Pyreon]` error rather than emit the value raw — emitting attacker-controlled
markup would execute at initial HTML parse, *before* hydration could sanitize it (a
stored/reflected XSS). If you need `innerHTML` on a server-rendered page:

- **Untrusted content** — render the element in a **client-only island / SPA route**
  so sanitization happens in the browser.
- **Trusted content, or your own server-safe sanitizer** — use
  `dangerouslySetInnerHTML` (below), optionally pre-sanitized with DOMPurify+jsdom
  or `sanitize-html` on the server.

#### dangerouslySetInnerHTML (Raw)

For trusted HTML content, use `dangerouslySetInnerHTML` with an `__html` property:

```tsx
// Raw HTML -- you own sanitization
<div dangerouslySetInnerHTML={{ __html: trustedHtml }} />
```

On a page that the server rendered, the browser keeps the HTML of the server and does not compare it, as in React. HTML that is different in the browser, such as the preview of a stored draft, appears with its next change. To show it at once, set it after the page is hydrated:

```tsx
const html = signal('')
onMount(() => {
  html.set(render(draft()))
})

return <div dangerouslySetInnerHTML={{ __html: html() }} />
```

#### outerHTML and outerText are not props

Both replace the element itself, and a prop describes the element it is on. No renderer writes them, whether they come from JSX or from a spread object; in development mode the browser logs a warning. Use one of the content props above.

### HTML Sanitization

| HTML goes through | Sanitized? |
| --- | --- |
| the `innerHTML` prop, in the browser | Yes, by the first sanitizer in the list above |
| the `innerHTML` prop, on the server | Not rendered: the server renderers throw |
| `sanitizeHtml(html)` | Yes, by your sanitizer or the built-in one |
| `dangerouslySetInnerHTML` | **No**, in the browser and on the server. `setSanitizer` does not apply to it |
| `<iframe srcdoc>`, `createTemplate(html)`, a write through a `ref` | **No** |

#### sanitizeHtml

The `sanitizeHtml` function returns a sanitized HTML string. It uses your sanitizer when one is registered with `setSanitizer`, and the built-in allowlist sanitizer otherwise. `@pyreon/vite-plugin` adds the built-in one to a module that uses the `innerHTML` prop; to call `sanitizeHtml` on its own, add `import '@pyreon/runtime-dom/sanitizer'` once, or it throws.

`sanitizeHtml` is DOM-based, so it runs in the browser only. In a no-DOM
environment (Node/SSR) with no custom sanitizer registered it **throws** with an
actionable message rather than returning unsanitized HTML — the server-rendered
`innerHTML` prop relies on this and fails loud (see above).

```ts
import { sanitizeHtml } from '@pyreon/runtime-dom'

const safe = sanitizeHtml("<script>alert('xss')</script><p>Safe</p>")
// "<p>Safe</p>"

const safe2 = sanitizeHtml('<img onerror="hack()" src="x">')
// '<img src="x">'

const safe3 = sanitizeHtml('<a href="javascript:alert(1)">Link</a>')
// '<a>Link</a>'
```

#### Built-in Fallback Sanitizer

The built-in fallback sanitizer:

- Parses HTML via `DOMParser` into a temporary document.
- Walks the node tree recursively.
- **Allows** safe HTML tags (block + inline elements, no scripts/embeds/forms) **and a curated safe-SVG profile** — shape, gradient, pattern, clip/mask, text, and filter-primitive elements — so inline icons (`innerHTML="<svg>…</svg>"`) render instead of being stripped to blank.
- **Strips** event handler attributes (`onclick`, `onerror`, etc.).
- **Blocks** `javascript:` and `data:` URLs in `href`, `src`, `action`, and similar attributes — including SVG's `xlink:href`.
- **Excludes** the XSS-capable SVG elements: `<script>`, `<foreignObject>` (embeds arbitrary HTML), `<style>`, and SMIL animation elements (`<animate>` / `<set>` — the `attributeName="href"` animation-XSS vector).
- Replaces any other unsafe element with its text content.

For richer SVG (or a stricter policy), set a custom sanitizer via `setSanitizer` (e.g. DOMPurify).

Safe tags include: `a`, `abbr`, `address`, `article`, `aside`, `b`, `blockquote`, `br`, `code`, `dd`, `del`, `details`, `div`, `dl`, `dt`, `em`, `figcaption`, `figure`, `footer`, `h1`-`h6`, `header`, `hr`, `i`, `ins`, `kbd`, `li`, `main`, `mark`, `nav`, `ol`, `p`, `pre`, `q`, `s`, `section`, `small`, `span`, `strong`, `sub`, `summary`, `sup`, `table`, `tbody`, `td`, `tfoot`, `th`, `thead`, `time`, `tr`, `u`, `ul`, `var`, `wbr`, and more.

#### setSanitizer

Register your own sanitizer. The `innerHTML` prop and `sanitizeHtml` then use it in every browser, instead of the browser's Sanitizer API and the built-in one:

```ts
import { setSanitizer } from '@pyreon/runtime-dom'

// With DOMPurify:
import DOMPurify from 'dompurify'
setSanitizer((html) => DOMPurify.sanitize(html))

// With sanitize-html:
import sanitize from 'sanitize-html'
setSanitizer((html) => sanitize(html))

// Reset to built-in:
setSanitizer(null)
```

#### Security Best Practices

```tsx
// SAFE: innerHTML is auto-sanitized
<div innerHTML={userComment} />

// UNSAFE: you must sanitize yourself
<div dangerouslySetInnerHTML={{ __html: trustedHtml }} />

// RECOMMENDED: use a dedicated sanitizer for user content
import DOMPurify from "dompurify"
setSanitizer((html) => DOMPurify.sanitize(html))

// Now all innerHTML props go through DOMPurify (dangerouslySetInnerHTML does not)
<div innerHTML={untrustedHtml} />
```

## Transition

The `Transition` component adds CSS enter/leave animation classes to a single child element, controlled by a reactive `show` prop.

```tsx
import { Transition } from '@pyreon/runtime-dom'
import { signal } from '@pyreon/reactivity'

const visible = signal(false)

function App() {
  return () => (
    <div>
      <button onClick={() => visible.update((v) => !v)}>Toggle</button>
      <Transition name="fade" show={() => visible()}>
        <div class="modal">Content</div>
      </Transition>
    </div>
  )
}
```

### CSS Class Lifecycle

The class lifecycle follows a standard enter/leave pattern:

**Enter:**

1. `{name}-enter-from` and `{name}-enter-active` are added.
2. Next animation frame: `{name}-enter-from` is removed, `{name}-enter-to` is added.
3. When everything the enter started [has finished](#when-a-transition-ends): `{name}-enter-active` and `{name}-enter-to` are removed.

**Leave:**

1. `{name}-leave-from` and `{name}-leave-active` are added.
2. Next animation frame: `{name}-leave-from` is removed, `{name}-leave-to` is added.
3. When everything the leave started [has finished](#when-a-transition-ends): element is unmounted.

### CSS Transition Example

```css
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
.fade-enter-active,
.fade-leave-active {
  transition: opacity 300ms ease;
}
```

### CSS Animation Example

```css
/* Using CSS @keyframes animations */
.bounce-enter-active {
  animation: bounce-in 500ms ease;
}
.bounce-leave-active {
  animation: bounce-in 300ms ease reverse;
}

@keyframes bounce-in {
  0% {
    transform: scale(0);
    opacity: 0;
  }
  50% {
    transform: scale(1.15);
  }
  100% {
    transform: scale(1);
    opacity: 1;
  }
}
```

```tsx
<Transition name="bounce" show={() => showModal()}>
  <div class="modal">Modal content</div>
</Transition>
```

### Slide and Fade Combined

```css
.slide-fade-enter-from {
  opacity: 0;
  transform: translateY(-20px);
}
.slide-fade-enter-active {
  transition: all 300ms ease-out;
}
.slide-fade-leave-to {
  opacity: 0;
  transform: translateY(20px);
}
.slide-fade-leave-active {
  transition: all 200ms ease-in;
}
```

```tsx
<Transition name="slide-fade" show={() => isOpen()}>
  <div class="dropdown-content">
    <p>Dropdown items here</p>
  </div>
</Transition>
```

### Appear on Mount

Set `appear` to animate the element when it first renders. An element that came from the server is on the page already, so it does not enter:

```tsx
<Transition name="fade" show={() => true} appear>
  <div class="hero-banner">Welcome!</div>
</Transition>
```

### Custom Class Names

Override individual class names for integration with CSS utility frameworks:

```tsx
<Transition
  show={() => visible()}
  enterFrom="opacity-0 -translate-y-4"
  enterActive="transition-all duration-300 ease-out"
  enterTo="opacity-100 translate-y-0"
  leaveFrom="opacity-100 translate-y-0"
  leaveActive="transition-all duration-200 ease-in"
  leaveTo="opacity-0 translate-y-4"
>
  <div class="card">Tailwind-animated card</div>
</Transition>
```

### Lifecycle Callbacks

```tsx
<Transition
  name="modal"
  show={() => showModal()}
  onBeforeEnter={(el) => {
    // Runs before enter animation starts
    el.style.willChange = 'opacity, transform'
  }}
  onAfterEnter={(el) => {
    // Runs after enter animation completes
    el.style.willChange = ''
    el.querySelector('input')?.focus()
  }}
  onBeforeLeave={(el) => {
    // Runs before leave animation starts
    console.log('Modal closing...')
  }}
  onAfterLeave={(el) => {
    // Runs after leave animation completes and element is removed
    console.log('Modal closed')
  }}
>
  <div class="modal-overlay">
    <div class="modal-content">
      <input type="text" placeholder="Auto-focused on enter" />
    </div>
  </div>
</Transition>
```

### Cancellation Handling

If `show` flips back to `true` during a leave animation, Transition cancels the leave and immediately starts an enter animation. This prevents visual glitches when users rapidly toggle visibility.

### Content That Leaves Rests

An element that leaves stays on the page until its animation ends. Until then nothing in it runs: no text, no attribute, no list, no `effect()`. So it keeps showing what it showed, also when the value that it reads is gone:

```tsx
<Transition name="fade" show={() => user() !== null}>
  <div class="card">{user().name}</div>
</Transition>
```

After `user.set(null)` the card fades out with the name on it.

- **The leave is cancelled:** everything in the content that has missed a change runs once, with the values of that moment.
- **The leave ends:** the content is unmounted and its cleanups run. What it has missed never runs.
- The class and the style of the element rest as well. Event handlers in the content still work, and the rest of the page follows its signals as always.

The class names of the animation are read when an enter or a leave starts. So what the animation depends on, such as a direction, belongs in `name` and not in a class on the content. It may change together with `show`:

```tsx
<Transition name={isForward() ? 'slide-left' : 'slide-right'} show={() => isOpen()}>
  <div class="panel">…</div>
</Transition>
```

In a `<TransitionGroup>` the same holds for each item that leaves. The other items go on.

### TransitionProps

| Prop            | Type                        | Default                         | Description                             |
| --------------- | --------------------------- | ------------------------------- | --------------------------------------- |
| `name`          | `string`                    | `"pyreon"`                      | CSS class name prefix, read when an enter or a leave starts |
| `show`          | `() => boolean`             | required                        | Reactive boolean controlling visibility |
| `appear`        | `boolean`                   | `false`                         | Run enter animation on initial mount (not for a server-rendered element) |
| `enterFrom`     | `string`                    | `{name}-enter-from`   | Override enter-from class               |
| `enterActive`   | `string`                    | `{name}-enter-active` | Override enter-active class             |
| `enterTo`       | `string`                    | `{name}-enter-to`     | Override enter-to class                 |
| `leaveFrom`     | `string`                    | `{name}-leave-from`   | Override leave-from class               |
| `leaveActive`   | `string`                    | `{name}-leave-active` | Override leave-active class             |
| `leaveTo`       | `string`                    | `{name}-leave-to`     | Override leave-to class                 |
| `onBeforeEnter` | `(el: HTMLElement) => void` | --                              | Called before enter animation           |
| `onAfterEnter`  | `(el: HTMLElement) => void` | --                              | Called after enter animation            |
| `onBeforeLeave` | `(el: HTMLElement) => void` | --                              | Called before leave animation           |
| `onAfterLeave`  | `(el: HTMLElement) => void` | --                              | Called after leave animation            |

### Important Notes

- **Child must be a DOM element**, not a component. If you pass a component as a child, a console warning is emitted. Wrap it in a `<div>` for animations to work.
- Transition uses a `ref` injection to access the underlying DOM element. This is transparent -- you do not need to forward refs, and the child's own `ref` still runs.
- When `show` is `false`, the child is unmounted from the DOM (not just hidden). Use `KeepAlive` if you need to preserve state while hidden.

## TransitionGroup

Animates a keyed reactive list with CSS enter/leave and FLIP move animations.

```tsx
import { TransitionGroup } from '@pyreon/runtime-dom'
import { signal } from '@pyreon/reactivity'

const items = signal([{ id: 1 }, { id: 2 }, { id: 3 }])

function AnimatedList() {
  return () => (
    <TransitionGroup
      tag="ul"
      name="list"
      items={() => items()}
      by={(item) => item.id}
      render={(item) => <li class="item">{item.id}</li>}
    />
  )
}
```

### CSS for TransitionGroup

```css
/* Enter and leave animations */
.list-enter-from,
.list-leave-to {
  opacity: 0;
  transform: translateY(-10px);
}
.list-enter-active,
.list-leave-active {
  transition: all 300ms ease;
}

/* FLIP move animation -- critical for smooth reordering */
.list-move {
  transition: transform 300ms ease;
}
```

### When an item comes back while it leaves

An item stays in the DOM until its leave animation ends. If the list gets it back before that, the leave stops and the same element enters again: it keeps its state and focus, and takes its place in the new order. `onBeforeEnter` and `onAfterEnter` run for it, `onAfterLeave` does not. `<Transition>` does the same when `show` flips back.

### How FLIP Move Animation Works

TransitionGroup uses the FLIP (First, Last, Invert, Play) animation technique:

1. **First**: Record the bounding rect of every existing item before DOM mutations.
2. **Last**: Perform DOM mutations (add, remove, reorder items).
3. **Invert**: Calculate the delta between old and new positions. Apply an inverse `transform: translate(dx, dy)` so items appear in their old positions.
4. **Play**: Remove the transform with a CSS transition so items smoothly animate to their new positions.

### Complete Animated List Example

```tsx
import { TransitionGroup } from '@pyreon/runtime-dom'
import { signal } from '@pyreon/reactivity'

const nextId = signal(4)
const items = signal([
  { id: 1, text: 'Apple' },
  { id: 2, text: 'Banana' },
  { id: 3, text: 'Cherry' },
])

function AnimatedTodoList() {
  const addItem = () => {
    const id = nextId.peek()
    nextId.set(id + 1)
    items.update((list) => [...list, { id, text: `Item ${id}` }])
  }

  const removeItem = (id: number) => {
    items.update((list) => list.filter((item) => item.id !== id))
  }

  const shuffle = () => {
    items.update((list) => {
      const copy = [...list]
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[copy[i], copy[j]] = [copy[j]!, copy[i]!]
      }
      return copy
    })
  }

  return () => (
    <div>
      <button onClick={addItem}>Add</button>
      <button onClick={shuffle}>Shuffle</button>
      <TransitionGroup
        tag="ul"
        name="todo"
        items={() => items()}
        by={(item) => item.id}
        render={(item) => (
          <li class="todo-item">
            {item.text}
            <button onClick={() => removeItem(item.id)}>x</button>
          </li>
        )}
      />
    </div>
  )
}
```

```css
.todo-enter-from {
  opacity: 0;
  transform: translateX(-30px);
}
.todo-enter-active {
  transition: all 400ms ease-out;
}
.todo-leave-to {
  opacity: 0;
  transform: translateX(30px);
}
.todo-leave-active {
  transition: all 300ms ease-in;
}
.todo-move {
  transition: transform 400ms ease;
}
```

### TransitionGroup with Lifecycle Callbacks

```tsx
<TransitionGroup
  tag="div"
  name="card"
  items={() => cards()}
  by={(card) => card.id}
  render={(card) => <div class="card">{card.title}</div>}
  onBeforeEnter={(el) => {
    el.style.willChange = 'opacity, transform'
  }}
  onAfterEnter={(el) => {
    el.style.willChange = ''
  }}
  onBeforeLeave={(el) => {
    // Lock dimensions to prevent layout shift during leave
    const rect = el.getBoundingClientRect()
    el.style.width = `${rect.width}px`
    el.style.height = `${rect.height}px`
    el.style.position = 'absolute'
  }}
  onAfterLeave={() => {
    console.log('Card removed from DOM')
  }}
/>
```

### TransitionGroupProps

| Prop            | Type                                           | Default                         | Description                         |
| --------------- | ---------------------------------------------- | ------------------------------- | ----------------------------------- |
| `tag`           | `string`                                       | `"div"`                         | Wrapper element tag                 |
| `name`          | `string`                                       | `"pyreon"`                      | CSS class prefix, read when an enter, a leave or a move starts |
| `appear`        | `boolean`                                      | `false`                         | Animate items on initial mount      |
| `items`         | `() => T[]`                                    | required                        | Reactive list source                |
| `by`         | `(item: T, index: number) => string \| number` | required                        | Stable key extractor                |
| `render`        | `(item: T, index: number) => VNode`            | required                        | Render function for each item       |
| `moveClass`     | `string`                                       | `{name}-move`         | Class applied during move animation |
| `enterFrom`     | `string`                                       | `{name}-enter-from`   | Override enter-from class           |
| `enterActive`   | `string`                                       | `{name}-enter-active` | Override enter-active class         |
| `enterTo`       | `string`                                       | `{name}-enter-to`     | Override enter-to class             |
| `leaveFrom`     | `string`                                       | `{name}-leave-from`   | Override leave-from class           |
| `leaveActive`   | `string`                                       | `{name}-leave-active` | Override leave-active class         |
| `leaveTo`       | `string`                                       | `{name}-leave-to`     | Override leave-to class             |
| `onBeforeEnter` | `(el: HTMLElement) => void`                    | --                              | Called before enter animation       |
| `onAfterEnter`  | `(el: HTMLElement) => void`                    | --                              | Called after enter animation        |
| `onBeforeLeave` | `(el: HTMLElement) => void`                    | --                              | Called before leave animation       |
| `onAfterLeave`  | `(el: HTMLElement) => void`                    | --                              | Called after leave animation        |

## KeepAlive

Mounts children once and keeps them alive even when hidden. Unlike conditional rendering (which destroys and recreates component state), KeepAlive CSS-hides children while preserving all reactive state, scroll position, form values, and in-flight async operations.

```tsx
import { KeepAlive } from '@pyreon/runtime-dom'
import { signal } from '@pyreon/reactivity'

function App() {
  const route = signal('/a')

  return () => (
    <>
      <nav>
        <button onClick={() => route.set('/a')}>Route A</button>
        <button onClick={() => route.set('/b')}>Route B</button>
      </nav>
      <KeepAlive active={() => route() === '/a'}>
        <RouteA />
      </KeepAlive>
      <KeepAlive active={() => route() === '/b'}>
        <RouteB />
      </KeepAlive>
    </>
  )
}
```

### How KeepAlive Works

1. **First activation**: Children are mounted into a wrapper `<div>` with `display: contents` (transparent to CSS layout).
2. **Deactivation**: The wrapper's `display` is set to `none`. Children remain in the DOM with all effects running.
3. **Reactivation**: The wrapper's `display` is set back to `""` (which becomes `contents`). No re-mounting occurs.

Hidden content still follows its signals. When it fails in an update, the error is reported, and a boundary around the `<KeepAlive>` does not replace the page for it. Put an `<ErrorBoundary>` inside: its `fallback` is there when the content comes back.

The `display: contents` wrapper means KeepAlive is invisible to CSS layout -- children behave as if they were direct children of the parent element.

### KeepAlive with Tab Switching

```tsx
function TabPanel() {
  const activeTab = signal('settings')

  return () => (
    <div class="tab-container">
      <div class="tab-bar">
        {['settings', 'profile', 'notifications'].map((tab) => (
          <button
            class={activeTab() === tab ? 'tab active' : 'tab'}
            onClick={() => activeTab.set(tab)}
          >
            {tab}
          </button>
        ))}
      </div>

      {/* Each tab preserves its state independently */}
      <KeepAlive active={() => activeTab() === 'settings'}>
        <SettingsForm />
      </KeepAlive>
      <KeepAlive active={() => activeTab() === 'profile'}>
        <ProfileEditor />
      </KeepAlive>
      <KeepAlive active={() => activeTab() === 'notifications'}>
        <NotificationPreferences />
      </KeepAlive>
    </div>
  )
}
```

### KeepAlive Preserving Form State

```tsx
function ExpensiveForm() {
  const name = signal('')
  const email = signal('')
  const bio = signal('')

  return (
    <form>
      <input aria-label="Name" value={name()} onInput={(e) => name.set(e.currentTarget.value)} />
      <input aria-label="Email" value={email()} onInput={(e) => email.set(e.currentTarget.value)} />
      <textarea aria-label="About you" value={bio()} onInput={(e) => bio.set(e.currentTarget.value)} />
    </form>
  )
}

// Inside KeepAlive the text stays in the fields when the user goes to
// another tab and comes back.
```

### KeepAliveProps

| Prop       | Type            | Default      | Description                                                                                      |
| ---------- | --------------- | ------------ | ------------------------------------------------------------------------------------------------ |
| `active`   | `() => boolean` | `() => true` | Reactive boolean controlling visibility. When false, children are CSS-hidden but remain mounted. |
| `children` | `VNodeChild`    | --           | The content to keep alive                                                                        |

### KeepAlive vs Conditional Rendering

<Example file="./examples/runtime-dom/runtime-keepalive-vs-show" title="KeepAlive keeps the bar's height across a toggle; Show resets it" />

| Feature         | KeepAlive                 | Conditional Rendering         |
| --------------- | ------------------------- | ----------------------------- |
| State preserved | Yes                       | No -- destroyed and recreated |
| Effects running | Yes (always)              | Only when mounted             |
| Scroll position | Preserved                 | Lost                          |
| Form values     | Preserved                 | Lost                          |
| DOM nodes       | Always in DOM (hidden)    | Added/removed                 |
| Memory usage    | Higher (all tabs mounted) | Lower (only active tab)       |

## Reactive-render contract — child mounts run untracked

`<For>`, internal `mountKeyedList`, `KeepAlive`, and `TransitionGroup` all wrap their child mount work in `runUntracked(() => ...)` — same pattern `mountReactive` (the renderer for `{() => ...}` accessor children) already had.

What this means in practice: signal reads during a child component's setup do **not** subscribe the OUTER reactive primitive's effect. Concretely, this code shape works as expected:

```tsx
const userId = signal(1)

<For each={items} by={r => r.id}>
  {(item) => {
    // ✓ This signal read does NOT track the For effect.
    const query = useQuery(() => ({
      queryKey: ['user', userId(), item.id],   // ← reads userId
      queryFn: () => fetch(`/users/${userId()}`).then(r => r.json()),
    }))
    return <li>{query.data()?.name}</li>
  }}
</For>
```

When `userId.set(2)` fires, only the `useQuery`'s internal `setOptions` effect re-runs — the `<For>` effect itself does NOT re-run. Without this contract, `<For>` would re-run, dispose every inner setOptions effect, and silently lose reactivity on every item (the keyed-update path skips re-mount on unchanged keys).

This is the documented contract; if you find a case where it doesn't hold, treat it as a framework bug. Reference fix: PR #505. Anti-pattern catalog entry: `.agents/rules/anti-patterns.md` → "Reactive-render entry points missing `runUntracked` around child mounts".

## Real-World Examples

### Animated Route Transitions

```tsx
import { Transition } from '@pyreon/runtime-dom'
import { signal } from '@pyreon/reactivity'

const route = signal<string>('/home')

function Router() {
  return () => (
    <div class="router">
      <Transition name="page" show={() => route() === '/home'}>
        <div class="page">
          <HomePage />
        </div>
      </Transition>
      <Transition name="page" show={() => route() === '/about'}>
        <div class="page">
          <AboutPage />
        </div>
      </Transition>
      <Transition name="page" show={() => route() === '/contact'}>
        <div class="page">
          <ContactPage />
        </div>
      </Transition>
    </div>
  )
}
```

```css
.page-enter-from {
  opacity: 0;
  transform: translateX(30px);
}
.page-enter-active {
  transition: all 300ms ease-out;
}
.page-leave-to {
  opacity: 0;
  transform: translateX(-30px);
}
.page-leave-active {
  transition: all 200ms ease-in;
  position: absolute;
  width: 100%;
}
```

### Staggered List Animation

```tsx
function StaggeredList() {
  const items = signal<string[]>([])

  const loadItems = async () => {
    const data = await fetch('/api/items').then((r) => r.json())
    // Add items one at a time for staggered effect
    for (let i = 0; i < data.length; i++) {
      setTimeout(() => {
        items.update((list) => [...list, data[i]])
      }, i * 100)
    }
  }

  return () => (
    <TransitionGroup
      tag="ul"
      name="stagger"
      items={() => items()}
      by={(item, i) => i}
      render={(item) => <li class="stagger-item">{item}</li>}
    />
  )
}
```

```css
.stagger-enter-from {
  opacity: 0;
  transform: translateY(20px) scale(0.95);
}
.stagger-enter-active {
  transition: all 400ms cubic-bezier(0.34, 1.56, 0.64, 1);
}
.stagger-move {
  transition: transform 300ms ease;
}
```

## SVG and MathML Namespace Support

Pyreon automatically detects SVG and MathML elements and creates them with the correct namespace URI via `document.createElementNS()`. There are 72 recognized namespace tags (49 SVG + 23 MathML):

```tsx
// SVG elements are created with the SVG namespace automatically:
<svg viewBox="0 0 100 100">
  <circle cx="50" cy="50" r="40" fill="red" />
  <path d="M10 80 Q 95 10 180 80" stroke="black" fill="transparent" />
</svg>

// MathML elements use the MathML namespace:
<math>
  <mrow>
    <mi>x</mi>
    <mo>=</mo>
    <mfrac><mn>1</mn><mn>2</mn></mfrac>
  </mrow>
</math>
```

No configuration is needed -- the runtime checks the tag name against a built-in set and selects the appropriate namespace. This includes all standard SVG elements (`svg`, `circle`, `path`, `rect`, `text`, `g`, `defs`, `use`, `clipPath`, `mask`, `filter`, `linearGradient`, `radialGradient`, etc.) and MathML elements (`math`, `mrow`, `mi`, `mo`, `mn`, `mfrac`, `msqrt`, `mtext`, etc.).

:::note{title="Compiled templates handle SVG too, via a separate mechanism"}
The description above is for `h()`/component-produced elements. When the compiler compiles a static DOM tree into `_tpl(html, bindFn)` (see [`@pyreon/compiler`'s template emission](/docs/compiler#pass-3-template-emission)), the template's HTML string is parsed via `<template>.innerHTML` — and the HTML parser only enters SVG foreign-content mode when it sees a literal `<svg>` tag. A template rooted at a BARE svg-namespace element with no `<svg>` wrapper (this happens when a `<svg>` parent has reactive `<For>` children, so it's not itself templatized, and each child `<g>`/`<path>` ends up as its OWN template) would otherwise clone inert `HTMLUnknownElement` nodes instead of real SVG. The compiler sees this from the tag and calls `_tplNs()` for it, which parses the HTML inside a synthetic `<svg>` wrapper before moving the children into the cached template, so this works correctly and needs no special handling on your part — but it's worth knowing that a `<g>`/`<path>`/etc. that never appears as a direct sibling of a literal `<svg>` in your JSX is the shape that exercises this path.
:::

### Tags that HTML and SVG share

`<a>`, `<title>`, `<style>` and `<script>` exist in both. Pyreon builds each one for the parent it goes into, so the same component works in a `<div>` and in an `<svg>`.

There is one exception: a link or a title that you keep in a variable or a list, or pass as a prop, and that shows more than fixed text and signals made in the same file. That is a prop, a `computed()`, a list item, a field of an object, the result of a function, or anything you import, also a signal. It is built for the place where its JSX stands, so outside an `<svg>` it is an HTML element. An `<svg>` does not show that, and the development build warns about it. Pass a function instead, and use it as it is, without calling it:

```tsx
import type { VNodeChild } from '@pyreon/core'

function Icon(props: { title?: VNodeChild }) {
  return (
    <svg viewBox="0 0 24 24">
      {props.title}
      <circle cx="12" cy="12" r="9" />
    </svg>
  )
}

function Status(props: { label: string }) {
  return <Icon title={() => <title>{props.label}</title>} />
}

function Nav(props: { home: string; pages: { url: string; name: string }[] }) {
  const home = () => <a href={props.home}><text y="20">Home</text></a>
  const pages = () =>
    props.pages.map((page, i) => (
      <a key={page.url} href={page.url}><text x={80 * (i + 1)} y="20">{page.name}</text></a>
    ))

  return (
    <svg viewBox="0 0 400 30">
      {home}
      {pages}
    </svg>
  )
}
```

The text of an SVG link stands in a `<text>`: `<a href="/">Home</a>` draws nothing in an `<svg>`, with or without Pyreon. HTML such as a `<span>` does not belong in an SVG link.

## Custom Elements

When a DOM element tag contains a hyphen (e.g., `my-component`, `sl-button`), Pyreon treats it as a custom element. Each prop goes where the element can read it:

- **A property** when the value is an object or a function, which an attribute would turn into `"[object Object]"`, and for any value when the element has a real property of that name: on its prototype (a declared setter receives numbers, strings and `null` too), or an own property its class made (a class field, an accessor defined in the constructor). A real property is only ever assigned, never deleted.
- **An attribute** otherwise, so an element that reads `observedAttributes` sees it and its `attributeChangedCallback` fires. `null`, `undefined` and `false` remove it; `true` sets it empty. If an earlier object made Pyreon create an own property of that name, Pyreon deletes that property first, so the attribute keeps updating (`'a'` → `{…}` → `null` → `'b'`). It never deletes a property it did not create.
- **Always an attribute** for a hyphenated name (`data-*`, `aria-*`, `camera-orbit`). The lowercase globals whose property is spelled differently (`tabindex` / `tabIndex`, `contenteditable` / `contentEditable`) are attributes too, since the element has no property of that exact name.
- **As on every other element** for the attributes that all elements have (`title`, `id`, `hidden`, `translate`, `draggable`), when the element only inherits them: `translate="no"` is written as given, `title={undefined}` leaves no attribute, and `draggable={false}` writes the word `false`. A class that defines such a property itself (its own `title` or `hidden`) gets every value as it is, also an object or `false`.

```tsx
// <my-chart> declares `points` and observes the `theme` attribute:
<my-chart renderer={renderer} points={points()} theme={theme()} camera-orbit={orbit()} />
// el.renderer = renderer (object); el.points = points() (declared property, kept live)
// el.setAttribute('theme', …); el.setAttribute('camera-orbit', …)
```

The rule is decided at every write. An element that is defined (upgraded) after it was mounted gets attributes until then, and its properties from the next update on; an object written before the upgrade is an own property the element's constructor can pick up, the usual Web Components upgrade pattern. After the upgrade, if the element's class declares that name on its prototype, the next write removes the own property Pyreon created and assigns the value through the class's accessor. If it does not, the class may have kept or redefined the property (a class field, the Lit upgrade pattern), so Pyreon treats it as real and assigns it from then on. Pyreon deletes its own property only while it is still a configurable data property holding the value Pyreon wrote; a value assigned or an accessor defined by other code, or a frozen or sealed element, is assigned to (a read-only property gets the attribute), never deleted. An object for a name the element does not have, on an element that cannot take a new property (frozen, sealed, `Object.preventExtensions`), goes to the attribute. One consequence: an element that only observes the attribute, defined after it received an object, keeps that name as a property; later primitives are assigned and the attribute is not written.

The rule is the same whether the compiler turns the element into a template or it goes through `h()`. A literal written in the JSX (`label="Total"`, `min={0}`) is part of a compiled template's HTML and arrives as an attribute, as it does in server-rendered HTML. Pass an expression when the element needs the value as a property.

## When a Transition Ends

`<Transition>` and `<TransitionGroup>` ask the browser which CSS transitions and animations the phase started, on the element and inside it, and end the phase when all of them have finished. You do not pass a duration: delays, repeated keyframes and a child that moves longer than its parent are all waited for. An endless animation, such as a spinner, is not. So a long animation inside an entering element, such as a toast with a progress bar of 1.5 seconds, holds back `onAfterEnter` until it is over.

If the phase started nothing, it ends in the next frame. That is the case without any CSS, with `display: none`, and for visitors with reduced motion when your CSS turns the animation off:

```css
@media (prefers-reduced-motion: reduce) {
  .fade-enter-active,
  .fade-leave-active {
    transition: none;
  }
}
```

An enter or leave can be stopped before it ends, when the element goes or comes back in the meantime. Then its `onAfterEnter` or `onAfterLeave` does not run, and the callbacks of the other direction follow: `onBeforeLeave` and `onAfterLeave` after a stopped enter, `onBeforeEnter` and `onAfterEnter` after a stopped leave. Undo what `onBeforeEnter` set up in both `onAfterEnter` and `onBeforeLeave`. The one exception: when the whole component is unmounted in the middle, neither comes, so clean up in `onUnmount` as well.

A callback that throws is logged and reported to your error handlers, and the element still appears or leaves.

A browser without `getAnimations()` ends the phase at the first `transitionend` or `animationend`, after 5 seconds at most.

## Duplicate Key Production Guard

In production builds, duplicate `key` values in keyed lists emit a one-time console warning. Previously, duplicate key warnings were only shown in development mode. The production guard helps catch data issues that cause incorrect list reconciliation in deployed applications.

## Performance: Direct DOM vs Virtual DOM

| Aspect                | Pyreon (Direct DOM)                  | Virtual DOM Frameworks           |
| --------------------- | ------------------------------------ | -------------------------------- |
| Initial render        | Comparable                           | Comparable                       |
| Signal update         | O(1) -- direct DOM mutation          | O(n) -- full tree diff           |
| Static content cost   | Zero (no tracking)                   | Re-traversed on every render     |
| Memory per component  | Lower (no VNode tree retained)       | Higher (VNode tree + fiber tree) |
| Template optimization | cloneNode (5-10x faster)             | Not available                    |
| List reconciliation   | LIS-based keyed diffing              | Key-based reconciliation         |
| Batch updates         | Explicit `batch()` in event handlers | Automatic (scheduler)            |

## Exports Summary

**Hand-written-code API** — these are what you actually call:

| Export                     | Description                                                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `mount`                    | Mount a VNode tree into a container                                                                                       |
| `hydrateRoot`              | Hydrate server-rendered HTML                                                                                              |
| `createTemplate`           | Create a template-cloning factory                                                                                         |
| `applyProp`                | Apply a single prop to an element                                                                                         |
| `applyProps`               | Apply all props to an element                                                                                             |
| `sanitizeHtml`             | Sanitize an HTML string                                                                                                   |
| `setSanitizer`             | Set a custom HTML sanitizer                                                                                               |
| `Transition`               | CSS enter/leave animation component                                                                                       |
| `TransitionGroup`          | Animated keyed list component                                                                                             |
| `KeepAlive`                | Persistent component caching                                                                                              |
| `enableHydrationWarnings`  | Enable hydration mismatch logging                                                                                         |
| `disableHydrationWarnings` | Disable hydration mismatch logging                                                                                        |
| `onHydrationMismatch`      | Register a structured hydration-mismatch telemetry callback                                                              |
| `setupDelegation`          | Install the event-delegation root on a container (needed for a custom mount host, e.g. content mounted into a `<Portal>`) |
| `nodesForElement`          | Look up the reactive bindings tracked against a given DOM element (devtools/debugging)                                   |
| `DELEGATED_EVENTS`         | The `Set` of event names handled by the delegation root rather than per-element listeners                                 |
| `delegatedPropName`        | `delegatedPropName(event)` → the expando key (`__ev_<event>`) a delegated handler is stored under                         |
| `foreignAttrNamespace`     | The namespace a prefixed attribute (`xlink:href`, `xml:lang`, …) would have had if parsed on that element, or `null`      |

`cx` (compose class names) is re-exported from `@pyreon/core`, not this package.

**Compiler-facing API** — emitted by `@pyreon/compiler`'s generated code, not meant for hand-written calls, but documented here because you'll see them if you read compiled output or a stack trace. All are prefixed `_` by convention:

| Export                                  | Description                                                                                                                                          |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `_tpl`                                  | Compiler-emitted template instantiation (`cloneNode` + run the bind function)                                                                      |
| `_tplNs`                                | The same for a template that is SVG or MathML content, or that has something mounted into it; an app without one does not carry it                  |
| `bindPolymorphicText`                   | The general reactive text/subtree binding — handles a value that may be text, a VNode, an array, or `null`, upgrading in place if the shape changes |
| `_bindText`                             | Compiler-emitted O(1) direct text binding for a signal/computed source (or a plain callable, via a slower fallback)                                 |
| `_bindProp`                             | Compiler-emitted text binding for a bare `props.x` read — takes the O(1) direct path when the prop's getter carries `.direct`, else falls back      |
| `_bindDirect`                           | Compiler-emitted direct attribute binding for a signal/computed source                                                                              |
| `_setClass` / `_setStyle` / `_setAttr` / `_setValue` / `_setHtml` | The SAME normalizer functions `applyProp` uses internally, exported so the compiled template path applies values identically to the `h()` path (see [Reactive Props](#reactive-props) above and [`@pyreon/compiler`'s Dynamic Bindings in Templates](/docs/compiler#dynamic-bindings-in-templates)) |
| `_setChild` / `_setChildAt`             | One-time (non-reactive) child content set, used for statically-captured values in a template bind function                                          |
| `_textSlot`                             | Resolve (or, when hydrating, adopt) a text node over a template's `<!>` placeholder                                                                  |
| `_mountSlot` / `_mountChild`            | Mount a reactive/absorbed child into a template's placeholder or hole                                                                               |
| `_applyProps`                           | Apply an object spread on a template's root element, wiring `ref` in addition to what `applyProps` does                                              |
| `_liveSpread`                           | An element with a call in a spread (`{...getInputProps()}`): the call is read again when a signal it read changes, and names come and go with it     |
| `_lateNode`                             | An element that ends its attributes with a spread and has no template, as a child of a component: made when it is mounted, as `_tpl` with flag `1` does                     |
| `_bindSpread`                           | The same for a template's root element, in code compiled before 0.60                                                                                 |
| `_rsCollapse` family                    | The `@pyreon/rocketstyle` build-time collapse variants                                                                                               |
| `mountChild`                            | The general mount dispatcher these compiled helpers build on                                                                                        |

## Type Exports

| Type                     | Description                             |
| ------------------------ | --------------------------------------- |
| `SanitizeFn`             | `(html: string) => string`              |
| `TransitionProps`        | Props for the Transition component      |
| `TransitionGroupProps`   | Props for the TransitionGroup component |
| `KeepAliveProps`         | Props for the KeepAlive component       |
| `DevtoolsComponentEntry` | DevTools component registration entry   |
| `PyreonDevtools`         | DevTools interface                      |
| `HydrationMismatchType`  | `'tag' \| 'text' \| 'missing'`           |
| `HydrationMismatchContext` | Payload passed to an `onHydrationMismatch` handler |
| `HydrationMismatchHandler` | `(ctx: HydrationMismatchContext) => void` |
