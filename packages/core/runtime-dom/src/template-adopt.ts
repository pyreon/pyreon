import type { NativeItem, VNodeChild } from '@pyreon/core'
import { _countServerPart, NATIVE_MARK } from '@pyreon/core/internal'
import { clearContent, isPortalStart } from './portal-targets'
import { _markServerText, rangeText, reportTextWrite } from './hydration-debug'
import { tplAdoptVerify, type TplHoles } from './hydration-plan'
import { _hydration, _setAdoption, type Bind, type SlotHydrator } from './hydration-seam'
import { _adoptParkedText, _beginParkBatch, _endParkBatch, _park, _takeParked } from './parked-text'
import { _hideRegions, _settleRegions } from './regions'
import { _takeParkedRange, hasParkedRange, isMidSlotText, peekParkedRange } from './slot-brands'
import { _bindTo, _cloneTpl, type DecoratedItem, ROOT_DECORATED, TPL_BEHIND, TPL_DECORATED } from './template'
import type { CachedTemplate } from './template-cache'

/**
 * Compiled templates that take over the markup of a server: the half of
 * `template.ts` that only hydration needs. `hydrate.ts` imports it, and it
 * reaches the code that mounts through `hydration-seam.ts`. It must not read
 * `_adoption` there: see that variable.
 */

const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

// One-shot handoff: the <For> hydration-adoption path sets the SSR row root
// before invoking renderItem; the _tpl call inside consumes it and, when
// `tplAdoptVerify` approves, runs its bind against the EXISTING nodes.
let _tplAdoptTarget: Element | null = null
let _tplAdoptConsumed = false

/** Set/clear the one-shot adoption target. */
export function _setTplAdoptTarget(el: Element | null): void {
  _tplAdoptTarget = el
  _tplAdoptConsumed = false
}

/** Did the last _tpl call adopt the target (vs clone)? */
export function _tplAdoptDidConsume(): boolean {
  return _tplAdoptConsumed
}

/** Says whether a bind may run on the server node, and has normalized it then: `true`, or the mount holes it has. */
let _verify: (tpl: HTMLTemplateElement, html: string, target: Element, rootDecorated?: boolean) => TplHoles | boolean = tplAdoptVerify

/** Test-only: another verifier. Never called by runtime code. */
export function _setTplAdoptVerifier(verify: typeof _verify): void {
  _verify = verify
}

// ─── Hydration-active window ─────────────────────────────────────────────────
// True for the duration of `hydrateRoot`'s SYNCHRONOUS walk (save/restored
// around it — never reset to a constant, hydration roots nest via islands).
// While active, `_tpl` DEFERS its build (see `adoptTpl` below) so each compiled
// template region adopts at ITS OWN DOM cursor when `hydrateChild` reaches it,
// instead of the first `_tpl` in an h()-argument evaluation window consuming
// the one-shot arm meant for the component root.
//
// Deliberately NOT derived from `_adoption !== null`: that stays set
// after hydration completes, and keying deferral on it would defer every
// post-hydration client render too.
//
// It is also held while an ASYNC component that the walk met is still pending
// (#4353). Its body's code after an `await` runs in a later microtask, outside
// the synchronous walk, and builds the templates the component's `.then` then
// hydrates against the server range; built eagerly they could only clone and
// swap. The flag `_tpl` reads stays ONE boolean, recomputed here on the cold
// enter/leave paths, so a mount outside hydration pays nothing for this. A
// template built for an unrelated client render inside that window defers too,
// and its first `.el` read builds it un-armed: the same clone, built at mount.
let _hydrationActive = false
let _asyncPending = 0

/** Set the hydration-active flag; returns the PREVIOUS value so callers can
 *  save/restore (frame discipline — hydration roots can nest via islands). */
export function _setHydrationActive(v: boolean): boolean {
  const prev = _hydration.walks
  _hydration.walks = v
  _hydrationActive = v || _asyncPending > 0

  return prev
}

/**
 * Hydration calls it for a part of the server's page whose code is still pending, and the result on every settle path and
 * on unmount: only the first call counts, so a hold cannot outlive its part. `tpl` is 1 for an async component: it also keeps
 * `_tpl` deferring until then (a promise that never settles holds until the component unmounts; deferral is only slower
 * then, never wrong).
 */
export function _holdServerPart(tpl: 0 | 1): () => void {
  let held = 1
  const count = (by: number): void => {
    _asyncPending += by * tpl
    _hydrationActive = _hydration.walks || _asyncPending > 0
    _countServerPart(by)
  }
  count(1)

  return () => {
    const by = held
    held = 0
    count(-by)
  }
}

/**
 * Per-hole DOM cursors for the adopting bind currently running, keyed by the
 * TARGET (server) element. They come from the verifier — which is the only thing
 * that knows a hole verified — and are consumed by `_mountChild`.
 *
 * Module-level frame state: SAVED and RESTORED around each adopting bind, never
 * reset to a constant. Holes nest by construction (a hole's component hydrates
 * into its own template, whose bind has its own holes), and a nested `_tpl`
 * that cleared this to `null` on exit would silently strand the outer frame's
 * remaining holes on the plain mount path — appending a second copy beside the
 * server's.
 */
let _tplHoleCursors: TplHoles | null = null

/**
 * Consumes `cursor` and returns `[cleanup, nextCursor]`, exactly
 * `hydrateChild`'s contract.
 */
export type TplHoleHydrator = (
  child: VNodeChild | VNodeChild[],
  parent: Node,
  cursor: ChildNode | null,
) => [() => void, ChildNode | null]

let _tplHoleHydrator: TplHoleHydrator

/** What the server sent in a hole and none of its components claimed, from `cursor` on, is nobody's. */
let _tplHoleCloser: (el: Element, cursor: ChildNode | null) => void

let _slotHydrator: SlotHydrator
const adoptText = (text: Text, child: () => VNodeChild): (() => void) | null => _adoptParkedText(text, child, _slotHydrator)

function adoptHole(child: VNodeChild | VNodeChild[], el: Element): (() => void) | null {
  const holes = _tplHoleCursors
  if (holes === null || !holes.has(el)) return null
  const [cleanup, next] = _tplHoleHydrator(child, el, holes.get(el) as ChildNode | null)
  holes.set(el, next)

  return cleanup
}

/**
 * What `_tpl` calls once `hydrateRoot` has run. Outside a hydration it is a clone
 * after two comparisons.
 *
 * During `hydrateRoot`'s synchronous walk, building here is premature:
 * h()-argument evaluation reaches a child `_tpl` BEFORE the walk knows which
 * server node it corresponds to, so an eager build could only (a) consume the
 * one-shot arm meant for the component root — failing its tag gate and
 * cloning, with the bind then mounting the whole subtree into the detached
 * clone (the measured 95%-of-a-page retention loss), or (b) run un-armed and
 * clone. Instead, return a LAZY NativeItem: `hydrateChild`'s walk calls
 * `__adoptAt(cursor)` when the item meets its REAL DOM cursor, and only then
 * does the build run — armed with the right node. The one eager exception is
 * a live arm whose root tag MATCHES: that is the historical component-root /
 * `<For>`-row path (plan replay included) and stays byte-identical. A live
 * arm whose tag MISMATCHES is left UNTOUCHED — it belongs to an element this
 * call is a descendant/sibling of, and consuming it here is exactly the
 * theft deferral exists to stop.
 * One comparison decides: DEFER unless a live arm's tag MATCHES this
 * template's root (the historical eager path). `null?.tagName` is undefined,
 * so "no arm" and "arm mismatch" both defer; a rootless template compares
 * undefined === undefined and builds eagerly, which fails exactly where the
 * CSR path always has.
 */
function adoptTpl(tpl: CachedTemplate, html: string, bind: Bind, flags: number): NativeItem {
  return _hydrationActive && !takesTarget(tpl, flags)
    ? deferTpl(tpl, html, bind)
    : buildTpl(tpl, html, bind, (flags & TPL_DECORATED) !== 0)
}

/** Is the server node that waits for a root the one of this template? */
const takesTarget = (tpl: HTMLTemplateElement, flags: number): boolean =>
  (flags & TPL_BEHIND) === 0 && _tplAdoptTarget?.tagName === tpl.content.firstElementChild?.tagName

/**
 * Builds a template: on the server node that waits, when the verifier approves,
 * else from a clone. An adopted build is detectable by the caller as
 * `result.el === target`; a clone is a detached fresh element.
 */
function buildTpl(tpl: CachedTemplate, html: string, bind: Bind, isDecorated: boolean): NativeItem {
  const target = _tplAdoptTarget
  if (target !== null) {
    _tplAdoptTarget = null // one-shot, cleared on ANY outcome
    // Only a build that adopts parks something: from here on the shared code asks.
    _hydration.text = adoptText
    _hydration.hide = _hideRegions
    // What this verify and this bind park (#4385, #4599), settled after it.
    const prevPark = _beginParkBatch()
    const prevHoles = _tplHoleCursors
    // Stays `null` when the target is refused, and when the bind throws.
    let item: NativeItem | null = null
    try {
      const verified = _verify(tpl, html, target, isDecorated)
      if (verified !== false) {
        // Frame state: SAVE the enclosing bind's holes, install ours, RESTORE
        // on every exit, never reset to a constant. Holes NEST (a hole's
        // component hydrates into its own template, whose bind has its own
        // holes), and an exit that cleared this would strand the outer frame's
        // remaining holes on the plain mount path.
        const holes = (_tplHoleCursors = verified === true ? null : verified)
        // Dev: the binders report the server text they correct (#4419).
        item = _bindTo(target as HTMLElement, bind, false)
        // A hole the bind never touched still holds its start cursor, so all of its content goes: the template element is
        // empty there.
        if (holes !== null) for (const [el, cursor] of holes) _tplHoleCloser(el, cursor)
      }
    } finally {
      _tplHoleCursors = prevHoles
      // Settle what this build parked. Not adopted: only released, nothing is bound.
      sweepParkedTexts(prevPark, item !== null)
    }
    if (item !== null) {
      _tplAdoptConsumed = true
      if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('runtime.tpl.adopt')

      return item
    }
  }
  const item = _cloneTpl(tpl, bind)
  // A CLONE is not a consumption. Stated on this exit too so `_tplAdoptDidConsume()`
  // describes THIS call rather than whichever nested `_tpl` ran last inside
  // `bind`: the reading the `<For>` row loop makes.
  _tplAdoptConsumed = false

  return item
}

/**
 * A `_tpl` NativeItem whose build is LAZY — created only while
 * `_hydrationActive` (see `adoptTpl`). Three ways it materializes:
 *
 *  • `__adoptAt(domNode)` — `hydrateChild`'s NativeItem branch calls this when
 *    the item meets its real DOM cursor: arm `domNode`, build (the verifier
 *    decides adopt-vs-clone), restore the arm frame. Returns whether adoption
 *    consumed the node (`el === domNode`).
 *  • a bare `.el` read — user/framework code inspecting the item before the
 *    walk reaches it (or a fresh `mountChild` during hydration): builds with
 *    whatever is armed AT THAT MOMENT — for the known paths nothing is, so
 *    this is today's clone.
 *  • `cleanup()` with the item never built — a no-op: nothing was constructed,
 *    so there is nothing to tear down.
 */
export interface DeferredNativeItem {
  readonly $$pyreon: symbol
  /** The template it will be built from. */
  readonly __deferred: HTMLTemplateElement
  readonly el: HTMLElement
  cleanup: () => void
  __adoptAt(domNode: Element): boolean
}

function deferTpl(tpl: CachedTemplate, html: string, bind: Bind): NativeItem {
  let built: NativeItem | null = null
  const ensureBuilt = (): NativeItem => (built ??= buildTpl(tpl, html, bind, false))
  const item: DeferredNativeItem = {
    $$pyreon: NATIVE_MARK,
    __deferred: tpl,
    get el() {
      return ensureBuilt().el
    },
    cleanup: () => {
      // Never built ⇒ nothing to tear down. `built.cleanup` may itself be
      // null (a bind with no disposers) — same optional-call as every other
      // NativeItem consumer.
      built?.cleanup?.()
    },
    __adoptAt(domNode: Element): boolean {
      if (built !== null) return false
      // Frame discipline: SAVE the entire arm frame, install ours, RESTORE on
      // every exit — never reset to a constant. `__adoptAt` runs mid-walk;
      // nested adoption windows exist (the build's bind hydrates holes, whose
      // components arm their own targets), and a caller may hold a live arm
      // across this call.
      const prevTarget = _tplAdoptTarget
      const prevConsumed = _tplAdoptConsumed
      _tplAdoptTarget = domNode
      try {
        built = buildTpl(tpl, html, bind, (item as unknown as DecoratedItem)[ROOT_DECORATED] === true)
      } finally {
        _tplAdoptTarget = prevTarget
        _tplAdoptConsumed = prevConsumed
      }

      return built.el === domNode
    },
  }

  return item as unknown as NativeItem
}

/** The live `<!--$-->` opening an SSR-emitted accessor range. */
const isRangeOpen = (n: Node): boolean => n.nodeType === 8 && (n as Comment).data === '$'

/** The `<!--/$-->` closing one. */
const isRangeClose = (n: Node): boolean => n.nodeType === 8 && (n as Comment).data === '/$'

/** The text node a compiled text slot binds into, when the server sent what stands there: see `_textSlot`. */
function serverText(parent: Node, placeholder: Node): Text | null {
  // A MID text slot the verifier already collapsed to its server text node
  // (see `TplSig.midSlots` / `MID_SLOT_TEXT`): the positional ref resolves
  // straight to the text. Adopt it. Unreachable from the clone path, where the
  // placeholder is always the template's `<!>` comment.
  if (isMidSlotText(placeholder)) return placeholder as Text
  if (isRangeOpen(placeholder)) {
    // Dev: when this hands the bind a FRESH node, the binder reports against
    // what the server rendered here (#4419), read before the range goes.
    if (process.env.NODE_ENV !== 'production') _rangeServerText = _serverTextOfRange(placeholder as Comment)
    // The shape SSR emits for a reactive text: exactly one text node between
    // the markers. Adopt it and drop both markers, leaving the DOM identical
    // to what a fresh client mount would have produced. A PARKED mid range (see
    // `PARKED_RANGE`) is never that shape: its content AND its close marker are
    // in the fragment, so the open's siblings are the static skeleton.
    const parked = hasParkedRange(placeholder)
    const first = placeholder.nextSibling
    if (!parked && first !== null && first.nodeType === 3) {
      const close = first.nextSibling
      if (close !== null && isRangeClose(close)) {
        parent.removeChild(placeholder)
        parent.removeChild(close)
        return first as Text
      }
    }
    const fresh = document.createTextNode('')
    parent.insertBefore(fresh, placeholder)
    if (process.env.NODE_ENV !== 'production') _markServerText(fresh, _rangeServerText)
    // A range holding CONTENT that is not one text node (a polymorphic value:
    // `['a ', <Code/>]`, a VNode), parked or in place. #4385: the placeholder
    // is PARKED against the range, so a polymorphic binding adopts the server's
    // nodes through the slot hydrator (which puts a parked range back) instead
    // of re-mounting them; a binding that cannot is swept after the bind.
    if (parked || (first !== null && !isRangeClose(first))) _park(fresh, placeholder as Comment)
    // EMPTY range (the accessor rendered ''): nothing to adopt, clear it.
    else clearSlotRange(placeholder as Comment)

    return fresh
  }

  return null
}

/**
 * Remove a slot's server range: a parked fragment hung off `open`, or the
 * marked `<!--$-->…<!--/$-->` run. Depth-counted, so a nested range cannot end
 * the walk early.
 */
function clearSlotRange(open: Comment): void {
  if (_takeParkedRange(open) !== null) {
    // The content and the close marker are in the fragment: only `open` is live.
    open.remove()

    return
  }
  let depth = 0
  for (let n: ChildNode | null = open; n !== null; ) {
    const next: ChildNode | null = n.nextSibling
    const d = n.nodeType === 8 ? (n as Comment).data : ''
    n.remove()
    if (d === '$') depth++
    else if (d === '/$' && --depth === 0) break
    n = next
  }
}

/**
 * Close a build's park batch and settle it: regions (`_settleRegions`), then every #4385 text placeholder no binding adopted. After a
 * completed bind (`done`) the placeholder's server content is removed and dev
 * reports the rewrite; after a bind that threw, the mark is only released.
 */
function sweepParkedTexts(prev: Node[] | null, done: boolean): void {
  const mine = _endParkBatch(prev)
  if (mine === null) return
  // Regions first: what is left marked after that is text placeholders.
  _settleRegions(mine, done)
  for (const text of mine) {
    const open = _takeParked(text) as Comment | null | undefined
    if (open === undefined || !done) continue
    let server = ''
    if (open === null) {
      // Sole slot: every other child of the element is server content.
      const el = text.parentNode as Element
      if (process.env.NODE_ENV !== 'production') {
        for (let n = el.firstChild; n !== null && !isPortalStart(n); n = n.nextSibling) if (n !== text) server += n.textContent
      }
      clearContent(el)
      el.insertBefore(text, el.firstChild)
    } else {
      if (process.env.NODE_ENV !== 'production') server = _serverTextOfRange(open)
      clearSlotRange(open)
    }
    if (process.env.NODE_ENV !== 'production') reportTextWrite(text as Text, server, 'reactive')
  }
}

// Dev: the server text of the range `_textSlot` is resolving (set and read
// within one synchronous call).
let _rangeServerText = ''

function _serverTextOfRange(open: Comment): string {
  const parked = peekParkedRange(open)
  return parked !== undefined ? parked.textContent : rangeText(open)
}

/** The template's own inert `<!>` — an EMPTY comment, which is what a cloned
 * (non-adopted) template hands `_mountSlot`. `null` is not one: an adopted
 * sole slot whose SSR content was empty passes `null`. */
const isCloneSlotPlaceholder = (n: Node | null): boolean =>
  n != null && n.nodeType === 8 && (n as Comment).data === ''

/**
 * Where an ADOPTED slot's server content starts, or `undefined` for a clone's
 * inert `<!>` (see `_mountSlot` for the three adopted states and why their
 * order is load-bearing): the slot's `<!--$-->` (parked or in place), the text its
 * range was collapsed to, or `null` for a SOLE slot whose markers SSR elided.
 */
function serverSlot(placeholder: Node, sole: boolean | 0 | 1 | null | undefined): Comment | Text | null | undefined {
  if (isMidSlotText(placeholder)) return placeholder as Text
  if (placeholder != null && isRangeOpen(placeholder) && hasParkedRange(placeholder)) return placeholder as Comment
  // `null`: whoever asks does not know, and only an open marker says that it is not.
  if ((sole === null ? !isRangeOpen(placeholder) : sole) && !isCloneSlotPlaceholder(placeholder)) return null
  if (placeholder != null && isRangeOpen(placeholder)) return placeholder as Comment

  return undefined
}

/** Called by every `hydrateRoot`: from here on the code that mounts can adopt. */
export function _installAdoption(hole: TplHoleHydrator, close: typeof _tplHoleCloser, slot: SlotHydrator): void {
  _tplHoleHydrator = hole
  _tplHoleCloser = close
  _slotHydrator = slot
  _setAdoption({ tpl: adoptTpl, hole: adoptHole, slot, open: serverSlot, sent: serverText })
}
