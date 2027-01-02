/**
 * SSR Hydration — "walk-and-claim" strategy.
 *
 * hydrateRoot walks the VNode tree in parallel with the live DOM tree and:
 *
 *  - Static elements   → matched by tag position, props attached (events + reactive effects)
 *  - Static text       → existing text node reused
 *  - Accessors         → the range between `<!--$-->` and `<!--/$-->` adopted, then kept live
 *  - Components        → component fn called, output VNode matched against DOM subtree
 *  - For lists         → the rows between `<!--pyreon-for-->` markers adopted by key, those of a keyed `.map()` too
 *  - Fragment          → transparent, children matched directly
 *  - Portal            → always mounts into its target
 *
 * What does not fit is mounted at the cursor with mountChild(); what is left over goes at the end of its region
 * (`hydrateRegion`).
 */

import type { ComponentFn, LazyComponent, LifecycleHooks, NativeItem, RefProp, VNode, VNodeChild } from '@pyreon/core'
import {
  ForSymbol,
  Fragment,
  SuspenseBoundaryContext,
  useContext,
} from '@pyreon/core'
import {
  _entered,
  dispatchToErrorBoundary,
  type ErrorBoundaryRender,
  _hostVNode,
  _isFlowControl,
  _isNativeItem,
  _isVNode,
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
  type SubscriberHost,
  setContextOwner,
  setCurrentScope,
} from '@pyreon/reactivity'
import {
  _b,
  _captureRun,
  _newRun,
  _captureOwners,
  _releaseRun,
  _replayReads,
  _sampleReads,
  _currentScope,
  _devOwner,
  _swapPendingOwner,
  _closeOwnerFrame,
  _errorHandler,
  _leaveOwnerFrame,
  _of,
  _openOwnerFrame,
  _ownEnd,
  type PagePart,
} from '@pyreon/reactivity/internal'
import { setupDelegation } from './delegate'
import { heldBy } from './held'
import { suspenseAttachOf } from './suspense-boundary'
import { contentEnd, isPortalStart } from './portal-targets'
import { installDevTools } from './devtools'
import { _at, _call, _enter, _inParent, _rootAt, warnPlaced } from './child-ns'
import {
  _bindWithAdoption,
  _popPathRoot,
  _pushPathRoot,
  _expected,
  compiledMismatchPath,
  compiledParentPath,
  emptiedHint,
  warnHydrationMismatch,
} from './hydration-debug'
import {
  _devFirstElementIn,
  _devNameScope,
  _devEnterLate,
  _devRegisterScope,
  _devScopeIdOf,
  asyncFailed,
  devSetupOwner,
  endMounted,
  exitPendingOwner,
  finishComponent,
  bindPolymorphicText,
  componentProps,
  mountChild,
  mountOwned,
} from './mount'
import { enqueue, type Mounted, runMount } from './on-mount'
import type { LiveFragment } from './live-fragment'
import { domText, textChanged, textValue } from './text-value'
import { buildRowPlan, findMatchingClose, replayRowPlan } from './hydration-plan'
import { releaseRef, report } from './teardown'
import type { RowPlan } from './hydration-plan'
import {
  _abandon,
  _detachAsUnit,
  _setPendingForAdoption,
  clearBetween,
  detachNode,
  type ForAdoption,
  type ListKey,
  mountKeyedList,
  mountReactive,
  moveNode,
  rowEnd,
  runRowCallback,
  withRowScope,
} from './nodes'
import { keepsContent } from './regions'
import { _park, _takeParked } from './parked-text'
import {
  _holdServerPart,
  _installAdoption,
  _setHydrationActive,
  _setTplAdoptTarget,
  _tplAdoptDidConsume,
} from './template-adopt'
import type { DeferredNativeItem } from './template-adopt'
import { _takeParkedRange } from './slot-brands'
import { _take } from './late'
import { _markAdoptedHtmlEl, _noteServerStyles, applyProps, applySelectValueProp } from './props'
import { hintUntrackedField, withVisitorChanges } from './visitor-changes'

type Cleanup = () => void

const noop: Cleanup = () => {
  /* noop */
}

/** Of an async component while its promise is open: its hooks wait in a `Mounted` of their own. */
const NO_HOOKS = { mount: null, unmount: null }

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
 * A range for an async component where the server rendered something else, or nothing: around what stands at the cursor, in front
 * of the first node that a later child wants. That content stays until the component has something to show, and is then compared
 * with it, as in a range of the server.
 */
function newAsyncRange(domNode: ChildNode | null, parent: Node, anchor: Node | null): [Comment, Comment] {
  let end = domNode
  // Behind a range that was nobody's, the content was in that range.
  if (domNode !== null && !behindUnowned.has(domNode)) {
    while (end !== null && end !== anchor && rivals(end, '') !== Infinity) end = lastOf(end)?.nextSibling ?? null
  }
  const stop = end ?? anchor ?? contentEnd(parent)

  return [insertMarker(parent, domNode ?? stop, ASYNC_START_MARKER), insertMarker(parent, stop, ASYNC_END_MARKER)]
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
 * WHERE THE CHILDREN OF A REGION MEET THE SERVER'S CONTENT. A child takes what stands at the cursor when it fits. When it does
 * not, either the server had nothing here (the child is new: it is mounted in front and the cursor stays, `refuse`), or what
 * stands there is nobody's (the child looks for its own further on, `seek`). It is nobody's when no child behind this one wants
 * it (`rivals`), and it can be nobody's (`loose`) behind a child that was refused and behind every child that renders anything
 * between nothing and a lot (`null`, a fragment, a component).
 *
 * All of it belongs to the region the walk is in (`hydrateRegion`), and to one walk (`setHydrating`).
 */
let loose = false

/** The children of the region behind the one the walk is at: `list` from `at` on, then those of the list around it. */
interface Later {
  list: VNodeChild[]
  at: number
  outer: Later | null
}

let later: Later | null = null

/** The names no element has from the cursor on (`<li><b>`): a long list of other elements is searched once, not once for each. */
let missing = ''

/** In a mount hole: what else its element renders is known to the compiled bind only. */
const UNKNOWN: Later = { list: [[]], at: 0, outer: null }

/** The node at the cursor that a mismatch was reported for. */
let refused: ChildNode | null = null

/** Where a component that failed left the server's content, which stays (`kept`). */
let standing: ChildNode | null = null

/** The nodes of this region that stay for such components, until the region ends. */
let kept: ChildNode[] | null = null

/** Is it the root's region? Content that nothing was rendered over stays there: the container can hold more than this page. */
let atRoot = false

/** The mount hole whose last child was hydrated: the next one there stands behind a component. */
let holeAt: Node | null = null

function keep(node: ChildNode | null, end: Node | null): void {
  for (kept ??= []; node !== null && node !== end; node = node.nextSibling) kept.push(node)
}

function refuse(domNode: ChildNode | null): void {
  refused = domNode
  loose = true
}

/** Can it have rendered anything between nothing and a lot, with the cursor at `domNode`? Every other child is one item. */
function isOpen(child: VNodeChild, domNode: ChildNode | null): boolean {
  if (typeof child === 'function') return domNode === null || !opens(domNode, '$')
  if (child == null || typeof child === 'boolean' || child === '' || Array.isArray(child)) return true
  const { type } = child as Partial<VNode>

  return typeof type === 'function' || (typeof type === 'symbol' && type !== ForSymbol)
}

/** The last node of what starts at `node`: a range up to its end marker, or the node. `null` when the region ends in front of it. */
function lastOf(node: ChildNode): ChildNode | null {
  let depth = 0
  for (let n: ChildNode | null = node; n !== null; n = n.nextSibling) {
    if (n.nodeType === 8) {
      const { data } = n as Comment
      if (data === '$' || data === 'pyreon-for' || isAsyncStart(data)) depth++
      else if (data === '/$' || data === ASYNC_END_MARKER || data.startsWith('/pyreon-for')) depth--
    }
    if (depth < 1) return depth < 0 ? null : n
  }

  return null
}

/** Is it a comment that says `data`, the start of a range? */
const opens = (node: ChildNode, data: string): boolean => node.nodeType === 8 && (node as Comment).data === data

/** Is it an element of that name? */
const isNamed = (node: ChildNode | null, name: unknown): node is Element =>
  node?.nodeType === 1 && (node as Element).localName === name

/**
 * The next node from the cursor on that `fits`, a range counting as one. What stands in front of it leaves. When there is none
 * the cursor stays: the child is new. `spare`: how many more have to follow the one it takes. That node is not proven to be THIS
 * child's (the first `<b>` may be a later `<b>`'s): the walk that follows corrects what differs, as everywhere.
 */
function seek(
  domNode: ChildNode | null,
  anchor: Node | null,
  path: string,
  fits: (node: ChildNode) => boolean,
  spare = 0,
): ChildNode | null {
  let first: ChildNode | null = null
  for (let n = domNode; n !== null && n !== anchor; n = lastOf(n)?.nextSibling ?? null) {
    if (!fits(n)) continue
    first ??= n
    if (spare-- > 0) continue
    if (first !== domNode) discard(domNode, first, path)

    return first
  }

  return domNode
}

/** The element that a child renders, or `undefined` when only its render tells (a component, a list of children). */
function nameOf(child: Partial<VNode & Pick<DeferredNativeItem, '__deferred'> & { h: string }>): string | undefined {
  if (typeof child.type === 'string') return child.type

  return child.__deferred?.content.firstElementChild?.localName ?? child.h?.match(/^<([^ />]+)/)?.[1]
}

/**
 * How many later children of the region want an element of this `name`; `Infinity` when one of them wants `node`, or could. A long
 * rest is not read: every difference in a long list would read it again.
 */
function rivals(node: ChildNode, name: string): number {
  let count = 0
  for (let l = later; l !== null; l = l.outer) {
    if (l.list.length - l.at > 99) return Infinity
    for (let i = l.at; i < l.list.length; i++) {
      const child = l.list[i]
      if (child == null || typeof child === 'boolean') continue
      if (typeof child === 'function') {
        if (opens(node, '$')) return Infinity
      } else if (typeof child !== 'object') {
        if (node.nodeType === 3) return Infinity
      } else if (_isVNode(child) && child.type === ForSymbol) {
        if (opens(node, 'pyreon-for')) return Infinity
      } else {
        const other = nameOf(child as object)
        if (other === undefined || isNamed(node, other)) return Infinity
        if (other === name) count++
      }
    }
  }

  return count
}

/** `seek` for an element of that name. It takes the first one, where the later children of that name still find one each. */
function seekElement(domNode: ChildNode | null, anchor: Node | null, path: string, name: string): ChildNode | null {
  if (domNode === null || missing.includes(`<${name}>`)) return domNode
  const spare = loose ? 0 : rivals(domNode, name)
  if (spare === Infinity) return domNode
  const found = seek(domNode, anchor, path, (n) => isNamed(n, name), spare)
  if (found === domNode && spare === 0) missing += `<${name}>`

  return found
}

/** The server's nodes from `node` up to `end` are nobody's. They leave, and are reported unless nothing of them shows. */
function discard(node: ChildNode | null, end: Node | null, path: string): void {
  // Not nobody's: a component that failed keeps them.
  if (node === standing) return keep(node, end)
  let told = node === refused
  while (node !== null && node !== end) {
    const next: ChildNode | null = node.nextSibling
    if (!told && (node.nodeType === 1 || (node.nodeType === 3 && !isWhitespaceOnly((node as Text).data)))) {
      told = true
      const parent = node.parentNode as Node
      const hint =
        process.env.NODE_ENV !== 'production' && end === contentEnd(parent) && firstReal(parent.firstChild) === node
          ? emptiedHint(parent)
          : undefined
      warnHydrationMismatch('tag', '', node.nodeType === 1 ? (node as Element).localName : 3, path, hint)
    }
    node.remove()
    node = next
  }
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
  const run = _newRun()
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
    if (first !== null) return adoptReactiveRange(child, initial, el, first, stop, `${path} > reactive`)

    // SSR rendered nothing into the element — no region to adopt.
    return mountOverEmpty(child, el, stop, path)
  })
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
 * So a keyed array needs its rows in the reconciler from the start. The server
 * writes the keys of an accessor's rows (`_ssrRows` in runtime-server), and
 * each row is taken over by its key (`KeyedRows`). HTML without them (rows with
 * no key or an unusual one, an older server) mounts fresh: one server-DOM
 * discard, in the one shape where adopting costs more than it saves.
 */
function needsKeyedReconcile(value: unknown): boolean {
  if (!Array.isArray(value)) return false
  for (const v of value) {
    if (_isVNodeLike(v) && v.key != null) return true
  }

  return false
}

/** The rows of a keyed accessor, which the server wrote as those of a `<For>` (`_ssrRows` there): `props` is the accessor. */
interface KeyedRows {
  type: typeof ForSymbol
  props: () => VNode[]
}

const mountRows = (vnode: VNode | KeyedRows, parent: Node, anchor: Node | null): Cleanup =>
  typeof vnode.props === 'function' ? mountKeyedList(vnode.props, parent, anchor, mountOwned) : mountChild(vnode as VNode, parent, anchor)

/**
 * Rows written straight into a `<table>`: the parser put them in a `<tbody>` of its own, and the end of the range with
 * them. The tree has none, so it leaves. `open`: the marker of a range that has no end beside it.
 */
function unwrapRows(open: ChildNode): boolean {
  let body = open.nextSibling
  while (body && !isNamed(body, 'tbody')) body = body.nextSibling
  if (!body) return false
  while (body.firstChild) moveNode(open.parentNode!, body.firstChild, body)
  body.remove()

  return true
}

const isNothing = (value: VNodeChild): boolean => value == null || typeof value === 'boolean'

/** A compiled template is an element that does not tell its name. */
const isElementOrNothing = (value: VNodeChild): boolean =>
  isNothing(value) || _isNativeItem(value) || typeof (value as Partial<VNode>).type === 'string'

/**
 * Each value that shows something has a key, so the server wrote the keys (`_ssrRows` there). Beside a row without one, the
 * marks are those of a `<For>` among the values.
 */
const isEachKeyed = (value: VNodeChild): boolean =>
  needsKeyedReconcile(value) && (value as VNodeChild[]).every((v) => isNothing(v) || (_isVNodeLike(v) && v.key != null))

/** Take over the rows of a keyed accessor (`isEachKeyed`). `null`: the server wrote no keys. */
function adoptKeyedRows(
  child: () => VNodeChild,
  first: ChildNode | null,
  parent: Node,
  end: ChildNode | null,
  path: string,
): [Cleanup, ChildNode | null] | null {
  if (!first || !opens(first, 'pyreon-for')) return null
  const rows: KeyedRows = { type: ForSymbol, props: child as () => VNode[] }

  return hydrateVNode(rows as unknown as VNode, first, parent, end, path)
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
 * `end` ends the region: the `<!--/$-->` of a marked range, which the CALLER
 * removes together with its open marker, or, where runtime-server ELIDES the
 * pair because the accessor is its element's sole child (`soleAccessorChild`
 * there), the end of the element's content. That elision is decided from the
 * STATIC vnode shape, so both the h() path (`hydrateSoleAccessorChild`) and the
 * compiled one (`hydrateMountSlot`) come here with it.
 *
 * What differs inside is corrected by the walk; what it leaves over goes with
 * `closeRegion`, as in every other region.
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
  rangeFirst: ChildNode | null,
  end: ChildNode | null,
  path: string,
  isRoot?: boolean,
): Cleanup {
  // Keyed arrays go to the KEYED reconciler, as `mountChild`'s own dispatcher decides: `mountReactive` would mount the rows with
  // no cache per key, and every later render would build them again (see `needsKeyedReconcile`).
  if (needsKeyedReconcile(initial)) {
    const rows = isEachKeyed(initial) ? adoptKeyedRows(child, rangeFirst, parent, end, path) : null
    if (rows) return closeRegion(...rows, parent, end, path)
    // Taken note of FIRST: the mount puts its marker and content into this same parent.
    const stale: ChildNode[] = []
    for (let n = rangeFirst; n && n !== end; n = n.nextSibling) stale.push(n)
    const keyed = mountKeyedList(child as () => VNode[], parent, end, mountOwned)
    for (const n of stale) n.remove()

    return keyed
  }

  // The server saw a key in each row, and here they have none (`<li {...row}>`: a compiled template does not know it). They are
  // walked by position, like other rows without a key, so the marks leave. Only where each value is an element: else they can be
  // those of a `<For>` among the values.
  if (Array.isArray(initial) && rangeFirst && opens(rangeFirst, 'pyreon-for') && initial.every(isElementOrNothing)) {
    const open = rangeFirst
    lastOf(open)?.remove()
    rangeFirst = open.nextSibling
    open.remove()
  }

  // `mountReactive`'s own boundary, which it puts last in the region. No marker at the START (#4764): what is adopted has the
  // shape of a fresh mount (content, then the boundary), so code that counts or positions by child nodes sees the same list.
  let boundary: ChildNode | null = null
  const cleanup = mountReactive(child, parent, end, (value, p, a) => {
    if (boundary !== null) return mountOwned(value, p, a)
    boundary = a as ChildNode

    return hydrateRegion(value, rangeFirst, p, end, path, boundary, isRoot)
  })
  if (boundary === null) {
    // The first value is nothing, so nothing was mounted: the server's content goes now, not on the first change.
    boundary = (end === null ? parent.lastChild : end.previousSibling) as ChildNode
    closeRegion(noop, rangeFirst, parent, boundary, path)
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
  // Not merely behind a component: HTML that was rendered without an accessor here has no `$` of this one (#4448).
  if (domNode !== null && domNode === refused) domNode = seek(domNode, anchor, path, (n) => opens(n, '$'))
  const open =
    domNode?.nodeType === Node.COMMENT_NODE && (domNode as Comment).data === '$'
      ? (domNode as Comment)
      : null
  let end = open && findRangeClose(open)
  if (open && !end) {
    unwrapRows(open)
    end = findRangeClose(open)
  }
  const first = open?.nextSibling
  const isEmpty = isUnsent(first)
  const boundary = (source as { [EB_RENDER]?: ErrorBoundaryRender })[EB_RENDER]
  if (boundary) adoptServerFallback(boundary, open)
  if (!open || !end) return hydrateUnmarked(source, domNode, parent, anchor as ChildNode | null, path)
  const shown = (): unknown => boundary?.error.peek()
  const before = shown()
  // Its run after the error comes before the walk is back here. It shows nothing yet: the fallback is mounted once, below.
  const walked = boundary ? () => (open.parentNode && shown() !== before ? null : source()) : source
  let cleanup = isEmpty ? noop : primeAccessor(walked, parent, (child, initial) => {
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
    // Never `null`: at least `end` stands behind `open`.
    const only = open.nextSibling as ChildNode
    if (
      (typeof initial === 'string' || typeof initial === 'number' || typeof initial === 'boolean') &&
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
      return bindOwnedText(child, bound, parent)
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
    if (only !== end) return adoptReactiveRange(child, initial, parent, only, end, `${path} > reactive`)

    // General case — mount the live binding at the range position, then remove
    // the two markers. Reached with an EMPTY range, so any content the client
    // renders is a divergence (`mountOverEmpty`).
    const marker = insertMarker(parent, open, 'pyreon')

    return mountOverEmpty(child, parent, marker, path)
  })
  // A `<Suspense>` that was not sent: nothing to adopt, and no mismatch. It mounts as on a new page, with its own fallback while it
  // loads. So does an error boundary in which something failed: its fallback takes the place of all that the server wrote for it.
  if (isEmpty || shown() !== before) {
    cleanup()
    const hydrating = setHydrating(false)
    try {
      while (open.nextSibling !== end) open.nextSibling!.remove()
      cleanup = mountOwned(source, parent, open)
    } finally {
      setHydrating(hydrating)
    }
  }

  return leaveRange(open, end, cleanup)
}

/**
 * Hydrate a reactive accessor that has no range of its own: HTML of an older
 * `@pyreon/runtime-server`, or a function that is the whole page (`path` is `null`). Its
 * container is its range then, and the first range in there belongs to something inside.
 */
function hydrateUnmarked(
  source: () => VNodeChild,
  domNode: ChildNode | null,
  parent: Node,
  anchor: ChildNode | null,
  path: string | null,
): [Cleanup, ChildNode | null] {
  return primeAccessor(source, parent, (child, initial) => {
    if (initial == null || typeof initial === 'boolean') {
      const marker = insertMarker(parent, domNode ?? anchor, 'pyreon')
      const cleanup = mountReactive(child, parent, marker, mountOwned)
      return [cleanup, domNode]
    }

    if (path === null) return [adoptReactiveRange(child, initial, parent, domNode, anchor, 'root', true), null]

    if (typeof initial === 'string' || typeof initial === 'number') {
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
    const rows = isEachKeyed(initial) ? adoptKeyedRows(child, domNode, parent, anchor, path) : null

    return rows ?? adoptUnmarkedRange(child, domNode, parent, anchor, path)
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
 * the rest of the server nodes to the end of the region.
 *
 * A KEYED array whose keys the server did not write still mounts fresh, as on the
 * marked path (`needsKeyedReconcile`). With no markers its server extent is the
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
    // The boundary goes behind everything the walk claimed or put there, and never past the region's own end.
    p.insertBefore(a as ChildNode, next ?? anchor)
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
      refuse(next)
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
  refuse(domNode)

  return [dispose, domNode]
}

/** The key that the server wrote for a row. */
function keyText(raw: string): string {
  try {
    return raw.includes('%') ? decodeURIComponent(raw) : raw
  } catch {
    return raw // Not written by the server: no key of the list is the same.
  }
}

/**
 * The place of each row of the server in the browser's list (`keys`), found by
 * the text of its key. `null` in the usual case, the same rows in the same
 * order: compared row by row, and nothing is built for it. A row without a key
 * is not one of them: the update that follows then warns about it.
 */
function placesOf(keys: ListKey[], raws: string[], path: string): ((row: number) => number | undefined) | null {
  let same = 0
  while (same < raws.length && keys[same] != null && typeof keys[same] !== 'symbol' && keyText(raws[same] as string) === String(keys[same])) same++
  if (same === raws.length && same === keys.length) return null

  const texts = raws.map(keyText)
  // One that shows nothing has no key, and the server left it out.
  const shown = keys.filter((key) => typeof key !== 'symbol')
  const other = texts.findIndex((text, row) => text !== String(shown[row]))
  const differs = (browser: string, server: string): void => warnHydrationMismatch('tag', browser, server, path)
  if (shown.length === texts.length) {
    if (other >= 0) differs(`row ${String(shown[other])}`, `row ${texts[other]}`)
  } else differs(`${shown.length} rows`, `${texts.length} rows`)
  // Of two rows with one key the first one stays, as in every other update.
  const places = new Map<string, number>()
  for (const [at, key] of keys.entries()) if (!places.has(String(key))) places.set(String(key), at)

  return (row) => places.get(texts[row] as string)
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
    if (loose) domNode = seek(domNode, anchor, path, (n) => opens(n, 'pyreon-for'))
    // SSR emits a fully-bounded block for a <For>:
    //   <!--pyreon-for-->  el… xL  <!--k:KEY-->row… xM  <!--/pyreon-for:K0 … KL-1-->
    // A LEADING run of single-element rows ships bare, with their keys on the
    // closing marker; every row from the first other shape on keeps its own
    // <!--k:KEY--> marker (it may span any number of nodes). The previous
    // format — a marker before every row, plain closing marker — is the L = 0
    // case and still parses. Keyed ADOPTION: the block below rebuilds the row
    // table from both forms, finds the client's item of each row by its key (`placesOf`),
    // and hands mountFor an `adoptRows` that arms each SSR row for
    // compiled-`_tpl` adoption (plan replay for rows 2..N) or walks h()-rows
    // interpretively. When no row can be found it falls back to swap semantics
    // (mount fresh rows, remove the SSR block) — same final DOM, no
    // duplication. Pre-adoption this ALWAYS swapped; before that it mounted
    // fresh rows while LEAVING the SSR rows (every hydrated <For> duplicated
    // its list).
    if (domNode && opens(domNode, 'pyreon-for')) {
      // ONE depth-aware pass finds the matching end marker AND parses the
      // block's TOP-LEVEL rows off the <!--k:KEY--> markers (a nested <For>'s
      // k: markers belong to ITS block, not this one). A row that rendered
      // nothing is its marker alone: its first node is what ends it.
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
      // the keys kept as they were written: `placesOf` reads them.
      let end: ChildNode | null = null
      let parseOk = true
      // Row tables, parallel arrays. Rows [0, leadCount) are the block's
      // LEADING BARE rows (one element each, no per-row marker — their keys
      // travel on the closing marker, see runtime-server `isElementVNode`);
      // their "marker" is the row element itself. Rows from leadCount on are marker-delimited exactly as before.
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
        const closeRow = (): void => {
          if (!openMarker) return
          rowKeysRaw.push(openKey)
          rowMarkers.push(openMarker)
          rowFirsts.push(openFirst as ChildNode)
          rowLasts.push(prev as ChildNode)
        }
        while (cur) {
          const next: ChildNode | null = cur.nextSibling
          const type = cur.nodeType
          if (type === 8 /* comment */) {
            const d = (cur as Comment).data
            if (d.startsWith('/pyreon-for')) {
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
              closeRow()
              openKey = d.slice(2)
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
        // `prev` is the node before `end` — the final row's last node.
        if (end && parseOk) closeRow()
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
        // adopts the rows by their keys (hydrating each row's vnode against its
        // existing DOM range), and clears the block and renders afresh when there
        // is none to adopt.
        // Lazy per-<For> row plan: built from the FIRST row vnode that reaches
        // the replay hook; null = unsupported shape → interpretive walk for all
        // rows (previous behavior). `planTried` distinguishes "not built yet"
        // from "build bailed".
        // The ENTIRE adoption routine lives here (hydration side) — mountFor
        // only dispatches to adoptRows, so CSR bundles tree-shake all of it.
        let rowPlan: RowPlan | null = null
        let planTried = false
        let isHalf = false
        const before = _b.u
        const adoption: ForAdoption = {
          startMarker: domNode as Comment,
          tailMarker: end as Comment,
          adoptRows: (items, getKey, renderItem, rowParent, cache) => expecting(before, () => {
            if (!parseOk) return null
            const keys = new Array<ListKey>(items.length)
            for (let i = 0; i < keys.length; i++) keys[i] = getKey(items[i] as never)
            const placeOf = placesOf(keys, rowKeysRaw, `${path} > For`)
            const found: ListKey[] = []
            isHalf = true
            for (let i = 0; i < rowKeysRaw.length; i++) {
              const rowMarker = rowMarkers[i] as ChildNode
              const rowAfter: Node = rowMarkers[i + 1] ?? (end as Comment)
              const at = placeOf === null ? i : (placeOf(i) ?? -1)
              const key = keys[at] as ListKey
              if (at < 0 || cache.has(key)) {
                clearBetween(rowMarker, rowAfter)
                rowMarker.remove()
                continue
              }
              const rowFirst = rowFirsts[i] as ChildNode
              const rowLast = rowLasts[i] as ChildNode
              // COMPILED rows: arm the one-shot _tpl target BEFORE the row renders —
              // the _tpl call inside binds against the SSR row when the
              // structure verifies. h()-rows ignore it; cleared either way.
              if (rowFirst.nodeType === 1) _setTplAdoptTarget(rowFirst as Element)
              // Anchor on the row's k: MARKER (kept in the DOM) — the row range
              // is [marker .. last]; moves/removals carry the marker with the
              // row, so no per-row marker removal at adoption time.
              let endNode: Node | null = rowLast !== rowMarker ? rowLast : null
              let rowAnchor: ChildNode = rowMarker
              // Owned exactly like a client-mounted row: the callback and the walk are one build under the row's
              // collector, and the scope it fills stops with the row.
              const { result: cleanup, scope } = runRowCallback(() => {
                const rowVNode = renderItem(items[at] as never)
                // Not in a fragment, whose first element took the node: the walk hydrates that row.
                const isOneNode = rowLast === rowFirst
                const tplAdopted = _tplAdoptDidConsume() && isOneNode && (rowVNode as Partial<NativeItem> | null)?.el === rowFirst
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
                if (!planTried && isOneNode) {
                  planTried = true
                  rowPlan = buildRowPlan(rowVNode as VNodeChild)
                }
                const replayed = rowPlan && isOneNode ? replayRowPlan(rowPlan, rowVNode as VNodeChild, rowFirst) : null
                if (replayed !== null) return replayed
                const ahead = i < leadCount ? (rowFirst.previousSibling as ChildNode) : null
                const endRow = hydrateRegion(rowVNode as VNodeChild, rowFirst, parent, rowAfter, `${path}.for`)
                // A bare row IS its own anchor: asked again, as the walk may have replaced it or put more beside it.
                if (ahead !== null) {
                  if (ahead.nextSibling === rowAfter) ahead.after(document.createComment(''))
                  rowAnchor = ahead.nextSibling as ChildNode
                  const last = (rowAfter as ChildNode).previousSibling as ChildNode
                  endNode = last === rowAnchor && (last.nodeType === 1 || last.nodeType === 8) ? null : rowEnd(last)
                }

                return endRow
              }, rowParent)
              if (i >= leadCount) {
                // A marked row's end must come from the LIVE DOM, after the row
                // hydrated: the node the scan saw last is often a hydration
                // marker the walk has since consumed (`<!--/$-->` around a
                // reactive text child), or a node a swapped row replaced.
                const lastLive = (rowAfter as ChildNode).previousSibling
                endNode = lastLive && lastLive !== rowMarker ? rowEnd(lastLive) : null
              }
              const pos = found.push(key) - 1
              cache.set(key, { anchor: rowAnchor, cleanup: withRowScope(scope, cleanup), pos, end: endNode, seen: 0 })
            }
            isHalf = false
            adoption.isSame = placeOf === null && found.length === keys.length

            return found
          }),
        }
        _setPendingForAdoption(adoption)
        const cleanup = mountRows(vnode, parent, end)
        // A row failed: the list knows the rows before it. Its next run clears the block, its end does not.
        if (isHalf) keep(domNode.nextSibling, end as Comment)

        return [cleanup, after ? firstReal(after) : null]
      }
      if (unwrapRows(domNode)) return hydrateVNode(vnode, domNode, parent, anchor, path)
    }
    const inRange = hydrateInUnownedRange(vnode, domNode, parent, path)
    if (inRange !== null) return inRange
    // No block of a <For> here: the server rendered something else, or its markers are lost. Mounted new in front of what stands
    // there, as an element of another name is; what no sibling takes of it leaves with the region.
    const expected = 'For'
    warnHydrationMismatch('tag', expected, domNode?.nodeType === 1 ? (domNode as Element).localName : (domNode?.nodeType ?? 'null'), path)
    const cleanup = mountRows(vnode, parent, domNode ?? anchor)
    refuse(domNode)

    return [cleanup, domNode]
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
  const start = firstReal(cursor)
  const anchor = contentEnd(parent)
  const outer = loose
  loose = holeAt === parent
  later = UNKNOWN
  missing = ''
  // Dev: mismatch paths from the hydration root, through the hole's element.
  const step = process.env.NODE_ENV !== 'production'
    ? hydrateChild(child, start, parent, anchor, compiledParentPath(parent))
    : hydrateChild(child, start, parent, anchor)
  loose = outer
  holeAt = parent

  return step
}

/** The bind is done: what its components left over of the hole goes, as at the end of every region. */
function closeMountHole(el: Element, cursor: ChildNode | null): void {
  closeRegion(noop, cursor, el, null, process.env.NODE_ENV !== 'production' ? compiledParentPath(el) : 'root')
}

/** A slot whose extent is its parent's whole child list (see `hydrateMountSlot`). */
function hydrateWholeList(
  children: VNodeChild | VNodeChild[],
  parent: Node,
  slotPath: string,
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
      return adoptReactiveRange(child, initial, parent, first, stop, `${slotPath} > reactive`)
    })
  }
  // A literal (non-accessor) value installs no reactive boundary: no later render has to remove these nodes.
  return hydrateRegion(children, first, parent, stop, slotPath)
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
  return hydrateWholeList(children, el, slotPath)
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
  open: Comment | Text | null,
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

function hydrateSlot(children: VNodeChild | VNodeChild[], parent: Node, slot: Comment | Text | null): Cleanup {
  // Dev: mismatch paths below run from the hydration root through the slot's
  // element (`root > div > reactive > b`), as the h() walk spells them; in
  // production they keep the bare `slot` prefix.
  const slotPath = process.env.NODE_ENV !== 'production' ? compiledParentPath(parent) : 'slot'
  // MARKER-LESS REGION — the slot was its element's SOLE child, so
  // runtime-server elided the `<!--$-->` pair and the extent is the parent's
  // entire child list. See `_mountSlot` for why a `null` open provably means
  // SOLE rather than merely last.
  if (slot === null) {
    // A `_setChild` region (#4599) is claimed by identity: only `_setChild`
    // hands over an element the verifier marked (a template-empty one).
    const region = _takeParked(parent)
    return region === undefined
      ? hydrateWholeList(children, parent, slotPath)
      : claimRegion(children, parent as Element, region as Node, slotPath)
  }
  let open = slot as Comment
  if (slot.nodeType === 3) {
    // The verifier collapsed the range to its text (`MID_SLOT_TEXT`): it is a range again, as the server wrote it.
    open = document.createComment('$')
    slot.before(open)
    slot.after(document.createComment('/$'))
    if (slot.data === '') slot.remove()
  }
  // A PARKED mid range (see `PARKED_RANGE` in slot-brands.ts): the verifier moved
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
  const cleanup = hydrateRegion(children, open.nextSibling, parent, close, slotPath)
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
  if (Array.isArray(child)) return hydrateChildren(child, domNode, parent, anchor, path)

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
      // The server can have rendered more here than this text.
      refuse(after)

      return [() => detachNode(tn), after]
    }
    const inRange = isWhitespaceOnly(expected) ? null : hydrateInUnownedRange(child, domNode, parent, path)
    if (inRange !== null) return inRange
    warnHydrationMismatch('text', 'TextNode', domNode?.nodeType ?? 'null', `${path} > text`)
    // Recover AT THE CURSOR (not at the parent-level anchor) so sibling
    // order survives the mismatch.
    const tn = document.createTextNode(expected)
    parent.insertBefore(tn, domNode ?? anchor)
    refuse(domNode)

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
  if (domNode !== null && domNode.nodeType !== 1) {
    // Its own element can stand behind a range that is nobody's. Not taken before this: the range hydrates the same item.
    const known = nameOf(child as object)
    if (known !== undefined) domNode = seekElement(domNode, anchor, path, known)
    const inRange = hydrateInUnownedRange(child, domNode, parent, path)
    if (inRange !== null) return inRange
  }
  // The parent decides the namespace of a tag HTML shares with SVG (#5285), as it did for the server's node.
  const taken = _take(child, parent)
  if (!_isNativeItem(taken)) return hydrateVNode(taken, domNode, parent, anchor, path)
  const native: NativeItem & Partial<Pick<DeferredNativeItem, '__deferred' | '__adoptAt'>> = taken
  // Deferred, its template is there and its element is not: that is built below, in place or as a clone.
  const name = (native.__deferred?.content.firstElementChild ?? native.el).localName
  if (!isNamed(domNode, name)) domNode = seekElement(domNode, anchor, path, name)
  const own = isNamed(domNode, name) ? domNode : null
  // It meets its real cursor: adopt HERE. On success `native.el` IS that node; what the verifier declines is built as a clone,
  // which takes the place of it.
  if (own !== null && native.__deferred !== undefined) native.__adoptAt!(own)
  const el = native.el
  if (process.env.NODE_ENV !== 'production') warnPlaced(native, parent)
  const cleanup = () => {
    native.cleanup?.()
    detachNode(el)
  }
  if (el !== domNode) {
    if (process.env.NODE_ENV !== 'production' && el.nodeType === 1) reportSwappedTemplate(domNode, el, parent)
    if (own === null) {
      // Mounted at the cursor like an `h()` element of another name.
      parent.insertBefore(el, domNode ?? anchor)
      refuse(domNode)

      return [cleanup, domNode]
    }
    own.replaceWith(el)
  }

  return [cleanup, nextReal(el)]
}

// ─── Regions ─────────────────────────────────────────────────────────────────

/**
 * THE OWNER OF A REGION: what the server rendered for one value, from `first` up to `end` (the region's end marker, the first
 * node behind it, or `null` for the end of the parent). An element, a slot, a row of a list, an async part and an accessor each
 * have one. The walk corrects node by node and never leaves the region (`hydrateChildren`); only this removes what is left over.
 *
 * `boundary`: the marker of an accessor (`mountReactive`), which ends the region from now on and stands in front of `end`.
 * `isRoot`: the container of `hydrateRoot`, and the range (`newAsyncRange`) of an async component that is the whole page (`atRoot`).
 */
function hydrateRegion(
  value: VNodeChild | VNodeChild[],
  first: ChildNode | null,
  parent: Node,
  end: Node | null,
  path: string,
  boundary?: ChildNode,
  isRoot = false,
): Cleanup {
  const outer = kept
  const wasRoot = atRoot
  const wasLoose = loose
  const wasMissing = missing
  loose = false
  missing = ''
  kept = later = null
  atRoot = isRoot
  // Only a function child needs it, when it fails. Every other region (an element, a row) does without the read.
  const before = boundary && first?.previousSibling
  const frame = _openOwnerFrame()
  try {
    const start = firstReal(first)
    const [cleanup, rest] = hydrateChild(value, start === end ? null : start, parent, end, path)
    if (boundary !== undefined) {
      // The walk put what the server had not in front of `end`: the boundary goes behind it again.
      const stop = end ?? contentEnd(parent)
      if (boundary.nextSibling !== stop) parent.insertBefore(boundary, stop)
    }

    // Not when the walk reported it, or a component left it standing.
    const isUntouched = isRoot && rest === start && rest !== refused && rest !== standing
    const close = closeRegion(cleanup, rest === end || isUntouched ? null : rest, parent, boundary ?? end, path)
    _leaveOwnerFrame(frame)

    return close
  } catch (err) {
    // The component around it catches the error, and tells who failed.
    if (!boundary) {
      _leaveOwnerFrame(frame)
      throw err
    }
    // A function child has an update of its own: the server's nodes stay until it shows something else, or ends.
    if (!dispatchToErrorBoundary(err)) _errorHandler(err, _b.o as PagePart)
    _abandon(parent, frame)
    keep(before ? before.nextSibling : parent.firstChild, boundary)

    return closeRegion(noop, null, parent, boundary, path)
  } finally {
    // The component around it catches what throws in it, and the walk goes on behind that one.
    loose = wasLoose
    missing = wasMissing
    kept = outer
    atRoot = wasRoot
  }
}

/** What the walk left over from `rest` on is nobody's. */
function closeRegion(cleanup: Cleanup, rest: ChildNode | null, parent: Node, end: Node | null, path: string): Cleanup {
  // The end is asked now: the walk can have opened a Portal in `parent`, whose content is no leftover.
  if (rest !== null && rest.parentNode === parent) discard(rest, end ?? contentEnd(parent), path)
  const nodes = kept
  if (nodes === null) return cleanup

  return () => {
    cleanup()
    // Kept while the boundary of an accessor stood among them, which goes on.
    for (const n of nodes) if (n !== end) detachNode(n)
  }
}

// ─── Element hydration ────────────────────────────────────────────────────────

/** The props that write an element's content. */
const CONTENT_PROPS = ['innerHTML', 'dangerouslySetInnerHTML', 'textContent', 'innerText']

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
  if (!isNamed(domNode, vnode.type)) domNode = seekElement(domNode, anchor, elPath, vnode.type as string)

  // Check if existing DOM node matches. `localName`, never `tagName.toLowerCase()`:
  // the HTML parser case-adjusts SVG names (`linearGradient`, `clipPath`,
  // `foreignObject`, `feGaussianBlur`, …), so a lowercased SVG tag can never
  // equal its vnode type. For HTML elements the two are identical (#4439).
  if (
    domNode?.nodeType === Node.ELEMENT_NODE &&
    (domNode as Element).localName === vnode.type
  ) {
    const el = domNode as Element
    if (process.env.NODE_ENV !== 'production') hintUntrackedField(el)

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
      const kids = vnode.children ?? []
      // Without children it is rendered empty, unless what it holds is a prop's or its own.
      childCleanup =
        kids.length > 0 ||
        (el.firstChild !== null && !keepsContent(el) && !CONTENT_PROPS.some((key) => key in vnode.props))
          ? hydrateRegion(kids, el.firstChild, el, contentEnd(el), elPath)
          : noop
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
  refuse(domNode)
  // The server node is deliberately NOT removed here: it is offered to the
  // NEXT sibling, which frequently adopts it (client [<b>, <i>] against
  // server [<i>] — the <i> still matches). What no sibling takes goes with the
  // region (`closeRegion`), whose owner knows where it ends.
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
  const behind: Later = { list: children, at: 0, outer: later }
  for (const child of children) {
    behind.at++
    later = behind
    // Asked for each child: one before it can open a Portal in `parent`, and the rest stays in front of that.
    const end = anchor ?? contentEnd(parent)
    const [cleanup, next] = hydrateChild(child, cursor, parent, end, path)
    cleanups.push(cleanup)
    loose = isOpen(child, cursor) || (next !== null && next === refused)
    // The end of the region is nobody's content: the children after it find nothing to adopt.
    cursor = next === end ? null : next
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
  refused = standing = kept = holeAt = later = null
  loose = atRoot = false
  missing = ''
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
  // The head keeps the tags of the part until then.
  const release = _holdServerPart(0)
  settled.then(() => withVisitorChanges(open.parentNode, () => runMount(null, () => {
    const parent = open.parentNode
    if (underOwners === null || parent === null) return release()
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
      release()
    }
    // A successful adoption consumes both markers; one still standing means
    // the render did not claim the range. Drop it rather than leave server
    // nodes with no bindings behind. No teardown is running here, and the range
    // may be parked by a `<Suspense>`: `detachNode` leaves that alone.
    removeRange(open, close, (n) => n.remove())
  }), [open, close]))
  const after = close.nextSibling

  return [
    () => {
      underOwners = null
      vnode = null as never
      if (walking) return
      inner?.()
      removeRange(open, close)
      release()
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
  const next = result[1]
  const end = next ?? anchor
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
 * it leaves over goes (`hydrateRegion`), and the parent's cursor continues after the end marker. The
 * markers stay in the DOM while the component lives — a later walk over the
 * same parent sees the same structure — and are removed with it.
 */
function hydrateSyncOutputInAsyncRange(
  output: VNodeChild,
  start: Comment,
  parent: Node,
  path: string,
): [Cleanup, ChildNode | null] {
  const end = findMatchingAsyncEnd(start) as Comment
  const childCleanup = hydrateRegion(output, start.nextSibling, parent, end, path)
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
  if (loading !== null && loose) domNode = seek(domNode, anchor, path, (n) => opens(n, '$'))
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
  // An async component's, whose hooks wait for its promise.
  let late: Mounted | null = null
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
  // (template-adopt.ts): it adopts later, at its own cursor, when `hydrateChild`'s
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

    report(componentName, 'setup', err, vnode.props)
    const handled = dispatchToErrorBoundary(err, true)
    if (!handled) standing = domNode
    // An error is printed also when a boundary shows it. A `notFound()` that one shows is the page.
    if (!handled || !_isFlowControl(err)) console.error(`[Pyreon] Error hydrating component <${componentName}>:`, err)

    return [noop, domNode]
  }
  // Disarm unconditionally: a component that produced no root `_tpl` must not
  // leave a live target for an unrelated later call.
  if (adoptTarget !== null) _setTplAdoptTarget(null)
  setCurrentScope(prevScope)
  // Setup returned: a `provide()` from here on is late (dev warning).
  if (process.env.NODE_ENV !== 'production') _devOwner!.late = true

  try {

  // A throw while hydrating the subtree is contained exactly as
  // `mountComponent` contains one while mounting it: this component's scope
  // stops, the owner is restored, the error goes to the nearest boundary (or
  // is logged) and the walk continues. Escaping instead left the root with
  // no cleanup to return (siblings' effects could never be disposed) and the
  // context owner pointing at this dead component.
  try {
    if (loose && output instanceof Promise) domNode = seek(domNode, anchor, path, isAsyncStartMarker)
    const start = asyncStartAt(domNode)
    if (output instanceof Promise) {
      // See `mountComponent`: this scope if the setup provided, else the parent's,
      // and `null` once unmounted. `phase` as there, and it lets go of `vnode` and `hooks`.
      let underOwners: ReturnType<typeof _captureOwners> | null = _captureOwners()
      let phase: 'setup' | 'render' = 'setup'
      const mounted: Mounted = (late = { f: hooks.mount, u: hooks.unmount, s: scope, n: componentName })
      // Async component hydration. SSR wraps the awaited output in `<!--$pas-->` /
      // `<!--$pae-->` sentinels, so we find the matching end marker (depth-tracked
      // for nesting), snapshot the bounded DOM range, advance the parent's sibling
      // cursor past it synchronously, then await and hydrate the resolved VNode
      // against that range — wiring events, lifecycle and subscriptions on every
      // node in the subtree.
      //
      // Without a range the server rendered something else here, or nothing (`newAsyncRange`).
      let resolvedCleanup: Cleanup = noop
      // The walk needs the range: unmounted by what it builds, the end waits for it.
      let walking = false
      const expected = _expected.on
      // Asked now, before the walk goes on. With nothing beside it, this component is the whole page.
      const isRoot = start === null && atRoot && later === null
      const failed = standing

      const [startMarker, endMarker] =
        start === null ? newAsyncRange(domNode, parent, anchor) : [start, findMatchingAsyncEnd(start) as Comment]
      // Advance the parent's DOM cursor PAST the end marker, so its walk goes on with the siblings.
      nextDom = endMarker.nextSibling

      // The body's code after an `await` builds its templates once the walk
      // has ended; keep `_tpl` deferring until the `.then` below has hydrated
      // them against the range (#4353), and the head the tags of the server.
      // Released on every settle path and on unmount.
      const release = _holdServerPart(1)

      output
        .then((resolved) => withVisitorChanges(endMarker.parentNode, () => runMount(null, () => {
          const owners = underOwners
          if (owners === null) return
          phase = 'render'
          // Where the range is now: an enclosing `<Suspense>` may have parked it.
          const live = endMarker.parentNode
          if (!live) {
            release()
            return
          }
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
          standing = failed
          try {
            resolvedCleanup = owners(() =>
              _call(_rootAt(live), () =>
                hydrateRegion(resolved as VNodeChild, startMarker.nextSibling, live, endMarker, `${path}:async`, undefined, isRoot),
              ),
            )
          } finally {
            setHydrating(prev, outside)
            walking = false
            // Unmounted while it was built: nobody else will end it.
            if (underOwners === null) {
              resolvedCleanup()
              removeRange(startMarker, endMarker, (n) => n.remove())
            }
            release()
          }
          owners(() => enqueue(mounted))
        }), [startMarker, endMarker]))
        .catch((error) => {
          release()
          if (underOwners) asyncFailed({ component: componentName, phase, error, props: vnode.props }, underOwners)
        })

      if (process.env.NODE_ENV !== 'production') {
        _devRegisterScope(scope, prevOwner, componentName, _devFirstElementIn(startMarker.nextSibling, endMarker))
      }

      subtreeCleanup = () => {
        underOwners = null
        if (!walking) {
          resolvedCleanup()
          removeRange(startMarker, endMarker)
          release()
        }
        endMounted(mounted)
        // So that the promise can let go of them.
        vnode = hooks = null as never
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
        // The range ends at `next`, or with the region.
        parent.insertBefore(boundaryEnd, next ?? anchor)
        const boundary = useContext(SuspenseBoundaryContext)
        const detach =
          boundary !== null
            ? suspenseAttach!(boundary, boundaryStart, boundaryEnd, mountChild, runMount)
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
    const handled = dispatchToErrorBoundary(err)
    if (!handled) {
      report(componentName, 'render', err, vnode.props)
      console.error(`[Pyreon] <${componentName}> threw during hydration:`, err)
      standing = domNode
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

  const cleanup = finishComponent(
    late ? NO_HOOKS : hooks,
    scope,
    subtreeCleanup,
    componentName,
    process.env.NODE_ENV !== 'production' ? _devScopeIdOf(scope) : undefined,
  )

  // Subtree fully hydrated — restore the parent owner for siblings.
  setContextOwner(prevOwner)
  exitPendingOwner(prevPending, prevLate)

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
  // Compiled templates, slots, holes and texts adopt from here on. Idempotent,
  // and at CALL time: a module-load call would pin the adopting code into the
  // bundles of apps that only mount. A compiled text slot whose server content is
  // elements adopts it through the slot hydrator too (#4385, `parked-text.ts`).
  // Dev: slot and hole content hydrates through THIS walk, which reports its
  // own mismatches — so the compiled binders' adoption-report window is closed
  // for the duration (it would otherwise see h()-path text as compiled).
  const isDev = process.env.NODE_ENV !== 'production'
  _installAdoption(
    isDev ? outsideAdoptionBind(hydrateMountHole) : hydrateMountHole,
    closeMountHole,
    isDev ? outsideAdoptionBind(hydrateMountSlot) : hydrateMountSlot,
  )
  // Install the devtools hook on hydration too, not just `mount()` — otherwise
  // the reactive dev overlay (Ctrl+Shift+R) + `__PYREON_DEVTOOLS__` silently
  // don't exist in SSR/hydrated apps, which is most real Pyreon apps. Idempotent
  // + dev-gated (tree-shaken in production), mirroring `mount()`.
  if (process.env.NODE_ENV !== 'production') installDevTools()
  setupDelegation(container)
  _noteServerStyles(container)

  // An operation of its own: `onMount` hooks run when the walk is over and its
  // flags are restored, so a hook that mounts something mounts it normally.
  return withVisitorChanges(container, () => runMount(null, hydrateWalk, container, vnode))
}

function hydrateWalk(container: Element | ShadowRoot, vnode: VNodeChild): () => void {
  const firstChild = firstReal(container.firstChild as ChildNode | null)
  // Hydration-active window: `_tpl` defers its build inside it so compiled
  // regions adopt at their real cursor (see template-adopt.ts). Save/RESTORE — never
  // reset to a constant — hydration roots nest (an island hydrating inside a
  // walk, a test hydrating from a mount effect). Scoped to the SYNCHRONOUS
  // walk only: async-component continuations run after this frame and keep
  // the eager (armed-or-clone) behavior.
  const outside = _expected.on
  const outerKept = kept
  const wasRoot = atRoot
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
  try {
    const stop = contentEnd(container)
    // The container is the root's region. Only here content stays that nothing was rendered over: a tree that renders
    // nothing says nothing about the container, which can hold more than this page.
    const end =
      typeof vnode === 'function'
        ? hydrateUnmarked(vnode as () => VNodeChild, firstChild, container, stop, null)[0]
        : hydrateRegion(vnode, firstChild, container, stop, 'root', undefined, true)

    return heldBy(container, () => {
      end()
      rootOwner?.dispose()
    })
  } finally {
    _enter(prevInto)
    setHydrating(prevHydrationActive, outside)
    // A page that opens in one that is being hydrated (from a ref or `onMount`).
    kept = outerKept
    atRoot = wasRoot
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
