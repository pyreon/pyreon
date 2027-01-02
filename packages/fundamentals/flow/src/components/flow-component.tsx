import { autoPanVelocity } from '../auto-pan'
import { flowNodeZ, orderEdges } from '../z-order'
import { createUniqueId, cx, For, isClient, nativeCompat, onMount, onUnmount, provide, useProvidedColorMode, type VNode, type VNodeChild } from '@pyreon/core'
import { _appComponent, _childInLayer } from '@pyreon/core/internal'
import { batch, computed, effect, isServer, signal, untrack } from '@pyreon/reactivity'
import {
  getEdgePath,
  getEffectiveDimensions,
  getHandlePosition,
  resolveHandleAnchor,
} from '../edges'
import { collectEdgeMarkers, DEFAULT_MARKER_END, markerId, resolveEdgeMarkers } from '../markers'
import { FlowContext, FlowLayersContext, type FlowLayers } from './flow-context'
import type {
  Connection,
  EdgeGeometry,
  SnapSession,
  EdgeMarker,
  EdgeMarkerSpec,
  FlowEdge,
  FlowInstance,
  FlowNode,
  HandleType,
  MeasuredHandle,
  NodeComponentProps,
  NodeMeasurement,
  Viewport,
  XYPosition,
  ConnectionLineProps,
  ModifierKey,
} from '../types'
import { MarkerType, Position } from '../types'

/**
 * Visually hidden, still read by screen readers: the keyboard instructions and
 * the live region. INLINE, not only in `flowStyles`: `flowStyles` is optional
 * (hover / animation / dark-mode states), but these must never be visible, so
 * a flow without the stylesheet painted the instructions over the canvas.
 */
const A11Y_HIDDEN_STYLE =
  'position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0'

// One "flowStyles is not loaded" warning per page, not per <Flow>. A single
// flag, not a collection: nothing to evict.
let warnedMissingFlowStyles = false

/** Dev-only: warn once if a mounted canvas does not see `flowStyles`' marker variable. */
function checkFlowStylesLoaded(el: Element): void {
  // Called from the container ref callback, so client-only by construction.
  queueMicrotask(() => {
    if (warnedMissingFlowStyles || !el.isConnected || isServer) return
    const marker = window.getComputedStyle(el).getPropertyValue('--pyreon-flow-styles')
    if (marker.trim() !== '') return
    warnedMissingFlowStyles = true
    if (process.env.NODE_ENV !== 'production') console.warn(
      '[Pyreon] <Flow>: the `flowStyles` stylesheet is not loaded, so node hover/selection states, ' +
        'animated edges, focus rings and the dark colour mode are missing. Inject it once at app start: ' +
        "`import { flowStyles } from '@pyreon/flow'` and add it to a <style> element (see the flow docs).",
    )
  })
}

/** @internal — test helper: re-arm the once-per-page warning. */
export function _resetFlowStylesWarning(): void {
  warnedMissingFlowStyles = false
}

/** Resolve the flow-level default end marker: undefined → built-in arrowhead;
 *  null → arrowless by default; otherwise the configured spec. */
function defaultEndMarker(instance: FlowInstance<any>): EdgeMarkerSpec | null {
  const d = instance.config.defaultMarkerEnd
  return d === undefined ? DEFAULT_MARKER_END : d
}

/**
 * The arrowhead glyph: a filled `<polygon>` for ArrowClosed, an open
 * `<polyline>` V otherwise. A real COMPONENT (used as `<MarkerGlyph …/>`, not
 * a bare `{MarkerGlyph(…)}` call) — under a DOM-element parent the Pyreon
 * compiler stringifies a bare helper call to `[object Object]`; mounting it as
 * a component element renders its returned VNode. Early-return body (not a JSX
 * ternary) keeps the `no-ternary-conditional` lint rule happy.
 */
function MarkerGlyph(props: { marker: EdgeMarker, pts: string }): VNodeChild {
  const m = props.marker
  // No explicit color → inherit the LINE color (the SAME themeable var the edge
  // stroke uses) so the arrowhead reads as a continuation of the line instead of
  // a separate colored blob. `fill`/`stroke` go through `style` because a `var()`
  // is INVALID in an SVG presentation attribute (it'd be dropped → black/none),
  // the same reason the edge stroke lives in `style` (see the edge <path>).
  const color = m.color ?? 'var(--pyreon-flow-edge, #999)'
  if (m.type === MarkerType.ArrowClosed) {
    return <polygon points={props.pts} style={`fill: ${color};`} />
  }

  return (
    <polyline
      points={props.pts}
      style={`fill: none; stroke: ${color}; stroke-width: ${m.strokeWidth ?? 1};`}
    />
  )
}

/** SVG `<marker>` def for a resolved edge marker. `auto-start-reverse` lets a
 *  single def serve both ends (reversed when used as `marker-start`). */
function MarkerDef(props: { id: string, marker: EdgeMarker }): VNodeChild {
  const m = props.marker
  const w = m.width ?? 10
  const h = m.height ?? 7
  const pts = `0 0, ${w} ${h / 2}, 0 ${h}`

  return (
    <marker
      id={props.id}
      markerWidth={String(w)}
      markerHeight={String(h)}
      refX={String(w)}
      refY={String(h / 2)}
      orient="auto-start-reverse"
      // px sizing, NOT the default `strokeWidth` units — otherwise the arrowhead
      // is scaled by the (1.5px) edge stroke, so `width:16` renders ~24px and
      // thicker edges balloon their arrows. userSpaceOnUse keeps markers a
      // predictable, line-thickness-independent size.
      markerUnits="userSpaceOnUse"
    >
      <MarkerGlyph marker={m} pts={pts} />
    </marker>
  )
}

// ─── Render virtualization (onlyRenderVisibleElements) ───────────────────────
//
// React Flow parity: when `config.onlyRenderVisibleElements` is on, only nodes
// (and the edges touching them) whose screen rect intersects the viewport —
// expanded by a margin so they don't pop in at the edge — are rendered. These
// read `viewport()` + `containerSize()` reactively, so the rendered set
// re-filters on pan/zoom. Off by default → both lists return everything (no
// behaviour change). Like React Flow, an edge whose BOTH endpoints are
// off-screen is culled even if its line crosses the viewport (rare; documented).

const VIRTUAL_MARGIN = 200

function nodeInViewport<T>(
  instance: FlowInstance<T>,
  n: FlowNode<T>,
  v: Viewport,
  cw: number,
  ch: number,
  measured: Map<string, NodeMeasurement>,
): boolean {
  const dims = getEffectiveDimensions(n, measured.get(n.id))
  const w = dims.width * v.zoom
  const h = dims.height * v.zoom
  const p = n.parentId ? instance.getAbsolutePosition(n.id) : n.position
  const sx = p.x * v.zoom + v.x
  const sy = p.y * v.zoom + v.y

  return (
    sx + w > -VIRTUAL_MARGIN
    && sx < cw + VIRTUAL_MARGIN
    && sy + h > -VIRTUAL_MARGIN
    && sy < ch + VIRTUAL_MARGIN
  )
}

/**
 * Parents before children (stable otherwise) so a child's DOM sits above its
 * parent's — React Flow's z-order for sub-flows. Only allocates when the
 * graph has a `parentId` at all.
 */
function parentsFirst<T>(list: FlowNode<T>[]): FlowNode<T>[] {
  if (!list.some((n) => n.parentId)) return list
  const byId = new Map(list.map((n) => [n.id, n]))
  const depth = new Map<string, number>()
  const depthOf = (n: FlowNode<T>): number => {
    const cached = depth.get(n.id)
    if (cached !== undefined) return cached
    depth.set(n.id, 0) // cycle guard
    const parent = n.parentId ? byId.get(n.parentId) : undefined
    const d = parent && parent !== n ? depthOf(parent) + 1 : 0
    depth.set(n.id, d)

    return d
  }

  return list
    .map((n, i) => ({ n, i, d: depthOf(n) }))
    .sort((a, b) => a.d - b.d || a.i - b.i)
    .map((x) => x.n)
}

/** What the lists are made from: a node that only moved changes them when what is out of sight is left out. */
const shownFrom = <T,>(instance: FlowInstance<T>): FlowNode<T>[] =>
  instance.config.onlyRenderVisibleElements ? instance.nodes() : instance._nodeRows()

function visibleNodeList<T>(instance: FlowInstance<T>): FlowNode<T>[] {
  const raw = parentsFirst(shownFrom(instance))
  // `hidden` nodes stay in the graph but never reach the DOM. The filter
  // only allocates when at least one node is hidden, so the common graph
  // keeps handing `<For>` the same array reference.
  const all = raw.some((n) => n.hidden) ? raw.filter((n) => !n.hidden) : raw
  if (!instance.config.onlyRenderVisibleElements) return all
  const v = instance.viewport()
  const { width, height } = instance.containerSize()
  // Pre-measurement (0×0) → render all, else everything would be hidden.
  if (!width || !height) return all
  const measured = instance.measurements()

  return all.filter((n) => nodeInViewport(instance, n, v, width, height, measured))
}

function visibleEdgeList<T>(instance: FlowInstance<T>): FlowEdge[] {
  // Stacking: `zIndex` and `elevateEdgesOnSelect` order the SVG paths, which
  // draw in DOM order. Selection is read only when elevation is on.
  const elevate = instance.config.elevateEdgesOnSelect === true
  const selected = elevate ? new Set(instance.selectedEdges()) : EMPTY_ID_SET
  return orderEdges(visibleEdgeListUnordered(instance), selected, elevate)
}

const EMPTY_ID_SET: ReadonlySet<string> = new Set()

function visibleEdgeListUnordered<T>(instance: FlowInstance<T>): FlowEdge[] {
  const raw = instance.edges()
  const nodes = shownFrom(instance)
  const { getNode } = instance
  // An edge is hidden by its own flag OR by either endpoint being hidden.
  const anyHidden = raw.some((e) => e.hidden) || nodes.some((n) => n.hidden)
  const all = anyHidden
    ? raw.filter((e) => !e.hidden && !getNode(e.source)?.hidden && !getNode(e.target)?.hidden)
    : raw
  if (!instance.config.onlyRenderVisibleElements) return all
  const v = instance.viewport()
  const { width, height } = instance.containerSize()
  if (!width || !height) return all
  const measured = instance.measurements()

  return all.filter((e) => {
    const s = getNode(e.source)
    const t = getNode(e.target)
    return (
      (!!s && nodeInViewport(instance, s, v, width, height, measured))
      || (!!t && nodeInViewport(instance, t, v, width, height, measured))
    )
  })
}

/**
 * The closest handle of type `want` (`'any'` under `connectionMode: 'loose'`)
 * to a FLOW point within `radius` flow units, excluding `excludeNodeId`.
 * Measured `<Handle>` dots are used when the node has them; a node without
 * measured handles falls back to its declared anchors, target at the left
 * middle and source at the right middle (the defaults the edge geometry draws
 * to).
 */
function nearestHandle<T>(
  instance: FlowInstance<T>,
  point: XYPosition,
  radius: number,
  excludeNodeId: string,
  want: HandleType | 'any',
): { nodeId: string; handleId: string; type: HandleType } | null {
  const measured = instance.measurements.peek()
  let best: { nodeId: string; handleId: string; type: HandleType } | null = null
  let bestD = radius * radius
  for (const node of instance.nodes.peek()) {
    if (node.id === excludeNodeId || node.hidden) continue
    if (node.connectable === false) continue
    const m = measured.get(node.id)
    const dims = getEffectiveDimensions(node, m)
    const candidates: { id: string; x: number; y: number; type: HandleType }[] = []
    if (m?.handles && m.handles.length > 0) {
      for (const hd of m.handles) {
        if (want !== 'any' && hd.type !== want) continue
        candidates.push({ id: hd.id, x: node.position.x + hd.x, y: node.position.y + hd.y, type: hd.type })
      }
    }
    if (candidates.length === 0) {
      if (want !== 'source') {
        const p = getHandlePosition(Position.Left, node.position.x, node.position.y, dims.width, dims.height)
        candidates.push({ id: 'target', x: p.x, y: p.y, type: 'target' })
      }
      if (want !== 'target') {
        const p = getHandlePosition(Position.Right, node.position.x, node.position.y, dims.width, dims.height)
        candidates.push({ id: 'source', x: p.x, y: p.y, type: 'source' })
      }
    }
    for (const c of candidates) {
      const dx = c.x - point.x
      const dy = c.y - point.y
      const d = dx * dx + dy * dy
      if (d <= bestD) {
        bestD = d
        best = { nodeId: node.id, handleId: c.id, type: c.type }
      }
    }
  }

  return best
}

// ─── Node type registry ──────────────────────────────────────────────────────

type NodeTypeMap = Record<string, (props: NodeComponentProps<any>) => VNodeChild>

/** The components of the app for its nodes, or for its edges. */
interface Types<T> {
  first: () => T
  newest: () => T
}

function typesOf<T>(newest: () => T): Types<T> {
  let first: { types: T } | undefined

  return { newest, first: () => (first ??= { types: untrack(newest) }).types }
}

/**
 * What `make` draws with the components of the app. `<Flow>` reads them once. In an app that comes from React or Preact an
 * object in the JSX, `nodeTypes={{ task: (p) => … }}`, is a new one with each render: there each node takes the newest one,
 * so only the nodes of a new component start anew, and the rest of the flow stays.
 */
const withTypes = <T,>(types: Types<T>, make: (types: T) => VNode): VNode =>
  (_childInLayer(() => make(types.newest()), (value) => value as VNode) as VNode | null) ?? make(types.first())

/**
 * Default node renderer — simple labeled box.
 *
 * Every prop except `id` is an accessor function. `data()`, `selected()`,
 * and `dragging()` are read inside reactive scopes (the `style` and
 * children thunks) so the node patches in place when any underlying
 * state changes — including drags, selection clicks, and data
 * updates — without re-mounting the component.
 */
const DefaultNode = /* @__PURE__ */ nativeCompat(function DefaultNode(props: NodeComponentProps) {
  return (
    <div
      style={() => {
        // Theme-aware via CSS vars with the original light-mode values as
        // fallbacks → zero change for existing (light) consumers, and a dark
        // app / the docs can set `--pyreon-flow-*` to theme the graph. The
        // explicit `color` is load-bearing: the node previously had none and
        // inherited the page text color, so on a dark page the label was
        // light-on-white → invisible.
        const borderColor = props.selected()
          ? 'var(--pyreon-flow-node-selected, var(--pyreon-accent, #3b82f6))'
          : 'var(--pyreon-flow-node-border, var(--pyreon-border, #ddd))'
        const cursor = props.dragging() ? 'grabbing' : 'grab'
        return `padding: 8px 16px; background: var(--pyreon-flow-node-bg, var(--pyreon-bg, #fff)); color: var(--pyreon-flow-node-color, var(--pyreon-fg, #1a192b)); border: 2px solid ${borderColor}; border-radius: 6px; font-size: 13px; min-width: 80px; text-align: center; cursor: ${cursor}; user-select: none;`
      }}
    >
      {() =>
        ((props.data() as { label?: string } | undefined)?.label as string) ?? props.id
      }
    </div>
  )
})

// ─── Connection line state ───────────────────────────────────────────────────

interface ConnectionState {
  active: boolean
  sourceNodeId: string
  sourceHandleId: string
  /** The type of the handle the drag started from (the fixed end, for a reconnect). */
  sourceHandleType: HandleType
  sourcePosition: Position
  sourceX: number
  sourceY: number
  currentX: number
  currentY: number
  /**
   * Set while an existing edge's endpoint is being dragged: `end` is the
   * end that moves; the `source*` fields above hold the FIXED end.
   */
  reconnect?: { edgeId: string; end: 'source' | 'target' }
}

/** Does `e` carry the configured modifier? `null` never matches. */
function modifierHeld(e: MouseEvent | KeyboardEvent, key: ModifierKey | null | undefined): boolean {
  switch (key) {
    case 'shift':
      return e.shiftKey
    case 'ctrl':
      return e.ctrlKey
    case 'meta':
      return e.metaKey
    case 'alt':
      return e.altKey
    default:
      return false
  }
}

const DEFAULT_DELETE_KEYS = ['Delete', 'Backspace']

function multiSelectionKey(instance: FlowInstance): ModifierKey | null {
  const k = instance.config.multiSelectionKey
  return k === undefined ? 'shift' : k
}

const emptyConnection: ConnectionState = {
  active: false,
  sourceNodeId: '',
  sourceHandleId: '',
  sourceHandleType: 'source',
  sourcePosition: Position.Right,
  sourceX: 0,
  sourceY: 0,
  currentX: 0,
  currentY: 0,
}

// ─── Selection box state ─────────────────────────────────────────────────────

interface SelectionBoxState {
  active: boolean
  startX: number
  startY: number
  currentX: number
  currentY: number
}

const emptySelectionBox: SelectionBoxState = {
  active: false,
  startX: 0,
  startY: 0,
  currentX: 0,
  currentY: 0,
}

// ─── Drag state ──────────────────────────────────────────────────────────────

interface DragState {
  active: boolean
  nodeId: string
  startX: number
  startY: number
  /** Starting positions of all nodes being dragged (for multi-drag) */
  startPositions: Map<string, { x: number; y: number }>
}

const emptyDrag: DragState = {
  active: false,
  nodeId: '',
  startX: 0,
  startY: 0,
  startPositions: new Map(),
}

// ─── Edge Layer ──────────────────────────────────────────────────────────────
//
// The geometry derivation (`computeEdgeGeometry` + the unknown-handle warn)
// lives in ../edge-geometry.ts — moved there verbatim so `createFlow` can own
// the per-edge memoized geometry computeds (`instance._edgeGeometry`), whose
// lifecycle must span row mounts.

function EdgeLayer(props: {
  instance: FlowInstance
  connectionState: () => ConnectionState
  edgeTypes: Types<EdgeTypeMap | undefined>
  /** False under `config.disableKeyboardA11y` — edges drop out of the tab order. */
  keyboardA11y: boolean
  /** id of the visually-hidden keyboard instructions for edges. */
  edgeDescId: string
  connectionLine?: ((props: ConnectionLineProps) => VNodeChild) | undefined
  /** Start a reconnect drag of `end` of `edge` (owned by `<Flow>`'s connection state). */
  onReconnectStart: (e: PointerEvent, edge: FlowEdge, end: 'source' | 'target', geometry: EdgeGeometry) => void
}): VNodeChild {
  const {
    instance,
    connectionState,
    edgeTypes,
    keyboardA11y,
    edgeDescId,
    connectionLine,
    onReconnectStart,
  } = props

  const edgeTabIndex = (e: FlowEdge): number =>
    keyboardA11y && e.focusable !== false && instance.config.edgesFocusable !== false ? 0 : -1
  const edgeName = (e: FlowEdge): string => e.ariaLabel ?? `Edge from ${e.source} to ${e.target}`

  // `active` alone, `equals`-gated: the connection-line accessor below reads
  // THIS, so a pointer move (a new `connectionState` object per frame) patches
  // the path's `d` in place instead of re-mounting the line.
  const connectionActive = computed(() => connectionState().active, { equals: Object.is })

  const interactionWidth = (e: FlowEdge): number =>
    e.interactionWidth ?? instance.config.edgeInteractionWidth ?? 20
  const reconnectable = (e: FlowEdge): boolean =>
    e.reconnectable !== false && instance.config.edgesReconnectable !== false

  /**
   * Shared per-edge chrome: the invisible wide hit path (a hairline edge is
   * otherwise unclickable — React Flow's `interactionWidth`) and, while the
   * edge is selected, the two reconnect handles at its endpoints.
   */
  const edgeChrome = (
    edgeId: string | undefined,
    liveEdge: () => FlowEdge,
    geometry: () => EdgeGeometry | null,
    isSelected: () => boolean,
  ) => [
    <path
      class="pyreon-flow-edge-interaction"
      d={() => geometry()?.path ?? ''}
      fill="none"
      style={() =>
        `stroke: transparent; stroke-width: ${interactionWidth(liveEdge())}px; pointer-events: stroke; cursor: pointer;`
      }
      onClick={() => {
        if (edgeId) instance.selectEdge(edgeId)
        instance._emit.edgeClick(liveEdge())
      }}
      // The wide invisible stroke is every edge's hit area, default and
      // custom alike, so the context menu and hover live here.
      onContextMenu={(e: MouseEvent) => {
        if (instance._emit.edgeContextMenu(liveEdge())) {
          e.preventDefault()
          e.stopPropagation()
        }
      }}
      onMouseEnter={() => instance._emit.edgeMouseEnter(liveEdge())}
      onMouseLeave={() => instance._emit.edgeMouseLeave(liveEdge())}
    />,
    () => {
      if (!isSelected() || !reconnectable(liveEdge())) return null
      const g = geometry()
      if (!g) return null
      const updater = (end: 'source' | 'target', x: number, y: number) => (
        <circle
          class={cx(['pyreon-flow-edge-updater', 'pyreon-flow-edge-updater-' + end])}
          data-end={end}
          cx={String(x)}
          cy={String(y)}
          r="6"
          style="fill: var(--pyreon-flow-accent, var(--pyreon-accent, #3b82f6)); fill-opacity: 0.35; stroke: var(--pyreon-flow-accent, var(--pyreon-accent, #3b82f6)); stroke-width: 1.5px; pointer-events: all; cursor: crosshair;"
          onPointerDown={(e: PointerEvent) => onReconnectStart(e, liveEdge(), end, g)}
        />
      )

      return [updater('source', g.sourceX, g.sourceY), updater('target', g.targetX, g.targetY)]
    },
  ]

  // <For> keys edges by id and runs the children function ONCE per
  // id. Per-edge accessors read the instance's per-edge geometry computed
  // (`_edgeGeometry`, which follows its two ENDPOINT nodes), so
  // a node drag re-evaluates path coordinates for the TOUCHING edges only,
  // without re-mounting anything.
  //
  // Before this rewrite, EdgeLayer subscribed to nodes() AND edges()
  // at the top of its reactive thunk, then did edges.map(...) which
  // re-emitted every <g><path /></g> SVG element on every node drag.
  // Custom edge components re-mounted at 60×/sec during drags —
  // strictly worse than the NodeLayer remount bug because SVG
  // element creation is heavier than DOM div creation. (And before the
  // nodes were followed one by one, the per-edge accessors read the shared `nodeMap` —
  // which notifies unconditionally — so every edge still RECOMPUTED its
  // geometry on every drag frame; see by-id.ts.)
  return () => (
    <svg
      role="group"
      aria-label="Edges"
      class="pyreon-flow-edges"
      style="position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible;"
    >
      <defs>
        {/* One <marker> def per distinct marker config across all edges
            (deduped by config), rebuilt reactively when edges change. */}
        <For
          each={() => [...collectEdgeMarkers(instance.edges(), defaultEndMarker(instance)).entries()]}
          by={([id]: [string, EdgeMarker]) => id}
        >
          {(entry: [string, EdgeMarker]) => <MarkerDef id={entry[0]} marker={entry[1]} />}
        </For>
      </defs>
      <For each={() => visibleEdgeList(instance)} by={(e: FlowEdge) => e.id ?? ''}>
        {(initialEdge: FlowEdge) => {
          const edgeId = initialEdge.id ?? ''

          // Per-edge accessors that read live source/target nodes
          // and recompute geometry on every read. Declared as `let`
          // (not `const`) so the Pyreon JSX compiler's prop-derived
          // variable inlining pass leaves them alone — `const`
          // function expressions that close over `props.instance`
          // get treated as inlinable, and the compiler's transitive
          // resolver overflows the stack when they cross-reference.
          // `let` declarations are explicitly skipped by the
          // resolver (see packages/core/compiler/src — the
          // prop-derived var scan bails on `NodeFlags.Let`).
          // oxlint-disable prefer-const
          let liveEdge: () => FlowEdge = () => {
            // Tells this edge's thunks ONLY when ITS edge object changes, not on
            // every `edges()` write (by-id.ts).
            return instance._edgeById(edgeId)() ?? initialEdge
          }

          let geometry: () => EdgeGeometry | null = () => {
            // Per-edge MEMOIZED geometry (flow.ts `_edgeGeometry`): one
            // `computeEdgeGeometry` per change shared by every consuming
            // thunk (previously each of the 2 built-in / 6 custom-edge
            // readers re-derived the whole packet), and it follows its two
            // ENDPOINT nodes, so another node's drag frame does not recompute
            // this edge at all. It follows their measured sizes too, so the
            // first-frame snap from the 150×40 fallback to the measured box
            // still flows through.
            return instance._edgeGeometry(edgeId)()
          }

          let isSelected: () => boolean = () =>
            edgeId ? instance.isEdgeSelected(edgeId) : false
          // oxlint-enable prefer-const

          // Not called in the JSX: the compiler makes an accessor of a call there, one more for each edge.
          const chrome = edgeChrome(edgeId, liveEdge, geometry, isSelected)

          // Custom edge renderer — mount once with accessor props.
          // Source/target coordinate accessors and `selected` are
          // reactive; the user's CustomEdge factory runs exactly
          // once and reads them inside its own JSX thunks.
          //
          // The geometry() accessor returns null if either source
          // or target node is missing (e.g. mid-removal). Each
          // coordinate accessor falls back to 0 in that case so
          // the CustomEdge keeps rendering with stale numbers
          // instead of throwing.
          const { type } = initialEdge
          const draw = (types?: EdgeTypeMap): VNode => {
            const CustomEdge = type && _appComponent(types?.[type])
            if (CustomEdge) {
              return (
                <g onClick={() => edgeId && instance.selectEdge(edgeId)}>
                  <CustomEdge
                    edge={initialEdge}
                    sourceX={() => geometry()?.sourceX ?? 0}
                    sourceY={() => geometry()?.sourceY ?? 0}
                    targetX={() => geometry()?.targetX ?? 0}
                    targetY={() => geometry()?.targetY ?? 0}
                    sourcePosition={() => geometry()?.sourcePosition ?? Position.Right}
                    targetPosition={() => geometry()?.targetPosition ?? Position.Left}
                    selected={isSelected}
                    labelX={() => geometry()?.labelX ?? 0}
                    labelY={() => geometry()?.labelY ?? 0}
                  />
                  {chrome}
                </g>
              )
            }

            // The edge `stroke` + `stroke-width` live in the `style` (CSS), NOT in
            // SVG presentation attributes: `var()` is INVALID in a presentation attr
            // (`stroke="var(...)"` → value dropped → `stroke:none` → the edge line
            // renders INVISIBLE). In `style` (CSS) `var()` resolves, so the line is
            // themeable (the docs set `--pyreon-flow-edge` for dark) with the
            // original `#999` / `#3b82f6` as fallbacks for existing consumers.
            return (
              <g>
                <path
                  d={() => geometry()?.path ?? ''}
                  fill="none"
                  marker-start={() => {
                    const m = resolveEdgeMarkers(liveEdge(), defaultEndMarker(instance)).start
                    return m ? `url(#${markerId(m)})` : undefined
                  }}
                  marker-end={() => {
                    const m = resolveEdgeMarkers(liveEdge(), defaultEndMarker(instance)).end
                    return m ? `url(#${markerId(m)})` : undefined
                  }}
                  class={() =>
                    `pyreon-flow-edge-path ${liveEdge().animated ? 'pyreon-flow-edge-animated' : ''}`
                  }
                  style={() =>
                    `stroke: ${isSelected() ? 'var(--pyreon-flow-accent, var(--pyreon-accent, #3b82f6))' : 'var(--pyreon-flow-edge, #999)'}; stroke-width: ${isSelected() ? 2 : 1.5}px; pointer-events: stroke; cursor: pointer; ${liveEdge().style ?? ''}`
                  }
                  role="button"
                  aria-label={() => edgeName(liveEdge())}
                  aria-describedby={keyboardA11y ? edgeDescId : undefined}
                  {...{
                    // SVG attribute names are case-sensitive and the runtime
                    // always `setAttribute`s on SVG, so the JSX `tabIndex` prop
                    // would land as an unrecognised `tabIndex` attribute —
                    // the lowercase spelling is the only one a browser honours.
                    tabindex: () => edgeTabIndex(liveEdge()),
                  }}
                  onClick={() => {
                    if (edgeId) instance.selectEdge(edgeId)
                    instance._emit.edgeClick(liveEdge())
                  }}
                  onKeyDown={(e: KeyboardEvent) => {
                    if (e.key !== 'Enter' && e.key !== ' ') return
                    e.preventDefault()
                    if (edgeId) instance.selectEdge(edgeId, e.shiftKey)
                  }}
                />
                {chrome}
                {() => {
                  const e = liveEdge()
                  const g = geometry()
                  if (!e.label || !g) return null

                  return (
                    <text
                      x={String(g.labelX)}
                      y={String(g.labelY)}
                      text-anchor="middle"
                      dominant-baseline="central"
                      style="font-size: 11px; fill: var(--pyreon-flow-edge-label, #666); pointer-events: none;"
                    >
                      {e.label}
                    </text>
                  )
                }}
              </g>
            )
          }

          return type ? withTypes(edgeTypes, draw) : draw()
        }}
      </For>
      {/*
        Live connection-drawing path. Reactive accessors thunk into
        connectionState() so the in-progress connection line follows
        the cursor without re-mounting the parent svg.
      */}
      {() => {
        if (!connectionActive()) return null
        const linePath = () => {
          const conn = connectionState()
          return getEdgePath(
            instance.config.connectionLineType ?? 'bezier',
            conn.sourceX,
            conn.sourceY,
            conn.sourcePosition,
            conn.currentX,
            conn.currentY,
            Position.Left,
          ).path
        }
        if (connectionLine) {
          const Line = _appComponent(connectionLine)
          return (
            <Line
              sourceX={() => connectionState().sourceX}
              sourceY={() => connectionState().sourceY}
              targetX={() => connectionState().currentX}
              targetY={() => connectionState().currentY}
              sourcePosition={() => connectionState().sourcePosition}
              path={linePath}
            />
          )
        }

        return (
          <path
            class="pyreon-flow-connection-line"
            d={linePath}
            // stroke via `style`, not the presentation attr — `var()` is INVALID
            // in an SVG presentation attribute (value dropped → stroke:none).
            style="fill: none; stroke: var(--pyreon-flow-accent, var(--pyreon-accent, #3b82f6)); stroke-width: 2; stroke-dasharray: 5,5;"
          />
        )
      }}
    </svg>
  )
}

// ─── Node Layer ──────────────────────────────────────────────────────────────

function NodeLayer(props: {
  instance: FlowInstance
  nodeTypes: Types<NodeTypeMap>
  draggingNodeId: () => string
  /** False under `config.disableKeyboardA11y` — nodes drop out of the tab order. */
  keyboardA11y: boolean
  /** id of the visually-hidden keyboard instructions for nodes. */
  nodeDescId: string
  /** Push a message to the canvas live region. */
  announce: (message: string) => void
  onNodePointerDown: (e: PointerEvent, node: FlowNode) => void
  onHandlePointerDown: (
    e: PointerEvent,
    nodeId: string,
    handleType: string,
    handleId: string,
    position: Position,
  ) => void
}): VNodeChild {
  const {
    instance,
    nodeTypes,
    draggingNodeId,
    onNodePointerDown,
    onHandlePointerDown,
    keyboardA11y,
    nodeDescId,
    announce,
  } = props

  // ── Keyboard (per node) ──────────────────────────────────────────────────
  // Enter / Space select; the arrow keys move a draggable node by 10 flow
  // units (Shift: 100). Delete / Escape / undo are NOT handled here — they
  // bubble to the canvas handler, which already owns them. Keys from an
  // editable or interactive descendant are left to that control.
  const ARROW: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  }
  const handleNodeKeyDown = (e: KeyboardEvent, id: string) => {
    if (!keyboardA11y) return
    const target = e.target as HTMLElement | null
    if (target && target.closest('input, textarea, select, button, a, [contenteditable="true"]')) {
      return
    }
    const n = instance.getNode(id)
    if (!n) return
    if (e.key === 'Enter' || e.key === ' ') {
      if (n.selectable === false || instance.config.nodesSelectable === false) return
      e.preventDefault()
      instance.selectNode(id, e.shiftKey)

      return
    }
    const step = ARROW[e.key]
    if (!step) return
    if (n.draggable === false || instance.config.nodesDraggable === false) return
    e.preventDefault()
    const k = e.shiftKey ? 100 : 10
    // One history entry per key PRESS, not per auto-repeat frame.
    if (!e.repeat) instance.pushHistory()
    if (!instance.isNodeSelected(id)) instance.selectNode(id)
    instance.moveSelectedNodes(step[0] * k, step[1] * k)
    const moved = instance.getNode(id)
    if (moved) {
      announce(
        `Moved ${moved.ariaLabel ?? `node ${id}`} to ${Math.round(moved.position.x)}, ${Math.round(moved.position.y)}`,
      )
    }
  }

  // ONE ResizeObserver shared by ALL node wrappers (P8) — it used to be one
  // observer PER node (N observer objects at N nodes, measured 301
  // constructions at 300 nodes incl. the container's). A single observer with
  // an element → measure-fn registry is the platform-intended shape: the
  // browser coalesces all resized targets into one callback batch. Lifecycle:
  // `observe` on node mount, `unobserve` + registry delete on the ref-null
  // unmount call — when the layer unmounts, every node's ref(null) empties the
  // registry and the observer (0 targets) is dropped with this closure.
  let sharedResizeObserver: ResizeObserver | null = null
  // Each entry READS its node's layout and returns a deferred COMMIT (or null
  // when nothing is measurable). The observer callback runs every read first
  // and then every commit inside ONE batch: interleaving read → signal write →
  // read forced a synchronous layout per node (each write re-rendered edge
  // paths before the next `offsetWidth`), and each unbatched write was its own
  // notify pass.
  type Measure = () => (() => void) | null
  const measureCallbacks = new Map<Element, Measure>()
  const measureAll = (measures: Iterable<Measure | undefined>): void => {
    const commits: Array<() => void> = []
    for (const measure of measures) {
      const commit = measure?.()
      if (commit) commits.push(commit)
    }
    if (commits.length === 0) return
    batch(() => {
      for (const commit of commits) commit()
    })
  }
  // Nodes added to a graph on the page are measured at the end of the update, so before
  // `addNode()` returns, or before the event handler or batch ends. Not while each one is
  // mounted: the next row changes the page again, so every node would cost a layout of
  // the whole page. The effect runs once the update has inserted all of them.
  const newNodes: Measure[] = []

  const nodesAdded = signal(0)
  let isOnPage = false

  onMount(() => {
    isOnPage = true
  })
  effect(() => {
    nodesAdded()
    untrack(() => measureAll(newNodes.splice(0)))
  })
  // Dev-only: unknown `nodeTypes` keys already warned for, per <Flow> mount.
  const warnedNodeTypes = new Set<string>()
  const observeNode = (el: Element, measure: Measure): void => {
    if (typeof ResizeObserver === 'function') {
      measureCallbacks.set(el, measure)
      if (!sharedResizeObserver) {
        sharedResizeObserver = new ResizeObserver((entries) => {
          measureAll(entries.map((entry) => measureCallbacks.get(entry.target)))
        })
      }
      sharedResizeObserver.observe(el)
    }
  }
  const unobserveNode = (el: Element): void => {
    measureCallbacks.delete(el)
    sharedResizeObserver?.unobserve(el)
    // The last node leaving (every wrapper's ref(null) on layer unmount) is
    // the observer's end of life — `unobserve` alone leaves a live, empty
    // ResizeObserver behind for as long as this closure is reachable.
    if (measureCallbacks.size === 0 && sharedResizeObserver) {
      sharedResizeObserver.disconnect()
      sharedResizeObserver = null
    }
  }

  // <For> keys nodes by id and runs the children function exactly
  // ONCE per id — never re-mounts existing nodes when the underlying
  // signal updates with a new array (which happens on every position
  // change, every selection toggle, every data mutation).
  //
  // Inside the children function, all per-node state (position,
  // data, class, selection, drag) is read via accessors that follow THIS
  // node (`_nodeById`) from inside their own scope: they re-run only when
  // its object changes, so individual style/class/text thunks patch in
  // place, while the wrapper div and the user's custom NodeComponent
  // both mount exactly once per id and never re-mount across the
  // lifetime of the graph.
  //
  // Before the For-based rewrite, the outer loop did
  // `nodes.map(node => ...)` which re-emitted every wrapper VNode
  // on every nodes signal update — re-mounting all custom node
  // components on every drag tick (60+ remounts/sec per node) and
  // every selection click. The `For` swap fixes both cases.
  return () => (
    <For each={() => visibleNodeList(instance)} by={(n: FlowNode) => n.id}>
      {(initialNode: FlowNode) => {
        const id = initialNode.id

        // Reactive node accessor — reads the LIVE node by id so
        // position/data/class/style updates propagate without
        // re-mounting. The fallback to
        // `initialNode` covers the brief window between an
        // updateNode call that removes the node and the For loop
        // catching up.
        const node = (): FlowNode => {
          // Tells this node's class/style/data thunks ONLY when ITS object
          // changes (by-id.ts). Every write path preserves the identity of
          // untouched nodes, so a single-node drag frame re-runs O(1) thunks.
          return instance._nodeById(id)() ?? initialNode
        }

        // O(1) Set membership per read (P6). The old
        // `selectedNodes().includes(id)` was an O(N) array scan per thunk —
        // every selection change re-ran N thunks × O(N) scans = O(N²).
        const isSelected = (): boolean => instance.isNodeSelected(id)
        const isDragging = (): boolean => draggingNodeId() === id

        const inside = withTypes(nodeTypes, (types) => {
          const NodeComponent = _appComponent((initialNode.type && types[initialNode.type]) || types.default!)
          // A typo'd `type` renders the default node and nothing says so — the
          // same silent-fallback shape as an unknown handle id. Once per type.
          if (
            process.env.NODE_ENV !== 'production' &&
            initialNode.type &&
            !types[initialNode.type] &&
            !warnedNodeTypes.has(initialNode.type)
          ) {
            warnedNodeTypes.add(initialNode.type)
            console.warn(
              `[Pyreon] <Flow>: node "${initialNode.id}" has type "${initialNode.type}" but nodeTypes has no such key (known: ${Object.keys(types)
                .sort()
                .map((k) => `"${k}"`).join(', ')}) — rendering the default node.`,
            )
          }

          return <NodeComponent id={id} data={() => node().data} selected={isSelected} dragging={isDragging} />
        })

        // Measure the rendered node so edge geometry anchors to the REAL size
        // (not the 150×40 fallback). Mirrors the container `ref` idiom: observe
        // on mount, disconnect + clear on unmount (Pyreon calls the ref with
        // `null` when the wrapper is removed). Client-only by construction —
        // happy-dom/SSR report offsetWidth 0, so the guard skips and edge
        // geometry falls back to explicit-or-default (unit tests unaffected).
        let observedEl: Element | null = null
        const measureRef = (el: Element | null): void => {
          if (observedEl) {
            unobserveNode(observedEl)
            observedEl = null
          }
          if (!el) {
            instance._clearNodeMeasurement(id)
            return
          }
          const readMeasure: Measure = () => {
            const wrapper = el as HTMLElement
            // Late RO tick after unmount: skip — a stale measure here would
            // RE-ADD the measurement `_clearNodeMeasurement` just removed
            // (and write into the graph mid-teardown; same class as the
            // container updateSize guard above).
            if (!wrapper.isConnected) return null
            const w = wrapper.offsetWidth
            const h = wrapper.offsetHeight
            if (!(w > 0 && h > 0)) return null
            // Also record every <Handle> dot's CENTER relative to the node's
            // top-left, in unscaled flow units, so edge geometry anchors the
            // arrow exactly at the dot — wherever the consumer's CSS placed it.
            // getBoundingClientRect is scaled by the viewport transform, so
            // divide the deltas by the current zoom (offsetLeft can't be used:
            // it's relative to the nearest positioned ancestor, which a custom
            // node's own `position: relative` root silently changes).
            const zoom = instance.viewport.peek().zoom || 1
            let handles: MeasuredHandle[] | undefined
            const dots = wrapper.querySelectorAll('.pyreon-flow-handle')
            if (dots.length > 0) {
              const nodeRect = wrapper.getBoundingClientRect()
              handles = []
              for (const dot of dots) {
                const r = dot.getBoundingClientRect()
                if (r.width === 0 && r.height === 0) continue
                handles.push({
                  id: dot.getAttribute('data-handleid') ?? 'source',
                  type: (dot.getAttribute('data-handletype') as HandleType) ?? 'source',
                  position:
                    (dot.getAttribute('data-handleposition') as Position) ?? Position.Right,
                  x: (r.left - nodeRect.left + r.width / 2) / zoom,
                  y: (r.top - nodeRect.top + r.height / 2) / zoom,
                })
              }
              if (handles.length === 0) handles = undefined
            }

            return () => instance._setNodeMeasurement(id, w, h, handles)
          }
          if (isOnPage) {
            newNodes.push(readMeasure)
            nodesAdded.update((n) => n + 1)
          }
          observedEl = el
          observeNode(el, readMeasure)
        }

        return (
          <div
            ref={measureRef}
            class={() => {
              const n = node()
              return `pyreon-flow-node ${n.class ?? ''} ${
                isSelected() ? 'selected' : ''
              } ${isDragging() ? 'dragging' : ''} ${n.group ? 'group' : ''}`
            }}
            style={() => {
              const n = node()
              // `pointer-events: auto` re-enables interaction on the node under the
              // `pointer-events: none` viewport (see the viewport div) — without it
              // the node inherits `none` and drag/click/select all stop working.
              const p = n.parentId ? instance._absPositionById(id)() : n.position
              return `position: absolute; pointer-events: auto; transform: translate(${p.x}px, ${p.y}px); z-index: ${
                flowNodeZ(n.zIndex, isSelected(), isDragging(), instance.config.elevateNodesOnSelect !== false)
              }; ${n.style ?? ''}`
            }}
            data-nodeid={id}
            tabIndex={() =>
              keyboardA11y &&
              node().focusable !== false &&
              instance.config.nodesFocusable !== false
                ? 0
                : -1
            }
            role="group"
            aria-roledescription="node"
            aria-label={() => node().ariaLabel}
            aria-describedby={keyboardA11y ? nodeDescId : undefined}
            onKeyDown={(e: KeyboardEvent) => handleNodeKeyDown(e, id)}
            onClick={(e: MouseEvent) => {
              e.stopPropagation()
              // selectable / nodesSelectable gate user click-selection (mirrors
              // the draggable / nodesDraggable guard below); the click event
              // itself still fires regardless.
              const n = node()
              if (n.selectable !== false && instance.config.nodesSelectable !== false) {
                instance.selectNode(id, modifierHeld(e, multiSelectionKey(instance)))
              }
              instance._emit.nodeClick(node())
            }}
            onDblClick={(e: MouseEvent) => {
              e.stopPropagation()
              instance._emit.nodeDoubleClick(node())
            }}
            onContextMenu={(e: MouseEvent) => {
              // Only a node's own menu: a handle, toolbar or form control
              // inside it keeps the browser's behaviour.
              if (instance._emit.nodeContextMenu(node())) {
                e.preventDefault()
                e.stopPropagation()
              }
            }}
            onMouseEnter={() => instance._emit.nodeMouseEnter(node())}
            onMouseLeave={() => instance._emit.nodeMouseLeave(node())}
            onPointerDown={(e: PointerEvent) => {
              const target = e.target as HTMLElement
              // Don't start a node drag when the pointer goes down on an
              // interactive control inside the node (NodeToolbar buttons,
              // form fields, or anything tagged `.nodrag`). Starting a drag
              // here would `setPointerCapture` the container and swallow the
              // control's click — the React Flow `.nodrag` convention.
              if (
                target.closest('.pyreon-flow-node-toolbar') ||
                target.closest('.nodrag') ||
                target.closest('button, input, textarea, select, a')
              ) {
                return
              }
              // Check if clicking a handle
              const handle = target.closest('.pyreon-flow-handle')
              if (handle) {
                // connectable / nodesConnectable gate connection drawing
                // (mirrors the draggable / nodesDraggable guard below).
                const n = node()
                if (n.connectable !== false && instance.config.nodesConnectable !== false) {
                  const hType = handle.getAttribute('data-handletype') ?? 'source'
                  const hId = handle.getAttribute('data-handleid') ?? 'source'
                  const hPos =
                    (handle.getAttribute('data-handleposition') as Position) ?? Position.Right
                  onHandlePointerDown(e, id, hType, hId, hPos)
                }

                return
              }
              // Otherwise start dragging node — read live state
              const n = node()
              if (n.draggable !== false && instance.config.nodesDraggable !== false) {
                onNodePointerDown(e, n)
              }
            }}
          >
            {inside}
          </div>
        )
      }}
    </For>
  )
}

// ─── Flow Component ──────────────────────────────────────────────────────────

/**
 * Props passed to custom edge components registered via
 * `<Flow edgeTypes={...}>`.
 *
 * The `edge` field is a stable reference (the edge id is the keyed
 * identity) — read per-edge config like `edge.pathOptions` / `edge.data`
 * from it. Everything else is a reactive accessor: source/target
 * coordinates and tangent sides re-evaluate when either endpoint node
 * moves (or its measurement lands), and `selected` re-evaluates when the
 * edge selection changes. Read inside reactive scopes (JSX expression
 * thunks, `effect()`, `computed()`) so the edge patches in place — each
 * custom edge component mounts EXACTLY ONCE per id across the lifetime
 * of the graph.
 *
 * Feed the tangent sides to the path builders so a custom edge departs /
 * approaches at the same natural angle the built-ins use:
 *
 * ```tsx
 * function MyEdge(props: EdgeComponentProps) {
 *   return (
 *     <path
 *       d={() =>
 *         getBezierPath({
 *           sourceX: props.sourceX(), sourceY: props.sourceY(),
 *           sourcePosition: props.sourcePosition(),
 *           targetX: props.targetX(), targetY: props.targetY(),
 *           targetPosition: props.targetPosition(),
 *           ...props.edge.pathOptions,
 *         }).path
 *       }
 *       style="fill: none; stroke: var(--pyreon-flow-edge, #999);"
 *     />
 *   )
 * }
 * ```
 */
export type EdgeComponentProps = {
  edge: FlowEdge
  /** Reactive accessor — re-evaluates when source node position changes */
  sourceX: () => number
  /** Reactive accessor — re-evaluates when source node position changes */
  sourceY: () => number
  /** Reactive accessor — re-evaluates when target node position changes */
  targetX: () => number
  /** Reactive accessor — re-evaluates when target node position changes */
  targetY: () => number
  /** Reactive accessor — the side the edge departs from (source tangent) */
  sourcePosition: () => Position
  /** Reactive accessor — the side the edge approaches (target tangent) */
  targetPosition: () => Position
  /** Reactive accessor — re-evaluates when edge selection changes */
  selected: () => boolean
  /** Reactive accessor — the built-in label anchor X (for `<EdgeLabelRenderer>`) */
  labelX: () => number
  /** Reactive accessor — the built-in label anchor Y (for `<EdgeLabelRenderer>`) */
  labelY: () => number
}

type EdgeTypeMap = Record<string, (props: EdgeComponentProps) => VNodeChild>

export interface FlowComponentProps {
  /**
   * The flow instance. Typed as `FlowInstance<any>` rather than a
   * generic on the component itself because Pyreon JSX components
   * cannot be parameterised at the call site (`<Flow<MyData> />` is
   * not valid JSX). Typed consumers create `FlowInstance<MyData>`
   * via `createFlow<MyData>(...)`, then pass it here without
   * needing to cast.
   */
  instance: FlowInstance<any>
  /** Custom node type renderers */
  nodeTypes?: NodeTypeMap
  /** Custom edge type renderers */
  edgeTypes?: EdgeTypeMap
  /** Custom renderer for the in-progress connection line (see `ConnectionLineProps`). */
  connectionLine?: (props: ConnectionLineProps) => VNodeChild
  style?: string
  class?: string
  /**
   * Accessible name for the flow canvas. The container is a focusable
   * (`tabindex=0`), keyboard-interactive region, so a screen reader needs a
   * name to announce on focus — without one it's an unlabeled focus stop.
   * Rendered as `aria-label` on the `role="group"` container; defaults to
   * `"Flow diagram"`.
   */
  ariaLabel?: string
  /**
   * Color scheme — `'light'`, `'dark'`, or `'system'` (follows
   * `prefers-color-scheme`). Absent, the flow takes the app's colour mode
   * (`<PyreonUI mode>` / `<ColorModeProvider mode>` from @pyreon/core) and is
   * light when the app set none. Rendered as `data-color-mode` on the
   * container; `flowStyles` carries the dark values for every
   * `--pyreon-flow-*` variable, and your own overrides still win.
   */
  colorMode?: 'light' | 'dark' | 'system'
  children?: VNodeChild
}

/**
 * The main Flow component — renders the interactive flow diagram.
 *
 * Supports node dragging, connection drawing, custom node types,
 * pan/zoom, and all standard flow interactions.
 *
 * @example
 * ```tsx
 * const flow = createFlow({
 *   nodes: [...],
 *   edges: [...],
 * })
 *
 * <Flow instance={flow} nodeTypes={{ custom: CustomNode }}>
 *   <Background />
 *   <MiniMap />
 *   <Controls />
 * </Flow>
 * ```
 */
export const Flow = /* @__PURE__ */ nativeCompat(function Flow(props: FlowComponentProps): VNodeChild {
  // The app's explicit colour mode, when it set one; see `colorMode`.
  const appMode = useProvidedColorMode()
  const { instance, children, connectionLine } = props

  // Make the instance available to child components (MiniMap / Controls)
  // so `<Flow instance={flow}><MiniMap /></Flow>` works without passing
  // `instance` to every child — an explicit child `instance` prop still wins.
  provide(FlowContext, instance)

  // Overlay layers (client only): HTML edge labels inside the viewport,
  // node toolbars in the container. Created at setup so a portaling child
  // has a target the moment it mounts; attached to the DOM by the refs below.
  const layers: FlowLayers | null = isClient
    ? { edgeLabels: document.createElement('div'), toolbars: document.createElement('div') }
    : null
  if (layers) {
    layers.edgeLabels.className = 'pyreon-flow-edge-labels'
    layers.edgeLabels.style.cssText =
      'position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: none; z-index: 4;'
    layers.toolbars.className = 'pyreon-flow-toolbars'
    layers.toolbars.style.cssText =
      'position: absolute; inset: 0; pointer-events: none; z-index: 20; overflow: visible;'
  }
  provide(FlowLayersContext, layers)

  const nodeTypes = typesOf<NodeTypeMap>(() => ({
    default: DefaultNode,
    input: DefaultNode,
    output: DefaultNode,
    ...props.nodeTypes,
  }))
  const edgeTypes = typesOf(() => props.edgeTypes)

  // ── Drag state ─────────────────────────────────────────────────────────

  const dragState = signal<DragState>({ ...emptyDrag })
  const connectionState = signal<ConnectionState>({ ...emptyConnection })
  const selectionBox = signal<SelectionBoxState>({ ...emptySelectionBox })
  const helperLines = signal<{ x: number | null; y: number | null }>({
    x: null,
    y: null,
  })

  const draggingNodeId = () => (dragState().active ? dragState().nodeId : '')

  // Per-drag snap session (P5): candidate guide lines precomputed ONCE at
  // pointerdown (instance._createSnapSession) instead of getSnapLines'
  // O(N)-scan-with-N-allocations on EVERY pointermove. Null while no drag is
  // active or when object snapping is off; the move handler falls back to
  // getSnapLines if the session couldn't be created (drag node missing —
  // defensive, unreachable from a real pointerdown).
  let snapSession: SnapSession | null = null

  // Container-rect cache for pointer gestures (P8): the rubber-band and
  // connection-draw move handlers converted screen → flow coordinates with a
  // fresh `getBoundingClientRect()` per pointermove (a forced-layout read).
  // The rect is captured once at gesture start, dropped at pointerup, and
  // invalidated when the container ResizeObserver reports a size change (the
  // only container-geometry tracking the component has). A mid-gesture page
  // SCROLL is not tracked — but the canvas wheel handler preventDefaults and a
  // pointer-captured gesture doesn't scroll the page, and the cache lives only
  // for the duration of one gesture.
  let gestureRect: DOMRect | null = null

  // The pointer that owns the in-flight gesture (node drag, connection draw,
  // reconnect, rubber band, pan), or null. Every gesture START claims it and
  // every move / up from a DIFFERENT pointer is ignored: without it a second
  // finger (touch) started a pan mid-drag and its moves drove the drag too.
  // `pointercancel` / `lostpointercapture` for the owner END the gesture —
  // the OS interrupting a touch (a system gesture, an incoming call) never
  // delivers the pointerup, so the drag used to stay live and the next
  // unrelated move dragged the node.
  let activePointerId: number | null = null
  /** A new gesture may start only when no other pointer owns one. */
  const claimPointer = (e: PointerEvent): boolean => {
    if (activePointerId !== null && activePointerId !== e.pointerId) return false
    activePointerId = e.pointerId
    return true
  }
  /** Events from a non-owning pointer are ignored while a gesture is live. */
  const ownsPointer = (e: PointerEvent): boolean =>
    activePointerId === null || e.pointerId === undefined || e.pointerId === activePointerId

  // ── Node dragging ──────────────────────────────────────────────────────

  const handleNodePointerDown = (e: PointerEvent, node: FlowNode) => {
    e.stopPropagation()
    if (!claimPointer(e)) return

    // Capture starting positions of all selected nodes (for multi-drag)
    const selected = instance.selectedNodes()
    const startPositions = new Map<string, { x: number; y: number }>()

    // Always include the dragged node
    startPositions.set(node.id, { ...node.position })

    // Include other selected nodes if this node is part of selection
    if (selected.includes(node.id)) {
      for (const nid of selected) {
        if (nid === node.id) continue
        const n = instance.getNode(nid)
        if (n) startPositions.set(nid, { ...n.position })
      }
    }
    // A child whose ancestor is also dragged moves WITH it (its position is
    // relative), so writing it too would move it twice.
    for (const nid of [...startPositions.keys()]) {
      let pid = instance.getNode(nid)?.parentId
      const seen = new Set<string>()
      while (pid && !seen.has(pid)) {
        if (startPositions.has(pid)) {
          startPositions.delete(nid)
          break
        }
        seen.add(pid)
        pid = instance.getNode(pid)?.parentId
      }
    }

    // Save undo state before drag
    instance.pushHistory()

    // Precompute snap candidates for this drag (all dragged nodes excluded —
    // a co-dragged node moves rigidly with the pointer, so it is not a
    // meaningful snap target; see flow.ts createSnapSession).
    snapSession =
      instance.config.snapToObjects !== false
        ? instance._createSnapSession(node.id, new Set(startPositions.keys()))
        : null

    dragState.set({
      active: true,
      nodeId: node.id,
      startX: e.clientX,
      startY: e.clientY,
      startPositions,
    })

    instance.selectNode(node.id, modifierHeld(e, multiSelectionKey(instance)))

    instance._emit.nodeDragStart(node)

    const container = (e.currentTarget as HTMLElement).closest('.pyreon-flow') as HTMLElement
    if (container) container.setPointerCapture(e.pointerId)
  }

  // ── Connection drawing ─────────────────────────────────────────────────

  const handleHandlePointerDown = (
    e: PointerEvent,
    nodeId: string,
    handleType: string,
    handleId: string,
    position: Position,
  ) => {
    e.stopPropagation()
    e.preventDefault()
    if (!claimPointer(e)) return

    const node = instance.getNode(nodeId)
    if (!node) {
      activePointerId = null
      return
    }

    // Start the live connection line at the MEASURED dot center when the
    // measurement pass has one for this handle — pixel-exact with where the
    // user actually grabbed — else the declared side's midpoint.
    const m = instance.measurements.peek().get(nodeId)
    const dims = getEffectiveDimensions(node, m)
    const startType: HandleType = handleType === 'target' ? 'target' : 'source'
    const anchor = resolveHandleAnchor(node, handleId, startType, dims, m)
    const handlePos =
      anchor ?? getHandlePosition(position, node.position.x, node.position.y, dims.width, dims.height)

    connectionState.set({
      active: true,
      sourceNodeId: nodeId,
      sourceHandleId: handleId,
      sourceHandleType: startType,
      sourcePosition: position,
      sourceX: handlePos.x,
      sourceY: handlePos.y,
      currentX: handlePos.x,
      currentY: handlePos.y,
    })
    instance._emit.connectStart({ nodeId, handleId })

    const container = (e.target as HTMLElement).closest('.pyreon-flow') as HTMLElement
    if (container) {
      container.setPointerCapture(e.pointerId)
      gestureRect = container.getBoundingClientRect()
    }
  }

  // ── Zoom ───────────────────────────────────────────────────────────────

  /** Zoom by `factor` around a client point (wheel / double-click anchor). */
  const zoomAround = (container: HTMLElement, clientX: number, clientY: number, factor: number) => {
    const vp = instance.viewport.peek()
    const newZoom = Math.min(
      Math.max(vp.zoom * factor, instance.config.minZoom ?? 0.1),
      instance.config.maxZoom ?? 4,
    )
    const rect = container.getBoundingClientRect()
    const mouseX = clientX - rect.left
    const mouseY = clientY - rect.top
    const scale = newZoom / vp.zoom
    instance.viewport.set({
      x: mouseX - (mouseX - vp.x) * scale,
      y: mouseY - (mouseY - vp.y) * scale,
      zoom: newZoom,
    })
  }

  const handleWheel = (e: WheelEvent) => {
    const cfg = instance.config
    const zoomKeyHeld =
      modifierHeld(e, cfg.zoomActivationKey === undefined ? 'ctrl' : cfg.zoomActivationKey) ||
      // Cmd on macOS is the same gesture as Ctrl elsewhere.
      (cfg.zoomActivationKey === undefined && e.metaKey)
    if (cfg.panOnScroll && !zoomKeyHeld) {
      if (cfg.pannable === false) return
      if (cfg.preventScrolling !== false) e.preventDefault()
      const speed = cfg.panOnScrollSpeed ?? 0.5
      // Shift+wheel on a mouse reports a vertical delta the user means horizontally.
      const dx = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX
      const dy = e.shiftKey && e.deltaX === 0 ? 0 : e.deltaY
      const vp = instance.viewport.peek()
      instance.viewport.set({ ...vp, x: vp.x - dx * speed, y: vp.y - dy * speed })

      return
    }
    if (cfg.zoomable === false || cfg.zoomOnScroll === false) return
    if (cfg.preventScrolling !== false) e.preventDefault()
    zoomAround(e.currentTarget as HTMLElement, e.clientX, e.clientY, 1 + -e.deltaY * 0.001)
  }

  const handleDoubleClick = (e: MouseEvent) => {
    if (!instance.config.zoomOnDoubleClick || instance.config.zoomable === false) return
    const target = e.target as HTMLElement
    if (
      target.closest(
        '.pyreon-flow-node, .pyreon-flow-edges, .pyreon-flow-controls, .pyreon-flow-minimap, .pyreon-flow-panel',
      )
    ) {
      return
    }
    zoomAround(e.currentTarget as HTMLElement, e.clientX, e.clientY, 1.2)
  }

  // ── Edge reconnection ──────────────────────────────────────────────────

  /**
   * Drag an existing edge's endpoint: the OTHER end stays fixed (stored in
   * the connection state's `source*` fields so the live line draws from it)
   * and the pointerup drop resolves the moved end via `reconnectEdge`.
   */
  const handleReconnectStart = (
    e: PointerEvent,
    edge: FlowEdge,
    end: 'source' | 'target',
    g: EdgeGeometry,
  ) => {
    e.stopPropagation()
    e.preventDefault()
    if (!edge.id || !claimPointer(e)) return
    const fixedIsSource = end === 'target'
    connectionState.set({
      active: true,
      sourceNodeId: fixedIsSource ? edge.source : edge.target,
      sourceHandleId: (fixedIsSource ? edge.sourceHandle : edge.targetHandle) ?? (fixedIsSource ? 'source' : 'target'),
      sourceHandleType: fixedIsSource ? 'source' : 'target',
      sourcePosition: fixedIsSource ? g.sourcePosition : g.targetPosition,
      sourceX: fixedIsSource ? g.sourceX : g.targetX,
      sourceY: fixedIsSource ? g.sourceY : g.targetY,
      currentX: fixedIsSource ? g.targetX : g.sourceX,
      currentY: fixedIsSource ? g.targetY : g.sourceY,
      reconnect: { edgeId: edge.id, end },
    })
    const container = (e.target as Element).closest('.pyreon-flow') as HTMLElement | null
    if (container) container.setPointerCapture(e.pointerId)
  }

  // ── Pan ────────────────────────────────────────────────────────────────

  let isPanning = false
  let panStartX = 0
  let panStartY = 0
  let panStartVpX = 0
  let panStartVpY = 0

  const handlePointerDown = (e: PointerEvent) => {
    const target = e.target as HTMLElement
    if (target.closest('.pyreon-flow-node')) return
    if (target.closest('.pyreon-flow-handle')) return
    // Bail when the pointer goes down on the flow's own UI chrome (Controls /
    // MiniMap / Panel) or any interactive control. Otherwise the pan starts and
    // `setPointerCapture`s the container, so the pointerup never reaches the
    // button → the `click` never fires. This is exactly why the zoom / fit-view
    // buttons "did nothing": their click was swallowed by the pan capture. Same
    // class as the node-toolbar `.nodrag` bail in the node `onPointerDown`.
    if (
      target.closest(
        '.pyreon-flow-controls, .pyreon-flow-minimap, .pyreon-flow-panel, .pyreon-flow-node-toolbar, .nopan, .nodrag, button, input, textarea, select, a',
      )
    ) {
      return
    }

    // Which gesture does this button start? The selection key wins; then
    // `selectionOnDrag` turns a plain drag into a box (buttons listed in a
    // `panOnDrag` array still pan — the figma-like `[1, 2]` preset); then a
    // pan, if this button is allowed to.
    // A second finger while another pointer owns a gesture: never start a
    // competing pan / band. A live PAN yields to it (a two-finger pinch takes
    // over the viewport through the touch handlers) instead of fighting it.
    if (activePointerId !== null && activePointerId !== e.pointerId) {
      if (isPanning && e.pointerType === 'touch') isPanning = false
      return
    }

    const cfg = instance.config
    const panOnDrag = cfg.panOnDrag ?? true
    const buttonPans =
      cfg.pannable !== false &&
      (panOnDrag === true || (Array.isArray(panOnDrag) && panOnDrag.includes(e.button)))
    const selectionKeyHeld = modifierHeld(e, cfg.selectionKey === undefined ? 'shift' : cfg.selectionKey)
    const startsSelection =
      cfg.multiSelect !== false &&
      (selectionKeyHeld || (cfg.selectionOnDrag === true && !(Array.isArray(panOnDrag) && buttonPans)))
    if (startsSelection) {
      const container = e.currentTarget as HTMLElement
      const rect = container.getBoundingClientRect()
      gestureRect = rect
      const vp = instance.viewport.peek()
      const flowX = (e.clientX - rect.left - vp.x) / vp.zoom
      const flowY = (e.clientY - rect.top - vp.y) / vp.zoom

      selectionBox.set({
        active: true,
        startX: flowX,
        startY: flowY,
        currentX: flowX,
        currentY: flowY,
      })
      activePointerId = e.pointerId
      container.setPointerCapture(e.pointerId)

      return
    }
    if (!buttonPans) return

    activePointerId = e.pointerId
    isPanning = true
    panStartX = e.clientX
    panStartY = e.clientY
    const vp = instance.viewport.peek()
    panStartVpX = vp.x
    panStartVpY = vp.y
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)

    instance.clearSelection()
  }

  // ── Unified pointer move/up ────────────────────────────────────────────

  // ── Auto-pan ───────────────────────────────────────────────────────────
  // While a node or a connection is dragged near the container edge, a frame
  // loop pans the viewport and replays the last pointer position, so the
  // dragged node (or the connection line's end) stays under the pointer even
  // when the pointer itself holds still. A node drag's ORIGIN moves by the
  // pan, which is what keeps the node glued to the pointer.
  let autoPanFrame = 0
  let autoPanEl: HTMLElement | null = null
  let lastPointer: { clientX: number; clientY: number } | null = null
  const autoPanActive = () =>
    (dragState.peek().active && instance.config.autoPanOnNodeDrag !== false) ||
    (connectionState.peek().active && instance.config.autoPanOnConnect !== false)
  const autoPanTick = () => {
    autoPanFrame = 0
    const el = autoPanEl
    const p = lastPointer
    if (!el || !p || !autoPanActive()) return
    const rect = el.getBoundingClientRect()
    const v = autoPanVelocity(p.clientX - rect.left, p.clientY - rect.top, rect.width, rect.height, instance.config.autoPanSpeed ?? 15)
    if (v.x === 0 && v.y === 0) return
    const vp = instance.viewport.peek()
    instance.setViewport({ x: vp.x + v.x, y: vp.y + v.y, zoom: vp.zoom })
    const drag = dragState.peek()
    if (drag.active) dragState.set({ ...drag, startX: drag.startX + v.x, startY: drag.startY + v.y })
    handlePointerMove({
      clientX: p.clientX,
      clientY: p.clientY,
      currentTarget: el,
      pointerId: activePointerId ?? undefined,
    } as unknown as PointerEvent)
  }
  const stopAutoPan = () => {
    if (autoPanFrame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(autoPanFrame)
    autoPanFrame = 0
    lastPointer = null
  }
  onUnmount(stopAutoPan)

  const handlePointerMove = (e: PointerEvent) => {
    if (!ownsPointer(e)) return
    const drag = dragState.peek()
    const conn = connectionState.peek()
    const sel = selectionBox.peek()

    if (autoPanActive() && typeof requestAnimationFrame === 'function') {
      lastPointer = { clientX: e.clientX, clientY: e.clientY }
      autoPanEl = (e.currentTarget as HTMLElement | null) ?? autoPanEl
      if (!autoPanFrame) autoPanFrame = requestAnimationFrame(autoPanTick)
    }

    if (sel.active) {
      const container = e.currentTarget as HTMLElement
      const rect = (gestureRect ??= container.getBoundingClientRect())
      const vp = instance.viewport.peek()
      const flowX = (e.clientX - rect.left - vp.x) / vp.zoom
      const flowY = (e.clientY - rect.top - vp.y) / vp.zoom
      selectionBox.set({ ...sel, currentX: flowX, currentY: flowY })

      return
    }

    if (drag.active) {
      // Node dragging with snap guides
      const vp = instance.viewport.peek()
      const dx = (e.clientX - drag.startX) / vp.zoom
      const dy = (e.clientY - drag.startY) / vp.zoom

      const primaryStart = drag.startPositions.get(drag.nodeId)
      if (!primaryStart) return

      const rawPos = { x: primaryStart.x + dx, y: primaryStart.y + dy }

      // Object-snapping (align to other nodes' edges/centers + helper guides)
      // is an O(N) scan over every node, run on EVERY drag frame — the
      // dominant per-frame cost on large graphs. Opt out via
      // `config.snapToObjects: false`: skip the scan entirely and drag to the
      // raw position with no guide lines.
      let actualDx = dx
      let actualDy = dy
      let snap: { x: number | null; y: number | null } | null = null
      if (instance.config.snapToObjects !== false) {
        // Session path (P5): precomputed candidates, zero per-node work.
        // getSnapLines fallback covers the defensive session-null case only.
        const result = snapSession
          ? snapSession.move(rawPos)
          : instance.getSnapLines(drag.nodeId, rawPos)
        snap = result
        actualDx = result.snappedPosition.x - primaryStart.x
        actualDy = result.snappedPosition.y - primaryStart.y
      }

      // ONE reactive drain per frame (P8): helper lines + node positions used
      // to be two unbatched writes = two flushes, and the helper-line write
      // fired even when the guide values hadn't changed (a fresh object per
      // frame always notifies). The guide write is value-gated — while
      // snapped to the same guide, consecutive frames write nothing.
      batch(() => {
        if (snap) {
          const prev = helperLines.peek()
          if (prev.x !== snap.x || prev.y !== snap.y) {
            helperLines.set({ x: snap.x, y: snap.y })
          }
        }
        // Update all dragged nodes from their starting positions, honouring a
        // per-node `extent` ('parent' box / own box) and growing an
        // `expandParent` parent that the child was dragged past.
        const measured = instance.measurements.peek()
        instance.nodes.update((nds) => {
          const byId = new Map(nds.map((n) => [n.id, n]))
          const grow = new Map<string, { w: number; h: number }>()
          const next = nds.map((n) => {
            const start = drag.startPositions.get(n.id)
            if (!start) return n
            let pos = { x: start.x + actualDx, y: start.y + actualDy }
            const parent = n.parentId ? byId.get(n.parentId) : undefined
            const own = getEffectiveDimensions(n, measured.get(n.id))
            if (n.extent === 'parent' && parent) {
              const pd = getEffectiveDimensions(parent, measured.get(parent.id))
              pos = {
                x: Math.min(Math.max(pos.x, 0), Math.max(0, pd.width - own.width)),
                y: Math.min(Math.max(pos.y, 0), Math.max(0, pd.height - own.height)),
              }
            } else if (Array.isArray(n.extent)) {
              const [[minX, minY], [maxX, maxY]] = n.extent
              pos = {
                x: Math.min(Math.max(pos.x, minX), Math.max(minX, maxX - own.width)),
                y: Math.min(Math.max(pos.y, minY), Math.max(minY, maxY - own.height)),
              }
            }
            if (n.expandParent && parent) {
              pos = { x: Math.max(0, pos.x), y: Math.max(0, pos.y) }
              const pd = getEffectiveDimensions(parent, measured.get(parent.id))
              const g = grow.get(parent.id) ?? { w: pd.width, h: pd.height }
              g.w = Math.max(g.w, pos.x + own.width)
              g.h = Math.max(g.h, pos.y + own.height)
              grow.set(parent.id, g)
            }

            return { ...n, position: pos }
          })
          if (grow.size === 0) return next

          return next.map((n) => {
            const g = grow.get(n.id)
            if (!g) return n
            const pd = getEffectiveDimensions(n, measured.get(n.id))
            if (g.w === pd.width && g.h === pd.height) return n

            return { ...n, width: g.w, height: g.h }
          })
        })
      })
      // Per-frame drag listener (React Flow `onNodeDrag`) — the primary node's
      // LIVE state, after the batched write above landed.
      const dragged = instance.getNode(drag.nodeId)
      if (dragged) instance._emit.nodeDrag(dragged)

      return
    }

    if (conn.active) {
      // Connection drawing — convert screen to flow coordinates
      const container = e.currentTarget as HTMLElement
      const rect = (gestureRect ??= container.getBoundingClientRect())
      const vp = instance.viewport.peek()
      const flowX = (e.clientX - rect.left - vp.x) / vp.zoom
      const flowY = (e.clientY - rect.top - vp.y) / vp.zoom

      connectionState.set({
        ...conn,
        currentX: flowX,
        currentY: flowY,
      })

      return
    }

    if (isPanning) {
      const dx = e.clientX - panStartX
      const dy = e.clientY - panStartY
      instance.viewport.set({
        ...instance.viewport.peek(),
        x: panStartVpX + dx,
        y: panStartVpY + dy,
      })
    }
  }

  const handlePointerUp = (e: PointerEvent) => {
    if (!ownsPointer(e)) return
    activePointerId = null
    stopAutoPan()
    const drag = dragState.peek()
    const conn = connectionState.peek()
    const sel = selectionBox.peek()

    // One pointerup is ONE state transition, so it gets one notify cycle. The
    // three branches below are sequential (a drag can end while a connection is
    // in flight), and the rubber-band branch is the expensive one: it calls
    // `clearSelection()` plus `selectNode()` once PER hit node, so an unbatched
    // band over 100 nodes fired 100+ cycles and re-rendered the canvas each
    // time. The early `return` inside the branch exits the callback normally —
    // `batch` still commits.
    batch(() => {
      if (sel.active) {
        // Select all nodes within the selection rectangle
        const minX = Math.min(sel.startX, sel.currentX)
        const minY = Math.min(sel.startY, sel.currentY)
        const maxX = Math.max(sel.startX, sel.currentX)
        const maxY = Math.max(sel.startY, sel.currentY)

        const measured = instance.measurements.peek()
        const hitIds: string[] = []
        for (const node of instance.nodes.peek()) {
          // Effective box — a rubber-band selection must hit-test the node's
          // REAL rendered rect, not the 150×40 phantom.
          const { width: w, height: h } = getEffectiveDimensions(node, measured.get(node.id))
          const abs = node.parentId ? instance.getAbsolutePosition(node.id) : node.position
          const nx = abs.x
          const ny = abs.y
          // 'partial' (default): any overlap; 'full': the box contains the node.
          const hit =
            instance.config.selectionMode === 'full'
              ? nx >= minX && nx + w <= maxX && ny >= minY && ny + h <= maxY
              : nx + w > minX && nx < maxX && ny + h > minY && ny < maxY
          if (hit) hitIds.push(node.id)
        }
        // ONE Set write for the whole band (P6) — the old shape was
        // `clearSelection()` + an additive `selectNode` per hit, each copying
        // the growing Set: O(K²) for a K-node band. `selectNodes` replaces
        // the node selection and clears the edge selection — the same net
        // state.
        instance.selectNodes(hitIds)

        selectionBox.set({ ...emptySelectionBox })

        return
      }

      if (drag.active) {
        const node = instance.getNode(drag.nodeId)
        if (node) instance._emit.nodeDragEnd(node)
        dragState.set({ ...emptyDrag })
        snapSession = null
        const lines = helperLines.peek()
        if (lines.x !== null || lines.y !== null) {
          helperLines.set({ x: null, y: null })
        }
      }

      if (conn.active) {
        // Connection draw set pointer capture on the .pyreon-flow container, so
        // `e.target` is the CAPTURING container — NOT the element under the
        // cursor. Hit-test the real drop target by cursor position instead.
        const dropEl = isClient ? document.elementFromPoint(e.clientX, e.clientY) : null
        const handle = dropEl?.closest('.pyreon-flow-handle') ?? null
        // connectionMode: 'strict' (default) accepts only the OPPOSITE handle
        // type — for a reconnect, the moved end's own type — and 'loose'
        // accepts any handle.
        const loose = instance.config.connectionMode === 'loose'
        const want: HandleType | 'any' = loose
          ? 'any'
          : conn.reconnect
            ? conn.reconnect.end
            : conn.sourceHandleType === 'source' ? 'target' : 'source'
        let targetNodeId = ''
        let targetHandleId = 'target'
        if (handle) {
          const type: HandleType = handle.getAttribute('data-handletype') === 'source' ? 'source' : 'target'
          if (want === 'any' || type === want) {
            targetNodeId = handle.closest('.pyreon-flow-node')?.getAttribute('data-nodeid') ?? ''
            targetHandleId = handle.getAttribute('data-handleid') ?? type
          }
        } else if ((instance.config.connectionRadius ?? 0) > 0) {
          // No handle under the pointer: snap to the nearest acceptable handle
          // within `connectionRadius` (screen px → flow units at this zoom).
          const nearest = nearestHandle(
            instance,
            instance.screenToFlowPosition({ x: e.clientX, y: e.clientY }),
            (instance.config.connectionRadius ?? 0) / instance.viewport.peek().zoom,
            conn.sourceNodeId,
            want,
          )
          if (nearest) {
            targetNodeId = nearest.nodeId
            targetHandleId = nearest.handleId
          }
        }

        let made: Connection | null = null
        if (targetNodeId && targetNodeId !== conn.sourceNodeId) {
          if (conn.reconnect) {
            // Endpoint drag: the fixed end is in `source*`, the dropped
            // handle becomes the moved end. Dropped nowhere (no handle) the
            // edge is left as it was.
            const edge = instance.getEdge(conn.reconnect.edgeId)
            if (edge) {
              const next: Connection =
                conn.reconnect.end === 'target'
                  ? { source: edge.source, target: targetNodeId, targetHandle: targetHandleId }
                  : { source: targetNodeId, target: edge.target, sourceHandle: targetHandleId }
              if (edge.sourceHandle != null && conn.reconnect.end === 'target') next.sourceHandle = edge.sourceHandle
              if (edge.targetHandle != null && conn.reconnect.end === 'source') next.targetHandle = edge.targetHandle
              if (instance.isValidConnection(next)) {
                instance.reconnectEdge(
                  conn.reconnect.edgeId,
                  conn.reconnect.end === 'target'
                    ? { target: targetNodeId, targetHandle: targetHandleId }
                    : { source: targetNodeId, sourceHandle: targetHandleId },
                )
                made = next
              }
            }
          } else {
            // A strict drag started from a TARGET handle still yields a
            // source -> target edge: the dropped node is the source.
            const flip = !loose && conn.sourceHandleType === 'target'
            const connection: Connection = flip
              ? { source: targetNodeId, target: conn.sourceNodeId, sourceHandle: targetHandleId, targetHandle: conn.sourceHandleId }
              : { source: conn.sourceNodeId, target: targetNodeId, sourceHandle: conn.sourceHandleId, targetHandle: targetHandleId }

            if (instance.isValidConnection(connection)) {
              instance.addEdge({
                source: connection.source,
                target: connection.target,
                ...(connection.sourceHandle != null ? { sourceHandle: connection.sourceHandle } : {}),
                ...(connection.targetHandle != null ? { targetHandle: connection.targetHandle } : {}),
              })
              made = connection
              // The user-gesture event — programmatic addEdge does not fire it.
              instance._emit.connect(connection)
            }
          }
        }

        connectionState.set({ ...emptyConnection })
        instance._emit.connectEnd(made)
      }

      isPanning = false
      gestureRect = null
    })
  }

  /**
   * The owning pointer was interrupted (`pointercancel`) or lost its capture
   * without a pointerup (`lostpointercapture`) — end the gesture WITHOUT
   * committing it: a drag stops where it is (drag-end fires), a connection
   * draw is abandoned (`connectEnd(null)`, no edge), a rubber band selects
   * nothing, a pan stops. After a normal pointerup `activePointerId` is
   * already null, so the trailing `lostpointercapture` is a no-op.
   */
  const handlePointerCancel = (e: PointerEvent) => {
    if (activePointerId === null || e.pointerId !== activePointerId) return
    activePointerId = null
    stopAutoPan()
    const drag = dragState.peek()
    const conn = connectionState.peek()
    batch(() => {
      if (selectionBox.peek().active) selectionBox.set({ ...emptySelectionBox })
      if (drag.active) {
        const node = instance.getNode(drag.nodeId)
        if (node) instance._emit.nodeDragEnd(node)
        dragState.set({ ...emptyDrag })
        snapSession = null
        const lines = helperLines.peek()
        if (lines.x !== null || lines.y !== null) helperLines.set({ x: null, y: null })
      }
      if (conn.active) {
        connectionState.set({ ...emptyConnection })
        instance._emit.connectEnd(null)
      }
      isPanning = false
      gestureRect = null
    })
  }

  // ── Keyboard ───────────────────────────────────────────────────────────

  const handleKeyDown = (e: KeyboardEvent) => {
    // Never hijack shortcuts while the user is typing in an editable element
    // inside a node (input/textarea/select/contenteditable) — let the browser's
    // native text editing handle Delete/Cmd-A/C/V/Z. Previously only the Delete
    // branch guarded INPUT/TEXTAREA, so Cmd-A selected all NODES (not the text),
    // Cmd-Z undid the FLOW, etc. while editing a node field.
    const target = e.target as HTMLElement | null
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return
    }

    const deleteKeys =
      instance.config.deleteKeys === undefined ? DEFAULT_DELETE_KEYS : (instance.config.deleteKeys ?? [])
    if (deleteKeys.includes(e.key)) {
      instance.pushHistory()
      instance.deleteSelected()
    }
    if (e.key === 'Escape') {
      instance.clearSelection()
      connectionState.set({ ...emptyConnection })
    }
    // Letter shortcuts compare CASE-INSENSITIVELY: with Shift held (or Caps
    // Lock on) Windows / Linux report `e.key === 'Z'`, so the old `=== 'z'`
    // redo check never matched Ctrl+Shift+Z there.
    const mod = e.metaKey || e.ctrlKey
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
    if (k === 'a' && mod) {
      e.preventDefault()
      instance.selectAll()
    }
    if (k === 'c' && mod) {
      instance.copySelected()
    }
    if (k === 'v' && mod) {
      instance.paste()
    }
    if (k === 'z' && mod && !e.shiftKey) {
      e.preventDefault()
      instance.undo()
    }
    // Redo: Cmd/Ctrl+Shift+Z everywhere, plus the Windows-convention Ctrl+Y.
    if ((k === 'z' && mod && e.shiftKey) || (k === 'y' && e.ctrlKey && !e.shiftKey)) {
      e.preventDefault()
      instance.redo()
    }
  }

  // ── Touch support (pinch zoom) ──────────────────────────────────────────

  let lastTouchDist = 0
  let lastTouchCenter = { x: 0, y: 0 }

  const handleTouchStart = (e: TouchEvent) => {
    if (e.touches.length === 2) {
      e.preventDefault()
      const t1 = e.touches[0]!
      const t2 = e.touches[1]!
      lastTouchDist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY)
      lastTouchCenter = {
        x: (t1.clientX + t2.clientX) / 2,
        y: (t1.clientY + t2.clientY) / 2,
      }
    }
  }

  const handleTouchMove = (e: TouchEvent) => {
    if (
      e.touches.length === 2 &&
      instance.config.zoomable !== false &&
      instance.config.zoomOnPinch !== false
    ) {
      e.preventDefault()
      const t1 = e.touches[0]!
      const t2 = e.touches[1]!
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY)
      const center = {
        x: (t1.clientX + t2.clientX) / 2,
        y: (t1.clientY + t2.clientY) / 2,
      }

      const vp = instance.viewport.peek()
      const scaleFactor = dist / lastTouchDist
      const newZoom = Math.min(
        Math.max(vp.zoom * scaleFactor, instance.config.minZoom ?? 0.1),
        instance.config.maxZoom ?? 4,
      )

      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
      const mouseX = center.x - rect.left
      const mouseY = center.y - rect.top
      const scale = newZoom / vp.zoom

      // Pan with touch center movement
      const panDx = center.x - lastTouchCenter.x
      const panDy = center.y - lastTouchCenter.y

      instance.viewport.set({
        x: mouseX - (mouseX - vp.x) * scale + panDx,
        y: mouseY - (mouseY - vp.y) * scale + panDy,
        zoom: newZoom,
      })

      lastTouchDist = dist
      lastTouchCenter = center
    }
  }

  // ── Container size tracking ─────────────────────────────────────────────

  let resizeObserver: ResizeObserver | null = null
  // `fitView: true` runs at createFlow time against the 800×600 default
  // container size (the ResizeObserver hasn't measured the real element yet),
  // so in a smaller / shorter container the nodes are positioned off-screen.
  // Re-run fitView ONCE on the first REAL measurement so it fits the actual
  // viewport. Gated on `_fitViewConfigured` so we never override the viewport
  // of a flow the consumer didn't ask to auto-fit.
  let didInitialFit = false

  const containerRef = (el: Element | null) => {
    if (resizeObserver) {
      resizeObserver.disconnect()
      resizeObserver = null
    }
    instance._setContainer(el as HTMLElement | null)
    if (!el) {
      layers?.toolbars.remove()
      return
    }
    if (layers) el.appendChild(layers.toolbars)
    if (process.env.NODE_ENV !== 'production') checkFlowStylesLoaded(el)
    // `lostpointercapture` has no JSX event prop in @pyreon/core's DOM types;
    // the IDL handler property is the listener-free equivalent (replaced, not
    // accumulated, on a re-ref; dies with the element).
    ;(el as HTMLElement).onlostpointercapture = handlePointerCancel

    const updateSize = () => {
      // A ResizeObserver batch queued before `disconnect()` can still deliver
      // one late tick after unmount (CI-observed: the tick's containerSize.set
      // re-entered the reactive graph MID-TEARDOWN and crashed an overlay's
      // render effect). A detached container has no meaningful size — skip.
      if (!el.isConnected) return
      const rect = el.getBoundingClientRect()
      gestureRect = null
      instance.containerSize.set({
        width: rect.width,
        height: rect.height,
      })
      if (
        !didInitialFit &&
        rect.width > 0 &&
        rect.height > 0 &&
        instance._fitViewConfigured
      ) {
        didInitialFit = true
        instance.fitView()
      }
    }

    updateSize()
    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(updateSize)
      resizeObserver.observe(el)
    }
  }

  // No inline `outline: none` — that hid KEYBOARD focus too (WCAG 2.4.7).
  // Every UA stylesheet draws its ring under `:focus-visible` only, so a
  // pointer click leaves the canvas ring-free while Tab shows it; `flowStyles`
  // themes the ring with `--pyreon-flow-accent`.
  const containerStyle = `position: relative; width: 100%; height: 100%; overflow: hidden; touch-action: none; ${props.style ?? ''}`

  // ── Accessibility ────────────────────────────────────────────────────────
  const keyboardA11y = instance.config.disableKeyboardA11y !== true
  const a11yId = createUniqueId()
  const nodeDescId = `${a11yId}-node-desc`
  const edgeDescId = `${a11yId}-edge-desc`

  // Live region text. An identical message is dropped: `selectNode` writes
  // two selection signals un-batched, so the effect below runs twice per
  // call with the same result, and a repeated announcement is noise for the
  // screen-reader user anyway.
  const liveText = signal('')

  const announce = (message: string) => {
    if (message === liveText.peek()) return
    liveText.set(message)
  }
  // A keyboard move both selects (maybe) and moves. Delegated handlers run
  // inside a batch, so the selection effect below drains AFTER the handler's
  // own announcement and would overwrite "Moved …" with "1 node selected" —
  // the move message is parked here and the effect re-issues it instead.
  let pendingMove: string | null = null
  const announceMove = (message: string) => {
    pendingMove = message
    announce(message)
  }
  // Selection changes are announced whichever input caused them; the mount
  // run is skipped so an initial selection does not fire on page load.
  let selectionSeen = false
  effect(() => {
    const nodeCount = instance.selectedNodes().length
    const edgeCount = instance.selectedEdges().length
    if (!selectionSeen) {
      selectionSeen = true
      return
    }
    if (pendingMove !== null) {
      const message = pendingMove
      pendingMove = null
      announce(message)

      return
    }
    if (nodeCount === 0 && edgeCount === 0) {
      announce('Selection cleared')
      return
    }
    const parts: string[] = []
    if (nodeCount > 0) parts.push(`${nodeCount} node${nodeCount === 1 ? '' : 's'}`)
    if (edgeCount > 0) parts.push(`${edgeCount} edge${edgeCount === 1 ? '' : 's'}`)
    announce(`${parts.join(' and ')} selected`)
  })

  return (
    <div
      ref={containerRef}
      class={cx(['pyreon-flow', props.class])}
      data-color-mode={() => props.colorMode ?? appMode?.() ?? 'light'}
      style={containerStyle}
      tabIndex={0}
      role="group"
      aria-label={props.ariaLabel ?? 'Flow diagram'}
      onWheel={handleWheel}
      onDblClick={handleDoubleClick}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onKeyDown={handleKeyDown}
      onContextMenu={(e: MouseEvent) => {
        // Same pane test as a click; a node or edge that handled its own menu
        // stopped propagation before this.
        const t = e.target as HTMLElement | null
        if (t?.closest('.pyreon-flow-node, .pyreon-flow-edges, .pyreon-flow-controls, .pyreon-flow-minimap, .pyreon-flow-panel')) return
        if (instance._emit.paneContextMenu(instance.screenToFlowPosition({ x: e.clientX, y: e.clientY }))) e.preventDefault()
      }}
      onClick={(e: MouseEvent) => {
        // A click that reached the container without a node / edge / panel
        // stopping it is a PANE click (React Flow `onPaneClick`).
        const t = e.target as HTMLElement | null
        if (
          t?.closest(
            '.pyreon-flow-node, .pyreon-flow-edges, .pyreon-flow-controls, .pyreon-flow-minimap, .pyreon-flow-panel',
          )
        ) {
          return
        }
        instance._emit.paneClick(e)
      }}
    >
      {keyboardA11y && (
        <div id={nodeDescId} class="pyreon-flow-a11y-hidden" style={A11Y_HIDDEN_STYLE}>
          Press Enter or Space to select the node. Use the arrow keys to move a selected node,
          hold Shift for larger steps. Delete removes the selection, Escape clears it.
        </div>
      )}
      {keyboardA11y && (
        <div id={edgeDescId} class="pyreon-flow-a11y-hidden" style={A11Y_HIDDEN_STYLE}>
          Press Enter or Space to select the edge. Delete removes the selection.
        </div>
      )}
      <div
        class="pyreon-flow-a11y-hidden pyreon-flow-a11y-live"
        style={A11Y_HIDDEN_STYLE}
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {() => liveText()}
      </div>
      {children}
      {/* The viewport div is mounted STATICALLY and only its `style` string is
          a reactive thunk. It used to be the body of a reactive child accessor
          that read `instance.viewport()` at its top — which made every wheel
          tick, every pan pointermove, and every `animateViewport` frame TEAR
          DOWN AND RE-CREATE this entire subtree (all N node divs + their
          ResizeObservers + all E edge paths), the "reactive mount accessor
          reading display values" anti-pattern. Pan/zoom is now one cssText
          write per frame; the browser composites the transform. */}
      <div
        ref={(el: Element | null) => {
          if (el && layers) el.appendChild(layers.edgeLabels)
          else layers?.edgeLabels.remove()
        }}
        class="pyreon-flow-viewport"
        // `width/height: 100%` on the viewport is load-bearing, NOT cosmetic:
        // without a definite size this absolutely-positioned, shrink-to-fit div
        // collapses to 0×0 (all its children are absolutely positioned →
        // contribute no content size), so the EdgeLayer <svg>'s `width/height:
        // 100%` resolves to 0. A ZERO-AREA svg viewport paints NONE of its
        // content, so every edge path stayed invisible even with correct
        // geometry + a visible stroke. Sizing the viewport to the container
        // (React Flow's model — `.react-flow__viewport { width:100%; height:100% }`)
        // gives the svg a real paintable viewport; `overflow: visible` still lets
        // nodes/edges extend past it (the container's `overflow: hidden` clips).
        //
        // `pointer-events: none` is paired with the full-size fix above: now
        // that the viewport fills the container it would otherwise swallow
        // every click meant for the sibling Controls / MiniMap panels and the
        // container's own pan handler. `none` lets those pass through; the
        // interactive descendants (node wrappers, edge paths) opt back in with
        // `pointer-events: auto` / `stroke`. Mirrors React Flow's viewport.
        style={() => {
          const vp = instance.viewport()
          return `position: absolute; width: 100%; height: 100%; transform-origin: 0 0; transform: translate(${vp.x}px, ${vp.y}px) scale(${vp.zoom}); pointer-events: none;`
        }}
      >
            <EdgeLayer
              instance={instance}
              connectionState={() => connectionState()}
              keyboardA11y={keyboardA11y}
              edgeDescId={edgeDescId}
              connectionLine={connectionLine}
              onReconnectStart={handleReconnectStart}
              edgeTypes={edgeTypes}
            />
            {/* Selection box + helper lines are mounted STATICALLY and only
                their style/coordinate thunks are reactive (the P0 viewport-div
                shape). They used to be reactive child ACCESSORS returning the
                whole element — so every rubber-band pointermove re-created the
                selection-box div and every snap-guide change re-created the
                helper-line svg, per frame, mid-gesture. Hidden via
                `display: none` while inactive. */}
            <div
              class="pyreon-flow-selection-box"
              style={() => {
                const sel = selectionBox()
                if (!sel.active) return 'display: none;'
                const x = Math.min(sel.startX, sel.currentX)
                const y = Math.min(sel.startY, sel.currentY)
                const w = Math.abs(sel.currentX - sel.startX)
                const h = Math.abs(sel.currentY - sel.startY)

                return `position: absolute; left: ${x}px; top: ${y}px; width: ${w}px; height: ${h}px; border: 1px dashed var(--pyreon-flow-accent, var(--pyreon-accent, #3b82f6)); background: var(--pyreon-flow-accent-bg, rgba(59, 130, 246, 0.08)); pointer-events: none; z-index: 10;`
              }}
            />
            <svg
              aria-hidden="true"
              class="pyreon-flow-helper-lines"
              style={() => {
                const lines = helperLines()
                if (lines.x === null && lines.y === null) return 'display: none;'
                return 'position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible; z-index: 5;'
              }}
            >
              <line
                x1={() => String(helperLines().x ?? 0)}
                y1="-10000"
                x2={() => String(helperLines().x ?? 0)}
                y2="10000"
                style={() =>
                  helperLines().x === null
                    ? 'display: none;'
                    : 'stroke: var(--pyreon-flow-accent, var(--pyreon-accent, #3b82f6)); stroke-width: 0.5; stroke-dasharray: 4,4;'
                }
              />
              <line
                x1="-10000"
                y1={() => String(helperLines().y ?? 0)}
                x2="10000"
                y2={() => String(helperLines().y ?? 0)}
                style={() =>
                  helperLines().y === null
                    ? 'display: none;'
                    : 'stroke: var(--pyreon-flow-accent, var(--pyreon-accent, #3b82f6)); stroke-width: 0.5; stroke-dasharray: 4,4;'
                }
              />
            </svg>
            <NodeLayer
              instance={instance}
              nodeTypes={nodeTypes}
              draggingNodeId={draggingNodeId}
              keyboardA11y={keyboardA11y}
              nodeDescId={nodeDescId}
              announce={announceMove}
              onNodePointerDown={handleNodePointerDown}
              onHandlePointerDown={handleHandlePointerDown}
            />
      </div>
    </div>
  )
})
