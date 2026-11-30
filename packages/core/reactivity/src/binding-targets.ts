/**
 * Written targets: which bindings write a DOM node (dev only, #4446).
 *
 * DOM node (element or text node) → the LIVE bindings whose first run wrote it.
 * Powers devtools' "which signals drive this element?" for attribute, class,
 * style and property bindings and for text that reads several signals. Driven
 * by the binding-label frame in `reactive-devtools.ts`: each frame open/close is
 * mirrored here (`openWrites` / `closeWrites`), the DOM setters report each
 * write (`_rdNoteTarget` → `noteWrite`), and the binding registers right after
 * its first run closes (`linkLast`), so the link is exact, not inferred.
 *
 * A binding that writes ONE node reads its sources from the live graph (its
 * upstream edges), so a branch flip is followed. A compiled `_bind` that writes
 * SEVERAL nodes (the compiler combines fixed-dependency attribute bindings into
 * one) carries, per node, the sources read since the previous setter call: the
 * arguments a setter receives are evaluated just before it runs, and a combined
 * `_bind` holds fixed-dependency expressions only, so that split stays exact. A
 * setter that resolves an accessor value reports the write again after the
 * call, so the accessor's reads land on the same node.
 *
 * Memory. The registry is a WeakMap keyed by the node, so an entry goes with
 * its element; it holds ids only, and links whose binding is gone are compacted
 * away on write and on read. The frame stack holds nodes only while a first run
 * is open: it is pushed and popped strictly LIFO with the label frame (leak
 * class A does not apply, see `_bf` in `reactive-devtools.ts`), truncated when
 * the outermost frame closes, and each frame records at most `MAX_FRAME_ELS`
 * nodes. The last closed frame's record is dropped when the next frame opens.
 *
 * Import-free at runtime, like `reactive-devtools.ts`: that module installs the
 * liveness check (it owns the graph records) and `tracking.ts` installs the
 * tracking frame.
 */
import type { ReactiveBindingKind } from './reactive-devtools'

interface TargetLink {
  /** The source ids this node's write read, or `null` to read the binding's upstream edges. */
  s: number[] | null
  /** What this node's write was, when the binding wrote several nodes (else the binding's own label). */
  k: ReactiveBindingKind | undefined
  y: string | undefined
}

/** A binding that writes a node, as `_rdTargetBindings` reports it. */
export interface TargetBinding {
  /** The binding's graph id. */
  binding: number
  /**
   * The ids of the sources this node's write read, when the binding writes
   * several nodes; `null` when the binding's upstream edges are its sources.
   */
  sources: number[] | null
  /** What this node's write was, when the binding wrote several nodes; else the binding's label applies. */
  kind?: ReactiveBindingKind
  /** The attribute or property that write named, alongside `kind`. */
  key?: string
}

/**
 * One node's links, keyed by binding id (insertion order = creation order), so
 * linking is O(1) however many bindings label one shared parent. Dead links are
 * swept when the map has doubled since the last sweep: amortised O(1) per link.
 */
interface NodeLinks {
  m: Map<number, TargetLink>
  /** Size after the last sweep; the next sweep runs at twice this (at least 8). */
  swept: number
}

const _targetBindings = /* @__PURE__ */ new WeakMap<object, NodeLinks>()
let _isLive: (id: number) => boolean = () => true

/** @internal — install the graph liveness check. Called once by `reactive-devtools.ts` in dev. */
export function _rdSetLiveCheck(isLive: (id: number) => boolean): void {
  _isLive = isLive
}

function compactLinks(links: NodeLinks): void {
  for (const id of links.m.keys()) if (!_isLive(id)) links.m.delete(id)
  links.swept = links.m.size
}

/** Link `target` to the binding `id` (idempotent per binding). */
export function linkTarget(
  target: object,
  id: number,
  sources: number[] | null,
  kind?: ReactiveBindingKind,
  key?: string,
): void {
  let links = _targetBindings.get(target)
  if (links === undefined) {
    links = { m: new Map(), swept: 0 }
    _targetBindings.set(target, links)
  }
  if (links.m.has(id)) return
  // Bounded: an element that keeps getting new bindings (a remounted spread,
  // a re-keyed child) drops the links of bindings that are gone before growing.
  if (links.m.size >= Math.max(8, links.swept * 2)) compactLinks(links)
  links.m.set(id, { s: sources, k: kind, y: key })
}

/**
 * The live bindings that write `target` (an element or a text node), in the
 * order they were created. `[]` for a node no binding wrote and in production.
 *
 * @internal
 */
export function _rdTargetBindings(target: object): TargetBinding[] {
  if (process.env.NODE_ENV !== 'production') {
    const links = _targetBindings.get(target)
    if (links === undefined) return []
    compactLinks(links)

    const out: TargetBinding[] = []
    for (const [id, l] of links.m) {
      const b: TargetBinding = { binding: id, sources: l.s === null ? null : l.s.slice() }
      if (l.k !== undefined) b.kind = l.k
      if (l.y !== undefined) b.key = l.y
      out.push(b)
    }

    return out
  }

  return []
}

// ── Per-frame writes ──────────────────────────────────────────────────────

// Nodes one frame may record. A frame a throwing first run left open (see
// `renderEffect`) therefore pins a bounded number of nodes, never a growing list.
const MAX_FRAME_ELS = 64

/** The nodes a first run wrote and, per node, the source ids read for it. */
interface FrameWrites {
  els: object[]
  /** Parallel to `els`: the sources read before that write, or `null` when unknown. */
  segs: (number[] | null)[]
  /** Parallel to `els`: what the first write to that node was, and its key. */
  kinds: ReactiveBindingKind[]
  keys: (string | undefined)[]
  /** How many of the owner's collected reads earlier writes already claimed. */
  cut: number
}

// One entry per open label frame: what it wrote (allocated on its first write)
// and the run of the tracked binding it brackets (`null` for an untracked one).
// Popped strictly LIFO with the label frame (see the header).
const _frames: { w: FrameWrites | null; owner: object | null }[] = []
// What the most recently closed frame wrote, consumed by the registration that
// follows the close.
let _last: FrameWrites | null = null

/** Mirror a label frame opening around `owner`'s first run. */
export function openWrites(owner: object | null): void {
  _frames.push({ w: null, owner })
  _last = null
}

/** Mirror a label frame closing; `outermost` truncates the stack (see the header). */
export function closeWrites(outermost: boolean): void {
  _last = _frames.pop()?.w ?? null
  if (outermost) _frames.length = 0
}

/** Forget the last closed frame's writes (its binding did not register). */
export function dropLast(): void {
  _last = null
}

// The tracking frame (`tracking.ts`'s `_t`), installed by that module in dev.
// Read only inside an open label frame, to split a combined `_bind`'s reads by
// the node they feed.
let _trackFrame: { e: unknown; d: unknown[] | null } | null = null

/** @internal — install the tracking frame reader. Called once by `tracking.ts` in dev. */
export function _rdSetTrackFrame(frame: { e: unknown; d: unknown[] | null }): void {
  _trackFrame = frame
}

/**
 * The source ids `owner` read since the previous write, or `null` when the
 * frame is untracked or the current tracking frame is not its owner.
 */
function readsSinceLastWrite(w: FrameWrites, owner: object | null): number[] | null {
  const t = _trackFrame
  if (owner === null || t === null || t.e !== owner || t.d === null) return null
  const deps = t.d
  const ids: number[] = []
  for (let j = w.cut; j < deps.length; j++) {
    const id = (deps[j] as { __pxRdId?: number } | null)?.__pxRdId
    if (id !== undefined && !ids.includes(id)) ids.push(id)
  }
  w.cut = deps.length

  return ids
}

function mergeInto(prev: number[], seg: number[]): void {
  for (const id of seg) if (!prev.includes(id)) prev.push(id)
}

/**
 * Record that the innermost open frame wrote `el`. No-op outside a frame.
 *
 * A tracked frame records only writes its OWN run makes (`_trackFrame.e` is
 * the owner). A structural binding (`mountReactive`, `mountFor`) keeps its frame
 * open while the subtree it renders mounts, untracked: the subtree's static
 * writes (`_setAttr(el, "data-id", row.id)`) and other bindings' re-runs are
 * not this binding's writes, so they are skipped. An untracked frame
 * (`_bindDirect`, a selector updater) is a leaf: its first run is one updater
 * call, so every write in it is its own.
 */
export function noteWrite(el: object, kind: ReactiveBindingKind, key: string | undefined): void {
  const frame = _frames[_frames.length - 1]
  if (frame === undefined) return
  if (frame.owner !== null && _trackFrame?.e !== frame.owner) return
  let w = frame.w
  if (w === null) w = frame.w = { els: [], segs: [], kinds: [], keys: [], cut: 0 }
  const seg = readsSinceLastWrite(w, frame.owner)
  const at = w.els.lastIndexOf(el)
  if (at !== -1) {
    // The same node written again (two setters, or an accessor resolved inside
    // one): merge its reads into that node's.
    const prev = w.segs[at]
    if (prev != null && seg !== null) mergeInto(prev, seg)
    else w.segs[at] = null

    return
  }
  if (w.els.length >= MAX_FRAME_ELS) return
  w.els.push(el)
  w.segs.push(seg)
  w.kinds.push(kind)
  w.keys.push(key)
}

/** Link every node the last closed frame wrote to the binding `id` that registered after it. */
export function linkLast(id: number | undefined): void {
  const w = _last
  _last = null
  if (w === null || id === undefined) return
  // One node: the binding's live upstream edges are its sources.
  if (w.els.length === 1) {
    linkTarget(w.els[0] as object, id, null)
    return
  }
  for (let i = 0; i < w.els.length; i++) {
    linkTarget(w.els[i] as object, id, w.segs[i] ?? null, w.kinds[i], w.keys[i])
  }
}
