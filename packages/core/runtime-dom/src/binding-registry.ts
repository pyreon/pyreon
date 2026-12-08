/**
 * DOM ↔ reactive-node correlation (dev/test only).
 *
 * Answers the question a user actually asks devtools — "I see a wrong value on
 * screen; which signal is behind it?" — by mapping a picked element back to the
 * signals and computeds its bindings read.
 *
 * **Exact, not heuristic.** Two links, both recorded at bind time:
 *
 * - `_bindText`'s direct tier tags its text node with the one source it
 *   displays (`_tagTextBinding`), where both are in scope.
 * - Every other binding is linked through the reactive graph. A binding's first
 *   run is bracketed by the binding-label frame, and the DOM setters it calls
 *   (`_setAttr`, `_setClass`, `_setStyle`, `_setProp`, `_setValue`, `_setHtml`)
 *   report the node they write, so `@pyreon/reactivity` records node → binding
 *   links (`_rdTargetBindings`). Text helpers (`bindPolymorphicText`, a
 *   multi-signal text expression) label their text node the same way. The
 *   binding's sources are then its upstream edges in the graph. That covers
 *   attribute, class, style and property bindings, a combined `_bind` that
 *   writes several elements, selector subscriptions and text that reads more
 *   than one signal (#4446).
 *
 * **Dev-only.** Every tag is written behind a
 * `process.env.NODE_ENV !== 'production'` gate, so nothing is recorded in a
 * production build and `nodesForElement` returns `[]`.
 */
import {
  activateReactiveDevtools,
  getReactiveGraph,
  type ReactiveBindingKind,
  type ReactiveNode,
  type ReactiveNodeKind,
} from '@pyreon/reactivity'
import { _rdTargetBindings } from '@pyreon/reactivity/internal'

// Text node → the reactive node id (signal/computed) whose value it displays.
// WeakMap keys are never retained, so an unmounted node's tag is GC-collectable.
const _textBindings = /* @__PURE__ */ new WeakMap<Node, number>()

/**
 * Record that `node`'s text is driven by the reactive node `sourceId`. Called
 * by `_bindText` in dev only.
 *
 * @internal
 */
export function _tagTextBinding(node: Node, sourceId: number): void {
  _textBindings.set(node, sourceId)
}

export interface BoundReactiveNode {
  /** Reactive graph node id (correlate with `getReactiveGraph()` / `getUpdateCause`). */
  id: number
  /** The signal `.label` or a synthetic name (`derived#12`). */
  name: string
  kind: ReactiveNodeKind
  /** What the binding that reads it writes: `text`, `attr`, `class`, `style`, `prop`, … */
  binding: ReactiveBindingKind
  /** The attribute or property an `attr` / `prop` binding writes (`title`, `disabled`). */
  key?: string
  /** The node the binding writes: the text node for text, the element otherwise. */
  node: Element | Text
}

// A selector subscription's upstream is the selector's own source effect, so a
// binding's sources are found by walking up through effect nodes. Bounded: the
// chain is at most a selector deep in practice, and `seen` stops any cycle.
function sourcesOf(
  bindingId: number,
  upstream: Map<number, number[]>,
  byId: Map<number, ReactiveNode>,
): number[] {
  const out: number[] = []
  const seen = new Set<number>([bindingId])
  const stack = [...(upstream.get(bindingId) ?? [])].reverse()
  while (stack.length > 0) {
    const id = stack.pop() as number
    if (seen.has(id)) continue
    seen.add(id)
    const n = byId.get(id)
    if (n === undefined) continue
    if (n.kind === 'effect') {
      const ups = upstream.get(id)
      if (ups !== undefined) for (let i = ups.length - 1; i >= 0; i--) stack.push(ups[i] as number)
      continue
    }
    out.push(id)
  }

  return out
}

/**
 * The signals / computeds that drive what `el` shows: the sources of every
 * binding that writes `el` or a node inside it (text, attribute, class, style,
 * property, child and list bindings). Deduped by node id, in document order.
 *
 * Reading the graph auto-activates reactive tracking, so this works even if the
 * app never called `activateReactiveDevtools()`. Dev/test only — returns `[]`
 * in production (nothing is ever tagged) and when `el` has no DOM document.
 */
export function nodesForElement(el: Element): BoundReactiveNode[] {
  // Body inside the dev gate, not behind an early return or in a helper: the
  // package entry re-exports this, and a production bundle then drops the walk,
  // the graph reads AND their imports (esbuild keeps an import a dropped helper
  // function referenced).
  if (process.env.NODE_ENV !== 'production') {
    const doc = el.ownerDocument
    if (!doc || typeof doc.createTreeWalker !== 'function') return []
    activateReactiveDevtools()
    const graph = getReactiveGraph()
    const byId = new Map(graph.nodes.map((n) => [n.id, n]))
    const upstream = new Map<number, number[]>()
    for (const e of graph.edges) {
      const ups = upstream.get(e.to)
      if (ups === undefined) upstream.set(e.to, [e.from])
      else ups.push(e.from)
    }
    const out: BoundReactiveNode[] = []
    const seen = new Set<number>()
    const add = (id: number, node: Element | Text, binding: ReactiveBindingKind, key: string | undefined): void => {
      if (seen.has(id)) return
      const graphNode = byId.get(id)
      if (!graphNode) return
      seen.add(id)
      const b: BoundReactiveNode = { id, name: graphNode.name, kind: graphNode.kind, binding, node }
      // Only an attribute or property write names a key; the h() path reports
      // `class` / `style` as their own key, which says nothing more.
      if (key !== undefined && (binding === 'attr' || binding === 'prop')) b.key = key
      out.push(b)
    }
    const visit = (cur: Node): void => {
      const isText = cur.nodeType === 3
      if (isText) {
        const id = _textBindings.get(cur)
        if (id !== undefined) add(id, cur as Text, 'text', undefined)
      }
      for (const link of _rdTargetBindings(cur)) {
        const binding = byId.get(link.binding)
        if (binding === undefined) continue
        // A binding that wrote several nodes (a combined `_bind`) names, per
        // node, what it wrote and the sources that write read; otherwise the
        // binding's own label and its upstream edges apply.
        const kind = link.kind ?? binding.binding ?? (isText ? 'text' : 'dom')
        const key = link.kind !== undefined ? link.key : binding.key
        const sources = link.sources ?? sourcesOf(link.binding, upstream, byId)
        for (const src of sources) add(src, cur as Element | Text, kind, key)
      }
    }
    visit(el)
    const walker = doc.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
    for (let cur = walker.nextNode(); cur; cur = walker.nextNode()) visit(cur)

    return out
  }

  return []
}
