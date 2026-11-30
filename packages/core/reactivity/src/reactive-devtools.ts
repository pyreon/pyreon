/**
 * Reactive devtools bridge — a leak-free introspection layer over the live
 * signal / computed / effect graph, powering `@pyreon/devtools`.
 *
 * Design constraints:
 *
 *   - **Zero cost in production.** Every entry point is called from inside the
 *     framework callers' existing `process.env.NODE_ENV` gate, so bundlers fold
 *     the whole call chain to dead code.
 *   - **Always-on in __DEV__.** Registration + fire-recording run for every node
 *     created in dev, independent of whether a client is attached — that is what
 *     lets a user open the panel AFTER mount and still see the full live graph.
 *   - **`_active` is a READ gate, not a recording gate.** Output methods return
 *     empty until a client calls `activateReactiveDevtools()`, so nothing leaks
 *     to non-attached consumers.
 *   - **No retention / no leak.** Nodes are held via `WeakRef` and pruned by a
 *     `FinalizationRegistry`; edges and the fire ring buffer hold only numeric
 *     ids and primitives, never node references or values.
 *   - **Snapshot on demand.** `getReactiveGraph()` recomputes the edge set fresh
 *     from the live subscriber Sets, so it cannot drift out of sync.
 *   - **`deactivate` does NOT clear the registry.** Clearing on deactivate would
 *     re-create the activate-after-creation bug at the close/reopen boundary.
 *
 * Names: signals carry `.label`; computeds/effects get a stable synthetic label
 * (`derived#12` / `effect#7`).
 */

export type ReactiveNodeKind = 'signal' | 'derived' | 'effect'

/**
 * What a DOM binding drives. A binding is an `effect`-kind node (it re-runs on
 * its sources like any effect, so coverage and "why did this update" treat it
 * as one); this sub-kind says what it writes:
 *
 *   - `text`  — a text node's `data` (`_bindText`, a reactive text child)
 *   - `attr`  — an attribute (`_setAttr`, h()-path attributes)
 *   - `class` / `style` — the class attribute / inline style
 *   - `prop`  — a DOM property (`value`, `checked`, `innerHTML`, …)
 *   - `child` — a reactive child subtree (`<Show>`, an accessor child, a slot)
 *   - `list`  — a keyed or unkeyed list (`<For>`, a reactive array child)
 *   - `dom`   — a binding whose write the runtime cannot see: a compiled
 *     updater that assigns the DOM directly (`t.data = v.toFixed(2)`)
 *     instead of calling a setter. It is a binding;
 *     only what it writes is unknown, so it has no `target` / `key`.
 */
export type ReactiveBindingKind =
  | 'text'
  | 'attr'
  | 'class'
  | 'style'
  | 'prop'
  | 'child'
  | 'list'
  | 'dom'

/**
 * Source location of a reactive node's creation, captured at registration time
 * from the user's call stack. Powers "Live Program Inlay Hints" — the editor
 * surfaces fire counts at the source line where the node was created.
 *
 * Stack parsing is best-effort across V8 / JSC / SpiderMonkey and returns
 * undefined when the format isn't recognized (older runtimes, minified prod,
 * workers without source maps).
 */
export interface SourceLocation {
  /** Absolute path or file URL parsed from the stack frame. */
  file: string
  /** 1-based line number. */
  line: number
  /** 1-based column number. */
  col: number
}

export interface ReactiveNode {
  id: number
  kind: ReactiveNodeKind
  /** Explicit `.label` for signals; synthetic (`derived#id`) otherwise. */
  name: string
  /** Bounded string preview of the current value (signals/derived only). */
  value: string
  /** Live downstream subscriber count. */
  subscribers: number
  /** Total times this node has fired/recomputed since activation. */
  fires: number
  /** `performance.now()` of the most recent fire, or null. */
  lastFire: number | null
  /**
   * Source location of the creation call (`signal(0)` / `computed(...)` /
   * `effect(...)`). Undefined when devtools wasn't active at creation
   * time OR the stack format wasn't parseable. Editor inlay-hint surfaces
   * consume this to merge live fire counts onto static spans.
   */
  loc?: SourceLocation
  /**
   * Set when this effect is a DOM binding: what it writes. Absent for a plain
   * `effect()` / `renderEffect()` that never wrote to the DOM on its first run.
   */
  binding?: ReactiveBindingKind
  /** Lower-case tag of the element the binding writes to (`'div'`), when known. */
  target?: string
  /** The attribute or property name an `attr` / `prop` binding writes, when known. */
  key?: string
}

export interface ReactiveEdge {
  /** Source node id (the reactive value being read). */
  from: number
  /** Subscriber node id (the computed/effect that read it). */
  to: number
}

export interface ReactiveGraph {
  nodes: ReactiveNode[]
  edges: ReactiveEdge[]
}

export interface ReactiveFire {
  id: number
  /** `performance.now()` at fire time. */
  ts: number
  /**
   * Synchronous-cascade sequence number. A SIGNAL fire starts a new cascade
   * (signals are the only roots of a synchronous update cascade — they have no
   * incoming dependency edges); every derived/effect fire inherits the current
   * one. JS is single-threaded, so a cascade's fires are an unbroken run and
   * the stamp is EXACT — unlike wall-clock clustering, which broke whenever a
   * GC pause / loaded CI runner stretched a cascade past the window (the
   * `reactive-cause` main-branch flake, 2026-08-04).
   */
  cascade: number
}

/**
 * Per-source-location fire-count summary. Aggregated from the fire ring
 * buffer + node registry. The shape an editor / LSP inlay-hint consumer
 * needs to merge "this signal at line N fires K times" onto static
 * Reactivity-Lens spans. Pure data, JSON-serializable, no node refs.
 */
export interface FireSummary {
  loc: SourceLocation
  /** Total fires in the visible ring buffer at this location. */
  count: number
  /** Most recent fire `performance.now()` at this location, or null. */
  lastFire: number | null
  /** Node kind that fired most recently at this location. */
  kind: ReactiveNodeKind
  /**
   * Exponentially-weighted moving average of the fire rate at this
   * location, in fires per second. Decayed to "now" at read time so a
   * node that stopped firing N seconds ago shows a rate that's
   * exponentially smaller than its steady-state value.
   *
   * Calculation uses a 1-second time constant (`LPIH_RATE_TAU_MS`):
   * - On each fire: `r = r * exp(-dt/TAU) + 1`
   *   - Steady state at λ fires/sec converges to ≈ λ (when λ × TAU ≫ 1)
   * - On read: `r_now = r * exp(-dt_since_last/TAU)`
   *
   * 0 when there have been no fires (or all fires were >>TAU ago).
   */
  rate1s: number
}

/**
 * Time constant for the rate1s EWMA (milliseconds). Tuned for hot-path
 * debugging: a burst shows up immediately, then decays to ~37% after one second
 * of silence and ~0.7% after five.
 *
 * @internal — exported for tests + tunability.
 */
export const LPIH_RATE_TAU_MS = 1000

// ── Internal node record ─────────────────────────────────────────────────

/**
 * Structural shape of a tracking-subscriber host (signal read fn / computed).
 * Declared locally rather than imported from `./tracking` on purpose: this
 * module is deliberately import-free so the prod dev-block guard can be dropped
 * at PARSE time without pinning any other module's symbols.
 *
 * Two tiers — see `SubscriberHost` in `./tracking`. `_s1` holds the SOLE
 * subscriber (the common case) and `_s` only exists after promotion to >=2.
 */
interface SubscriberHostLike {
  _s1: (() => void) | null
  _s: Set<() => void> | (() => void) | null
  /**
   * Direct-updater tiers (`signal.direct()` / `computed.direct()`), present on
   * signals and computeds. Compiled `_bindText` / `_bindDirect` subscribe here,
   * never in `_s1`/`_s`, so the graph walks both pairs.
   */
  _d1?: (() => void) | null
  _d?: Set<() => void> | null
}

interface NodeRec {
  id: number
  kind: ReactiveNodeKind
  /** Explicit label, or `undefined` to derive the name at read time. */
  label: string | undefined
  /** DOM-binding sub-kind (see `ReactiveBindingKind`). Primitive strings only. */
  binding?: ReactiveBindingKind | undefined
  target?: string | undefined
  key?: string | undefined
  /** Weak handle to the read fn (signal/computed) — never pins the node. */
  ref: WeakRef<object>
  /** Weak handle to the subscriber-set host (signal read fn / computed host). */
  hostRef: WeakRef<SubscriberHostLike> | null
  fires: number
  lastFire: number | null
  /**
   * Graph id of an upstream node this one is notified by OUTSIDE the
   * subscriber slots (a `createSelector` `.subscribe()` updater is called by the
   * selector's source effect). Emitted as an extra edge.
   */
  upstream?: number | undefined
  /**
   * Cascade stamp of the most recent fire (see `ReactiveFire.cascade`), or -1.
   * Kept on the record so `getUpdateCause` can tell which nodes took part in
   * a cascade even after the bounded fire buffer has evicted their entries —
   * one write to a signal shown in 600 rows records 600 binding fires, more
   * than the buffer holds.
   */
  cascade: number
  /**
   * Resolved source location. Populated either by `__sourceLocation`
   * passed in by `@pyreon/vite-plugin` at build time (free) OR by a
   * lazy resolution of `_pendingErr` at first read. `null` means
   * "resolved but parse failed"; `undefined` means "not yet resolved".
   */
  loc?: SourceLocation | null | undefined
}

/**
 * **Deferred-parse state**, keyed by the NODE rather than stored on its record.
 * The runtime fallback captures an `Error` instead of a resolved location and
 * defers the expensive `.stack` formatting until `getReactiveGraph()` /
 * `getFireSummaries()` reads it — most nodes never are.
 *
 * It must NOT live on the record. An unformatted V8 Error keeps its structured
 * call sites, and those hold the closures of every frame — including the one
 * that created the node. With `_byId` holding the record strongly, the chain
 * `_byId → record → Error → frame closure → node` kept the node reachable
 * forever, so its FinalizationRegistry entry never fired and every unmounted
 * component that created a signal stayed in memory for the dev session (a
 * 1,000-node flow canvas: all 1,000 nodes, measured). A WeakMap entry is an
 * ephemeron: its value cannot keep its own key alive, so the node, the Error
 * and the record's prune all happen together.
 */
const _pendingLoc = /* @__PURE__ */ new WeakMap<object, { err: Error; skip: number }>()

let _active = false
let _nextId = 1
// id → record. Records are pruned by the FinalizationRegistry the moment
// the underlying node is GC'd, so this Map never retains a dead node.
const _byId = new Map<number, NodeRec>()

// ── Ownership: which scope created a node ─────────────────────────────────
// Scope (a component's `EffectScope` during its setup and onMount) → ids of
// the nodes created while it was the current scope. Powers "what does this
// component own?" in devtools. A WeakMap, so an entry goes with its scope;
// it holds ids only (never nodes), and ids whose node was pruned are dropped
// on read. The current scope is read through a reader `scope.ts` installs in
// dev, which keeps this module import-free (see `SubscriberHostLike`).
const _scopeNodes = /* @__PURE__ */ new WeakMap<object, number[]>()
let _ownerReader: (() => object | null) | null = null

/**
 * Install the current-scope reader (`getCurrentScope`). Called once by
 * `scope.ts` in dev.
 *
 * @internal
 */
export function _rdSetOwnerReader(read: () => object | null): void {
  _ownerReader = read
}

/** A reactive node a scope owns, as `_rdScopeNodes` reports it. */
export interface OwnedReactiveNode {
  id: number
  name: string
  kind: ReactiveNodeKind
}

/**
 * The live signals, computeds and effects created while `scope` was the
 * current scope (for a component: during its setup and its onMount hooks), in
 * creation order. Compiler-emitted DOM bindings are not graph nodes, so they
 * are not listed. Returns `[]` for an unknown scope and in production.
 *
 * @internal
 */
export function _rdScopeNodes(scope: object): OwnedReactiveNode[] {
  // Body inside the gate, not behind an early return: production then drops
  // the WeakMap and the registry reads along with it.
  if (process.env.NODE_ENV !== 'production') {
    const ids = _scopeNodes.get(scope)
    if (ids === undefined) return []
    const out: OwnedReactiveNode[] = []
    let live = 0
    for (const id of ids) {
      const rec = _byId.get(id)
      if (rec === undefined) continue
      ids[live++] = id // compact in place: pruned ids leave the list
      out.push({ id, name: recName(rec), kind: rec.kind })
    }
    ids.length = live
    return out
  }
  return []
}

// ── Written targets: which bindings write a DOM node ──────────────────────
// DOM node (element or text node) → the LIVE bindings whose first run wrote it.
// Powers devtools' "which signals drive this element?" for attribute, class,
// style and property bindings and for text that reads several signals (#4446).
// Filled from the binding-label frame: the DOM setters already report each
// write (`_rdNoteTarget`), and the binding registers right after its first run
// closes, so the link is exact, not inferred.
//
// A binding that writes ONE node reads its sources from the live graph (its
// upstream edges), so a branch flip is followed. A compiled `_bind` that writes
// SEVERAL nodes (the compiler combines fixed-dependency attribute bindings into
// one) carries, per node, the sources read since the previous setter call: the
// arguments a setter receives are evaluated just before it runs, and a combined
// `_bind` holds fixed-dependency expressions only, so that split stays exact.
//
// A WeakMap keyed by the node, so an entry goes with its element; it holds ids
// only, and links whose binding was pruned are compacted away on write and on
// read. Dev only.
interface TargetLink {
  /** The binding's graph id. */
  b: number
  /** The source ids this node's write read, or `null` to read the binding's upstream edges. */
  s: number[] | null
  /** What this node's write was, when the binding wrote several nodes (else the binding's own label). */
  k: ReactiveBindingKind | undefined
  y: string | undefined
}
const _targetBindings = /* @__PURE__ */ new WeakMap<object, TargetLink[]>()

function linkTarget(
  target: object,
  id: number,
  sources: number[] | null,
  kind?: ReactiveBindingKind,
  key?: string,
): void {
  const link: TargetLink = { b: id, s: sources, k: kind, y: key }
  const links = _targetBindings.get(target)
  if (links === undefined) {
    _targetBindings.set(target, [link])
    return
  }
  for (const l of links) if (l.b === id) return
  // Bounded: an element that keeps getting new bindings (a remounted spread,
  // a re-keyed child) drops the links of bindings that are gone before growing.
  if (links.length >= 8) compactLinks(links)
  links.push(link)
}

function compactLinks(links: TargetLink[]): void {
  let live = 0
  for (const l of links) {
    const rec = _byId.get(l.b)
    if (rec !== undefined && rec.ref.deref() !== undefined) links[live++] = l
  }
  links.length = live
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
    return links.map((l) => {
      const out: TargetBinding = { binding: l.b, sources: l.s === null ? null : l.s.slice() }
      if (l.k !== undefined) out.kind = l.k
      if (l.y !== undefined) out.key = l.y
      return out
    })
  }
  return []
}

// The tracking frame (`tracking.ts`'s `_t`), installed by that module in dev so
// this one stays import-free. Read only by `_rdNoteTarget` inside an open
// binding frame, to split a combined `_bind`'s reads by the node they feed.
let _trackFrame: { e: unknown; d: unknown[] | null } | null = null

/** @internal — install the tracking frame reader. Called once by `tracking.ts` in dev. */
export function _rdSetTrackFrame(frame: { e: unknown; d: unknown[] | null }): void {
  _trackFrame = frame
}

// ── Coverage retention ───────────────────────────────────────────────────
// The registry holds nodes via WeakRef, so a node whose component unmounts is
// GC-pruned and DISAPPEARS from `getReactiveGraph()`. Correct for a live panel,
// WRONG for reactive COVERAGE, whose denominator must be every node created
// during the measured window. When retention is on, `_rdRegister` pins each node
// with a STRONG ref. `@pyreon/reactivity/coverage` toggles it.
let _retain = false
const _retained = new Set<object>()

/** @internal — enable/disable strong-ref retention for a coverage session. */
export function _setCoverageRetention(on: boolean): void {
  _retain = on
  if (!on) _retained.clear()
}
// Subscriber-callback identity → node id. Lets `getReactiveGraph()`
// resolve `_s` Set membership (anonymous `recompute`/`run` closures)
// back to graph nodes for edge extraction. A WeakMap so a disposed
// effect's closure doesn't keep its id mapping alive.
const _subId = new WeakMap<object, number>()

/** @internal — finalizer callback; prunes the record when a node is GC'd. */
export function _rdPrune(id: number): void {
  _byId.delete(id)
}

// FinalizationRegistry is baseline since Node 14.6 / all modern browsers
// / Bun — the same universal-availability assumption the codebase already
// makes for WeakRef. No env guard (avoids an uncoverable dead branch).
// PURE annotation: constructing the registry has no external side effects,
// so a production bundle where every `_finalizer.register` call site folded
// away (they're all `NODE_ENV`-gated) can DCE the registry + `_rdPrune`.
const _finalizer = /* @__PURE__ */ new FinalizationRegistry<number>(_rdPrune)

// Bounded fire ring buffer (Effects timeline). Same shape/rationale as
// reactive-trace.ts — fixed cap, primitives only, never grows.
const FIRE_CAP = 512
let _fireBuf: ReactiveFire[] | null = null
let _fireCount = 0
let _cascadeSeq = 0

const PREVIEW_MAX = 60

function preview(v: unknown): string {
  let s: string
  try {
    if (v === null) return 'null'
    if (v === undefined) return 'undefined'
    const t = typeof v
    if (t === 'string') s = JSON.stringify(v) as string
    else if (t === 'number' || t === 'boolean' || t === 'bigint') s = String(v)
    else if (t === 'function') s = `[Function ${(v as { name?: string }).name || 'anonymous'}]`
    else if (t === 'symbol') s = (v as symbol).toString()
    else if (Array.isArray(v)) s = `Array(${(v as unknown[]).length})`
    else {
      const ctor = (v as { constructor?: { name?: string } }).constructor?.name
      let keys: string[] = []
      try {
        keys = Object.keys(v as object).slice(0, 3)
      } catch {
        keys = []
      }
      s = `${ctor && ctor !== 'Object' ? `${ctor} ` : ''}{${keys.join(', ')}${keys.length === 3 ? ', …' : ''}}`
    }
  } catch {
    s = '[unstringifiable]'
  }
  return s.length > PREVIEW_MAX ? `${s.slice(0, PREVIEW_MAX)}…` : s
}

/**
 * The bounded value preview the graph uses (`ReactiveNode.value`): at most
 * 60 characters, never throws. Shared with `@pyreon/runtime-dom`'s devtools
 * hook so a prop and a signal read the same way. `''` in production.
 *
 * @internal
 */
export function _rdPreview(v: unknown): string {
  if (process.env.NODE_ENV !== 'production') return preview(v)
  return ''
}

/** Activate the bridge. Idempotent. Called when a devtools client attaches. */
export function activateReactiveDevtools(): void {
  _active = true
}

/**
 * Deactivate the bridge. Flips `_active = false` so the output methods return
 * empty. Does NOT clear the registry — that tracks the LIVE app state, which a
 * subsequent `activateReactiveDevtools()` should still see (the close + reopen
 * panel workflow). Dead nodes are pruned by the `FinalizationRegistry`.
 *
 * For test isolation, use `__resetReactiveDevtoolsForTesting()` instead.
 */
export function deactivateReactiveDevtools(): void {
  _active = false
}

/**
 * Test-only reset: drops the entire registry, fire buffer, and the
 * `_active` flag. NOT for production use — wipes the live-app state
 * tracked by always-on `_rdRegister`. Tests use this in `afterEach` so
 * one test's signals don't pollute the next test's graph.
 *
 * @internal
 */
export function __resetReactiveDevtoolsForTesting(): void {
  _active = false
  _byId.clear()
  _retained.clear()
  _fireBuf = null
  _fireCount = 0
  _cascadeSeq = 0
}

export function isReactiveDevtoolsActive(): boolean {
  return _active
}

// ── Instrumentation entry points (called from the hot paths, but only
//    after the existing prod gate; each is a no-op until activated) ──────

/**
 * Capture a deferred source-location handle from the user's call site. Returns
 * an opaque `{ err, skipFrames }` token — the expensive `.stack` formatting +
 * line parsing is deferred to `_resolveLoc(rec)` at the moment a devtools
 * consumer actually reads the location.
 *
 * Always-on in `__DEV__` (the caller-side `process.env.NODE_ENV` gate
 * tree-shakes it in production).
 *
 * Capture costs one `new Error()` allocation (~0.14us — the stack is captured
 * but NOT formatted). Read costs `.stack` access (~3-10us, much higher under
 * happy-dom + parallel-load CI with source-map resolution) and is paid only for
 * nodes whose loc is actually read. Most user signals pay nothing at all,
 * because `@pyreon/vite-plugin` injects `__sourceLocation` at build time and the
 * caller short-circuits before reaching this helper.
 */
export interface DeferredLocation {
  /** Marker brand to disambiguate from resolved `SourceLocation`. */
  __deferred: true
  err: Error
  skipFrames: number
}

export function _captureCallerLocation(skipFrames: number): DeferredLocation {
  // Capture ONLY the frames the lazy parser reads: this function's own frame,
  // the `skipFrames` framework frames above it, and the caller's frame. An
  // unformatted V8 Error keeps a call-site record per captured frame, and each
  // record holds that frame's FUNCTION — so the default 10 frames pinned up to
  // ten callers' closures (and every variable they close over) for as long as
  // the node lived. A 1,000-node flow kept nodes it had REMOVED reachable this
  // way, through a reconciler frame far above the call site. Fewer frames is
  // also a cheaper capture.
  const limit = Error.stackTraceLimit
  Error.stackTraceLimit = skipFrames + 2
  const err = new Error()
  Error.stackTraceLimit = limit
  return { __deferred: true, err, skipFrames }
}

/**
 * Eager-resolve a deferred location to a `SourceLocation` (or undefined
 * if the stack format isn't recognized). Used internally by the snapshot
 * APIs to lazily parse `.stack` on first read.
 *
 * @internal
 */
function resolveDeferred(d: DeferredLocation): SourceLocation | undefined {
  const raw = d.err.stack
  if (!raw) return undefined
  const lines = raw.split('\n')
  // V8 prepends "Error\n"; JSC doesn't. Detect and offset.
  const startIdx = lines[0] && lines[0].trim().startsWith('Error') ? 1 : 0
  // Skip past _captureCallerLocation's own frame (always +1) + caller's
  // depth. Plus an additional +1 because the Error was allocated INSIDE
  // _captureCallerLocation in the deferred path, so the frame depth from
  // the user's call site is one deeper than the original synchronous
  // form's contract.
  const target = lines[startIdx + 1 + d.skipFrames]
  if (!target) return undefined
  return parseStackLine(target)
}

/**
 * Resolve a record's loc — returns the cached value, or parses the
 * deferred Error on first read and memoizes the result.
 *
 * @internal
 */
function _resolveLoc(rec: NodeRec): SourceLocation | undefined {
  // Already resolved (success or definitively-failed): return cached.
  if (rec.loc !== undefined) return rec.loc ?? undefined
  // No deferred handle to resolve.
  const node = rec.ref.deref()
  const pending = node ? _pendingLoc.get(node) : undefined
  if (!pending) return undefined
  const parsed = resolveDeferred({
    __deferred: true,
    err: pending.err,
    skipFrames: pending.skip,
  })
  // Cache the result (or `null` for failed parse — distinguishes from
  // "not yet resolved" undefined). Drop the Error so it's GC-eligible.
  rec.loc = parsed ?? null
  _pendingLoc.delete(node!)
  return parsed
}

/** @internal — exported for unit testing across runtimes. */
export function _parseStackLine(line: string): SourceLocation | undefined {
  return parseStackLine(line)
}

function parseStackLine(line: string): SourceLocation | undefined {
  // V8 parenthesized form: "    at fnName (file:line:col)"
  const v8Paren = line.match(/\(([^()]+):(\d+):(\d+)\)\s*$/)
  if (v8Paren && v8Paren[1] && v8Paren[2] && v8Paren[3]) {
    const file = v8Paren[1]
    const lineN = Number.parseInt(v8Paren[2], 10)
    const col = Number.parseInt(v8Paren[3], 10)
    if (Number.isFinite(lineN) && Number.isFinite(col)) return { file, line: lineN, col }
  }
  // V8 anonymous form: "    at file:line:col"
  const v8Bare = line.match(/at\s+([^\s()]+):(\d+):(\d+)\s*$/)
  if (v8Bare && v8Bare[1] && v8Bare[2] && v8Bare[3]) {
    const file = v8Bare[1]
    const lineN = Number.parseInt(v8Bare[2], 10)
    const col = Number.parseInt(v8Bare[3], 10)
    if (Number.isFinite(lineN) && Number.isFinite(col)) return { file, line: lineN, col }
  }
  // JSC / SpiderMonkey form: "fnName@file:line:col"
  const jsc = line.match(/@([^@\s]+):(\d+):(\d+)\s*$/)
  if (jsc && jsc[1] && jsc[2] && jsc[3]) {
    const file = jsc[1]
    const lineN = Number.parseInt(jsc[2], 10)
    const col = Number.parseInt(jsc[3], 10)
    if (Number.isFinite(lineN) && Number.isFinite(col)) return { file, line: lineN, col }
  }
  return undefined
}

/**
 * Register a signal/computed/effect node. `host` is the object carrying
 * the `_s` subscriber Set (the signal read fn itself, or a computed's
 * internal host). `sub` is the notify closure (`recompute`/`run`) whose
 * identity appears in upstream `_s` Sets — used to resolve edges.
 *
 * Always-on in __DEV__ (the caller guards on NODE_ENV — tree-shaken in
 * prod). Independent of `_active` so a devtools panel attached AFTER
 * the app mounted sees the full live graph. The `loc` is captured by
 * the caller via `_captureCallerLocation()`, which IS `_active`-gated
 * (stack parsing is the expensive part) — pre-activate signals get
 * `undefined` loc unless the vite plugin's build-time injection
 * provided one.
 *
 * @internal
 */
export function _rdRegister(
  node: object,
  kind: ReactiveNodeKind,
  host: SubscriberHostLike | null,
  sub: object | null,
  label: string | undefined,
  loc?: SourceLocation | DeferredLocation,
): number | undefined {
  const id = _nextId++
  // Distinguish resolved-loc (build-time injected, `{file, line, col}`)
  // from deferred-loc (runtime fallback, `{__deferred, err, skipFrames}`).
  // The deferred form stashes the Error for lazy parse on first read.
  const isDeferred = !!loc && (loc as DeferredLocation).__deferred === true
  _byId.set(id, {
    id,
    kind,
    label,
    ref: new WeakRef(node),
    hostRef: host ? new WeakRef(host) : null,
    fires: 0,
    lastFire: null,
    cascade: -1,
    loc: isDeferred ? undefined : (loc as SourceLocation | undefined),
  })
  if (isDeferred) {
    _pendingLoc.set(node, { err: (loc as DeferredLocation).err, skip: (loc as DeferredLocation).skipFrames })
  }
  if (sub) _subId.set(sub, id)
  if (_ownerReader !== null) {
    const owner = _ownerReader()
    if (owner !== null) {
      const ids = _scopeNodes.get(owner)
      if (ids === undefined) _scopeNodes.set(owner, [id])
      else ids.push(id)
    }
  }
  // During a coverage session, pin the node so it can't be GC-pruned before
  // the snapshot — a complete denominator needs every node created in the
  // window, including ones whose component has since unmounted.
  if (_retain) _retained.add(node)
  _finalizer.register(node, id)
  // Stash the id on the node so fire events correlate in O(1). Every node
  // we register is a framework-created function/closure (signal/computed
  // `read`, effect `run`) — always extensible, so defineProperty cannot
  // throw here; no defensive try/catch (it would be an uncoverable dead
  // branch).
  Object.defineProperty(node, '__pxRdId', {
    value: id,
    enumerable: false,
    configurable: true,
  })
  return id
}

/**
 * Read the reactive-graph node id stashed on a signal / computed callable or
 * `effect()` handle (`__pxRdId`). Returns `undefined` for a non-reactive value
 * or a production build (where the registry is tree-shaken). The public,
 * name-stable accessor `@pyreon/testing`'s reactive matchers target — so they
 * never reach for the internal property directly.
 */
export function _rdNodeId(x: unknown): number | undefined {
  const id = (x as { __pxRdId?: unknown } | null | undefined)?.__pxRdId
  return typeof id === 'number' ? id : undefined
}

/**
 * Record that a node fired (signal write / computed recompute / effect
 * run). Bumps counters + appends to the bounded fire buffer.
 *
 * Always-on in __DEV__. The bounded ring buffer (`FIRE_CAP=512`) caps
 * memory regardless of how long the app has been running before a
 * devtools client attaches — old fires age out naturally as new ones
 * arrive.
 *
 * **Deferred-EWMA contract.** The expensive EWMA rate (`Math.exp` per
 * fire) used to be maintained eagerly here — fine when devtools was
 * opt-in, structurally inappropriate now that recording is always-on
 * in `__DEV__`. A 60Hz animation signal would burn 60 `Math.exp` calls
 * per second whether or not a devtools panel was attached. The rate is
 * now reconstructed at read time in `getFireSummaries` from the bounded
 * ring buffer (same recurrence-unfold equivalence — see the comment on
 * the reconstruction loop). Capture stays bump-counter + ring-write
 * only: no float ops, no branches per fire.
 *
 * @internal
 */
export function _rdRecordFire(node: object): void {
  const id = (node as { __pxRdId?: number }).__pxRdId
  if (id === undefined) return
  const rec = _byId.get(id)
  const ts =
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now()
  if (rec) {
    rec.fires++
    rec.lastFire = ts
    // A signal fire ROOTS a new synchronous cascade; derived/effect fires
    // belong to the one in flight. (A multi-write `batch` advances the seq
    // per write — downstream fires stamp with the LATEST write, which is the
    // most-recent cause and still walks to a root. See ReactiveFire.cascade.)
    if (rec.kind === 'signal') _cascadeSeq++
    rec.cascade = _cascadeSeq
  }
  if (_fireBuf === null) _fireBuf = new Array<ReactiveFire>(FIRE_CAP)
  _fireBuf[_fireCount % FIRE_CAP] = { id, ts, cascade: _cascadeSeq }
  _fireCount++
}

// ── DOM bindings ─────────────────────────────────────────────────────────
//
// Compiled templates update the DOM through three reactivity primitives, and
// every binding helper in `@pyreon/runtime-dom` lowers to one of them:
//
//   - `renderEffect(fn)` — tracked, re-verifies its deps on each re-run
//   - `_bind(fn)`        — tracked once, static deps (the compiler's default)
//   - `source.direct(u)` — an updater in the source's `_d1`/`_d` slot, no
//                          tracking at all (`_bindText` / `_bindDirect`)
//
// Each LIVE binding (one whose first run subscribed to something — a dead
// binding can never re-run, so it is not a reactive edge) registers as an
// `effect` node. Its mount run counts as fire 1 WITHOUT a ring-buffer entry
// (mounting 10k rows must not flush the Activity timeline); every re-run
// records a full fire. So `fires` reads the same for every effect-kind node:
// 1 + the number of reactive re-runs, which is what coverage's `ran-once`
// threshold assumes.
//
// What the binding WRITES is captured cheaply and formatted lazily:
//   - The DOM setters (`_setAttr`, `_setClass`, …) call `_rdNoteTarget` in dev.
//     It writes only while a binding's FIRST run is open (`_rdOpenBindingFrame`):
//     the first write names the binding, and every written node is linked to it
//     (`_rdTargetBindings`) once it registers. A re-run pays one integer compare.
//   - Helpers whose kind the setters cannot see (a text node, a child subtree,
//     a list) label their binding afterwards with `_rdLabelBinding`.
// The record stores the tag and key as primitive strings — never the element —
// so the registry cannot keep a detached DOM tree alive. The written nodes are
// held only while the first run is open (and by `_bfLastW` until the next
// frame opens); the lasting link is the node-keyed WeakMap `_targetBindings`.

/**
 * The binding-label frame. `depth > 0` while some binding's first run is open;
 * `kind === null` until the first DOM setter inside it reports a target. Nested
 * first runs (a binding that mounts a subtree whose bindings run their own
 * first runs) save the outer frame on `_bfSaved` and restore it on close.
 *
 * Leak class A (position-based pop) does not apply: a first run is synchronous
 * and every open is paired with a close in a `finally` in the same call frame
 * (`renderEffect`, `_bind`, `_bindDirect`), so closes are strictly LIFO and no
 * reactive boundary can interleave them. Entries are five per nesting level
 * (three primitive strings, the binding's run and the frame's written-node
 * record), and the stack is truncated whenever the outermost frame closes. The
 * written-node record is capped at `MAX_FRAME_ELS` nodes, so a frame a throwing
 * first run left open (see `renderEffect`) pins a bounded number of nodes,
 * never a growing list. Dev only.
 */
const _bf: {
  depth: number
  kind: ReactiveBindingKind | null
  target: string | undefined
  key: string | undefined
  /** The run of the tracked binding this frame brackets (`null` for an untracked one). */
  owner: object | null
  w: FrameWrites | null
} = { depth: 0, kind: null, target: undefined, key: undefined, owner: null, w: null }
const _bfSaved: (ReactiveBindingKind | string | object | undefined | null)[] = []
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

// What the most recently CLOSED frame captured, consumed by the
// `_rdRegisterBinding` call that immediately follows the close (the binding
// primitives close in a `finally` and register on the next statement). Held
// here rather than in a local so the primitives' production code carries no
// extra variable — both sites fold away.
let _bfLast: BindingTarget | null = null
// The nodes the most recently closed frame wrote, consumed with `_bfLast`. A
// dead binding never registers, so its record is dropped when the next frame
// opens instead of waiting for a consumer.
let _bfLastW: FrameWrites | null = null

function linkLastWrites(id: number | undefined): void {
  const w = _bfLastW
  _bfLastW = null
  if (w === null || id === undefined) return
  // One node: the binding's live upstream edges are its sources.
  if (w.els.length === 1) {
    linkTarget(w.els[0] as object, id, null)
    return
  }
  for (let i = 0; i < w.els.length; i++)
    linkTarget(w.els[i] as object, id, w.segs[i] ?? null, w.kinds[i], w.keys[i])
}

/** What a binding's first run wrote, as captured by the frame. */
export interface BindingTarget {
  kind: ReactiveBindingKind
  target: string | undefined
  key: string | undefined
}

function tagOf(el: { localName?: string; parentNode?: unknown } | null | undefined): string | undefined {
  if (el == null) return undefined
  // A Text node has no `localName`; report the element that holds it.
  if (typeof el.localName === 'string') return el.localName
  const p = el.parentNode as { localName?: string } | null | undefined
  return typeof p?.localName === 'string' ? p.localName : undefined
}

/**
 * @internal — open the label frame around a binding's first run. Dev only.
 * `owner` is the tracked binding's run (`renderEffect`, `_bind`); the reads it
 * collects are split by the node each setter writes. Omitted for an untracked
 * binding (`_bindDirect`, a selector updater).
 */
export function _rdOpenBindingFrame(owner?: object): void {
  // Dev-block guard on every helper `@pyreon/runtime-dom` imports: the package
  // entry re-exports them, and an exported body would otherwise keep the
  // registry machinery in a production bundle of that entry (see
  // `getReactiveGraph`). All their call sites are dev-gated already.
  if (process.env.NODE_ENV !== 'production') {
    if (_bf.depth > 0) _bfSaved.push(_bf.kind, _bf.target, _bf.key, _bf.owner, _bf.w)
    _bf.depth++
    _bf.kind = null
    _bf.target = undefined
    _bf.key = undefined
    _bf.owner = owner ?? null
    _bf.w = null
    _bfLastW = null
  }
}

/**
 * @internal — close the frame opened by `_rdOpenBindingFrame` and return what
 * the first run wrote (`null` when it wrote nothing through a DOM setter).
 */
export function _rdCloseBindingFrame(): BindingTarget | null {
  if (process.env.NODE_ENV !== 'production') {
    if (_bf.depth === 0) {
      // A close without a matching open. Going negative would make every later
      // frame look closed (`depth === 0` checks) and silently stop labelling.
      console.warn('[Pyreon] internal: reactive-devtools binding frame closed without an open; ignored.')
      return null
    }
    const out: BindingTarget | null =
      _bf.kind === null ? null : { kind: _bf.kind, target: _bf.target, key: _bf.key }
    _bfLast = out
    _bfLastW = _bf.w
    _lastDirect = null
    _bf.depth--
    if (_bf.depth > 0) {
      _bf.w = _bfSaved.pop() as FrameWrites | null
      _bf.owner = _bfSaved.pop() as object | null
      _bf.key = _bfSaved.pop() as string | undefined
      _bf.target = _bfSaved.pop() as string | undefined
      _bf.kind = _bfSaved.pop() as ReactiveBindingKind | null
    } else {
      _bf.kind = null
      _bf.target = undefined
      _bf.key = undefined
      _bf.owner = null
      _bf.w = null
      // Back at the outermost frame the saved stack is empty by construction;
      // truncating anyway bounds it even if a caller ever broke the pairing.
      _bfSaved.length = 0
    }
    return out
  }
  return null
}

/**
 * The source ids the frame's owner read since the previous write, or `null`
 * when the frame is untracked or the current tracking frame is not its owner.
 */
function readsSinceLastWrite(w: FrameWrites): number[] | null {
  const t = _trackFrame
  if (_bf.owner === null || t === null || t.e !== _bf.owner || t.d === null) return null
  const deps = t.d
  const ids: number[] = []
  for (let j = w.cut; j < deps.length; j++) {
    const id = (deps[j] as { __pxRdId?: number } | null)?.__pxRdId
    if (id !== undefined && !ids.includes(id)) ids.push(id)
  }
  w.cut = deps.length
  return ids
}

/**
 * @internal — a DOM setter reports what it writes. Recorded only inside an
 * open binding frame: the first write names the binding, and every written
 * node is kept for `_rdTargetBindings` (a combined `_bind` writes several
 * elements). Called from `@pyreon/runtime-dom` behind its dev gate.
 */
export function _rdNoteTarget(el: object | string | null, kind: ReactiveBindingKind, key?: string): void {
  if (process.env.NODE_ENV !== 'production') {
    if (_bf.depth === 0) return
    if (typeof el === 'object' && el !== null) {
      let w = _bf.w
      if (w === null) w = _bf.w = { els: [], segs: [], kinds: [], keys: [], cut: 0 }
      const seg = readsSinceLastWrite(w)
      const at = w.els.lastIndexOf(el)
      if (at !== -1) {
        // The same node written again (two setters on one element): merge.
        const prev = w.segs[at]
        if (prev != null && seg !== null) {
          for (const id of seg) if (!prev.includes(id)) prev.push(id)
        } else w.segs[at] = null
      } else if (w.els.length < MAX_FRAME_ELS) {
        w.els.push(el)
        w.segs.push(seg)
        w.kinds.push(kind)
        w.keys.push(key)
      }
    }
    if (_bf.kind !== null) return
    _bf.kind = kind
    _bf.target = typeof el === 'string' ? el : tagOf(el as { localName?: string } | null)
    _bf.key = key
  }
}

/**
 * @internal — register a LIVE `renderEffect` / `_bind` after its first run.
 * `run` is both the node and the subscriber identity. The mount run counts as
 * fire 1 (counter only, see the section header).
 */
export function _rdRegisterBinding(
  run: object,
  loc: SourceLocation | DeferredLocation | undefined,
  dflt?: ReactiveBindingKind,
): void {
  if (process.env.NODE_ENV !== 'production') {
    const target = _bfLast
    _bfLast = null
    const id = _rdRegister(run, 'effect', null, run, undefined, loc)
    linkLastWrites(id)
    const rec = _byId.get(id as number) as NodeRec
    rec.fires = 1
    if (target !== null) {
      rec.binding = target.kind
      rec.target = target.target
      rec.key = target.key
    } else if (dflt !== undefined) rec.binding = dflt
  }
}

// Raw direct updater → its instrumented wrapper. Keyed by the updater so that
// subscribing the SAME function twice (to one source or several) yields the
// same wrapper, exactly as the raw function would be one entry in production:
// `_d` is a Set, so a per-call wrapper would make a duplicate subscription run
// twice in dev and once in prod. A WeakMap entry is an ephemeron — the
// wrapper closing over its own key does not keep either alive.
const _directWrap = /* @__PURE__ */ new WeakMap<object, () => void>()

/**
 * @internal — instrument a `direct()` updater. Returns the function to store
 * in the source's `_d1`/`_d` slot: a wrapper that records each notification
 * as a fire, registered once as an `effect` node. Called by `signal.direct` /
 * `computed.direct` behind the dev gate; production stores the raw updater.
 */
export function _rdDirect(updater: () => void): () => void {
  let w = _directWrap.get(updater)
  if (w === undefined) {
    const wrapped = (): void => {
      _rdRecordFire(wrapped)
      updater()
    }
    // fires = 0: `direct()` itself runs nothing. A binding helper that wrote
    // the initial value (`_bindText`, `_bindDirect`) counts that mount run when
    // it labels the node; a plain `direct()` subscriber (`@pyreon/table`) has
    // no mount run to claim.
    _rdRegister(wrapped, 'effect', null, wrapped, undefined, undefined)
    _directWrap.set(updater, wrapped)
    w = wrapped
  }
  _lastDirect = w
  return w
}

// The wrapper the most recent `direct()` call stored. `_bindDirect` reads it on
// the line after its `source.direct(…)` call (`_rdLabelDirect`) instead of
// holding the updater in a local, which would change its production shape.
// Cleared whenever a label frame closes, so a `direct()` implementation that
// is not Pyreon's (no wrapper) can never inherit an earlier call's node.
let _lastDirect: object | null = null

/**
 * @internal — label the node of the `direct()` subscription `_bindDirect` just
 * made: kind from the label frame that closed around its initial write (or
 * `dom` when no setter reported one), fire 1 for that initial write, the
 * location `loc` frames above the caller, and the returned disposer tagged so
 * a caller (the rocketstyle collapse) can relabel it.
 */
export function _rdLabelDirect(
  dispose: object,
  loc: number | null,
  kind?: ReactiveBindingKind,
  el?: object | null,
): void {
  if (process.env.NODE_ENV !== 'production') {
    const w = _lastDirect
    // An explicit kind means the caller did not open a frame, so `_bfLast` is
    // some earlier binding's and must not be read.
    const target = kind === undefined ? _bfLast : null
    if (kind !== undefined) _bfLastW = null
    _lastDirect = null
    _bfLast = null
    if (w === null) {
      _bfLastW = null
      return
    }
    linkLastWrites((w as { __pxRdId?: number }).__pxRdId)
    _rdTagHandle(dispose, w)
    _rdLabelBinding(
      dispose,
      kind ?? target?.kind ?? 'dom',
      kind !== undefined ? (el ?? null) : (target?.target ?? null),
      kind !== undefined ? undefined : target?.key,
      loc === null ? null : loc + 1,
      true,
    )
  }
}

// Raw selector updater → its instrumented wrapper (same ephemeron rationale
// as `_directWrap`: one wrapper per function keeps production Set semantics).
const _selectorWrap = /* @__PURE__ */ new WeakMap<object, (m: boolean) => void>()

/**
 * @internal — instrument a `createSelector(...).subscribe(key, updater)`
 * updater. That channel bypasses every subscriber slot (the selector's source
 * effect calls the updater directly), so the node records its upstream
 * explicitly. The first call is the mount run: it runs inside a label frame
 * (`_setClass` inside a compiled row names it) and counts as fire 1; later
 * calls are fires. Called by `createSelector` behind the dev gate.
 */
export function _rdSelectorUpdater(
  updater: (m: boolean) => void,
  upstream: object,
): (m: boolean) => void {
  let w = _selectorWrap.get(updater)
  if (w === undefined) {
    let mounted = false
    const wrapped = (m: boolean): void => {
      if (mounted) {
        _rdRecordFire(wrapped)
        updater(m)
        return
      }
      mounted = true
      _rdOpenBindingFrame()
      try {
        updater(m)
      } finally {
        const t = _rdCloseBindingFrame()
        linkLastWrites((wrapped as { __pxRdId?: number }).__pxRdId)
        const rec = _byId.get((wrapped as { __pxRdId?: number }).__pxRdId as number)
        if (rec !== undefined) {
          rec.fires = 1
          rec.binding = t?.kind ?? 'dom'
          rec.target = t?.target
          rec.key = t?.key
        }
      }
    }
    _rdRegister(wrapped, 'effect', null, wrapped, undefined, undefined)
    const rec = _byId.get((wrapped as { __pxRdId?: number }).__pxRdId as number)
    if (rec !== undefined) rec.upstream = (upstream as { __pxRdId?: number }).__pxRdId
    _selectorWrap.set(updater, wrapped)
    w = wrapped
  }
  return w
}

/**
 * @internal — label a binding after the fact, for helpers whose kind the DOM
 * setters cannot report (text nodes, child subtrees, lists). `handle` is what
 * the helper holds: the disposer `renderEffect` / `_bind` returned, the
 * `Effect` an `effect()` returned, or the raw updater it passed to
 * `direct()`. A dead binding (`_noopDispose`) carries no id and is ignored.
 *
 * `kind === null` keeps whatever the first run's DOM setter reported (`dom`
 * when none did) and only applies `loc`. `mounted` counts the helper's own
 * initial write as fire 1 for a `direct()` node, which starts at 0. `el` is the element (or text node) written, or its tag.
 *
 * `loc`: `undefined` keeps the creation site captured at registration, `null`
 * drops it (the binding was created inside the framework, so that site would
 * point at runtime-dom, not at the user's code), and a number captures a new
 * one that many frames above the CALLER of this function (`1` = the caller's
 * caller — for `_bindText`, the compiled template that emitted it). The capture
 * is the usual deferred one: an `Error` now, the `.stack` parse on first read.
 */
export function _rdLabelBinding(
  handle: object,
  kind: ReactiveBindingKind | null,
  el: object | string | null,
  key: string | undefined,
  loc: number | null | undefined,
  mounted = false,
): void {
  if (process.env.NODE_ENV !== 'production') {
    let id = (handle as { __pxRdId?: number }).__pxRdId
    if (id === undefined) id = (_directWrap.get(handle) as { __pxRdId?: number } | undefined)?.__pxRdId
    if (id === undefined) return
    const rec = _byId.get(id)
    if (rec === undefined) return
    if (typeof el === 'object' && el !== null) linkTarget(el, id, null)
    // The helper wrote the initial value itself (a `direct()` subscription
    // only records later notifications), so that mount run is fire 1.
    if (mounted && rec.fires === 0) rec.fires = 1
    if (kind !== null) {
      rec.binding = kind
      rec.target = typeof el === 'string' ? el : tagOf(el as { localName?: string } | null)
      rec.key = key
    } else if (rec.binding === undefined) {
      // Labelling marks it a DOM binding even when no setter named the write.
      rec.binding = 'dom'
    }
    if (loc === undefined) return
    const node = rec.ref.deref()
    if (node !== undefined) _pendingLoc.delete(node)
    if (loc === null) {
      rec.loc = null
      return
    }
    // +1 skips this function's own frame: `loc` counts from the helper that
    // called us, so `1` is that helper's caller (the compiled template).
    const d = _captureCallerLocation(loc + 1)
    rec.loc = undefined
    if (node !== undefined) _pendingLoc.set(node, { err: d.err, skip: d.skipFrames })
  }
}

/**
 * @internal — mirror `node`'s graph id onto the handle a binding helper
 * returns (its disposer), so `_rdLabelBinding(handle, …)` can find the record.
 * Never called with `_noopDispose`: only LIVE bindings register.
 */
export function _rdTagHandle(handle: object, node: object): void {
  Object.defineProperty(handle, '__pxRdId', {
    value: (node as { __pxRdId?: number }).__pxRdId,
    enumerable: false,
    configurable: true,
  })
}

/**
 * @internal — remove a binding's node outright, for a binding the runtime
 * created and then discarded as an implementation detail (the accessor-child
 * dispatcher that hands a structural value to `<For>`-grade machinery). Left
 * registered it would read as a binding that ran once and never again —
 * permanently, while a coverage session pins it.
 */
export function _rdDropBinding(handle: object): void {
  if (process.env.NODE_ENV !== 'production') {
    const id = (handle as { __pxRdId?: number }).__pxRdId
    if (id === undefined) return
    const rec = _byId.get(id)
    if (rec === undefined) return
    _byId.delete(id)
    const node = rec.ref.deref()
    if (node !== undefined) _retained.delete(node)
  }
}

/**
 * @internal — name the element of every `kind` binding subscribed to
 * `source`, once that element exists. For a binding created before its element
 * (the styler's class binding, whose first run happens before the ref
 * attaches, and whose tag may be a component rather than a DOM tag), the
 * first-run frame cannot see the element. The caller reports it when it
 * attaches, through the source the binding reads, so it never has to hold the
 * binding's disposer in a production variable. Only bindings already of `kind`
 * are touched, so another subscriber of the same source is left alone.
 */
export function _rdLabelSubscribers(source: object, kind: ReactiveBindingKind, el: object | null): void {
  if (process.env.NODE_ENV !== 'production') {
    const host = source as Partial<SubscriberHostLike>
    const tier2 = host._s ?? null
    const subs: (() => void)[] = []
    if (host._s1) subs.push(host._s1)
    if (tier2 !== null) {
      if (typeof tier2 === 'function') subs.push(tier2)
      else for (const f of tier2) subs.push(f)
    }
    const tag = tagOf(el as { localName?: string } | null)
    for (const sub of subs) {
      const id = resolveSubId(sub)
      const rec = id === undefined ? undefined : _byId.get(id)
      if (rec !== undefined && rec.binding === kind) {
        rec.target = tag
        if (el !== null) linkTarget(el, rec.id, null)
      }
    }
  }
}

/** @internal — number of records the registry holds (live or awaiting the finalizer). Tests only. */
export function _rdRegistrySize(): number {
  if (process.env.NODE_ENV !== 'production') return _byId.size
  return 0
}

const BINDING_VERB: Record<ReactiveBindingKind, string> = {
  dom: 'dom',
  text: 'text',
  attr: 'attr',
  class: 'class',
  style: 'style',
  prop: 'prop',
  child: 'child',
  list: 'list',
}

/**
 * Display name, derived at READ time so registration never formats a string:
 * an explicit label (signals), else `aria-busy on <div>` / `text in <span>` /
 * `child of <ul>` for a DOM binding, else the synthetic `kind#id`.
 */
function recName(rec: NodeRec): string {
  if (rec.label !== undefined) return rec.label
  const b = rec.binding
  if (b !== undefined) {
    const what = rec.key ?? BINDING_VERB[b]
    if (rec.target === undefined) return `${what}#${rec.id}`
    const prep = b === 'text' ? 'in' : b === 'child' || b === 'list' ? 'of' : 'on'
    return `${what} ${prep} <${rec.target}>`
  }
  return `${rec.kind}#${rec.id}`
}

// ── Snapshot API (consumed by the devtools hook) ─────────────────────────

function resolveSubId(sub: () => void): number | undefined {
  const direct = (sub as { __pxRdId?: number }).__pxRdId
  if (direct !== undefined) return direct
  return _subId.get(sub)
}

/**
 * Fresh snapshot of the live reactive graph. Edges are recomputed from
 * each live node's current subscriber Set — always consistent with the
 * framework's real subscription state, no incremental drift.
 *
 * Returns `{nodes: [], edges: []}` when no devtools client has called
 * `activateReactiveDevtools()` (so non-attached consumers see nothing
 * even though the registry is always-on in __DEV__).
 */
export function getReactiveGraph(): ReactiveGraph {
  // Dev-block guard (NOT an early prod-return): the registry only fills under
  // dev gates (`_rdRegister` call sites are `NODE_ENV`-gated), so this is
  // provably `{[], []}` in a production build. Wrapping the body in the dev
  // branch lets the bundler drop it AT PARSE TIME — including the symbol
  // references that would otherwise pin the registry/stack-parse machinery.
  // (An early `if (prod) return` leaves the tail dead only at MINIFY time,
  // after symbol-usage analysis — the machinery survives tree-shaking.)
  if (process.env.NODE_ENV !== 'production') {
    if (!_active) return { nodes: [], edges: [] }
    const nodes: ReactiveNode[] = []
    const edges: ReactiveEdge[] = []
    for (const rec of _byId.values()) {
      const node = rec.ref.deref()
      if (!node) continue
      const host = rec.hostRef?.deref() ?? null
      // Two-tier tracking storage: the sole subscriber lives in the `_s1`
      // inline slot and never reaches `_s`, so BOTH tiers must be walked or a
      // single-subscriber source (the overwhelmingly common shape) would report
      // zero subscribers and contribute no edges.
      const s1 = host?._s1 ?? null
      const tier2 = host?._s ?? null
      // Second tier: a function is the second inline subscriber, a Set the promoted store.
      const subs: Iterable<() => void> | null =
        tier2 === null ? null : typeof tier2 === 'function' ? [tier2] : tier2
      // Direct updaters (`_bindText` / `_bindDirect`) live in their own pair of
      // slots. Skipping them reported a signal shown only through compiled text
      // as having no subscribers at all (an `orphan-signal` false positive).
      const d1 = host?._d1 ?? null
      const d = host?._d ?? null
      const subCount =
        (s1 !== null ? 1 : 0) +
        (tier2 === null ? 0 : typeof tier2 === 'function' ? 1 : tier2.size) +
        (d1 !== null ? 1 : 0) +
        (d === null ? 0 : d.size)
      // `preview()` is total (its own try/catch returns '[unstringifiable]'),
      // and `_v` on our registered nodes is a plain property (signal) or a
      // getter that never throws (computed's getter routes errors through
      // `_errorHandler` and returns the stale value). No defensive wrapper
      // here — it would be an uncoverable dead branch.
      const valueStr = rec.kind === 'effect' ? '' : preview((node as { _v?: unknown })._v)
      // Resolve the deferred loc on first read — most apps never reach
      // this branch for the bulk of their signals, so the expensive
      // `.stack` formatting cost is paid only for nodes the consumer
      // actually inspects.
      const resolvedLoc = _resolveLoc(rec)
      const out: ReactiveNode = {
        id: rec.id,
        kind: rec.kind,
        name: recName(rec),
        value: valueStr,
        subscribers: subCount,
        fires: rec.fires,
        lastFire: rec.lastFire,
        ...(resolvedLoc ? { loc: resolvedLoc } : {}),
      }
      if (rec.binding !== undefined) {
        out.binding = rec.binding
        if (rec.target !== undefined) out.target = rec.target
        if (rec.key !== undefined) out.key = rec.key
      }
      nodes.push(out)
      if (s1 !== null) {
        const to = resolveSubId(s1)
        if (to !== undefined) edges.push({ from: rec.id, to })
      }
      if (subs) {
        for (const cb of subs) {
          const to = resolveSubId(cb)
          if (to !== undefined) edges.push({ from: rec.id, to })
        }
      }
      // An explicitly recorded upstream (a selector `.subscribe()` updater).
      if (rec.upstream !== undefined) {
        const up = _byId.get(rec.upstream)
        if (up !== undefined && up.ref.deref() !== undefined) edges.push({ from: rec.upstream, to: rec.id })
      }
      if (d1 !== null) {
        const to = resolveSubId(d1)
        if (to !== undefined) edges.push({ from: rec.id, to })
      }
      if (d !== null) {
        for (const cb of d) {
          const to = resolveSubId(cb)
          if (to !== undefined) edges.push({ from: rec.id, to })
        }
      }
    }
    return { nodes, edges }
  }
  return { nodes: [], edges: [] }
}

/**
 * Aggregate fire counts by source-location — powers Live Program Inlay
 * Hints. Walks the live node registry, keys each node by its captured
 * `loc`, and returns one summary per unique `file:line:col`. Nodes
 * without a captured location are skipped (their fires are still
 * visible via `getReactiveGraph()` and `getReactiveFires()` for the
 * existing graph / timeline surfaces).
 *
 * Returns a fresh array, JSON-serializable, safe to ship across the
 * devtools-host bridge or to write into an LSP cache file.
 */
export function getFireSummaries(): FireSummary[] {
  // Prod early-return — see getReactiveGraph (fires are only recorded in dev).
  // Dev-block guard — see getReactiveGraph for why this wraps the body
  // instead of early-returning (parse-time DCE of the pinned machinery).
  if (process.env.NODE_ENV !== 'production') {
    if (!_active) return []
    const byKey = new Map<string, FireSummary>()
    // Snapshot "now" once per call — decay-at-read uses a consistent timestamp
    // for all nodes, so two locations firing at the same rate show the same
    // rate1s value even if iteration walks them in different orders.
    const nowTs =
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now()
    // Build a one-pass per-id EWMA accumulator from the ring buffer. The
    // pre-deferred algorithm maintained `rec.rate1s` incrementally on every
    // fire via the recurrence `r_n = r_{n-1} * exp(-dt/TAU) + 1`; unfolded,
    // that's `sum over i of exp(-(t_n - t_i) / TAU)`. Decaying-at-read to
    // `now` then yields `sum over i of exp(-(now - t_i) / TAU)` — which is
    // exactly what this loop computes by summing `exp(-(now - ts) / TAU)`
    // over every fire timestamp for the id. Mathematically identical to the
    // pre-fix value (within FP rounding), modulo fires older than the
    // 512-entry ring buffer's window — fires older than ~5×TAU contribute
    // <0.7% of their original weight, and 512 fires in <5s implies >100Hz
    // (the only regime where buffer eviction can matter); structurally
    // bounded undercount in the extreme case, identical at typical rates.
    const ratesById = new Map<number, number>()
    if (_fireBuf !== null && _fireCount > 0) {
      const visible = _fireCount <= FIRE_CAP ? _fireCount : FIRE_CAP
      const start = _fireCount <= FIRE_CAP ? 0 : _fireCount % FIRE_CAP
      for (let i = 0; i < visible; i++) {
        const e = _fireBuf[(start + i) % FIRE_CAP]
        if (!e) continue
        const contrib = Math.exp(-(nowTs - e.ts) / LPIH_RATE_TAU_MS)
        const prev = ratesById.get(e.id)
        ratesById.set(e.id, (prev ?? 0) + contrib)
      }
    }
    for (const rec of _byId.values()) {
      if (!rec.ref.deref()) continue
      // Resolve deferred loc on demand. `_resolveLoc` returns undefined
      // for nodes whose stack parse failed (or who never had a captured
      // location) — those are skipped from the summary, same as pre-fix.
      const loc = _resolveLoc(rec)
      if (!loc) continue
      const k = `${loc.file}:${loc.line}:${loc.col}`
      const decayedRate = ratesById.get(rec.id) ?? 0
      const existing = byKey.get(k)
      if (existing) {
        existing.count += rec.fires
        // Sum rates at same location (e.g. two distinct signals on one
        // line via destructuring). Latest-fire wins for kind / lastFire.
        existing.rate1s += decayedRate
        if (
          rec.lastFire !== null &&
          (existing.lastFire === null || rec.lastFire > existing.lastFire)
        ) {
          existing.lastFire = rec.lastFire
          existing.kind = rec.kind
        }
      } else {
        byKey.set(k, {
          loc,
          count: rec.fires,
          lastFire: rec.lastFire,
          kind: rec.kind,
          rate1s: decayedRate,
        })
      }
    }
    return [...byKey.values()]
  }
  return []
}

/** Bounded recent-fire timeline (oldest → newest). Fresh copy. */
export function getReactiveFires(): ReactiveFire[] {
  // Prod early-return — see getReactiveGraph (fires are only recorded in dev).
  if (process.env.NODE_ENV === 'production') return []
  if (!_active) return []
  if (_fireBuf === null || _fireCount === 0) return []
  if (_fireCount <= FIRE_CAP) return _fireBuf.slice(0, _fireCount)
  const start = _fireCount % FIRE_CAP
  const out: ReactiveFire[] = []
  for (let i = 0; i < FIRE_CAP; i++) {
    const e = _fireBuf[(start + i) % FIRE_CAP]
    if (e) out.push(e)
  }
  return out
}

// ── "Why did this update?" — causal chain reconstruction ─────────────────────
//
// No other framework can answer "why did this node just update?" at the source
// line. Pyreon can, because it holds BOTH a precise dependency graph
// (`getReactiveGraph().edges`) AND a timestamped fire timeline
// (`getReactiveFires()`). `getUpdateCause` reconstructs the causal chain purely
// at READ time — no hot-path instrumentation: for the target's most recent
// fire, it walks the dependency graph backward, at each step picking the
// dependency that fired MOST RECENTLY before the current node, until it reaches
// a node with no earlier-firing dependency (the root — usually a signal write).
//
// Accuracy: EXACT for a synchronous update cascade (the common "I just
// interacted — why did this change?" case), since a whole cascade completes in
// one JS tick with the direct-dependency fire immediately preceding each
// downstream fire. Best-effort if unrelated updates interleave in time, and
// truncated (`rootReached: false`) when older fires have aged out of the bounded
// ring buffer.

/** One link in a causal chain — a node that fired, with when + where. */
export interface CauseLink {
  id: number
  kind: ReactiveNodeKind
  name: string
  loc?: SourceLocation
  /** `performance.now()` of this node's fire in the reconstructed cascade. */
  ts: number
}

/** The answer to "why did `target` update?". */
export interface UpdateCause {
  /** The node whose update was explained. */
  target: CauseLink
  /**
   * The causal chain, ROOT-FIRST: `chain[0]` is the originating change (usually
   * a signal write), each link caused the next, and the last link is the direct
   * cause of `target`. Empty when `target` fired with no dependency fire before
   * it — it IS the root (e.g. a signal you set directly).
   */
  chain: CauseLink[]
  /** The chain reached a root (a node with no earlier-firing dependency). */
  rootReached: boolean
}

/**
 * Reconstruct the causal chain that led to `nodeId`'s most recent fire.
 * Returns `null` when devtools is inactive, the node is unknown, or it never
 * fired. See the block comment above for the accuracy contract.
 */
export function getUpdateCause(nodeId: number): UpdateCause | null {
  // Prod early-return — see getReactiveGraph (no fires recorded → always null).
  if (process.env.NODE_ENV === 'production') return null
  if (!_active) return null
  const targetRec = _byId.get(nodeId)
  // Never fired (a binding's mount run is counted, not stamped).
  if (targetRec === undefined || targetRec.lastFire === null) return null
  const graph = getReactiveGraph()

  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]))
  if (!nodeById.has(nodeId)) return null

  // The causal STRUCTURE is the dependency graph; the cascade stamps only tell
  // us WHICH nodes took part in this cascade. We can't use timeline order,
  // because a LAZY computed recomputes DURING its subscriber's read — so an
  // effect's fire precedes the fire of the dependency that caused it. Instead
  // we walk the graph from the target through its dependencies, following only
  // the deps that fired in the SAME synchronous cascade.
  //
  // Dependencies of `id`: the nodes it READS — edges point dep → subscriber, so
  // `id`'s deps are the `from` of edges whose `to` is `id`.
  const depsOf = (id: number): number[] => {
    const out: number[] = []
    for (const e of graph.edges) if (e.to === id) out.push(e.from)
    return out
  }
  const toLink = (id: number, ts: number): CauseLink => {
    const n = nodeById.get(id)!
    return { id, kind: n.kind, name: n.name, ...(n.loc ? { loc: n.loc } : {}), ts }
  }

  const targetTs = targetRec.lastFire
  const cascade = targetRec.cascade

  // "Same synchronous cascade" is decided by the CASCADE STAMP, not by
  // wall-clock proximity (a 16ms window truncated chains under load — the
  // reactive-cause main-branch flake, 2026-08-04). Membership comes from two
  // sources, unioned:
  //   - each record's own stamp of its LATEST fire — survives the bounded fire
  //     buffer evicting the entry (600 row bindings re-running in one cascade
  //     used to push the root signal's fire out, and the answer came back null
  //     or, for a late row, a confident empty chain);
  //   - the buffer's entries for this cascade — still needed for a node that
  //     fired here AND again in a later cascade (its record stamp moved on).
  const firedInCluster = new Map<number, number>() // id → latest fire ts in cascade
  for (const rec of _byId.values()) {
    if (rec.cascade === cascade && rec.lastFire !== null) firedInCluster.set(rec.id, rec.lastFire)
  }
  for (const f of getReactiveFires()) {
    if (f.cascade === cascade) {
      const prev = firedInCluster.get(f.id)
      if (prev === undefined || f.ts > prev) firedInCluster.set(f.id, f.ts)
    }
  }

  const chain: CauseLink[] = []
  const visited = new Set<number>([nodeId])
  let currentId = nodeId
  let rootReached = false
  const MAX_DEPTH = 64
  for (let d = 0; d < MAX_DEPTH; d++) {
    let causeId: number | null = null
    for (const dep of depsOf(currentId)) {
      if (!visited.has(dep) && firedInCluster.has(dep)) {
        causeId = dep
        break
      }
    }
    if (causeId === null) {
      // A node with no dependencies (a signal, or an effect reading nothing) is
      // a root. A node WITH dependencies none of which is known to have fired
      // in this cascade is not: the cause is unknown (it fired in a cascade
      // whose stamps have all moved on), so say so rather than claim a root.
      rootReached = depsOf(currentId).length === 0
      break
    }
    chain.push(toLink(causeId, firedInCluster.get(causeId)!))
    visited.add(causeId)
    currentId = causeId
  }
  chain.reverse() // root-first
  return { target: toLink(nodeId, targetTs), chain, rootReached }
}

const CAUSE_VERB: Record<ReactiveNodeKind, string> = {
  signal: 'changed',
  derived: 'recomputed',
  effect: 'ran',
}

function causeLocText(l: CauseLink): string {
  return l.loc ? `  ${l.loc.file}:${l.loc.line}:${l.loc.col}` : ''
}

/** Render an {@link UpdateCause} as a human-readable, source-anchored trace. */
export function formatUpdateCause(cause: UpdateCause): string {
  const lines: string[] = [`Why did ${cause.target.name} (${cause.target.kind}) update?`]
  if (cause.chain.length === 0) {
    lines.push(
      `  ${cause.target.name} was updated directly (no upstream dependency fired before it).`,
    )
    return lines.join('\n')
  }
  cause.chain.forEach((l, i) => {
    lines.push(
      `  ${i === 0 ? '' : '→ '}${l.name} (${l.kind}) ${CAUSE_VERB[l.kind]}${causeLocText(l)}`,
    )
  })
  lines.push(
    `  → ${cause.target.name} (${cause.target.kind}) ${CAUSE_VERB[cause.target.kind]}${causeLocText(
      cause.target,
    )}   ← explained`,
  )
  if (!cause.rootReached) {
    lines.push('  (chain truncated — earlier fires aged out of the ring buffer)')
  }
  return lines.join('\n')
}
