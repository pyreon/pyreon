/**
 * SSR Hydration — "walk-and-claim" strategy.
 *
 * The server renders plain HTML (no special markers needed). On the client,
 * hydrateRoot walks the VNode tree in parallel with the live DOM tree and:
 *
 *  - Static elements   → matched by tag position, props attached (events + reactive effects)
 *  - Static text       → existing text node reused
 *  - Reactive text     → existing text node found, reactive effect attached to .data
 *  - Reactive blocks   → comment marker inserted, mountReactive takes over
 *  - Components        → component fn called, output VNode matched against DOM subtree
 *  - For lists         → full remount (can't map keys to DOM without SSR markers)
 *  - Fragment          → transparent, children matched directly
 *  - Portal            → always remounts into target
 *
 * Falls back to mountChild() whenever DOM structure doesn't match the VNode.
 */

import type { ComponentFn, LazyComponent, LifecycleHooks, NativeItem, RefProp, VNode, VNodeChild } from '@pyreon/core'
import {
  ForSymbol,
  Fragment,
  reportError,
  SuspenseBoundaryContext,
  useContext,
} from '@pyreon/core'
import {
  _entered,
  dispatchToErrorBoundary,
  type ErrorBoundaryRender,
  propagateError,
  _hostVNode,
  _isNativeItem,
  _isVNodeLike,
  _setSuspenseHydrating,
  _runHooked,
  _takeHooks,
  PortalSymbol,
} from '@pyreon/core/internal'
import {
  type EffectScope,
  effectScope,
  getContextOwner,
  type RunCapture,
  type SubscriberHost,
  setContextOwner,
  setCurrentScope,
} from '@pyreon/reactivity'
import {
  _b,
  _captureRun,
  _captureOwners,
  _releaseRun,
  _replayReads,
  _sampleReads,
  _currentScope,
  _devOwner,
  _swapPendingOwner,
  _closeOwnerFrame,
  _leaveOwnerFrame,
  _of,
  _openOwnerFrame,
  _ownEnd,
} from '@pyreon/reactivity/internal'
import { setupDelegation } from './delegate'
import { heldBy } from './held'
import { suspenseAttachOf } from './suspense-boundary'
import { clearContent, contentEnd, isPortalStart } from './portal-targets'
import { installDevTools } from './devtools'
import { _at, _call, _enter, _inParent, _rootAt, warnPlaced } from './child-ns'
import {
  _bindWithAdoption,
  _popPathRoot,
  _pushPathRoot,
  _expected,
  compiledMismatchPath,
  compiledParentPath,
  warnHydrationMismatch,
} from './hydration-debug'
import {
  _devFirstElementIn,
  _devNameScope,
  _devEnterLate,
  _devRegisterScope,
  _devScopeIdOf,
  _devUnregisterScope,
  devSetupOwner,
  exitPendingOwner,
  bindPolymorphicText,
  componentProps,
  mountChild,
  mountOwned,
  runUnmountHooks,
} from './mount'
import type { LiveFragment } from './live-fragment'
import { domText, textChanged, textValue } from './text-value'
import { buildRowPlan, findMatchingClose, replayRowPlan, tplAdoptVerify } from './hydration-plan'
import { releaseRef } from './teardown'
import type { RowPlan } from './hydration-plan'
import { _abandon, _detachAsUnit, _setPendingForAdoption, detachNode, mountKeyedList, mountReactive, rowEnd } from './nodes'
import { _hideRegions, _settleRegions } from './regions'
import { _park, _setParkHooks, _takeParked } from './parked-text'
import {
  _holdTplDeferral,
  _setHydrationActive,
  _setSlotHydrator,
  _takeParkedRange,
  _setTplAdoptTarget,
  _setTplAdoptVerifier,
  _setTplHoleHydrator,
  _tplAdoptDidConsume,
} from './template'
import type { DeferredNativeItem } from './template'
import { _take } from './late'
import { _markAdoptedHtmlEl, _noteServerStyles, applyProps, applySelectValueProp } from './props'

type Cleanup = () => void

const noop: Cleanup = () => {
  /* noop */
}

// ─── DOM cursor helpers ───────────────────────────────────────────────────────

/**
 * Async-component sentinel markers, emitted by `@pyreon/runtime-server`
 * around the awaited output of an `async function Component()`. The
 * client hydrate uses them to locate the SSR DOM range corresponding to
 * the still-pending Promise so it can hydrate the resolved subtree
 * in-place once it settles. Naming chosen for SSR HTML brevity + low
 * collision risk with user content (`$p` = Pyreon, `as`/`ae` = async
 * start/end).
 */
const ASYNC_START_MARKER = '$pas'
const ASYNC_END_MARKER = '$pae'

/** The marker carries the number of the component it belongs to (`ownsAsyncRange`). */
const isAsyncStart = (data: string): boolean => data.startsWith(ASYNC_START_MARKER)

/** True if `node` is the `<!--$pas-->` async-start comment. */
function isAsyncStartMarker(node: ChildNode | null): boolean {
  return node !== null && node.nodeType === Node.COMMENT_NODE && isAsyncStart((node as Comment).data)
}

/** The start of the async range at the cursor, which may stand on whitespace in front of it. */
function asyncStartAt(cursor: ChildNode | null): Comment | null {
  const node = cursor === null || cursor.nodeType === 1 ? null : firstReal(cursor)

  return isAsyncStartMarker(node) && findMatchingAsyncEnd(node as Comment) !== null ? (node as Comment) : null
}

/** How many components were entered at an async start marker that is not theirs. */
const enteredAt = new WeakMap<Node, number>()

/** The nodes behind async ranges that no component owned (`hydrateInUnownedRange`). */
const behindUnowned = new WeakSet<Node>()

/**
 * Is the async range that starts at the cursor this component's? The first
 * component of a place is often not the async one: its output may start with
 * that one, or it rendered nothing in front of it. The server counted the
 * components it entered at the place and wrote the number into the marker
 * (`Place` in runtime-server; no number means none). The browser enters the
 * same ones, whatever they render (#5483).
 */
function ownsAsyncRange(start: Comment, type: ComponentFn): boolean {
  const entered = enteredAt.get(start) ?? 0
  const next = _entered(type, entered)
  // One that is not counted is not the async one either.
  if (next > entered && entered === Number(start.data.slice(ASYNC_START_MARKER.length))) return true
  enteredAt.set(start, next)

  return false
}

/**
 * Walk forward from a `<!--$pas-->` comment to its matching `<!--$pae-->`,
 * tracking nesting depth so an inner async component's markers don't
 * close the outer one. Returns the matching end comment, or `null` if
 * the SSR output is malformed (no matching close).
 */
function findMatchingAsyncEnd(start: Comment): Comment | null {
  let depth = 1
  let node: ChildNode | null = start.nextSibling
  while (node) {
    if (node.nodeType === Node.COMMENT_NODE) {
      const data = (node as Comment).data
      if (isAsyncStart(data)) depth++
      else if (data === ASYNC_END_MARKER) {
        depth--
        if (depth === 0) return node as Comment
      }
    }
    node = node.nextSibling
  }

  return null
}

/**
 * Skip whitespace-only text nodes and formatting comments — but STOP at
 * structural comment markers (`$pas` async-start, `$pae` async-end, and
 * the For-list `k:`-prefixed key markers from runtime-server). Those are
 * load-bearing signals the hydrate walker must see.
 */
function firstReal(initialNode: ChildNode | null): ChildNode | null {
  let node = initialNode
  while (node) {
    if (node.nodeType === Node.COMMENT_NODE) {
      const data = (node as Comment).data
      // Structural markers — return as-is so the caller can handle them.
      if (isAsyncStart(data) || data === ASYNC_END_MARKER) return node
      if (data.startsWith('k:')) return node
      if (data === 'pyreon-for' || data.startsWith('/pyreon-for')) return node
      if (data === '$' || data === '/$') return node
      // A live Portal's content: the element's own content ends here.
      if (isPortalStart(node)) return null
      node = node.nextSibling
      continue
    }
    if (node.nodeType === Node.TEXT_NODE && isWhitespaceOnly((node as Text).data)) {
      node = node.nextSibling
      continue
    }

    return node
  }

  return null
}

/** Check if a string is whitespace-only without allocating a trimmed copy. */
function isWhitespaceOnly(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    // space, tab, newline, carriage return, form feed
    if (c !== 32 && c !== 9 && c !== 10 && c !== 13 && c !== 12) return false
  }

  return true
}

/**
 * Whitespace-only text nodes a text VNODE has already claimed. A claimed node
 * is still in the DOM, directly behind the cursor, so without this a later
 * whitespace vnode would adopt it a second time. Weak: never pins a node, and
 * only whitespace nodes explicitly rendered by the client tree ever enter it.
 */
const claimedWhitespace = new WeakSet<Node>()

/**
 * The whitespace-only text node `firstReal` skipped immediately BEFORE the
 * cursor, or null.
 *
 * WHY THIS EXISTS (#3832). `firstReal`/`nextReal` skip whitespace-only text
 * unconditionally because the walk cannot know, at skip time, what the next
 * VNODE is — and server formatting whitespace and an explicitly rendered
 * `{' '}` are the SAME BYTES in the DOM, so the DOM alone can never decide.
 * The decision belongs to the vnode side: a text vnode that is itself
 * whitespace-only is exactly the consumer entitled to the node the cursor
 * walked past, so it looks BACK for it. Every other vnode keeps skipping.
 *
 * `cursor` is the walker's current position (null = end of the range, in which
 * case the range's end is `anchor`, or the parent's last child). Formatting
 * comments between the whitespace and the cursor are what `firstReal` skipped
 * too, so they are walked over; a STRUCTURAL marker ends the search — it
 * belongs to another construct.
 */
function skippedWhitespaceBefore(
  cursor: ChildNode | null,
  parent: Node,
  anchor: Node | null,
): Text | null {
  let p: ChildNode | null = cursor
    ? cursor.previousSibling
    : anchor
      ? anchor.previousSibling
      : (parent.lastChild as ChildNode | null)
  // Walk back over formatting comments AND empty text nodes (the latter are the
  // ones hydration itself inserts for `''` children — they hold no content, and
  // `isWhitespaceOnly('')` is vacuously true, so they must never be claimed).
  while (
    p !== null &&
    (p.nodeType === Node.COMMENT_NODE ||
      (p.nodeType === Node.TEXT_NODE && (p as Text).data.length === 0))
  ) {
    if (p.nodeType === Node.TEXT_NODE) {
      p = p.previousSibling
      continue
    }
    const d = (p as Comment).data
    if (
      isAsyncStart(d) ||
      d === ASYNC_END_MARKER ||
      d.startsWith('k:') ||
      d === 'pyreon-for' ||
      d.startsWith('/pyreon-for') ||
      d === '$' ||
      d === '/$'
    ) {
      return null
    }
    p = p.previousSibling
  }
  if (
    p !== null &&
    p.nodeType === Node.TEXT_NODE &&
    isWhitespaceOnly((p as Text).data) &&
    !claimedWhitespace.has(p)
  ) {
    return p as Text
  }

  return null
}

/** Advance past a node, skipping whitespace-only text and comments */
function nextReal(node: ChildNode): ChildNode | null {
  return firstReal(node.nextSibling)
}

// ─── Core recursive walker ────────────────────────────────────────────────────

/**
 * Hydrate a single VNodeChild against the DOM subtree starting at `domNode`.
 * Returns [cleanup, nextDomSibling].
 */
/**
 * Insert a comment marker before `ref`. Callers pass `domNode ?? anchor`: with
 * no cursor left the insertion point is the range's END (`anchor`), never the
 * end of the parent, which lies past the range (#4764).
 */
function insertMarker(parent: Node, ref: Node | null, text: string): Comment {
  const marker = document.createComment(text)
  parent.insertBefore(marker, ref)

  return marker
}

/**
 * The server node a static child's divergence left at the cursor (#4764). The
 * tag and text recoveries mount the client's node before it and offer it to the
 * next sibling, which often adopts it. A sibling whose server output OPENS WITH
 * A MARKER (an accessor's `<!--$-->`, a `<For>`'s `<!--pyreon-for-->`) cannot,
 * and without this it took the stale node as its own content: the For mounted
 * fresh over the rest of the parent, re-creating every later sibling. One slot,
 * compared by identity, emptied on every walk entry and exit (`setHydrating`).
 */
let refused: ChildNode | null = null

/**
 * When `domNode` is the node a divergence refused, skip to where this child's
 * server output starts, dropping the stale nodes before it: the marker comment
 * `key` (an accessor's `$`, a `<For>`'s `pyreon-for`), or, with `tag`, the
 * first element named `key`. The search never passes a comment or the range
 * end: the stale run is the previous child's server elements and text, and this
 * child's output follows it.
 *
 * It does not prove the target is THIS child's: a `$` after the stale run may
 * be a later accessor's when the server rendered this one without markers
 * (#4448), and the first `<b>` may be a later `<b>`'s. Either way the walk
 * that follows repairs what differs, as it does for any divergence.
 */
function skipRefused(
  domNode: ChildNode | null,
  anchor: Node | null,
  key: string,
  tag?: true,
): ChildNode | null {
  if (domNode === null || domNode !== refused) return domNode
  let n: ChildNode | null = domNode
  for (; n !== null && n !== anchor; n = n.nextSibling) {
    if (n.nodeType === 8) {
      if (tag || (n as Comment).data !== key) return domNode
      break
    }
    if (tag && n.nodeType === 1 && (n as Element).localName === key) break
  }
  if (n === null || n === anchor) return domNode
  while (domNode !== n) {
    const nx: ChildNode | null = domNode.nextSibling
    domNode.remove()
    domNode = nx as ChildNode
  }

  return n
}

/**
 * The hydration twin of runtime-server's `soleAccessorChild` — an element's
 * ONLY child, when it is a reactive accessor, is SSR-emitted WITHOUT
 * `<!--$-->…<!--/$-->` markers because the element's tag boundary already
 * delimits its extent. Decided from the STATIC vnode shape so both sides agree
 * by construction; see the runtime-server definition for the full rationale.
 */
function soleAccessorChild(children: VNodeChild[] | undefined): (() => VNodeChild) | null {
  return children !== undefined && children.length === 1 && typeof children[0] === 'function'
    ? (children[0] as () => VNodeChild)
    : null
}

/**
 * Evaluate a reactive accessor ONCE for the hydration walk and hand that same
 * evaluation to the binding that adopts it.
 *
 * The walk needs the initial value to choose a path (adopt text, adopt a
 * range, keyed list, mount). It used to sample with `runUntracked(child)` and
 * then let the binding call the accessor again — user code twice (a `.map`
 * mapped twice, a compat component body ran twice), three times on the
 * reactive-text path, which sampled again. Now the sample runs in a collect
 * frame (`_sampleReads`) inside the inner-effect / `onCleanup` windows an
 * effect run opens (`_captureRun`), and `acc`'s FIRST call — made by the
 * binding's own first, tracked run — returns that value, replays the recorded
 * reads into the binding's frame (the exact subscriptions a second call would
 * record) and re-homes the captured effects and cleanups there. Later calls
 * run the accessor. Every `adopt` below hands `acc` to exactly one binding, so the
 * captured work always lands somewhere.
 *
 * An accessor that read something only the browser knows (`_browserSignal`) differs
 * from the server's content without a mistake: what `adopt` finds is not reported then.
 */
function primeAccessor<T, R>(child: () => T, parent: Node, adopt: (acc: () => T, initial: T) => R): R {
  const before = _b.u
  const reads: SubscriberHost[] = []
  const run: RunCapture = { inner: null, cleanups: null }
  let initial: T
  try {
    initial = _call(_at(parent), () => _captureRun(() => _sampleReads(child, reads), run))
  } catch (err) {
    _releaseRun(run)
    throw err
  }
  let fresh = true
  const acc = (): T => {
    if (fresh) {
      fresh = false
      _replayReads(reads)
      _releaseRun(run)

      return initial
    }

    return child()
  }

  return expecting(before, () => adopt(acc, initial))
}

/** What differs in `adopt` is nobody's mistake when something only the browser knows was read since `before`. */
function expecting<R>(before: number, adopt: () => R): R {
  const outside = _expected.on
  if (_b.u !== before) _expected.on = true
  try {
    return adopt()
  } finally {
    _expected.on = outside
  }
}

/**
 * Hydrate an element's SOLE accessor child, whose extent is the element's
 * entire child list (no markers — see `soleAccessorChild`).
 *
 * Structurally this is the marker path with `[el.firstChild, el.lastChild]`
 * substituted for `[<!--$-->, <!--/$-->]`, so the two arms mirror
 * `hydrateReactiveChild`'s exactly: a single text child with a text-ish
 * initial ADOPTS in place (the dominant case, no remount), everything else —
 * empty, multi-node, or a VNode subtree — mounts the live binding at a marker
 * and drops the SSR content.
 */
function hydrateSoleAccessorChild(
  source: () => VNodeChild,
  el: Element,
  path: string,
): Cleanup {
  return primeAccessor(source, el, (child, initial) => {
    const stop = contentEnd(el)
    const first = el.firstChild === stop ? null : el.firstChild

    // Adopt: exactly one text child, text-ish initial. Deliberately NOT gated on
    // a value match — a genuine server/client divergence still adopts the SAME
    // node and the binding writes the client value on its first run, so recovery
    // is in place rather than a double mount (mirrors the marker path).
    if (
      (typeof initial === 'string' || typeof initial === 'number' || typeof initial === 'boolean') &&
      first !== null &&
      first.nodeType === Node.TEXT_NODE &&
      first.nextSibling === stop
    ) {
      const bound = first as Text
      const expected = textValue(initial)
      if (textChanged(expected, bound.data)) {
        warnHydrationMismatch('text', expected, bound.data, `${path} > reactive`)
      }
      // The BARE binder is correct here, and this is the one hydrate site where
      // it is. `bindOwnedText` exists because a node adopted into a live parent
      // must be removed by its own cleanup — but that is only true when nothing
      // ELSE removes it. This node is `el`'s SOLE child, and this cleanup is
      // reachable only as `hydrateElement`'s `childCleanup`, whose composed
      // disposer ends in `el.remove()`. The parent goes as a unit, exactly the
      // `_elementDepth > 0` case in `mountChild`'s dispatcher and the same call
      // `hydration-plan.ts` makes for a row descendant.
      //
      // TRIPWIRE: that invariant is `hydrateElement`'s `el.remove()`. If element
      // teardown ever stops removing its own node (a detach-and-reuse cache, say),
      // this must become `bindOwnedText` — and the general case below already is.
      return bindPolymorphicText(child, bound, el)
    }

    // General case — multi-node, or a VNode subtree. The element's own tag
    // boundary is the region, so ADOPT it exactly as the marked path adopts a
    // `<!--$-->` range: same core, same removal contract, with a synthesized close
    // standing in for the marker SSR elided. (This path used to mount fresh and
    // delete the server nodes, retaining 1/N — the container only. That is the
    // same discard `_tpl` adoption exists to stop, and it reached here because the
    // elision has TWO consumers and only the marked one had learned to adopt.)
    //
    // An empty/null initial does NOT imply a text binding — the accessor can yield
    // a VNode on a later flip — so `mountReactive` remains the only correct
    // boundary either way.
    if (first !== null) return adoptWholeList(child, initial, el, first, path)

    // SSR rendered nothing into the element — no region to adopt.
    return mountOverEmpty(child, el, stop, path)
  })
}

/** Adopt all of `parent`'s own content, `first` and on, for an accessor: with a close marker in place of the elided one. */
function adoptWholeList(child: () => VNodeChild, initial: VNodeChild, parent: Node, first: ChildNode, path: string): Cleanup {
  const end = document.createComment('pyreon')
  parent.insertBefore(end, contentEnd(parent))
  const cleanup = adoptReactiveRange(child, initial, parent, first, end, path)
  end.remove()

  return cleanup
}

/**
 * Mount an accessor where the server rendered NOTHING (an empty `<!--$-->`
 * range, or an empty element whose sole child it is) and report what the
 * client rendered there instead. Any content is a divergence: text (#4419) and
 * structural values alike (#4582: `{() => open() && <Panel/>}` with `open` false
 * on the server and true on the client).
 *
 * The rule reads the DOM the mount produced, not the value, so it needs no
 * per-shape knowledge: a component that renders `null`, an empty array, `''`,
 * a portal (which leaves only a comment here) or an async component (which
 * renders later) inserted no content and is not reported. The first element or
 * non-empty text node is reported, once per range.
 */
function mountOverEmpty(child: () => VNodeChild, parent: Node, anchor: Node | null, path: string): Cleanup {
  const before = anchor === null ? parent.lastChild : anchor.previousSibling
  // Nothing to adopt, so mount exactly what a cold mount builds: the accessor
  // dispatcher (`mountChild` → `mountAccessorChild`). It chose `mountReactive`
  // directly before, which pinned an EMPTY server list to the general path, so
  // a keyed list whose data arrived after hydration re-created every row on
  // every update (the dispatcher waits for a value it can classify — see
  // `isUndecidedChild`). Through `mountOwned`, so the dispatcher starts at
  // element depth 0: a textish value gets a real remover, and the structural
  // machinery it hands off to mounts every run through `mountOwned` itself.
  const cleanup = mountOwned(child, parent, anchor)
  for (let n = before === null ? parent.firstChild : before.nextSibling; n !== null && n !== anchor; n = n.nextSibling) {
    if (isPortalStart(n)) break
    if (n.nodeType === Node.ELEMENT_NODE) {
      warnHydrationMismatch('tag', (n as Element).localName, '', `${path} > reactive`)
      break
    }
    if (n.nodeType === Node.TEXT_NODE && (n as Text).data !== '') {
      warnHydrationMismatch('text', (n as Text).data, '', `${path} > reactive`)
      break
    }
  }

  return cleanup
}

/**
 * Does this accessor value need KEYED reconciliation on later renders?
 *
 * Adoption is a ONE-SHOT: `adoptReactiveRange` walks the server nodes for the
 * first render and hands every later render to `mountChild`. For a single
 * subtree that is fine — the second render replaces the first, which is what
 * `mountReactive` does anyway.
 *
 * For a KEYED ARRAY it is wrong, and the reason is precise. `mountReactive`
 * re-runs its accessor whenever anything the accessor READS changes — and a
 * row template that spells `data-active={activeId() === id}` reads that signal
 * while the array is being built. On a normal mount the re-run lands in
 * `mountKeyedList`, which matches by key and REUSES the existing elements, so
 * a row's `ref` never re-fires. After adoption there is no key cache: the walk
 * never populated one, so the next render mounts a fresh list and the adoption
 * cleanup tears down every adopted row.
 *
 * The rows are recreated, and anything registered against row IDENTITY dies
 * with them. Found via `@pyreon/dnd`: dragging a `useSortable` row sets
 * `activeId`, every row was unmounted and remounted mid-drag, each row's
 * pragmatic-drag-and-drop registration was disposed, the in-flight drag lost
 * its drop targets, `overId` stayed null, `performReorder` bailed on its guard
 * and `onReorder` never fired. The list silently refused to reorder, with no
 * error anywhere.
 *
 * So a keyed array declines adoption and mounts fresh — one server-DOM
 * discard, in the one shape where adopting costs more than it saves.
 * Everything else (a route component, a single subtree, an unkeyed `.map()`)
 * still adopts, which is what this PR is for.
 *
 * The complete fix is to build the keyed map during the adopting walk so keyed
 * rows can be adopted AND reconciled. That is a larger change to
 * `mountKeyedList`'s entry contract; this is the correct subset of it.
 */
function needsKeyedReconcile(value: unknown): boolean {
  if (!Array.isArray(value)) return false
  for (const v of value) {
    if (_isVNodeLike(v) && v.key != null) return true
  }

  return false
}

/**
 * MULTI-ROOT ADOPTION — the one place an already-rendered region becomes a LIVE
 * reactive boundary without discarding the nodes.
 *
 * Mounting fresh and deleting the server nodes is the same discard `_tpl`
 * adoption exists to stop: it destroys node identity, and with it typed input,
 * focus, scroll and any listener non-Pyreon code attached. The binding must
 * still be live (a later flip re-renders), so the adoption goes through
 * `mountReactive` exactly as a cold mount would — only its FIRST mount is
 * swapped for a hydrating one, which walks the accessor's initial value against
 * the nodes already present.
 *
 * `end` is a real node terminating the region, and doubles as `mountReactive`'s
 * anchor so the boundary lands AFTER the adopted content and the first walk has
 * a terminator. The CALLER removes it, together with whatever opened the region.
 * Three callers reach this with the same shape:
 *
 *   - marked (`hydrateReactiveChild`) — `[<!--$-->.nextSibling, <!--/$-->]`, the
 *     range SSR emitted for an accessor child.
 *   - MARKER-LESS, compiled (`hydrateMountSlot`) — `[parent.firstChild, <synth>]`
 *   - MARKER-LESS, h() (`hydrateSoleAccessorChild`) — `[el.firstChild, <synth>]`
 *
 * The two marker-less callers exist because runtime-server ELIDES the marker
 * pair when the accessor is its element's sole child (`soleAccessorChild` there)
 * and the tag boundary already delimits the extent. That elision is decided from
 * the STATIC vnode shape, so it holds only where every consumer reads that shape
 * the same way — and the compiled `_tpl` + `_mountSlot` path is a consumer that
 * never joined the agreement. Synthesizing the close is what lets both run this
 * adoption rather than a parallel one. See `_mountSlot`.
 *
 * Any structural divergence inside the walk is handled by the same recovery
 * `hydrateChild` uses everywhere (warn + repair in place), so a mismatch
 * degrades to the pre-existing correctness, never past it.
 *
 * CONSEQUENCE FOR HOSTS WHOSE FIRST RENDER IS A PLACEHOLDER. The client's first
 * render remains the source of truth: if it produces nothing, the server range
 * is dropped, because an accessor that rendered on the server and not on the
 * client is a genuine divergence and converging on the client is what every
 * other branch of this walker does. So a `lazy()` route whose chunk has not
 * landed still gets the old rebuild — at that instant the client really does
 * render nothing. Such a host must resolve its component BEFORE hydrating;
 * `@pyreon/zero`'s `startClient` calls `router.preloadComponents(...)` for exactly this
 * reason. A `lazy()` component is the exception, because it CAN say which of
 * the two it is — see `hydrateDeferredLazy`, which keeps its range.
 *
 * A generic "keep the range and adopt when content appears later" variant was
 * considered and rejected: from an accessor alone it cannot distinguish "not
 * ready yet" from "renders nothing", so it would leave stale server DOM
 * standing forever for the latter, and no oracle in the parity fuzz can catch
 * that. The lazy protocol (`__loading` / `__load`) is exactly that oracle.
 */
function adoptReactiveRange(
  child: () => VNodeChild,
  initial: VNodeChild,
  parent: Node,
  rangeFirst: ChildNode,
  end: ChildNode,
  path: string,
): Cleanup {
  let hydrated = false
  // A STABLE start boundary for the adopted region. Neither node delimiting the
  // region can serve: the caller removes both, and leaving a `$` open would let
  // a later `_mountSlot` mistake it for a live slot. A neutral marker also keeps
  // the cleanup honest when the adopted subtree's OWN reactivity adds nodes
  // after the walk — the range is re-read at teardown rather than frozen as a
  // node list captured during hydration.
  //
  // It goes immediately before the CONTENT, not before the opening marker, so
  // the teardown walks below start on real content and never have to special-
  // case a marker the caller is about to remove anyway.
  // Keyed arrays decline adoption — see `needsKeyedReconcile`. Snapshot the
  // server nodes FIRST: `mountReactive` inserts its marker and content into
  // this same parent, so a "remove until end" sweep afterwards would delete
  // what was just mounted.
  if (needsKeyedReconcile(initial)) {
    // Hand off to the KEYED reconciler, not to `mountReactive` + `mountChild`.
    // `mountChild`'s own accessor dispatcher makes exactly this choice
    // (`mount.ts`, `isKeyedArray(v) ? mountKeyedList(...) : mountReactive(...)`)
    // and it only reaches the keyed branch when handed the ACCESSOR. Calling
    // `mountReactive(child, ..., mountChild)` here takes the OTHER branch, so
    // the rows mount with no per-key cache and every later render rebuilds
    // them — which is the bug this gate exists to avoid, reintroduced one line
    // lower down.
    //
    // Snapshot the server nodes FIRST: the mount inserts its marker and content
    // into this same parent, so sweeping "until end" afterwards would delete
    // what was just mounted.
    const stale: ChildNode[] = []
    for (let n: ChildNode | null = rangeFirst; n && n !== end; n = n.nextSibling) stale.push(n)
    const keyed = mountKeyedList(child as () => VNode[], parent, end, mountOwned)
    for (const n of stale) n.remove()

    return keyed
  }

  // NO start marker (#4764): the adopted range ends up shaped exactly like a
  // fresh mount's (content, then `mountReactive`'s boundary), so user code that
  // counts or positions by child nodes (a ref inserting "in the middle") sees
  // the same list on both paths. The range's start is the node before it, read
  // once here: the `<!--$-->` open marker (its caller removes it only after
  // this returns) or, for a marker-less sole range, the parent's start.
  const before = rangeFirst.previousSibling
  const cleanup = mountReactive(child, parent, end, (value, p, a) => {
    if (hydrated) return mountOwned(value, p, a)
    hydrated = true
    // `rangeFirst` may itself be a comment the walk should skip.
    const cursor = rangeFirst.nodeType === 1 ? rangeFirst : firstReal(rangeFirst)
    // Snapshot the server range BEFORE the walk. `hydrateChild` recovers a
    // divergence by mounting the client's render FRESH before the anchor and
    // returns the cursor it stopped at, so afterwards the range holds THREE
    // kinds of node: adopted (identity kept), freshly mounted (not in the
    // snapshot), and server nodes nothing claimed. The third kind used to stay
    // until this accessor's next run — visible, countable, and carrying no
    // handler. A list whose client first render is a loading placeholder
    // (server cache warm, client cache cold) kept its dead rows on screen with
    // dead delete buttons for the whole fetch; a test that clicked one after the
    // hydration barrier saw nothing happen. Server DOM the client did not claim
    // must go NOW, not on the first flip.
    // `mountReactive` has already inserted its own anchor `a` immediately
    // before `end`, INSIDE this range — stop at it, or the sweep detaches the
    // boundary and the accessor can never render again.
    const stale: ChildNode[] = []
    for (let n: ChildNode | null = rangeFirst; n && n !== a && n !== end; n = n.nextSibling) stale.push(n)
    // The walk is bounded by `end`, not by `a`: the cursor skips plain
    // comments, `a` among them, and stops only at a structural marker, so a
    // value with more nodes than the range reached `end` PAST the boundary. Its
    // recoveries then mounted outside the range, and a `<For>` there swept the
    // parent from `end` on, later siblings included (#4764). Recoveries land
    // before `end`; the boundary then moves after them.
    const [disposeBindings, nextCursor] = hydrateChild(value, cursor, p, end, `${path} > reactive`)
    if ((a as ChildNode).nextSibling !== end) p.insertBefore(a as ChildNode, end)
    // Everything the walk consumed or mounted sits between the range's start
    // and the cursor it returned; a snapshotted node at or after that cursor is
    // unclaimed. Start from the node BEFORE the range, not from the cursor the
    // walk began at: a nested accessor's hydration removes its own `$` markers
    // as it adopts, so the starting cursor may already be detached.
    {
      const claimed = new Set<ChildNode>()
      for (let n = before ? before.nextSibling : p.firstChild; n && n !== nextCursor && n !== a; n = n.nextSibling) {
        claimed.add(n)
      }
      for (const n of stale) if (!claimed.has(n)) n.remove()
    }
    // CONTRACT BRIDGE. `mountReactive`'s per-run cleanup is what clears the
    // previous render before the next one mounts. The walk's cleanups remove
    // what they own (adopted texts, elements, ranges, templates, and anything
    // the adopted subtree's own bindings added later), exactly as a fresh
    // mount's per-node removers do, so the run's cleanup is theirs alone. The
    // claimed set above lives only for the stale filter: kept for the
    // teardown it would pin every adopted top-level node for the accessor's
    // whole life (#4764 review, leak class H).
    return disposeBindings
  })
  // The accessor's initial value may be null/false, in which case mountReactive
  // never called the mount fn — the server region is then stale content the
  // client would not have produced, and leaving the adoption armed would run it
  // against those dead nodes on the FIRST flip. Drop the region and mark the
  // adoption spent.
  if (!hydrated) {
    hydrated = true
    // Stop at mountReactive's OWN marker, which it inserted immediately before
    // the anchor — walking to `end` instead deletes that marker, detaching the
    // boundary so the binding can never render again. Every null-initial
    // accessor (`{err() && <span/>}`, a toast list, a conditional row) is that
    // shape, which is why it fails loudly and everywhere rather than subtly.
    const boundary = end.previousSibling
    let c: ChildNode | null = rangeFirst
    while (c && c !== boundary && c !== end) {
      const nx: ChildNode | null = c.nextSibling
      c.remove()
      c = nx
    }
  }

  return cleanup
}

/**
 * Bind a reactive text node that hydration OWNS, with a real remover.
 *
 * Every text node hydration binds — adopted from the server, or created at the
 * cursor to recover a divergence — sits in an ALREADY-LIVE parent, so the
 * binding owns it and its cleanup must actually remove it. That is the same
 * contract `mountChild`'s dispatcher applies at `_elementDepth === 0`; only a
 * node inside a freshly-built element that is removed as a unit may skip it.
 *
 * `bindPolymorphicText` alone does NOT remove: its swap core removes the marker
 * and subtree in `sub` mode, but in `text` mode it disposes the effect and
 * leaves the node. That was invisible while every reactive accessor re-mounted
 * over a full range swap — the parent nuked the whole range regardless — and
 * became observable the moment accessors began adopting their range instead:
 * a NESTED accessor's adopted text survived its parent's re-emission, leaving
 * `x<b>…</b>` where a client mount produced `<b>…</b>`. Caught by the parity
 * fuzzer's O3 post-flip oracle (seeds 12/16/23/25/55).
 *
 * When the core has already upgraded to `sub` mode the node is detached, so the
 * removal is a no-op — the core owns the subtree.
 */
function bindOwnedText(child: () => VNodeChild, text: Text, parentNode: Node): Cleanup {
  const dispose = bindPolymorphicText(child, text, parentNode)
  return () => {
    dispose()
    // `detachNode` skips a DocumentFragment parent, mirroring the dispatcher.
    detachNode(text)
  }
}

/** `ERROR_BOUNDARY_RENDER` (`@pyreon/core`): the realm-shared key, so mount-only bundles carry no import of it. */
const EB_RENDER: unique symbol = Symbol.for('pyreon.eb') as never

/**
 * An `<ErrorBoundary>` whose server render failed: the server rendered its
 * fallback, and opened the range with a marker saying so (`serverFallback` in `@pyreon/runtime-server`).
 * The boundary reads the marker (`restore`) and starts in its error state, so
 * its first value is the fallback and the walk adopts the server's nodes; the
 * children that failed on the server are not run again until the fallback
 * calls `reset()`. The marker comment is removed.
 */
function adoptServerFallback(boundary: ErrorBoundaryRender, open: Comment | null): void {
  const marker = open?.nextSibling
  if (marker?.nodeType !== 8) return
  const shown = boundary.rules.read?.((marker as Comment).data)
  if (shown == null) return
  boundary.error.set(shown)
  marker.remove()
}

/** Done with a range: take its two markers away. The walk goes on behind it. */
function leaveRange(open: Comment, end: Comment, cleanup: Cleanup): [Cleanup, ChildNode | null] {
  const after = end.nextSibling
  open.remove()
  end.remove()

  return [cleanup, after ? firstReal(after) : null]
}

/**
 * Does the server's range hold the fallback of a streamed `<Suspense>`? The
 * content timed out or failed there, or is still on its way: the range opens
 * with an empty `<template id="pyreon-s-…">`, which leaves when the content comes.
 */
const isUnsent = (first: ChildNode | null | undefined): first is Element =>
  (first as Element | null)?.localName === 'template' && (first as Element).id.startsWith('pyreon-s-')

/** Hydrate a reactive accessor (function child) over the range the server wrote for it. */
function hydrateReactiveChild(
  source: () => VNodeChild,
  domNode: ChildNode | null,
  parent: Node,
  anchor: Node | null,
  path: string,
): [Cleanup, ChildNode | null] {
  domNode = skipRefused(domNode, anchor, '$')
  const open =
    domNode?.nodeType === Node.COMMENT_NODE && (domNode as Comment).data === '$'
      ? (domNode as Comment)
      : null
  let end = open && findRangeClose(open)
  const first = open?.nextSibling
  if (open && isUnsent(first)) {
    if (!end) {
      // Rows written straight into a <table>: the parser put them in a <tbody>
      // of its own, and the end of the range with them. The tree has none.
      const added = first.nextSibling as Element | null
      added?.replaceWith(...added.childNodes)
      end = findRangeClose(open)
    }
    // Nothing to adopt, and no mismatch: the boundary mounts as on a new page,
    // with its own fallback while it loads.
    const hydrating = setHydrating(false)
    try {
      while (end && open.nextSibling !== end) open.nextSibling!.remove()
      if (end) return leaveRange(open, end, mountOwned(source, parent, open))
    } finally {
      setHydrating(hydrating)
    }
  }
  const boundary = (source as { [EB_RENDER]?: ErrorBoundaryRender })[EB_RENDER]
  if (boundary !== undefined) adoptServerFallback(boundary, open)
  if (!open || !end) return hydrateUnmarked(source, domNode, parent, anchor, path)

  return primeAccessor(source, parent, (child, initial) => {
    // Range-marked accessor output: the SSR renderer wraps every function child's
    // output in `<!--$-->…<!--/$-->`, giving this accessor's EXACT DOM extent —
    // zero nodes (empty/null initial), one, or many (fragment / <For> / component
    // subtree). Pre-markers this path removed exactly ONE node before re-mounting,
    // so a multi-root initial left the rest of its SSR output DUPLICATED and an
    // empty initial mis-anchored the binding, corrupting sibling order.

    // Single-text-node range + text-ish initial → ADOPT the node and bind
    // directly (the dominant reactive-text case, no remount). Deliberately NOT
    // gated on `data === domText(textValue(initial))`: a genuine server/client divergence
    // still adopts the SAME text node and the renderEffect writes the client
    // value on its first run, so recovery is in-place rather than a
    // double-mount. Only the value is corrected; the mismatch is reported.
    const only = open.nextSibling
    if (
      (typeof initial === 'string' || typeof initial === 'number' || typeof initial === 'boolean') &&
      only &&
      only.nodeType === Node.TEXT_NODE &&
      only.nextSibling === end
    ) {
      const bound = only as Text
      const expected = textValue(initial)
      if (textChanged(expected, bound.data)) {
        warnHydrationMismatch('text', expected, bound.data, `${path} > reactive`)
      }
      // Polymorphic binding: the accessor may later yield a VNode
      // (`() => loading() ? 'Loading…' : <Table/>`) — the shared helper
      // upgrades the adopted text node to a subtree mount when it does.
      return leaveRange(open, end, bindOwnedText(child, bound, parent))
    }
    // An EMPTY range (initial rendered nothing) or a multi-node range falls
    // through to the general case below. An empty/null initial does NOT imply a
    // text binding — the accessor can produce a VNode subtree on a later flip —
    // so only `mountReactive` handles the general case correctly. (A first cut
    // bound a text node here; the parity fuzzer's post-flip oracle caught
    // 217/3000 divergences, VNodes stringified into the text node.)

    // MULTI-ROOT ADOPTION. A non-empty range holds real server nodes, and
    // mounting fresh + deleting them is the same discard `_tpl` adoption
    // exists to stop: it destroys node identity, and with it typed input,
    // focus, scroll and any listener non-Pyreon code attached. The binding
    // must still be LIVE (a later flip re-renders), so the adoption goes
    // through `mountReactive` exactly as before — only its FIRST mount is
    // swapped for a hydrating one, which walks the accessor's initial value
    // against the nodes already in the range.
    //
    // The marker anchors AFTER the range (before `/$`), so re-renders insert
    // at the right position and the first hydration walk has a terminator.
    // Only the two markers are removed; the content stays put.
    //
    // Any structural divergence inside the walk is handled by the same
    // recovery `hydrateChild` uses everywhere (warn + repair in place), so a
    // mismatch degrades to the pre-existing correctness, never past it.
    const rangeFirst = open.nextSibling
    if (rangeFirst !== null && rangeFirst !== end) {
      return leaveRange(open, end, adoptReactiveRange(child, initial, parent, rangeFirst, end, path))
    }

    // General case — mount the live binding at the range position, then remove
    // the two markers. Reached with an EMPTY range, so any content the client
    // renders is a divergence (`mountOverEmpty`).
    const marker = insertMarker(parent, open, 'pyreon')

    return leaveRange(open, end, mountOverEmpty(child, parent, marker, path))
  })
}

/**
 * Hydrate a reactive accessor that has no range of its own: HTML of an older
 * `@pyreon/runtime-server`, or a function that is the whole page. Its container
 * is its range then, and the first range in there belongs to something inside.
 */
function hydrateUnmarked(
  source: () => VNodeChild,
  domNode: ChildNode | null,
  parent: Node,
  anchor: Node | null,
  path: string,
): [Cleanup, ChildNode | null] {
  return primeAccessor(source, parent, (child, initial) => {
    if (initial == null || typeof initial === 'boolean') {
      const marker = insertMarker(parent, domNode ?? anchor, 'pyreon')
      const cleanup = mountReactive(child, parent, marker, mountOwned)
      return [cleanup, domNode]
    }

    if (typeof initial === 'string' || typeof initial === 'number' || typeof initial === 'boolean') {
      return hydrateReactiveText(
        child as () => string | number | boolean | null | undefined,
        domNode,
        parent,
        anchor,
        path,
        initial,
      )
    }

    // Reactive accessor that produces a VNode/NativeItem subtree over server
    // content that carries NO range markers: the server rendered the same
    // content without an accessor here (#4448 — `props.children` on one side,
    // `<Provider>{props.children}</Provider>` on the other). See
    // `adoptUnmarkedRange`.
    return adoptUnmarkedRange(child, domNode, parent, anchor, path)
  })
}

/**
 * Hydrate a structural accessor whose server content is NOT range-marked.
 *
 * The markers only tell hydration where an accessor's output ENDS; its first
 * value says the same thing, the way a static child's vnode does. So the
 * initial value is walked against the server nodes exactly as a static child
 * would be (`hydrateChild`: nodes adopted, any real divergence reported and
 * repaired by the walk), inside `mountReactive`'s first run so the binding
 * stays live. The boundary marker is then moved to the end of what the walk
 * claimed, which makes the result the same as the marked path's
 * (`adoptReactiveRange`): a start marker, the adopted content, the boundary.
 *
 * This replaced "remove one server node and mount fresh" (#4448): silent in dev
 * and production, it rebuilt every subtree under such an accessor (every island
 * under a client-only provider on pyreon.dev) and, for a multi-node value, left
 * the rest of the server nodes to the boundary sweep.
 *
 * A KEYED array still mounts fresh, as on the marked path (`needsKeyedReconcile`):
 * adoption builds no per-key cache. With no markers its server extent is the
 * walk's to find, so the walk runs first and its nodes are what the fresh
 * mount replaces.
 */
function adoptUnmarkedRange(
  child: () => VNodeChild,
  domNode: ChildNode | null,
  parent: Node,
  anchor: Node | null,
  path: string,
): [Cleanup, ChildNode | null] {
  const start = document.createComment('pyreon')
  parent.insertBefore(start, domNode ?? anchor)
  let after: ChildNode | null = domNode
  let hydrated = false
  let keyedFirst = false
  const cleanup = mountReactive(child, parent, domNode ?? anchor, (value, p, a) => {
    if (hydrated) return mountOwned(value, p, a)
    hydrated = true
    // The first run's value IS the accessor's initial value (primed).
    keyedFirst = needsKeyedReconcile(value)
    const [dispose, next] = hydrateChild(value, domNode, p, anchor, `${path} > reactive`)
    after = next
    // The boundary goes after everything the walk claimed (or recovered), and
    // never past the PARENT's own boundary (`anchor`): the returned cursor may
    // have skipped comments, the enclosing range's markers among them, and a
    // boundary placed beyond the parent's would make this range's cleanup
    // delete the parent's marker and every sibling after it.
    let end: Node | null = next ?? anchor
    if (anchor !== null) {
      for (let c = start.nextSibling; c !== null && c !== next; c = c.nextSibling) {
        if (c === anchor) {
          end = anchor
          break
        }
      }
    }
    p.insertBefore(a as ChildNode, end)
    // Same contract bridge as `adoptReactiveRange`: a later run must clear the
    // LIVE range, so the per-run cleanup removes start → boundary.
    return () => {
      dispose()
      let c = start.nextSibling
      while (c && c !== a) {
        const nx: ChildNode | null = c.nextSibling
        detachNode(c)
        c = nx
      }
    }
  })
  if (keyedFirst) {
    // Extent found by the walk above; hand the region to the keyed reconciler.
    // `cleanup` clears start → boundary and disposes the walk's bindings.
    const end = document.createComment('pyreon')
    parent.insertBefore(end, after ?? anchor)
    cleanup()
    const keyed = mountKeyedList(child as () => VNode[], parent, end, mountOwned)
    start.remove()

    return [
      () => {
        keyed()
        detachNode(end)
      },
      after,
    ]
  }

  return [
    () => {
      cleanup()
      detachNode(start)
    },
    after,
  ]
}

/** Hydrate a reactive text binding against an existing text node. */
function hydrateReactiveText(
  child: () => string | number | boolean | null | undefined,
  domNode: ChildNode | null,
  parent: Node,
  anchor: Node | null,
  path: string,
  // The caller's sampled value; `child` is its primed accessor (`primeAccessor`).
  initial: string | number | boolean | null | undefined,
): [Cleanup, ChildNode | null] {
  const expected = domText(textValue(initial))

  // Empty initial value: SSR emitted NOTHING, so there is no text node to adopt.
  // Bind a fresh text node inserted at the CURSOR (client parity), consuming
  // nothing. Pre-fix this fell through to the mismatch branch, which appended at
  // the PARENT's anchor and corrupted sibling order for every following element.
  if (expected === '') {
    const tn = document.createTextNode('')
    parent.insertBefore(tn, domNode ?? anchor)
    const dispose = bindOwnedText(child as () => VNodeChild, tn, parent)

    return [dispose, domNode]
  }

  if (domNode?.nodeType === Node.TEXT_NODE) {
    let textNode = domNode as Text
    let next: ChildNode | null = null
    const data = textNode.data
    if (data === expected) {
      next = nextReal(domNode)
    } else if (data.startsWith(expected)) {
      // Merged adjacent text (see the static-text twin above): adopt this
      // binding's prefix; the remainder stays for the next sibling.
      next = textNode.splitText(expected.length)
    } else {
      warnHydrationMismatch('text', expected, data, `${path} > reactive`)
      // REPLACE the stale node rather than inserting beside it. `data` does not
      // even START with `expected`, so this is not the merged-adjacent-text
      // case above — the server's node is simply wrong. Leaving it for the next
      // sibling to consume only works when that sibling is ALSO text; when it
      // is an element (or there is none) the stale node is never claimed, and
      // the page renders the corrected value AND the stale one side by side —
      // then the element sibling mismatches against it and mounts a second
      // copy of itself too. Advance the cursor past it first, so the following
      // sibling still hydrates against the server node it belongs to.
      next = nextReal(domNode)
      textNode = document.createTextNode(expected)
      parent.insertBefore(textNode, domNode)
      domNode.remove()
    }
    const bound = textNode
    const dispose = bindOwnedText(child as () => VNodeChild, bound, parent)

    return [dispose, next]
  }
  warnHydrationMismatch('text', 'TextNode', domNode?.nodeType ?? 'null', `${path} > reactive`)
  // Recover AT THE CURSOR so sibling order survives.
  const tn = document.createTextNode(expected)
  parent.insertBefore(tn, domNode ?? anchor)
  const dispose = bindOwnedText(child as () => VNodeChild, tn, parent)

  return [dispose, domNode]
}

/** Hydrate a VNode (fragment, For, Portal, component, element). */
function hydrateVNode(
  vnode: VNode,
  domNode: ChildNode | null,
  parent: Node,
  anchor: Node | null,
  path: string,
): [Cleanup, ChildNode | null] {
  if (vnode.type === Fragment) {
    const live = vnode as VNode & LiveFragment
    if (live._mount) return live._hydrate(domNode, parent, anchor, hydrateChild, findRangeClose, firstReal, setHydrating)

    return hydrateChildren(vnode.children ?? [], domNode, parent, anchor, path)
  }

  if (vnode.type === ForSymbol) {
    domNode = skipRefused(domNode, anchor, 'pyreon-for')
    // SSR emits a fully-bounded block for a <For>:
    //   <!--pyreon-for-->  el… xL  <!--k:KEY-->row… xM  <!--/pyreon-for:K0 … KL-1-->
    // A LEADING run of single-element rows ships bare, with their keys on the
    // closing marker; every row from the first other shape on keeps its own
    // <!--k:KEY--> marker (it may span any number of nodes). The previous
    // format — a marker before every row, plain closing marker — is the L = 0
    // case and still parses. Keyed ADOPTION: the block below rebuilds the row
    // table from both forms, verifies every key against the client items (all-or-nothing),
    // and hands mountFor a `hydrateExisting` that arms each SSR row for
    // compiled-`_tpl` adoption (plan replay for rows 2..N) or walks h()-rows
    // interpretively. Any verification failure falls back to swap semantics
    // (mount fresh rows, remove the SSR block) — same final DOM, no
    // duplication. Pre-adoption this ALWAYS swapped; before that it mounted
    // fresh rows while LEAVING the SSR rows (every hydrated <For> duplicated
    // its list).
    if (domNode?.nodeType === Node.COMMENT_NODE && (domNode as Comment).data === 'pyreon-for') {
      // ONE depth-aware pass finds the matching end marker AND parses the
      // block's TOP-LEVEL rows off the <!--k:KEY--> markers (a nested <For>'s
      // k: markers belong to ITS block, not this one). Every row needs ≥1 real
      // DOM node; an empty row makes the parse bail (parseOk = false) → swap
      // semantics inside mountFor.
      //
      // This used to be TWO end-to-end scans of the same sibling chain (find
      // `end`, then re-walk to collect markers) plus a per-row `.nextSibling`
      // for the row's first node and a per-row `.previousSibling` for its last
      // — 6 sibling-getter reads per row on a 1000-row table. Fused, it is 2:
      // the scan already holds `next` (which IS the just-opened row's first
      // node) and `prev` (which IS the closing row's last node), so both
      // per-row lookups are reads of values already in hand, not new DOM
      // traversals. Measured on a 1000-row keyed table: 6000 → 2000.
      //
      // PARALLEL arrays instead of per-row {key,marker,first,last} objects, and
      // the marker data kept RAW ('k:' prefix retained) — a 1000-row block
      // previously allocated 1000 row objects + 1000 `.slice(2)` key strings
      // before a single row was verified; the raw form compares alloc-free via
      // `startsWith(keyStr, 2)` in the verify loop below.
      let end: ChildNode | null = null
      let parseOk = true
      // Row tables, parallel arrays. Rows [0, leadCount) are the block's
      // LEADING BARE rows (one element each, no per-row marker — their keys
      // travel on the closing marker, see runtime-server `isElementVNode`);
      // their raw key has no `k:` prefix and their "marker" is the row element
      // itself. Rows from leadCount on are marker-delimited exactly as before.
      const rowKeysRaw: string[] = []
      const rowMarkers: ChildNode[] = []
      const rowFirsts: ChildNode[] = []
      const rowLasts: ChildNode[] = []
      let leadCount = 0
      {
        let depth = 0
        let cur: ChildNode | null = domNode.nextSibling
        // `prev` mirrors `cur.previousSibling` — the scan is a pure read, so
        // nothing can mutate the chain underneath it.
        let prev: ChildNode | null = null
        let lead = true // still in the leading bare-row region
        let openKey = ''
        let openMarker: Comment | null = null
        let openFirst: ChildNode | null = null
        while (cur) {
          const next: ChildNode | null = cur.nextSibling
          const type = cur.nodeType
          if (type === 8 /* comment */) {
            const d = (cur as Comment).data
            if (d === '/pyreon-for' || d.startsWith('/pyreon-for:')) {
              if (depth === 0) {
                end = cur
                break
              }
              depth--
            } else if (d === 'pyreon-for') {
              depth++
              // A nested block at the top level is a multi-node row — legal
              // only inside a marker-delimited row.
              if (lead && depth === 1) parseOk = false
            } else if (
              // `parseOk` short-circuits the row bookkeeping once the parse has
              // failed, but the scan MUST continue: `end` is what decides
              // whether this is an adoptable block at all, and a bail before
              // finding it would drop the whole <For> onto the legacy path.
              parseOk &&
              depth === 0 &&
              d.charCodeAt(0) === 107 /* k */ &&
              d.charCodeAt(1) === 58 /* : */
            ) {
              lead = false
              if (openMarker) {
                if (!openFirst || !prev || openFirst === cur) {
                  parseOk = false // empty row — no adoptable range
                } else {
                  rowKeysRaw.push(openKey)
                  rowMarkers.push(openMarker)
                  rowFirsts.push(openFirst)
                  rowLasts.push(prev)
                }
              }
              openKey = d
              openMarker = cur as Comment
              openFirst = next
            } else if (lead && depth === 0) {
              parseOk = false // any other comment between bare rows
            }
          } else if (lead && depth === 0) {
            if (type === 1 /* element */) {
              rowKeysRaw.push('') // filled from the closing marker below
              rowMarkers.push(cur)
              rowFirsts.push(cur)
              rowLasts.push(cur)
              leadCount++
            } else parseOk = false // text between bare rows — not this shape
          }
          prev = cur
          cur = next
        }
        if (end && parseOk && openMarker) {
          // `prev` is the node before `end` — the final row's last node.
          if (!openFirst || !prev || openFirst === end) parseOk = false
          else {
            rowKeysRaw.push(openKey)
            rowMarkers.push(openMarker)
            rowFirsts.push(openFirst)
            rowLasts.push(prev)
          }
        }
        if (end) {
          // The leading rows' keys ride on the closing marker; their count must
          // match the bare elements found, or the block is not this shape.
          const ed = (end as Comment).data
          if (ed.length > 11 /* '/pyreon-for'.length */) {
            if (parseOk) {
              const leadKeys = ed.slice(12).split(' ')
              if (leadKeys.length !== leadCount) parseOk = false
              else for (let i = 0; i < leadCount; i++) rowKeysRaw[i] = leadKeys[i] as string
            }
            // Normalize the live tail marker — the key list is only read here.
            ;(end as Comment).data = '/pyreon-for'
          } else if (leadCount > 0) parseOk = false
        }
      }
      if (end) {
        const after = end.nextSibling

        // Hand the parsed block to mountFor via the one-shot slot. mountFor
        // adopts on a 1:1 key match (hydrating each row's vnode against its
        // existing DOM range) and clears-the-block + fresh-renders on ANY
        // mismatch — the previous swap semantics, now internal.
        // Lazy per-<For> row plan: built from the FIRST row vnode that reaches
        // the replay hook; null = unsupported shape → interpretive walk for all
        // rows (previous behavior). `planTried` distinguishes "not built yet"
        // from "build bailed".
        // The ENTIRE adoption routine lives here (hydration side) — mountFor
        // only dispatches to adoptRows, so CSR bundles tree-shake all of it.
        let rowPlan: RowPlan | null = null
        let planTried = false
        const rowsAdoptable = parseOk
        const before = _b.u
        _setPendingForAdoption({
          startMarker: domNode as Comment,
          tailMarker: end as Comment,
          adoptRows: (ops) => expecting(before, () => {
            if (!rowsAdoptable || ops.n !== rowKeysRaw.length) return null
            // Hoist the ops fields — the per-row loop below runs 1000+ times.
            const { items, n: rowCount, getKey, adoptRow, tailMarker: opsTail, setEntry } = ops
            const keys = new Array<string | number>(rowCount)
            // Phase 1 — verify every key BEFORE any mutation (all-or-nothing).
            for (let i = 0; i < rowCount; i++) {
              const key = getKey(items[i])
              // 'k:KEY' for marker rows, bare 'KEY' for leading rows; possibly
              // URL-escaped either way.
              const raw = rowKeysRaw[i] as string
              const off = i < leadCount ? 0 : 2
              if (raw.indexOf('%') < 0) {
                // No escapes — compare against the raw form in place
                // (equivalent to `String(key) === raw.slice(off)` without the
                // per-row slice allocation).
                const keyStr = typeof key === 'string' ? key : String(key)
                if (raw.length !== keyStr.length + off || !raw.startsWith(keyStr, off)) return null
              } else {
                let markerKey: string
                try {
                  markerKey = decodeURIComponent(raw.slice(off))
                } catch {
                  return null // malformed marker — bail, never throw mid-hydration
                }
                if (String(key) !== markerKey) return null
              }
              keys[i] = key
            }
            // Register the compiled-template verifier (idempotent; also set by
            // hydrateRoot — kept here for direct-adoption robustness).
            _setTplAdoptVerifier(tplAdoptVerify)
  _setTplHoleHydrator(hydrateMountHole)
            for (let i = 0; i < rowCount; i++) {
              const rowMarker = rowMarkers[i] as ChildNode
              const rowFirst = rowFirsts[i] as ChildNode
              const rowLast = rowLasts[i] as ChildNode
              const rowAfter: Node = i + 1 < rowCount ? (rowMarkers[i + 1] as ChildNode) : opsTail
              // COMPILED rows: arm the one-shot _tpl target BEFORE the row renders —
              // the _tpl call inside binds against the SSR row when the
              // structure verifies. h()-rows ignore it; cleared either way.
              // `true` = opt into the verifier's cached-plan fast path. Sound
              // HERE and only here: every row comes from the same `renderItem`,
              // so rows 2..N are structurally identical to row 1 by
              // construction. Component-root adoption cannot promise that and
              // therefore always runs the full skeleton verify.
              if (rowFirst.nodeType === 1) _setTplAdoptTarget(rowFirst as Element, true)
              // Anchor on the row's k: MARKER (kept in the DOM) — the row range
              // is [marker .. last]; moves/removals carry the marker with the
              // row, so no per-row marker removal at adoption time.
              let endNode: Node | null = rowLast !== rowMarker ? rowLast : null
              let rowAnchor: ChildNode = rowMarker
              const cleanup = adoptRow(items[i], (rowVNode) => {
                // Not in a fragment, whose first element took the node: the walk hydrates that row.
                const tplAdopted = _tplAdoptDidConsume() && (rowVNode as Partial<NativeItem> | null)?.el === rowFirst
                _setTplAdoptTarget(null) // defensive clear
                if (tplAdopted) {
                  const { el, cleanup: nativeCleanup } = rowVNode as { el: ChildNode; cleanup?: (() => void) | null }

                  return () => {
                    nativeCleanup?.()
                    // NativeItem binds don't remove their element — mirror
                    // hydrateElement's cleanup contract explicitly.
                    el.remove()
                  }
                }
                // Dispatch-free plan replay first; any verification failure
                // falls back to the interpretive walk for THIS row.
                if (!planTried) {
                  planTried = true
                  rowPlan = buildRowPlan(rowVNode as VNodeChild)
                }
                const endRow =
                  (rowPlan ? replayRowPlan(rowPlan, rowVNode as VNodeChild, rowFirst) : null) ??
                  hydrateChild(rowVNode as VNodeChild, rowFirst, parent, rowAfter, `${path}.for`)[0]
                // A bare row IS its own anchor. If it did NOT adopt it was
                // SWAPPED, and the replacement (the node right before the next
                // row) is the new anchor of a single-node range.
                if (i < leadCount && !rowFirst.isConnected) {
                  rowAnchor = (rowAfter as ChildNode).previousSibling as ChildNode
                  endNode = null
                }

                return endRow
              })
              if (i >= leadCount) {
                // A marked row's end must come from the LIVE DOM, after the row
                // hydrated: the node the scan saw last is often a hydration
                // marker the walk has since consumed (`<!--/$-->` around a
                // reactive text child), or a node a swapped row replaced.
                const lastLive = (rowAfter as ChildNode).previousSibling
                endNode = lastLive && lastLive !== rowMarker ? rowEnd(lastLive) : null
              }
              setEntry(keys[i] as string | number, rowAnchor, cleanup, i, endNode)
            }

            return keys
          }),
        })
        const cleanup = mountChild(vnode, parent, end)

        return [cleanup, after ? firstReal(after) : null]
      }
    }
    const inRange = hydrateInUnownedRange(vnode, domNode, parent, path)
    if (inRange !== null) return inRange
    // No block markers — the SSR output for this <For> is unparseable (legacy
    // output, a truncated stream, markup edited between render and hydrate).
    // The extent is unknowable, so this branch CLAIMS the rest of the parent
    // by returning a null cursor. Claiming it means removing it: leaving the
    // server rows in place renders the list TWICE, with the dead copy after
    // the live one and carrying none of its handlers.
    //
    // Snapshot BEFORE mounting — `mountChild` inserts the client's rows into
    // this same parent, so a "remove until end" walk afterwards would delete
    // what was just mounted (the same ordering trap `adoptReactiveRange`'s
    // keyed branch documents).
    //
    // "The rest" ends at `anchor` (#4764): inside a reactive range that is the
    // range's own boundary marker, and deleting past it took the boundary and
    // every later sibling with it (the next insert then threw).
    const stale: ChildNode[] = []
    for (let n: ChildNode | null = domNode; n && n !== anchor; n = n.nextSibling) stale.push(n)
    // The marker is only the insertion point: the mounted list brings its own
    // boundaries, so it goes once the list is in. Left in place it was a
    // stray `<!--pyreon-for-->` a fresh render does not have.
    const marker = insertMarker(parent, domNode ?? anchor, 'pyreon-for')
    const cleanup = mountChild(vnode, parent, marker)
    marker.remove()
    for (const n of stale) {
      if (n.parentNode === parent) n.remove()
    }

    return [cleanup, null]
  }

  if (vnode.type === PortalSymbol) {
    const cleanup = mountChild(vnode, parent, anchor)
    return [cleanup, domNode]
  }

  if (typeof vnode.type === 'function') {
    return ownHydrated(_of.l.length, hydrateComponent(vnode, domNode, parent, anchor, path))
  }

  if (typeof vnode.type === 'string') {
    const host = _hostVNode(vnode)
    if (vnode.type === 'svg' || vnode.type === 'math') {
      // Foreign content begins here: from now on the parent decides (see `_into`).
      return _call(domNode ?? parent, () => hydrateElement(host, domNode, parent, anchor, path))
    }

    return hydrateElement(host, domNode, parent, anchor, path)
  }

  return [noop, domNode]
}

/**
 * Hydrate one absorbed COMPONENT child of a compiled template's mount hole,
 * from the hole's running cursor. Registered into `_tpl` as a seam (never
 * imported by it) so a CSR-only bundle still tree-shakes every byte of this
 * module.
 *
 * The cursor is normalized exactly as `hydrateElement` normalizes an element's
 * first child, so a hole and an ordinary element agree on what "the next real
 * node" is. Like `hydrateElement`, whitespace/comments SKIPPED here stay in the
 * DOM rather than being removed — `renderToString` never emits them between
 * elements, so the case does not arise from Pyreon's own SSR output.
 */
function hydrateMountHole(
  child: VNodeChild | VNodeChild[],
  parent: Node,
  cursor: ChildNode | null,
): [Cleanup, ChildNode | null] {
  const start = cursor !== null && cursor.nodeType === 1 ? cursor : firstReal(cursor)
  // The cursor doubles as the ANCHOR. Every recovery path in `hydrateChild`
  // (tag mismatch, text mismatch, a NativeItem with no counterpart) inserts at
  // the anchor, and with `null` that means APPEND — past the unclaimed server
  // content, which `sweepHoles` then deletes along with it, so a mismatch
  // inside a hole would render nothing at all. Anchoring on the cursor puts the
  // recovery BEFORE the content it replaces, so the sweep removes only the
  // stale nodes. When the cursor is null there is nothing left to precede and
  // the anchor is the end of the element's own content.
  const anchor = start ?? contentEnd(parent)
  // Dev: mismatch paths from the hydration root, through the hole's element.
  return process.env.NODE_ENV !== 'production'
    ? hydrateChild(child, start, parent, anchor, compiledParentPath(parent))
    : hydrateChild(child, start, parent, anchor)
}

/** A slot whose extent is its parent's whole child list (see `hydrateMountSlot`). */
function hydrateWholeList(
  children: VNodeChild | VNodeChild[],
  parent: Node,
  slotPath: string,
  sweep: boolean,
): Cleanup {
  const stop = contentEnd(parent)
  const first = parent.firstChild === stop ? null : parent.firstChild
  if (typeof children === 'function') {
    return primeAccessor(children as () => VNodeChild, parent, (child, initial) => {
      // SSR rendered nothing into the slot, so there is no region to adopt —
      // install the boundary a cold mount would have built, at the end of the
      // (empty) child list.
      if (first === null) return mountOverEmpty(child, parent, stop, slotPath)

      // Synthesize the close SSR elided so the shared adoption core runs on
      // exactly the shape it gets for a marked range — including the removal
      // contract, which a direct `hydrateChild` call does NOT carry: its
      // cleanups dispose bindings only, so the server nodes would survive every
      // future flip and the region would DUPLICATE on the first re-render.
      return adoptWholeList(child, initial, parent, first, slotPath)
    })
  }
  // A literal (non-accessor) value installs no reactive boundary, so it is
  // walked against the region directly — there is no later render whose
  // cleanup would have to remove these nodes.
  const cursor = first === null ? null : first.nodeType === 1 ? first : firstReal(first)
  const [cleanup, rest] = hydrateChild(children, cursor, parent, stop, slotPath)
  // A claimed `_setChild` region (#4599) holds nothing but server nodes, and
  // the walk inserts its repairs BEFORE its cursor: everything from the cursor
  // on is server content the value did not claim (`sweepUnclaimed`, which
  // keeps it when nothing was claimed at all). An unrecorded parent may hold
  // client nodes there, so it keeps them.
  if (sweep) sweepUnclaimed(parent, rest)

  return cleanup
}

/**
 * `_setChild`'s claim of a #4599 region. A region hidden from user code gets
 * its nodes back when that code left the element empty. When it did not, the
 * value mounts fresh after that code's nodes, as on a fresh render, and the
 * hidden nodes stay marked so a bind that throws later still puts them back.
 *
 * The region's cleanup disposes effects without removing nodes: the element
 * leaves with its template, as the fresh path's `mountChildAsUnit` content
 * does. Its removals go through `detachNode` inside a `_detachAsUnit` window
 * for the element. A removing cleanup detached every node of a hydrated row on
 * unmount, and on a bind that throws (`hydrateComponent` stops the scope and
 * keeps the server markup) deleted the adopted server nodes.
 */
function claimRegion(children: VNodeChild | VNodeChild[], el: Element, region: Node, slotPath: string): Cleanup {
  if (region.nodeType === 11) {
    const stop = contentEnd(el)
    if (el.firstChild !== stop) {
      if (process.env.NODE_ENV !== 'production') (region as { _fellBack?: true })._fellBack = true
      _park(el, region)

      return mountChild(children, el, stop)
    }
    el.insertBefore(region, el.firstChild)
  }
  // The element leaves with its template: `_setChild` asks for a unit cleanup
  // (`hydrateMountSlot`), so the region's own removals are skipped (O(1): no
  // node is detached or re-inserted) and only effects are disposed. A bind
  // that throws later keeps the adopted server markup the same way.
  return hydrateWholeList(children, el, slotPath, true)
}

/**
 * Hydrate a compiled `_mountSlot` against the SSR range its adopted container
 * already holds (see `_mountSlot`). `open` is the live `<!--$-->` marker the
 * compiled placeholder ref resolved to.
 *
 * The ACCESSOR case — what the compiler emits for `{items.map(…)}` and every
 * other dynamic slot — is handed straight to `hydrateChild`, because a `$`
 * cursor is precisely the shape `hydrateReactiveChild` already decodes: it
 * finds the matching close depth-aware, adopts the range, and drops both
 * markers. A non-accessor value (a literal array) has no reactive boundary to
 * install, so it is walked against the range directly and the markers removed
 * here.
 */
function hydrateMountSlot(
  children: VNodeChild | VNodeChild[],
  parent: Node,
  open: Comment | null,
  unit?: 1,
): Cleanup {
  const cleanup = _ownEnd(_of.l.length, hydrateSlot(children, parent, open))
  // `unit`: a STATIC slot (`_setChild`, `_setChildAt`), whose content leaves
  // with its template element, as the fresh path's `mountChildAsUnit` content
  // does. Its scope-owned cleanup then disposes effects and removes nothing
  // (`detachNode` skips every removal inside the window): a bind that throws
  // later (a ref in the tail, #4764) keeps the adopted server markup, as the
  // h() path keeps it, and an unmount detaches nothing node by node.
  return unit ? () => _detachAsUnit(parent, cleanup) : cleanup
}

function hydrateSlot(children: VNodeChild | VNodeChild[], parent: Node, open: Comment | null): Cleanup {
  // Dev: mismatch paths below run from the hydration root through the slot's
  // element (`root > div > reactive > b`), as the h() walk spells them; in
  // production they keep the bare `slot` prefix.
  const slotPath = process.env.NODE_ENV !== 'production' ? compiledParentPath(parent) : 'slot'
  // MARKER-LESS REGION — the slot was its element's SOLE child, so
  // runtime-server elided the `<!--$-->` pair and the extent is the parent's
  // entire child list. See `_mountSlot` for why a `null` open provably means
  // SOLE rather than merely last.
  if (open === null) {
    // A `_setChild` region (#4599) is claimed by identity: only `_setChild`
    // hands over an element the verifier marked (a template-empty one).
    const region = _takeParked(parent)
    return region === undefined
      ? hydrateWholeList(children, parent, slotPath, false)
      : claimRegion(children, parent as Element, region as Node, slotPath)
  }
  // A PARKED mid range (see `PARKED_RANGE` in template.ts): the verifier moved
  // this slot's server content out so the compiled refs after it resolved
  // against the clone's one-node shape. Put it back — exactly where it was,
  // right after the open marker — and adopt it like any marked range.
  const parked = _takeParkedRange(open)
  if (parked !== null) parent.insertBefore(parked, open.nextSibling)
  if (typeof children === 'function') {
    return hydrateChild(children, open, parent, null, slotPath)[0]
  }
  // Locate the range end (depth-aware — accessor ranges nest).
  const close = findMatchingClose(open)
  if (close === null) {
    // No range to adopt (shouldn't reach here — the verifier only admits a
    // container whose slot range is well-formed). Fall back to mounting.
    const cleanup = mountChild(children, parent, open)
    open.remove()
    return cleanup
  }
  const first = open.nextSibling
  const cursor = first === close ? null : first!.nodeType === 1 ? first : firstReal(first)
  const [cleanup, rest] = hydrateChild(children, cursor, parent, close, slotPath)
  // The range is the extent: what the walk left unclaimed before the close
  // marker is server DOM the value does not render (#4764: `[<i>]` over the
  // server's `[<b>, <b>]` kept both `<b>`s beside the client's `<i>`).
  sweepUnclaimed(parent, rest, open.nextSibling, close, rendersNothing(children) ? slotPath : undefined)
  open.remove()
  close.remove()

  return cleanup
}

/** `_ownEnd` for a step of the walk, which returns the next cursor with its end. (Arguments run in order: the mark is read first.) */
function ownHydrated<T extends [Cleanup, ChildNode | null]>(mark: number, step: T): T {
  _ownEnd(mark, step[0])
  return step
}

/**
 * A node of ours found no node to adopt. When an async range stands at the
 * cursor, no component here has its number: the server had other components. The
 * first node takes it then, so the range and what is behind it keep their nodes.
 * Asked only then: a page where all nodes match does not pay for it.
 * A marker without a number belongs to a component: in a page of an older version
 * it can stand behind the range of another one.
 */
function hydrateInUnownedRange(
  child: VNodeChild,
  domNode: ChildNode | null,
  parent: Node,
  path: string,
): [Cleanup, ChildNode | null] | null {
  if (
    !isAsyncStartMarker(domNode) ||
    (domNode as Comment).data === ASYNC_START_MARKER ||
    findMatchingAsyncEnd(domNode as Comment) === null
  ) return null
  const range = hydrateSyncOutputInAsyncRange(child, domNode as Comment, parent, path)
  if (range[1] !== null) behindUnowned.add(range[1])

  return range
}

function hydrateChild(
  child: VNodeChild | VNodeChild[],
  domNode: ChildNode | null,
  parent: Node,
  anchor: Node | null,
  path = 'root',
): [Cleanup, ChildNode | null] {
  if (Array.isArray(child)) {
    const cleanups: Cleanup[] = []
    let cursor = domNode
    for (const c of child) {
      const [cleanup, next] = hydrateChild(c, cursor, parent, anchor, path)
      cleanups.push(cleanup)
      cursor = next
    }

    return [
      () => {
        for (const c of cleanups) c()
      },
      cursor,
    ]
  }

  if (child == null || typeof child === 'boolean') return [noop, domNode]

  if (typeof child === 'function') {
    return ownHydrated(_of.l.length, hydrateReactiveChild(child as () => VNodeChild, domNode, parent, anchor, path))
  }

  // TEXT by the shared child-text rule: any primitive (`true` and a bigint
  // included; this branch used to admit only strings and numbers, so a `true`
  // fell through to the VNode walk, claimed nothing, and its server text was
  // swept) and any object that is not a VNode/NativeItem (a `Date`).
  if (!_isVNodeLike(child)) {
    const expected = typeof child === 'string' ? child : domText(textValue(child))
    // Empty static text: SSR emitted NOTHING for it, so there is no node to
    // adopt. Insert the empty text node the client renderer would have
    // created (DOM parity) at the CURSOR — consuming nothing keeps every
    // following sibling aligned.
    if (expected === '') {
      const tn = document.createTextNode('')
      parent.insertBefore(tn, domNode ?? anchor)
      return [() => detachNode(tn), domNode]
    }
    // EXPLICIT whitespace: the cursor has already walked past the server's
    // whitespace node (see `skippedWhitespaceBefore`), so this vnode claims it
    // from behind. Only when the cursor is not itself a text node that carries
    // this text (a MERGED node such as ' x' is found at the cursor and handled
    // by the prefix branch below, never both).
    if (
      isWhitespaceOnly(expected) &&
      !(domNode?.nodeType === Node.TEXT_NODE && (domNode as Text).data.startsWith(expected))
    ) {
      const ws = skippedWhitespaceBefore(domNode, parent, anchor)
      if (ws !== null && ws.data.startsWith(expected)) {
        // The cursor stays where it is — it is already past this node. A longer
        // node (adjacent whitespace vnodes merged by the parser) is split so the
        // remainder stays claimable by the next whitespace vnode.
        if (ws.data.length > expected.length) {
          ws.splitText(expected.length)
        }
        claimedWhitespace.add(ws)
        return [() => detachNode(ws), domNode]
      }
    }
    if (domNode?.nodeType === Node.TEXT_NODE) {
      const data = (domNode as Text).data
      if (data === expected) {
        const tns = domNode.nextSibling
        return [
          () => detachNode(domNode as Text),
          tns !== null && tns.nodeType === 1 ? tns : firstReal(tns),
        ]
      }
      // MERGED adjacent text: the HTML parser joins text-producing siblings SSR
      // emitted back-to-back ('23' + 'hello' parses as ONE '23hello' node). Adopt
      // exactly this child's prefix via splitText — the remainder stays at the
      // cursor for the NEXT sibling. Prefix matching is exact by construction
      // (the SSR output came from the same tree), not a heuristic.
      if (data.startsWith(expected)) {
        const rest = (domNode as Text).splitText(expected.length)
        return [() => detachNode(domNode as Text), rest]
      }
      // Genuine content mismatch (server/client divergence). REPLACE the
      // stale node and advance past it, exactly as the reactive twin
      // (`hydrateReactiveText`) does twelve lines down — `data` does not even
      // START with `expected`, so this is not the merged-adjacent-text case
      // handled above and no later sibling can legitimately claim it. Leaving
      // it at the cursor made the NEXT sibling mismatch against a text node
      // and mount a second copy of itself, so `['fresh', <b/>]` over
      // `['stale', <b/>]` lost the server `<b>`'s identity (it was swept at the
      // boundary instead of adopted). Advancing hands that `<b>` to the sibling
      // it belongs to.
      warnHydrationMismatch('text', expected, data, `${path} > text`)
      const after = nextReal(domNode)
      const tn = document.createTextNode(expected)
      parent.insertBefore(tn, domNode)
      domNode.remove()

      return [() => detachNode(tn), after]
    }
    const inRange = isWhitespaceOnly(expected) ? null : hydrateInUnownedRange(child, domNode, parent, path)
    if (inRange !== null) return inRange
    warnHydrationMismatch('text', 'TextNode', domNode?.nodeType ?? 'null', `${path} > text`)
    // Recover AT THE CURSOR (not at the parent-level anchor) so sibling
    // order survives the mismatch.
    const tn = document.createTextNode(expected)
    parent.insertBefore(tn, domNode ?? anchor)
    refused = domNode

    return [() => detachNode(tn), domNode]
  }

  if (_isNativeItem(child)) {
    const ownerFrame = _openOwnerFrame()
    try {
      const step = hydrateNative(child, domNode, parent, anchor, path)
      _leaveOwnerFrame(ownerFrame)

      return step
    } catch (err) {
      // It is caught like a component that throws here, as `mountNative` does.
      _abandon(parent, ownerFrame)
      if (dispatchToErrorBoundary(err)) return [noop, domNode]
      throw err
    }
  }

  return hydrateVNode(child, domNode, parent, anchor, path)
}

/**
 * NativeItem — output of the compiler's `_tpl()` fast path. `_tpl` HAS a true
 * hydration mode: armed with a target and approved by the verifier, its bind
 * runs against the LIVE server node (adoption). During the hydration walk
 * `_tpl` additionally DEFERS its build (template.ts): the item arrives here
 * lazy, and `__adoptAt` arms THIS cursor — the server node the item actually
 * corresponds to — before building. That is what lets every compiled region
 * in an h() children array adopt at its own position instead of the first
 * `_tpl` in the evaluation window consuming the component root's one-shot
 * arm. A build that cannot adopt (verify bail, non-element cursor, multi-root
 * template) produces a clone, and the swap below keeps the final DOM correct.
 */
function hydrateNative(
  child: NativeItem & VNodeChild,
  domNode: ChildNode | null,
  parent: Node,
  anchor: Node | null,
  path: string,
): [Cleanup, ChildNode | null] {
  // Not taken before this: the range hydrates the same item.
  const inRange = domNode?.nodeType === 1 ? null : hydrateInUnownedRange(child, domNode, parent, path)
  if (inRange !== null) return inRange
  // The parent decides the namespace of a tag HTML shares with SVG (#5285), as it did for the server's node.
  const taken = _take(child, parent)
  if (!_isNativeItem(taken)) return hydrateVNode(taken, domNode, parent, anchor, path)
  const native: NativeItem & Partial<Pick<DeferredNativeItem, '__deferred' | '__adoptAt'>> = taken
  if (native.__deferred === true && domNode?.nodeType === 1) {
    // Deferred `_tpl` meeting its real cursor: adopt HERE. On success
    // `native.el` IS `domNode` and the adopted arm below keeps it in place;
    // on a verify bail the build produced a clone and the swap arm below
    // replaces the server node — the historical fallback.
    native.__adoptAt!(domNode as Element)
  }
  const next = domNode ? nextReal(domNode) : null
  // Swap fallback (below): for a deferred item whose cursor was not an
  // element (or whose adoption bailed), this read is what triggers the lazy
  // clone build — today's eager behavior, just moved to first use. Read ONCE.
  const el = native.el
  if (process.env.NODE_ENV !== 'production') warnPlaced(native, parent)
  const cleanup = () => {
    native.cleanup?.()
    detachNode(el)
  }
  if (el === domNode) {
    // ADOPTED — `_tpl` bound against this very node (target armed by
    // hydrateComponent). It is already in place; replacing it with itself
    // would detach + reattach, destroying focus/selection for nothing.
    return [cleanup, next]
  }
  if (process.env.NODE_ENV !== 'production' && el.nodeType === 1) reportSwappedTemplate(domNode, el, parent)
  if (domNode && domNode.parentNode) {
    domNode.parentNode.replaceChild(el, domNode)
  } else {
    parent.insertBefore(el, anchor)
  }

  return [cleanup, next]
}

// ─── Boundary sweep ───────────────────────────────────────────────────────────

/**
 * Remove every server node from `cursor` to the END of `parent`'s child list —
 * the DOM the vnode walk did not claim.
 *
 * `adoptReactiveRange` has swept its own extent since #3351, and the
 * tag-mismatch recovery in `hydrateElement` was written against a sibling
 * sweep that did not exist: it offers the unmatched server node to the NEXT
 * sibling (client `[<b>, <i>]` over server `[<i>]` — the `<i>` still adopts)
 * and its comment claimed "whatever no sibling claims is swept at the
 * element/root boundary". Nothing swept there. `hydrateElement` destructured
 * `[childCleanup] = hydrateChildren(...)` and DISCARDED the residual cursor;
 * `hydrateRoot` did the same with `hydrateChild`. So a tag mismatch, a static
 * text mismatch nothing downstream could claim, or simply MORE children on the
 * server than on the client left that DOM standing: `<div><b>a</b><i>a</i></div>`
 * where a fresh mount gives `<div><b>a</b></div>`. Visible, countable, and
 * carrying no handler — the same class #3466 fixed one layer in, where the
 * `<!--$-->…<!--/$-->` extent made the sweep obvious. React and Vue both delete
 * the extra hydratable nodes.
 *
 * WHY THE TAIL IS THE RIGHT EXTENT. Both call sites pass a null `anchor`, so
 * the region the walk owns runs to the closing tag (or the container's end).
 * The cursor only ever moves FORWARD and every recovery mounts AT it
 * (`parent.insertBefore(fresh, domNode ?? anchor)`), so everything before the
 * residual cursor is adopted or freshly mounted and everything from it on is
 * unclaimed. Do NOT reach for this where a live anchor terminates the region —
 * `adoptReactiveRange` has to stop at `mountReactive`'s own marker, and
 * sweeping past it detaches the boundary so the accessor can never render
 * again.
 *
 * Costs nothing in the steady state: a fully-claimed child list ends with a
 * null cursor, which is the first branch. The `parentNode` guard is for a
 * cursor a nested hydration already detached (a nested accessor removes its
 * own `$` markers as it adopts) — a walk from a detached node claims the wrong
 * chain, so decline rather than guess.
 */
/** A child that renders nothing without running code: nullish, a boolean, `''`, or an array of those. */
function rendersNothing(v: unknown): boolean {
  return v == null || typeof v === 'boolean' || v === '' || (Array.isArray(v) && v.every(rendersNothing))
}

function sweepUnclaimed(
  parent: Node,
  cursor: ChildNode | null,
  first: ChildNode | null = parent.firstChild as ChildNode | null,
  end: Node | null = contentEnd(parent),
  emptyPath?: string,
): void {
  // `first`/`end` bound a RANGE (a marked slot, an async component's range):
  // the same rule, from the range's first node to its close marker.
  if (cursor === null || cursor === end || cursor.parentNode !== parent) return
  // DEGRADE, DON'T DESTROY. If nothing at all precedes the cursor, the client
  // neither adopted nor mounted anything here — which is not a divergence, it
  // is hydration not having HAPPENED. `hydrateComponent` catches a setup throw
  // per component precisely so one broken component does not take the page
  // down: it logs, returns an unadvanced cursor, and the server's markup stays
  // visible (present, un-interactive, better than nothing). Sweeping there
  // converts that degraded page into a BLANK one, and blanking is not what
  // parity buys you — a cold mount of the same throwing component renders
  // nothing either, so the "correct" DOM here is empty and strictly less
  // useful. The same reasoning covers a root whose component legitimately
  // returns `null` over server content. Every real divergence puts the
  // client's own node before the cursor (recovery mounts AT it), so this
  // declines exactly the nothing-happened case and nothing else. The scan runs
  // only once the cursor is non-null, i.e. on the divergence path.
  //
  // `emptyPath` (#4764): the client value renders NOTHING statically (nullish,
  // a boolean, `''`, or an array of those: no function, no component), so it
  // cannot have thrown. Nothing claimed is then a real divergence: sweep it
  // and report the first server node it drops (`tag`, expected nothing).
  if (emptyPath !== undefined) {
    warnHydrationMismatch(
      'tag',
      '',
      cursor.nodeType === 1 ? (cursor as Element).localName : cursor.nodeType,
      emptyPath,
    )
  } else if (firstReal(first) === cursor) return
  clearContent(parent, cursor, end)
}

// ─── Element hydration ────────────────────────────────────────────────────────

function hydrateElement(
  vnode: VNode,
  domNode: ChildNode | null,
  parent: Node,
  anchor: Node | null,
  path = 'root',
): [Cleanup, ChildNode | null] {
  // Diagnostic path strings compound per element (root > table > tbody > tr >
  // td …) and were built UNCONDITIONALLY — thousands of growing string allocs
  // per hydration feeding GC, purely for mismatch warnings that are themselves
  // dev-rare. In production pass the parent's path ref through unchanged.
  const elPath =
    process.env.NODE_ENV !== 'production' ? `${path} > ${vnode.type as string}` : path
  domNode = skipRefused(domNode, anchor, vnode.type as string, true)

  // Check if existing DOM node matches. `localName`, never `tagName.toLowerCase()`:
  // the HTML parser case-adjusts SVG names (`linearGradient`, `clipPath`,
  // `foreignObject`, `feGaussianBlur`, …), so a lowercased SVG tag can never
  // equal its vnode type. For HTML elements the two are identical (#4439).
  if (
    domNode?.nodeType === Node.ELEMENT_NODE &&
    (domNode as Element).localName === vnode.type
  ) {
    const el = domNode as Element

    // Attach props (events + reactive effects); static attrs are already in the
    // SSR DOM. `<select value>` is deferred until after children hydrate (PZ-09):
    // a child hydration mismatch can re-mount the options, so applying value
    // after `hydrateChildren` guarantees the assignment sees the FINAL list.
    //
    // `dangerouslySetInnerHTML` (the other hydration-special prop, PZ-09's
    // sibling): the server children ARE the parse of `__html`, so the first
    // write must be SKIPPED, not deferred — mark the element and let the
    // shared sink (`applyDangerousHtml`) consume the mark. A plain `skipKey`
    // cannot express this: the getter/accessor form still needs its
    // `renderEffect` to RUN (to subscribe) — only its first application may
    // skip; later runs write normally. Guarded on empty vnode children: the
    // children-alongside-innerHTML shape is broken either way and keeps
    // today's behavior. The vnode child walk below leaves the server children
    // untouched (empty children ⇒ no cursor walk, no sweep).
    const isSelect = vnode.type === 'select'
    if (
      'dangerouslySetInnerHTML' in vnode.props &&
      (vnode.children === undefined || vnode.children.length === 0)
    ) {
      _markAdoptedHtmlEl(el)
    }
    const propCleanup = applyProps(el, vnode.props, isSelect ? 'value' : undefined)

    // Hydrate children. A SOLE accessor child owns the element's whole child
    // list (SSR elided its markers — see `soleAccessorChild`), so it bypasses
    // the cursor walk entirely. Otherwise: fast path — an ELEMENT first-child
    // is always "real" (firstReal returns it untouched), skipping the scan for
    // the dominant case.
    const sole = soleAccessorChild(vnode.children)
    let childCleanup: Cleanup
    if (sole) {
      childCleanup = _ownEnd(_of.l.length, hydrateSoleAccessorChild(sole, el, elPath))
    } else {
      const fc = el.firstChild as ChildNode | null
      const firstChild = fc !== null && fc.nodeType === 1 ? fc : firstReal(fc)
      const kids = vnode.children ?? []
      const residual = hydrateChildren(kids, firstChild, el, contentEnd(el), elPath)
      childCleanup = residual[0]
      // ELEMENT BOUNDARY SWEEP. The closing tag is the extent — see
      // `sweepUnclaimed`. Gated on the walk having actually walked: with NO
      // vnode children the cursor is still the element's FIRST child, and
      // "nothing was claimed" is then indistinguishable from "a prop owns this
      // content" — `innerHTML` (written by `applyProps` just above, so the
      // sweep would delete the client's own sanitized output) and an adopted
      // `dangerouslySetInnerHTML` (whose server children ARE the payload) are
      // both that shape. A childless vnode over server children therefore
      // keeps today's behavior; the sweep is for divergence INSIDE a walked
      // child list, which is where every reported cell lives.
      if (kids.length > 0) sweepUnclaimed(el, residual[1], undefined, undefined, rendersNothing(kids) ? elPath : undefined)
    }

    // The cleanup slots are statically known (props / children / select-value /
    // ref) — compose the disposer over locals instead of allocating + pushing a
    // cleanups array per element (~1 array + N pushes for every hydrated
    // element; the dominant td/tr case carries only childCleanup [+propCleanup]).
    const valueCleanup =
      isSelect && 'value' in vnode.props ? applySelectValueProp(el, vnode.props) : null

    // Set ref
    const ref = vnode.props.ref as RefProp<Element> | undefined
    if (ref) {
      if (typeof ref === 'function') ref(el)
      else ref.current = el
    }

    const cleanup = () => {
      releaseRef(ref)
      if (propCleanup) propCleanup()
      childCleanup()
      if (valueCleanup) valueCleanup()
      detachNode(el)
    }

    // Fast path: an ELEMENT next-sibling is always "real" — skip the scan.
    const ns = domNode.nextSibling

    return [cleanup, ns !== null && ns.nodeType === 1 ? ns : firstReal(ns)]
  }

  const inRange = hydrateInUnownedRange(vnode, domNode, parent, path)
  if (inRange !== null) return inRange

  // Mismatch — fall back to fresh mount.
  const actual =
    domNode?.nodeType === Node.ELEMENT_NODE
      ? (domNode as Element).localName
      : (domNode?.nodeType ?? 'null')
  warnHydrationMismatch('tag', vnode.type, actual, elPath)
  // Mount AT THE CURSOR, not at the parent-level anchor — the same fix the
  // text paths above already carry. `anchor` is the END of the parent's child
  // list for an element (hydrateElement passes null), so recovering there
  // APPENDS: a tag mismatch in the middle of a list silently moved the
  // client's node to the end and reordered everything after it, while every
  // node-level assertion still passed.
  const cleanup = mountChild(vnode, parent, domNode ?? anchor)
  refused = domNode
  // The server node is deliberately NOT removed here: it is offered to the
  // NEXT sibling, which frequently adopts it (client [<b>, <i>] against
  // server [<i>] — the <i> still matches). Whatever no sibling claims is swept
  // by `sweepUnclaimed` at the enclosing element's closing tag or the
  // hydration root's container, which is where the extent is known. That sweep
  // is what makes this offer safe; it did not exist until #3505, so an
  // unclaimed node simply stayed (`<div><b>a</b><i>a</i></div>` where a fresh
  // mount gives `<div><b>a</b></div>`).
  return [cleanup, domNode]
}

// ─── Children hydration ───────────────────────────────────────────────────────

function hydrateChildren(
  children: VNodeChild[],
  domNode: ChildNode | null,
  parent: Node,
  anchor: Node | null,
  path = 'root',
): [Cleanup, ChildNode | null] {
  if (children.length === 0) return [noop, domNode]

  // Single-child fast path — avoids cleanups array allocation
  if (children.length === 1) {
    return hydrateChild(children[0] as VNodeChild, domNode, parent, anchor, path)
  }

  const cleanups: Cleanup[] = []
  let cursor = domNode
  for (const child of children) {
    // Asked for each child: one before it can open a Portal in `parent`, and the rest stays in front of that.
    const [cleanup, next] = hydrateChild(child, cursor, parent, anchor ?? contentEnd(parent), path)
    cleanups.push(cleanup)
    cursor = next
  }

  return [
    () => {
      for (const c of cleanups) c()
    },
    cursor,
  ]
}

// ─── Component hydration ──────────────────────────────────────────────────────

/**
 * Enter/leave a synchronous hydration walk. Two flags move together: the
 * renderer's own (`_tpl` defers its build so compiled regions adopt at their
 * cursor) and core's (`<Suspense>` renders its child, not its fallback, over
 * server content). Returns the previous state for the caller to RESTORE —
 * never reset to a constant: walks nest (islands, deferred lazy ranges).
 *
 * Every walk entry and exit (the root, a deferred lazy's and an async
 * component's continuation) also empties `refused`: a refusal is consumed by
 * the very next sibling, never across a walk boundary, so no walk can leave a
 * detached server node pinned in it (#4764).
 *
 * `expected`: whether this walk is in content that browser state picked (see
 * `expecting`). A page of its own starts without, a part that hydrates later
 * goes on with what the walk that left it had.
 */
function setHydrating(v: boolean, expected = _expected.on): boolean {
  refused = null
  _expected.on = expected
  _setSuspenseHydrating(v)
  return _setHydrationActive(v)
}

/**
 * The settle promise of a lazy component whose content is not available yet
 * (and this place's own view of that load, where the lazy offers one), or
 * `null`. Keyed on the lazy PROTOCOL (`__load` plus `__pending`, defaulting
 * to `__loading`) rather than on `lazy`'s identity, so the compat lazies and
 * `defineAsyncComponent` are covered by the same code path the SSR renderers
 * use to wait for them.
 */
function pendingLazyContent(type: unknown): PendingLazy | null {
  if (typeof type !== 'function') return null
  const lazy = type as Partial<LazyComponent>
  if (typeof lazy.__load !== 'function') return null
  const pending = lazy.__pending ?? lazy.__loading

  if (typeof pending !== 'function' || !pending()) return null
  const settled = lazy.__load()
  const view = lazy.__view?.()
  // Asked now, so that it is this load whose failure it shows.
  view?.()

  return { settled, view }
}

interface PendingLazy {
  settled: Promise<void>
  view: ReturnType<NonNullable<LazyComponent['__view']>> | undefined
}

/** The `<!--/$-->` closing the range opened by `open`, depth-aware (accessors nest). */
function findRangeClose(open: Comment): Comment | null {
  let depth = 0
  for (let n: ChildNode | null = open.nextSibling; n; n = n.nextSibling) {
    if (n.nodeType !== Node.COMMENT_NODE) continue
    const d = (n as Comment).data
    if (d === '$') depth++
    else if (d === '/$') {
      if (depth === 0) return n as Comment
      depth--
    }
  }

  return null
}

/**
 * A component that goes takes its server range with it, markers included. What
 * it hydrated has removed its own nodes by then. What it has not hydrated yet
 * (its data or chunk is on the way, or failed) belongs to nobody else.
 */
function removeRange(start: Comment, end: Comment, detach: (node: ChildNode) => void = detachNode): void {
  if (start.parentNode !== end.parentNode) return
  for (let n: ChildNode | null = start; n; ) {
    const next: ChildNode | null = n === end ? null : n.nextSibling
    detach(n)
    n = next
  }
}

/**
 * HYDRATION OF A STILL-LOADING LAZY — keep the server's nodes, hydrate them
 * when the chunk lands.
 *
 * The server waits for every lazy (`__load`) before rendering it, so its HTML
 * carries the real content, bracketed `<!--$-->…<!--/$-->` by the lazy's
 * reactive output. On the client the chunk may not have landed when the walk
 * reaches it. Running the component now renders NOTHING, which drops the range
 * and rebuilds it later: identity, focus and typed input lost, and a visible
 * flash. So this does not run it at all. It advances the parent's cursor past
 * the range (the server nodes stay exactly where they are), and once `__load()`
 * settles it hydrates the component against that range — within the context
 * OWNER captured here, so `useContext()` resolves the same providers it would
 * have during the walk (the technique deferred island hydration uses).
 *
 * This is NOT the "keep the range and adopt when content appears later"
 * variant `adoptReactiveRange` rejects: that one cannot tell "not ready yet"
 * from "renders nothing". Here the lazy protocol IS that oracle — a component
 * reporting `__loading()` has, by contract, content still to come.
 *
 * Whatever the eventual render does not claim (a failed chunk, a divergent
 * render) is swept, so a failure costs the adoption and never leaves dead
 * server DOM standing.
 */
function hydrateDeferredLazy(
  vnode: VNode,
  open: Comment,
  close: Comment,
  { settled, view }: PendingLazy,
  path: string,
): [Cleanup, ChildNode | null] {
  // `null` once unmounted: a chunk that never arrives must not keep the page.
  let underOwners: ReturnType<typeof _captureOwners> | null = _captureOwners()
  let inner: Cleanup | null = null
  // The walk needs the range: unmounted by what it builds, the end waits for it.
  let walking = false
  const expected = _expected.on
  settled.then(() => {
    const parent = open.parentNode
    if (underOwners === null || parent === null) return
    const outside = _expected.on
    const prev = setHydrating(true, expected)
    walking = true
    try {
      underOwners(() => {
        // The load failed: show that failure, also where another place on the
        // page got it first. Rendering the lazy again would load it again.
        const failed = view?.()
        const shown = typeof failed === 'object' && failed !== null ? failed : vnode
        // The range may have moved since the walk (a `<For>` row): what is behind it is asked now.
        ;[inner] = _call(_rootAt(parent), () =>
          hydrateComponent(shown, open, parent, close.nextSibling, `${path}:lazy`),
        )
      })
    } finally {
      setHydrating(prev, outside)
      walking = false
      // Unmounted while it was built: nobody else will end it.
      if (underOwners === null) inner?.()
    }
    // A successful adoption consumes both markers; one still standing means
    // the render did not claim the range. Drop it rather than leave server
    // nodes with no bindings behind. No teardown is running here, and the range
    // may be parked by a `<Suspense>`: `detachNode` leaves that alone.
    removeRange(open, close, (n) => n.remove())
  })
  const after = close.nextSibling

  return [
    () => {
      underOwners = null
      if (walking) return
      inner?.()
      removeRange(open, close)
    },
    after ? firstReal(after) : null,
  ]
}

/**
 * Dev only: `hydrateChild` for a component's output, then register the
 * component with devtools (after its subtree, before its onMount — the order
 * `mountComponent` uses). `el` is the first element of the range the component
 * claimed, `[domNode, end)`, when the walk adopted server nodes; that path
 * reads no `previousSibling` (a `<For>` of component rows would pay one per
 * row; `hydrate-for-block-single-scan.test.tsx` pins zero). With no server
 * node, the range starts after the node that preceded the insertion point.
 * When the walk claimed nothing because a mismatch MOUNTED fresh content (the
 * fresh nodes go right before the cursor, which stays the range end) or
 * replaced the cursor, the node just before the end is the component's root
 * when it is an element — exact for the common single-root component.
 */
function devHydrateRegistered(
  scope: EffectScope,
  owner: EffectScope | null,
  name: string,
  output: VNodeChild,
  domNode: ChildNode | null,
  parent: Node,
  anchor: Node | null,
  path: string,
): [Cleanup, ChildNode | null] {
  const before = domNode === null ? (anchor !== null ? anchor.previousSibling : parent.lastChild) : null
  const result = hydrateChild(output, domNode, parent, anchor, path)
  // The range ends at `next`; with no `next` it ends at `anchor` while that is
  // a later sibling (a mount hole passes its cursor as both domNode and anchor).
  const next = result[1]
  const end = next ?? (anchor !== null && anchor !== domNode && anchor.parentNode === parent ? anchor : null)
  let el: Element | null
  if (domNode !== null && domNode !== next && domNode.parentNode === parent) el = _devFirstElementIn(domNode, end)
  else if (domNode === null) {
    el = _devFirstElementIn(before !== null && before.parentNode === parent ? before.nextSibling : parent.firstChild, end)
  } else {
    const last = end !== null ? end.previousSibling : parent.lastChild
    el = last !== null && last.nodeType === 1 ? (last as Element) : null
  }
  _devRegisterScope(scope, owner, name, el)

  return result
}

/**
 * Hydrate a component's SYNCHRONOUS client output against the
 * `<!--$pas-->…<!--$pae-->` range the server emitted because the same component
 * was ASYNC there (see the call site in `hydrateComponent`).
 *
 * The range is the extent: the walk starts at the first real node inside the
 * start marker and is bounded by the matching end marker (`anchor`), whatever
 * it leaves unclaimed inside the range is swept (as `sweepUnclaimed` does at a
 * closing tag), and the parent's cursor continues after the end marker. The
 * markers stay in the DOM while the component lives — a later walk over the
 * same parent sees the same structure — and are removed with it.
 *
 * A client output of `null` claims nothing: the server range is left standing
 * (the same "degrade, don't destroy" policy as `sweepUnclaimed`) but the
 * parent's siblings still hydrate against their own nodes.
 */
function hydrateSyncOutputInAsyncRange(
  output: VNodeChild,
  start: Comment,
  parent: Node,
  path: string,
): [Cleanup, ChildNode | null] {
  const end = findMatchingAsyncEnd(start) as Comment
  const first = firstReal(start.nextSibling)
  const innerStart = first === end ? null : first
  let childCleanup: Cleanup = noop
  if (output != null) {
    const [cleanup, next] = hydrateChild(output, innerStart, parent, end, path)
    childCleanup = cleanup
    // Range-bounded sweep: everything from the residual cursor up to the end
    // marker is server DOM the client did not claim. Declined when nothing
    // precedes the cursor inside the range — the client neither adopted nor
    // mounted anything, i.e. hydration did not happen (`sweepUnclaimed`'s rule).
    sweepUnclaimed(parent, next, start.nextSibling, end)
  }
  const after = end.nextSibling

  return [
    () => {
      childCleanup()
      removeRange(start, end)
    },
    after ? firstReal(after) : null,
  ]
}

function hydrateComponent(
  vnode: VNode,
  domNode: ChildNode | null,
  parent: Node,
  anchor: Node | null,
  path = 'root',
): [Cleanup, ChildNode | null] {
  // A lazy whose content has not loaded, over a server range for it: keep the
  // range and hydrate it when the chunk lands (see `hydrateDeferredLazy`).
  const loading = pendingLazyContent(vnode.type)
  if (loading !== null && domNode?.nodeType === Node.COMMENT_NODE && (domNode as Comment).data === '$') {
    const close = findRangeClose(domNode as Comment)
    if (close !== null) return hydrateDeferredLazy(vnode, domNode as Comment, close, loading, path)
  }

  // Owner chain — mirrors mount.ts so `useContext()` resolves up the tree
  // during hydration too, including the LAZY owner: `scope` becomes the owner
  // only on the setup's first `provide()`; the owner is restored to
  // `prevOwner` on every exit.
  const prevOwner = getContextOwner()
  // RESTORED on every exit, never reset to null: a component can mount while
  // another scope is current (inside a parent's onMount via a signal write
  // that flips a <Show>, inside a <For> row's collector, inside a parent's
  // compiled template), and nulling it there left everything that scope's
  // owner created afterwards with no owner — never disposed.
  const prevScope = _currentScope()
  const scope = effectScope()
  scope._parent = prevOwner
  const prevPending = _swapPendingOwner(scope)
  const prevLate = process.env.NODE_ENV !== 'production' ? _devEnterLate(prevPending) : false
  setCurrentScope(scope)
  // Error-path owner of the template bindings this setup and hydration build —
  // see `mountComponent`.
  const ownerFrame = _openOwnerFrame()

  let subtreeCleanup: Cleanup = noop
  const mountCleanups: Cleanup[] = []
  let nextDom: ChildNode | null = domNode

  // Function.name is always a string per spec; || handles empty string, avoids uncoverable ?? branch
  const componentName = ((vnode.type as ComponentFn).name || 'Anonymous') as string
  // Devtools identity (dev only), BEFORE setup + children so a child resolves
  // this component as its parent through the owner chain — the same map
  // `mountComponent` uses, so a component mounted under this one later does too.
  // Every devtools step below is a dev-gated statement or ternary with no
  // local, so production output is byte-identical to a build without them.
  if (process.env.NODE_ENV !== 'production') _devNameScope(scope, componentName)
  // The owner stays the parent's (dev: its contextless alias — see `devSetupOwner`).
  if (process.env.NODE_ENV !== 'production') setContextOwner(devSetupOwner(prevOwner, _devScopeIdOf(scope)))
  // Same builder as mountComponent — children merged by descriptor copy, then
  // `_rp` thunks become getters — so a forwarded getter prop stays live here too.
  let output: VNodeChild
  let hooks: LifecycleHooks
  // Compiled-template ADOPTION (component-root fast path). A component whose
  // body is a static DOM subtree returns a `_tpl()` NativeItem. Arm the
  // one-shot target with this component's SSR cursor so a root `_tpl` whose
  // tag MATCHES binds against the existing nodes eagerly (the historical
  // path). A `_tpl` whose tag does NOT match — a child evaluated as an h()
  // argument before the root exists — leaves the arm untouched and DEFERS
  // (template.ts): it adopts later, at its own cursor, when `hydrateChild`'s
  // walk reaches it. The verifier is all-or-nothing BEFORE mutation, so a
  // non-matching template still falls through to the clone.
  const adoptTarget = domNode !== null && domNode.nodeType === 1 ? (domNode as Element) : null
  if (adoptTarget !== null) _setTplAdoptTarget(adoptTarget)
  try {
    // Built inside the try, exactly as `mountComponent` does: the catch below
    // restores every frame set above, so a throwing props builder is contained.
    output = _call(_at(parent), () => _runHooked(vnode.type as ComponentFn, componentProps(vnode)))
    hooks = _takeHooks()
  } catch (err) {
    if (adoptTarget !== null) _setTplAdoptTarget(null)
    setCurrentScope(prevScope)
    setContextOwner(prevOwner)
    exitPendingOwner(prevPending, prevLate)
    _abandon(parent, ownerFrame)
    scope.dispose()

    console.error(`[Pyreon] Error hydrating component <${componentName}>:`, err)
    reportError({
      component: componentName,
      phase: 'setup',
      error: err,
      timestamp: Date.now(),
      props: vnode.props as Record<string, unknown>,
    })
    dispatchToErrorBoundary(err, true)

    return [noop, domNode]
  }
  // Disarm unconditionally: a component that produced no root `_tpl` must not
  // leave a live target for an unrelated later call.
  if (adoptTarget !== null) _setTplAdoptTarget(null)
  setCurrentScope(prevScope)
  // Setup returned: a `provide()` from here on is late (dev warning).
  if (process.env.NODE_ENV !== 'production') _devOwner!.late = true

  try {

  // Register onUpdate hooks with the scope
  if (hooks.update) {
    for (const fn of hooks.update) scope.addUpdateHook(fn)
  }

  // A throw while hydrating the subtree is contained exactly as
  // `mountComponent` contains one while mounting it: this component's scope
  // stops, the owner is restored, the error goes to the nearest boundary (or
  // is logged) and the walk continues. Escaping instead left the root with
  // no cleanup to return (siblings' effects could never be disposed) and the
  // context owner pointing at this dead component.
  try {
    const start = asyncStartAt(domNode)
    if (output instanceof Promise) {
      // See `mountComponent`: this scope if the setup provided, else the parent's,
      // and `null` once unmounted.
      let underOwners: ReturnType<typeof _captureOwners> | null = _captureOwners()
      // Async component hydration. SSR wraps the awaited output in `<!--$pas-->` /
      // `<!--$pae-->` sentinels, so we find the matching end marker (depth-tracked
      // for nesting), snapshot the bounded DOM range, advance the parent's sibling
      // cursor past it synchronously, then await and hydrate the resolved VNode
      // against that range — wiring events, lifecycle and subscriptions on every
      // node in the subtree.
      //
      // Without markers (older runtime-server) we leave the SSR DOM standing
      // unhydrated and warn in dev.
      let resolvedCleanup: Cleanup = noop
      // The walk needs the range: unmounted by what it builds, the end waits for it.
      let walking = false
      const expected = _expected.on

      const startMarker = start
      const endMarker = startMarker && findMatchingAsyncEnd(startMarker)
      const rangeStart = startMarker && startMarker.nextSibling

      // The body's code after an `await` builds its templates once the walk
      // has ended; keep `_tpl` deferring until the `.then` below has hydrated
      // them against the range (#4353). Released on every settle path and on
      // unmount.
      let releaseDeferral: () => void = noop
      if (startMarker && endMarker) {
        // Advance the parent's DOM cursor PAST the end marker — synchronous,
        // so the parent's hydration loop continues normally for siblings.
        nextDom = endMarker.nextSibling
        releaseDeferral = _holdTplDeferral()
      } else {
        // Markers missing — fall back to "do not touch SSR DOM" behaviour. Nothing
        // tells where its content ends, so what stands behind this component is
        // mounted new: compared with the content, it would take the place of it.
        // Behind a range that was nobody's, the content was in that range.
        if (domNode !== null && !behindUnowned.has(domNode)) nextDom = null
        if (process.env.NODE_ENV !== 'production') {
          console.warn(
            `[Pyreon] Hydration: async component <${componentName}> SSR markers ` +
              'not found. Reactivity for this subtree will NOT be attached. ' +
              'Ensure `@pyreon/runtime-server` is on the version that emits ' +
              '<!--$pas-->/<!--$pae--> around awaited component output.',
          )
        }
      }

      output
        .then((resolved) => {
          const owners = underOwners
          if (owners === null) return
          // Where the range is now: an enclosing `<Suspense>` may have parked it.
          const live = endMarker?.parentNode
          if (resolved == null || !live) {
            releaseDeferral()
            return
          }
          try {
            // Hydrate the resolved subtree against the SSR DOM range.
            // `anchor = endMarker` bounds the sibling walk; hydrateChild
            // returns when it has consumed the range or hit the end marker.
            //
            // The microtask runs outside the synchronous walk, so re-enter the
            // walk's ambient state exactly as `hydrateDeferredLazy` does:
            //  - the owner the setup left (this component's scope if it
            //    provided before its first await, else the parent's), so the
            //    subtree's `useContext()` sees the ancestors' providers and
            //    what this component provided (#4377);
            //  - the hydrating flag: without it a `<Suspense>` in the subtree
            //    renders its fallback over the server content of a still-loading
            //    lazy child (and later remounts it), and a compiled `_tpl` builds
            //    eagerly instead of adopting at its cursor.
            const outside = _expected.on
            const prev = setHydrating(true, expected)
            walking = true
            try {
              const [childCleanup] = owners(() =>
                _call(_rootAt(live), () =>
                  hydrateChild(resolved as VNodeChild, rangeStart, live, endMarker, `${path}:async`),
                ),
              )
              resolvedCleanup = childCleanup
            } finally {
              setHydrating(prev, outside)
              releaseDeferral()
              walking = false
              // Unmounted while it was built: nobody else will end it.
              if (underOwners === null) {
                resolvedCleanup()
                removeRange(startMarker as Comment, endMarker, (n) => n.remove())
              }
            }
          } catch (err) {
            const handled = owners(() => dispatchToErrorBoundary(err))
            if (!handled && process.env.NODE_ENV !== 'production') {
              console.error(
                `[Pyreon] <${componentName}> threw during async hydration:`,
                err,
              )
            }
          }
        })
        .catch((err) => {
          releaseDeferral()
          if (underOwners === null) return
          const handled = underOwners(() => dispatchToErrorBoundary(err))
          if (!handled && process.env.NODE_ENV !== 'production') {
            console.error(
              `[Pyreon] <${componentName}> async hydration rejected:`,
              err,
            )
          }
        })

      if (process.env.NODE_ENV !== 'production') {
        _devRegisterScope(scope, prevOwner, componentName, _devFirstElementIn(rangeStart, endMarker))
      }

      subtreeCleanup = () => {
        underOwners = null
        releaseDeferral()
        if (walking) return
        resolvedCleanup()
        if (startMarker && endMarker) removeRange(startMarker, endMarker)
      }
    } else if (start !== null && ownsAsyncRange(start, vnode.type as ComponentFn)) {
      // SYNC output over an ASYNC server range. The component was async on the
      // server (runtime-server wrapped its awaited output in `<!--$pas-->` /
      // `<!--$pae-->`) and sync here — `island()` is the main case: its server
      // path awaits the loader, its client path returns the bare
      // `<pyreon-island>` marker. Hydrating against the `$pas` comment itself
      // mismatches (`expected pyreon-island, got 8`) and mounts a fresh client
      // node, throwing away the server-rendered subtree. The range is the
      // component's extent, exactly as for the Promise path above: hydrate
      // inside it, then continue the parent's walk after the end marker.
      const range = hydrateSyncOutputInAsyncRange(output, start, parent, path)
      subtreeCleanup = range[0]
      nextDom = range[1]
      // Registered with devtools like every other hydrated component (the markers
      // stay in the DOM, so the range is still `[start, end)`).
      if (process.env.NODE_ENV !== 'production') {
        _devRegisterScope(
          scope,
          prevOwner,
          componentName,
          _devFirstElementIn(start.nextSibling, findMatchingAsyncEnd(start)),
        )
      }
    } else if (output != null) {
      // A `<Suspense>` delimits the range it hydrated so it can move it
      // off-screen when a descendant mounted LATER suspends it (see
      // `attachSuspenseBoundary`). The server output carries no such markers —
      // they are inserted around what the walk claimed, so parity is untouched.
      const suspenseAttach = suspenseAttachOf(vnode.type)
      const boundaryStart = suspenseAttach !== undefined ? document.createComment('suspense') : null
      if (boundaryStart !== null) parent.insertBefore(boundaryStart, domNode ?? anchor)
      const [childCleanup, next] =
        process.env.NODE_ENV !== 'production'
          ? devHydrateRegistered(scope, prevOwner, componentName, output, domNode, parent, anchor, path)
          : hydrateChild(output, domNode, parent, anchor, path)
      subtreeCleanup = childCleanup
      nextDom = next
      if (boundaryStart !== null) {
        const boundaryEnd = document.createComment('/suspense')
        // The range ends at `next`. With no `next` the walk consumed everything
        // to the parent's end, and `anchor` only delimits that end while it is
        // still a LATER live sibling. `hydrateMountHole` passes the hole's cursor
        // as both `domNode` AND `anchor` — for a trailing hole that is the node
        // the walk just started at (and range adoption may have REMOVED it), so
        // inserting before it either throws `NotFoundError` or lands the end
        // marker ahead of the content. Append in that case: a hole is trailing.
        const endRef =
          next ?? (anchor !== null && anchor !== domNode && anchor.parentNode === parent ? anchor : null)
        parent.insertBefore(boundaryEnd, endRef)
        const boundary = useContext(SuspenseBoundaryContext)
        const detach =
          boundary !== null
            ? suspenseAttach!(boundary, boundaryStart, boundaryEnd, mountChild)
            : (endContent: Cleanup) => {
                endContent()
                boundaryStart.remove()
                boundaryEnd.remove()
              }
        subtreeCleanup = () => detach(childCleanup)
      }
    }
  } catch (err) {
    // Contained: no cleanup is handed out, so release what the frame recorded
    // (and close it — left open, every later owned binding was recorded in it
    // forever), exactly as `mountComponent`'s render catch does.
    _abandon(parent, ownerFrame)
    scope.dispose()
    setContextOwner(prevOwner)
    exitPendingOwner(prevPending, prevLate)
    const handled = propagateError(err, hooks) || dispatchToErrorBoundary(err)
    if (!handled) {
      reportError({
        component: componentName,
        phase: 'render',
        error: err,
        timestamp: Date.now(),
        props: vnode.props as Record<string, unknown>,
      })
      console.error(`[Pyreon] <${componentName}> threw during hydration:`, err)
    }

    return [noop, domNode]
  }
  } catch (err) {
    // The hydration walk threw: nothing will ever receive this component's
    // cleanup, so release what it built and restore the parent owner before
    // the error continues up the walk (it propagates, as before).
    _abandon(parent, ownerFrame)
    scope.dispose()
    setContextOwner(prevOwner)
    exitPendingOwner(prevPending, prevLate)
    throw err
  }
  _closeOwnerFrame(ownerFrame)

  // A component that rendered nothing registers too, as `mountComponent` does.
  if (process.env.NODE_ENV !== 'production' && output == null) {
    _devRegisterScope(scope, prevOwner, componentName, null)
  }

  // Fire onMount hooks; effects created inside are tracked by the scope via runInScope
  if (hooks.mount) {
    for (const fn of hooks.mount) {
      try {
        let c: (() => void) | undefined
        scope.runInScope(() => {
          c = fn() as (() => void) | undefined
        })
        if (c) mountCleanups.push(c)
      } catch (err) {
        reportError({ component: componentName, phase: 'mount', error: err, timestamp: Date.now() })
      }
    }
  }

  // Subtree fully hydrated — restore the parent owner for siblings.
  setContextOwner(prevOwner)
  exitPendingOwner(prevPending, prevLate)

  // Drop an empty scope, exactly as `mountComponent` does.
  if (hooks.unmount === null && mountCleanups.length === 0 && scope._isDroppable()) {
    return [
      process.env.NODE_ENV !== 'production'
        ? () => {
            _devUnregisterScope(scope)
            subtreeCleanup()
          }
        : subtreeCleanup,
      nextDom,
    ]
  }

  const cleanup: Cleanup = () => {
    if (process.env.NODE_ENV !== 'production') _devUnregisterScope(scope)
    scope.dispose()
    subtreeCleanup()
    runUnmountHooks(hooks.unmount, componentName)
    runUnmountHooks(mountCleanups, componentName)
  }

  return [cleanup, nextDom]
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Hydrate a server-rendered container with a Pyreon VNode tree.
 *
 * Reuses existing DOM elements for static structure, attaches event listeners
 * and reactive effects without re-rendering. Falls back to fresh mount for
 * dynamic content (reactive conditionals, For lists).
 *
 * @example
 * // Server:
 * const html = await renderToString(h(App, null))
 *
 * // Client:
 * const unmount = hydrateRoot(document.getElementById("app")!, h(App, null))
 */
export function hydrateRoot(container: Element | ShadowRoot, vnode: VNodeChild): () => void {
  // Register the compiled-template adoption verifier on FIRST hydration
  // (idempotent, CALL-time — a module-load call would pin the verify/plan
  // machinery into CSR bundles that tree-shake hydrateRoot).
  _setTplAdoptVerifier(tplAdoptVerify)
  // Dev: slot and hole content hydrates through THIS walk, which reports its
  // own mismatches — so the compiled binders' adoption-report window is closed
  // for the duration (it would otherwise see h()-path text as compiled).
  _setTplHoleHydrator(
    process.env.NODE_ENV !== 'production' ? outsideAdoptionBind(hydrateMountHole) : hydrateMountHole,
  )
  _setSlotHydrator(
    process.env.NODE_ENV !== 'production' ? outsideAdoptionBind(hydrateMountSlot) : hydrateMountSlot,
  )
  // (A compiled text slot whose server content is elements adopts it through
  // this same hydrator: #4385, `parked-text.ts`.)
  // A ref or spread in an adoption build sees `_setChild` regions empty (#4599).
  _setParkHooks(_hideRegions, _settleRegions)
  // Install the devtools hook on hydration too, not just `mount()` — otherwise
  // the reactive dev overlay (Ctrl+Shift+R) + `__PYREON_DEVTOOLS__` silently
  // don't exist in SSR/hydrated apps, which is most real Pyreon apps. Idempotent
  // + dev-gated (tree-shaken in production), mirroring `mount()`.
  if (process.env.NODE_ENV !== 'production') installDevTools()
  setupDelegation(container)
  _noteServerStyles(container)
  const firstChild = firstReal(container.firstChild as ChildNode | null)
  // Hydration-active window: `_tpl` defers its build inside it so compiled
  // regions adopt at their real cursor (see template.ts). Save/RESTORE — never
  // reset to a constant — hydration roots nest (an island hydrating inside a
  // walk, a test hydrating from a mount effect). Scoped to the SYNCHRONOUS
  // walk only: async-component continuations run after this frame and keep
  // the eager (armed-or-clone) behavior.
  const outside = _expected.on
  const prevHydrationActive = setHydrating(true, false)
  // The context owner is ambient walk state too: restored with the flags, so
  // a throw that escapes the walk never leaves it pointing into the tree.
  const prevOwner = getContextOwner()
  // A root owner when none is current, exactly as `mount()` installs one and
  // stops it (see the ROOT OWNER note in index.ts).
  const rootOwner = prevOwner === null ? effectScope() : null
  if (rootOwner !== null) setContextOwner(rootOwner)
  // Dev: compiled mismatch paths are DOM ancestors up to this container.
  if (process.env.NODE_ENV !== 'production') _pushPathRoot(container)
  const prevInto = _enter(_rootAt(container))
  const mark = _of.l.length
  try {
    const stop = contentEnd(container)
    const [cleanup, residual] =
      typeof vnode === 'function'
        ? hydrateUnmarked(vnode as () => VNodeChild, firstChild, container, stop, 'root')
        : hydrateChild(vnode, firstChild, container, stop)
    // A root belongs to the handle it returns (see `mount`).
    _of.l.length = mark
    // ROOT BOUNDARY SWEEP — the container's end is the extent, exactly as a
    // closing tag is for an element (see `sweepUnclaimed`). A null/false tree
    // claims nothing and says nothing about the container, so it declines
    // rather than emptying it.
    if (vnode != null && vnode !== false) sweepUnclaimed(container, residual)

    return heldBy(container, () => {
      cleanup()
      rootOwner?.dispose()
    })
  } finally {
    _enter(prevInto)
    setHydrating(prevHydrationActive, outside)
    setContextOwner(prevOwner)
    if (process.env.NODE_ENV !== 'production') _popPathRoot(container)
  }
}

/** Dev: run a slot/hole hydrator with the compiled adoption-report window
 *  closed, restoring it after (hydration nests). */
function outsideAdoptionBind<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  return (...args: A): R => _bindWithAdoption(false, (a: A) => fn(...a), args)
}

/**
 * Dev: a compiled template that could not ADOPT its server node is swapped
 * for a client-built clone. The verifier also declines shapes it cannot prove
 * (no divergence at all), so the swap alone is not a mismatch: report the
 * first place where the server DOM and the clone actually differ, as the h()
 * walk would have — a different element is a `tag` mismatch, different text a
 * `text` one. Comments (range markers, placeholders) are ignored, and runs of
 * text separated only by comments compare as one string, since that is how
 * the server's markers split what the client renders as one node.
 */
function reportSwappedTemplate(server: ChildNode | null, client: Node, parent: Node): void {
  if (server === null || server.nodeType !== 1) {
    const actual = server === null ? 'null' : server.nodeType
    warnHydrationMismatch(
      'tag',
      (client as Element).tagName?.toLowerCase() ?? client.nodeType,
      actual,
      compiledMismatchPath(parent, (client as Element).tagName?.toLowerCase() ?? 'node'),
    )

    return
  }
  const diff = firstDomDifference(server as Element, client as Element)
  if (diff !== null) warnHydrationMismatch(diff.type, diff.expected, diff.actual, diff.path)
}

type DomItem = string | Element

/** An element's children as text runs (comments dropped, adjacent text
 *  joined, empty runs dropped) and elements. */
function domItems(el: Element): DomItem[] {
  const out: DomItem[] = []
  let text = ''
  for (let n = el.firstChild; n !== null; n = n.nextSibling) {
    if (n.nodeType === 3) text += (n as Text).data
    else if (n.nodeType === 1) {
      if (text !== '') out.push(text)
      text = ''
      out.push(n as Element)
    }
  }
  if (text !== '') out.push(text)

  return out
}

function firstDomDifference(
  server: Element,
  client: Element,
): { type: 'tag' | 'text'; expected: string; actual: string; path: string } | null {
  const tag = client.tagName.toLowerCase()
  if (server.tagName !== client.tagName) {
    return {
      type: 'tag',
      expected: tag,
      actual: server.tagName.toLowerCase(),
      path: compiledMismatchPath(server.parentNode, tag),
    }
  }
  const s = domItems(server)
  const c = domItems(client)
  for (let i = 0; i < Math.max(s.length, c.length); i++) {
    const a = s[i]
    const b = c[i]
    if (typeof b === 'string' || typeof a === 'string') {
      if (a === b) continue
      if (typeof b === 'string' && typeof a === 'string') {
        return { type: 'text', expected: b, actual: a, path: compiledMismatchPath(server, 'text') }
      }
      // Text on one side, an element (or nothing) on the other.
      return typeof b === 'string'
        ? {
            type: 'text',
            expected: b,
            actual: a === undefined ? 'null' : (a as Element).tagName.toLowerCase(),
            path: compiledMismatchPath(server, 'text'),
          }
        : {
            type: 'tag',
            expected: b === undefined ? 'null' : b.tagName.toLowerCase(),
            actual: a === undefined ? 'null' : 'text',
            path: compiledMismatchPath(server, b === undefined ? 'node' : b.tagName.toLowerCase()),
          }
    }
    if (a === undefined || b === undefined) {
      return {
        type: 'tag',
        expected: b === undefined ? 'null' : b.tagName.toLowerCase(),
        actual: a === undefined ? 'null' : a.tagName.toLowerCase(),
        path: compiledMismatchPath(server, ((b ?? a) as Element).tagName.toLowerCase()),
      }
    }
    const inner = firstDomDifference(a, b)
    if (inner !== null) return inner
  }

  return null
}
