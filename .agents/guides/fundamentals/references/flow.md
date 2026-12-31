# @pyreon/flow

## API

- `createFlow<TData>({ nodes, edges })` / `useFlow<TData>()` (auto-disposes). Node/edge CRUD, selection, viewport.
- Components: `<Flow nodeTypes>`, `<Background>`, `<MiniMap>`, `<Controls>`, `<Handle>`, `<Panel>`, `<NodeResizer>`.
- Edge markers: `MarkerType.Arrow`/`ArrowClosed`, per-edge `markerStart`/`markerEnd`. The default is a small filled arrowhead in the line colour (`DEFAULT_MARKER_COLOR` = `var(--pyreon-flow-edge, #999)`), sized in px with `markerUnits="userSpaceOnUse"`.
- `onlyRenderVisibleElements` (default off) virtualizes rendering. `snapToObjects` (default on) precomputes snap candidates once per drag (`_createSnapSession`) and excludes co-dragged nodes.
- Per-edge `pathOptions` (`curvature` → bezier, `borderRadius` + `offset` → smoothstep, `offset` → step). `config.defaultEdgeOptions` merges flow-wide defaults into initial, added and drawn edges; per-edge values (including `markerEnd: null`) win. Type chain: `edge.type` → `defaultEdgeOptions.type` → `defaultEdgeType`.
- Theming is done entirely through `--pyreon-flow-*` CSS variables, all with light fallbacks. Set SVG colours through `style`, never presentation attributes (`var()` is invalid there).
- Dev gates use bare `process.env.NODE_ENV` (reference: `src/layout.ts:warnIgnoredOptions`). Peer dependency: `@pyreon/runtime-dom`.

## Reactivity

- Each node mounts once. What a graph knows by id (nodes, edges, selection, measured sizes) is one signal per id, written by the write itself (`src/by-id.ts`: `nodes` and `edges` are signals whose `set` compares the new list with the last one). So a step of a drag writes and evaluates only what belongs to the moved node and its edges (the list itself is still copied), and a read in the middle of a batch is up to date. Never go back to a `computed` per id over the whole list: it asks every id at every write. Locked by `src/tests/by-id.test.tsx`, which counts evaluations for 10 and 100 nodes.
- `<For>` over the nodes follows `_nodeRows()`: it runs when a node came, went, moved in the list, or changed `hidden` or `parentId`, and not when one was dragged. A new field that decides which rows are shown or their order belongs into the `isSameRow` of `listById` in `src/flow.ts`.
- Selection: public `isNodeSelected`/`isEdgeSelected`, bulk `selectNodes`. A rubber-band commit is one Set write.
- Edge geometry is memoized per edge (`_edgeGeometry`; compute fn in `src/edge-geometry.ts`).
- The computeds per id (edge geometry, absolute position) are cached on the instance, created detached from any scope, and disposed in `instance.dispose()`. Locked by `src/tests/drag-fanout.test.tsx`.
- An id that leaves the graph is forgotten at the end of that update (`idsLeft` in `src/flow.ts`), and only while nobody follows it: an id that leaves and comes back in one batch keeps its row, so its signals and computeds must stay the ones the row follows. A new map per id belongs into `idsLeft` too.
- History snapshots are shallow array copies (`structuredClone` throws on function-valued `data`).
- MiniMap, Controls, selection box and helper lines mount once and patch in place. Node measurement shares one ResizeObserver.

## Edge rendering invariants

All three are needed for edges to paint:

1. `.pyreon-flow-viewport` is sized `width/height: 100%`. A 0×0 viewport collapses the edge `<svg>` to zero area, and a zero-area SVG paints nothing even though its paths exist.
2. That viewport is `pointer-events: none`; node wrappers re-enable `auto`, edge paths `stroke`. Otherwise it swallows Controls/MiniMap/pan clicks.
3. A ResizeObserver per node writes rendered size and every `<Handle>` dot centre into `instance.measurements`. One rule, `getEffectiveDimensions` (explicit `width`/`height` → measured → 150×40), feeds every geometry consumer: edge anchors, `layout()`, `fitView`, snap lines, rubber-band hit tests, minimap, `<NodeResizer>`, culling. Public accessor: `flow.getNodeDimensions(id)`. Dot centres are recorded node-relative and unscaled via `getBoundingClientRect` ÷ zoom (`offsetLeft` is re-based by a custom node's own `position: relative`). Measurement is client-only (SSR/happy-dom fall back to explicit-or-default).

Edge anchoring per endpoint (`src/edges.ts:resolveHandleAnchor`): explicit `sourceHandle`/`targetHandle` → measured `<Handle>` dot centre → config handle side midpoint → first handle of the type → floating endpoints (`getFloatingEndpoints`/`getNodeIntersection`, where the centre-to-centre line crosses the perimeter). An unknown handle id anchors at the first handle and dev-warns once.

## Interaction

- The container pan `pointerdown` bails on `.pyreon-flow-controls`, `-minimap`, `-panel`, `.nodrag`, `button`, inputs and links. Otherwise `setPointerCapture` swallows the button's click.
- The package's browser tests run through the real `@pyreon/vite-plugin` compiler (`vitest.browser.config.ts` adds `pyreon()`), so they exercise the shipped `_tpl()` path. Other packages' browser suites may not.

## Native

- `createFlow`/`useFlow` lower to native `PyreonFlowState` (CRUD, selection, viewport, graph queries), and `<Flow>` plus `computeLayout`, literal `nodeTypes`/`edgeTypes` maps, `<Handle>`, `<NodeResizer>`, `<Background>`, `<Controls>`, `<MiniMap>`, `<Panel>` and the edge-path/marker helpers lower to the `PyreonFlowView` engine (the list lives in the `@pyreon/flow` advice in `packages/native/compiler/src/parse.ts`). Arbitrary SVG path strings or browser-only DOM/CSS in a custom renderer still need a platform branch or the webview bridge.
- `@pyreon/flow/webview`: `<FlowWebView>` lowers to `PyreonWebView` on SwiftUI and Compose with a generated dependency-free host, live graph/command JSON, and parsed selection/event/message/error callbacks. The generated host is freshness-gated against `buildFlowHostHtml()`; the handled prop set is `HANDLED_FLOW_WEBVIEW_PROPS` in `packages/native/compiler/src/flow-lowering.ts`, ratcheted against the public prop interface. Host styling must be statically resolvable; dynamic values warn by name.
