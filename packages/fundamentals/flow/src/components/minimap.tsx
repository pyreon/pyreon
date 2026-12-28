import { cx, For, useContext, type VNodeChild } from '@pyreon/core'
import { computed } from '@pyreon/reactivity'
import { getEffectiveDimensions } from '../edges'
import type { FlowInstance, FlowNode, MiniMapProps } from '../types'
import { FlowContext } from './flow-context'

const MINIMAP_PADDING = 40

/**
 * Miniature overview of the flow diagram showing all nodes
 * and the current viewport position. Click to navigate.
 *
 * @remarks
 * Sibling order vs `<Controls>` no longer matters on current
 * `@pyreon/compiler` versions (the template ref-hoist fix). On OLDER
 * compilers, place `<MiniMap>` FIRST — a `<Controls>` mounted before a
 * sibling `<MiniMap>` silently failed to render (a compiler
 * slot-ordering bug, since fixed). See `<Controls>` and
 * `.agents/rules/anti-patterns.md` → "Flow overlay child order".
 *
 * @example
 * ```tsx
 * <Flow instance={flow}>
 *   <MiniMap nodeColor={(n) => n.type === 'error' ? 'red' : '#ddd'} />
 *   <Controls />
 * </Flow>
 * ```
 */
export function MiniMap(props: MiniMapProps & { instance?: FlowInstance }): VNodeChild {
  // Resolve the instance from an explicit prop, else the <Flow> context.
  // `let`, NOT `const` — LOAD-BEARING. The compiler's reactive-props inlining
  // re-invokes a prop-derived `const`'s initializer at every use site, so a
  // handler closing over it would re-run `useContext(FlowContext)` OUTSIDE the
  // setup frame, where it returns `null` — the delegated click then threw
  // `Cannot read properties of null` and the panel silently did nothing in any
  // real (vite-plugin-compiled) app. `let` bindings are skipped by the inliner.
  // Found by a real-Chromium test; the happy-dom suites use a different JSX
  // transform and cannot see it. `<Controls>` has the SAME context-resolution
  // shape and is fine, because its handlers are created inside its reactive
  // render thunk (a render effect captures and restores the context owner) —
  // the hazard is a handler at component-BODY scope. See anti-patterns
  // "reactive-props inlining of a stateful factory".
  // oxlint-disable-next-line prefer-const
  let instance = props.instance ?? useContext(FlowContext)
  if (!instance) return null

  // The minimap is mounted STATICALLY and patched in place (P4 — the P0
  // viewport-div shape). It used to be ONE reactive accessor that read
  // `nodes()` + `measurements()` + `viewport()` + `containerSize()` at its top
  // and returned the whole `<div><svg>…` subtree — so EVERY pan/zoom frame
  // tore down and re-created the full svg (measured: ~306 element creations
  // PER viewport write at 300 nodes). Now:
  //   • node `<rect>`s are keyed `<For>` rows whose attr thunks read the
  //     per-id `_nodeById` computed — a node drag patches ITS rect only;
  //   • the viewport indicator `<rect>` patches on pan/zoom;
  //   • a pan/zoom frame touches NOTHING else (bounds don't depend on the
  //     viewport).
  //
  // Props are read INSIDE thunks (components run once — a body-scope
  // destructure would freeze a signal-driven `width`/`nodeColor`; same reason
  // the old accessor destructured per run).
  const widthOf = (): number => props.width ?? 200
  const heightOf = (): number => props.height ?? 150
  const maskColorOf = (): string =>
    props.maskColor ?? 'var(--pyreon-flow-minimap-mask, rgba(0, 0, 0, 0.08))'
  const nodeColorOf = (node: FlowNode<any>): string => {
    const c = props.nodeColor ?? 'var(--pyreon-flow-minimap-node, #e2e8f0)'
    return typeof c === 'function' ? c(node) : c
  }

  // Graph bounds + minimap scale — depends on nodes/measurements/size props
  // ONLY (NOT the viewport), and is equality-gated on its numeric fields so a
  // drag that doesn't move the graph's bounding box re-notifies nothing
  // downstream (only the dragged node's own rect patches, via `_nodeById`).
  //
  // `let`, not `const` (oxlint-disable below): `computed()` is a STATEFUL
  // factory, and the compiler's reactive-props inlining re-invokes a
  // prop-derived `const` initializer at every JSX use site — which would mint
  // a DISCONNECTED computed per thunk (the documented inlining footgun).
  // `let` bindings are skipped by the inliner.
  // oxlint-disable-next-line prefer-const
  let bounds = computed(
    () => {
      const nodes = instance.nodes()
      const measured = instance.measurements()
      const width = widthOf()
      const height = heightOf()
      if (nodes.length === 0) return { empty: true, minX: 0, minY: 0, scale: 1 }

      let minX = Number.POSITIVE_INFINITY
      let minY = Number.POSITIVE_INFINITY
      let maxX = Number.NEGATIVE_INFINITY
      let maxY = Number.NEGATIVE_INFINITY
      for (const node of nodes) {
        const { width: w, height: h } = getEffectiveDimensions(node, measured.get(node.id))
        const p = node.parentId ? instance.getAbsolutePosition(node.id) : node.position
        minX = Math.min(minX, p.x)
        minY = Math.min(minY, p.y)
        maxX = Math.max(maxX, p.x + w)
        maxY = Math.max(maxY, p.y + h)
      }
      const graphW = maxX - minX + MINIMAP_PADDING * 2
      const graphH = maxY - minY + MINIMAP_PADDING * 2
      const scale = Math.min(width / graphW, height / graphH)
      return { empty: false, minX, minY, scale }
    },
    {
      equals: (a, b) =>
        a.empty === b.empty && a.minX === b.minX && a.minY === b.minY && a.scale === b.scale,
    },
  )

  // Viewport indicator box in minimap coordinates — pan/zoom re-runs ONLY the
  // indicator's attr thunks. Plain accessor (cheap math), no per-call state.
  const vpBox = (): { left: number; top: number; w: number; h: number } => {
    const b = bounds()
    const vp = instance.viewport()
    const cs = instance.containerSize()
    return {
      left: (-vp.x / vp.zoom - b.minX + MINIMAP_PADDING) * b.scale,
      top: (-vp.y / vp.zoom - b.minY + MINIMAP_PADDING) * b.scale,
      w: (cs.width / vp.zoom) * b.scale,
      h: (cs.height / vp.zoom) * b.scale,
    }
  }

  // Drag on the minimap pans the graph (React Flow `pannable`): a pointer
  // move of `d` minimap px is `d / scale` flow units. A drag that never
  // moved still centers on the click through `handleClick`.
  let panPointer: { id: number; x: number; y: number; moved: boolean } | null = null
  let suppressClick = false
  const handlePointerDown = (e: PointerEvent): void => {
    if (props.pannable === false) return
    panPointer = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false }
    ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  }
  const handlePointerMove = (e: PointerEvent): void => {
    if (!panPointer || e.pointerId !== panPointer.id) return
    const b = bounds()
    if (b.empty) return
    const dx = e.clientX - panPointer.x
    const dy = e.clientY - panPointer.y
    if (!panPointer.moved && Math.abs(dx) < 2 && Math.abs(dy) < 2) return
    panPointer.moved = true
    panPointer.x = e.clientX
    panPointer.y = e.clientY
    const vp = instance.viewport.peek()
    instance.viewport.set({
      ...vp,
      x: vp.x - (dx / b.scale) * vp.zoom,
      y: vp.y - (dy / b.scale) * vp.zoom,
    })
  }
  const handlePointerUp = (e: PointerEvent): void => {
    if (!panPointer || e.pointerId !== panPointer.id) return
    const moved = panPointer.moved
    panPointer = null
    // A drag is not a click: swallow the click that follows it.
    if (moved) suppressClick = true
  }

  // An OS-interrupted touch (`pointercancel`) never delivers the pointerup:
  // drop the pan so a later move of the same pointer id doesn't keep panning.
  const handlePointerCancel = (e: PointerEvent): void => {
    if (panPointer && e.pointerId === panPointer.id) panPointer = null
  }

  const handleWheel = (e: WheelEvent): void => {
    // The canvas's own wheel handler sits above us — one wheel, one zoom, and
    // a non-zoomable minimap swallows the wheel rather than zooming the
    // canvas from a panel that says it does not.
    e.stopPropagation()
    if (props.zoomable === false || instance.config.zoomable === false) return
    e.preventDefault()
    const vp = instance.viewport.peek()
    const cs = instance.containerSize.peek()
    const factor = 1 + -e.deltaY * 0.001
    const newZoom = Math.min(
      Math.max(vp.zoom * factor, instance.config.minZoom ?? 0.1),
      instance.config.maxZoom ?? 4,
    )
    // Zoom around the canvas center (the minimap has no meaningful anchor).
    const scale = newZoom / vp.zoom
    instance.viewport.set({
      x: cs.width / 2 - (cs.width / 2 - vp.x) * scale,
      y: cs.height / 2 - (cs.height / 2 - vp.y) * scale,
      zoom: newZoom,
    })
  }

  const handleClick = (e: MouseEvent): void => {
    if (suppressClick) {
      suppressClick = false
      return
    }
    const b = bounds() // event handler — untracked read
    if (b.empty) return
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const flowX = (e.clientX - rect.left) / b.scale + b.minX - MINIMAP_PADDING
    const flowY = (e.clientY - rect.top) / b.scale + b.minY - MINIMAP_PADDING

    // Center viewport on clicked point
    const vp = instance.viewport.peek()
    const cs = instance.containerSize.peek()
    instance.viewport.set({
      ...vp,
      x: -(flowX * vp.zoom) + cs.width / 2,
      y: -(flowY * vp.zoom) + cs.height / 2,
    })
  }

  return (
    <div
      class={cx(['pyreon-flow-minimap', props.class])}
      style={() =>
        `position: absolute; bottom: 10px; right: 10px; width: ${widthOf()}px; height: ${heightOf()}px; border: 1px solid var(--pyreon-flow-panel-border, var(--pyreon-border, #ddd)); background: var(--pyreon-flow-panel-bg, var(--pyreon-bg, #fff)); border-radius: 4px; overflow: hidden; z-index: 5; cursor: pointer; ${props.style ?? ''}`
      }
      onClick={handleClick}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onWheel={handleWheel}
    >
      <svg
        role="img"
        aria-label="minimap"
        width={() => String(widthOf())}
        height={() => String(heightOf())}
      >
        {/* Mask outside viewport */}
        <rect
          width={() => String(widthOf())}
          height={() => String(heightOf())}
          fill={() => maskColorOf()}
        />

        {/* Nodes — keyed rows mounted once per id; each rect's attr thunks
            read the per-id `_nodeById` computed + the equality-gated bounds,
            so a single-node drag patches one rect in place. The static <g>
            wrapper predates the compiler ref-hoist fix and stays (harmless). */}
        <g>
          <For each={() => instance.nodes()} by={(n: FlowNode<any>) => n.id}>
            {(initialNode: FlowNode<any>) => {
              const id = initialNode.id
              // `let` for the same inlining reason as `bounds` above.
              // oxlint-disable-next-line prefer-const
              let box = (): { x: number; y: number; w: number; h: number } => {
                const n = instance._nodeById(id)() ?? initialNode
                const b = bounds()
                const d = getEffectiveDimensions(n, instance.measurements().get(id))
                const p = n.parentId ? instance._absPositionById(id)() : n.position
                return {
                  x: (p.x - b.minX + MINIMAP_PADDING) * b.scale,
                  y: (p.y - b.minY + MINIMAP_PADDING) * b.scale,
                  w: d.width * b.scale,
                  h: d.height * b.scale,
                }
              }
              return (
                <rect
                  x={() => String(box().x)}
                  y={() => String(box().y)}
                  width={() => String(box().w)}
                  height={() => String(box().h)}
                  fill={() => nodeColorOf(instance._nodeById(id)() ?? initialNode)}
                  rx="2"
                />
              )
            }}
          </For>
        </g>

        {/* Viewport indicator — hidden while the graph is empty. */}
        <rect
          class="pyreon-flow-minimap-viewport"
          x={() => String(Math.max(0, vpBox().left))}
          y={() => String(Math.max(0, vpBox().top))}
          width={() => String(Math.min(vpBox().w, widthOf()))}
          height={() => String(Math.min(vpBox().h, heightOf()))}
          // stroke via `style`, not the presentation attr — `var()` is
          // INVALID in an SVG presentation attribute (dropped → stroke:none).
          style={() =>
            bounds().empty
              ? 'display: none;'
              : 'fill: none; stroke: var(--pyreon-flow-accent, var(--pyreon-accent, #3b82f6)); stroke-width: 1.5;'
          }
          rx="2"
        />
      </svg>
    </div>
  )
}
