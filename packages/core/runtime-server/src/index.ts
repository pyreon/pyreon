/**
 * @pyreon/runtime-server — SSR/SSG renderer for Pyreon.
 *
 * Walks a VNode tree and produces HTML strings.
 * Signal accessors (reactive getters `() => value`) are called synchronously
 * to snapshot their current value. An `effect()` / `computed()` a component
 * creates is owned by the request and disposed when the request ends.
 *
 * Async components (`async function Component()`) are fully supported:
 * renderToString will await them before continuing the tree walk.
 *
 * API:
 *   renderToString(vnode)   → Promise<string>
 *   renderToStream(vnode)   → ReadableStream<Uint8Array> (UTF-8), the body of a `Response`
 */

import { name as __pkgName, version as __pkgVersion } from '../package.json' with { type: 'json' }
import { EffectScope, getContextOwner, isClient, runWithContextOwner, setSnapshotCapture } from '@pyreon/reactivity'
import {
  _computedsPerRequest,
  _keepServerGlobal,
  _ownRequestSource,
  _registerServerCopy,
  _resetState,
  _setRequestOwnerReader,
  _setServerGlobal,
  _setStoppedScopeAddHook,
  type OwnHolder,
} from '@pyreon/reactivity/internal'
import {
  _childText,
  _createVNode,
  _entered,
  _fromOtherCopy,
  _hostVNode,
  _isVNode,
  _isVNodeLike,
  _renderFrame,
  _requestIdFrame,
  _isFlowControl,
  booleanAttr,
  _jsxToJson,
  _logFailure,
  ERROR_BOUNDARY_RENDER,
  type ErrorBoundaryRender,
  isElementReplacingProp,
  lowerAttrName,
  PROPERTY_ONLY_PROPS,
  renamedAttr,
  safeAttrText,
  SVG_CASED_ATTRS,
  getContextStackLength,
  runWithHooks,
  setContextStackProvider,
  PortalSymbol,
} from '@pyreon/core/internal'
import {
  atReader,
  callInRender,
  currentFrameOwner,
  type FrameHost,
  frameHostFields,
  type FrameOwner,
  insideFrameOwner,
  runSetup,
  setActiveScopeReader,
} from './frame-owner'
import { serverFallback } from './server-fallback'
import { asyncStart, behind, entersComponents, isBlank, isThenable, LOST, type Place, placeIn } from './place'
import { _setRenderPositionReader } from './render-position'
import { callbackBinder, type CallbackHome, type CallbackPlace, endCallbackHome } from './request-callbacks'
import { RequestStore } from './request-store'
import { type AwaitedRender, type HandlerScope, _privateResponse, _setRequestScopeImpl } from './request-scope'
import { _sessionAnswer } from './session-answer'
import { type ChunkWriter, chunkWriter } from './stream-chunk'
import { STREAM_FLUSH_BYTES } from './stream-flush'
import { templateContent } from './late-content'
import { oneText } from './one-text'
import { CLOSED_ELEMENTS, NS_HTML, NS_MATH, NS_SVG, NS_TEXT, nsCode, stepNs } from './namespace'
import { MOVE_STYLES, takeStreamStyles } from './stream-styles'
import { styleText } from './style-text'

// Singleton sentinel — fail-loud detection of duplicate @pyreon/runtime-server
// instances in the same heap. See @pyreon/reactivity/singleton-sentinel for
// full rationale. Hardcoded version is acceptable here — it's a diagnostic
// aid, not a load-bearing identity check. A server refuses a second copy
// whatever `PYREON_SINGLE_INSTANCE` says (see `_registerServerCopy`).
_registerServerCopy(__pkgName, __pkgVersion, import.meta.url)

// What other packages set for the renderer stays with the server that runs.
for (const name of [
  '__PYREON_HTTP_REQUESTS__',
  '__PYREON_STYLER_COLLECT__',
  '__PYREON_STYLER_FLUSH__',
  '__PYREON_STORE_DISPOSE_REGISTRY__',
  '__PYREON_STORE_REGISTRY__',
  '__PYREON_DEHYDRATE_STORES__',
]) {
  _keepServerGlobal(name)
}

import { AsyncLocalStorage } from 'node:async_hooks'
import type {
  ClassValue,
  ComponentFn,
  ForProps,
  LazyComponent,
  SuspenseBoundary,
  VNode,
  VNodeChild,
} from '@pyreon/core'
import {
  cx,
  ForSymbol,
  Fragment,
  makeReactiveProps,
  normalizeStyleValue,
  provide,
  reportError,
  Suspense,
  SuspenseBoundaryContext,
  toKebabCase,
  isEventHandlerAttr,
  UNSAFE_ATTR_NAME_RE,
} from '@pyreon/core'

// Dev-mode perf counter sink — zero coupling to @pyreon/perf-harness; we just
// call the global if installed. Dev gates are the BARE INLINE
// `process.env.NODE_ENV !== 'production'` at every site: never a local `__DEV__`
// alias and never a `typeof process` prefix, both of which make the expression
// non-constant under a bundler define, so edge/workerd SSR bundles shipped every
// counter + dev warning.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

// Counter emission, resolved ONCE at module init — same reasoning as
// `warnIfUnsafeTag` below. Several of these sites are PER-ITEM (per `<For>` key
// marker, per component, per escaped string), and an inline
// `process.env.NODE_ENV` gate costs 767ns per evaluation on an unbundled Node
// consumer because `process.env` is a getter over the real environ.
//
// The ternary CONDITION stays the bare inline expression, so a bundler define
// folds it to `true`, the ternary collapses to the no-op, and the
// `__pyreon_count__` reference becomes unreachable and tree-shakes (locked by
// `dev-gate-treeshake.test.ts`). A `const __DEV__` alias does NOT fold — see
// the note above.
const _count: (name: string) => void =
  process.env.NODE_ENV === 'production'
    ? () => {}
    : (name: string): void => {
        _countSink.__pyreon_count__?.(name)
      }


// ─── Compile-to-string SSR fast path (`_ssr` / `_ssrChildren` / `_esc`) ───────
//
// The SSR analog of the DOM `_tpl()` cloneNode fast path. The compiler lowers an
// eligible static-skeleton JSX subtree to `_ssr(["<li>…","</li>"], hole0,…)`:
// static HTML lives in the `statics` array and every dynamic child is a hole
// resolved through the EXACT same `renderNode` the h() path uses — which is what
// makes the output BYTE-IDENTICAL to the h()-tree walk it replaces. Only
// provably-static bytes are baked.
//
// `RawHtml` is the trust boundary: `_ssr`/`_ssrChildren` return already-rendered
// HTML wrapped in it, so a NESTED result is concatenated VERBATIM instead of
// being re-escaped by `renderNode`'s string arm (the classic SafeString pattern —
// Solid's `ssr()`, React's dangerouslySetInnerHTML boundary). A plain string hole
// is still user text and IS escaped.
class RawHtml {
  /**
   * `el` — the HTML is exactly ONE element. Set only by `_ssr`, which the
   * compiler emits for a single JSX element; `<For>` uses it to leave a
   * component row's per-row marker out (see `isElementVNode`).
   */
  constructor(
    readonly value: string,
    readonly el = false,
  ) {}

  /** See `decorateRootTag`. A multi-node value is returned unchanged. */
  withRootAttrs(extra: Record<string, unknown>, ownStay?: boolean): RawHtml {
    return this.el ? new RawHtml(decorateRootTag(this.value, extra, ownStay), true) : this
  }

  /** JSX is not data: in JSON (state or loader data that holds some) it is `null`. */
  toJSON(): null {
    return _jsxToJson()
  }
}

/**
 * THE SERVER HALF OF DECORATING A COMPILED CHILD ELEMENT (#4382).
 *
 * A component that clones its child to add props (kinetic's per-item hidden
 * class/style, a transition's ref) receives, for a literal child, a compiled
 * item instead of a VNode: a `_tpl` item on the client, which the component
 * decorates at mount, and on the server the result of `_ssr` — raw HTML with
 * no props to merge into. The decoration was dropped, so an initially-hidden
 * item was prerendered VISIBLE.
 *
 * `withRootAttrs(extra)` is the server's answer, exposed (duck-typed, so a
 * client-safe package never imports this module) on every shape a templated
 * single element takes on the server: `RawHtml` (`_ssr`), `DeferredHtml`
 * (`_ssrDeferred`, a subtree holding a component) and `StreamParts` (the same
 * inside a stream). It adds each prop to the ROOT element's opening tag with
 * the h() path's own serializer (`renderProp`), and MERGES `class` (tokens
 * appended) and `style` (declarations appended, so the added ones win) into the
 * element's own — what the client's `_tpl` decoration does to the live
 * element. `ref`, `key`, `children` and event handlers render nothing on the
 * server, as on the h() path.
 *
 * `ownStay`: what the element sets itself stays, for a component that only adds
 * what is missing (`withProps` of `@pyreon/ui-core`).
 *
 * Exact, not heuristic: every attribute value in serialized output is escaped
 * (`escapeHtml` escapes `>` and both quotes), so the root's opening tag ends at
 * the first `>` and every value is double-quoted.
 */
function decorateRootTag(html: string, extra: Record<string, unknown>, ownStay = false): string {
  const close = html.indexOf('>')
  const selfClosing = html.charCodeAt(close - 1) === 47
  let open = html.slice(0, selfClosing ? close - 1 : close).trimEnd()
  const tag = (/^<([^\s/>]+)/.exec(open) as RegExpExecArray)[1] as string
  for (const key in extra) {
    // `renderProp` renders nothing for `ref`, `key`, `children` and event handlers.
    const attr = renderProp(tag, key, extra[key])
    if (attr === null) continue
    const eq = attr.indexOf('=')
    const name = eq < 0 ? attr : attr.slice(0, eq)
    const at = findOpenTagAttr(open, name)
    if (at === null) {
      open += ` ${attr}`
      continue
    }
    const own = at[2] ?? ''
    const merged = name === 'class' || name === 'style'
    if (ownStay && !merged) continue
    let next = attr
    if (own !== '' && merged) {
      const added = attr.slice(eq + 2, -1)
      const [first, last] = ownStay ? [added, own] : [own, added]
      next = name === 'class' ? `class="${own} ${added}"` : `style="${first.replace(/;\s*$/, '')}; ${last}"`
    }
    open = `${open.slice(0, at.index)} ${next}${open.slice(at.index + at[0].length)}`
  }

  return `${open}${selfClosing ? ' />' : '>'}${html.slice(close + 1)}`
}

/** One attribute of a serialized opening tag (` name` or ` name="value"`), as its match. */
function findOpenTagAttr(open: string, name: string): RegExpExecArray | null {
  const re = /\s([^\s="'>/]+)(?:="([^"]*)")?/g
  for (let m = re.exec(open); m !== null; m = re.exec(open)) {
    if (m[1] === name) return m
  }

  return null
}

// The sanitized `innerHTML` prop is DOM-based on the client (`applyStaticProp`
// runs the allowlist sanitizer via `DOMParser`). That sanitizer CANNOT run in
// Node/workerd, so there is no honest server-side sanitize. Emitting the value
// RAW would ship attacker-controlled markup that executes at INITIAL HTML PARSE
// — before hydration can re-sanitize it (`<img src=x onerror=…>` fires during
// parse) — i.e. a stored/reflected XSS. So the SSR/SSG/stream renderers FAIL
// LOUD instead: a clear, actionable throw beats a silent XSS. This does NOT
// touch `dangerouslySetInnerHTML`, which is raw by design (React semantics) and
// whose emit stays verbatim. Follow-up: a real-parser server sanitizer
// (parse5/htmlparser2 or a DOM in Node) could make this emit sanitized instead
// of throwing — a hand-rolled string tokenizer over the SVG-inclusive allowlist
// is mXSS-prone and deliberately NOT attempted here.
function throwSsrInnerHtmlUnsupported(tag: string): never {
  throw new Error(
    `[Pyreon] The sanitized \`innerHTML\` prop cannot be sanitized during SSR (<${tag}>). ` +
      `Its sanitizer is DOM-based (DOMParser) and cannot run in Node, so emitting the value ` +
      `raw would be a server-side XSS that fires at initial HTML parse, before hydration. Fix: ` +
      `(1) use \`dangerouslySetInnerHTML\` with your own server-safe sanitizer (e.g. DOMPurify + ` +
      `jsdom, or sanitize-html); or (2) render this element in a client-only island / SPA route ` +
      `so \`innerHTML\` is sanitized in the browser. \`dangerouslySetInnerHTML\` is raw by design ` +
      `and needs neither.`,
  )
}

/**
 * A templated subtree that must NOT be serialized where it was written.
 *
 * An `_ssr(...)` hole is an ordinary function argument, so it is evaluated at
 * the CALL SITE. That is correct for every hole that reads a value — the h()
 * path evaluates those in the same place — but wrong for a hole that RENDERS a
 * component, because rendering has context side effects and h() defers it. For
 *
 *     <Provider theme={t}><div class="page"><Consumer /></div></Provider>
 *
 * the h() path builds a lazy `h(Consumer)` vnode and renders it later, INSIDE
 * the provider. A bare `_ssr([...], _ssrNode(<Consumer/>))` would instead run
 * `Consumer` while Provider's children argument is still being built — before
 * `provide()` has pushed anything — so every context read returns the default.
 * That shipped once and broke 26 ui-showcase specs while every unit gate stayed
 * green, because the gates all rendered the node at TOP LEVEL, the one position
 * where the two timings coincide.
 *
 * The fix is to defer the WHOLE call rather than the individual hole: the
 * compiler wraps a component-bearing `_ssr(...)` in a thunk, and `renderNode` /
 * `streamNode` invoke it exactly where they would have rendered the h() vnode.
 * Deferring the whole call is what makes this composable — a nested `_ssr`
 * collapses into its parent's call, so it rides inside the same thunk and no
 * laziness has to propagate through `_ssrConcat` / `_ssrChildren` / holes.
 */
class DeferredHtml {
  constructor(readonly render: () => RawHtml | Promise<RawHtml>) {}

  /** See `decorateRootTag`. The thunk stays deferred; its result is decorated. */
  withRootAttrs(extra: Record<string, unknown>, ownStay?: boolean): DeferredHtml {
    return new DeferredHtml(() => {
      const r = this.render() as RawHtml | Promise<RawHtml> | StreamParts
      if (r instanceof Promise) return r.then((x) => x.withRootAttrs(extra, ownStay))
      return r.withRootAttrs(extra, ownStay) as RawHtml
    })
  }

  /** See `RawHtml.toJSON`. */
  toJSON(): null {
    return _jsxToJson()
  }
}

/**
 * A component hole kept UNRENDERED so the stream can walk it in place.
 *
 * `_ssrNode` renders its node to a string — correct for `renderToString`, but
 * in a stream it turned every compiled page into one buffered chunk: the
 * compiler lowers `<div>…<Suspense>…</Suspense>…</div>` to ONE `_ssr(...)`
 * call whose Suspense hole was rendered by the string renderer, which awaits
 * the slow child and emits no fallback. So the page (the default compiler
 * output, `ssrTemplate` on) arrived as a single chunk after the slowest child,
 * while the same page built with h() streamed its shell and fallback at once.
 *
 * While `streamNode` evaluates a `DeferredHtml` thunk it sets
 * `_streamHoles`; `_ssrNode` then returns this wrapper and `_ssr` returns a
 * `StreamParts` list instead of a string. `streamNode` enqueues the static
 * parts and streams each hole with `streamNode` itself — the same function the
 * h() path uses for that vnode, so the bytes are identical by construction
 * (the concatenated stream equals the string render).
 */
class StreamHole {
  /** `ns`: the parser namespace the node renders in (see `nsAfterPath`), or undefined to inherit. */
  constructor(
    readonly node: VNodeChild,
    readonly ns?: number,
  ) {}
}

/** Ordered output of an `_ssr(...)` call that contains a `StreamHole`. */
class StreamParts {
  /** `whole`: the parts are one element of this name, of `WHOLE_ELEMENTS`. */
  constructor(
    readonly parts: readonly unknown[],
    readonly whole?: string,
  ) {}

  /**
   * See `decorateRootTag`. The root's opening tag is in the leading STRING
   * parts (a dynamic attribute is a string hole between statics); a component
   * hole cannot sit inside a tag, so the join below always reaches the `>`.
   */
  withRootAttrs(extra: Record<string, unknown>, ownStay?: boolean): StreamParts {
    const [root, ...rest] = this.parts
    if (root instanceof StreamParts) return new StreamParts([root.withRootAttrs(extra, ownStay), ...rest])
    let head = root as string
    let i = 1
    while (!head.includes('>')) head += this.parts[i++] as string

    return new StreamParts([decorateRootTag(head, extra, ownStay), ...this.parts.slice(i)], this.whole)
  }
}

// Set ONLY for the synchronous extent of a `DeferredHtml` thunk invoked by
// `streamNode` (set and restored around the call — see `StreamHole`): the holes
// of the template so far. The compiler emits `_ssrNode` exclusively as a DIRECT
// argument of that thunk's single `_ssr(...)` call, so no other consumer can
// observe a `StreamHole`. `renderNode`'s DeferredHtml branch clears it, so a
// string render nested inside the window (an `_escSole(vnode)` hole) keeps
// rendering to strings.
let _streamHoles: StreamHole[] | undefined

// ─── Streaming Suspense context ───────────────────────────────────────────────
// Tracks in-flight async Suspense boundary resolutions within a single stream.

interface StreamCtx {
  pending: Promise<void>[]
  nextId: () => number
  mainEnqueue: (s: string) => void
  /**
   * Abort signal fired when EITHER the upstream caller's signal aborts
   * OR the stream consumer (`ReadableStream.cancel()`) closes. Boundary
   * resolvers check this before enqueuing post-resolve HTML so they
   * stop streaming once the client has hung up.
   */
  signal?: AbortSignal
  /**
   * Per-boundary Suspense timeout (ms). When an async Suspense child
   * doesn't resolve within this window, the fallback stays visible and
   * the resolved content is dropped. Set to `Infinity` to disable the
   * timeout entirely (apps that prefer waiting indefinitely over showing
   * the fallback). Defaults to 30_000 (30s) — matches the pre-config
   * hard-coded value, so unset is byte-identical to prior behavior.
   */
  suspenseTimeoutMs: number
  /** ` nonce="…"` or `''` — appended to every inline tag the stream emits. */
  nonceAttr: string
  /**
   * Hand the batched output to the consumer now (see `STREAM_FLUSH_BYTES`). In
   * the shell it first releases every held `<ErrorBoundary>` (`HeldBoundary`).
   */
  flush: () => void
  /**
   * The same before a real wait, with the styles of what went out so far: it can
   * stand on the page for as long as the server waits. Not for a full batch: the
   * render goes on behind it, and its styles come with the next wait.
   */
  wait: () => void
  /** The `<ErrorBoundary>`s of the shell holding their children back, outermost first. */
  held: HeldBoundary[]
  /** The trees the stream is in, of the shell and of every boundary that it waits for. */
  trees: OpenTree[]
  /** The shell as a buffer: it is done when all of the shell was written. */
  shell: BufferFrame
  /** The places of boundaries in holes that are not written yet, by their id attribute, and what to call when they are. */
  unplaced: Map<string, () => void>
  /** Write `RenderToStreamOptions.interleave()` here, at the top level of the output. */
  interleave: (last?: boolean) => void
  /** Write `RenderToStreamOptions.beforePart()` here. */
  beforePart: () => void
  /** `RenderToStreamOptions.onFlowControl`. */
  onFlowControl: ((thrown: unknown) => void) | undefined
  /** Whether the swap helper (`__NS`) was written: once, ahead of the first script that calls it. */
  swapHelperWritten: boolean
  /**
   * Late-failure swaps (`LATE_SWAP`, a `<template>` and a `<script>`) of
   * released boundaries inside `<svg>` or `<math>`, where neither is an HTML
   * element (a template there has no content; MathML has no script element,
   * and the spec does not promise an SVG one runs). Written at the next point in HTML content: after the
   * foreign root closes (`streamElementNode`), else when the shell ends.
   */
  lateSwaps: string[]
}

/**
 * Before a real wait of the active stream: hand its batched output over, and see to the
 * promises in the rest of the trees it is in (`OpenTree`). No-op outside a stream.
 */
function flushStream(): void {
  const ctx = _streamCtxAls.getStore()
  if (ctx === undefined) return
  for (const tree of ctx.trees) {
    asyncParts(tree.node)
    tree.node = undefined
  }
  ctx.wait()
}

/**
 * Behind a wait of the shell, in front of what it waited for (`RenderToStreamOptions.beforePart`). A wait in a late
 * Suspense boundary has it in front of the swap.
 */
function writeBeforePart(): void {
  if (_requests.renderer()?.inBoundary !== true) _streamCtxAls.getStore()?.beforePart()
}

const _streamCtxAls = new AsyncLocalStorage<StreamCtx | undefined>()

// Whether something above the subtree the stream renders catches its errors
// (`catches`): a late Suspense boundary's children (the fallback stays) or an
// `<ErrorBoundary>`'s children while it holds them back (its fallback
// renders). A component that throws there rethrows; anywhere else (a released
// boundary's children too) the stream swallows it (`<!--pyreon-error-->`) and
// goes on. Async-context state, not a counter on the stream: a late boundary's
// resolution runs concurrently with the shell, and a shared counter made a
// shell component's error escape while any boundary was resolving.
interface CatchScope {
  catches: boolean
  /**
   * A released `<ErrorBoundary>` (#5185): whether it takes `err`, a failure
   * in its children after its content went out. It records the first one and
   * swaps its whole range for the fallback once its children finish
   * (`LATE_SWAP`); the failing component is left out in place until then.
   */
  late?: (err: unknown) => boolean
}

const CATCHING: CatchScope = { catches: true }
const _catchAls = new AsyncLocalStorage<CatchScope>()

/**
 * An `<ErrorBoundary>` of a stream holding its children back: they go to a
 * buffer, so a failure leaves nothing of them in the document and the
 * fallback renders in their place. The shell's next real wait (an awaited
 * async component, a loading `lazy()`, a Promise child), or a held batch of
 * `STREAM_FLUSH_BYTES` (a large synchronous page), releases it: what it
 * holds goes out and its children stream straight through from then on, so
 * the page's content before the wait is not held back behind it. A released
 * boundary no longer catches (`catches` false), so a failure after that cannot
 * take back what went out: the failing component is left out in place
 * (`<!--pyreon-error-->`) and, when the boundary takes the error (`late`),
 * the boundary's whole range is swapped for its fallback once its children
 * finish (#5185).
 */
interface HeldBoundary extends CatchScope {
  release(): void
}

/** Release every held boundary, outermost first (each writes into the one outside it). */
function releaseHeld(held: HeldBoundary[]): void {
  const all = held.splice(0)
  for (const boundary of all) boundary.release()
}

// ─── Buffer frames ────────────────────────────────────────────────────────────
// Streamed HTML can be held back from the document for a while: a `<For>` row is
// buffered until its key-marker decision is known, and a `<Suspense>` boundary's
// resolved children are buffered until its `<template>` is emitted. A boundary
// written into such a buffer has its place OUTSIDE the document until the
// buffer lands, and its own resolution runs concurrently — so its `__NS` swap
// could reach the document before its target, find nothing, and leave the
// fallback up forever. Each buffer is a frame; a boundary remembers the frame it
// was written into and emits its swap only once that frame, and every frame
// enclosing it, has reached the document.
interface BufferFrame {
  readonly done: Promise<void>
  readonly release: () => void
  readonly parent: BufferFrame | undefined
  /** The buffer is, or is in, an element of `CLOSED_ELEMENTS`. */
  readonly closed: boolean
  /** It ended, and what it held did not go out (`placeInHole`). */
  dropped?: boolean
}

const _bufferFrameAls = new AsyncLocalStorage<BufferFrame | undefined>()

function openBufferFrame(parent: BufferFrame | undefined, isClosed = parent?.closed === true): BufferFrame {
  let release!: () => void
  const done = new Promise<void>((resolve) => {
    release = resolve
  })

  return { done, release, parent, closed: isClosed }
}

const CLOSED_FRAME: BufferFrame = { done: Promise.resolve(), release() {}, parent: undefined, closed: true }

/** Render what an element of `CLOSED_ELEMENTS` holds. Only a stream has something late. */
const inClosed = <T>(render: () => T): T =>
  _streamCtxAls.getStore() === undefined ? render() : _bufferFrameAls.run(CLOSED_FRAME, render)

async function untilInDocument(frame: BufferFrame | undefined): Promise<void> {
  for (let f = frame; f !== undefined; f = f.parent) await f.done
}

/** `html` goes out: the boundaries whose place is in it can be filled now. */
function placesWritten(unplaced: Map<string, () => void>, html: string): void {
  for (const [id, written] of unplaced) if (html.includes(id)) written()
}

// ─── Concurrent SSR context isolation ────────────────────────────────────────
// Each request (a bare `renderToString` / `renderToStream`, or a
// `runWithRequestContext` call) runs in its own ALS store. Concurrent requests
// never share context frames, registries or reactive owners.
//
// Two kinds of frame (#5012). A HANDLER frame is what a server entry
// (`createHandler`, zero's `createServer`) opens for one incoming request
// before any user code runs: its middleware, API routes, server actions and
// response hooks run there. A RENDER frame is what every render API opens
// (`renderToString`, `renderToStream`, `runWithRequestContext`, so
// `renderPage`): the page, its loaders, islands, OG images. A render API
// inherits only a RENDER frame; called from a handler frame it opens a fresh
// one, exactly as it did on a server with no handler frame at all. So nothing
// middleware put in its frame (stores, query cache, context, ids, styles) is
// reachable from the page render: there is no reference path to it. Data goes
// from middleware to the page only through `ctx.locals`, which marks the
// request per-visitor (`VisitorMark`).

/**
 * Whether the response of a request may be stored by a shared cache. Shared by
 * a handler frame and every render frame opened inside it, so a page render
 * that received visitor data marks the response the handler sends. It carries
 * no state the render can read back.
 */
interface VisitorMark {
  perVisitor: boolean
  /** See `_requestUsedSession`. */
  usedSession: boolean
  /**
   * The page is not the page (see `_requestShowedFallback`): in a render of this
   * request an `<ErrorBoundary>` rendered its fallback, the stream left a failing
   * component out or a late part unfinished, or the render ended early.
   */
  showedFallback: boolean
  /**
   * The status each boundary that showed its fallback asks for (a route's
   * error page 500, a `NotFoundBoundary` 404), with the scope its fallback
   * renders in: one an enclosing boundary dropped later no longer counts
   * (see `_requestFallbackStatus`).
   */
  statuses: { status: number; scope: PositionScope | undefined }[] | undefined
  /** The errors boundaries caught that were reported, so each is reported once (`reportCaught`). */
  reported: Set<unknown> | undefined
  /** The request handler's listener for those errors (`_onRequestCaughtError`). */
  onCaught: ((err: unknown) => void) | undefined
  /** The errors of async parts (`asyncPart`), each with whether the caller of the render got it. */
  partErrors: Map<unknown, boolean> | undefined
  /** The children that `asyncParts` has seen. */
  walked: WeakSet<object> | undefined
  /**
   * Frames of this request still open (handler, render, nested renders). The
   * mark is the one object every frame of a request shares, so it is also the
   * request's IDENTITY for code that must span them all (an error handler
   * registered in middleware hears the page render's errors).
   */
  live: number
  /** Run when the last frame ends (`registerErrorHandler`'s removal); `null` once it has. */
  ended: (() => void)[] | null
}

function newMark(): VisitorMark {
  return {
    perVisitor: false,
    usedSession: false,
    showedFallback: false,
    statuses: undefined,
    reported: undefined,
    onCaught: undefined,
    partErrors: undefined,
    walked: undefined,
    live: 0,
    ended: [],
  }
}

/**
 * The active request's identity, shared by all its frames (`globalThis.
 * __PYREON_REQUEST_GROUP__`, read by `@pyreon/core`'s `registerErrorHandler`):
 * `onEnd(fn)` runs `fn` when the request's LAST frame ends (after the page
 * render and a streamed body), at once if it already has. `undefined` outside
 * a request.
 */
interface RequestGroup {
  onEnd(fn: () => void): void
}

/** See `_contextOfRequest`. Ends with the context. */
const _markOfContext = new WeakMap<object, VisitorMark>()

const _groups = new WeakMap<VisitorMark, RequestGroup>()

function groupOf(mark: VisitorMark): RequestGroup {
  let g = _groups.get(mark)
  if (g === undefined) {
    g = {
      onEnd(fn) {
        if (mark.ended === null) fn()
        else mark.ended.push(fn)
      },
    }
    _groups.set(mark, g)
  }

  return g
}

// This one, the registry and the styler state are each the first name that some
// older version sets, so it stops there (`_setServerGlobal`).
_setServerGlobal(__pkgName, '__PYREON_REQUEST_GROUP__', (): RequestGroup | undefined => {
  const active = _requests.read()

  return active === undefined ? undefined : groupOf(active.mark)
})

/** One frame of `mark`'s request ended: the last one runs its end callbacks. */
function frameEnded(mark: VisitorMark): void {
  if (--mark.live > 0 || mark.ended === null) return
  for (const [err, passedOn] of mark.partErrors ?? []) if (!passedOn) reportPartError(mark, err)
  const ended = mark.ended
  mark.ended = null
  for (const fn of ended) {
    try {
      fn()
    } catch (err) {
      console.error('[Pyreon SSR] A request-end callback threw:', err)
    }
  }
}

/** One server request: what everything rendered inside it is scoped to. */
interface RequestCtx {
  /** See the section comment: a server entry's handler frame, or a render frame. */
  readonly kind: 'handler' | 'render'
  /**
   * The `Request` this request serves. A handler frame's own (a nested entry
   * for the same one joins it); a render frame inherits its parent frame's, or
   * takes `runWithRequestContext`'s `request` option. Read by
   * `currentRequest()` (`@pyreon/server`), so a render reads the cookies of
   * ITS request, never a value another request left in a module slot.
   */
  readonly request: Request | undefined
  /** See {@link VisitorMark}. */
  readonly mark: VisitorMark
  /** A handler frame's own styler bag (see `handlerScope`). */
  readonly styles: Record<string, unknown> | undefined
  /** The request-scoped context stack (`provide()` frames). */
  readonly stack: Map<symbol, unknown>[]
  /**
   * Owner of every `effect()` / `computed()` created during the request with no
   * other owner. A server render never mounts, so a component's nodes have no
   * component scope; without this owner each one over a signal that outlives
   * the request (module state, `systemColorMode()`) kept a subscriber — and its
   * closure — per request, forever. Read through `_setRequestOwnerReader`, i.e.
   * from the ASYNC context, never from a module slot a renderer sets: renders
   * interleave across awaits. Stopped by `releaseRequest`.
   */
  readonly scope: EffectScope
  /** Context owners of the request's computeds, and the running component's setup (see ./frame-owner). */
  readonly owners: Map<Map<symbol, unknown>, FrameOwner>
  setupBase: FrameHost['setupBase']
  setupOwner: FrameHost['setupOwner']
  /**
   * Open holds. The call that opened the request holds it, and so does every
   * render inside it until that render ends — a streaming handler returns its
   * Response from inside `runWithRequestContext`, so the request must outlive
   * the callback until the stream closes, errors or is cancelled.
   */
  holds: number
  /** Per-request registries opened with it; disposed with it (`releaseRequest`). */
  readonly registries: Map<string, Map<string, unknown>>
  /**
   * Set on a late Suspense boundary's fork (`forkRequestCtx`), and on the fork
   * of a render started inside one: a wait inside
   * the boundary is not a wait of the stream's shell, so it does not release
   * a held shell (`RenderToStreamOptions.shellPrefix`).
   */
  readonly inBoundary?: true | undefined
  /**
   * Render position in TREE order (`_renderPosition`): the path of the
   * enclosing late Suspense boundaries' slots, the next slot under it, and the
   * subtree scope (a fallback or a boundary's content) it renders in.
   * Replaced while a boundary's fallback renders.
   */
  position: RenderPosition
  /** What the effects and listeners created in it hold of it (see `./request-callbacks`). */
  readonly callbacks: CallbackHome<RequestCtx>
  /** The same for this frame, or this render that joined it (`joinRequest`). */
  readonly place: CallbackPlace<RequestCtx>
  /**
   * Owns the values its computeds have. The request's own `scope`, so there is
   * one value per request, except in a render that started while another one
   * of the request was open (an e-mail in a page): its components provide
   * something else, so it has values of its own.
   */
  readonly values: EffectScope
  /** The open render that shares the values of the request, whose context they are evaluated in. */
  readonly page: { render: RequestCtx | undefined }
}

interface RenderPosition {
  readonly path: readonly number[]
  next: number
  readonly scope: PositionScope | undefined
}

/** A fallback or a boundary's content: `dead` once it is no longer in the document. */
interface PositionScope {
  dead: boolean
  readonly fallback: boolean
  readonly parent: PositionScope | undefined
}

function scopeLive(scope: PositionScope | undefined): boolean {
  for (let s = scope; s !== undefined; s = s.parent) if (s.dead) return false

  return true
}

function scopeInFallback(scope: PositionScope | undefined): boolean {
  for (let s = scope; s !== undefined; s = s.parent) if (s.fallback) return true

  return false
}

const _requests = new RequestStore<RequestCtx | undefined>()
/** See "Per-request styler SSR scope". */
const _stylerBags = new RequestStore<Record<string, unknown> | undefined>()
/** The request, or the render of one, that each {@link RequestCtx.values} belongs to (`_computedsPerRequest` evaluates a node inside it). */
const _requestOfValues = new WeakMap<EffectScope, RequestCtx>()
const _fallbackStack: Map<symbol, unknown>[] = []

/** The `provide()` frames of the request that runs now. Never keep it over a wait. */
const contextStack = (): Map<symbol, unknown>[] => _requests.read()?.stack ?? _fallbackStack

/**
 * Where `@pyreon/http/server` keeps the request of `runWithRequest`. It
 * publishes the store, because neither package imports the other; asked on
 * every use, because it may load later.
 */
const _httpRequests = (): AsyncLocalStorage<unknown> | undefined =>
  (globalThis as { __PYREON_HTTP_REQUESTS__?: AsyncLocalStorage<unknown> }).__PYREON_HTTP_REQUESTS__

/** Run `fn` in `req` for each store of ours that holds something of a request; without `req` in none. */
function inRequest<T>(req: RequestCtx | undefined, fn: () => T): T {
  const own = (): T => _requests.run(req, () => _stylerBags.run(req?.callbacks.bag, fn))
  const http = _httpRequests()

  return http === undefined ? own() : http.run(req?.callbacks.http, own)
}

// `?? _fallbackStack` only fires when the provider is called with no active ALS
// run (a bare `provide()` at module scope, outside any render) — defensive; all
// render paths run inside `_requests.run(...)`.
// Inside a computed that resolves context at its creation place, the live stack
// is the READER's: it must not answer for a value the owner does not have.
/* v8 ignore next */
setContextStackProvider(() => (insideFrameOwner() ? [] : contextStack()))

_setRequestOwnerReader(
  () => _requests.read()?.scope,
  _computedsPerRequest({
    current: () => _requests.renderer()?.values ?? null,
    runIn(values, fn) {
      const active = _requests.renderer()
      const req = values === null ? undefined : _requestOfValues.get(values)
      const home = req?.values === req?.scope ? (req?.page.render ?? req) : req
      // Where the reader is: as deep in the tree, with the same providers.
      if (active?.place === home?.place) return fn()

      return home === undefined ? _requests.exit(fn) : inRequest(home, fn)
    },
  }),
  callbackBinder({
    current() {
      const active = _requests.renderer()
      const home = active?.callbacks
      // Both may open after the request: the bag of a render inside
      // `runWithRequestContext`, and a `runWithRequest` in its handler.
      if (home?.req !== undefined) {
        home.bag ??= _stylerBags.renderer()
        home.http ??= _httpRequests()?.getStore()
      }

      return active?.place
    },
    enter: (place, fn) => inRequest(place && (place.home.views?.get(place) ?? place.home.req), fn),
  }),
)

setActiveScopeReader(() => _requests.renderer()?.scope)

// `@pyreon/core` installs the browser's pair. A render has no context owner, so
// here a computed gets the one a browser would have at its place.
setSnapshotCapture({
  capture: (forComputed) =>
    getContextOwner() ?? (forComputed === true ? currentFrameOwner(_requests.renderer()) : null),
  restore: (owner, fn) => runWithContextOwner(owner as EffectScope, fn),
})

function newRequestCtx(kind: 'handler' | 'render', request: Request | undefined, mark: VisitorMark): RequestCtx {
  mark.live++
  const scope = new EffectScope()
  const callbacks: CallbackHome<RequestCtx> = {
    req: undefined,
    bag: undefined,
    http: undefined,
    visitor: mark,
    views: undefined,
  }
  const req: RequestCtx = {
    kind,
    request,
    mark,
    styles: kind === 'handler' ? {} : undefined,
    stack: [_requestIdFrame()],
    scope,
    owners: new Map(),
    ...frameHostFields(),
    holds: 1,
    registries: new Map(),
    position: { path: [], next: 0, scope: undefined },
    callbacks,
    place: { home: callbacks },
    values: scope,
    page: { render: undefined },
  }
  callbacks.req = req
  _requestOfValues.set(scope, req)

  return req
}

/** The active RENDER frame, or `undefined` (none, or a handler frame: a render never inherits one). */
function activeRender(): RequestCtx | undefined {
  const active = _requests.renderer()

  return active !== undefined && active.kind === 'render' ? active : undefined
}

/** The next render position under `req` (a slot in tree order). */
function takePosition(req: RequestCtx): readonly number[] {
  return [...req.position.path, req.position.next++]
}

// `@pyreon/runtime-server/internal`'s `_renderPosition` reads the request's
// tree-order position through this.
_setRenderPositionReader(() => {
  const req = _requests.read()
  if (req === undefined) return undefined
  const { scope } = req.position

  return { path: takePosition(req), fallback: scopeInFallback(scope), live: () => scopeLive(scope) }
})

/**
 * The same request with its own copy of the context stack: a late Suspense
 * boundary's view of it, or that of a render that joins it (`place` and
 * `values`, see `joinRequest`). `holds` reads and writes through to `req`, so a
 * render held inside the fork holds the request itself, and the owner scope
 * and registries are shared: releasing through the fork is releasing `req`.
 */
function forkRequestCtx(
  req: RequestCtx,
  position: RenderPosition,
  ofBoundary: true | undefined,
  place = req.place,
  values = req.values,
): RequestCtx {
  return {
    kind: req.kind,
    request: req.request,
    mark: req.mark,
    styles: req.styles,
    stack: req.stack.slice(),
    scope: req.scope,
    owners: req.owners,
    ...frameHostFields(),
    registries: req.registries,
    inBoundary: ofBoundary,
    position,
    callbacks: req.callbacks,
    place,
    values,
    page: req.page,
    get holds() {
      return req.holds
    },
    set holds(n: number) {
      req.holds = n
    },
  }
}

/**
 * The view a render started inside `req` has of it. Everything is `req`'s (its
 * `Request`, stores, query cache, mark, holds), and so is the context provided
 * up to now, in a copy of its own: two renders at once keep their providers,
 * and none of them is the page a handler renders until `_Page` says so. Its
 * callbacks run in this view, and see what its components provide.
 */
function joinRequest(req: RequestCtx): RequestCtx {
  const { callbacks, page, scope } = req
  const place = { home: callbacks }
  const values = page.render === undefined ? scope : new EffectScope()
  const own = forkRequestCtx(req, req.position, req.inBoundary, place, values)
  own.stack.push(_renderFrame())
  ;(callbacks.views ??= new WeakMap()).set(place, own)
  if (values !== scope) {
    _requestOfValues.set(values, own)
    scope.add(() => values.dispose())
  }

  return holdRequest(startRender(own))
}

/** `req` is what a render starts in: of those open in one request, the first shares its values. */
function startRender(req: RequestCtx): RequestCtx {
  req.page.render ??= req

  return req
}

/** Take one more hold on `req` (a render starting inside it). */
function holdRequest(req: RequestCtx): RequestCtx {
  req.holds++
  return req
}

/**
 * Drop one hold. The last one ends the request: its owner scope stops (every
 * ownerless effect / computed created during it is disposed) and each
 * per-request registry is handed to its package's disposer. A throwing cleanup
 * is reported, never allowed to fail a render that already produced its HTML.
 * Its callbacks lose the request last: the clean-ups still run in it.
 */
function releaseRequest(req: RequestCtx): void {
  // Only a render releases the view it started in.
  if (req.page.render === req) req.page.render = undefined
  if (--req.holds > 0) return
  try {
    endRequest(req)
  } finally {
    endCallbackHome(req.callbacks)
  }
}

function endRequest(req: RequestCtx): void {
  try {
    req.scope.dispose()
  } catch (err) {
    console.error('[Pyreon SSR] An effect cleanup threw while a request ended:', err)
  }
  // Nothing runs in it again. The application may still hold the scope, also
  // through a computed it keeps (see `FrameOwner`), and that must not keep the
  // request.
  _requestOfValues.delete(req.scope)
  for (const [name, map] of req.registries) {
    const key = REGISTRY_DISPOSERS[name]
    const dispose =
      key === undefined
        ? undefined
        : (globalThis as unknown as Record<string, undefined | ((m: Map<string, unknown>) => void)>)[key]
    if (typeof dispose !== 'function') continue
    try {
      // Inside the request, so a disposer that looks itself up (a store
      // deleting its entry) finds this request's map.
      _requests.run(req, dispose, map)
    } catch (err) {
      console.error(`[Pyreon SSR] Disposing the request registry (${key}) threw:`, err)
    }
  }
  frameEnded(req.mark)
}

// ─── Per-request registry isolation ──────────────────────────────────────────
// A fundamentals package whose public API is keyed by a USER-CHOSEN key
// (`defineStore('cart')`, `useCookie('session')`, `Model.asHook('cart')`) keeps
// a module-level registry so the same key resolves to the same value. That is
// correct in a browser — one process, one user — and a cross-request bleed on a
// server, where one process serves everyone.
//
// Each request owns one map per registry name (`RequestCtx.registries`),
// created on first use. The packages ask for it on EVERY registry access
// through one resolver published here, so the order in which a package and
// this module load does not matter: a request opened before `@pyreon/store`
// first loads (a lazy route chunk importing it mid-request) still gets its own
// store map (#5012 review F12). Before, each package published a setter that
// this module wired only when a request OPENED, so every request already in
// flight when the package loaded fell back to the process-wide default map,
// shared with every other request in that window.
//
// `undefined` outside a request: the package then uses its process default,
// the documented behaviour outside a server request (a browser, a script).

/**
 * Per registry name, the `globalThis` property its package publishes a
 * DISPOSER on, called with a request's map when the request ends. Only a
 * package whose entries own something beyond the map (a store's own
 * `effectScope` and plugin cleanups) needs one: dropping the map would leave
 * those subscribed to whatever outlives the request.
 */
const REGISTRY_DISPOSERS: Readonly<Record<string, string>> = {
  store: '__PYREON_STORE_DISPOSE_REGISTRY__',
}

/** The active request's map for registry `name`, created on first use; `undefined` outside a request. */
function requestRegistry(name: string): Map<string, unknown> | undefined {
  const req = _requests.read()
  if (req === undefined) return undefined
  let map = req.registries.get(name)
  if (map === undefined) {
    map = new Map<string, unknown>()
    req.registries.set(name, map)
  }

  return map
}

_setServerGlobal(__pkgName, '__PYREON_REQUEST_REGISTRY__', requestRegistry, true)

// `resetScope()` on a server clears what the running request made, never what
// another made: each request has a list of its own. What is made outside one
// belongs to no visitor, so it is on no list (unless the process mounts a DOM
// tree, a test: then it is a page).
{
  let page: readonly OwnHolder[] | undefined
  Object.defineProperty(_resetState(), 'own', {
    configurable: true,
    get(): readonly OwnHolder[] | undefined {
      const request = requestRegistry('reset')

      return request === undefined ? page : (request.get('own') as readonly OwnHolder[] | undefined)
    },
    set(own: readonly OwnHolder[] | undefined) {
      const request = requestRegistry('reset')
      if (request !== undefined) request.set('own', own)
      else if (isClient) page = own
    },
  })
}

/**
 * The active request's `Request` (`currentRequest()` in `@pyreon/server`).
 * Read from a RENDER frame, it marks the request per-visitor: the page now
 * depends on what the visitor sent (#5068). A handler frame (middleware, an
 * API route) answers its own request and is not marked. Every read of the
 * request goes through here, the router's loader `ctx.request` accessor
 * included (it calls this through `__PYREON_CURRENT_REQUEST__`, #5132).
 */
function currentRequestOfFrame(): Request | undefined {
  const active = _requests.read()
  if (active === undefined || active.request === undefined) return undefined
  if (active.kind === 'render') active.mark.perVisitor = true

  return active.request
}

// `_loadOutsideRequest` (request-scope.ts) for client-safe packages: the
// router's lazy route components and zero's generated loaders first load app
// modules through it, so a module's top-level code never runs in the request
// that happened to load it.
;(globalThis as { __PYREON_LOAD_OUTSIDE_REQUEST__?: <T>(load: () => Promise<T>) => Promise<T> }).__PYREON_LOAD_OUTSIDE_REQUEST__ =
  (load) => _requests.exit(() => _stylerBags.exit(load))

// Client-safe packages that cannot import this module (`@pyreon/storage`'s
// `useCookie`) read the request through this, as they read the registries
// through `__PYREON_REQUEST_REGISTRY__`. Absent (no renderer loaded: a
// browser), they have no request.
;(globalThis as { __PYREON_CURRENT_REQUEST__?: () => Request | undefined }).__PYREON_CURRENT_REQUEST__ =
  currentRequestOfFrame

// For a package that tracks requests by itself and does not depend on
// `@pyreon/reactivity` (`@pyreon/http/server`): wrap its accessor.
;(globalThis as { __PYREON_OWN_REQUEST_SOURCE__?: typeof _ownRequestSource }).__PYREON_OWN_REQUEST_SOURCE__ = _ownRequestSource

// ─── A server loader's `ctx.request` (#5132) ────────────────────────────────
// The router hands a loader its request through `__PYREON_LOADER_REQUEST__`
// (it cannot import this module, and a browser bundle must not carry the
// accessor). `request` becomes an accessor: reading it counts as reading
// `currentRequest()`, so the page becomes per-visitor (no ISR store, no
// shared-cache grant). It marks TWO frames:
//
//   - the OWNER: the render frame the context was built in, i.e. the request
//     whose data the getter returns. A read from anywhere else (a batcher's
//     flush timer another request set, a worker started at module load) still
//     marks the request the data belongs to, and a mark that arrives late is
//     seen by ISR's late-mark check (`markedNow`) through the same mark;
//   - the READER: the active frame, as `currentRequest()` marks it (a context
//     captured by one request and read in another marks that other one too).
//
// Assigning `ctx.request` replaces the value later reads return; reading it
// back still marks (a rewritten Request usually carries the visitor's
// headers).
//
// One unmarked look, for `isPreview(ctx)` in `@pyreon/zero` only: a
// non-enumerable function under `Symbol.for('pyreon.loaderRequestIn')`
// answers whether the current request is in a WeakSet, checked with the
// intrinsic `WeakSet.prototype.has` (a fake set never receives the request).
// It answers WITHOUT marking only for the framework's own preview set
// (`Symbol.for('pyreon.zero.previewRequests')`) and only while `ctx.request`
// is still the request the context was built with: ISR skips its cache for
// every request carrying the preview cookie, so a preview answer never
// reaches a stored page. For that request it follows zero's visitor link (a
// data request's page request answers as the visitor's own, #5173). For any
// other set, or after an assignment, it marks first, like a read.
//
// One renderer copy per process (`_registerServerCopy`): the last one owns
// these globals, and a read marks nothing in the frames of another.

const _weakSetHas = WeakSet.prototype.has
const _weakMapGet = WeakMap.prototype.get
const LOADER_REQUEST_IN: unique symbol = Symbol.for('pyreon.loaderRequestIn') as never
const PREVIEW_REQUESTS: unique symbol = Symbol.for('pyreon.zero.previewRequests') as never
// zero's link from a Request the framework built for a visitor (a data
// request's page request, a form re-render) to the visitor's own (#5173).
const VISITOR_LINKS: unique symbol = Symbol.for('pyreon.zero.visitorRequest') as never

/** The visitor's own request for a framework-built `request` (zero's link), else `request`. */
function linkedVisitorRequest(request: Request): Request {
  const links = (globalThis as Record<symbol, unknown>)[VISITOR_LINKS]
  if (!(links instanceof WeakMap)) return request
  const root: unknown = _weakMapGet.call(links, request)

  return root instanceof Request ? root : request
}

function attachLoaderRequest(ctx: object, request: Request): void {
  const owner = _requests.renderer()
  const ownerMark = owner !== undefined && owner.kind === 'render' ? owner.mark : undefined
  let current = request
  const mark = (): void => {
    if (ownerMark !== undefined) ownerMark.perVisitor = true
    currentRequestOfFrame()
  }
  Object.defineProperty(ctx, LOADER_REQUEST_IN, {
    configurable: true,
    value: (set: WeakSet<Request>): boolean => {
      // Unmarked, and resolved through zero's visitor link, only for the
      // preview set and only while the context still holds the request it
      // was built with: an assigned Request (another visitor's verified one
      // kept in a module variable) is app input, so asking about it marks
      // like a read and asks about that request itself.
      const previewSet = (globalThis as Record<symbol, unknown>)[PREVIEW_REQUESTS]
      const preview = set === previewSet && current === request
      if (preview) _requests.read()
      else mark()

      return _weakSetHas.call(set, preview ? linkedVisitorRequest(current) : current)
    },
  })
  Object.defineProperty(ctx, 'request', {
    configurable: true,
    enumerable: true,
    get: () => {
      mark()

      return current
    },
    set: (next: Request) => {
      current = next
    },
  })
}

;(globalThis as { __PYREON_LOADER_REQUEST__?: (ctx: object, request: Request) => void }).__PYREON_LOADER_REQUEST__ =
  attachLoaderRequest

/**
 * Wire up per-request store isolation through an explicit setter.
 *
 * No longer needed: `@pyreon/store` resolves its registry through the
 * request on every access by itself. Kept for code that calls it (it installs
 * the same per-request provider).
 *
 * @example
 * import { configureStoreIsolation } from "@pyreon/runtime-server"
 * configureStoreIsolation(setStoreRegistryProvider)
 */
export function configureStoreIsolation(
  setStoreRegistryProvider: (fn: () => Map<string, unknown> | undefined) => void,
): void {
  // Return the request's map, or `undefined` — NOT a fresh Map. Outside a
  // request, fabricating a throwaway map means a store written there is
  // silently dropped on the next read. `undefined` tells the registry to use
  // its process default.
  setStoreRegistryProvider(() => requestRegistry('store'))
}

/**
 * Open a request — a fresh context stack and owner scope; its registries are
 * created on first use — and run `fn` inside it. The opener holds the request
 * and must `releaseRequest` it exactly once.
 */
function openRequest<T>(fn: (req: RequestCtx) => T, request?: Request): T {
  // A render opened inside a handler (or another render) shares its mark, so
  // visitor data this render receives marks the response that frame sends,
  // and serves the same `Request` (its cookies are this visitor's, never a
  // module slot's: #5068).
  const active = _requests.renderer()
  const req = newRequestCtx('render', request ?? active?.request, active?.mark ?? newMark())
  // Code that renders for a request itself: a cache that waits for it hears what a handler would tell it.
  if (request !== undefined) noteHandler(request, req.mark, undefined)

  const run = (): T => _requests.run(req, fn, req)

  return insideFrameOwner() ? atReader(run) : run()
}

// ─── Handler frames (#5012) ──────────────────────────────────────────────────
// See `./request-scope`. The handler frame gets its own styler bag, so rules a
// render it calls directly inserts (an email) stay in this request and never
// reach the process-wide buffer; `withStylerSSRScope` never hands it to a
// page render.

function handlerScope(req: RequestCtx): HandlerScope {
  let held = true
  const bag = req.styles ?? {}
  const release = (): void => {
    if (!held) return
    held = false
    // Inside the request, so release-time lookups (a store disposing itself)
    // resolve to it.
    _requests.run(req, releaseRequest, req)
  }

  return {
    run: (fn) => _stylerBags.run(bag, () => _requests.run(req, fn)),
    get perVisitor() {
      return req.mark.perVisitor
    },
    get showedFallback() {
      return req.mark.showedFallback
    },
    finish(response) {
      // A page that showed an `<ErrorBoundary>` fallback is not the page: no
      // cache keeps it (#5185). Known here for a string render, and for a
      // stream whose boundary failed before its headers (the shell).
      const { perVisitor, showedFallback } = req.mark
      // First: what `_privateResponse` sets is no decision of the app.
      const own = _requests.run(req, () => _sessionAnswer(response))
      const out = perVisitor || showedFallback ? _privateResponse(own, perVisitor ? 'locals' : null, showedFallback) : own
      release()

      return out
    },
    release,
  }
}

/** A render that a cache waits for (`_awaitRender`), inside the one an outer cache waits for. */
interface RenderWait {
  /** The request the cache gave to `_awaitRender`. */
  readonly asked: Request
  readonly marks: Set<VisitorMark>
  calledOther: boolean
  ranMiddleware: boolean
  readonly onHandler: () => void
  /** Ends the render, in place of the request's own signal. */
  readonly signal: AbortSignal | undefined
  readonly outer: RenderWait | undefined
}

const RENDER_HEADER = 'x-pyreon-render'
// Both hold a render until its answer ends (`AwaitedRender.end`): by its request, and by the token in `RENDER_HEADER`.
const _awaitedByRequest = new WeakMap<Request, RenderWait>()
const _awaitedByToken = new Map<string, RenderWait>()

function awaitedRender(request: Request): RenderWait | undefined {
  const own = _awaitedByRequest.get(request)
  if (own !== undefined || _awaitedByToken.size === 0) return own
  // A value from outside is no token of a render: they are random, and never sent.
  const token = request.headers.get(RENDER_HEADER)

  return token === null ? undefined : _awaitedByToken.get(token)
}

/** A handler got `request` and answers with `mark`, called by the code of `caller`. */
function noteHandler(request: Request, mark: VisitorMark, caller: Request | undefined): void {
  const own = awaitedRender(request)
  let awaited = own ?? (caller === undefined ? undefined : awaitedRender(caller))
  for (; awaited !== undefined; awaited = awaited.outer) {
    if (own === undefined) awaited.calledOther = true
    else awaited.marks.add(mark)
    awaited.onHandler()
  }
}

_setRequestScopeImpl({
  openHandler(request) {
    const active = _requests.renderer()
    const caller = active !== undefined && active.kind === 'handler' ? active : undefined
    // The same `Request` while its handler frame is open: zero's inner
    // `createHandler` behind its ISR gate. Anything else gets its own frame.
    const req =
      caller !== undefined && caller.request === request && caller.holds > 0
        ? holdRequest(caller)
        : newRequestCtx('handler', request, newMark())
    noteHandler(request, req.mark, caller?.request)

    return handlerScope(req)
  },
  awaitRender(request, mayBeCopied, onHandler, signal) {
    const outer = awaitedRender(request)
    const token = mayBeCopied ? crypto.randomUUID() : ''
    // The token of an outer cache, or a value from outside.
    const before = request.headers.get(RENDER_HEADER)
    let sent = request
    const awaited: RenderWait & AwaitedRender = {
      asked: request,
      marks: new Set<VisitorMark>(),
      calledOther: false,
      ranMiddleware: false,
      onHandler,
      signal,
      outer,
      get request() {
        return sent
      },
      end() {
        if (_awaitedByToken.delete(token)) {
          if (before === null) sent.headers.delete(RENDER_HEADER)
          else sent.headers.set(RENDER_HEADER, before)
        }
        // The request may be served again, and an outer cache may still wait for it.
        if (_awaitedByRequest.get(request) !== awaited) return
        if (outer === undefined) _awaitedByRequest.delete(request)
        else _awaitedByRequest.set(request, outer)
      },
    }
    _awaitedByRequest.set(request, awaited)
    if (!mayBeCopied) return awaited

    _awaitedByToken.set(token, awaited)
    try {
      request.headers.set(RENDER_HEADER, token)
    } catch {
      // Deno and Workers: the headers of an incoming request cannot be set.
      const headers = new Headers(request.headers)
      headers.set(RENDER_HEADER, token)
      sent = new Request(request, { headers })
      _awaitedByRequest.set(sent, awaited)
    }

    return awaited
  },
  awaitedRequest: (request) => awaitedRender(request)?.asked,
  renderSignal(request) {
    let awaited = awaitedRender(request)
    while (awaited !== undefined && awaited.signal === undefined) awaited = awaited.outer

    return awaited?.signal
  },
  noteAppMiddleware() {
    const request = _requests.read()?.request
    let awaited = request === undefined ? undefined : awaitedRender(request)
    for (; awaited !== undefined; awaited = awaited.outer) awaited.ranMiddleware = true
  },
  holdActive() {
    const active = _requests.renderer()
    if (active === undefined || active.kind !== 'handler' || active.holds <= 0) return undefined

    return handlerScope(holdRequest(active))
  },
  markPerVisitor() {
    const active = _requests.read()
    if (active !== undefined) active.mark.perVisitor = true
  },
  perVisitor() {
    return _requests.read()?.mark.perVisitor === true
  },
  contextOfRequest(ctx) {
    const mark = _requests.read()?.mark
    if (mark !== undefined) _markOfContext.set(ctx, mark)
  },
  sessionMarker(ctx) {
    const mark = (ctx === undefined ? undefined : _markOfContext.get(ctx)) ?? _requests.read()?.mark

    return () => {
      if (mark !== undefined) mark.usedSession = true
    }
  },
  usedSession() {
    return _requests.read()?.mark.usedSession === true
  },
  showedFallback() {
    return _requests.read()?.mark.showedFallback === true
  },
  fallbackStatus() {
    let status: number | undefined
    for (const entry of _requests.read()?.mark.statuses ?? []) {
      if (scopeLive(entry.scope) && (status === undefined || entry.status > status)) status = entry.status
    }

    return status
  },
  onCaughtError(listener) {
    const mark = _requests.read()?.mark
    // The outermost handler of the request listens (zero's inner handler
    // shares its `onError`).
    if (mark !== undefined && mark.onCaught === undefined) mark.onCaught = listener
  },
  reportedError(err) {
    return _requests.read()?.mark.reported?.has(err) === true
  },
  caughtError() {
    for (const error of _requests.read()?.mark.reported ?? []) return { error }

    return undefined
  },
  currentRequest: currentRequestOfFrame,
  outside: (fn) => _requests.exit(() => _stylerBags.exit(fn)),
})

// Dev: an effect / computed created after its request ended (an un-awaited
// promise, a body read after the handler returned) is disposed at once and
// never runs again. Say so instead of failing silently.
if (process.env.NODE_ENV !== 'production') {
  let warned = false
  _setStoppedScopeAddHook((scope) => {
    if (warned || _requests.renderer()?.scope !== scope) return
    warned = true
    console.warn(
      '[Pyreon] An effect() or computed() was created after its server request ended (in a timer, an un-awaited ' +
        'promise, or a response body read after the handler returned). It ran once and will never run again. ' +
        'Create it while the request is active; for a streamed response body, return holdUntilBodyEnds(response) ' +
        "from @pyreon/server so the request stays open until the body ends.",
    )
  })
}

/** Render `root` under `req`, which the caller holds; release it when the render ends. */
function renderHeld(req: RequestCtx, root: VNode): string | Promise<string> {
  let r: MaybeAsync
  try {
    r = insideFrameOwner() ? atReader(() => renderAlone(rootValue(root))) : renderAlone(rootValue(root))
  } catch (err) {
    passOn(req.mark, err)
    releaseRequest(req)
    throw err
  }
  if (typeof r === 'string') {
    releaseRequest(req)
    return r
  }

  return r
    .catch((err: unknown) => {
      passOn(req.mark, err)
      throw err
    })
    .finally(() => releaseRequest(req))
    .then(String)
}

/**
 * The async parts of a page start together and are awaited in page order. A render that
 * fails ends with the first error, and does not come to the parts behind it. So each part
 * goes through here where it starts: its error is handled, and what the caller of the render
 * did not get (`passOn`) is reported when the request ends.
 */
function asyncPart<T>(part: T): T {
  if (part instanceof Promise) {
    const mark = _requests.renderer()?.mark
    part.catch((err: unknown) => {
      if (mark === undefined) logPartError(err)
      else if (mark.partErrors?.has(err) !== true) {
        ;(mark.partErrors ??= new Map()).set(err, false)
        if (mark.live <= 0) reportPartError(mark, err)
      }
    })
  }

  return part
}

/**
 * The promises in `node`, a part of the page that is not rendered yet: the app started them
 * when it built it. Only a render that waits or throws asks for them, so a page that does
 * neither is never walked. Nothing is walked twice in a request (`walked`): what waits inside
 * a layout makes every layout around it wait too, and each of them holds the same children.
 */
function asyncParts(node: unknown): void {
  if (!holdsParts(node)) return
  const mark = _requests.renderer()?.mark
  walkParts(node, mark === undefined ? new WeakSet() : (mark.walked ??= new WeakSet()))
}

function walkParts(node: unknown, walked: WeakSet<object>): void {
  const inner = _isVNode(node) ? childrenOf(node) : node instanceof StreamHole ? node.node : node
  if (inner === node && !Array.isArray(node) && !(node instanceof Promise)) return
  if (!isObject(inner) || (Array.isArray(inner) && !inner.some(isObject)) || walked.has(inner)) return
  walked.add(inner)
  if (Array.isArray(inner)) for (const child of inner) walkParts(child, walked)
  else if (inner instanceof Promise) asyncPart(inner)
  else walkParts(inner, walked)
}

/** Whether `walkParts` can find something, as far as a look at the children tells: most elements hold a text. */
function holdsParts(node: unknown): boolean {
  if (!isObject(node)) return false
  const inner = _isVNode(node) ? childrenOf(node) : node

  return Array.isArray(inner) ? inner.some(isObject) : isObject(inner)
}

const isObject = (x: unknown): x is object => typeof x === 'object' && x !== null

/** JSX puts the children of a component into its props. A getter there starts nothing before it is read. */
function childrenOf(vnode: VNode): unknown {
  return vnode.children.length > 0 || typeof vnode.type !== 'function'
    ? vnode.children
    : Object.getOwnPropertyDescriptor(vnode.props, 'children')?.value
}

/** A tree that a stream has begun and not finished: the promises in it are handled when the stream waits. */
interface OpenTree {
  node: unknown
  readonly all: OpenTree[]
}

/** Begin a tree that the app has just built. `undefined`: no promise is in it. */
const openTree = (node: unknown): OpenTree | undefined => (holdsParts(node) ? addTree(node) : undefined)

function addTree(node?: unknown): OpenTree {
  const all = _streamCtxAls.getStore()?.trees ?? []
  const tree = { node, all }
  all.push(tree)

  return tree
}

/** End a tree. One that threw still has its `node`: nothing renders the rest of it now. */
function closeTree(tree: OpenTree | undefined): void {
  if (tree === undefined) return
  const { all } = tree
  // Boundaries stream side by side, so it is not always the last one.
  if (all[all.length - 1] === tree) all.pop()
  else all.splice(all.lastIndexOf(tree), 1)
  asyncParts(tree.node)
}

/** A hole that threw at once. */
class FailedHole {
  constructor(readonly err: unknown) {}
}

/**
 * Render a hole of a template that is not text, under the namespace path the compiler gave
 * it. `sole`: an accessor gives its value without markers (see `_escSole`). When it throws,
 * the holes behind it still have to start, because what the app gave them may be running: the
 * template throws the error on when it has them all (`_collectHoles`).
 */
function renderHole(node: VNodeChild, ns: string | undefined, sole = false): HoleHtml {
  try {
    return asyncPart(ns === undefined ? renderHoleValue(node, sole) : holeInNs(node, ns, sole))
  } catch (err) {
    return new FailedHole(err) as unknown as string
  }
}

// Closures of their own: one in `_esc`, `_escSole` or `renderHole` holds the
// arguments, and then every call of those allocates for it, plain text included.
const holeAtReader = (node: VNodeChild, ns: string | undefined, sole: boolean): HoleHtml =>
  atReader(() => renderHole(node, ns, sole))

const holeInNs = (node: VNodeChild, ns: string, sole: boolean): HoleHtml => {
  const render = (): HoleHtml => renderIn(nsAfterPath(ns), () => renderHoleValue(node, sole))

  return ns.includes('c') ? inClosed(render) : render()
}

/**
 * A hole is a place of its own, because the holes of a template are rendered
 * before they are joined. `_ssrConcat` finds what stands in front of an async
 * one, so a hole that was left open says it. Nothing stands beside a sole one.
 */
function renderHoleValue(node: VNodeChild, sole: boolean): HoleHtml {
  if (sole) {
    const value = typeof node === 'function' ? accessorValue(node as () => VNodeChild) : node
    if (typeof value !== 'string' && typeof value !== 'number') return renderAlone(value)
    // Text is all there is, so there is no place to keep (`renderAlone`).
    entered = LOST

    return typeof value === 'string' ? escapeHtml(value) : String(value)
  }
  const html = renderFrom(0, renderNode, node)
  if (html instanceof OpenHtml) openHole = true

  return html
}

/** The caller of a render gets `err`, so it is not reported here. */
function passOn(mark: VisitorMark | undefined, err: unknown): void {
  if (mark !== undefined) (mark.partErrors ??= new Map()).set(err, true)
}

function reportPartError(mark: VisitorMark, err: unknown): void {
  // `redirect()` and `notFound()` are no failures, and a boundary reports what it caught.
  if (_isFlowControl(err) || !firstReport(mark, err)) return
  logPartError(err)
  reportContained(mark, err, 'Anonymous')
}

function logPartError(err: unknown): void {
  if (process.env.NODE_ENV !== 'production') console.error('[Pyreon SSR] An async part of the page failed:', err)
}

// ─── Per-request styler SSR scope ───────────────────────────────────────────
// @pyreon/styler's `sheet` is a module-level singleton whose SSR accumulation
// state (rule buffer + streaming flush watermark) used to be instance fields —
// so two CONCURRENT streaming renders shared one buffer and one watermark, and
// request A's per-boundary flush advanced the watermark past request B's rules
// (FOUC / cross-request CSS). runtime-server owns the request lifecycle and can
// use AsyncLocalStorage (the styler is browser-safe and cannot import
// `node:async_hooks`), so it provides an OPAQUE per-request bag here; the styler
// stashes its own state inside it and falls back to its instance state when no
// scope is active (unchanged behaviour for direct callers). Additive: existing
// paths keep working; concurrent streams now get isolated buffers.
_setServerGlobal(__pkgName, '__PYREON_STYLER_REQUEST_STATE__', () => _stylerBags.read(), true)

/**
 * Establish a fresh styler SSR scope, inheriting an active one (nested renders).
 *
 * STREAMING ONLY, and that is the whole point. The bug being fixed is the flush
 * WATERMARK interleaving between two concurrent streams — request A's
 * per-boundary flush advancing past request B's rules, which OMITS CSS and
 * shows as FOUC. `flushSSRPending` exists only on the streaming path.
 *
 * A bare `renderToString` is NOT scoped: its callers read the buffer AFTER
 * it returns (`renderToString(...)` then `getStyleTag()` / `getStyleRules()`
 * — the rocketstyle-collapse resolver and direct users), and a scope would
 * put every rule in a bag that is gone by the time they read.
 *
 * `runWithRequestContext` IS scoped, because its callers (`renderPage`, the
 * streaming handler) render and read inside the same call. Inside a scope the
 * request's buffer holds only the rules its render touched — the styler marks
 * cached classes used on every render (`sheet.markUsed`) and emits
 * module-level keyframes / static globals as ambient rules — so a page's CSS
 * no longer depends on which pages rendered before it.
 */
function withStylerSSRScope<T>(fn: () => T): T {
  // Reuse the active bag only inside a render frame (a nested render). A
  // handler frame's bag holds the rules ITS renders inserted (an email built
  // in an API route); the page render must never see them.
  if (_stylerBags.renderer() !== undefined && activeRender() !== undefined) return fn()
  return _stylerBags.run({}, fn)
}

// ─── <select value> SSR support (PZ-09) ─────────────────────────────────────
// <select> has NO `value` CONTENT attribute — serializing it emits a DEAD
// attribute the parser ignores, so SSR'd pages shipped with the FIRST option
// selected regardless of the value prop. Instead the selection intent is carried
// the way HTML expresses it: the matching <option> gets a `selected` attribute.
// The nearest-enclosing-select frame flows to option rendering via
// AsyncLocalStorage, so concurrent renders / streams can never observe each
// other's frame. Hydration parity: the client applies `select.value` AFTER
// children mount, selecting the same option the markup marked.

interface SelectValueFrame {
  /** String-coerced select value — HTMLSelectElement.value setter semantics. A list: every option in it. */
  value: string | string[]
  /** The `.value` setter selects only the FIRST matching option. */
  matched: boolean
}

const _selectValueAls = new AsyncLocalStorage<SelectValueFrame>()

/**
 * Build the frame for a `<select>` about to render its children. `null` when
 * the select carries no usable value: absent, null or undefined (no selection
 * intent — an option's own `selected` attribute stays authoritative, matching
 * the client where applyStaticProp's null branch never assigns the property).
 * Function values (compiler-emitted signal thunks) are called
 * once — SSR is one-shot. Array values (a `multiple` idiom Pyreon does NOT
 * support client-side either — `select.value = arr` coerces to a string)
 * String()-coerce the same way the client property assignment would. An
 * element of a React or Preact app (`layered`) takes a list on both sides.
 */
function makeSelectFrame(props: Record<string, unknown>, layered: boolean): SelectValueFrame | null {
  if (!('value' in props)) return null
  let v: unknown = props.value
  if (typeof v === 'function') v = callInRender(v as () => unknown)
  if (v == null) return null
  const value = layered && props.multiple && Array.isArray(v) ? v.map(String) : String(v)

  return { value, matched: false }
}

/**
 * ` selected` when this `<option>` matches the nearest enclosing `<select>`'s
 * value prop; `''` otherwise. The option's comparison value comes from its
 * `value` prop (function values called once), falling back to the option's
 * TEXT per HTML semantics (HTMLOptionElement.value → `.text`: descendant
 * text, ASCII-whitespace stripped and collapsed); a non-text child makes the
 * fallback unknowable → no match. Options that declare their OWN `selected`
 * prop are skipped (author-controlled selection — note the CLIENT `.value`
 * setter would deselect them post-hydration; passing both `value` on the
 * select and `selected` on a different option is contradictory input).
 * First match only — mirrors the `.value` setter.
 */
function optionSelectedAttr(props: Record<string, unknown>, children: VNodeChild[]): string {
  const frame = _selectValueAls.getStore()
  if (!frame || frame.matched) return ''
  if ('selected' in props) return ''
  let v: unknown = 'value' in props ? props.value : undefined
  if (typeof v === 'function') v = callInRender(v as () => unknown)
  let optValue: string
  if (v == null) {
    const acc = { text: '' }
    if (!collectOptionText(children, acc)) return ''
    optValue = acc.text.replace(/\s+/g, ' ').trim()
  } else {
    optValue = String(v)
  }
  if (Array.isArray(frame.value)) return frame.value.includes(optValue) ? ' selected' : ''
  if (optValue !== frame.value) return ''
  frame.matched = true

  return ' selected'
}

/**
 * Accumulate an option's descendant text; `false` when a non-text child
 * (component, element, function) makes the fallback value unknowable.
 */
function collectOptionText(children: VNodeChild[], acc: { text: string }): boolean {
  for (const child of children) {
    if (child == null || typeof child === 'boolean') continue
    if (typeof child === 'string' || typeof child === 'number') {
      acc.text += String(child)
      continue
    }
    if (Array.isArray(child)) {
      if (!collectOptionText(child, acc)) return false
      continue
    }

    return false
  }

  return true
}

// ─── Public API ───────────────────────────────────────────────────────────────

/** Render a VNode tree to an HTML string. Supports async component functions. */
export async function renderToString(root: VNode | null): Promise<string> {
  if (root === null) return ''
  _count('runtime-server.render')
  // Inside an active request context, INHERIT it: request-level `provide()`
  // frames (middleware locals, request-scoped DI) are visible to the rendered
  // components, so `useRequestLocals()` resolves. Per-component trims restore
  // the stack to each component's entry length, so inherited request frames
  // survive the render untouched. Bare calls (no surrounding request context)
  // get a fresh isolated stack.
  // Only a RENDER frame is inherited: called from a handler frame (an email
  // rendered by an API route) this opens a fresh request, as on a server with
  // no handler frame, so the render never sees the handler's state (#5012).
  const active = activeRender()
  if (active !== undefined) {
    const own = joinRequest(active)

    // A string holds the content of every `<Suspense>`, also one that a component of a streamed page asks for.
    return _streamCtxAls.run(undefined, () => _requests.run(own, renderHeld, own, root))
  }
  // NOT `withStylerSSRScope` — see its doc comment. String-mode SSR reads the
  // buffer AFTER this returns, which is the documented pattern; scoping here
  // hides every rule from that read.
  return openRequest((req) => renderHeld(startRender(req), root))
}

/** Options of {@link runWithRequestContext}. */
export interface RequestContextOptions {
  /**
   * The incoming `Request` this context serves, for a custom server that
   * renders without `createHandler` / zero: `currentRequest()` (and so
   * `useCookie` during the render) then reads THIS request. Omitted, the
   * context serves the request of the frame it opens in (a `createHandler` /
   * zero request), or none.
   */
  request?: Request | undefined
}

/**
 * Run an async function with a fresh, isolated context stack and store registry.
 * Useful when you need to call Pyreon APIs (e.g. useHead, prefetchLoaderData)
 * outside of renderToString but still want per-request isolation.
 *
 * @example
 * // A custom server: every render inside reads this request's cookies.
 * const html = await runWithRequestContext(() => renderToString(h(App, null)), { request })
 */
export function runWithRequestContext<T>(fn: () => Promise<T>, options?: RequestContextOptions): Promise<T> {
  // A request context is also a styler SSR scope: every string-mode consumer
  // (`renderPage` — createHandler, zero dev SSR, SSG) renders AND reads its
  // styles inside this call, so the rules one request inserts can no longer
  // leak into the next request's `<style>` (the shared instance buffer was
  // never reset — a page's CSS grew with every other page rendered before it).
  //
  // The request ends when `fn` settles — unless a stream started inside it is
  // still running, which holds it until the stream ends (see `RequestCtx.holds`).
  return withStylerSSRScope(() =>
    openRequest(async (req) => {
      try {
        return await fn()
      } finally {
        releaseRequest(req)
      }
    }, options?.request),
  )
}

/**
 * Render a VNode tree to a Web-standard ReadableStream of HTML chunks.
 *
 * True progressive streaming: HTML is flushed to the client as soon as each
 * node is ready. Synchronous subtrees are enqueued immediately; async component
 * boundaries are awaited in-order and their output is enqueued as it resolves.
 *
 * Suspense boundaries are streamed out-of-order: the fallback is emitted
 * immediately, and the resolved children are sent as a `<template>` + inline
 * swap script once ready — without blocking the rest of the page.
 *
 * Each renderToStream call gets its own isolated ALS context stack.
 */
export interface RenderToStreamOptions {
  /**
   * AbortSignal to cancel in-flight Suspense work when the client
   * disconnects (browser back-button, navigation, fetch reader closes,
   * etc.). On abort, the stream's `cancel()` fires the signal —
   * pending Suspense boundaries are abandoned (the fallback HTML they
   * already wrote stays in the buffer that's now closed) and the
   * background async work they spawned is no longer awaited. The work
   * itself isn't forcibly killed (JS has no async cancellation
   * primitive at the language level), but the framework stops blocking
   * on it. Pass your own signal from upstream (e.g. a `Request.signal`)
   * to chain abort propagation.
   */
  signal?: AbortSignal
  /**
   * Per-boundary Suspense timeout in milliseconds. When an async
   * Suspense child doesn't resolve within this window, its fallback
   * stays visible (the resolved content is dropped — no `<template>`
   * + swap script is emitted) and a dev-mode warning fires. Defaults
   * to 30_000 (30s); unset behavior is byte-identical to the
   * pre-config implementation.
   *
   * Ops control: tighten this for tight-SLA deploys (5_000–10_000 is
   * typical for user-facing apps where a fallback is preferable to a
   * delayed full render). Loosen it (or pass `Infinity` to disable)
   * for renders that legitimately need long async work — exports,
   * reports, scheduled jobs, etc.
   *
   * Values ≤0 or `NaN` fall back to the default. `Infinity` is honored
   * verbatim — the timeout race is skipped entirely so a hung boundary
   * keeps the stream open until the AbortSignal fires or the consumer
   * cancels.
   */
  suspenseTimeoutMs?: number
  /**
   * Per-request CSP nonce. When set, every inline `<script>` and `<style>`
   * the stream emits (the Suspense swap helper, each swap call, styler
   * flushes) carries it, so a strict `script-src 'nonce-…'` policy admits
   * them. Without it streaming forced apps onto `'unsafe-inline'`.
   */
  nonce?: string
  /**
   * Called once, at the stream's FIRST flush point, and its return value goes
   * out ahead of everything rendered so far, in the first chunk. The first
   * flush point is the first of: the shell's first real wait outside a
   * pending Suspense boundary (an awaited async component, a `lazy()` whose
   * chunk is still loading, a Promise child, an async template hole), the
   * first 4 KB batch (`STREAM_FLUSH_BYTES`), or the end of the shell. So
   * nothing is delayed beyond the synchronous render up to that point, and
   * what that render collected (the `useHead()` registrations a document
   * `<head>` needs) can be written in front of it. A wait inside a Suspense
   * boundary's children is not a flush point. A throwing `shellPrefix` is
   * logged and the stream goes on without a prefix.
   * `@pyreon/server`'s stream mode uses it for the document head.
   * Unset, the stream's bytes are unchanged. Its chunks are too, except that
   * a `lazy()` whose chunk is still loading and a Promise child now flush what
   * rendered before them (with or without `shellPrefix`), so such a shell
   * sends one more, earlier chunk.
   *
   * Added in 0.56.
   */
  shellPrefix?: () => string
  /**
   * Called wherever the stream may write markup at the top level of its
   * output, once the prefix went out: after the shell has rendered, after each
   * resolved Suspense boundary's swap, and before the stream ends. A non-empty
   * return is written there. `@pyreon/server` uses it to deliver `useHead()`
   * registered after the first chunk. A throwing `interleave` is logged and
   * skipped.
   *
   * `last` (since 0.60) is `true` for the one call before the stream ends,
   * when everything has rendered.
   *
   * Added in 0.56.
   */
  interleave?: (last: boolean) => string
  /**
   * Called before the content of each part that the stream had to wait for,
   * once the prefix went out: an awaited component or a promise of the shell,
   * and the swap of a resolved Suspense boundary. A non-empty return is
   * written in front of it as it is, without escaping, so the browser reads it
   * first. `@pyreon/server` uses it for the stylesheets that the part needs.
   * The place can be anywhere in the shell: what is written must take itself
   * out of the document again, because the app starts on the elements around
   * it. A throwing `beforePart` is logged and skipped.
   *
   * Added in 0.62.
   */
  beforePart?: () => string
  /**
   * Called with each `redirect()` or `notFound()` a component threw that the
   * stream contained: the component was left out in place, or a late Suspense
   * boundary kept its fallback. Once the response has started the stream can
   * no longer answer it with a status, so the host decides what to do with
   * it. `@pyreon/server` answers a `redirect()` with a 3xx when the headers
   * have not gone out yet, and with a client-side redirect after that. A
   * throwing `onFlowControl` is logged and the stream goes on.
   *
   * Added in 0.59.
   */
  onFlowControl?: (thrown: unknown) => void
}

/**
 * Resolve the Suspense timeout. Invalid input (≤0, NaN) falls back to
 * 30_000 — same as pre-config behavior. `Infinity` is preserved so the
 * boundary code can detect it and skip the race entirely.
 */
function resolveSuspenseTimeout(userTimeout: number | undefined): number {
  if (userTimeout === Infinity) return Infinity

  return userTimeout !== undefined && Number.isFinite(userTimeout) && userTimeout > 0 ? userTimeout : 30_000
}

/**
 * Chain the caller's `signal` to a stream's own controller, returning the
 * detach. Every end of the stream (close, error, cancel) calls it: the listener
 * used to come off only when the caller's signal aborted, so a caller sharing
 * one long-lived signal across renders (a shutdown signal, a reused connection
 * signal) kept one listener, and the stream it closes over, per render.
 */
function chainCallerSignal(caller: AbortSignal | undefined, ac: AbortController): () => void {
  if (caller === undefined) return _noop
  if (caller.aborted) {
    ac.abort(caller.reason)
    return _noop
  }
  const onAbort = (): void => ac.abort(caller.reason)
  caller.addEventListener('abort', onAbort, { once: true })
  let attached = true

  return () => {
    // Once: cancel and the body's own end both reach here.
    if (!attached) return
    attached = false
    caller.removeEventListener('abort', onAbort)
  }
}

const _noop = (): void => {}

const untilAborted = (signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) resolve()
    else signal.addEventListener('abort', () => resolve(), { once: true })
  })

/**
 * The page of the active request is not whole: a part of it is missing, or its
 * render ended early. ISR, SSG and `prerender()` never keep it, as they never
 * keep a page that showed a fallback.
 */
function markIncomplete(): void {
  const mark = _requests.renderer()?.mark
  if (mark !== undefined) mark.showedFallback = true
}

/** Call a `renderToStream` hook; a throw is logged and yields `''` (the stream goes on). */
function callStreamHook(hook: () => string, name: string): string {
  try {
    return hook()
  } catch (err) {
    console.error(`[Pyreon] renderToStream: options.${name} threw; the stream goes on without its output. Fix the hook so it returns a string.`, err)
    markIncomplete()

    return ''
  }
}

interface StreamOutput {
  releaseShell: () => void
  hasOutput: () => boolean
  /** `end`: nothing comes behind it, so the first half of a character goes out too. */
  flush: (end?: boolean) => void
  interleave: (last?: boolean) => void
  beforePart: () => void
  enqueue: (chunk: string) => void
  /** See `StreamCtx.unplaced`. */
  unplaced: StreamCtx['unplaced']
}

/** The batched output of one `renderToStream`: the shell hold, the flush points, `interleave` and `beforePart`. */
function createStreamOutput(
  write: ChunkWriter,
  signal: AbortSignal,
  options: RenderToStreamOptions,
): StreamOutput {
  let pendingOut = ''
  const unplaced: StreamCtx['unplaced'] = new Map()
  // Held until the first flush point when the caller writes a prefix from
  // what the render collected so far (see `shellPrefix`); cleared on release.
  let shellPrefix = options.shellPrefix
  let shellHeld = shellPrefix !== undefined
  const releaseShell = (): void => {
    if (shellPrefix === undefined) return
    const prefix = shellPrefix
    shellPrefix = undefined
    shellHeld = false
    pendingOut = callStreamHook(prefix, 'shellPrefix') + pendingOut
  }
  /** Whether `flush` has something to hand over now, also when a late boundary calls it. */
  const hasOutput = (): boolean => !shellHeld && pendingOut !== ''
  const flush = (end = false): void => {
    if (shellHeld) {
      // A boundary's own wait (or its swap, landing before the shell's
      // first flush point) leaves the shell held: the shell is not waiting.
      if (_requests.renderer()?.inBoundary) return
      releaseShell()
    }
    if (pendingOut === '') return
    const out = pendingOut
    pendingOut = ''
    if (!signal.aborted) pendingOut = write(out, end)
  }
  const { interleave: interleaveHook, beforePart: beforePartHook } = options
  const interleave = (last = false): void => {
    if (shellHeld || interleaveHook === undefined || signal.aborted) return
    const out = callStreamHook(() => interleaveHook(last), 'interleave')
    if (out !== '') pendingOut += out
  }
  const beforePart = (): void => {
    if (shellHeld || beforePartHook === undefined || signal.aborted) return
    pendingOut += callStreamHook(beforePartHook, 'beforePart')
  }
  const enqueue = (chunk: string): void => {
    if (signal.aborted) return // stop appending after abort
    pendingOut += chunk
    if (unplaced.size > 0) placesWritten(unplaced, chunk)
    if (pendingOut.length >= STREAM_FLUSH_BYTES) flush()
  }

  return { releaseShell, hasOutput, flush, interleave, beforePart, enqueue, unplaced }
}

/**
 * Render to a stream of UTF-8 bytes, which a `Response` takes as its body on
 * every runtime. To read it as text, pipe it through a `TextDecoderStream`.
 */
export function renderToStream(
  root: VNode | null,
  options: RenderToStreamOptions = {},
): ReadableStream<Uint8Array<ArrayBuffer>> {
  _count('runtime-server.stream')
  // Internal AbortController — fires when EITHER the caller's signal
  // aborts (upstream cancellation, e.g. `Request.signal`) OR the consumer
  // of the stream calls `.cancel()` (client closed the fetch reader).
  const ac = new AbortController()
  const signal = ac.signal
  const detachCaller = chainCallerSignal(options.signal, ac)
  const suspenseTimeoutMs = resolveSuspenseTimeout(options.suspenseTimeoutMs)
  // Sanitized to a bare token so it can never break out of the attribute.
  const nonce = options.nonce ? options.nonce.replace(/["'<>\s]/g, '') : ''
  const nonceAttr = nonce ? ` nonce="${nonce}"` : ''
  const hold = new StreamRequestHold()

  return new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      const { releaseShell, hasOutput, flush, interleave, beforePart, enqueue, unplaced } = createStreamOutput(chunkWriter(controller, options), signal, options)
      let bid = 0
      const held: HeldBoundary[] = []
      // Not in the resolution of a late Suspense boundary.
      const inShell = (): boolean => _requests.renderer()?.inBoundary !== true
      const ctx: StreamCtx = {
        pending: [],
        nextId: () => bid++,
        mainEnqueue: enqueue,
        signal,
        suspenseTimeoutMs,
        nonceAttr,
        flush: () => {
          if (inShell()) releaseHeld(held)
          flush()
        },
        wait: () => {
          const shellWaits = inShell()
          if (shellWaits) {
            releaseHeld(held)
            releaseShell()
          }
          if (shellWaits || hasOutput()) writeStyles(ctx, 'shell')
          flush()
        },
        held,
        trees: [],
        shell: openBufferFrame(undefined),
        unplaced,
        interleave,
        beforePart,
        onFlowControl: options.onFlowControl,
        swapHelperWritten: false,
        lateSwaps: [],
      }
      // One shared abort-promise — registered ONCE, resolved on signal
      // abort. Racing each pending batch against this lets the drain
      // loop exit promptly when the consumer hangs up, without accruing
      // one abort listener per loop iteration.
      const abortPromise = untilAborted(signal)

      // Same request-context inheritance as `renderToString`: inside
      // `runWithRequestContext`, reuse the active request stack + store so
      // request-level `provide()` frames reach streamed components.
      const streamBody = () =>
        _streamCtxAls
          .run(ctx, async () => {
            await streamTree(rootValue(root), enqueue)
            ctx.shell.release()
            // The shell is complete: hand it over before waiting on boundaries.
            // First the prefix: its `<head>` takes the styles the shell used,
            // unless it went out before. Then what it could not take.
            releaseShell()
            writeStyles(ctx, 'shell')
            // Late swaps still waiting for HTML content: the shell's end is.
            writeLateSwaps(ctx, enqueue)
            interleave()
            flush()
            // Drain all pending Suspense resolutions (which may spawn nested
            // ones). Each batch is RACED against the abort signal so a mid-flight
            // child doesn't keep us blocked after the consumer hung up.
            while (ctx.pending.length > 0) {
              if (signal.aborted) break
              const batch = Promise.all(ctx.pending.splice(0))
              await Promise.race([batch, abortPromise])
            }
            // ALWAYS close — gracefully on natural completion AND on abort.
            // (`if (!aborted) close()` left the stream open forever on cancel,
            // hanging the reader.) Wrapped because `cancel()` may have closed it.
            // The request ends BEFORE the reader can observe the end.
            interleave(true)
            flush(true)
            if (signal.aborted) markIncomplete()
            detachCaller()
            hold.release()
            try {
              controller.close()
            } catch {
              /* already closed (e.g. cancel raced ahead) */
            }
          })
          .catch((err) => {
            markIncomplete()
            detachCaller()
            // Aborts are expected, not errors — close silently to mirror
            // a normal end-of-stream when the consumer hung up.
            passOn(activeRender()?.mark, err)
            hold.release()
            if (signal.aborted) {
              try {
                controller.close()
              } catch {
                /* already closed */
              }

              return
            }
            // Deliver what rendered before the failure, then error the stream.
            releaseShell()
            flush(true)
            controller.error(err)
          })

      return hold.run(streamBody)
    },
    cancel(reason) {
      // Consumer (browser fetch reader) closed the stream — propagate to
      // the internal controller so in-flight Suspense work stops being
      // awaited.
      detachCaller()
      ac.abort(reason)
      hold.release()
    },
  })
}

/**
 * The request a stream holds: the active one it inherits (held until the
 * stream ends), or its own. Released exactly once — when the body settles, or
 * on cancel, since a shell parked on an await that never settles would
 * otherwise hold it forever.
 */
class StreamRequestHold {
  private req: RequestCtx | undefined

  run(body: () => Promise<void>): Promise<void> {
    // Inherits a RENDER frame only (see `renderToString`).
    const active = activeRender()
    if (active !== undefined) {
      const own = joinRequest(active)
      this.req = own
      const run = (): Promise<void> => _requests.run(own, body)

      return insideFrameOwner() ? atReader(run) : run()
    }

    return withStylerSSRScope(() =>
      openRequest((r) => {
        this.req = startRender(r)

        return body()
      }),
    )
  }

  release(): void {
    const r = this.req
    this.req = undefined
    if (r !== undefined) releaseRequest(r)
  }
}

// ─── Streaming renderer ───────────────────────────────────────────────────────

/** Stream `children` in order, at one place until one of them writes a node (see `Place`). */
async function streamList(
  children: readonly VNodeChild[],
  enqueue: (s: string) => void,
  at?: Place,
): Promise<void> {
  for (const child of children) {
    if (at === undefined && entersComponents(child)) at = { entered: 0 }
    await streamNode(child, enqueue, at)
  }
}

async function streamVNode(vnode: VNode, enqueue: (s: string) => void, at?: Place): Promise<void> {
  if (vnode.type === Fragment) {
    await streamList(vnode.children, enqueue, at)
    return
  }

  if (vnode.type === (ForSymbol as unknown as string)) {
    const { each, children, by } = vnode.props as unknown as ForProps<unknown>
    enqueue('<!--pyreon-for-->')
    // Defensive: `each` is normally `_rp(() => arr)` (a function).
    // `makeReactiveProps` in `mergeChildrenIntoProps` invokes `_rp` getters
    // when the For COMPONENT runs, which flips `props.each` to the resolved
    // array on the re-emitted ForSymbol vnode. Accept both forms.
    const items = typeof each === 'function' ? callInRender(each) : (each as Iterable<unknown>)
    // Same block shape as `renderForItems` (see `isElementVNode`) — the two
    // must agree byte for byte, or a streamed page hydrates differently.
    const leadKeys: string[] = []
    let marked = false
    // The row that is streamed now: each is built when its turn comes.
    const tree = addTree()
    // A row that throws still closes the list's range (see `streamElementNode`).
    try {
      for (const item of items) {
        const key = by(item)
        const row = callInRender(children, item)
        tree.node = row
        if (!marked && isElementVNode(row)) {
          leadKeys.push(safeKeyForMarker(key))
        } else if (!marked && isComponentVNode(row)) {
          const { single, html } = await bufferComponentRow(row)
          if (single) leadKeys.push(safeKeyForMarker(key))
          else {
            marked = true
            _count('runtime-server.for.keyMarker')
            enqueue(`<!--k:${safeKeyForMarker(key)}-->`)
          }
          enqueue(html)
          continue
        } else {
          marked = true
          _count('runtime-server.for.keyMarker')
          enqueue(`<!--k:${safeKeyForMarker(key)}-->`)
        }
        await streamNode(row as VNodeChild, enqueue)
      }
      tree.node = undefined
    } finally {
      closeTree(tree)
      closeForRange(leadKeys, enqueue)
    }

    return
  }

  // Nothing here on the server — see `renderNode`.
  if (vnode.type === (PortalSymbol as unknown as string)) return

  if (typeof vnode.type === 'function') {
    await streamComponentNode(vnode, enqueue, at)
    return
  }

  if (isWhole(vnode.type as string)) await inOneString(vnode.type as string, enqueue, (write) => streamElementNode(vnode, write))
  else await streamElementNode(vnode, enqueue)
}

/**
 * A `<For>` component row, classified by its render (see `renderForItems`):
 * it streams into a buffer until the marker decision is known. The buffer is
 * a frame, so a `<Suspense>` inside the row does not swap before it lands.
 */
async function bufferComponentRow(row: VNode): Promise<{ single: boolean; html: string }> {
  let html = ''
  const frame = openBufferFrame(_bufferFrameAls.getStore())
  try {
    const single = await _bufferFrameAls.run(frame, () =>
      streamComponentNode(row, (c) => {
        html += c
      }),
    )

    return { single, html }
  } finally {
    frame.release()
  }
}

/**
 * `<For>`'s closing marker, naming the keys of its leading single-element rows.
 * Everything between `<` and `>` goes out as one string (see `streamPart`),
 * however many keys there are: a chunk may be longer than a batch.
 */
function closeForRange(leadKeys: string[], enqueue: (s: string) => void): void {
  enqueue(leadKeys.length === 0 ? '<!--/pyreon-for-->' : `<!--/pyreon-for:${leadKeys.join(' ')}-->`)
}

/**
 * Streams a component; resolves to whether it rendered exactly one element —
 * the same STRUCTURAL classification `renderComponent` records, so `<For>`'s
 * string and stream output agree.
 */
async function streamComponentNode(
  vnode: VNode,
  enqueue: (s: string) => void,
  at?: Place,
): Promise<boolean> {
  if (vnode.type === Suspense) {
    if (at !== undefined) at.entered = 0
    await streamSuspenseBoundary(vnode, enqueue)
    return false
  }
  let single = false
  // An async component's range is open (`<!--$pas-->` written) until its
  // output has streamed: a failure inside it closes the range after the marker.
  let asyncOpen = false
  let tree: OpenTree | undefined
  _count('runtime-server.component')
  // Snapshot the context stack BEFORE the component renders so we can pop frames
  // pushed via `provide()` after children stream. We do NOT run user unmount hooks
  // during SSR — that would clear state still needed by post-render extraction
  // (`useHead` removes its tags in `onUnmount`, which would wipe them before
  // `renderWithHead` reads them).
  let req = _requests.read()
  const stackLenBefore = (req?.stack ?? _fallbackStack).length
  try {
    // A `lazy()` whose chunk has not landed renders as NOTHING — wait for it,
    // exactly as an async component is awaited. Inside a Suspense boundary this
    // runs in the boundary's own async resolution, after the fallback flushed.
    // On the shell path it is a real wait, so a flush point (`shellPrefix`).
    // Probed again after each wait, as the string path does by recursing: when
    // concurrent requests share a failed load, the one that renders first
    // reports it and the next probe starts a retry, which must be waited for
    // too instead of rendering the still-loading wrapper as nothing.
    let pending = pendingLazy(vnode.type)
    // A still-loading lazy has no classification on the string path either.
    const classify = pending === null || pending === undefined
    while (pending) {
      flushStream()
      await pending
      req = _requests.renderer()
      pending = pendingLazy(vnode.type)
    }
    const output = runSetup(req, vnode.type as ComponentFn, mergeChildrenIntoProps(vnode))
    // Async components: emit sentinel markers around the resolved output so the
    // client hydrate can find the SSR DOM range for the still-pending Promise and
    // attach reactivity to it. `<!--$pas-->` / `<!--$pae-->` nest correctly — the
    // hydrate walker matches the nearest unclosed start.
    const before = at?.entered ?? 0
    if (at !== undefined) at.entered = _entered(vnode.type, before)
    if (output instanceof Promise) {
      enqueue(asyncStart(before))
      if (at !== undefined) at.entered = 0
      asyncOpen = true
      flushStream()
      const resolved = await output
      writeBeforePart()
      tree = openTree(resolved)
      if (resolved !== null) await streamNode(resolved, enqueue)
      enqueue('<!--$pae-->')
    } else if (output !== null) {
      tree = openTree(output)
      if (isComponentVNode(output)) {
        const inner = await streamComponentNode(output, enqueue, at ?? { entered: _entered(vnode.type, 0) })
        single = classify && inner
      } else {
        await streamNode(output, enqueue, at ?? placeIn(vnode.type, output))
        single = classify && outputIsSingleElement(output, false)
      }
    }
    if (tree !== undefined) tree.node = undefined
  } catch (err) {
    asyncParts(vnode)
    // Inside a late Suspense boundary's children or an `<ErrorBoundary>`'s,
    // re-throw so that boundary handles (and reports) it. Anywhere else,
    // swallow the error and emit a marker so the stream can continue.
    const catchScope = _catchAls.getStore()
    if (catchScope?.catches === true) throw err
    // A released `<ErrorBoundary>` that takes it reports it and swaps in its
    // fallback when its children finish; the hole is swapped away with them.
    if (catchScope?.late?.(err) !== true) containComponentError(vnode, err)
    enqueue(asyncOpen ? '<!--pyreon-error--><!--$pae-->' : '<!--pyreon-error-->')
    single = false
  } finally {
    closeTree(tree)
    trimContextStack(stackLenBefore)
  }

  return single
}

/**
 * The elements that go out as one string, tags included. Whatever the shell does not
 * place itself (a late boundary with its styles, a redirect) has to be read as elements
 * of the page. In these it is not: their content is closed to it (`CLOSED_ELEMENTS`), or
 * SVG or MathML, or the parser drops some tags or ends the element (`<select>`,
 * `<colgroup>`). HTML has a closed list of such elements, and
 * `stream-whole-elements.test.ts` compares this one with a parser.
 */
const WHOLE_ELEMENTS = [...CLOSED_ELEMENTS, 'colgroup', 'math', 'select', 'svg']
const _wholeElements = new Set(WHOLE_ELEMENTS)
// Not for a symbol: `streamElementNode` says what is wrong with it.
const isWhole = (tag: string | symbol): boolean => typeof tag === 'string' && _wholeElements.has(tag.toLowerCase())

/** Render the element `tag` into one string, and write it when it is complete, or when the render threw. */
async function inOneString(
  tag: string,
  enqueue: (s: string) => void,
  render: (write: (s: string) => void) => Promise<void>,
): Promise<void> {
  let html = ''
  // A `<Suspense>` in there has its place in the document only then.
  const frame = openBufferFrame(_bufferFrameAls.getStore(), CLOSED_ELEMENTS.has(tag.toLowerCase()) || undefined)
  try {
    await _bufferFrameAls.run(frame, () =>
      render((s) => {
        html += s
      }),
    )
  } finally {
    if (html !== '') enqueue(html)
    frame.release()
  }
}

async function streamElementNode(vnode: VNode, enqueue: (s: string) => void): Promise<void> {
  const tag = vnode.type as string
  warnIfUnsafeTag(tag)
  let open = `<${tag}`
  const props = _hostVNode(vnode).props as Record<string, unknown>
  for (const key in props) {
    if (isShadowedDefault(tag, key, props)) continue
    const attr = renderProp(tag, key, props[key])
    if (attr) open += ` ${attr}`
  }
  // `<option>` inside a `<select value>` frame — see renderElement (PZ-09).
  if (tag === 'option') open += optionSelectedAttr(props, vnode.children)
  if (isVoidElement(tag)) {
    enqueue(`${open} />`)
    return
  }
  enqueue(`${open}>`)
  try {
    await streamElementContent(vnode, tag, props, enqueue)
  } finally {
    // Closed on a throw too, so what it leaves behind is balanced markup (a
    // released boundary's range, the shell around a component left out). Where
    // nothing went out it is thrown away anyway.
    enqueue(`</${tag}>`)
  }
  // Back in HTML content after an `<svg>`/`<math>` root: late swaps written
  // inside it can run now.
  const ctx = nsCode(tag) !== undefined ? _streamCtxAls.getStore() : undefined
  if (ctx !== undefined && ctx.lateSwaps.length > 0 && currentNs() === NS_HTML) writeLateSwaps(ctx, enqueue)
}

/** An element's content (after its opening tag): inner HTML, raw text, or its children. */
async function streamElementContent(
  vnode: VNode,
  tag: string,
  props: Record<string, unknown>,
  enqueue: (s: string) => void,
): Promise<void> {
  // `dangerouslySetInnerHTML` / `innerHTML` become inner content, not attributes
  // (skipped in `renderPropSkipped` to keep them out of the open tag). Function
  // values are called once at render time — SSR is one-shot.
  const dangerous = props.dangerouslySetInnerHTML as
    | { __html: string }
    | (() => { __html: string })
    | undefined
  const innerHtml = props.innerHTML as string | (() => string) | undefined
  const dangerousHtml =
    typeof dangerous === 'function'
      ? callInRender(dangerous as () => { __html: string })?.__html
      : dangerous?.__html
  const plainInnerHtml = typeof innerHtml === 'function' ? callInRender(innerHtml as () => string) : innerHtml
  if (dangerousHtml) {
    enqueue(dangerousHtml)
  } else if (plainInnerHtml != null && plainInnerHtml !== '') {
    // Sanitized `innerHTML` cannot be sanitized server-side — fail loud (see
    // `throwSsrInnerHtmlUnsupported`). `dangerouslySetInnerHTML` above is raw.
    throwSsrInnerHtmlUnsupported(tag)
  } else {
    // `<select value>` frame — ALS scope, same as renderElement (PZ-09).
    // Load-bearing for streams: chunks of CONCURRENT streams interleave at
    // every await, so a module-level stack would cross-contaminate; the
    // ALS context sticks to this stream's continuation graph.
    const taValue = contentFromProps(tag, props)
    const raw = taValue === null ? rawTextContent(tag, vnode.children) : null
    const children = raw !== null && 'fallback' in raw ? raw.fallback : vnode.children
    if (taValue !== null) {
      enqueue(taValue)
    } else if (raw !== null && 'html' in raw) {
      enqueue(raw.html)
    } else {
      const frame = tag === 'select' ? makeSelectFrame(props, props !== vnode.props) : null
      const code = nsCode(tag)
      const ns = code === undefined ? undefined : stepNs(code, currentNs())
      let text = ''
      const write = ns === NS_TEXT ? (s: string) => void (text += s) : enqueue
      // Sole-child accessor: stream its VALUE directly, no range markers — the
      // string path's twin, and byte-identical to it. See `soleAccessorChild`.
      // Spelled out per branch rather than through a shared closure: this runs
      // once per streamed element, and the `<select>` frame was the only case
      // that allocated one before.
      const sole = soleAccessorChild(children)
      // Namespace scope for the children (see `nsCode`): only
      // `<svg>`/`<math>`/`<foreignObject>` pay for an ALS frame.
      const streamChildren = async (): Promise<void> => {
        if (frame) {
          await _selectValueAls.run(frame, async () => {
            if (sole) await streamTree(accessorValue(sole), write)
            else await streamList(children, write)
          })
        } else if (sole) {
          await streamTree(accessorValue(sole), write)
        } else {
          await streamList(children, write)
        }
      }
      try {
        await (ns === undefined ? streamChildren() : inNs(ns, streamChildren))
      } finally {
        if (ns === NS_TEXT) enqueue(oneText(text))
      }
    }
  }
}

/** Stream a tree that the app has just built: the root, a value of an accessor or a promise, what a boundary shows. */
function streamTree(node: VNodeChild | null, enqueue: (s: string) => void, at?: Place): Promise<void> {
  const tree = openTree(node)

  return tree === undefined ? streamNode(node, enqueue, at) : streamOpenTree(tree, enqueue, at)
}

async function streamOpenTree(tree: OpenTree, enqueue: (s: string) => void, at?: Place): Promise<void> {
  try {
    await streamNode(tree.node as VNodeChild, enqueue, at)
    tree.node = undefined
  } finally {
    closeTree(tree)
  }
}

async function streamNode(
  node: VNodeChild | null | (() => VNodeChild),
  enqueue: (s: string) => void,
  at?: Place,
): Promise<void> {
  // Everything but blank text, and what may enter components here, writes a node.
  if (
    at !== undefined &&
    node != null &&
    typeof node !== 'boolean' &&
    !entersComponents(node) &&
    !(typeof node === 'string' && isBlank(node))
  ) {
    at.entered = 0
  }
  if (typeof node === 'function') {
    const boundary = (node as BoundaryAccessor)[ERROR_BOUNDARY_RENDER]
    if (boundary !== undefined) return streamErrorBoundary(boundary, enqueue)
    // Range markers around accessor output — see renderNode's fn arm. A throw
    // closes the range it opened (see `streamElementNode`).
    enqueue('<!--$-->')
    try {
      await streamTree(accessorValue(node as () => VNodeChild), enqueue)
    } finally {
      enqueue('<!--/$-->')
    }

    return
  }
  // Already-rendered HTML from the `_ssr` fast path — enqueue verbatim.
  if (node instanceof RawHtml) {
    enqueue(node.value)
    return
  }
  // A component-bearing templated subtree — run it HERE, which is where the
  // h() path would have rendered the same vnode, so enclosing providers have
  // already pushed. See `DeferredHtml`.
  if (node instanceof DeferredHtml) {
    const prev = _streamHoles
    const holes: StreamHole[] = (_streamHoles = [])
    let r: unknown
    try {
      r = callInRender(renderDeferred, node)
    } catch (err) {
      asyncParts(holes)
      throw err
    } finally {
      _streamHoles = prev
    }
    const tree = openTree(holes)
    try {
      await streamPart(r, enqueue)
      if (tree !== undefined) tree.node = undefined
    } finally {
      closeTree(tree)
    }

    return
  }
  if (node == null || typeof node === 'boolean') return
  if (typeof node === 'string') {
    enqueue(escapeHtml(node))
    return
  }
  if (typeof node === 'number') {
    enqueue(String(node))
    return
  }
  if (Array.isArray(node)) {
    await streamList(node, enqueue, at)
    return
  }
  // A Promise root (an eligible `_ssr` subtree whose hole was async) — await
  // and stream its value, as `renderNode` does.
  if (isThenable(node)) {
    // A real wait: a flush point of the shell (`shellPrefix`).
    flushStream()
    const value = await (node as PromiseLike<VNodeChild>)
    writeBeforePart()
    await streamTree(value, enqueue, at)

    return
  }
  // Any other non-VNode value is TEXT by the shared child-text rule — see the
  // same branch in `renderNode`.
  if (!_isVNodeLike(node)) {
    enqueue(escapeHtml(_childText(node)))
    return
  }

  await streamVNode(node as VNode, enqueue, at)
}

/** Write a piece of HTML that is there already, at the place behind what went out before it. */
function writeHtml(piece: string | RawHtml, enqueue: (s: string) => void, at: Place): void {
  const html = holeToString(piece)
  if (html !== '') enqueue(behind(html, at.entered))
  at.entered = enteredBehind(piece, at.entered)
}

/**
 * Stream one resolved piece of a compiled template: a static string or an
 * already-formatted hole (verbatim — `_ssrConcat` appends both raw), a
 * `RawHtml` (its value), a `StreamParts` list (each part in order), a
 * `StreamHole` (streamed with `streamNode`, like the h() path), or a Promise of
 * any of these (an async text hole) — awaited, then streamed.
 */
async function streamPart(p: unknown, enqueue: (s: string) => void, at: Place = { entered: 0 }): Promise<void> {
  // One element is a node: see `renderNode`.
  if (p instanceof RawHtml && p.el) {
    enqueue(p.value)
    at.entered = 0
    return
  }
  if (typeof p === 'string' || p instanceof RawHtml) {
    return writeHtml(p, enqueue, at)
  }
  if (p instanceof StreamParts) {
    // It writes an element, so the count of the place starts again behind it.
    at.entered = 0
    if (p.whole !== undefined) {
      await inOneString(p.whole, enqueue, (write) => streamPart(new StreamParts(p.parts), write))
      return
    }
    let i = 0
    let text = ''
    try {
      // Nothing is awaited between `<` and `>`, and a tag goes out as one string:
      // a late boundary is written wherever the render waits, and a redirect
      // behind the last chunk, which can end after any string.
      const inside: Place = { entered: 0 }
      for (; i < p.parts.length; i++) {
        const part = p.parts[i]
        if (typeof part === 'string') {
          text += part
          continue
        }
        writeHtml(text, enqueue, inside)
        text = ''
        await streamPart(part, enqueue, inside)
      }
      writeHtml(text, enqueue, inside)
    } catch (err) {
      // Close what the statics before the throw opened (see `streamElementNode`).
      enqueue(closersOf(p.parts, i))
      throw err
    }

    return
  }
  if (p instanceof StreamHole) {
    const node = p.node
    await (p.ns === undefined ? streamNode(node, enqueue, at) : inNs(p.ns, () => streamNode(node, enqueue, at)))
    return
  }
  if (p instanceof Promise) {
    flushStream()
    const value: unknown = await p
    writeBeforePart()
    await streamPart(value, enqueue, at)

    return
  }
  enqueue(holeToString(p))
}

// ─── <ErrorBoundary> ──────────────────────────────────────────────────────────
// In a browser a boundary recovers through its reactive accessor: a child's
// throw sets its error signal and the accessor re-renders as the fallback. A
// server render runs no effects, so the renderer drives the boundary itself
// (`ErrorBoundaryRender` on the accessor): it renders the children, and when
// they throw an error the boundary takes, it throws away what they rendered
// and renders the fallback in their place. The range keeps the accessor's
// `<!--$-->…<!--/$-->` markers; a fallback's range opens with a marker comment
// (`serverFallback`) so hydration adopts it instead of re-running the
// children. An error the boundary does not take (`redirect()`, `notFound()`
// outside a `NotFoundBoundary`, a throw from the fallback itself) goes on up,
// to an outer boundary or out of the render.

type BoundaryAccessor = { [ERROR_BOUNDARY_RENDER]?: ErrorBoundaryRender }

/**
 * One render of a boundary's children, and what to undo when they fail: the
 * `provide()` frames a throwing component left on the request's context stack,
 * and everything they registered by render position (`useHead()`), which
 * leaves the document with them (their scope turns dead). The children render
 * under the boundary's slot `[...slot, 0]`, a fallback under `[...slot, 1]`.
 */
class BoundaryAttempt {
  private readonly stackLen = getContextStackLength()
  private readonly req = _requests.renderer()
  private readonly outer = this.req?.position
  private readonly slot = this.req === undefined ? undefined : takePosition(this.req)
  private readonly content: PositionScope = { dead: false, fallback: false, parent: this.outer?.scope }
  /** What the boundary's fallback receives once it took the children's error (`fail`). */
  shown: unknown = undefined

  constructor() {
    this.enter(0, this.content)
  }

  private enter(index: number, scope: PositionScope | undefined): void {
    if (this.req !== undefined && this.slot !== undefined) {
      this.req.position = { path: [...this.slot, index], next: 0, scope }
    }
  }

  /** Back to the position the boundary itself renders at. */
  leave(): void {
    if (this.req !== undefined && this.outer !== undefined) this.req.position = this.outer
  }

  /**
   * The children threw `err`. Undo what they left, then hand `err` to the
   * boundary: rethrows it when the boundary does not take it, else returns the
   * opening of the fallback's range and positions the fallback's render.
   */
  fail(boundary: ErrorBoundaryRender, err: unknown): string {
    trimContextStack(this.stackLen)
    this.content.dead = true
    this.leave()
    const { shown, marker } = serverFallback(err)
    if (!boundary.rules.accepts(err)) throw err
    this.shown = shown
    const mark = this.req?.mark
    if (mark !== undefined) {
      mark.showedFallback = true
      if (boundary.rules.status !== undefined) (mark.statuses ??= []).push({ status: boundary.rules.status, scope: this.outer?.scope })
    }
    reportCaught(mark, err)
    this.enter(1, this.outer?.scope)

    // A boundary that does not adopt a server fallback gets no marker: it
    // renders its fallback again from the children's throw when it hydrates.
    return boundary.rules.read ? `<!--$--><!--${marker}-->` : '<!--$-->'
  }
}

/**
 * Report an error a boundary caught, once per request: to `registerErrorHandler`,
 * the request handler's `onError` (`_onRequestCaughtError`) and the server log.
 * The page shows a fallback that carries nothing of the error in production, so
 * these are where an operator finds it. A fallback that rethrows the same error
 * reaches the boundary outside (or fails the render), and is not reported again.
 */
function reportCaught(mark: VisitorMark | undefined, err: unknown): void {
  // A `notFound()` a `NotFoundBoundary` took (or a `redirect()`) is flow
  // control, not a failure: nothing to report, nothing to log.
  if (_isFlowControl(err) || !firstReport(mark, err)) return
  _logFailure('[Pyreon SSR] <ErrorBoundary> caught an error; its fallback was rendered in its place:', err)
  reportContained(mark, err, 'ErrorBoundary')
}

/** Whether `err` was not yet reported in this request; records it. */
function firstReport(mark: VisitorMark | undefined, err: unknown): boolean {
  if (mark === undefined) return true
  const reported = (mark.reported ??= new Set())
  if (reported.has(err)) return false
  reported.add(err)

  return true
}

/** A component the stream leaves out: logged in development, and reported. */
function containComponentError(vnode: VNode, err: unknown): void {
  if (process.env.NODE_ENV !== 'production') logStreamComponentError(vnode, err)
  reportStreamContained(err, (vnode.type as ComponentFn).name || 'Anonymous')
}

/** A `redirect()` / `notFound()` the stream's host takes (`onFlowControl`): not an error to log. */
function hostTakesFlowControl(err: unknown): boolean {
  return _isFlowControl(err) && _streamCtxAls.getStore()?.onFlowControl !== undefined
}

/**
 * The dev log of a component the stream left out. A `redirect()` /
 * `notFound()` a host takes (`onFlowControl`) is answered there, so it is not
 * an error to log.
 */
function logStreamComponentError(vnode: VNode, err: unknown): void {
  if (hostTakesFlowControl(err)) return
  const name = (vnode.type as ComponentFn).name || 'Anonymous'
  _logFailure(`[Pyreon SSR] Error rendering <${name}>:`, err)
}

/**
 * Report an error the stream contained without a boundary's fallback (a
 * component left out in place, a late `<Suspense>` boundary keeping its
 * fallback), once per request: the page went on, so this is where monitoring
 * hears of it.
 */
function reportStreamContained(err: unknown, component: string): void {
  const mark = _requests.renderer()?.mark
  // The page has a hole where the component failed.
  markIncomplete()
  // A `redirect()` / `notFound()` the stream could no longer answer is flow
  // control, not a failure (the dev log above still names it): the host
  // hears of it (`onFlowControl`), monitoring does not.
  if (_isFlowControl(err)) {
    const onFlowControl = _streamCtxAls.getStore()?.onFlowControl
    try {
      onFlowControl?.(err)
    } catch (hookErr) {
      console.error('[Pyreon SSR] renderToStream onFlowControl threw; the stream went on:', hookErr)
    }

    return
  }
  if (firstReport(mark, err)) reportContained(mark, err, component)
}

function reportContained(mark: VisitorMark | undefined, err: unknown, component: string): void {
  reportError({ component, phase: 'render', error: err, timestamp: Date.now() })
  mark?.onCaught?.(err)
}

/** A boundary's children, unguarded: a throw reaches the renderer. */
function boundaryChildren(boundary: ErrorBoundaryRender): VNodeChild {
  const ch = boundary.props.children
  return typeof ch === 'function' ? callInRender(ch as () => VNodeChild) : ch
}

/** A boundary's fallback for the error it took (`attempt.shown`). A server render runs no effects, so its `reset` does nothing. */
function boundaryFallback(boundary: ErrorBoundaryRender, attempt: BoundaryAttempt): VNodeChild {
  return callInRender(() => boundary.props.fallback(attempt.shown, noopReset))
}

function noopReset(): void {}

/** String mode: the children, or the fallback when they throw an error the boundary takes. */
function renderErrorBoundary(boundary: ErrorBoundaryRender): MaybeAsync {
  const attempt = new BoundaryAttempt()
  const done = (open: string, html: Html): string => {
    attempt.leave()
    return `${open}${html}<!--/$-->`
  }
  const failed = (err: unknown): never => {
    attempt.leave()
    throw err
  }
  const recover = (err: unknown): MaybeAsync => {
    const open = attempt.fail(boundary, err)
    let r: MaybeAsync
    try {
      r = renderAtNewPlace(boundaryFallback(boundary, attempt))
    } catch (fallbackErr) {
      return failed(fallbackErr)
    }

    return typeof r === 'string' ? done(open, r) : r.then((html) => done(open, html), failed)
  }
  let r: MaybeAsync
  try {
    r = renderAtNewPlace(boundaryChildren(boundary))
  } catch (err) {
    return recover(err)
  }

  return typeof r === 'string'
    ? done('<!--$-->', r)
    : goOn(r, newPlace, (html) => done('<!--$-->', html), (err) => closed(recover(err)))
}

/**
 * Stream mode. The children stream into a buffer (`HeldBoundary`) until they
 * finish, the shell's next real wait releases it, or it holds a flush batch
 * (`STREAM_FLUSH_BYTES`), whichever comes first. A
 * failure while held leaves nothing of them in the output: the fallback
 * renders in their place. Released, they stream straight through. A failure
 * after that (#5185) leaves the failing component out in place while the rest
 * of the children finish, so the markup stays balanced; then the fallback goes
 * out in a `<template>` with a script that replaces the boundary's whole range
 * with it (`LATE_SWAP`). The document ends up as string mode renders it, so
 * hydration adopts the fallback. A `<Suspense>` inside them is placed in that
 * buffer (a buffer frame) and never swaps once the attempt failed. A boundary
 * inside a late Suspense boundary's resolution is never released (that
 * resolution is itself a buffer). A late Suspense boundary's own error keeps
 * its fallback, as everywhere: the boundary around it has already been
 * written.
 */
async function streamErrorBoundary(boundary: ErrorBoundaryRender, enqueue: (s: string) => void): Promise<void> {
  const attempt = new BoundaryAttempt()
  const frame = openBufferFrame(_bufferFrameAls.getStore())
  const ctx = _streamCtxAls.getStore()
  const releasable = ctx !== undefined && _requests.renderer()?.inBoundary !== true && !frame.closed
  let buf = ''
  let write = (chunk: string): void => {
    buf += chunk
    // A held boundary counts toward the first flush like any output: once it
    // holds a batch (`STREAM_FLUSH_BYTES`), every held boundary is released
    // as at a real wait, so a large synchronous page streams as on a page
    // without one. A failure after that is a late one (the range swap).
    if (releasable && buf.length >= STREAM_FLUSH_BYTES) ctx?.flush()
  }
  // The first failure after the release that this boundary takes.
  let late: { err: unknown } | undefined
  const takeLate = (err: unknown): boolean => {
    if (late === undefined) {
      if (!boundary.rules.accepts(err)) return false
      late = { err }
    }

    return boundary.rules.accepts(err)
  }
  const scope: HeldBoundary = {
    catches: true,
    release() {
      scope.catches = false
      scope.late = takeLate
      enqueue(`<!--$-->${buf}`)
      buf = ''
      write = enqueue
      frame.release()
    },
  }
  if (releasable) ctx.held.push(scope)
  const unhold = (): void => {
    if (releasable) {
      const i = ctx.held.lastIndexOf(scope)
      if (i !== -1) ctx.held.splice(i, 1)
    }
  }
  // The opening of the fallback's range, once a held attempt failed.
  let open: string | undefined
  try {
    await _catchAls.run(scope, () =>
      _bufferFrameAls.run(frame, () => streamTree(boundaryChildren(boundary), (chunk) => write(chunk))),
    )
    unhold()
    if (late === undefined) {
      attempt.leave()
      enqueue(scope.catches ? `<!--$-->${buf}<!--/$-->` : '<!--/$-->')

      return
    }
  } catch (err) {
    unhold()
    if (scope.catches) open = attempt.fail(boundary, err)
    // Released: a throw that reached the boundary itself is a late failure
    // too, when the boundary takes it.
    else if (!takeLate(err)) {
      attempt.leave()
      throw err
    }
  } finally {
    frame.release()
  }
  if (late !== undefined) return swapLateFallback(boundary, attempt, late.err, ctx, enqueue)
  if (open === undefined) return
  try {
    enqueue(open)
    await streamTree(boundaryFallback(boundary, attempt), enqueue)
    enqueue('<!--/$-->')
  } finally {
    attempt.leave()
  }
}

/**
 * The parser puts a `<tbody>` (`<tr>`, `<colgroup>`) around rows that stand in a
 * `<table>` itself, and the end of their range is in there then. Both swaps put
 * late nodes where the parser would have: comments and a `<template>` do not open
 * a `<tbody>`, so those in front stay outside of it, and the rows behind them go
 * into it. Content that brings a `<tbody>` of its own is outside with all of it.
 */
const STAYS_OUT = '/^(#c|TEM)/'
const IN_IMPLIED = '/^(T[DHR]|COL)$/'

/**
 * Replace a released boundary's range with its fallback (#5185):
 * `(id, wrapped, script)`. The fallback goes out as markup in the
 * `<template>` written right before the script, so the parser builds it and no
 * HTML string reaches a DOM sink (a page under Trusted Types,
 * `require-trusted-types-for 'script'`, needs no policy). Its content is parsed
 * in template context, which takes table parts as they are; a range inside
 * `<svg>`/`<math>` has its fallback wrapped in that root (`wrapped`), whose
 * children are moved out, so they keep its namespace.
 *
 * The boundary writes `<!--pyreon-l:id-->` right after the range's closing
 * `<!--/$-->`; the script finds that marker and walks back from the closing
 * comment to the range's opening one (depth-aware, ranges nest). A table
 * section or row the parser inserted (`<table><!--$--><tr>` puts the rows and
 * the closing comment in an implied `<tbody>`) holds the closing comment one
 * level down: the walk goes on from that element's previous sibling. The fallback's
 * leading comments (its range opening) then go where the range's opening
 * comment was, the rest where its closing comment was, as the parser puts them
 * in string mode. An element
 * authored there would hold both comments, so this never leaves a range. The
 * range goes only once the fallback is in the document. A range it cannot
 * find is left as it is. The marker, the template and the script always go
 * (the script always runs as an HTML one: inside `<svg>`/`<math>` the template
 * and script are held back, `StreamCtx.lateSwaps`). The parser still stands in the
 * inserted `<tbody>` while the script runs, and puts the rows behind the boundary
 * into it, so one that is empty then goes when the document has been read.
 */
const LATE_SWAP =
  '(function(i,k,s){var t=s.previousSibling,w=document.createTreeWalker(document,128),m,e,n,p,d=0,f,x,z,c,a=[],j;' +
  'while(m=w.nextNode())if(m.data==="pyreon-l:"+i)break;' +
  'e=m&&m.previousSibling;n=e&&e.previousSibling;p=e&&e.parentNode;' +
  'for(;;){if(!n){if(p&&/^(TBODY|TR|COLGROUP)$/.test(p.nodeName)){n=p.previousSibling;p=p.parentNode;continue}break}' +
  'if(n.nodeType===8){if(n.data==="/$")d++;else if(n.data==="$"){if(!d)break;d--}}n=n.previousSibling}' +
  'if(n&&e.nodeType===8&&e.data==="/$"){f=t&&t.content;' +
  'if(f){if(k){x=f.firstChild;while(x.firstChild)f.insertBefore(x.firstChild,x);f.removeChild(x)}' +
  'z=e.parentNode;for(c=n;c!==e;)if(c.contains(e))c=c.firstChild;else{a.push(c);c=c.nextSibling}' +
  `if(n.parentNode!==z){while((x=f.firstChild)&&${STAYS_OUT}.test(x.nodeName))n.parentNode.insertBefore(x,n);` +
  `if(!${IN_IMPLIED}.test((x||s).nodeName))n.parentNode.insertBefore(f,n)}z.insertBefore(f,e);` +
  'for(j=0;j<a.length;j++)a[j].remove();e.remove()}}m&&m.remove();t&&t.remove();s.remove();' +
  'z&&!z.firstChild&&document.addEventListener("readystatechange",function(){z.firstChild||z.remove()},{once:1})})'

/** The root that keeps late content in the namespace of its place, or '' where the parser reads HTML. */
function foreignRoot(): '' | 'svg' | 'math' {
  const ns = currentNs()

  return ns === NS_SVG ? 'svg' : ns === NS_MATH ? 'math' : ''
}

const inRoot = (root: string, html: string): string => (root === '' ? html : `<${root}>${html}</${root}>`)

/** Write the late swaps, behind the styles of what they put into the page (`StreamCtx.lateSwaps`). */
function writeLateSwaps(ctx: StreamCtx, enqueue: (s: string) => void): void {
  if (ctx.lateSwaps.length === 0) return
  writeStyles(ctx, 'late')
  enqueue(ctx.lateSwaps.join(''))
  ctx.lateSwaps.length = 0
}

async function swapLateFallback(
  boundary: ErrorBoundaryRender,
  attempt: BoundaryAttempt,
  err: unknown,
  ctx: StreamCtx | undefined,
  enqueue: (s: string) => void,
): Promise<void> {
  enqueue('<!--/$-->')
  // The children's range leaves the document: their head entries, statuses
  // and Suspense swaps not yet written go with it (`fail` kills their scope).
  const open = attempt.fail(boundary, err)
  // The fallback is held in a frame until its swap is written, so a
  // `<Suspense>` inside it swaps only once its target is in the document.
  const frame = openBufferFrame(_bufferFrameAls.getStore())
  let html = ''
  try {
    await _bufferFrameAls.run(frame, () => streamTree(boundaryFallback(boundary, attempt), (chunk) => (html += chunk)))
    if (ctx === undefined) return
    const id = ctx.nextId()
    enqueue(`<!--pyreon-l:${id}-->`)
    // The fallback goes out as markup in a `<template>`. In `<svg>`/`<math>`
    // it is parsed inside that root, so it keeps the namespace; the template
    // and the script wait for HTML content, where a `<template>` has content
    // and a `<script>` runs (`StreamCtx.lateSwaps`).
    const root = foreignRoot()
    const content = templateContent(inRoot(root, `${open}${html}<!--/$-->`))
    const swap = `<template>${content}</template><script${ctx.nonceAttr}>${LATE_SWAP}(${id},${root === '' ? 0 : 1},document.currentScript)</script>`
    ctx.lateSwaps.push(swap)
    if (currentNs() === NS_HTML) writeLateSwaps(ctx, enqueue)
  } finally {
    frame.release()
    attempt.leave()
  }
}

/**
 * The closing tags and range markers for what the static strings of a
 * compiled template's parts before `end` opened and did not close (the parts
 * after `end` hold them). Holes are balanced on their own, so only the string
 * parts are read; a nested template (`RawHtml`, `StreamParts`) is complete.
 * Its input is compiler output only (a template's static strings): user
 * markup with unterminated comments, CDATA, `<?pi>` or raw-text elements never
 * reaches it, since the compiler falls back to `h()` for those and escapes `<`.
 */
function closersOf(parts: readonly unknown[], end: number): string {
  let html = ''
  for (let i = 0; i < end && i < parts.length; i++) {
    const part = parts[i]
    if (typeof part === 'string') html += part
  }
  const open: string[] = []
  // A comment ends at `-->` or, as the HTML parser also accepts, `--!>`.
  const re = /<!--([\s\S]*?)--!?>|<\/([a-zA-Z][^\s/>]*)\s*>|<([a-zA-Z][^\s/>]*)(?:"[^"]*"|'[^']*'|[^'">])*>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(html)) !== null) {
    if (m[1] !== undefined) {
      if (m[1] === '$') open.push('<!--/$-->')
      else if (m[1] === '/$') open.pop()
    } else if (m[2] !== undefined) {
      open.pop()
    } else if (m[3] !== undefined && !isVoidElement(m[3]) && !m[0].endsWith('/>')) {
      open.push(`</${m[3]}>`)
    }
  }

  return open.reverse().join('')
}

// Inline swap helper emitted once per stream, before the first script that calls
// it. A call moves the styles that came since the last one into the `<head>`,
// then puts the content of a boundary into its place, and removes the script it
// is in: that one can sit in the middle of the app, where hydration would find
// it in place of the app's own nodes. The script with the helper ends with a
// call that has no content to put anywhere, so it goes the same way.
//
// The place is the range `<!--$-->…<!--/$-->` that string mode writes for a
// `<Suspense>`. An empty `<template>` with the id comes first in it, because the
// parser takes one anywhere, then the fallback. Both go, up to the closing comment
// that belongs to the range (a fallback can hold ranges of its own). Without the
// `<template>` the browser has rendered the boundary itself, and the late content
// is dropped.
//
// The closing comment can sit one level down, in a `<tbody>` the parser put around
// the rows of the fallback (`IN_IMPLIED`).
//
// The content is moved, not cloned: a clone has no declarative shadow root. In
// `<svg>` and `<math>` it comes in a root of that name (`r`), which keeps it in
// the namespace, and which is taken off here.
const SUSPENSE_SWAP_BODY =
  `function __NS(s,t,r){var d=document,e=d.getElementById(s),l=d.getElementById(t),c=d.currentScript,f,w,n,x,k=0;${MOVE_STYLES}` +
  'if(e&&l){f=l.content;if(r){r=f.firstChild;while(x=r.firstChild)f.insertBefore(x,r);r.remove()}' +
  'w=d.createTreeWalker(d,128);w.currentNode=e;while((n=w.nextNode())&&(n.data!="/$"||k--))n.data=="$"&&k++;' +
  'if(n){w=d.createRange();w.setStartAfter(e);w.setEndBefore(n);w.deleteContents();' +
  `x=n.parentNode;if(x!=e.parentNode){while((r=f.firstChild)&&${STAYS_OUT}.test(r.nodeName))e.before(r);` +
  `if(!${IN_IMPLIED}.test((r||d).nodeName)&&e.parentNode.contains(n)){e.after(n);x.firstChild||x.remove()}}n.before(f);e.remove()}}` +
  'l&&l.remove();c&&c.remove()}__NS()'

/** Where the two parts of a boundary render: a path of its own for each, and a scope that ends when that part is not in the document. */
interface BoundaryPositions {
  fallback: RenderPosition & { readonly scope: PositionScope }
  content: RenderPosition & { readonly scope: PositionScope }
}

/**
 * A boundary's slot, taken where it sits in the tree: its fallback renders
 * under `[...slot, 0]`, its content under `[...slot, 1]`, each in its own scope,
 * so what each registered (`useHead()`) can be dropped once that subtree leaves
 * the document (`_renderPosition`).
 */
function boundaryPositions(req: RequestCtx): BoundaryPositions {
  const slot = takePosition(req)
  const parent = req.position.scope

  return {
    fallback: { path: [...slot, 0], next: 0, scope: { dead: false, fallback: true, parent } },
    content: { path: [...slot, 1], next: 0, scope: { dead: false, fallback: false, parent } },
  }
}

async function streamFallback(
  req: RequestCtx,
  position: RenderPosition,
  fallback: VNodeChild,
  enqueue: (s: string) => void,
): Promise<void> {
  const outer = req.position
  req.position = position
  try {
    await streamTree(fallback ?? null, enqueue)
  } finally {
    req.position = outer
  }
}

/**
 * Write the swap helper, once per stream, ahead of the first script that calls
 * it. To the main output, not where the boundary is: that can be an element that
 * runs no script (`WHOLE_ELEMENTS`), or the children an `<ErrorBoundary>` drops.
 * Returns whether it wrote it now.
 */
function writeSwapHelper(ctx: StreamCtx): boolean {
  if (ctx.swapHelperWritten) return false
  ctx.swapHelperWritten = true
  ctx.mainEnqueue(`<script${ctx.nonceAttr}>${SUSPENSE_SWAP_BODY}</script>`)

  return true
}

/**
 * Write the styles the request used since they were last written, where no
 * boundary's swap follows that would move them (see `./stream-styles`). Always
 * to the main output: they are taken once per request, so they can be the ones
 * of a part that is in the document before the buffer this is called in.
 */
function writeStyles(ctx: StreamCtx, part: string): void {
  const styles = takeStreamStyles(part, ctx.nonceAttr)
  if (styles === '') return
  ctx.mainEnqueue(styles)
  // The script with the helper calls it, so the first styles need no call of their own.
  if (!writeSwapHelper(ctx)) ctx.mainEnqueue(`<script${ctx.nonceAttr}>__NS()</script>`)
}

/**
 * A late Suspense boundary's resolution against its timeout (skipped with
 * `Infinity`; the drain loop's abort race still applies then). Class I: the
 * timer is cleared on every exit, and an abort (the render was cancelled) ends
 * the wait too, so the timer never stays pending until it fires.
 */
async function raceSuspenseTimeout(
  work: Promise<void>,
  timeoutMs: number,
  signal: AbortSignal | undefined,
): Promise<'resolved' | 'timeout'> {
  if (timeoutMs === Infinity) {
    await work
    return 'resolved'
  }
  let timeoutId: ReturnType<typeof setTimeout> | undefined
  let onAbort: (() => void) | undefined
  try {
    return await Promise.race([
      work.then(() => 'resolved' as const),
      new Promise<'timeout'>((resolve) => {
        timeoutId = setTimeout(() => resolve('timeout'), timeoutMs)
        onAbort = () => resolve('timeout')
        signal?.addEventListener('abort', onAbort, { once: true })
      }),
    ])
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId)
    if (onAbort !== undefined) signal?.removeEventListener('abort', onAbort)
  }
}

/** What a component below a streamed `<Suspense>` finds: the content waits for it. */
const IN_BOUNDARY: SuspenseBoundary = {
  register() {},
  pending: () => 0,
  fallback: () => null,
  hold: () => false,
  hide() {},
}

/** What stands in a `<Suspense>`, with the context that the string renderer gets by running the component. */
function boundaryContent(children: VNodeChild): VNodeChild {
  provide(SuspenseBoundaryContext, IN_BOUNDARY)

  // `<Suspense>` calls a function it got as its content in its own accessor,
  // whose range markers the caller writes.
  return (typeof children === 'function' ? callInRender(children) : children) ?? null
}

/**
 * The content of a boundary, or undefined when it failed or timed out: the
 * fallback stays then. Errors are caught per boundary so one failing `<Suspense>`
 * doesn't abort the stream, and a timeout prevents hung children from holding it
 * open. Configurable via `RenderToStreamOptions.suspenseTimeoutMs` (default
 * 30_000; `Infinity` disables the race).
 */
async function suspenseContent(
  render: (write: (s: string) => void) => Promise<void>,
  ctx: StreamCtx,
): Promise<string | undefined> {
  const { suspenseTimeoutMs, signal } = ctx
  const buf: string[] = []
  try {
    // The async children against the boundary's timeout (`raceSuspenseTimeout`).
    // shell-wait-scan: boundary-only (the boundary's own resolution, after the shell or behind its flush)
    const result = await raceSuspenseTimeout(
      render((s) => buf.push(s)),
      suspenseTimeoutMs,
      signal,
    )
    if (result === 'resolved') return buf.join('')
    if (process.env.NODE_ENV !== 'production' && !signal?.aborted) {
      _countSink.__pyreon_count__?.('runtime-server.suspense.fallback')
      console.warn(`[Pyreon SSR] Suspense boundary timed out after ${suspenseTimeoutMs}ms — fallback will remain.`)
    }
  } catch (err) {
    if (process.env.NODE_ENV !== 'production' && !hostTakesFlowControl(err)) {
      console.error(`[Pyreon SSR] Suspense boundary caught an error — fallback will remain:`, err)
    }
    reportStreamContained(err, 'Suspense')
  }

  return undefined
}

/**
 * Run `fn`, the render of a boundary's content, with its own copy of the context
 * stack as it is now. A late one runs after the shell: by then every ancestor
 * component has trimmed its `provide()` frames off the shared request stack, and
 * sibling boundaries push and trim on it concurrently. So a late child reads the
 * providers of its ancestors (router, head, theme, i18n), as it does in string
 * mode and on the client. Holds, owner scope and registries stay the request's own.
 */
function inBoundary<T>(req: RequestCtx, position: RenderPosition, fn: () => T): T {
  const own = forkRequestCtx(req, position, true)

  return _catchAls.run(CATCHING, () => _requests.run(own, fn))
}

/**
 * Stream a Suspense boundary: its fallback where it stands, then its content as a
 * `<template>` and a script that puts it there (`SUSPENSE_SWAP_BODY`). The content
 * is buffered until it is complete, and goes to the main stream, so it always
 * arrives after its place.
 */
async function streamSuspenseBoundary(vnode: VNode, enqueue: (s: string) => void): Promise<void> {
  _count('runtime-server.suspense.boundary')
  const ctx = _streamCtxAls.getStore()
  // Merged, not `vnode.props`: `h(Suspense, props, child)` carries its child in
  // `vnode.children` (only the automatic JSX runtime puts it on props), and
  // reading props alone streamed an EMPTY `<template>` for every h()-built
  // boundary — the swap then replaced the fallback with nothing. The string
  // renderer always merged (`renderComponent`); the stream now matches it.
  const { fallback, children } = mergeChildrenIntoProps(vnode) as {
    fallback: VNodeChild
    children?: VNodeChild
  }

  // Defensive: the streaming pipeline only enters here via `_streamCtxAls.run`,
  // so `ctx` is always defined. Kept as a safety net in case a future entry point
  // bypasses the streaming context — it performs the same context-stack hygiene
  // as `renderComponent` so a Suspense `provide()` couldn't leak into siblings.
  // Excluded from coverage because no public-API path reaches it.
  /* c8 ignore start */
  if (!ctx) {
    const stackLenBefore = getContextStackLength()
    const { vnode: output } = runWithHooks(Suspense as ComponentFn, vnode.props)
    try {
      if (output !== null) await streamNode(output, enqueue)
    } finally {
      trimContextStack(stackLenBefore)
    }

    return
  }
  /* c8 ignore stop */

  // `?? newRequestCtx()` is defensive — the streaming pipeline always runs
  // inside an active `_requests` run, so `getStore()` is defined here.
  /* v8 ignore next */
  const req = _requests.renderer() ?? newRequestCtx('render', undefined, newMark())
  const at = boundaryPositions(req)
  // The buffer this boundary is written into, if it is one.
  const placedIn = _bufferFrameAls.getStore()

  if (placedIn?.closed === true) {
    flushStream()
    const html = await inBoundary(req, at.content, () => suspenseContent((write) => streamTree(boundaryContent(children), write), ctx))
    enqueue('<!--$-->')
    try {
      if (html !== undefined) enqueue(html)
      else {
        at.content.scope.dead = true
        if (scopeLive(req.position.scope)) markIncomplete()
        ctx.interleave()
        await streamFallback(req, at.fallback, fallback, enqueue)
      }
    } finally {
      enqueue('<!--/$-->')
    }

    return
  }

  const late = { ctx, req, at, id: ctx.nextId(), fallback, placedIn, ownFrame: openBufferFrame(undefined) }

  return streamPlace(late, enqueue, (write) => streamTree(boundaryContent(children), write))
}

/** A boundary whose content comes later. */
interface LateBoundary {
  ctx: StreamCtx
  req: RequestCtx
  at: BoundaryPositions
  id: number
  fallback: VNodeChild
  /** The buffer its place is written into, if it is one. */
  placedIn: BufferFrame | undefined
  /**
   * The resolved children are themselves a buffer: a boundary nested inside them
   * must wait until their template has been emitted.
   */
  ownFrame: BufferFrame
}

/** Write the place of a boundary with its fallback, and queue what `render` writes, its content. */
async function streamPlace(
  { ctx, req, at, id, fallback, placedIn, ownFrame }: LateBoundary,
  enqueue: (s: string) => void,
  render: (write: (s: string) => void) => Promise<void>,
): Promise<void> {
  const { mainEnqueue, nonceAttr } = ctx

  // The subtree this boundary sits in: when it leaves the document before the
  // children resolve (an enclosing `<ErrorBoundary>` rendered its fallback
  // instead), the swap has no place and is not written.
  const placedScope = req.position.scope
  writeSwapHelper(ctx)

  // The range string mode writes, through `enqueue`, like everything around it.
  enqueue(`<!--$--><template id="pyreon-s-${id}"></template>`)
  try {
    await streamFallback(req, at.fallback, fallback, enqueue)
  } finally {
    // Closed on a throw too (see `streamElementNode`).
    enqueue('<!--/$-->')
  }

  const root = foreignRoot()

  // Queue async resolution — runs in parallel, emits to the main stream when done.
  ctx.pending.push(
    inBoundary(req, at.content, async () => {
      let swapped = false
      try {
        const html = await _bufferFrameAls.run(ownFrame, () => suspenseContent(render, ctx))
        // Client disconnected (or upstream aborted) while we were
        // resolving — don't bother enqueueing the post-resolve content.
        // The drain loop also checks `signal.aborted` so the stream
        // closes promptly without us racing it.
        if (html === undefined || ctx.signal?.aborted) return

        // The place may still be held in a buffer (a `<For>` row, an outer
        // boundary's template); a swap that runs before it lands finds nothing.
        // shell-wait-scan: boundary-only (a resolved boundary waiting for its place)
        await untilInDocument(placedIn)
        if (ctx.signal?.aborted || placedIn?.dropped === true || !scopeLive(placedScope)) return

        // The styles this boundary used, BEFORE its content: `__NS` moves them
        // into the `<head>` and then swaps the content in, so it never shows
        // without them. Without a range of its own: that one is in the document.
        ctx.beforePart()
        mainEnqueue(takeStreamStyles(id, nonceAttr))
        mainEnqueue(`<template id="pyreon-t-${id}">${templateContent(inRoot(root, html))}</template>`)
        mainEnqueue(`<script${nonceAttr}>__NS("pyreon-s-${id}","pyreon-t-${id}"${root === '' ? '' : ',1'})</script>`)
        // The fallback leaves the document with this swap: what it registered
        // is retracted by the update written right after it.
        swapped = true
        at.fallback.scope.dead = true
        ctx.interleave()
        // The swap is ready — deliver it now, not with the next boundary.
        ctx.flush()
      } finally {
        if (!swapped) {
          // Timed out, threw or aborted: the fallback stays and the content
          // never reaches the document, so what the content registered is
          // retracted (nothing is written after an abort).
          at.content.scope.dead = true
          // The page shows the fallback for good, unless it is not in there.
          if (placedIn?.dropped !== true && scopeLive(placedScope)) markIncomplete()
          ctx.interleave()
          // What waits here is the shell's: it goes out with its styles.
          ctx.wait()
        }
        // On every exit — resolved, timed out, aborted or failed — so a boundary
        // nested in this one never waits forever (its swap then simply finds no
        // place, which is the right outcome when this one never swapped).
        ownFrame.release()
      }
    }),
  )
}

/**
 * A `<Suspense>` that a hole of a template holds, such as the `{props.children}` of a
 * layout (#5556). A hole is a string. Content that is there already stands in it, as in
 * `renderToString`. For content that waits it gets the place with the fallback, so the
 * template does not wait. It still goes out in one piece: a `redirect()` or `notFound()`
 * in another hole of it decides the status, also when it stands behind this one.
 */
function boundaryInHole(vnode: VNode, ctx: StreamCtx): MaybeAsync {
  _count('runtime-server.suspense.boundary')
  const { fallback, children } = mergeChildrenIntoProps(vnode) as { fallback: VNodeChild; children?: VNodeChild }
  /* v8 ignore next */
  const req = _requests.renderer() ?? newRequestCtx('render', undefined, newMark())
  const at = boundaryPositions(req)
  const ownFrame = openBufferFrame(undefined)
  let content: MaybeAsync
  try {
    content = inBoundary(req, at.content, () => _bufferFrameAls.run(ownFrame, () => renderAlone(boundaryContent(children))))
  } catch (err) {
    // The status is not sent yet, so it is still theirs to decide.
    if (_isFlowControl(err)) throw err
    content = Promise.reject(err)
  }
  if (typeof content === 'string') return `<!--$-->${content}<!--/$-->`
  // `suspenseContent` reports it, once the fallback is there.
  content.catch(_noop)

  return placeInHole({ ctx, req, at, fallback, ownFrame }, content)
}

async function placeInHole(boundary: Omit<LateBoundary, 'id' | 'placedIn'>, content: Promise<Html>): Promise<string> {
  const { ctx } = boundary
  const id = ctx.nextId()
  const mark = `id="pyreon-s-${id}"`
  // The hole goes from string to string until the stream writes it (`placesWritten`). When that did not happen by the
  // end of the shell and of the late content it is in, what holds it failed, or a check in there refused the page:
  // then the content is not sent.
  const placedIn = openBufferFrame(undefined)
  ctx.unplaced.set(mark, () => {
    ctx.unplaced.delete(mark)
    placedIn.release()
  })
  const around = _bufferFrameAls.getStore()
  const over = ctx.shell.done
    .then(() => untilInDocument(around))
    .then(() => {
      if (!ctx.unplaced.delete(mark)) return content
      placedIn.dropped = true
      placedIn.release()

      return ''
    })
  // Nobody asks for it when the fallback throws.
  over.catch(_noop)
  let html = ''
  const write = (s: string): void => {
    html += s
  }
  await _bufferFrameAls.run(placedIn, () =>
    streamPlace({ ...boundary, id, placedIn }, write, async (late) => {
      // shell-wait-scan: boundary-only (the content, until it is clear that its place is not sent)
      const inPlace = await Promise.race([content, over])
      late(String(inPlace))
    }),
  )

  return html
}

// ─── Core renderer ───────────────────────────────────────────────────────────

// ─── Maybe-sync string renderer ──────────────────────────────────────────────
//
// Every function in the string-render family returns a string or a promise of its
// HTML rather than always-Promise. Fully-synchronous subtrees (the overwhelming
// majority) concatenate plain strings with ZERO promise hops; only a genuine
// `async function Component()` promotes its own subtree, and `.then`
// continuations resume the sequential child walk from the suspension point, so
// sibling order and context-stack happens-before are preserved.
//
// The previous always-async shape paid promise machinery at EVERY node: on the
// links-100 scenario (~500 nodes) ~90us of ~100us per render was promise
// overhead against ~10us of actual HTML work.

type MaybeAsync = string | Promise<Html>

/**
 * The components entered since the last node, at the position this render is at
 * (see `Place`). Most pages have no async component and never read it, so it
 * costs them a write per component and per node, no object and no argument.
 *
 * It is right only while the render runs without a break, and `LOST` at any
 * other time. NEVER call `renderNode`, or anything that calls it, in a `.then`:
 * `goOn` is the only way a render goes on after a wait. Code of the page (a
 * component, an accessor, a row callback) may render something of its own, so
 * it is set again behind that.
 */
let entered = LOST

/** What a promise gives when components were entered behind the last node of its HTML. */
class OpenHtml extends RawHtml {
  constructor(
    value: string,
    readonly count: number,
  ) {
    super(value)
  }

  /** Most of what waits only puts it between other HTML. */
  override toString(): string {
    return this.value
  }
}

type Html = string | OpenHtml
/** What a hole gives: unlike the rest of the renderer, it says at once that it was left open. */
type HoleHtml = Html | Promise<Html>

/** The text of a hole that was left open, any other hole as it is. */
const openText = (hole: unknown): unknown => (hole instanceof OpenHtml ? hole.value : hole)

const enteredIn = (html: unknown): number => (html instanceof OpenHtml ? html.count : 0)

/** The components entered at the place behind `html`, when `before` were entered in front of it. */
function enteredBehind(html: unknown, before: number): number {
  return enteredIn(html) + (before !== 0 && isBlank(holeToString(html)) ? before : 0)
}

/** What a `.then` that rendered at a place returns: the place goes with the HTML. */
const atPlace = (r: MaybeAsync): HoleHtml =>
  typeof r === 'string' && entered !== 0 ? new OpenHtml(r, entered) : r

/** Run `render` at a place where `at` components were entered, and leave no number behind. */
function renderFrom<T>(at: number, render: (value: T) => MaybeAsync, value: T): HoleHtml {
  entered = at
  try {
    return atPlace(render(value))
  } finally {
    entered = LOST
  }
}

/**
 * The ONLY way a render goes on after a wait. `at` says from the awaited value
 * how many components were entered at the place where `render` goes on;
 * `recover` starts a new place when the wait failed. A `.then` of its own is
 * for joining HTML that is finished, which renders nothing.
 */
function goOn<T>(
  wait: Promise<T>,
  at: (value: T) => number,
  render: (value: T) => MaybeAsync,
  recover?: (err: unknown) => MaybeAsync,
): Promise<Html> {
  return wait.then(
    (value) => renderFrom(at(value), render, value),
    recover && ((err: unknown) => renderFrom(0, recover, err)),
  )
}

const newPlace = (): number => 0

/** Render `node` on its own: a page, or all that an element holds. Nothing counts on behind it. */
function renderAlone(node: VNodeChild): MaybeAsync {
  try {
    return renderAtNewPlace(node)
  } finally {
    entered = LOST
  }
}

/** Text is a node, unless hydration skips it. */
function textAtPlace(html: string): string {
  if (entered !== 0 && !isBlank(html)) entered = 0

  return html
}

/** Render `node` where nothing was entered yet: inside an element, a range or a row. */
function renderAtNewPlace(node: VNodeChild | (() => VNodeChild)): MaybeAsync {
  entered = 0

  return renderNode(node)
}

/**
 * Sequentially render `children[start..]` onto `acc`. Synchronous children
 * append in the loop; the first async child returns a Promise whose `.then`
 * resumes the walk at the next index — strict left-to-right order.
 */
function renderChildList(children: readonly VNodeChild[], start: number, acc: string): MaybeAsync {
  try {
    for (let i = start; i < children.length; i++) {
      const r = renderNode(children[i] as VNodeChild)
      if (typeof r === 'string') {
        acc += r
      } else {
        const next = i + 1
        const soFar = acc
        if (start === 0) asyncParts(children)

        return goOn(r, enteredIn, (html) => renderChildList(children, next, `${soFar}${html}`))
      }
    }
  } catch (err) {
    // Nothing renders the ones behind this one now.
    if (start === 0) asyncParts(children)
    throw err
  }

  return acc
}

/**
 * SOLE-CHILD ACCESSOR ELISION — the one construct whose extent needs no markers.
 *
 * `renderNode` wraps every accessor's output in `<!--$-->…<!--/$-->` because an
 * accessor's DOM extent is runtime-unknowable (zero nodes, one, or many). When
 * the accessor is an element's ONLY child that ambiguity does not exist: the
 * element's own tag boundary already delimits the extent — everything between
 * `<a>` and `</a>` IS the slot, whether that is nothing, one text node, or a
 * whole subtree. So the markers carry no information and are elided.
 *
 * This is decided from the STATIC vnode shape (`children.length === 1 &&
 * typeof children[0] === 'function'`), identically on the server and during
 * hydration — NOT from the rendered VALUE. That distinction is the whole
 * safety argument: a value-conditional scheme regressed 83/5000 parity-fuzz
 * seeds because a marked range adjacent to an unmarked one reintroduced cursor
 * gaps. Markers must be UNIFORM PER CONSTRUCT, and "sole child of an element"
 * is a construct. Every other accessor position — a sibling among many, a
 * fragment child, an array entry, a component's root — keeps its markers,
 * because there the boundary genuinely is unknowable.
 *
 * Mirrored by `soleAccessorChild` in `@pyreon/runtime-dom`'s hydrate.ts and by
 * the `_escSole` emit in both compiler backends. All four must agree byte-for-
 * byte or hydration misaligns. The twin is DUPLICATED rather than shared
 * because runtime-dom does not depend on runtime-server (both sit on core);
 * drift between them is what the 20,000-seed parity fuzz exists to catch, since
 * it renders with this copy and hydrates with the other.
 *
 * Deliberately NOT exported — it is a contract between these four call sites,
 * not public API.
 */
function soleAccessorChild(
  children: readonly VNodeChild[] | undefined,
): (() => VNodeChild) | null {
  return children !== undefined && children.length === 1 && typeof children[0] === 'function'
    ? (children[0] as () => VNodeChild)
    : null
}

/**
 * A function given as the whole page is a sole accessor too: what it returns is
 * all its container holds, and `hydrateRoot` takes it for that. So no markers,
 * and the HTML is the same as for the page itself.
 */
const rootValue = (root: VNode | (() => VNode) | null): VNode | null =>
  typeof root === 'function' ? (accessorValue(root) as VNode | null) : root

/** What an accessor renders. */
const accessorValue = (accessor: () => VNodeChild): VNodeChild => _ssrRows(callInRender(accessor)) as VNodeChild

const keyOfRow = (row: unknown): unknown => (row as VNode).key
const itself = (row: unknown): unknown => row

/** A key that hydration finds again by its text. */
const isRowKey = (key: unknown): boolean => typeof key === 'string' || typeof key === 'number'

/**
 * The value of an accessor, `value`: when it is a list in which each row has a key
 * (`{items().map((item) => <li key={item.id}>…</li>)}`), a `<For>` of these rows.
 *
 * The browser keeps such a list by key, as it keeps a `<For>`, and hydration can only find
 * the rows again when the keys are in the HTML. So there is one writer for both
 * (`renderForItems` and its twins) and one reader (`hydrateVNode` in runtime-dom). A list
 * with a row that has no key, or one that is neither a string nor a number, is written
 * without keys and built anew in the browser. Rows that render nothing (`null`, a boolean)
 * are left out, there as here.
 *
 * Only for what an accessor gives: a list that is a plain value is not kept by key. The
 * compiler calls it around the accessors that it writes as a hole of a template.
 */
export function _ssrRows(value: unknown): unknown {
  if (!Array.isArray(value)) return value
  const rows = value.filter((row) => row != null && typeof row !== 'boolean')
  if (rows.length === 0 || !rows.every((row) => _isVNode(row) && isRowKey(row.key))) return value

  // The rows are its children too: a promise in them is found there (`walkParts`).
  return _createVNode(ForSymbol, { each: rows, by: keyOfRow, children: itself }, rows, null)
}

/** A reactive accessor's snapshot, in its range markers (an `<ErrorBoundary>` renders through its own path). */
function renderAccessor(node: () => VNodeChild): MaybeAsync {
  const boundary = (node as BoundaryAccessor)[ERROR_BOUNDARY_RENDER]
  if (boundary !== undefined) return renderErrorBoundary(boundary)
  const inner = renderAtNewPlace(accessorValue(node))
  if (typeof inner === 'string') return `<!--$-->${inner}<!--/$-->`

  return inner.then((s) => `<!--$-->${s}<!--/$-->`)
}

/** `html` ends with a node: nothing was entered behind it. */
function closed(html: MaybeAsync): MaybeAsync {
  entered = 0

  return html
}

/** Not a closure in `renderNode`, which would allocate for `node` at every node of a page. */
const renderDeferred = (node: DeferredHtml): RawHtml | Promise<RawHtml> => node.render()

function renderNode(node: VNodeChild | (() => VNodeChild)): MaybeAsync {
  // Reactive accessor — snapshot it and WRAP the output in `<!--$-->…<!--/$-->`
  // hydration range markers, which give hydration the accessor's exact DOM
  // extent (otherwise unknowable client-side): the initial can render zero nodes,
  // one text node, or many. Without them hydration removed exactly ONE node
  // before re-mounting, so a multi-root initial left the rest DUPLICATED and
  // adjacent text siblings merged, misaligning the cursor. Emitted UNIFORMLY —
  // a marked range adjacent to an unmarked one reintroduces the same gaps.
  // The analogue is Solid's `<!--$-->`.
  if (typeof node === 'function') return closed(renderAccessor(node))

  // Already-rendered HTML from the `_ssr` fast path (or a component that
  // returned `_ssr(...)`). Append VERBATIM — it was escaped when built.
  // One element is a node: its text is not looked into, which would join it.
  if (node instanceof RawHtml) return node.el ? closed(node.value) : textAtPlace(node.value)

  // A component-bearing templated subtree — see `DeferredHtml`. Invoking the
  // thunk HERE is the whole point: this is the exact position at which the h()
  // path would have rendered the equivalent vnode, so the context stack holds
  // every enclosing provider.
  if (node instanceof DeferredHtml) {
    // A string render never streams holes — even when it runs inside a
    // stream's hole window (see `_streamHoles`).
    const prev = _streamHoles
    _streamHoles = undefined
    let r: RawHtml | Promise<RawHtml>
    try {
      r = callInRender(renderDeferred, node)
    } finally {
      _streamHoles = prev
    }

    return closed(r instanceof RawHtml ? r.value : r.then((x) => x.value))
  }

  // A Promise root — the value of an eligible `_ssr(...)` subtree whose own hole
  // was async. Through a COMPONENT this is handled by `renderComponent`'s Promise
  // branch; at the top level it reaches renderNode directly, so await + re-render.
  if (isThenable(node)) {
    const before = entered

    return goOn(Promise.resolve(node as PromiseLike<VNodeChild>), () => before, renderNode)
  }

  // Booleans render nothing — the shared child-text rule (`_childText`).
  if (node == null || typeof node === 'boolean') return ''

  if (typeof node === 'string') return textAtPlace(escapeHtml(node))
  if (typeof node === 'number') return closed(String(node))

  if (Array.isArray(node)) {
    return renderChildList(node, 0, '')
  }

  // Any other non-VNode value is TEXT by the shared child-text rule
  // (`_childText` in @pyreon/core): a bigint, or an object such as a `Date`
  // renders its `String()`, as the client does. These used to fall through to
  // `renderElement` and throw a TypeError from inside it.
  if (!_isVNodeLike(node)) return textAtPlace(escapeHtml(_childText(node)))

  const vnode = node as VNode

  if (vnode.type === Fragment) {
    return renderChildList(vnode.children, 0, '')
  }

  if (vnode.type === (ForSymbol as unknown as string)) {
    const { each, children, by } = vnode.props as unknown as ForProps<unknown>
    // Defensive: `each` is normally `_rp(() => arr)`, but `makeReactiveProps` in
    // `mergeChildrenIntoProps` invokes `_rp` getters when the For COMPONENT runs,
    // flipping `props.each` to the resolved array on the re-emitted vnode. Accept
    // both; the function arm is never observed in practice.
    /* v8 ignore next */
    const items = typeof each === 'function' ? callInRender(each) : (each as Iterable<unknown>)
    const arr = Array.isArray(items) ? (items as unknown[]) : [...items]
    try {
      const rows = renderForItems(arr, by, children, 0, '<!--pyreon-for-->')
      // The rows of a `.map()` are there already (`_ssrRows`), with the promises in them.
      if (typeof rows !== 'string') asyncParts(vnode)

      return closed(rows)
    } catch (err) {
      asyncParts(vnode)
      throw err
    }
  }

  // A Portal's content belongs to its target, which only the browser has: the
  // server writes nothing and does not run the content. Hydration needs no
  // marker, it knows a Portal by its type and mounts it without taking a node.
  if (vnode.type === (PortalSymbol as unknown as string)) return ''

  if (typeof vnode.type === 'function') {
    return renderComponent(vnode as VNode & { type: ComponentFn })
  }
  try {
    return closed(renderElement(vnode))
  } catch (err) {
    // An attribute can throw before the children are rendered.
    asyncParts(vnode)
    throw err
  }
}

/**
 * Whether a component's OUTPUT is exactly one element: an element vnode, or a
 * compiled `_ssr` template (`RawHtml.el`, a `_ssrDeferred` thunk or a streamed
 * `StreamParts` — all one JSX element by construction). A nested component
 * inherits its own classification (`inner`). Anything else — an accessor (which
 * SSR brackets with `<!--$-->` markers), a fragment, an array, text, a
 * `<Suspense>` — is not.
 */
function outputIsSingleElement(output: unknown, inner: boolean): boolean {
  if (typeof output !== 'object' || output === null) return false
  if (output instanceof RawHtml) return output.el
  if (output instanceof DeferredHtml || output instanceof StreamParts) return true
  if (isElementVNode(output)) return true

  return isComponentVNode(output) ? inner : false
}

/**
 * Per component vnode: did it render exactly one element? Written by
 * `renderComponent` SYNCHRONOUSLY, as soon as the component returns its output
 * (before any async child resolves), and read by `renderForItems` right after
 * it starts the row's render. Classification is STRUCTURAL — it depends on the
 * output's shape, never on whether something below it renders asynchronously —
 * which is what keeps the string and stream renderers' bytes identical. No
 * entry (a not-yet-loaded `lazy()`, an async component) reads as "no". Weak:
 * entries die with the vnode.
 */
const _componentSingleEl = new WeakMap<object, boolean>()
/**
 * Recording is ON only while `renderForItems` synchronously starts a leading
 * component row — every other SSR render pays nothing. Nothing can interleave
 * (it is set and cleared around one synchronous call), and the nested
 * components a row needs classified all reach their classification inside it.
 */
let _recordSingleEl = false

/**
 * `<For>` SSR block shape. Rows that render exactly ONE element need no
 * per-row marker — the element IS the row boundary — so a block's LEADING run
 * of single-element rows is emitted bare and its keys travel once, on the
 * CLOSING marker: `<!--/pyreon-for:k0 k1 …-->`. An element row is classified
 * before it renders; a component row by what it rendered (`outputIsSingleElement`
 * — an element, compiled `_ssr` output, or a component that renders one). From
 * the first row that is not a single element (fragment, accessor, text, an async
 * or still-loading component), that row and every later one keep the explicit
 * `<!--k:KEY-->` marker hydration needs to find multi-node boundaries. Rows are still rendered one at a time in source order
 * (row callback, then the row's own render), exactly as the client mounts
 * them, and the string and stream renderers emit identical bytes.
 *
 * Hydration (`@pyreon/runtime-dom`) still verifies EVERY key before adopting
 * anything. A typical keyed table becomes half as many DOM nodes to parse and
 * walk and ~10% less HTML. Keys are `safeKeyForMarker`-encoded (`[\w.:]` with single dashes, or
 * percent-escaped), so the space separator can never occur inside one.
 */
function isComponentVNode(row: unknown): row is VNode {
  return _isVNode(row) && typeof row.type === 'function' && row.type !== Suspense
}

function isElementVNode(row: unknown): row is VNode {
  return _isVNode(row) && typeof row.type === 'string'
}

function forCloseMarker(leadKeys: string | null): string {
  return leadKeys === null ? '<!--/pyreon-for-->' : `<!--/pyreon-for:${leadKeys}-->`
}

/** Sequential keyed-item walk for `<For>` — same continuation shape as renderChildList.
 *  `leadKeys` accumulates the keys of the leading bare rows (null = none yet);
 *  `marked` flips on the first row that needs an explicit marker. */
function renderForItems(
  items: readonly unknown[],
  by: (item: unknown) => unknown,
  children: (item: unknown) => unknown,
  start: number,
  acc: string,
  leadKeys: string | null = null,
  marked = false,
): MaybeAsync {
  for (let i = start; i < items.length; i++) {
    const item = items[i]
    const key = by(item)
    const row = callInRender(children, item)
    // A row is a place of its own: a node, or a marker, stands before each.
    entered = 0
    let r: MaybeAsync
    if (!marked && isElementVNode(row)) {
      const k = safeKeyForMarker(key)
      leadKeys = leadKeys === null ? k : `${leadKeys} ${k}`
      r = renderNode(row as VNodeChild)
    } else if (!marked && isComponentVNode(row)) {
      // A component row is classified by what it RENDERED, so start the render
      // first. A single-element result joins the bare run; anything else
      // starts the marked region, with the marker placed before it.
      // Saved and RESTORED, never reset to false: a nested <For> inside this
      // row runs this same code, and a reset there would stop the outer row's
      // remaining components from recording.
      const prevRecord = _recordSingleEl
      _recordSingleEl = true
      try {
        r = renderNode(row as VNodeChild)
      } finally {
        _recordSingleEl = prevRecord
      }
      if (_componentSingleEl.get(row as object) === true) {
        const k = safeKeyForMarker(key)
        leadKeys = leadKeys === null ? k : `${leadKeys} ${k}`
      } else {
        marked = true
        _count('runtime-server.for.keyMarker')
        acc += `<!--k:${safeKeyForMarker(key)}-->`
      }
    } else {
      marked = true
      _count('runtime-server.for.keyMarker')
      acc += `<!--k:${safeKeyForMarker(key)}-->`
      r = renderNode(row as VNodeChild)
    }
    if (typeof r === 'string') {
      acc += r
    } else {
      const next = i + 1
      const soFar = acc
      const lk = leadKeys
      const mk = marked

      return goOn(r, newPlace, (html) =>
        closed(renderForItems(items, by, children, next, `${soFar}${html}`, lk, mk)),
      )
    }
  }

  return acc + forCloseMarker(leadKeys)
}

function renderComponent(vnode: VNode & { type: ComponentFn }): MaybeAsync {
  if (vnode.type === Suspense) {
    const ctx = _streamCtxAls.getStore()
    // Nothing late finds a place in a text or in an element of `CLOSED_ELEMENTS`.
    if (ctx !== undefined && currentNs() !== NS_TEXT && _bufferFrameAls.getStore()?.closed !== true) {
      return closed(boundaryInHole(vnode, ctx))
    }
  }
  _count('runtime-server.component')
  const before = entered
  // Snapshot the context-stack length BEFORE the component renders, then trim
  // back after children — that pops every frame pushed via `provide()`. Without
  // it every SSR provider leaks its frame and later siblings see the wrong value
  // (a `<PyreonUI inversed>` inside one section flipped every later section dark).
  //
  // We trim DIRECTLY rather than running the component's unmount hooks: users
  // register `onUnmount` for things still load-bearing post-render during SSR —
  // `useHead({ title })` removes its head entries there, which would wipe the
  // store before `renderWithHead` reads it. SSR has no real unmount phase;
  // `provide()`'s frame cleanup is the only SSR-visible side effect.
  //
  // The request is looked up once, for all that runs before a wait. What goes on
  // behind one asks again (`trimContextStack`).
  const req = _requests.read()
  const stack = req?.stack ?? _fallbackStack
  const stackLenBefore = stack.length
  let output: ReturnType<typeof runSetup>
  let r: MaybeAsync = ''
  try {
    const props = mergeChildrenIntoProps(vnode)
    // A still-loading `lazy()` — as the component itself, or as the direct child
    // of a `<Suspense>` (whose own accessor would otherwise pick the fallback) —
    // is WAITED for, the same contract as an async component: the rendered HTML
    // carries the real content the client adopts once its chunk has loaded.
    const pending = pendingLazy(vnode.type) ?? (vnode.type === Suspense ? suspenseChildPending(props) : null)
    if (pending) {
      asyncParts(vnode)
      return goOn(pending, () => before, () => renderComponent(vnode))
    }
    output = runSetup(req, vnode.type, props)
    if (!(output instanceof Promise)) {
      entered = _entered(vnode.type, before)
      if (output !== null) r = renderNode(output)
    }
  } catch (err) {
    trimStack(stack, stackLenBefore)
    asyncParts(vnode)
    throw err
  }

  // Async component — await the promise, bracketing the resolved HTML with
  // `<!--$pas-->`/`<!--$pae-->` sentinels so the client hydrate can locate the
  // SSR DOM range for the still-pending Promise and attach reactivity. Without
  // them, events / lifecycle / subscriptions never wire up on those nodes.
  //
  // Maybe-sync: the dominant sync path trims the context stack synchronously and
  // returns a plain string; promise paths trim in BOTH settle branches — the trim
  // must run after the subtree completes, never before, so providers stay visible
  // to children.
  if (output instanceof Promise) {
    asyncParts(vnode)
    return goOn(
      output,
      newPlace,
      (resolved) => {
        const inner = resolved === null ? '' : closed(renderNode(resolved))
        if (typeof inner === 'string') {
          trimContextStack(stackLenBefore)
          return `${asyncStart(before)}${inner}<!--$pae-->`
        }

        return inner.then(
          (s) => {
            trimContextStack(stackLenBefore)
            return `${asyncStart(before)}${s}<!--$pae-->`
          },
          (err: unknown) => {
            trimContextStack(stackLenBefore)
            throw err
          },
        )
      },
      (err: unknown) => {
        trimContextStack(stackLenBefore)
        throw err
      },
    )
  }
  // After `renderNode` STARTS the output's render: a nested component has
  // classified itself synchronously by now, whatever its subtree does next.
  if (_recordSingleEl && output !== null) {
    _componentSingleEl.set(
      vnode,
      outputIsSingleElement(output, _componentSingleEl.get(output as object) === true),
    )
  }
  if (typeof r === 'string') {
    trimStack(stack, stackLenBefore)
    return r
  }
  asyncParts(vnode)

  return r.then(
    (s) => {
      trimContextStack(stackLenBefore)
      return s
    },
    (err: unknown) => {
      trimContextStack(stackLenBefore)
      throw err
    },
  )
}

/**
 * Pop the context frames that a component pushed (`provide()`), back to the
 * length the stack had before it ran.
 *
 * Why not run user unmount hooks here? See `renderComponent`: SSR has no unmount
 * phase, and `useHead` uses `onUnmount` to clear head entries that the
 * post-render extraction still needs. `provide()`'s frame is the one effect to undo.
 */
function trimStack(stack: Map<symbol, unknown>[], targetLen: number): void {
  while (stack.length > targetLen) stack.pop()
}

/** `trimStack` for whoever may have waited: it asks for the request again. */
function trimContextStack(targetLen: number): void {
  trimStack(contextStack(), targetLen)
}

function renderElement(vnode: VNode): MaybeAsync {
  const tag = vnode.type as string
  warnIfUnsafeTag(tag)
  let html = `<${tag}`

  const props = _hostVNode(vnode).props as Record<string, unknown>
  for (const key in props) {
    if (isShadowedDefault(tag, key, props)) continue
    const attr = renderProp(tag, key, props[key])
    if (attr) html += ` ${attr}`
  }

  // `<option>` inside a `<select value>` frame: mark the matching option
  // `selected` — the HTML carrier for the select's value prop (PZ-09).
  if (tag === 'option') html += optionSelectedAttr(props, vnode.children)

  if (isVoidElement(tag)) {
    html += ' />'
    return html
  }

  html += '>'

  // `dangerouslySetInnerHTML` / `innerHTML` become inner content, not attributes.
  // Function values (emitted by the compiler for signal-derived props) are called
  // once at render time — SSR is one-shot. Kept in sync with `streamElementNode`.
  const dangerous = props.dangerouslySetInnerHTML as
    | { __html: string }
    | (() => { __html: string })
    | undefined
  const innerHtml = props.innerHTML as string | (() => string) | undefined
  const dangerousHtml =
    typeof dangerous === 'function'
      ? callInRender(dangerous as () => { __html: string })?.__html
      : dangerous?.__html
  const plainInnerHtml = typeof innerHtml === 'function' ? callInRender(innerHtml as () => string) : innerHtml
  if (dangerousHtml) {
    html += dangerousHtml
  } else if (plainInnerHtml != null && plainInnerHtml !== '') {
    // Sanitized `innerHTML` cannot be sanitized server-side — fail loud (see
    // `throwSsrInnerHtmlUnsupported`). `dangerouslySetInnerHTML` above is raw.
    throwSsrInnerHtmlUnsupported(tag)
  } else {
    // `<select value>`: render children inside the frame's ALS scope so the
    // option renderer sees the nearest enclosing select's value (PZ-09).
    // The context follows async continuations, so an async subtree keeps
    // its frame without any pop/cleanup discipline.
    const taValue = contentFromProps(tag, props)
    if (taValue !== null) {
      html += taValue
      return `${html}</${tag}>`
    }
    const raw = rawTextContent(tag, vnode.children)
    if (raw !== null && 'html' in raw) return `${html}${raw.html}</${tag}>`
    // A raw-text element with a non-text child renders its ONCE-resolved
    // children (never re-invoking an accessor); every other tag its own.
    const children = raw !== null ? raw.fallback : vnode.children
    const frame = tag === 'select' ? makeSelectFrame(props, props !== vnode.props) : null
    // Sole-child accessor: render its VALUE directly — the tag boundary is the
    // extent, so no range markers. See `soleAccessorChild`.
    const sole = soleAccessorChild(children)
    const renderInner = sole
      ? () => renderAtNewPlace(accessorValue(sole))
      : () => {
          entered = 0

          return renderChildList(children, 0, '')
        }
    // Only `<svg>`/`<math>`/`<foreignObject>` enter a namespace scope (see
    // `nsCode`); every other element pays one length-gated tag compare.
    const code = frame ? undefined : nsCode(tag)
    const inner = frame
      ? _selectValueAls.run(frame, renderInner)
      : code === undefined
        ? renderInner()
        : code === 'c'
          ? inClosed(renderInner)
          : renderIn(stepNs(code, currentNs()), renderInner)
    if (typeof inner !== 'string') {
      const open = html
      return inner.then((s) => `${open}${s}</${tag}>`)
    }
    html += inner
  }

  html += `</${tag}>`

  return html
}

// ─── Compile-to-string SSR fast path — runtime primitives ─────────────────────
//
// Emitted by the compiler for eligible static-skeleton subtrees. The compiler
// PRE-STRINGIFIES every hole and bakes the `<!--$-->` accessor markers into the
// surrounding statics, so `_ssr` is a LEAN `+=` concat with ONE type check per
// hole — no per-hole `renderNode` dispatch, no re-escape. Byte-identity holds
// because `_esc` matches `renderNode`'s per-value output and `_ssrAttr` reuses
// `renderProp` verbatim.

/**
 * Escape/serialize ONE text-position value to its final HTML — byte-identical
 * to what the h() path's `renderNode` produces for that value. Primitives take
 * the sync fast path (the dominant case: a string → escaped, number → String,
 * null/false → ''); a VNode/array/component delegates to `renderNode` (so a
 * VNode in a text position still MOUNTS exactly as the h() path would, possibly
 * async). The result is FINAL (escaped text OR raw mounted HTML) — `_ssr`
 * concatenates it verbatim.
 */
export function _esc(v: unknown, ns?: string): HoleHtml {
  if (typeof v === 'string') return escapeHtml(v)
  if (typeof v === 'number') return String(v)
  if (v == null || typeof v === 'boolean') return ''
  if (insideFrameOwner()) return holeAtReader(v as VNodeChild, ns, false)

  return renderHole(v as VNodeChild, ns)
}

/** Set by a hole that was left open. A hint for `_ssr`, so that no other template looks for one. */
let openHole = false

/**
 * The components entered in front of the async hole `at`. `first` is the hole
 * behind the last async one, and `behindAsync` what was entered since that one.
 */
function enteredBefore(
  statics: readonly string[],
  holes: readonly unknown[],
  at: number,
  first: number,
  behindAsync: number,
): number {
  let sum = 0
  for (let i = at; isBlank(statics[i] ?? ''); i--) {
    if (i === first) return sum + behindAsync
    const hole = holes[i - 1]
    sum += enteredIn(hole)
    if (!isBlank(holeToString(hole))) break
  }

  return sum
}

/** Render an element's children, or a compiled hole, under namespace `ns`. */
function renderIn<T extends HoleHtml>(ns: number, render: () => T): T | MaybeAsync {
  const html = inNs(ns, render)
  if (ns !== NS_TEXT) return html

  const text = (part: Html): string => oneText(holeToString(openText(part)))

  return html instanceof Promise ? html.then(text) : text(html as Html)
}

/**
 * `_esc` for a hole that is its element's SOLE child — byte-identical except
 * that a FUNCTION value renders WITHOUT `<!--$-->…<!--/$-->` range markers,
 * matching `renderElement`'s sole-child elision (see `soleAccessorChild`).
 *
 * The compiler emits this for every sole expression child, whatever the
 * expression's static shape, because the value's KIND is what decides whether
 * `_esc` would have added markers: `{() => sig()}` reaches the hole AS a
 * function (the h() path passes it through verbatim), while `{sig()}` is
 * wrapped by the compiler and so arrives as a plain value. Both must produce
 * the elided bytes, and only a runtime `typeof` check covers both — plus the
 * case the compiler cannot see at all, a plain identifier that happens to hold
 * a function.
 */
export function _escSole(v: unknown, ns?: string): HoleHtml {
  if (typeof v === 'string') return escapeHtml(v)
  if (typeof v === 'number') return String(v)
  if (v == null || typeof v === 'boolean') return ''
  if (insideFrameOwner()) return holeAtReader(v as VNodeChild, ns, true)

  // The one divergence from `_esc`: unwrap the accessor WITHOUT markers.
  return renderHole(v as VNodeChild, ns, true)
}

/**
 * Serialize ONE dynamic attribute to its final ` name="value"` fragment
 * (leading space included) — or `''` when the attribute is absent
 * (null/undefined/false/unsafe-URL). This is `renderProp` VERBATIM (the SAME
 * function the h() element path uses), so it's byte-identical incl. the
 * url-guard, class `cx()` / object-style normalization, boolean/aria rules,
 * `toAttrName` name mapping, and escaping. The compiler emits this for the
 * attribute shapes that NEED renderProp's full logic (URL / class / style /
 * aria / camelCase name) — never `on*`/`ref`/`key`/`innerHTML` (those bail).
 */
export function _ssrAttr(tag: string, name: string, value: unknown): string {
  const attr = renderProp(tag, name, value)
  return attr === null ? '' : ` ${attr}`
}

/**
 * Lean fast-path for a GENERIC attribute — a lowercase name that is NOT
 * `class`/`style`, NOT `aria-*`, and NOT URL-bearing. For that subset this is
 * BYTE-IDENTICAL to `renderProp` (its `renderPropValue` generic branch:
 * null/undefined/false → absent, true → bare name, else `name="escaped"`; a
 * lowercase name maps to itself), but skips the url-guard regex, class/style
 * `cx`/normalize branches, and the `toAttrName` map lookup — the hot path for
 * `data-*` / `id` / `title` / `role` / `lang` etc. The compiler picks this vs
 * `_ssrAttr` purely from the (statically-known) attribute NAME.
 */
export function _ssrAttrGen(name: string, value: unknown): string {
  // `renderProp`'s SKIP branch, and the other half of the byte-identity claim.
  // The lean path is chosen from the NAME, and the compiler's own `on*` bail is
  // `/^on[A-Z]/` — camelCase only — so a LOWERCASE handler (`<div onclick={e}>`)
  // is routed straight here, where `renderProp` would have dropped it. That made
  // the compiled SSR emit carry `onclick="…"` bytes the h() renderer refuses:
  // live markup in the response, executed before any framework code. Above the
  // resolution below for the same reason `_ssrAttrUrl` guards above its own: a
  // function-valued handler would otherwise be CALLED to build the string.
  if (isEventHandlerAttr(name)) return ''
  // `renderProp`'s function branch, which the byte-identity claim above depends
  // on. The lean path is selected from the attribute NAME alone, but whether
  // `renderProp` resolves depends on the VALUE'S TYPE — so the name-based
  // selection can never rule this branch out and the helper has to carry it. A
  // BARE IDENTIFIER holding an accessor (`d={geometry}` where `geometry` came
  // from a prop or a `const`) reaches the hole as a raw function the compiler
  // cannot prove callable; without this, `String(fn)` wrote the closure SOURCE
  // into the attribute (`d="() =&gt; geometry()?.path ?? &quot;&quot;"`) while
  // the h() path rendered the resolved value — a visible SSR bug AND a
  // guaranteed hydration mismatch, since the client's `applyAttrProp` resolves.
  if (typeof value === 'function') return _ssrAttrGen(name, callInRender(value as () => unknown))
  if (value == null) return ''
  if (typeof value === 'boolean') {
    const text = booleanAttr(name, value)

    return text === null ? '' : text === '' ? ` ${name}` : ` ${name}="${text}"`
  }
  // A number's string form (digits, `.`, `-`, `e`, `+`, `Infinity`, `NaN`)
  // never contains a character escapeHtml rewrites, so skip the scan: numeric
  // ids / counts are the dominant generic-attribute value on list rows.
  if (typeof value === 'number') return ` ${name}="${value}"`

  return ` ${name}="${escapeHtml(String(value))}"`
}

/**
 * Lean fast-path for a LOWERCASE URL-bearing attribute (`href`/`src`/`action`/
 * `formaction`/`poster`/`cite`/`data`). BYTE-IDENTICAL to `renderProp` for
 * those names — the SAME `safeAttrText` converts the value, decides on the
 * string and returns what may be written — but skips the class/style/
 * aria/name-map branches. Emitted by the compiler only for the lowercase URL
 * names (camelCase / other names still take `_ssrAttr`).
 */
export function _ssrAttrUrl(tag: string, name: string, value: unknown): string {
  // See `_ssrAttrGen` — same missing branch, same reason. Resolved BEFORE the
  // guard: what is written is the accessor's result, so that is what it judges.
  if (typeof value === 'function') return _ssrAttrUrl(tag, name, callInRender(value as () => unknown))
  if (value == null || value === false) return ''
  if (value === true) return ` ${name}`
  const text = safeAttrText(tag, name, value)

  return text === null ? '' : ` ${name}="${escapeHtml(text)}"`
}

/** Normalize a resolved hole (string / RawHtml / else) to a raw HTML string. */
function holeToString(h: unknown): string {
  if (typeof h === 'string') return h
  if (h instanceof RawHtml) return h.value
  return String(h)
}

const WHOLE_TAG = new RegExp(`<(/?)(${WHOLE_ELEMENTS.join('|')})(?![\\w-])`, 'gi')

/**
 * Interleave statics and holes as-is: `streamPart` resolves each hole exactly as
 * `_ssrConcat` would, streaming `StreamHole`s in place. An element of
 * `WHOLE_ELEMENTS` that has a hole becomes a list of its own. Only the statics
 * are read for that: they hold every tag of the template, with `<` escaped in
 * text and attributes, and a hole is balanced on its own.
 */
function streamPartsOf(statics: readonly string[], holes: readonly unknown[]): StreamParts {
  const template: unknown[] = []
  let parts = template
  // The outermost such element that is open, and how many of that name are.
  let open = ''
  let depth = 0
  for (let i = 0; i <= holes.length; i++) {
    const html = statics[i] ?? ''
    let from = 0
    let start = 0
    let m: RegExpExecArray | null
    while ((m = WHOLE_TAG.exec(html)) !== null) {
      const close = m[1] !== ''
      const tag = m[2]!.toLowerCase()
      if (open === '' && !close) {
        open = tag
        start = m.index
      }
      if (tag !== open) continue
      depth += close ? -1 : 1
      if (depth > 0) continue
      open = ''
      if (parts === template) continue
      // The end of one that has a hole.
      const end = html.indexOf('>', m.index) + 1
      parts.push(html.slice(from, end))
      from = end
      parts = template
    }
    if (open !== '' && parts === template) {
      if (start > from) parts.push(html.slice(from, start))
      from = start
      parts = []
      template.push(new StreamParts(parts, open))
    }
    parts.push(html.slice(from))
    if (i === holes.length) break
    // An async hole is already running, and is awaited when the stream reaches it.
    parts.push(asyncPart(holes[i]))
  }

  return new StreamParts(template)
}

/**
 * Concatenate `statics` interleaved with PRE-STRINGIFIED `holes` into a
 * `RawHtml` fragment (`statics.length === holes.length + 1`). A hole is a plain
 * string (from `_esc`/`_ssrAttr` — already escaped/formatted → appended raw), a
 * `RawHtml` (nested `_ssr`/`_ssrChildren` → `.value`), or a `Promise` (an async
 * text hole / nested async fast path → promotes the call, maybe-async).
 */
export function _ssr(
  statics: readonly string[],
  a?: unknown,
  b?: unknown,
  c?: unknown,
  d?: unknown,
  e?: unknown,
  f?: unknown,
  ...rest: unknown[]
): RawHtml | Promise<RawHtml> {
  if (rest.length === 0) {
    // oxlint-disable-next-line prefer-rest-params
    const n = arguments.length - 1
    let fast = _ssrFixed(statics, n, a, b, c, d, e, f)
    if (fast === undefined && openHole) {
      // A component that rendered nothing. Only an async hole asks about it.
      openHole = false
      fast = _ssrFixed(statics, n, openText(a), openText(b), openText(c), openText(d), openText(e), openText(f))
    }
    if (fast !== undefined) return new RawHtml(fast, true)
  }
  // oxlint-disable-next-line prefer-rest-params
  const holes = _collectHoles(arguments.length - 1, a, b, c, d, e, f, rest)
  if (_streamHoles !== undefined && holes.some((x) => x instanceof StreamHole)) {
    return streamPartsOf(statics, holes) as unknown as RawHtml
  }
  const r = _ssrConcat(statics, holes, 0, statics[0] ?? '')

  return typeof r === 'string' ? new RawHtml(r, true) : asyncPart(r.then((s) => new RawHtml(s, true)))
}

/**
 * All-string fast path shared by `_ssr` / `_ssrItem` — the reason both take
 * POSITIONAL hole params instead of a rest array.
 *
 * WHY. A CPU profile of the fused keyed-`<For>` render at 1000 rows attributed
 * ~21.6% of self time to the generic `_ssrConcat` walk, against a vue profile
 * that is ~44% irreducible `escapeHtml` with no equivalent loop at all (vue's
 * compiler emits one fused template literal per row). Removing the per-call
 * rest-args array + the per-hole dispatch measured **~7% off the whole
 * 1000-row render** (median 203.6 → 188.8 µs; 8/8 paired passes with the lead
 * order alternated, both orders agreeing at +7.2% / +6.4%).
 *
 * MEASUREMENT NOTE, because this one is counter-intuitive and cost two wrong
 * turns: an ISOLATED micro of this function reports the change as ~2% noise,
 * i.e. it UNDERSTATES the real win. In a flat single-file micro JSC inlines
 * the callee and escape-analyzes the rest array away for free; at the real
 * call site — a cross-module function invoked from a closure inside
 * `_ssrForKeyedFrom`'s loop — it actually materializes. Trust the whole-render
 * A/B here, not a micro. (Two further micro traps, for whoever tries next: a
 * `.length`-only sink lets JSC keep the result a lazy rope and elides the very
 * work being timed; and calling the baseline as `fn(statics, ...holes)`
 * charges it a spread the compiled emit never pays.)
 *
 * KEYED ON THE HOLE COUNT ACTUALLY PASSED (`arguments.length - 1`), never on
 * `statics.length`. The two agree in every compiler-emitted call, but they are
 * NOT the same contract, and the generic walk keys on the former: verified
 * against the pre-change runtime, `_ssrItem(['a','b'], 'X', 'Y')` → `"aXbY"`
 * (the surplus hole is appended with an empty static), while a
 * `statics.length`-keyed fast path silently DROPS `'Y'`. Same reason every
 * static is read as `statics[i] ?? ''` — that is what the generic walk does
 * when `statics` is shorter than the holes imply. Unreachable from compiled
 * output, but silent row corruption is not a thing to leave resting on "the
 * emit can't produce it".
 *
 * Returns `undefined` — never a legitimate result, which is always a string
 * (possibly `''`) — to mean "not eligible, take the generic walk": any
 * non-string hole (a `RawHtml` from a nested `_ssr`, a `Promise` from an async
 * subtree) or an arity past the fused arms falls through unchanged. So this is
 * byte-identical by construction and the h()-walk equivalence contract is
 * untouched.
 *
 * CALL SITES ARE UNCHANGED: the compiler already emits `_ssrItem(S, h0, h1, …)`
 * positionally, so rest-vs-positional is purely a declaration-side choice — no
 * compiler change, no emit change, no Rust-backend mirror, no fuzz-grammar
 * change.
 */
function _ssrFixed(
  statics: readonly string[],
  n: number,
  a: unknown,
  b: unknown,
  c: unknown,
  d: unknown,
  e: unknown,
  f: unknown,
): string | undefined {
  switch (n) {
    case 0:
      return statics[0] ?? ''
    case 1:
      if (typeof a === 'string') return (statics[0] ?? '') + a + (statics[1] ?? '')
      return undefined
    case 2:
      if (typeof a === 'string' && typeof b === 'string')
        return (statics[0] ?? '') + a + (statics[1] ?? '') + b + (statics[2] ?? '')

      return undefined
    case 3:
      if (typeof a === 'string' && typeof b === 'string' && typeof c === 'string')
        return (
          (statics[0] ?? '') + a + (statics[1] ?? '') + b + (statics[2] ?? '') + c + (statics[3] ?? '')
        )

      return undefined
    case 4:
      if (
        typeof a === 'string' &&
        typeof b === 'string' &&
        typeof c === 'string' &&
        typeof d === 'string'
      )
        return (
          (statics[0] ?? '') +
          a +
          (statics[1] ?? '') +
          b +
          (statics[2] ?? '') +
          c +
          (statics[3] ?? '') +
          d +
          (statics[4] ?? '')
        )

      return undefined
    case 5:
      if (
        typeof a === 'string' &&
        typeof b === 'string' &&
        typeof c === 'string' &&
        typeof d === 'string' &&
        typeof e === 'string'
      )
        return (
          (statics[0] ?? '') +
          a +
          (statics[1] ?? '') +
          b +
          (statics[2] ?? '') +
          c +
          (statics[3] ?? '') +
          d +
          (statics[4] ?? '') +
          e +
          (statics[5] ?? '')
        )

      return undefined
    case 6:
      if (
        typeof a === 'string' &&
        typeof b === 'string' &&
        typeof c === 'string' &&
        typeof d === 'string' &&
        typeof e === 'string' &&
        typeof f === 'string'
      )
        return (
          (statics[0] ?? '') +
          a +
          (statics[1] ?? '') +
          b +
          (statics[2] ?? '') +
          c +
          (statics[3] ?? '') +
          d +
          (statics[4] ?? '') +
          e +
          (statics[5] ?? '') +
          f +
          (statics[6] ?? '')
        )

      return undefined
    default:
      return undefined
  }
}

/**
 * Cold path only: re-materialize the positional holes as the array
 * `_ssrConcat` walks. Sized by `n` (holes actually passed) so a trailing
 * `undefined` hole is preserved rather than truncated away.
 */
function _collectHoles(
  n: number,
  a: unknown,
  b: unknown,
  c: unknown,
  d: unknown,
  e: unknown,
  f: unknown,
  rest: readonly unknown[],
): unknown[] {
  const holes = rest.length > 0 ? [a, b, c, d, e, f, ...rest] : [a, b, c, d, e, f].slice(0, Math.max(0, n))
  let first: FailedHole | undefined
  for (const hole of holes) {
    if (!(hole instanceof FailedHole)) continue
    if (first === undefined) first = hole
    // Reported like the error of a part that fails later.
    else asyncPart(Promise.reject(hole.err))
  }
  if (first !== undefined) throw first.err

  return holes
}

/**
 * The `.map(item => …)` item form — identical concat to `_ssr`, but returns a
 * PLAIN string (no `RawHtml` wrap). A `.map` item is never a component return
 * (so it needs no trust-boundary brand) and its holes are all pre-stringified
 * (`_esc`/`_ssrAttr*`), so `_ssrChildren` concatenates the strings directly —
 * skipping the per-item `RawHtml` alloc + unwrap. Byte-identical to `_ssr`.
 *
 * This is the per-ROW hot path (one call per `<For>` item / `.map` item), so
 * it takes POSITIONAL hole params rather than a rest array — see `_ssrFixed`
 * for the profile + the A/B that named the per-call rest-args allocation as
 * the dominant removable cost (~177 → ~134 ns/row).
 */
export function _ssrItem(
  statics: readonly string[],
  a?: unknown,
  b?: unknown,
  c?: unknown,
  d?: unknown,
  e?: unknown,
  f?: unknown,
  ...rest: unknown[]
): MaybeAsync {
  if (rest.length === 0) {
    // oxlint-disable-next-line prefer-rest-params
    const fast = _ssrFixed(statics, arguments.length - 1, a, b, c, d, e, f)
    if (fast !== undefined) return fast
  }
  // oxlint-disable-next-line prefer-rest-params
  const holes = _collectHoles(arguments.length - 1, a, b, c, d, e, f, rest)
  return asyncPart(_ssrConcat(statics, holes, 0, statics[0] ?? ''))
}

/**
 * Fused keyed-`<For>` fast path — emitted by the compiler (ssrTemplate mode)
 * for `<For each by>{(item) => <eligible-el>}</For>` CHILDREN of an `_ssr`
 * template, so the parent skeleton no longer bails to the h() walk AND each
 * row skips the per-item `renderNode` dispatch + `RawHtml` unwrap.
 *
 * BYTE-IDENTICAL to the h() path's `renderNode(h(For, { each, by }, cb))` →
 * `renderForItems` route: same `<!--pyreon-for-->` / `<!--/pyreon-for-->`
 * brackets, same key list on the closing marker (`safeKeyForMarker`), same
 * item bytes (the compiler builds `item` from the SAME serializer that
 * guarantees `_ssr(...)` ≡ `renderNode(<el>)`; `holeToString` unwraps the
 * `RawHtml` exactly as `renderNode` would). `each` may be an accessor (the
 * compiled `<For each={rows}>` shape) — resolved like the For branch; a
 * non-array iterable is spread. An async item promotes the whole call with
 * the SAME resume-at-next-index continuation as `renderForItems`.
 *
 * Returns a `RawHtml` (or a Promise of one) — it composes as one
 * pre-stringified hole of the surrounding `_ssr` template.
 */
export function _ssrForKeyed(
  each: unknown,
  by: (item: unknown) => unknown,
  item: (item: unknown) => unknown,
): RawHtml | Promise<RawHtml> {
  if (insideFrameOwner()) return atReader(() => _ssrForKeyed(each, by, item))
  try {
    const items = typeof each === 'function' ? callInRender(each as () => unknown) : each
    const arr = Array.isArray(items) ? (items as unknown[]) : [...(items as Iterable<unknown>)]
    const r = _ssrForKeyedFrom(arr, by, item, 0, '<!--pyreon-for-->')

    return typeof r === 'string' ? new RawHtml(r) : asyncPart(r.then((s) => new RawHtml(s)))
  } catch (err) {
    return new FailedHole(err) as unknown as RawHtml
  }
}

function _ssrForKeyedFrom(
  items: readonly unknown[],
  by: (item: unknown) => unknown,
  item: (item: unknown) => unknown,
  start: number,
  acc: string,
  keys: string | null = null,
): string | Promise<string> {
  // The compiler fuses ONLY a single eligible DOM element per row, so every row
  // is a leading bare row in `renderForItems`' terms: no per-row marker, keys
  // on the closing marker — byte-identical to the h() path.
  for (let i = start; i < items.length; i++) {
    const x = items[i]
    const k = safeKeyForMarker(by(x))
    keys = keys === null ? k : `${keys} ${k}`
    const r = callInRender(item, x)
    if (typeof r === 'string') {
      acc += r
    } else if (r instanceof RawHtml) {
      acc += r.value
    } else {
      // Async row (an async subtree inside the item template) — promote and
      // resume after it, mirroring `renderForItems`' continuation shape.
      const next = i + 1
      const soFar = acc
      const ks = keys

      return (r as Promise<unknown>).then((s) =>
        _ssrForKeyedFrom(items, by, item, next, soFar + holeToString(s), ks),
      )
    }
  }

  return acc + forCloseMarker(keys)
}

/** Shared lean concat: `+=` over pre-stringified holes (string / RawHtml /
 * Promise), maybe-async. Returns the plain string; callers brand as needed. */
function _ssrConcat(
  statics: readonly string[],
  holes: readonly unknown[],
  start: number,
  acc: string,
  behindAsync = 0,
): string | Promise<string> {
  for (let i = start; i < holes.length; i++) {
    const h = holes[i]
    if (typeof h === 'string') {
      acc += h + (statics[i + 1] ?? '')
    } else if (h instanceof RawHtml) {
      acc += h.value + (statics[i + 1] ?? '')
    } else {
      // Async hole (a Promise from `_esc(asyncVNode)`, or from a nested async
      // fast path). Promote + resume the concat after it.
      const next = i + 1
      const soFar = acc
      const between = statics[next] ?? ''
      const before = enteredBefore(statics, holes, i, start, behindAsync)

      return (h as Promise<unknown>).then((r) =>
        _ssrConcat(
          statics,
          holes,
          next,
          soFar + behind(holeToString(r), before) + between,
          enteredBehind(r, before),
        ),
      )
    }
  }

  return acc
}

/**
 * Concatenate a `.map(item => _ssr(…))` array (each item a `RawHtml`) with NO
 * separators or per-item markers — byte-identical to `renderChildList` over the
 * equivalent VNode array. The `<!--$-->…<!--/$-->` markers the wrapped `.map`
 * needs are baked into the surrounding statics by the compiler. Lean: inline
 * the dominant `RawHtml` item; promote on a `Promise` item (async subtree).
 */
export function _ssrChildren(items: readonly unknown[]): RawHtml | Promise<RawHtml> {
  return asyncPart(_ssrChildrenFrom(items, 0, ''))
}

/**
 * `_ssrChildren` for rows with a key: `items.map((item) => <li key={item.id}>…</li>)`. The
 * keys go into the HTML as those of a `<For>` do (see `_ssrRows`). `list` is whatever has a
 * `map`, and both functions get what `map` gives.
 */
export function _ssrMapKeyed<T>(
  list: { map: (row: (item: T, index: number, all: readonly T[]) => unknown) => readonly unknown[] },
  by: (item: T, index: number, all: readonly T[]) => unknown,
  item: (item: T, index: number, all: readonly T[]) => unknown,
): RawHtml | Promise<RawHtml> {
  const keys: unknown[] = []
  const rows = list.map((x, index, all) => {
    keys.push(by(x, index, all))

    return item(x, index, all)
  })
  if (rows.length === 0 || rows.length !== keys.length || !keys.every(isRowKey)) return _ssrChildren(rows)
  // The rows are rendered: join them, unless one is still on its way.
  let html = '<!--pyreon-for-->'
  let texts = ''
  for (let at = 0; at < rows.length; at++) {
    const row = rows[at]
    if (typeof row !== 'string' && !(row instanceof RawHtml)) {
      let next = 0

      return _ssrForKeyed(rows, () => keys[next++], itself)
    }
    html += typeof row === 'string' ? row : row.value
    texts += at === 0 ? safeKeyForMarker(keys[at]) : ` ${safeKeyForMarker(keys[at])}`
  }

  return new RawHtml(html + forCloseMarker(texts))
}

/**
 * Render ONE compiler-emitted child node — a COMPONENT element inside an
 * otherwise-templatable subtree — as an `_ssr(...)` hole.
 *
 * A component's output is only knowable at runtime, so the compiler cannot bake
 * it into the statics. Before this existed, a component child was a BAIL:
 * `<main class="m"><Widget /></main>` emitted ZERO `_ssr` and the whole wrapper
 * fell to the h() path — which is every layout wrapper in a real app.
 *
 * This is deliberately a one-line delegation to `renderNode` and MUST stay one.
 * The bytes have to match the h() path exactly or hydration breaks, and
 * `renderNode`/`renderComponent` already own the two subtleties a
 * reimplementation would get wrong:
 *
 *   - a SYNC component inlines with NO markers, while an ASYNC one is bracketed
 *     by `<!--$pas-->`/`<!--$pae-->` so the client can locate the still-pending
 *     range and attach reactivity;
 *   - the context stack is snapshotted and trimmed around the component so a
 *     `provide()` frame cannot leak into later siblings.
 *
 * Delegating means byte-identity holds BY CONSTRUCTION rather than by
 * re-derivation — the compiler picks a different route to the same function.
 *
 * WHEN this runs is not this function's business: it is only ever called from
 * inside an `_ssrDeferred` thunk, which is what places it at the h() path's
 * render time. Calling it eagerly is the bug documented on `DeferredHtml`.
 */
export function _ssrNode(node: VNodeChild, ns?: string): HoleHtml | StreamHole {
  const at = ns === undefined ? undefined : nsAfterPath(ns)
  // One text goes out in one piece (`oneText`).
  if (_streamHoles === undefined || at === NS_TEXT) return renderHole(node, ns)
  const hole = new StreamHole(node, at)
  _streamHoles.push(hole)

  return hole
}

/**
 * Defer a component-bearing `_ssr(...)` call to its render position.
 *
 * The compiler wraps the ENTIRE call — not the individual component hole —
 * because the enclosing `_ssr(...)` is evaluated in the same eager position as
 * its arguments, so deferring only the hole would fix nothing. See
 * `DeferredHtml` for the failure this exists to prevent.
 */
export function _ssrDeferred(fn: () => RawHtml | Promise<RawHtml>): DeferredHtml {
  return new DeferredHtml(fn)
}

function _ssrChildrenFrom(
  items: readonly unknown[],
  start: number,
  acc: string,
): RawHtml | Promise<RawHtml> {
  for (let i = start; i < items.length; i++) {
    const it = items[i]
    if (it instanceof RawHtml) {
      acc += it.value
    } else if (typeof it === 'string') {
      acc += it
    } else {
      const next = i + 1
      const soFar = acc
      return (it as Promise<unknown>).then((r) =>
        _ssrChildrenFrom(items, next, soFar + holeToString(r)),
      )
    }
  }

  return new RawHtml(acc)
}

// The URL-attribute injection guard is single-sourced in `@pyreon/core/url-guard`
// (`safeAttrText`) and shared with runtime-dom's client sinks. Deliberate: the
// placeholder-stripping bug (`data:image/*` allowed on the client but stripped
// from SSG HTML) came from the two renderers carrying copies that drifted.

function renderPropSkipped(key: string): boolean {
  // `innerHTML` / `dangerouslySetInnerHTML` are NOT attributes — they become
  // inner content in `streamElementNode`. Without this skip they'd serialize as
  // literal attributes, costing bytes and forcing a hydration fix-up.
  if (key === 'key' || key === 'ref') return true
  // An element's content is `vnode.children`. A `children` left in the props, as in
  // `h('button', props, props.children)`, is not an attribute: the client skips it too.
  if (key === 'children') return true
  if (key === 'innerHTML' || key === 'dangerouslySetInnerHTML') return true
  // Content too, emitted by `contentFromProps` (see there).
  if (key === 'textContent' || key === 'innerText') return true
  // Not a prop on either renderer (see there).
  if (isElementReplacingProp(key)) return true
  // `on*` event props — charCode probe (no regex machinery per prop).
  //
  // BOTH cases, deliberately. The camelCase form is the one Pyreon documents,
  // but the skip used to require an uppercase third character, so the LOWERCASE
  // spelling — which is the real HTML event-handler content attribute — fell
  // through and was serialized verbatim:
  //
  //   h('div', { onclick: 'alert(1)' })          -> <div onclick="alert(1)">
  //   h('img', { src: 'x', onerror: 'alert(1)' }) -> <img src="x" onerror="alert(1)">
  //
  // i.e. a live inline handler in the server-rendered HTML, which the browser
  // runs before any framework code. The reachable vector is a spread of a
  // user-keyed object, which is verbatim the threat model `UNSAFE_ATTR_NAME_RE`
  // below already documents — and that regex cannot see it, because `onclick`
  // contains no breakout character.
  //
  // This skip also runs BEFORE the `typeof value === 'function'` resolution
  // further down, which is the second half: a lowercase `on*` holding a
  // FUNCTION was CALLED during render, so a typo'd `onclick={handleDelete}`
  // executed `handleDelete` on the server.
  //
  // Dropping an unknown `on*` matches React, which refuses to render a
  // lowercase handler prop for the same reason.
  //
  // The probe itself now lives in `@pyreon/core`'s `isEventHandlerAttr` — the
  // ONE predicate the client sinks (`setStaticProp`, `applyAttrProp`) and the
  // compiled SSR sink (`_ssrAttrGen`) call too. Open-coded here, it guarded a
  // single cell of the renderer x namespace x vocabulary matrix while the other
  // three wrote the attribute verbatim.
  return isEventHandlerAttr(key)
}

function renderPropValue(tag: string, key: string, value: unknown): string | null {
  // The word `true` / `false` on `aria-*`, `draggable`, `spellcheck`, … and the
  // attribute's presence on every other: core's `booleanAttr`, as on the client.
  if (typeof value === 'boolean') {
    const text = booleanAttr(key, value)
    const name = text === null ? null : toAttrName(tag, key) // pre-escaped by the memo

    return name === null || text === '' ? name : `${name}="${text}"`
  }
  if (value === null || value === undefined) return null

  if (key === 'class' || key === 'className') {
    const cls = cx(value as ClassValue)
    // Emit `class=""` for an EMPTY-STRING resolution (nullish was already
    // omitted above): the CLIENT materializes class="" for the same value
    // (applyClassProp's presence contract — [class] selectors distinguish
    // attribute presence), so omitting it server-side was a real SSR/CSR
    // parity divergence AND forced hydration-adoption's initial class effect
    // to pay a setAttribute per row purely to materialize the attribute.
    return `class="${escapeHtml(cls)}"`
  }

  if (key === 'style') {
    const style = normalizeStyle(value)
    return style ? `style="${escapeHtml(style)}"` : null
  }

  const text = safeAttrText(tag, key, value)
  if (text === null) return null
  const name = toAttrName(tag, key)

  return name === null ? null : `${name}="${escapeHtml(text)}"`
}

/**
 * One content attribute, two props: `value` and `defaultValue` on an input
 * both serialize to `value=""` (likewise `checked`/`defaultChecked` →
 * `checked`, `muted`/`defaultMuted` → `muted`). Emitting both produced
 * `value="cur" value="def"`, and the HTML parser keeps the FIRST, so props
 * written `defaultValue`-then-`value` showed the default instead of the value.
 * The live prop wins whenever it is set (non-nullish), as on the client — where
 * the property assignment makes the control dirty, so the default is never
 * what the user sees. Returns `true` when `key` is the shadowed default.
 */
function isShadowedDefault(tag: string, key: string, props: Record<string, unknown>): boolean {
  let live: string
  if (key === 'defaultValue' && tag === 'input') live = 'value'
  else if (key === 'defaultChecked' && tag === 'input') live = 'checked'
  else if (key === 'defaultMuted' && (tag === 'video' || tag === 'audio')) live = 'muted'
  else return false
  let v = props[live]
  if (typeof v === 'function') v = callInRender(v as () => unknown)

  return v != null
}

function renderProp(tag: string, key: string, value: unknown): string | null {
  if (renderPropSkipped(key)) return null

  // `<select value>` is NOT serialized (PZ-09): <select> has no `value` CONTENT
  // attribute, so it would be dead bytes and a false signal to snapshot tests.
  // The selection intent is carried by marking `<option selected>` instead.
  if (key === 'value' && tag === 'select') return null

  // `<textarea value>` is the same class as `<select value>` above, and was
  // missed when that landed. <textarea> has NO `value` CONTENT attribute
  // either — the value IS the element's text content — so serializing it
  // emitted dead bytes AND an EMPTY textarea. Any server-rendered prefilled
  // textarea (a bio, a comment draft, a description) came back blank, filled
  // in only after hydration, and stayed blank with JS off. The value is
  // emitted as the text content instead; see `contentFromProps`.
  if (key === 'value' && tag === 'textarea') return null

  // Props the client sets as a PROPERTY that maps onto a different content
  // attribute, or onto none. The camelCase-to-kebab fallback below used to turn
  // them into attributes no browser reads (`default-value="x"`), so the server
  // HTML disagreed with what the client mount produces for the same props.
  //   - `defaultValue` / `defaultChecked` on an input ARE the `value` /
  //     `checked` content attributes; on a textarea `defaultValue` is the text
  //     content (see `contentFromProps`).
  //   - `defaultMuted` on a media element is the `muted` content attribute.
  //   - The rest exist only as properties, so there is nothing to serialize.
  if (key === 'defaultValue' && tag === 'input') {
    const text = typeof value === 'function' ? callInRender(value as () => unknown) : value

    return typeof text === 'boolean' ? null : renderProp(tag, 'value', text)
  }
  if (key === 'defaultChecked' && tag === 'input') return renderProp(tag, 'checked', value)
  if (key === 'defaultValue' && tag === 'textarea') return null
  if (key === 'defaultMuted' && (tag === 'video' || tag === 'audio')) return renderProp(tag, 'muted', value)
  if (PROPERTY_ONLY_PROPS.has(key)) return null

  if (typeof value === 'function') {
    return renderProp(tag, key, callInRender(value as () => unknown))
  }

  return renderPropValue(tag, key, value)
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const VOID_ELEMENTS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
])

const UPPERCASE_RE = /[A-Z]/
// Memoised per distinct tag. This runs once per rendered ELEMENT, and for the
// dominant case (a lowercase NON-void tag like `div`) the Set probe misses and
// the `/[A-Z]/` regex then runs and always fails — pure waste repeated for every
// element. A profile put `isVoidElement` + its regex at 7.1% of SSR self-time.
//
// Tag names are code-shaped: a real page uses a few dozen distinct ones across
// thousands of elements, so one Map probe replaces [Set.has + regex + possible
// toLowerCase + second Set.has]. Measured on a realistic tag mix: 49.56ns ->
// 32.40ns per call (1.53x). Bounded at 1,000 entries (leak-class C discipline)
// — beyond that, pathological dynamic tag names fall through to the uncached
// path rather than growing without limit.
const _voidCache = new Map<string, boolean>()

function isVoidElement(tag: string): boolean {
  const hit = _voidCache.get(tag)
  if (hit !== undefined) return hit
  // Mixed-case tags (h() callers) still resolve via the toLowerCase fallback;
  // the direct probe covers lowercase JSX with zero allocation.
  const r = VOID_ELEMENTS.has(tag) || (UPPERCASE_RE.test(tag) && VOID_ELEMENTS.has(tag.toLowerCase()))
  if (_voidCache.size < 1000) _voidCache.set(tag, r)

  return r
}

/**
 * SVG's attributes with a dash, which JSX also takes in camelCase
 * (`strokeWidth`), by that spelling. A closed list: SVG 2, and the names of
 * SVG 1.1 that it dropped.
 */
const SVG_DASHED_ATTRS: ReadonlyMap<string, string> = new Map(
  [
    'alignment-baseline', 'baseline-shift', 'clip-path', 'clip-rule', 'color-interpolation',
    'color-interpolation-filters', 'color-profile', 'color-rendering', 'dominant-baseline',
    'enable-background', 'fill-opacity', 'fill-rule', 'flood-color', 'flood-opacity', 'font-family',
    'font-size', 'font-size-adjust', 'font-stretch', 'font-style', 'font-variant', 'font-weight',
    'glyph-orientation-horizontal', 'glyph-orientation-vertical', 'image-rendering', 'letter-spacing',
    'lighting-color', 'marker-end', 'marker-mid', 'marker-start', 'mask-type', 'paint-order',
    'pointer-events', 'shape-rendering', 'stop-color', 'stop-opacity', 'stroke-dasharray',
    'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-opacity',
    'stroke-width', 'text-anchor', 'text-decoration', 'text-overflow', 'text-rendering',
    'transform-origin', 'unicode-bidi', 'vector-effect', 'word-spacing', 'writing-mode',
  ].map((name) => [name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()), name]),
)

/**
 * JSX prop → attribute name, as the client writes it: in lower case, which is
 * what `setAttribute` and the HTML parser make of any name (`srcSet` is `srcset`,
 * `acceptTypes` on a custom element is `accepttypes`). The other names are those
 * of the standards: SVG's camelCase ones (`viewBox`) and core's `renamedAttr`,
 * both shared with the client.
 */
function attrNameOf(key: string): string {
  if (key === 'className') return 'class'
  if (SVG_CASED_ATTRS.has(key)) return key

  return renamedAttr(key) ?? lowerAttrName(key)
}

// Resolved-name memo: prop keys are code-shaped (a few dozen distinct keys
// across millions of calls), so the lookups and the lowercasing are paid once per key
// per process. The cached value is ALSO pre-escaped, so callers skip their
// per-call escapeHtml on the name. Bounded at 1,000 entries (leak-class C).
// A resolved attribute NAME must not contain any character that can terminate the
// name token and break out into a new attribute (a live event handler): whitespace,
// '/', '>', '=', quotes, '<', or control chars. `escapeHtml` neutralizes < > & " '
// in attribute VALUES, but leaves space and '=' intact — and a name is never quoted —
// so an UNVALIDATED name from a spread of a user-keyed object (`<el {...userKeys}>`)
// is an SSR XSS sink: `{['x onmouseover=alert(1)']: '1'}` → `<el x onmouseover=alert(1)="1">`.
// The client `setAttribute()` throws on such names; the SSR string path has no parser
// to reject them until the browser parses the served HTML, so validate here. React and
// Preact drop invalid attribute names for exactly this reason.
// A control char in an attribute name is a parser-significant breakout vector, so
// matching control chars IS the point here.
// oxlint-disable-next-line no-control-regex
// Single-sourced in `@pyreon/core` — `@pyreon/head` serializes attributes too
// and had no name check at all, which is the drift this move closes.

const warnIfUnsafeAttrName: (key: string) => void =
  process.env.NODE_ENV === 'production'
    ? () => {}
    : (key: string): void => {
        // oxlint-disable-next-line no-console
        console.warn(
          `[Pyreon SSR] Attribute name "${key}" contains characters that could break HTML ` +
            `structure and was DROPPED. Names must not contain whitespace, '=', '/', '>', '<', or ` +
            `quotes. If user-supplied data drives an attribute name (e.g. a spread of a user-keyed ` +
            `object), validate the keys against an allowlist before passing to h().`,
        )
      }

// Returns the pre-escaped attribute name, or `null` when the resolved name is
// invalid (breakout chars / empty) — callers DROP a null-named attribute.
const _attrNameCache = new Map<string, string | null>()

function toAttrName(tag: string, key: string): string | null {
  const cached = _attrNameCache.get(key)
  if (cached !== undefined) return cached
  // Not in the memo, because it depends on the tag: on a custom element
  // `strokeWidth` is a name like any other.
  const dashed = SVG_DASHED_ATTRS.get(key)
  if (dashed !== undefined) return tag.includes('-') ? lowerAttrName(key) : dashed
  const resolved = attrNameOf(key)
  let result: string | null
  if (resolved.length === 0 || UNSAFE_ATTR_NAME_RE.test(resolved)) {
    warnIfUnsafeAttrName(key)
    result = null
  } else {
    result = escapeHtml(resolved)
  }
  if (_attrNameCache.size < 1000) _attrNameCache.set(key, result)

  return result
}

function isStyleObject(value: unknown): value is Record<string, unknown> {
  if (!value) return false
  return typeof value === 'object'
}

function normalizeStyle(value: unknown): string {
  if (typeof value === 'string') return value
  if (isStyleObject(value)) {
    const proto = Object.getPrototypeOf(value)
    if (proto === Object.prototype || proto === null) {
      return Object.entries(value)
        // Not set, as in the browser. Written out, `null` is a value for a custom property (no fallback of
        // `var()` applies) and a name for `font-family`, `animation-name` and others.
        .filter(([, v]) => v != null && v !== '' && typeof v !== 'boolean')
        // Custom properties (`--x`) are case-sensitive and MUST pass through
        // verbatim — kebab-casing corrupts the name. Mirrors the client
        // `applyStyleProp` guard; without it SSR and the client disagree on any
        // `--Custom`-cased property (as emitted by the CPSE extraction path).
        .map(([k, v]) => `${k.startsWith('--') ? k : toKebabCase(k)}: ${normalizeStyleValue(k, v)}`)
        .join('; ')
    }
  }

  return ''
}

/**
 * Encode a For-list key so it's safe to inline inside an HTML comment
 * marker `<!--k:KEY-->`. If a user-supplied key contains `-->` the naive
 * form breaks out of the comment and may inject markup. Per-byte URL
 * encoding with an extra `-` substitution makes `-->` impossible in the
 * output: `%2D%2D>` no longer terminates the comment. Only single dashes inside
 * a plain key (a UUID) stay as they are. Hydration reads the
 * keys and decodes them (`placesOf` in runtime-dom), and a space, which
 * separates them on the closing marker, is never in one.
 */
// Keys made only of [\w.:], with single dashes between them (a UUID), can never form `--`,
// also not with the end of the comment, so they are comment-safe verbatim, and `%` is excluded so decodeURIComponent round-trips
// them. Number.prototype.toString likewise never emits consecutive dashes. Both
// fast paths skip the encodeURIComponent + replace pair, ~7% of non-GC SSR time
// on list-heavy pages (numeric ids dominate <For> keys).
const SIMPLE_KEY_RE = /^[\w.:]+(?:-[\w.:]+)*$/

function safeKeyForMarker(key: unknown): string {
  if (typeof key === 'number') return String(key)
  const s = String(key)
  if (SIMPLE_KEY_RE.test(s)) return s

  // Half of a surrogate pair cannot be encoded (it throws). Such a key is not found again, and its row is built anew.
  return encodeURIComponent(s.replace(/\p{Cs}/gu, '\uFFFD')).replace(/-/g, '%2D')
}

/**
 * Inverse of `safeKeyForMarker` — decode a marker-safe key back to the
 * original string. The per-item `<!--k:KEY-->` markers ARE read at hydration:
 * `<For>` adoption matches each server row to the client's key before reusing
 * its DOM (`@pyreon/runtime-dom` hydrate). That path compares the raw encoded
 * form in place and decodes only a key containing an escape, so it does not
 * call this; it is exported for devtools and other consumers that need the
 * original key back.
 */
export function decodeKeyFromMarker(encoded: string): string {
  return decodeURIComponent(encoded.replace(/%2D/gi, '-'))
}

// Detect tag names that would break out of `<TAG>` / `</TAG>` and inject HTML:
// if user data ever feeds `h(userTag, ...)`, `userTag = 'div><script>…<div'`
// yields executable markup. The framework doesn't escape tag names (React/Vue/
// Solid match — it's the caller's responsibility), but a dev warning catches the
// mistake before prod. The safe pattern covers HTML + custom element names.
const SAFE_TAG_RE = /^[a-zA-Z][a-zA-Z0-9-]*$/

// Selected ONCE at module init rather than gated per call.
//
// `process.env.NODE_ENV` is NOT a constant in Node — it is a getter over the
// real environ, measured at 767ns/read vs 25.6ns for a resolved value. This
// runs once per ELEMENT, so on an unbundled consumer (a Node SSR server
// importing `lib/` directly, where no bundler define folds anything) that read
// alone measured 36.7% of SSR self-time — ~2.97ms of a list-1000 render spent
// asking the OS for an environment variable.
//
// The ternary condition is still the BARE INLINE expression, so a bundler
// define folds it to `true`, the ternary collapses to the no-op, and the
// string-bearing branch becomes unreachable and tree-shakes — which a
// `const _IS_PROD` alias does NOT achieve (Bun.build keeps the string; locked
// by `dev-gate-treeshake.test.ts`). Both consumers win: bundled builds ship no
// warning text, unbundled Node pays the env read once instead of per element.
const warnIfUnsafeTag: (tag: string | symbol) => void =
  process.env.NODE_ENV === 'production'
    ? () => {}
    : (tag: string | symbol): void => {
        // It cannot be written, and the error of the runtime would name neither the element nor the cause.
        if (typeof tag === 'symbol') {
          throw new Error(_fromOtherCopy(tag) ?? `[Pyreon] An element has the type ${String(tag)}, which nothing renders. Pass the name of a tag, or a component.`)
        }
        if (SAFE_TAG_RE.test(tag)) return
        // oxlint-disable-next-line no-console
        console.warn(
          `[Pyreon SSR] Tag name "${tag}" contains characters that could break HTML structure. ` +
            `Tag names must match /^[a-zA-Z][a-zA-Z0-9-]*$/. ` +
            `If user-supplied data drives a tag name, validate it against an allowlist before passing to h().`,
        )
      }

// Fast test — most strings in SSR have no special chars (tag names, class names, etc.)
const NEEDS_ESCAPE_RE = /[&<>"']/

/**
 * The text content a `<textarea value>` must serialize to, or null when the
 * element carries no value prop and its children stand as written.
 *
 * Value WINS over children, which is not an arbitrary choice: it is what the
 * client already does. `applyProps` sets the `.value` PROPERTY, and a property
 * set after children mount overrides the text content — verified, not assumed
 * (`<textarea value="prop">child</textarea>` yields `.value === "prop"` on the
 * client). SSR emitting the children instead would be a hydration mismatch.
 */
// ─── Raw-text elements (`<script>` / `<style>`) ───────────────────────────────
//
// The HTML parser reads the content of these two elements as RAW TEXT: no
// character reference is ever decoded inside them, so the `escapeHtml` every
// other text child gets would land as LITERAL characters — `.b > i` became
// `.b &gt; i` (an invalid selector, rule dropped) and `a && b` became
// `a &amp;&amp; b` (a SyntaxError at script-eval). The only thing that CAN
// break out of raw text is the element's own end tag (plus, for script, the
// `<!--`/`<script` double-escape state), so that is the only thing escaped —
// the same minimal escape React's Fizz renderer applies (`escapeStyleTextContent`
// / `escapeEntireInlineScriptContent`). `\u0073` is chosen over a backslash
// because it is valid inside a JS identifier, string AND regex, so the escaped
// source still parses to the same program.
//
// Content is collected from string/number/accessor children only; a VNode
// child (or anything else) keeps the ordinary path, which is what the h()
// client mount does for it too. The compiled `_ssr` fast path bails on these
// tags in both backends (`RAW_TEXT_ELEMENTS`), so the runtime is the single
// producer of their bytes.
/**
 * Collect a raw-text element's children as text. Every TOP-LEVEL accessor
 * child is invoked exactly once ("function values are called once at render
 * time — SSR is one-shot"): `resolved` holds the values, so when a child turns
 * out not to be text-shaped the ordinary path renders `resolved`, never
 * re-invoking the accessor.
 */
function rawTextChildren(children: readonly VNodeChild[]): {
  ok: boolean
  text: string
  resolved: VNodeChild[]
} {
  let out = ''
  const walk = (c: unknown): boolean => {
    if (c == null || typeof c === 'boolean') return true
    if (typeof c === 'string') {
      out += c
      return true
    }
    if (typeof c === 'number') {
      out += String(c)
      return true
    }
    if (typeof c === 'function') return walk(callInRender(c as () => unknown))
    if (Array.isArray(c)) {
      for (const x of c) if (!walk(x)) return false
      return true
    }

    return false
  }
  const resolved: VNodeChild[] = []
  let ok = true
  for (const c of children) {
    const v = typeof c === 'function' ? (callInRender(c as () => unknown) as VNodeChild) : c
    resolved.push(v)
    if (!walk(v)) ok = false
  }

  return { ok, text: out, resolved }
}

// Inside an HTML-namespace `<script>`, every `<` that could open the element's
// own end tag, re-enter it (`<script` starts the double-escaped state), or close
// an enclosing RAW-TEXT / RCDATA ancestor. That last group is real: a `<script>`
// VNode under `<noscript>` (raw text while scripting is on), `<textarea>`,
// `<title>`, `<iframe>`, `<noembed>`, `<noframes>` or `<xmp>` sits inside the
// ANCESTOR's raw text, which ends at the ancestor's end tag — so
// `</noscript><img onerror=…>` in the script's text closed the noscript and
// landed a live element. The escape rewrites the first letter of the name as a
// `\uXXXX` escape: identical meaning inside a JS string, template, regex body or
// JSON string, and a legal identifier escape in code position.
const SCRIPT_BREAKOUT_RE =
  /<(\/?)(script|style|title|textarea|noscript|noembed|noframes|iframe|xmp)/gi

// ─── Raw text is only raw in the HTML namespace ──────────────────────────────
//
// `<script>` and `<style>` are raw-text elements ONLY when the parser is in
// HTML content. Inside `<svg>` or `<math>` (foreign content) they are ordinary
// foreign elements: the tokenizer is back in the data state, so `<img …>` in
// their text is a TAG — and an HTML breakout tag at that, which pops out of the
// SVG and lands as a live `<img onerror>` — `<!--` opens a COMMENT that can
// swallow the rest of the SVG (and be closed by a later sink's `-->`), and
// character references ARE decoded:
//
//   h('svg', null, h('style', null, userCss))   // userCss = '<img src=x onerror=…>'
//   -> <svg><style><img src=x onerror=…></style></svg>   (img parsed, handler live)
//
// So the escape is chosen by the NAMESPACE the parser will be in:
//  - foreign content: `escapeHtml` for both — exact there, because the parser
//    decodes the entities back to the original text, and no `<` survives.
//  - HTML: the raw-text escape above, and `styleText`, which is CSS-equivalent
//    and inert in both namespaces, as a second line.
function escapeRawText(tag: string, text: string, ns: number): string {
  if (ns !== NS_HTML) return escapeHtml(text)
  if (tag === 'script') {
    return text.replace(SCRIPT_BREAKOUT_RE, (m, slash: string, name: string) =>
      slash === '' && name.toLowerCase() !== 'script' // only `<script` re-enters
        ? m
        : `<${slash}\\u${name.charCodeAt(0).toString(16).padStart(4, '0')}${name.slice(1)}`,
    )
  }

  return styleText(text)
}

/** How the parser reads what is rendered now (see `./namespace`). */
const _nsAls = new AsyncLocalStorage<number>()

function currentNs(): number {
  return _nsAls.getStore() ?? NS_HTML
}

/** Run `fn` under namespace `ns` (no frame when it is already current). */
function inNs<T>(ns: number, fn: () => T): T {
  return ns === currentNs() ? fn() : _nsAls.run(ns, fn)
}

/** The namespace after a compiled hole's baked path (`"s"`, `"sf"`, …). */
function nsAfterPath(path: string): number {
  let ns = currentNs()
  for (let i = 0; i < path.length; i++) ns = stepNs(path[i]!, ns)
  return ns
}

/**
 * Raw-text content for a `<script>`/`<style>` element: `{ html }` when every
 * child is text-shaped, `{ fallback }` (the ONCE-resolved children for the
 * ordinary path) when one is not, `null` when the tag is not raw-text.
 */
function rawTextContent(
  tag: string,
  children: readonly VNodeChild[],
): { html: string } | { fallback: readonly VNodeChild[] } | null {
  if (tag !== 'script' && tag !== 'style') return null
  const r = rawTextChildren(children)
  return r.ok
    ? { html: escapeRawText(tag, r.text, currentNs()) }
    : { fallback: r.resolved }
}

function contentFromProps(tag: string, props: Record<string, unknown> | null): string | null {
  if (props == null) return null
  // `value` wins over `defaultValue`, as on the client, where setting the
  // `value` property after the default overrides it.
  let v = tag === 'textarea' ? (props.value ?? props.defaultValue) : undefined
  // `textContent` / `innerText` are Node/HTMLElement PROPERTIES that replace the
  // element's content on the client (`key in el` in `setStaticProp`). They have
  // no content attribute: the camelCase-to-kebab fallback serialized a dead
  // `text-content="…"` and an EMPTY element, which the client then filled — a
  // server/client divergence for the same props (#4473's class). The text is
  // the element's content here too.
  if (v == null) v = props.textContent ?? props.innerText
  if (typeof v === 'function') v = callInRender(v as () => unknown)
  // A boolean `value` is its word, as the property makes it on the client. Any
  // other boolean is no text.
  if (v == null || (typeof v === 'boolean' && (tag !== 'textarea' || props.value == null))) return null

  return escapeHtml(String(v))
}

function escapeHtml(str: string): string {
  if (!NEEDS_ESCAPE_RE.test(str)) return str
  _count('runtime-server.escape')
  // Dirty path: manual charCode scan with lazy slicing. `.replace(/g, cb)` paid a
  // call + map lookup PER MATCH; the scan emits contiguous clean runs via slice
  // and appends the entity directly (escaping measured ~19% of non-GC SSR time).
  // Start at the first special character: `search` finds it natively, so the
  // JS loop skips the clean prefix (dirty strings measured ~1.3x faster). The
  // `test` above stays the clean-string gate — it is the cheapest check there.
  const first = str.search(NEEDS_ESCAPE_RE)
  let out = str.slice(0, first)
  let last = first
  for (let i = first; i < str.length; i++) {
    const c = str.charCodeAt(i)
    let entity: string | null = null
    if (c === 38) entity = '&amp;'
    else if (c === 60) entity = '&lt;'
    else if (c === 62) entity = '&gt;'
    else if (c === 34) entity = '&quot;'
    else if (c === 39) entity = '&#39;'
    if (entity !== null) {
      out += str.slice(last, i) + entity
      last = i + 1
    }
  }

  return out + str.slice(last)
}

/**
 * Merge vnode.children into props.children for component rendering, AND
 * convert compiler-emitted `_rp(() => expr)` reactive-prop wrappers into
 * getter properties via `makeReactiveProps`.
 *
 * mount.ts (CSR) does the same dance — without it, components reading
 * `props.x` get the raw `_rp` function instead of the resolved value.
 * Pre-fix, SSR (and hydrate.ts — same bug, fixed alongside) skipped the
 * `makeReactiveProps` step, so any `<Comp prop={signal()}>` shape rendered
 * the function source as the attribute value (e.g. `<a href="() => …">`).
 * Visible end-to-end through the fundamentals NavItem layout — see
 * `e2e/fundamentals/playground.spec.ts`.
 */
/**
 * The settle promise of a `lazy()` component whose chunk has not landed yet,
 * or `null`. Keys on the `__loading` / `__load` protocol rather than on
 * `lazy`'s identity so any lazy implementing it (compat layers included) is
 * awaited; a lazy that reports loading but offers no `__load` cannot be waited
 * for, so it keeps rendering as before (the Suspense fallback on the server).
 */
function pendingLazy(type: unknown): Promise<void> | null {
  // Only a component FUNCTION can be a lazy. Anything else reaching here — a
  // string tag, a Fragment/For symbol, or the compiled `_ssr` path's RawHtml /
  // DeferredHtml (which carries no `type` at all) — is not one, and must not be
  // probed: reading `__load` off `undefined` crashed every page whose
  // `<Suspense>` held a templated element child.
  if (typeof type !== 'function') return null
  const lazyType = type as Partial<LazyComponent>
  if (typeof lazyType.__load !== 'function' || typeof lazyType.__loading !== 'function') return null

  return lazyType.__loading() ? lazyType.__load() : null
}

/** A `<Suspense>`'s direct child, resolved the way `Suspense` itself does, if it is a loading lazy. */
function suspenseChildPending(props: Record<string, unknown>): Promise<void> | null {
  const ch = props.children
  const child = typeof ch === 'function' ? callInRender(ch as () => unknown) : ch
  if (child == null || typeof child !== 'object' || Array.isArray(child)) return null

  return pendingLazy((child as Partial<VNode>).type)
}

function mergeChildrenIntoProps(vnode: VNode): Record<string, unknown> {
  const raw =
    vnode.children.length > 0 && (vnode.props as Record<string, unknown>).children === undefined
      ? {
          ...vnode.props,
          children: vnode.children.length === 1 ? vnode.children[0] : vnode.children,
        }
      : (vnode.props as Record<string, unknown>)

  return makeReactiveProps(raw)
}
