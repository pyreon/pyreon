# @pyreon/runtime-dom

> **Status: Stable.** Covered by the [semver policy](https://pyreon.dev/docs/stability-and-direction).

Surgical signal-to-DOM renderer — no virtual DOM, no diff.

Mounts VNode trees and compiler-emitted `_tpl()` cloneNode templates directly into the DOM; per-node `_bind()` calls produce surgical signal-to-DOM updates without VDOM diffing. Reactive text uses `TextNode.data` (not `.textContent`) for minimal mutation; SVG / MathML namespaces are auto-detected (67 tags); custom elements receive a property when they have one or the value is an object, else an attribute. Ships CSS-transition support (`<Transition>` / `<TransitionGroup>`) and component caching (`<KeepAlive>`) — each also available as a subpath export so apps that don't use animations or caching can tree-shake them out.

## Install

```bash
bun add @pyreon/runtime-dom @pyreon/core @pyreon/reactivity
```

## Quick start

```tsx
import { mount, hydrateRoot, Transition, KeepAlive } from '@pyreon/runtime-dom'
import { signal } from '@pyreon/reactivity'
import { Show } from '@pyreon/core'

const count = signal(0)

function App() {
  return (
    <button onClick={() => count.update(n => n + 1)}>
      Clicks: {() => count()}
    </button>
  )
}

const unmount = mount(<App />, document.getElementById('app')!)
// Or hydrate SSR-rendered markup (container first, then the tree):
hydrateRoot(document.getElementById('app')!, <App />)
```

## mount / unmount

```ts
const unmount = mount(<App />, container)
unmount()                                // teardown effects, unmount subtree
```

`mountChild(child, parent, anchor)` is the low-level form for advanced integrations.

## Hydration

```ts
import {
  hydrateRoot, enableHydrationWarnings, disableHydrationWarnings, onHydrationMismatch,
} from '@pyreon/runtime-dom'

hydrateRoot(container, <App />)

enableHydrationWarnings()                  // dev console warnings on mismatch
onHydrationMismatch((ctx) => {
  // ctx: { type, expected, actual, path, timestamp }
  reportToTelemetry(ctx)
})
```

Where the server's HTML differs from what the client renders, hydration corrects it: what fits stays, what is missing is created and what is left over is removed, each within the bounds of its element, list row, accessor or async component. A compiled template that differs is swapped for a fresh one as a whole.

An element that the client renders without children is emptied. Fill it from a script in a `ref`, or in the `onMount` of the component that renders it, or give it `dangerouslySetInnerHTML={{ __html: '' }}`, and hydration keeps what it holds. Custom elements, `<textarea>`, `contenteditable`, `<html>`, `<head>`, `<body>` and the container keep theirs.

What a visitor typed, ticked or chose before hydration is kept: the field gets its `input` and `change` events once the handlers are attached, so a signal behind it has the value too. Not for `contenteditable`, and a handler that only listens to `click` does not run.

An element the template leaves empty for a structural `{value}` (a VNode, an array, a fragment, a component, an accessor returning one, `a{vNode}b`) is adopted with its server content: the element is claimed by identity, never by position. A `ref` runs after the value is adopted and sees what a fresh render's ref sees. A spread on that element or one of its ancestors runs before the value is set and sees it empty, as on a fresh render; if it puts nodes there, the value mounts fresh after them. (A ref elsewhere that reaches it through the DOM sees the server content, as for any adopted node.) Hydration removes only server content it recorded.

When the browser renders a `style` for an element, it replaces the whole `style` the server sent, also what a script or a library wrote there before hydration. What a `ref`, `onMount` or a library sets afterwards stays as long as your style is an object: an update writes the names the object has and removes the ones it no longer has. A style given as text replaces everything. An element without a `style` in the browser's JSX keeps what it has.

## applyProp / applyProps

```ts
applyProp(el, 'class', { active: isActive() })   // cx-normalized
applyProp(el, 'style', { color: 'red' })
applyProp(el, 'onClick', handler)
applyProps(el, { class: 'btn', 'data-id': id })
```

The `class` prop accepts strings, arrays, objects, or any nested mix — normalized via `cx()` from `@pyreon/core`. Event handlers may go through the delegation path (`DELEGATED_EVENTS` allowlist + `setupDelegation`) instead of `addEventListener` for common bubbling events.

## HTML sanitization

```ts
import { sanitizeHtml, setSanitizer } from '@pyreon/runtime-dom'

setSanitizer((html) => DOMPurify.sanitize(html))
sanitizeHtml('<script>…</script>') // your sanitizer, or the built-in one
```

| HTML goes through | Sanitized? |
| --- | --- |
| the `innerHTML` prop, in the browser | Yes: by your sanitizer if one is registered with `setSanitizer`, else by the browser's Sanitizer API (`el.setHTML()`), else by the built-in one |
| the `innerHTML` prop, on the server | Not rendered: the server renderers throw, because the sanitizer needs a DOM |
| `sanitizeHtml(html)` | Yes: by your sanitizer if one is registered, else by the built-in one |
| `dangerouslySetInnerHTML` | **No.** `__html` is written as it is, in the browser and on the server, and `setSanitizer` does not apply. Sanitize it yourself: `{ __html: sanitizeHtml(html) }` |
| `<iframe srcdoc>`, `createTemplate(html)`, a write through a `ref` | **No.** |

The built-in sanitizer keeps an allowlist of tags. Attributes go through a denylist: `on*` handlers and URLs the URL guard refuses are removed, every other attribute stays. `@pyreon/vite-plugin` adds the built-in sanitizer to a module that uses the `innerHTML` prop. For `sanitizeHtml()` on its own, or without the plugin, add `import '@pyreon/runtime-dom/sanitizer'` once; `sanitizeHtml()` throws when there is no sanitizer.

## SVG / MathML / custom elements

- **SVG / MathML** tags (67 detected) are auto-created via `createElementNS` with the correct namespace URI.
- **SVG attribute application** ALWAYS uses `setAttribute()` (never property assignment) — many SVG properties (`SVGRectElement.x`, `SVGMarkerElement.refX`, etc.) are read-only `SVGAnimatedLength` getters and would crash on property write.
- **Custom elements** (tag name with hyphen) receive a prop as a property when the value is an object or function or the element has a real property of that name (on its prototype, or an own property its class made, such as a class field; Pyreon deletes only an own property it created itself), and as an attribute otherwise (so `observedAttributes` sees it). A text, a boolean or `undefined` for an attribute every element has (`title`, `hidden`, `translate`) is written as on every other element, unless the class defines that property itself. Hyphenated names are always attributes, and so is `tabindex` (the property is `tabIndex`). The rule is decided at each write, the same for compiled templates and `h()`.

## Templates

```ts
const row = createTemplate<{ id: number; label: string }>('<li><b></b></li>', (el, item) => {
  el.firstChild!.textContent = item.label
  return null // or a cleanup function
})

// <For each={items()} by={(item) => item.id}>{row}</For>
```

`createTemplate(html, bind)` parses the HTML once. The function it returns clones the element and calls `bind` with the clone and the item. The compiler-emitted `_tpl(html)` is the same primitive — emitted automatically for any JSX element tree with ≥1 DOM tag.

## Compiler-emitted runtime helpers

These symbols are emitted by `@pyreon/compiler`. Not for hand-written user code, but documented here as the contract:

| Symbol | Purpose |
|---|---|
| `_tpl(html)` | Parse + clone an HTML template once per literal |
| `_bindText(source, textNode)` | Reactive text — reads `source._v` directly on the fast path |
| `_bindDirect(source, updater, caller?)` | Generic direct-subscribe updater — e.g. `_bindDirect(count, (v) => { t.data = v.toFixed(2) })`; the emitted updater closure does the DOM write |
| `_setChild(node, value)` | Static sole `{x}` child — mounts a VNode/VNode[] value (from any source), else sets `textContent`. A bare `{arr}` of VNodes renders the elements instead of coercing to `[object Object]` |
| `_setChildAt(parent, placeholder, value)` | Static mixed `{x}` child at a `<!>` placeholder — mounts a VNode/VNode[] value, else inserts a text node |
| `_mountSlot(...)` | Mount a reactive child slot under a template anchor |
| `_cond(test, a, b, parent, placeholder, sole?, receiver?)` | A conditional child (`{T ? A : B}`, `{T && A}`, `{() => (T ? A : B)}`) whose branches make no read the compiler can see while built (no member access, call or `new` there; a read hidden behind coercion of a user object is not detected): keeps the mounted branch while the test's truthiness holds |
| `_applyProps(...)` | Spread props on a template element |
| `_rsCollapse(...)` / `_rsCollapseH(...)` | Rocketstyle compile-time-collapse mount paths |

## Event delegation

```ts
import { DELEGATED_EVENTS, delegatedPropName, setupDelegation } from '@pyreon/runtime-dom'

setupDelegation(rootElement)
```

Common bubbling events (`click`, `input`, `submit`, …) are attached once at the root via `setupDelegation` and dispatched per-node via the matching prop name. Tree-shakeable; only used by event names in `DELEGATED_EVENTS`.

## Transition

```tsx
import { Transition } from '@pyreon/runtime-dom'
// or, for explicit tree-shake:
// import { Transition } from '@pyreon/runtime-dom/transition'

<Transition name="fade" show={() => visible()}>
  <div>Content</div>
</Transition>
```

CSS-class enter/leave animations + JS hooks (`onBeforeEnter`, `onAfterLeave`, etc.). A phase ends when every CSS transition and animation it started, on the element or inside it, has finished. If it started none, it ends in the next frame.

While it leaves, the content rests: nothing in it runs, so `{user().name}` may stand in a `<Transition show={() => user() !== null}>`. The class names are read when a phase starts, so a direction belongs in `name`.

```tsx
import { TransitionGroup } from '@pyreon/runtime-dom'

<TransitionGroup
  name="list"
  tag="ul"
  items={items}
  by={(item) => item.id}
  render={(item) => <li>{item.name}</li>}
/>
```

`TransitionGroup` adds FLIP-style move animations for keyed lists.

## KeepAlive

```tsx
import { KeepAlive } from '@pyreon/runtime-dom'
// or: import { KeepAlive } from '@pyreon/runtime-dom/keep-alive'

<KeepAlive>
  {() => tab() === 'home' ? <Home /> : <Settings />}
</KeepAlive>
```

Caches inactive subtrees instead of destroying them — preserves component state (form inputs, scroll positions, signals) across toggles. Pair with `<Show>` or a route guard for tab-style UIs.

## Dev-mode gates

Dev-only warnings (e.g. duplicate `<For>` keys, mount of `null` container) are gated on `process.env.NODE_ENV !== 'production'` — the **bundler-agnostic library convention**. Every modern bundler (Vite, Webpack/Next.js, esbuild, Rollup, Parcel, Bun) auto-replaces `process.env.NODE_ENV` at consumer build time and tree-shakes the dev block to zero bytes in production. This is enforced repo-wide by the `pyreon/no-process-dev-gate` lint rule. Do NOT use `import.meta.env.DEV` (Vite/Rolldown-only) or `typeof process !== 'undefined' && …` (dead in real Vite browser bundles).

A tree-shake regression test (`src/tests/dev-gate-treeshake.test.ts`) bundles `mount.ts` through Vite production and asserts warn strings are gone from the output.

## Mount-pipeline optimizations

- **Devtools gated on `__DEV__`** — component-ID generation (`Math.random`), `_mountingStack`, `registerComponent`/`unregisterComponent` all behind `if (__DEV__)`. Zero production cost.
- **Lazy `LifecycleHooks`** — `mount` / `unmount` arrays start as `null`; allocated on first hook. ~80% of components have no hooks → no allocation.
- **Lazy `mountCleanups`** — only allocated when an `onMount` callback returns a cleanup.
- **`makeReactiveProps` scan-first** — checks for `_rp` brands before allocating the result object. Static-only components (60%+) skip the object entirely.
- **`renderEffect` first-run skip** — empty deps on first run means no cleanup to invoke.
- **`TextNode.data` no-op writes** — `_bindText` / `_bindDirect` skip DOM writes when the value hasn't changed.

## Documentation

Full docs: [pyreon.dev/docs/runtime-dom](https://pyreon.dev/docs/runtime-dom) (or `docs/src/content/docs/runtime-dom.md` in this repo).

## License

MIT
