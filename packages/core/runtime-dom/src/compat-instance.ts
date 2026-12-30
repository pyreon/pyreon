/**
 * Compat instances: the patch core of the layers whose components run again on
 * every render: `@pyreon/react-compat`, `@pyreon/preact-compat` and
 * `@pyreon/vue-compat`.
 *
 * One owner decides over the whole lifetime of a component instance: its
 * POSITION in the tree. The instance is made when that position is mounted,
 * kept while the same component with the same key stands there, and ended when
 * that position is unmounted. There is no lookup and no registry.
 *
 * A position is a {@link Slot}. The renderer still does all the mounting
 * (namespaces, events, select values, hydration checks). To the renderer a slot
 * is a Fragment that mounts itself (`_mount` / `_hydrate`); the server renders
 * it as the Fragment it says it is.
 */
import type { ComponentFn, LifecycleHooks, Props, VNode, VNodeChild } from '@pyreon/core'
import { Fragment, Match } from '@pyreon/core'
import {
  _devCause,
  _devEvent,
  _hooksOfRun,
  _hostVNode,
  _takeRunHooks,
  type HostVNode,
  type LastingPart,
  shallowEqualProps,
} from '@pyreon/core/compat'
import {
  _childText,
  _createVNode,
  _isShowingChildren,
  _isVNode,
  _isVNodeLike,
  _peekCurrentHooks,
  dispatchToErrorBoundary,
} from '@pyreon/core/internal'
import {
  batch,
  type EffectScope,
  getContextOwner,
  getCurrentScope,
  runUntracked,
  runWithContextOwner,
  type Signal,
  signal,
} from '@pyreon/reactivity'
import {
  _disposeAll,
  _errorHandler,
  _requestOwner,
  _t,
} from '@pyreon/reactivity/internal'
import { isCapture, startSelect } from './compat-dom'
import { type Field, keepField, shows, writeProp } from './compat-field'
import { COMPONENT, EMPTY, FOREIGN, holdsMatch, HOST, kindOf, LIST, listOf, rootKids, TEXT } from './compat-kind'
import { EVENT_RE, Holes, isPlain, isSame, newest, raw } from './compat-props'
import { endHooks, endRun, nameOf, run, startHooks } from './compat-run'
import { type HydrateWalk, keepsItself, type LiveFragment } from './live-fragment'
import { componentProps, mountChild, noop } from './mount'
import { clearContent } from './portal-targets'
import { releaseRef } from './teardown'

type Cleanup = () => void
type Hydrate = Parameters<LiveFragment['_hydrate']>[3]

// ─── Mounting through the renderer ───────────────────────────────────────────

/** Set while the renderer walks server nodes; `at` is then the next one. */
let hydrate: Hydrate | null = null
let at: ChildNode | null = null
/** The position whose component is being set up: its instance belongs there. */
let setupAt: Slot | null = null

function make(child: VNodeChild, parent: Node, anchor: Node | null): Cleanup {
  if (!hydrate) return mountChild(child, parent, anchor)
  const [cleanup, next] = hydrate(child, at, parent, anchor)
  at = next

  return cleanup
}

// ─── Effects and refs: run once the DOM of the whole pass is in place ────────

/** When an effect runs: before the layout effects, after the DOM, or after paint. */
export const INSERTION = 0
export const LAYOUT = 1
export const PASSIVE = 2

export interface CompatEffect {
  when: 0 | 1 | 2
  fn: () => unknown
  /** What the last body that asked for it gave: the same again asks for nothing. */
  deps?: readonly unknown[] | undefined
  cleanup?: EffectCleanup | undefined
  /** The component that owns it: a throw goes to that component's error boundary. */
  owner: CompatInstance | null
}

/** `last`: it is not called before the effect runs again, only when the effect goes. */
type EffectCleanup = Cleanup & { last?: true }

const queues: [CompatEffect[], CompatEffect[], CompatEffect[]] = [[], [], []]
let depth = 0

function fail(x: CompatInstance | null, err: unknown): void {
  const dispatch = (): boolean => dispatchToErrorBoundary(err)
  // A boundary reports what it takes; the rest goes where uncaught errors go.
  if (!x || !(x.above ? x.above(err) : runWithContextOwner(x.slot.o, dispatch))) _errorHandler(err)
}

/** Every cleanup first, then every effect: children before parents, as queued. */
function runQueue(when: 0 | 1 | 2): void {
  const list = queues[when].splice(0)
  for (const e of list) if (!e.cleanup?.last) endEffect(e)
  for (const e of list) {
    if (e.owner?.dead) continue
    try {
      const cleanup = e.fn()
      e.cleanup = typeof cleanup === 'function' ? (cleanup as Cleanup) : undefined
    } catch (err) {
      fail(e.owner, err)
    }
  }
}

/** Run an effect's cleanup, once. */
export function endEffect(e: CompatEffect): void {
  const { cleanup } = e
  e.cleanup = undefined
  try {
    cleanup?.()
  } catch (err) {
    fail(e.owner, err)
  }
}

/** How often in a row passive effects asked for another render. */
let turns = 0

function runPassive(): void {
  runQueue(PASSIVE)
  if (!dirty.size) turns = 0
}

/** Run `e` when the pass that runs has ended, or after one in the next microtask. */
export function queueEffect(e: CompatEffect): void {
  queues[e.when].push(e)
  wake()
}

/** Run `fn` as part of one pass; the outermost pass commits its effects and refs. */
function pass<T>(fn: () => T): T {
  depth++
  try {
    return runUntracked(fn)
  } finally {
    if (!--depth) {
      // One that wrote a state and threw may be gone by now.
      for (const x of later) if (!x.dead) dirty.add(x)
      later.clear()
      runUntracked(() => {
        // What a new component waits for is done before its first effects.
        for (const x of dirty) while (x.turn?.());
        runQueue(INSERTION)
        runQueue(LAYOUT)
      })
      // An effect that sets state in every run goes on forever, as in the
      // original, but it must not hold the page up.
      if (queues[PASSIVE].length) {
        if (++turns % 50) queueMicrotask(runPassive)
        else setTimeout(runPassive)
      }
    }
  }
}

// ─── Instances ───────────────────────────────────────────────────────────────

type Render = (x: CompatInstance, props: Props) => VNodeChild

let ids = 0
let passes = 0
let queued = false
let dirty = new Set<Turn>()
/** Those who asked since `dirty` was put in order. */
const added = new Set<Turn>()
/** How often each of them has rendered by itself since the flush began. */
const renders = new Map<Turn, number>()
/** Asked by a state while a pass was rendering: their turn is after its commit. */
const later = new Set<CompatInstance>()

/** A state of a component: its value, and the one the last render saw. */
export interface CompatState {
  value: unknown
  shown?: unknown
}

/** What has a turn in a pass: a component, or something that a layer runs before all of them. */
export type Turn = Pick<CompatInstance, 'id' | 'asked' | 'pass' | 'turn'>

const ALWAYS: CompatState = { value: 1 }
/** An answer that a body waited for asks for the run: nothing it reads has changed. */
export const ANSWER: CompatState = { value: 1 }

/** One component at one position, from mount to unmount. */
export class CompatInstance {
  /** Creation order: a parent is always older than its children. */
  id: number = ++ids
  hooks: unknown[] = []
  /** Effects the last render asked for; queued when its subtree is in place. */
  effects: CompatEffect[] = []
  /** What has to end with it: effects, subscriptions. */
  ends: Cleanup[] = []
  /** @internal What the values it keeps have set up. It ends last: the cleanup of an effect may still use such a value. */
  keeps: Cleanup[] | null = null
  /** @internal The hooks of Pyreon that such a value has registered, until the content is in place. */
  begins: Cleanup[] | null = null
  /** @internal The parts of Pyreon's hooks that last over the runs, and those of a run whose content is not in place yet. */
  parts: LastingPart[] = []
  nextParts: LastingPart[] | null = null
  /** @internal Those that the run which goes on has asked for. */
  lent: LastingPart[] = []
  dead = false
  /** The states that asked for a render since the last one. */
  asked: CompatState[] = []
  /** This render was asked for by the component itself, not by its parent. */
  self = false
  /** Set by a body that shows its last render again: what that one read still counts. */
  kept = false
  /**
   * Does one thing that comes before this component renders, such as a watcher of Vue. Returns whether more waits. A component that
   * has it renders as often in one pass as it is asked.
   */
  turn: (() => boolean) | null = null
  /** Asked with the props of the parent's new render: true if this component does not render for them. */
  skip: ((props: Props) => boolean) | null = null
  /** Takes this component's own errors, when it is a boundary for what it shows. */
  above: ((err: unknown) => boolean) | null = null
  /** Set by a hook that threw to stop the body: what was shown stays, or is what the hook put into `out`. */
  waits = false
  /**
   * @internal The promises that `use` got, by their order in the body. A body that makes them itself makes new ones in every run: a
   * run that only an answer started gets these. The server marks where the content of a component that has them starts and ends.
   */
  asks: PromiseLike<unknown>[] | null = null
  /** @internal Tells the `<Suspense>` above that this one waits no longer. */
  wait: Cleanup | undefined = undefined
  /** @internal The pass that rendered it last. On a server: how often a state made it ask its promises anew. */
  pass = 0
  /** What it shows. */
  out: VNodeChild = null
  /** @internal What the last run read and made. */
  track: { dispose(): void } | null = null
  /** @internal The same of the run on the page, while the runs after it are not shown: they threw, or wait. */
  shown: { dispose(): void } | null | undefined = undefined
  /** @internal What `onMount` and `onUnmount` of Pyreon registered in a new run, until its subtree is in place. */
  starts: LifecycleHooks | null | undefined = undefined
  /** @internal Ends what those of the run on screen set up. */
  stops: Cleanup | null = null
  /** @internal Dev only: the component, for messages. */
  declare type?: Function

  constructor(
    /** @internal */
    readonly slot: Slot,
    /** @internal */
    readonly render: Render,
    public props: Props,
    /** @internal Mounted by the framework (a page, a slot), not as JSX of the app, and no hook of the layer so far. */
    public given = false,
  ) {}

  /**
   * Render again in the next microtask, together with everything else that asked.
   * With a state: only if it still differs then from what the last render saw.
   */
  scheduleRerender(state: CompatState = ALWAYS): void {
    if (this.dead) return
    this.asked.push(state)
    if (process.env.NODE_ENV !== 'production' && _devEvent()) _devCause(_devEvent())
    // A server answers once. The layer renders again itself for a state its body set.
    if (_requestOwner()) return
    // A ref that goes to `null` and back in one pass changes nothing in the end.
    // A context reaches its readers in the pass that changed it.
    if (depth && state !== ALWAYS) {
      later.add(this)
      wake()
    } else takeTurn(this)
  }
}

function wake(): void {
  if (queued) return
  queued = true
  queueMicrotask(flushCompat)
}

/** Give `x` a turn in the pass that runs, or in one in the next microtask. */
export function takeTurn(x: Turn): void {
  // One that has rendered in this pass and has its turn in the next needs no place in this one.
  if (!dirty.has(x) && (x.turn || x.pass !== passes)) added.add(x)
  dirty.add(x)
  wake()
}

/** Whether somebody asked since `dirty` was put in order, and still waits: the parent may have rendered it on the way. */
function hasGrown(): boolean {
  for (const x of added) if (!dirty.has(x)) added.delete(x)

  return added.size > 0
}

function flush(): void {
  runPassive()
  passes++
  // The page hears of what a component writes once all of them have rendered: it could move or remove what is being patched.
  pass(() =>
    batch(() => {
      do {
        added.clear()
        // Parents first. A child its parent renders on the way is done by then.
        dirty = new Set([...dirty].sort((a, b) => a.id - b.id))
        for (const x of dirty) {
          while (!hasGrown() && x.turn?.());
          // An older one may have asked, such as a parent that a watcher told something: that one is next.
          if (hasGrown()) break
          // What was already rendered in this pass and asked again waits for the next one.
          if (x.pass === passes && !x.turn) continue
          if (x.asked.some((state) => !Object.is(state.value, state.shown)) && !isEndless(x as CompatInstance)) {
            rerender(x as CompatInstance, place((x as CompatInstance).slot))
          } else {
            x.asked = []
            dirty.delete(x)
          }
          if (hasGrown()) break
        }
      } while (hasGrown())
    }),
  )
}

/** Whether `x` asked for a render so often that it will not come to rest. */
function isEndless(x: CompatInstance): boolean {
  // Vue has the higher limit.
  const most = x.turn ? 100 : 50
  const count = (renders.get(x) ?? 0) + 1
  renders.set(x, count)
  if (count <= most) return false
  const who = process.env.NODE_ENV === 'production' ? 'a component' : `<${nameOf(x)}>`
  const why =
    process.env.NODE_ENV === 'production'
      ? ''
      : ' It sets state every time it renders (in its body, a ref or a layout effect), so it never settles. ' +
        'Set the state only when the value differs.'
  _errorHandler(new Error(`[Pyreon] Stopped ${who} after ${most} renders in a row.${why}`))

  return true
}

/** Render everything that is waiting, now, and what its layout effects and refs ask for. */
export function flushCompat(): void {
  // Who asks now is served by this loop.
  queued = true
  try {
    do flush()
    while (dirty.size || queues[LAYOUT].length)
  } finally {
    queued = false
    renders.clear()
    if (process.env.NODE_ENV !== 'production') _devCause(undefined)
  }
}

function rerender(x: CompatInstance, [parent, anchor]: Place): void {
  x.pass = passes
  x.self = dirty.delete(x)
  runWithContextOwner(x.slot.o, () => {
    let error: { err: unknown } | undefined
    const hooks = _hooksOfRun(() => {
      error = run(x)
    })
    endRun(x, hooks, error !== undefined)
    if (error) return fail(x, error.err)
    const { t } = x.slot
    if (!t) patchKids(x.slot, rootKids(x.out), parent, anchor)
    else if (!x.waits) t()
    settle(x)
  })
}

/** The subtree is in place: its effects come after its children's, and after the refs. Pyreon's hooks are the first of them. */
function settle(x: CompatInstance): void {
  if (x.starts !== undefined) layout(() => runWithContextOwner(x.slot.o, () => startHooks(x)), x)
  for (const e of x.effects) queues[e.when].push(e)
  x.effects = []
}

/**
 * Turn a component of another framework into one the renderer can mount.
 * `render` runs its body. `given`: the framework mounts it, not JSX of the app.
 */
export function compatComponent(render: Render, given = false): ComponentFn {
  const component = (props: Props): VNodeChild => {
    const slot = setupAt ?? new Slot(null, null)
    setupAt = null
    const x = (slot.x = new CompatInstance(slot, render, props, given))
    const end = (): void => {
      x.dead = true
      dirty.delete(x)
      x.track?.dispose()
      x.shown?.dispose()
      x.stops?.()
      x.wait?.()
      _disposeAll(x.ends)
      _disposeAll(x.keeps ?? [])
      endHooks(x)
    }
    // The scope ends before the subtree: a parent's cleanups run before its children's.
    // The server has none, and nothing to end.
    getCurrentScope()?.add(end)
    const error = run(x)
    // A component without a hook of the layer runs once, and a server renders once: there the hooks stay with the mount.
    if (x.waits || (!_requestOwner() && (error || !x.given))) endRun(x, _takeRunHooks(), error !== undefined)
    if (error) throw error.err

    return slot as unknown as VNodeChild
  }
  ;(component as unknown as { _compat: true })._compat = true

  return component
}

// ─── Positions ───────────────────────────────────────────────────────────────

type Place = [parent: Node, anchor: Node | null]

/** What the renderer sees: a Fragment that mounts itself. The server renders its `children`. */
abstract class Live {
  static {
    // Every VNode has its parts and its mark from one place, this one too.
    Object.defineProperties(this.prototype, Object.getOwnPropertyDescriptors(_createVNode(Fragment, {}, [], null)))
  }

  abstract get children(): VNodeChild[]

  abstract _hydrate(
    node: ChildNode | null,
    parent: Node,
    anchor: Node | null,
    h: Hydrate | null,
    ...walk: HydrateWalk | []
  ): [Cleanup, ChildNode | null]

  _mount(parent: Node, anchor: Node | null): Cleanup {
    return this._hydrate(null, parent, anchor, null)[0]
  }
}

/** One child position. */
class Slot extends Live {
  /** The vnode (or text, list, …) shown here. */
  v: VNodeChild
  /** Its index in the parent's list. */
  i = 0
  /** The element, the text, or the comment before foreign content. */
  n: Node | null = null
  /** The comment after foreign content, or after a slot the renderer holds. */
  e: Node | null = null
  /** The renderer's cleanup for what it mounted here. */
  c: Cleanup | null = null
  /** Child positions. */
  k: Slot[] | null = null
  x: CompatInstance | null = null
  /** The context owner its content is mounted under. */
  o: EffectScope | null = null
  /** Host: the props its element has now. */
  p: Props | null = null
  /** Host: keys that go through a stable function. Foreign: the props it sees. */
  w: Props | null = null
  /** Host: tells accessors that a function changed. */
  r: Signal<number> | null = null
  h: Holes | null = null
  /** Shows the content on the nodes the server sent. Set while the component still waits for it. */
  t: Cleanup | null = null

  constructor(
    readonly up: Slot | null,
    v: VNodeChild,
  ) {
    super()
    this.v = v
  }

  get children(): VNodeChild[] {
    const { x } = this
    // The server puts marks around the content of a function.
    if (x?.asks) return [(() => x.out) as VNodeChild]

    return [x ? x.out : this.v]
  }

  _hydrate(
    node: ChildNode | null,
    parent: Node,
    anchor: Node | null,
    h: Hydrate | null,
    ...walk: HydrateWalk | []
  ): [Cleanup, ChildNode | null] {
    const { x } = this
    // One inside another slot is ended by that slot.
    const end = this.up ? noop : (): void => pass(() => remove(this))
    if (x && h && walk.length && isMarked(x, node)) {
      const close = walk[0](node)
      if (close) return [end, keep(this, node, close, h, walk)]
    }
    const outerHydrate = hydrate
    const outerAt = at
    hydrate = h
    at = node
    try {
      pass(() => {
        this.o = getContextOwner()
        if (this.up && !x) fill(this, this.v, parent, anchor)
        else mountKids(this, rootKids(x ? x.out : this.v), parent, anchor)
        if (x) settle(x)
        // Without a parent slot nobody else knows where this content ends.
        if (!this.up) this.e = parent.insertBefore(document.createComment(''), at ?? anchor)
        // The server did not wait here and marked nothing. A walk that has an element of ours removes the nodes that nobody takes.
        if (x?.waits && at) {
          const ours = parent.insertBefore(document.createElement('i'), at)
          queueMicrotask(() => ours.remove())
        }
      })

      return [end, at]
    } finally {
      hydrate = outerHydrate
      at = outerAt
    }
  }
}

/** Does what the server sent for `x` start at `node`, a mark? In this browser its body may not ask, when it has the answer elsewhere. */
function isMarked(x: CompatInstance, node: ChildNode | null): node is Comment {
  if ((node as Comment | null)?.data !== '$' || node!.nodeType !== 8) return false
  const kind = kindOf(rootKids(x.out)[0])

  return x.asks !== null || kind === TEXT || kind === HOST
}

/**
 * The server marked where the content of `s` starts and ends: it is shown on these nodes. While the component waits they stay
 * as they are, and they go with it. Gives back the node a walk goes on at.
 */
function keep(s: Slot, open: Comment, close: Comment, h: Hydrate, [, next, walking]: HydrateWalk): ChildNode | null {
  const after = next(close.nextSibling)
  s.o = getContextOwner()
  s.n = open
  s.e = close
  s.k = []
  s.t = () =>
    pass(() => {
      const parent = close.parentNode!
      const was = walking(true)
      s.t = s.n = s.e = null
      try {
        // What is left the server showed, and this browser does not.
        clearContent(parent, s._hydrate(next(open.nextSibling), parent, close, h)[1], close)
      } finally {
        walking(was)
      }
      open.remove()
      close.remove()
    })
  if (!s.x!.waits) s.t()

  return after
}

/**
 * Children handed to a PYREON component. It decides when and where to show
 * them, so each mount is its own position; a new render reaches all of them.
 */
export class Hole extends Live {
  live: Set<Slot> = new Set()
  /** Somebody took it apart, as a list does to wrap each child: that is not live, so it needs the next ones as well. */
  taken = false

  constructor(public v: VNodeChild) {
    super()
  }

  get children(): VNodeChild[] {
    this.taken = true

    return rootKids(this.v)
  }

  /** The first element shown, for a component that animates its child. */
  get el(): Node | null {
    for (const s of this.live) return first(s)
    return null
  }

  _hydrate(
    node: ChildNode | null,
    parent: Node,
    anchor: Node | null,
    h: Hydrate | null,
  ): [Cleanup, ChildNode | null] {
    const s = new Slot(null, this.v)
    this.live.add(s)
    const [cleanup, next] = s._hydrate(node, parent, anchor, h)

    return [
      () => {
        this.live.delete(s)
        cleanup()
      },
      next,
    ]
  }

  /** Show `v` from now on. Returns whether somebody has to be told to read it again. */
  set(v: VNodeChild): boolean {
    const changed = this.v !== v
    this.v = v
    if (changed) {
      for (const s of this.live) {
        runWithContextOwner(s.o, () => patchKids(s, rootKids(v), s.e!.parentNode!, s.e))
      }
    }

    return changed && (this.taken || !this.live.size)
  }
}

// ─── Where a position is ─────────────────────────────────────────────────────

function first(s: Slot): Node | null {
  if (s.n) return s.n
  for (const k of s.k ?? []) {
    const n = first(k)
    if (n) return n
  }

  return null
}

function last(s: Slot): Node | null {
  if (s.e || s.n) return s.e ?? s.n
  const kids = s.k ?? []
  for (let i = kids.length; i--; ) {
    const n = last(kids[i] as Slot)
    if (n) return n
  }

  return null
}

/** The parent node of a position's content, and the node that follows it. */
function place(s: Slot): Place {
  if (!s.up) return [s.e!.parentNode!, s.e]
  const end = last(s)
  if (end) return [end.parentNode!, end.nextSibling]
  const { up } = s
  const kids = up.k!
  for (let i = kids.indexOf(s) + 1; i < kids.length; i++) {
    const n = first(kids[i] as Slot)
    if (n) return [n.parentNode!, n]
  }

  return up.n ? [up.n, null] : place(up)
}

function nodesOf(s: Slot): Node[] {
  const list: Node[] = []
  const end = last(s)
  for (let n = first(s) ?? end; n; n = n === end ? null : n.nextSibling) list.push(n)

  return list
}

// ─── Mount ───────────────────────────────────────────────────────────────────

function mountKids(s: Slot, list: VNodeChild[], parent: Node, anchor: Node | null): void {
  s.k = []
  for (const v of list) fill(kid(s, v), v, parent, anchor)
}

function kid(s: Slot, v: VNodeChild): Slot {
  const slot = new Slot(s, v)
  slot.i = s.k!.push(slot) - 1

  return slot
}

/** Mount `v` into an empty position, before `anchor`. */
function fill(s: Slot, v: VNodeChild, parent: Node, anchor: Node | null): void {
  s.v = v
  const kind = kindOf(v)
  if (kind === EMPTY) return
  if (kind === LIST) return mountKids(s, listOf(v), parent, anchor)
  const vnode = v as VNode
  if (kind === TEXT) {
    const text = _childText(v)
    s.c = make(text, parent, anchor)
    // The node just before the cursor. Hydration may have stepped over others.
    let n = at ?? anchor ? (at ?? anchor)!.previousSibling : parent.lastChild
    while (n && (n as Text).data !== text) n = n.previousSibling
    s.n = n
  } else if (kind === HOST) fillHost(s, vnode, parent, anchor)
  else if (kind === COMPONENT) {
    setupAt = s
    s.c = make(vnode, parent, anchor)
    setupAt = null
  } else {
    s.n = parent.insertBefore(document.createComment(''), at ?? anchor)
    s.c = make(typeof v === 'function' || keepsItself(v) ? v : foreign(s, vnode), parent, anchor)
    s.e = parent.insertBefore(document.createComment(''), at ?? anchor)
  }
}

function fillHost(s: Slot, vnode: VNode, parent: Node, anchor: Node | null): void {
  s.k = []
  s.w = {}
  const props: Props = {
    ref: (el: Element | null) => {
      s.n = el
    },
  }
  const given = (s.p = _hostVNode(vnode).props)
  for (const key in given) if (key !== 'ref' && !isCapture(key)) props[key] = wire(s, key, raw(given, key))
  if (vnode.type === 'select') startSelect(props)
  for (const c of vnode.children) kid(s, c)
  s.c = make(_createVNode(vnode.type, props, s.k as unknown as VNodeChild[], null), parent, anchor)
  // The renderer knows no list as a value.
  if (Array.isArray(props.value)) writeProp(s.n as Element, 'value', props.value)
  keepField(s)
  for (const key in given) if (isCapture(key)) capture(s, key)
  // The browser itself looks at `autofocus` only once per page.
  if (given.autoFocus && !hydrate) layout(() => (s.n as HTMLElement | null)?.focus())
  attach(s)
}

/** A handler or accessor that calls the CURRENT render's function. */
function wire(s: Slot, key: string, value: unknown): unknown {
  if (typeof value !== 'function') return value
  const now = (): unknown => (s.p ?? (s.v as VNode | null)?.props)?.[key]
  // A Pyreon component has its props there, as they were written: frozen, or with a getter.
  if (!s.h) s.w![key] = 1
  if (EVENT_RE.test(key)) {
    return (...args: unknown[]) => {
      try {
        return (now() as ((...args: unknown[]) => unknown) | undefined)?.(...args)
      } catch (err) {
        if (!s.p) {
          throw err
        }
        // An element's handler: the browser reports the error, and the handlers further up run too.
        ;(globalThis.reportError ?? console.error)(err)
      }
    }
  }
  s.r ??= signal(0)

  const read = (): unknown => {
    s.r!()
    const v = now()
    return typeof v === 'function' ? v() : v
  }
  if (s.h || key !== 'value') return read

  // Each render asks the accessor again. What the field shows already is not written, and one that stays without a value keeps the user's text.
  return Object.assign(read, {
    _spread: () => {
      let written: unknown = read

      return (text: unknown): boolean => {
        const was = written
        written = text

        return was !== read && (text == null ? was == null : shows(s.n as Field, text))
      }
    },
  })
}

/** `onClickCapture`: a listener of its own, for the way down. It goes with its element, and calls nothing once the handler is gone. */
function capture(s: Slot, key: string): void {
  s.w![key] = 1
  s.n!.addEventListener(key.slice(2, -7).toLowerCase(), (e) => (s.p?.[key] as ((e: Event) => void) | undefined)?.(e), true)
}

/** `when`: a layer whose refs are set before the effects of all components says so on the function. */
type Ref = (((el: Node | null) => unknown) & { when?: 0 | 1 }) | { current: unknown } | null | undefined

/** Refs are effects of the element: set once the DOM is in place. What the last one did ends just before that. */
function attach(s: Slot): void {
  const { ref } = (s.v as VNode).props as { ref?: Ref }
  if (!ref) return detach(s)
  const el = s.n
  const when = (ref as { when?: 0 | 1 }).when ?? LAYOUT
  const e = ((s.w!.ref as CompatEffect | undefined) ??= s.w!.ref = { when, owner: null, fn: noop })
  e.fn = () => {
    const cleanup = typeof ref === 'function' ? ref(el) : void (ref.current = el)
    return typeof cleanup === 'function' ? cleanup : () => releaseRef(ref)
  }
  queues[when].push(e)
}

/** Once the DOM of the pass is in place, for the renderer itself, or for a component that is still there. */
function layout(fn: () => void, owner: CompatInstance | null = null): void {
  queues[LAYOUT].push({ when: LAYOUT, owner, fn })
}

function detach(s: Slot): void {
  const e = s.w?.ref as CompatEffect | undefined
  if (!e) return
  delete s.w!.ref
  e.fn = () => undefined
  endEffect(e)
}

/** A VNode by its class, as a signal of the Preact layer is: a value that can also be shown. */
const isValue = (v: object): boolean => _isVNode(v) && !Object.hasOwn(v, 'type') && !keepsItself(v)

/** Children (and elements in props) of a Pyreon component stay live positions. */
function convert(s: Slot, path: string, v: unknown): unknown {
  const holes = s.h!
  if (path === 'children' && holes.own) {
    holes.own.set(v as VNodeChild)

    return holes.own
  }
  const shown = path.startsWith('children')
  if (Array.isArray(v)) {
    if (!shown) return v
    if (holdsMatch(v)) return v.map((c, i) => convert(s, `${path}.${i}`, c))
  } else if (!_isVNodeLike(v) || (!shown && isValue(v))) return v
  else if (_isVNode(v) && (v.type === Match || (shown && holdsMatch(v)))) {
    const { children, props } = v
    return {
      ...v,
      children: children.map((c, i) => convert(s, `children.${path}.${i}`, c) as VNodeChild),
      props: { ...props, children: convert(s, `children.${path}`, props.children) },
    }
  }
  const hole = holes.at[path]
  // A live position of a component above, passed on: the one that made it keeps it up to date.
  if (!hole && v instanceof Hole) return v
  if (!hole) return (holes.at[path] = new Hole(v as VNodeChild))
  if (hole.set(v as VNodeChild)) holes.tell(shown ? 'children' : path)

  return hole
}

/** The props of a Pyreon component: elements in them are live positions, live props stay live. */
function look(s: Slot, type: VNode['type'], props: Props): Props {
  const all = Object.getOwnPropertyDescriptors(props)
  // What brings its own mount, a Portal, reads its props once, there: a getter is its value of now.
  // `Portal()` makes new getters each time, and only another value is another target.
  if ('_mount' in props) for (const key in all) if (all[key]!.get) all[key] = { value: props[key], enumerable: true }
  // A provider that is given children only later is no other one.
  if (typeof type === 'function' && _isShowingChildren(type)) all.children ??= { value: undefined, enumerable: true }
  // A lazy component of ours mounts a compat one: it must see its children as written.
  if (!('__load' in Object(type))) {
    for (const key in all) {
      const d = all[key] as PropertyDescriptor
      if (!d.get) d.value = convert(s, key, d.value)
    }
  }

  return (s.w = Object.defineProperties({}, all))
}

/**
 * The component as the renderer calls it. What a provider of ours returns, its children, is a live position from then
 * on, so it is set up once (see `_showsChildren`). Any other that returned them has to look at the next ones again.
 */
function returning(s: Slot, type: ComponentFn): ComponentFn {
  // A proxy, because the renderer also asks for the name and the marks of a component.
  return new Proxy(type, {
    apply(target, self, args) {
      const holes = s.h!
      const out: unknown = Reflect.apply(target, self, args)
      const { value, get } = Object.getOwnPropertyDescriptor(s.w!, 'children')!
      if (get || Array.isArray(out) || !(out === value || (out == null && value == null))) return out
      if (_isShowingChildren(type)) return (holes.own = holes.at.children ??= new Hole(value as VNodeChild))
      if (holes.setup.has('children') || holes.followers.children) holes.once = true

      return out
    },
  })
}

/** The vnode of a Pyreon component, with props that follow the renders. */
function foreign(s: Slot, vnode: VNode): VNode {
  const live = {}
  const holes = (s.h = new Holes())
  const props = look(s, vnode.type, componentProps(vnode))
  for (const key in props) {
    const v = raw(props, key)
    Object.defineProperty(live, key, {
      enumerable: true,
      configurable: true,
      ...(EVENT_RE.test(key) && typeof v === 'function'
        ? { value: wire(s, key, v) }
        : {
            get: () => {
              const value: unknown = s.w?.[key]
              holes.follow(key)
              if (_peekCurrentHooks()) holes.setup.add(key)

              // An effect runs again with the next one. Anybody else gets the same function every time, so a listener can go.
              return !_t.e && isPlain(key, value) ? (holes.calls[key] ??= newest(s, key, value)) : value
            },
          }),
    })
  }

  const { type } = vnode

  return _createVNode(typeof type === 'function' && 'children' in props ? returning(s, type) : type, live, [], vnode.key)
}

/** Whether a prop needs another setup: it has changed, and the page shows what the last setup read. */
function needsSetup(holes: Holes, key: string, was: Props, props: Props): boolean {
  if (key === 'ref' || !(holes.stays(key) || (key === 'children' && holes.once))) return false
  const old = raw(was, key)
  const now = raw(props, key)
  // A live position shows other elements by itself.
  if (old instanceof Hole) return old.v !== now && (old.taken || !(Array.isArray(now) || _isVNodeLike(now)))
  if (old === now) return false
  if (EVENT_RE.test(key) && typeof now === 'function') return false

  return holes.called.has(key) || !isSame(key, was[key], props[key])
}

/** Give a mounted Pyreon component its new props. False: it has to be mounted again. */
function patchForeign(s: Slot, vnode: VNode): boolean {
  const { type } = vnode
  const was = s.w
  if (!was) return false
  const props = componentProps(vnode)
  for (const key in props) if (!(key in was)) return false
  const holes = s.h!
  const { children } = props
  if (!holes.own && typeof children === 'function' && children !== was.children) return false
  for (const key in was) if (!(holes.own && key === 'children') && needsSetup(holes, key, was, props)) return false
  s.v = vnode
  const now = look(s, type, props)
  for (const key in was) {
    const v = raw(now, key)
    const old = raw(was, key)
    if (v === old || (EVENT_RE.test(key) && typeof v === 'function')) continue
    // The first run of a component gets live props, one with hooks a copy from then on: the same value is no change.
    if (typeof old === 'function' && Object.getOwnPropertyDescriptor(was, key)!.get && was[key] === now[key]) continue
    // A portal's target, a list's key function: read once.
    if (typeof type !== 'function') return false
    holes.tell(key)
  }

  return true
}

// ─── Unmount ─────────────────────────────────────────────────────────────────

/** End a position. Its nodes stay; it keeps nothing of the old tree. */
function drop(s: Slot): void {
  const { c, k, x } = s
  detach(s)
  s.c = s.k = s.x = s.p = null
  // A Pyreon component can read its props while it ends, as in `onUnmount(() => props.onClose())`.
  if (!s.h) s.v = s.w = s.r = null
  // A component's cleanups run before its children's, an element leaves after them.
  if (x) c?.()
  for (const child of k ?? []) drop(child)
  if (!x) c?.()
  // The cleanups had it still: an error of one goes to the boundary above.
  s.v = s.w = s.h = s.r = s.n = s.e = s.o = s.t = null
  // What its cleanups asked for once all of it has left the page.
  if (x) settle(x)
}

function remove(s: Slot): void {
  const nodes = nodesOf(s)
  drop(s)
  for (const n of nodes) n.parentNode?.removeChild(n)
}

// ─── Update ──────────────────────────────────────────────────────────────────

/** Show `v` where `s` shows something now. `anchor` follows the position. */
function patch(s: Slot, v: VNodeChild, parent: Node, anchor: Node | null): void {
  const old = s.v
  // The same element as last time: nothing under it changes from above.
  if (old === v) return
  const kind = kindOf(v)
  if (kind === kindOf(old)) {
    if (kind === EMPTY || kind === LIST) {
      s.v = v
      if (kind) patchKids(s, listOf(v), parent, anchor)
      return
    }
    if (kind === TEXT) {
      s.v = v
      const text = _childText(v)
      if ((s.n as Text).data !== text) (s.n as Text).data = text

      return
    }
    const vnode = v as VNode
    if (vnode.type === (old as VNode).type) {
      if (kind === HOST) return patchHost(s, vnode)
      const { x } = s
      if (kind === COMPONENT && x && !x.dead) {
        const props = componentProps(vnode)
        s.v = v
        if (x.skip?.(props)) return
        x.props = props
        x.asked.push(ALWAYS)

        return rerender(x, [parent, anchor])
      }
      if (kind === FOREIGN && patchForeign(s, vnode)) return
    }
  }
  remove(s)
  fill(s, v, parent, anchor)
}

/** A form that is reset shows the last render, as in React. A number that is being typed is left alone. */
function keepDefault(field: Field, value: unknown): void {
  if (value == null || !('defaultValue' in field) || field.defaultValue === field.value) return
  if (field.type !== 'number' || field !== document.activeElement) field.defaultValue = field.value
}

function patchHost(s: Slot, vnode: VNode): void {
  const el = s.n as Element
  const old = s.p!
  const { ref } = (s.v as VNode).props
  const props = (s.p = _hostVNode(vnode).props)
  let bump = false
  s.v = vnode
  const set = (key: string): void => {
    if (key in s.w!) bump ||= !EVENT_RE.test(key)
    else if (isCapture(key)) capture(s, key)
    else {
      const cleanup = writeProp(el, key, wire(s, key, raw(props, key)))
      if (cleanup) {
        const { c } = s
        s.c = () => {
          cleanup()
          c?.()
        }
      }
    }
  }
  const changed = (key: string): boolean => {
    const a = raw(old, key)
    const b = raw(props, key)
    if (key === 'ref' || (key === 'defaultValue' && vnode.type === 'select')) return false
    // The user may have changed a controlled field since the last render. The
    // text cursor stays where it is when the field shows the value already. A
    // box keeps what was written last, so a new value is written.
    if (key === 'value' && b != null) return !shows(el as Field, b)
    // Vue leaves the box alone until a render gives another value, and its elements have no `_host`.
    if (key === 'checked' && b != null && (vnode as HostVNode)._host && (el as Field).checked !== b) return true

    return a !== b && !(a && b && typeof a === 'object' && typeof b === 'object' && shallowEqualProps(a as Props, b as Props))
  }
  for (const key in old) if (!(key in props) && key !== 'ref') set(key)
  for (const key in props) if (key !== 'value' && changed(key)) set(key)
  patchKids(s, vnode.children, el, null)
  // A select takes its value once the options are there.
  if ('value' in props) {
    keepField(s)
    const field = el as Field
    // A Pyreon component that is no `nativeCompat` one gives a function.
    let { value } = props
    if (typeof value === 'function' || changed('value')) set('value')
    // What a function gives can be a signal.
    while (typeof value === 'function') value = runUntracked(value as () => unknown)
    // The accessor writes after the batch, and the lines below read the field now.
    if (bump && value != null && !shows(field, value)) writeProp(el, 'value', value)
    keepDefault(field, value)
  }
  // The accessors read the functions of this render, once the options of a select are there.
  if (bump) s.r!.set(s.r!.peek() + 1)
  if (ref !== vnode.props.ref) attach(s)
}

const keyOf = (v: VNodeChild): unknown => (v as VNode | null)?.key ?? null

/**
 * React's rules: a child with a key is found by it, one without a key by its
 * index (`null` and `false` hold their place), and an only child by its key
 * alone.
 */
function patchKids(s: Slot, list: VNodeChild[], parent: Node, anchor: Node | null): void {
  const old = s.k!
  const kids: Slot[] = []
  let found: Map<unknown, Slot> | null = null
  const id = (v: VNodeChild, i: number): unknown => {
    const key = keyOf(v)
    return key === null ? i : `$${key as string}`
  }
  list.forEach((v, i) => {
    let o = old[i]
    if (list.length === 1 && kindOf(v)) o = old.find((k) => kindOf(k.v) && keyOf(k.v) === keyOf(v))
    else if (found || !o || id(o.v, i) !== id(v, i)) {
      found ??= new Map(old.slice(i).map((k) => [id(k.v, k.i), k]))
      o = found.get(id(v, i))
      found.delete(id(v, i))
    }
    kids.push(o ?? new Slot(s, null))
  })
  const kept = new Set(kids)
  for (const o of old) if (!kept.has(o)) remove(o)
  // `cur` is where the next child goes; children that stay in order are not moved.
  let cur = anchor
  for (const o of old) {
    const n = first(o)
    if (n) {
      cur = n
      break
    }
  }
  s.k = kids
  let placed = -1
  kids.forEach((k, i) => {
    let next = cur
    if (first(k)) {
      if (k.i < placed) for (const n of nodesOf(k)) parent.insertBefore(n, cur)
      else {
        placed = k.i
        next = cur = last(k)!.nextSibling
      }
    }
    k.i = i
    patch(k, list[i] as VNodeChild, parent, next)
  })
}
