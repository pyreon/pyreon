---
title: '@pyreon/devtools'
description: Chrome DevTools extension for inspecting Pyreon component trees, the reactive graph, effects, and performance.
---

`@pyreon/devtools` is a Chrome DevTools extension for inspecting Pyreon applications — a component tree, a live reactive graph (signals / computeds / effects), fire timeline, and a page-world console. It is a private workspace package (`packages/tools/devtools`), built and loaded unpacked.

<PackageBadge name="@pyreon/devtools" href="/docs/devtools" />

## Installation

It lives in the Pyreon monorepo — build it from there:

```bash
bun install
bun run --filter='@pyreon/devtools' build
```

Then open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `packages/tools/devtools/dist/`. A **Pyreon** panel appears in Chrome DevTools.

## How it connects

The framework installs a hook automatically on the first `mount()` in the browser (no-op on the server, tree-shaken in production):

```ts
window.__PYREON_DEVTOOLS__
// component tree:  getComponentTree() · getAllComponents() · highlight(id)
//                  onComponentMount(cb) · onComponentUnmount(cb)
//                  enableOverlay() · disableOverlay()   (also Ctrl+Shift+P)
// reactive bridge: reactive.activate() · reactive.deactivate()
//                  reactive.getGraph() · reactive.getFires()
//                  reactive.showOverlay() · reactive.hideOverlay()  (also Ctrl+Shift+R)
//                  reactive.nodesForElement(el)   (DOM→signal — overlay Inspect / 🎯)
//                  reactive.nodesForComponent(id) (what a component created: signals, computeds, effects)
```

`$p` is a console helper for the same data (`$p.tree()`, `$p.components()`, `$p.help()`).

Four isolated execution contexts cooperate: a **page hook** (reads `__PYREON_DEVTOOLS__`), a **content script** (bridges the isolated-world boundary), a **background service worker** (routes panel ↔ page), and the **DevTools panel** UI.

## Panel tabs

The panel uses the pyreon.dev tokens in both themes; inside Chrome DevTools it follows the DevTools theme. Below 760 px the component tree sits above the inspector. Everything it shows is read from the running page; nothing is sampled or simulated.

- **Components**: the mounted tree, rebuilt from `parentId` (the framework registers post-order, so a parent's own `childIds` is empty). Filter by name, move with the arrow keys, click or press Enter to outline the component on the page. The inspector shows the owner path, the component's **props** (from `getComponentProps`), what it **owns** (the signals, computeds and effects it created in setup and `onMount`, from `reactive.nodesForComponent`) and the **reactive reads**: the signals and computeds behind the text, attributes, classes, styles and DOM properties inside the component, each with the binding that shows it (`text`, `class`, `attr title`, `prop disabled`; from `reactive.nodesForElement`). **Why did this update?** is the causal chain (`getUpdateCause`) behind the most recent fire among those reads and the nodes it owns, root first, with the source line: `draft signal changed (Composer.tsx:18) → Composer.tsx:31 computed recomputed`.
- **Graph**: the dependency graph, signals → computeds → effects. *Selected* shows the chain around the selected signal, the selected component's reads, or the last write; *Everything* shows the most active 120 nodes and says how many it left out. Nodes that fired in the last write are outlined in ember.
- **Signals**: signals and computeds with their value, subscribers, writes and last write, newest first. Virtualised, so 10,000 rows stay smooth. Selecting a row scopes the Graph to it.
- **Effects**: one lane per effect that ran in the last 10 seconds, with what it reads.
- **Profiler**: press record, use the app. Each batch (one synchronous cascade, from the cascade stamp on every fire) is listed with the change that started it and how many nodes it touched. Times run from the batch's first to its last fire and are limited by the page clock (100 µs unless the page is cross-origin isolated). If the page's 512-fire buffer wraps between two polls, the panel says some batches are missing.
- **Console**: `[Pyreon]` warnings and errors the page logs while the panel is open, plus an input that evaluates in the page.

Computeds and effects carry no runtime name, so the panel names them by where they were created (`Composer.tsx:31`).

### Limits

- The reactive reads cover what a binding writes through the framework: text, attributes, classes, styles and DOM properties. A write made outside a binding (a `ref` callback, an event handler, `el.textContent = …` in `onMount`) has no binding to link, so it is not listed.
- The Console only sees what is logged after the panel opens.

## Programmatic API

The extension reads everything through a global hook the framework attaches in the browser — you can use the same surface directly (custom devtools, tests, an in-app debug panel) without the Chrome extension.

### The `window.__PYREON_DEVTOOLS__` hook

`@pyreon/runtime-dom` auto-installs the hook on the first browser `mount()` or `hydrateRoot()` (idempotent, SSR-safe — a no-op when there is no `window`). Components are registered on both paths, so SSR, SSG, island and Zero apps show the same tree as a client-rendered app; each entry is removed when its component unmounts. It exposes the component-tree surface:

| Member | Description |
| --- | --- |
| `version` | The `@pyreon/runtime-dom` version that installed the hook (`"0.54.0"`). Detect what the hook can do by the presence of a member, not by this version. |
| `getComponentTree()` | Root components as a collapsible hierarchy. |
| `getAllComponents()` | Flat list of every mounted component entry. |
| `highlight(id)` | Briefly outlines a component's DOM element. |
| `getComponentProps(id)` | A component's props as `{ name: preview }`, computed when called: own enumerable keys (at most 50), each value previewed like a graph value (60 characters), reactive props read without tracking. `null` once the component has unmounted. Nothing is copied or kept between calls; the registry drops its reference to the props object on unmount. |
| `onComponentMount(cb)` / `onComponentUnmount(cb)` | Subscribe to mount/unmount. |
| `enableOverlay()` / `disableOverlay()` | Click-to-inspect element picker. |
| `reactive` | The opt-in reactive bridge (see below). |

### Reactive bridge (opt-in)

The reactive bridge is a **leak-free, opt-in** introspection layer over the live signal / computed / effect graph, exported from `@pyreon/reactivity` and proxied onto `__PYREON_DEVTOOLS__.reactive`:

```ts
import {
  activateReactiveDevtools,
  deactivateReactiveDevtools,
  isReactiveDevtoolsActive,
  getReactiveGraph,
  getReactiveFires,
} from '@pyreon/reactivity'

activateReactiveDevtools() // attach — start recording the graph
const graph = getReactiveGraph() // { nodes, edges } snapshot, derived fresh
const fires = getReactiveFires() // bounded ring buffer of recent fires
deactivateReactiveDevtools() // detach — drops all retained state
```

Snapshot shapes:

```ts
type ReactiveNodeKind = 'signal' | 'derived' | 'effect'

interface ReactiveNode {
  id: number
  kind: ReactiveNodeKind
  name: string // signal `.label`, else synthetic (`derived#12` / `effect#7`)
  value: string // bounded preview (signals/derived only)
  subscribers: number // live downstream subscriber count
  fires: number // total fires/recomputes since activation
  lastFire: number | null // performance.now() of the last fire
}

interface ReactiveEdge {
  from: number // the reactive value being read
  to: number // the computed/effect that read it
}

interface ReactiveGraph {
  nodes: ReactiveNode[]
  edges: ReactiveEdge[]
}

interface ReactiveFire {
  id: number
  ts: number // performance.now() at fire time
  cascade: number // synchronous-cascade stamp: a signal fire opens one, downstream fires inherit it
}
```

**Zero cost until attached.** Every instrumentation point early-returns until `activateReactiveDevtools()` is called, and the single call site per node creation / fire sits inside the standard `process.env.NODE_ENV !== 'production'` gate, so it is fully tree-shaken from production builds. **No retention.** Nodes are held via `WeakRef` and pruned by a `FinalizationRegistry` — the registry never keeps a signal/computed/effect alive; edges and the fire buffer hold only numeric ids and timestamps, never node references or values. `getReactiveGraph()` recomputes edges fresh from the live subscriber sets on each call, so it never drifts out of sync.

This is the Foundation the extension's **Graph**, **Signals**, **Effects** and **Profiler** tabs consume. The Profiler groups fires into batches by their cascade stamp; per-run durations would need run-duration instrumentation in the Foundation, which it does not have.

Only user `signal()` / `computed()` / `effect()` are tracked — compiler-emitted DOM-binding plumbing (`renderEffect` / `_bind`) is intentionally excluded so the graph stays meaningful and the hottest path untouched. The extension consumes `reactive` defensively: a page running an older `@pyreon/runtime-dom` (no Foundation) shows an explicit "needs the Foundation" notice rather than a fake/empty surface — Components works regardless, and polling runs only while a reactive tab is open.

### Reactive dev overlay — zero-install, `Ctrl+Shift+R`

The reactive bridge also drives a **zero-install in-app panel**: press `Ctrl+Shift+R` in any dev build (or call `__PYREON_DEVTOOLS__.reactive.showOverlay()`) and a floating panel appears over the live graph — no Chrome extension, no wiring.

```ts
__PYREON_DEVTOOLS__.reactive.showOverlay() // mount the panel (also: Ctrl+Shift+R)
__PYREON_DEVTOOLS__.reactive.hideOverlay() // remove it
// or, from the console shorthand:
$p.reactivity() // toggle
```

The panel has three tabs:

#### Health

The graph-wiring readout: a summary header (`N signals · M derived · K effects · B DOM bindings · E edges`) followed by the insights that only the graph can surface — the same ones [`describeReactiveGraph`](/docs/reactivity#describe-a-reactive-graph) computes:

- **`orphan-signal`** — nothing depends on this signal: dead reactivity or an unused signal.
- **`high-fanout`** — changing this signal re-runs many effects; a hot hub worth auditing.
- **`deep-chain`** — this node sits at the end of a long dependency chain.

#### Activity — "why did X update?"

The runtime **causal** view, powered by [`getReactiveFires`](/docs/reactivity) + [`getUpdateCause` / `formatUpdateCause`](/docs/reactivity). Interact with the app, switch to **Activity**, and the panel shows the recent reactive fires (newest first) plus the causal chain that explains the *most recent* one:

```text
Recent updates (newest first):
• total (derived)
• price (signal)
• qty (signal)

Why did total (derived) update?
  qty (signal) changed
  → total (derived) recomputed   ← explained
```

This is the **inverse of React DevTools' "why did this render?"** — instead of a whole-component re-render reason, it reconstructs the exact signal→computed→effect chain from the dependency graph. (React DevTools can't do this; nobody else's in-browser panel does either.)

#### Inspect — point at the pixel, get the signal

The **DOM→signal picker**. Press the **🎯 Pick** button, then click any element in your app, and the panel shows the signals behind that element's text, attributes, classes and styles, with the binding that shows each one, plus each one's causal chain:

```text
<span> shows 1 reactive value:

• count (signal) → text
  Why did count (signal) update?
    count was updated directly (no upstream dependency fired before it).
```

The correlation is **exact, not a heuristic**: it's recorded at bind time. `_bindText` tags a text node with the one signal it shows. Every other binding runs its first write inside a label frame, the DOM setter it calls (`_setAttr`, `_setClass`, `_setStyle`, `_setProp`, `_setValue`, `_setText`, …) reports the node it writes, and the binding's sources are its edges in the reactive graph. A compiled `_bind` that writes several elements splits its reads by the setter each one fed. So clicking `<button disabled={busy}>` resolves to exactly `busy`, never a guess. Each entry is `{ id, name, kind, binding, key?, node }`: `binding` is what it writes (`text`, `attr`, `class`, `style`, `prop`, `child`, `list`) and `key` the attribute or property name. Available programmatically as `__PYREON_DEVTOOLS__.reactive.nodesForElement(el)` (also exported from `@pyreon/runtime-dom`) and via the console shorthand `$p.pick()`. `Escape` cancels picking.

The component-side counterpart is `__PYREON_DEVTOOLS__.reactive.nodesForComponent(id)`: the signals, computeds and effects a component created during its setup and `onMount` hooks, as `{ id, name, kind }` with graph node ids, in creation order. Disposed nodes drop out, a child component's nodes belong to the child, and compiler-emitted DOM bindings are not graph nodes, so they are not listed. Use the ids with `getGraph()` and `getUpdateCause(id)`, or to scope the graph to one component.

Scope: everything a binding writes, inside the element and its descendants, deduped by signal in document order. Returns `[]` in production (nothing is recorded).

Opening the panel **auto-activates** graph/fire tracking, so it works even if the app never called `reactive.activate()`. It's build-only in effect: the whole devtools module (overlay included) is tree-shaken from production by the `process.env.NODE_ENV !== 'production'` gate, so there is nothing to ship or disable. Use the `⟳` button to re-read after interacting with the app. This is the runtime complement to the component-inspect overlay (`Ctrl+Shift+P`, hover-to-inspect DOM) and the [Reactivity Lens](/docs/reactivity-lens) editor hints (compiler-side static analysis).
