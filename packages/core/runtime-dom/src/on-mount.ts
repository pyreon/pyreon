/**
 * When `onMount` hooks run (#5537): all setups, then the insertion, then the hooks, children before parents.
 *
 * One OPERATION is one outermost mount: `mount()`, `hydrateRoot()`, a run of a reactive boundary, the late part of an
 * async or lazy component. A component with an `onMount` that is built meanwhile joins the list, and the operation runs
 * the list when its tree is inserted and its cleanup recorded. A nested boundary finds the operation open and joins. What
 * a hook changes on the page is an operation of its own: its hooks have run when the change is done.
 *
 * What this module holds is a pointer to the open list, restored in a `finally`: a mount that throws leaves nothing
 * behind, its list is garbage. A component that is removed while its hooks wait clears its own entry.
 */
import { type LifecycleHooks, SuspenseBoundaryContext, useContext } from '@pyreon/core'
import { type EffectScope, runWithContextOwner } from '@pyreon/reactivity'
import { _captureOwners, _devOwner, _leaveOwnerFrame, _of, _openOwnerFrame, _swapPendingOwner } from '@pyreon/reactivity/internal'
import { guardHook } from './teardown'

/** A mounted component's hooks. One-letter fields: one object per component with a hook, in every bundle. */
export interface Mounted {
  /** The `onMount` hooks that still have to run. */
  f: LifecycleHooks['mount']
  /** What runs at unmount: the `onUnmount` hooks, then the cleanups the `onMount` hooks returned. */
  u: (() => unknown)[] | null
  /** The component's scope: what the hooks create belongs to it. Null once it is known to hold nothing. */
  s: EffectScope | null
  /** The component's name, for reports. */
  n: string
}

/** What waits for the open operation, by component; `undefined` while none is open, and for a hook. */
let waiting: (() => void)[] | undefined

/**
 * Run `mount` as one operation: part of the open one, or its own. Its own is a root (`at` is null), and an update of
 * content that is in the document already (`at` is where it goes). A signal written by a setup can cause one in the
 * middle of a build. It is no part of that build: its hooks run when it is inserted, and they are not lost when the build
 * throws. The flush that brings such an update has closed the frame of the build (`_of`).
 *
 * `mount` gets its arguments here, so that a boundary makes no function for this. It records the cleanup of what it
 * mounted: a hook may be the one that ends the boundary.
 */
export function runMount<T, A = void, B = void, C = void>(
  at: Node | null,
  mount: (a: A, b: B, c: C) => T,
  a?: A,
  b?: B,
  c?: C,
): T {
  const outer = waiting
  if (outer && at && (_of.d || !at.isConnected)) return mount(a!, b!, c!)
  const runs: (() => void)[] = (waiting = [])
  const frame = _openOwnerFrame()
  const depth = _of.d
  try {
    const result = mount(a!, b!, c!)
    // What it built belongs to the cleanup it recorded, and not to a build around it.
    _of.l.length = frame
    // For a hook no operation and no build is open, so what it mounts is an operation of its own.
    waiting = undefined
    _of.d = 0
    for (const run of runs) run()

    return result
  } finally {
    waiting = outer
    _of.d = depth
    // What a mount that threw had built is left to the build around it, which ends it when it fails too.
    _leaveOwnerFrame(frame)
  }
}

/** Run `run` when the open operation has everything in its place. */
export function whenBuilt(run: () => void): void {
  // No operation is open for an element built by a component called by hand.
  if (waiting) waiting.push(run)
  else run()
}

/** The list of the open operation. What is in it runs when the tree is inserted, and is dropped when the mount throws. */
export const openOperation = (): (() => void)[] | undefined => waiting

/** For React and Preact mode: `fn` as if no operation was open. The hooks it starts run at once, with the effects of the layer. */
export function atOnce(fn: () => void): void {
  const outer = waiting
  waiting = undefined
  try {
    fn()
  } finally {
    waiting = outer
  }
}

/**
 * The component is built: its hooks wait for the open operation. Called where it was built, for the owners. Its scope is
 * the context owner of a hook: it resolves what the component sees, and a `provide()` in a hook stays in the component.
 * The content owner is the boundary around it, so an effect made in a hook ends with that boundary's content, before it
 * sees the value that removes it.
 */
export function enqueue(m: Mounted): void {
  if (!m.f) return
  const owners = runWithContextOwner(m.s, _captureOwners)
  const run = (): void =>
    owners(() => {
      // Removed while it waited. Or a `<Suspense>` keeps it off-screen, so it is not on the page yet.
      if (!m.f || useContext(SuspenseBoundaryContext)?.hold(() => whenBuilt(run))) return
      for (const fn of m.f) {
        const hook = (): void => {
          // An earlier hook removed the component.
          const cleanup = m.f && m.s!.runInScope(fn)
          if (!cleanup) return
          // This hook removed the component: nobody else will run its cleanup.
          if (!m.f) guardHook(cleanup, m.n)
          else (m.u ??= []).push(cleanup)
        }
        guardHook(process.env.NODE_ENV !== 'production' ? () => devLate(m.s!, hook) : hook, m.n, undefined, true)
      }
      // Keep only what the unmount needs.
      m.f = null
      if (m.s!._isDroppable()) m.s = null
    })
  whenBuilt(run)
}

/** Dev only: a `provide()` in a hook is late (`_claimContextOwner`), and warns. */
function devLate(scope: EffectScope, hook: () => void): void {
  const prevPending = _swapPendingOwner(scope)
  const prevLate = _devOwner!.late
  _devOwner!.late = true
  try {
    hook()
  } finally {
    _swapPendingOwner(prevPending)
    _devOwner!.late = prevLate
  }
}
