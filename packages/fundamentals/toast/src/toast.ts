import type { VNodeChild } from '@pyreon/core'
import { computed, isServer, signal } from '@pyreon/reactivity'
import { _holds } from '@pyreon/reactivity/internal'
import type { Toast, ToastOptions, ToastPromiseOptions, ToastType } from './types'

// ─── State ───────────────────────────────────────────────────────────────────

let _idCounter = 0

/**
 * Why a toast's countdown is suspended right now.
 *
 * Three INDEPENDENT sources can hold the auto-dismiss clock, and they overlap
 * in ordinary use — a keyboard user tabs into a toast (`focus`) and then moves
 * the mouse across the stack and off it again (`hover` in, `hover` out). A
 * single boolean cannot express that: the `hover` release cleared the `focus`
 * hold and the toast dismissed itself out from under the reader.
 *
 * Holds are tracked BY IDENTITY rather than by a count, which is the same
 * reason the context stack removes frames by identity: a count that misses one
 * release (a focused close button removed by an auto-dismiss may never fire
 * `focusout`) is stuck forever, whereas a stranded `'focus'` hold is cleared by
 * the very next `focusout`.
 */
export type PauseSource = 'hover' | 'focus' | 'hidden'

/**
 * The sources currently holding the clock. Non-empty ⟹ paused. A toast created
 * during this window must NOT start counting down unseen — `startTimer` defers
 * arming it to the release of the last hold. Mirrors react-hot-toast / sonner's
 * global paused state, refined by source.
 */
const _pauseHolds = new Set<PauseSource>()

const DEFAULT_DURATION = 4000

/**
 * How long a dismissed toast lingers in the `'exiting'` state before it is
 * hard-removed from the store — long enough for the CSS leave transition
 * (`.pyreon-toast--exiting`, 200ms in `styles.ts`) to finish. A `dismiss` is
 * SOFT: it flips the toast to `'exiting'` (playing the fade + collapse) and
 * schedules the removal after this delay. `remove` is the HARD, instant path.
 *
 * The store owns the timing (not the mounted Toaster) so the leave still
 * completes headless — mirrors react-hot-toast's `dismiss` (soft) / `remove`
 * (hard) split. Kept in lock-step with the CSS by convention; both live in this
 * package.
 */
export const LEAVE_DURATION = 200

/**
 * App-wide default auto-dismiss duration, settable via `<Toaster duration={…}>`.
 * The store is module-level (toasts can be created before the Toaster mounts),
 * so the Toaster writes this default on setup and `addToast` reads it for any
 * toast that doesn't specify its own `duration`. Falls back to DEFAULT_DURATION
 * when no Toaster has set it.
 */
let _defaultDuration = DEFAULT_DURATION

/** @internal Set the app-wide default duration. Called by `<Toaster duration>`. */
export function _setDefaultDuration(ms: number): void {
  _defaultDuration = ms
}

/** @internal Read the app-wide default duration (so a Toaster can restore it). */
export function _getDefaultDuration(): number {
  return _defaultDuration
}

/**
 * Largest delay `setTimeout` can hold — it stores the delay as a signed 32-bit
 * integer, and anything above this (including `Infinity`) OVERFLOWS to ~1ms.
 */
const MAX_TIMER_DELAY = 2 ** 31 - 1

/**
 * Normalise a duration to "ms to wait" or `0` (= persistent). `Infinity` is
 * the natural way to write "never auto-dismiss", and it used to overflow the
 * timer and dismiss the toast immediately; `NaN` and negative values did the
 * same. Anything that cannot be a real countdown is persistent.
 */
function normalizeDuration(ms: number): number {
  if (!(ms > 0) || !Number.isFinite(ms) || ms > MAX_TIMER_DELAY) return 0
  return ms
}

let _warnedServer = false

/**
 * Hard cap on the queue. Without this, runaway loops (e.g. a toast call from
 * inside an effect that re-fires on every store mutation, or a WebSocket
 * `onmessage` that surfaces every event as a toast) accumulate forever and
 * each `_toasts.set([..._toasts(), t])` write becomes O(N) — the queue's
 * memory + per-write spread cost grow unboundedly. Beyond ~20 visible toasts
 * the user can't read them anyway, so newest-wins (drop oldest) is the right
 * policy. 50 is generous headroom for legitimate burst patterns (form
 * validation surfacing many errors at once, batch import results).
 */
export const MAX_TOASTS = 50

/**
 * Module-level signal holding the active toast stack.
 * Consumed by the `Toaster` component.
 */
export const _toasts = signal<Toast[]>([])

/**
 * `id → Toast` lookup, derived once per `_toasts` change.
 *
 * Load-bearing for the Toaster's per-row reactivity. `<For by={id}>` rows mount
 * ONCE per key (W22 contract) — the `item` passed to the render callback is a
 * snapshot, so reading `toast.message`/`type`/`state` off it goes stale when an
 * update/promise-transition/entering→visible promotion REPLACES the toast
 * object under the same id. Each `ToastItem` instead reads its live fields via
 * `_toastMap().get(id)` inside reactive thunks, so a single update patches only
 * that toast's text node / className in place — 0 component re-renders. Same
 * pattern as `@pyreon/flow`'s `nodeMap` (O(N) rebuild once + O(1) per-row get,
 * never the O(N²) of a per-row `_toasts().find()`).
 */
export const _toastMap = computed(() => {
  const m = new Map<string, Toast>()
  for (const t of _toasts()) m.set(t.id, t)
  return m
})

// ─── Internal helpers ────────────────────────────────────────────────────────

function generateId(): string {
  return `pyreon-toast-${++_idCounter}`
}

function startTimer(t: Toast): void {
  if (t.duration <= 0) return
  t.remaining = t.duration
  // Created (or resurrected via update) while the container is hover/focus
  // paused: hold the full duration but DON'T arm the timer — else it would
  // count down and dismiss under the user's cursor. `_resumeAll` arms it (its
  // `duration > 0 && timer === undefined && remaining > 0` guard matches).
  if (_pauseHolds.size > 0) {
    t.timerStart = 0
    t.timer = undefined
    return
  }
  t.timerStart = Date.now()
  t.timer = setTimeout(() => dismiss(t.id), t.duration)
}

function addToast(message: string | VNodeChild, options: ToastOptions = {}): string {
  const id = generateId()
  // The store is a module singleton — on a server it is shared by EVERY
  // request. A toast raised while rendering one request would otherwise be
  // rendered into the next user's page. Toasts are client-side feedback; on
  // the server this is a no-op.
  if (isServer) {
    if (process.env.NODE_ENV !== 'production' && !_warnedServer) {
      _warnedServer = true
      console.warn(
        '[Pyreon] toast() was called on the server and was ignored — the toast store is process-wide, ' +
          'so a server-side toast would leak into other requests. Raise toasts from client code (an event handler or onMount).',
      )
    }
    return id
  }
  const t: Toast = {
    id,
    message,
    type: options.type ?? 'info',
    duration: normalizeDuration(options.duration ?? _defaultDuration),
    description: options.description,
    icon: options.icon,
    dismissible: options.dismissible ?? true,
    dismissLabel: options.dismissLabel,
    action: options.action,
    onDismiss: options.onDismiss,
    state: 'entering',
    timer: undefined,
    leaveTimer: undefined,
    remaining: 0,
    timerStart: 0,
  }

  startTimer(t)

  // Append + cap at MAX_TOASTS, evicting oldest. Cancel the dropped entry's
  // timer + onDismiss so it doesn't fire after eviction (mirrors the dismiss
  // path's cleanup).
  const current = _toasts()
  if (current.length >= MAX_TOASTS) {
    const dropped = current[0]
    // `dropped` is always defined here — the array has >= MAX_TOASTS entries,
    // so index 0 exists; the guard is a defensive narrow for `current[0]`'s
    // `T | undefined` type.
    /* v8 ignore next */
    if (dropped) {
      if (dropped.timer !== undefined) clearTimeout(dropped.timer)
      if (dropped.leaveTimer !== undefined) clearTimeout(dropped.leaveTimer)
      // Fire onDismiss unless it already fired when the toast entered `exiting`
      // (a soft-dismissed toast still counts toward the cap until removed).
      if (dropped.state !== 'exiting') dropped.onDismiss?.()
    }
    _toasts.set([...current.slice(1), t])
  } else {
    _toasts.set([...current, t])
  }

  return id
}

/**
 * SOFT dismiss — flip the toast(s) to `'exiting'` so the CSS leave transition
 * plays, fire `onDismiss` immediately, then hard-remove after `LEAVE_DURATION`.
 * The toast stays in the store (in its slot) during the exit so the row
 * animates in place and its siblings reflow smoothly. Idempotent: a toast
 * already `'exiting'` is left alone (double-click the × / dismiss + auto-timeout
 * race can't fire `onDismiss` twice or schedule a second removal).
 */
function dismiss(id?: string): void {
  const current = _toasts()

  if (id === undefined) {
    let changed = false
    const next = current.map((t) => {
      if (t.state === 'exiting') return t
      changed = true
      return beginExit(t)
    })
    if (changed) _toasts.set(next)
    return
  }

  const idx = current.findIndex((item) => item.id === id)
  if (idx === -1) return
  const match = current[idx] as Toast
  if (match.state === 'exiting') return

  const next = [...current]
  next[idx] = beginExit(match)
  _toasts.set(next)
}

/**
 * Transition one toast into `'exiting'`: clear its auto-dismiss timer, fire
 * `onDismiss`, and schedule the hard `remove`. Returns the new (exiting) Toast
 * object — a fresh reference so `<For>`-row reactivity re-runs the class binding.
 */
function beginExit(t: Toast): Toast {
  if (t.timer !== undefined) clearTimeout(t.timer)
  t.onDismiss?.()
  const leaveTimer = setTimeout(() => remove(t.id), LEAVE_DURATION)
  return { ...t, state: 'exiting', timer: undefined, leaveTimer, remaining: 0, timerStart: 0 }
}

/**
 * HARD remove — drop the toast(s) from the store immediately, with no leave
 * animation. Clears any pending timers. Fires `onDismiss` only if it hasn't
 * already (a still-visible toast removed directly); a toast already `'exiting'`
 * had `onDismiss` fired by `dismiss`. Mirrors react-hot-toast's `toast.remove`.
 */
function remove(id?: string): void {
  const current = _toasts()

  if (id === undefined) {
    for (const t of current) {
      if (t.timer !== undefined) clearTimeout(t.timer)
      if (t.leaveTimer !== undefined) clearTimeout(t.leaveTimer)
      if (t.state !== 'exiting') t.onDismiss?.()
    }
    _toasts.set([])
    return
  }

  const match = current.find((item) => item.id === id)
  if (!match) return

  if (match.timer !== undefined) clearTimeout(match.timer)
  if (match.leaveTimer !== undefined) clearTimeout(match.leaveTimer)
  if (match.state !== 'exiting') match.onDismiss?.()
  _toasts.set(current.filter((item) => item.id !== id))
}

function updateToast(
  id: string,
  updates: Partial<Pick<Toast, 'message' | 'type' | 'duration' | 'description'>>,
): void {
  const current = _toasts()
  const idx = current.findIndex((item) => item.id === id)
  if (idx === -1) return

  const t = current[idx] as Toast
  if (t.timer !== undefined) clearTimeout(t.timer)
  // An update cancels a pending leave and resurrects an `'exiting'` toast back
  // to `'visible'` (e.g. `toast.promise` settling a toast that was mid-dismiss).
  if (t.leaveTimer !== undefined) clearTimeout(t.leaveTimer)

  const updated: Toast = {
    ...t,
    message: updates.message ?? t.message,
    type: updates.type ?? t.type,
    duration: normalizeDuration(updates.duration ?? t.duration),
    description: updates.description ?? t.description,
    state: t.state === 'exiting' ? 'visible' : t.state,
    timer: undefined,
    leaveTimer: undefined,
    remaining: 0,
    timerStart: 0,
  }

  startTimer(updated)

  const next = [...current]
  next[idx] = updated
  _toasts.set(next)
}

// ─── Pause / resume (hover · focus · hidden tab) ────────────────────────────

/**
 * Take a hold on the auto-dismiss clock for `source`, banking each running
 * toast's remaining time.
 *
 * Idempotent per source, which is the whole point of a Set: a repeated
 * `'hover'` enter with no intervening leave does not deepen the hold, so the
 * next `mouseleave` still releases it. (Re-running the banking pass would in
 * fact be harmless — every timer is already cleared — so the guard buys
 * explicitness and an O(1) exit, not correctness. The correctness lives in the
 * Set.)
 */
export function _pauseAll(source: PauseSource = 'hover'): void {
  if (_pauseHolds.has(source)) return
  const wasRunning = _pauseHolds.size === 0
  _pauseHolds.add(source)
  if (!wasRunning) return

  for (const t of _toasts()) {
    if (t.timer !== undefined) {
      clearTimeout(t.timer)
      t.remaining = Math.max(0, t.remaining - (Date.now() - t.timerStart))
      t.timer = undefined
    }
  }
}

/**
 * Release `source`'s hold. The clock only restarts once EVERY source has let
 * go — a `mouseleave` while the keyboard focus is still inside the stack must
 * not resume.
 *
 * An unmatched release (no hold outstanding) still runs the arming pass, which
 * is a no-op for toasts whose timers are already live; that keeps `_resumeAll()`
 * safe to call defensively.
 */
export function _resumeAll(source: PauseSource = 'hover'): void {
  _pauseHolds.delete(source)
  if (_pauseHolds.size > 0) return

  for (const t of _toasts()) {
    // Skip toasts already animating out — resuming must not restart an
    // auto-dismiss timer on a toast whose leave is already in flight.
    if (t.state === 'exiting') continue
    if (t.duration > 0 && t.timer === undefined && t.remaining > 0) {
      t.timerStart = Date.now()
      t.timer = setTimeout(() => dismiss(t.id), t.remaining)
    }
  }
}

// ─── Public imperative API ───────────────────────────────────────────────────

/**
 * Show a toast notification.
 *
 * @example
 * toast("Saved!")
 * toast("Error occurred", { type: "error", duration: 6000 })
 *
 * @returns The toast id — pass to `toast.dismiss(id)` to remove it.
 */
export function toast(message: string | VNodeChild, options?: ToastOptions): string {
  return addToast(message, options)
}

function shortcut(type: ToastType) {
  return (message: string | VNodeChild, options?: Omit<ToastOptions, 'type'>): string =>
    addToast(message, { ...options, type })
}

/** Show a success toast. */
toast.success = shortcut('success')

/** Show an error toast. */
toast.error = shortcut('error')

/** Show a warning toast. */
toast.warning = shortcut('warning')

/** Show an info toast. */
toast.info = shortcut('info')

/** Show a persistent loading toast. Returns id for later update/dismiss. */
toast.loading = (
  message: string | VNodeChild,
  options?: Omit<ToastOptions, 'type' | 'duration'>,
): string => addToast(message, { ...options, type: 'info', duration: 0 })

/** Update an existing toast (message, type, duration, description). */
toast.update = (
  id: string,
  updates: Partial<Pick<ToastOptions, 'type' | 'duration' | 'description'>> & {
    message?: string | VNodeChild
  },
): void => updateToast(id, updates)

/**
 * Dismiss a specific toast by id, or all toasts if no id is given.
 *
 * SOFT: the toast plays its CSS leave transition (fade + collapse) and is
 * removed after {@link LEAVE_DURATION}. `onDismiss` fires immediately. For an
 * instant, animation-free removal use {@link toast.remove}.
 */
toast.dismiss = dismiss

/**
 * Remove a specific toast by id, or all toasts if no id is given — HARD and
 * instant, with no leave animation. `onDismiss` still fires (once) if the toast
 * hadn't already been dismissed. Use this when you want a toast gone right now
 * (e.g. replacing it, or tearing down on unmount).
 */
toast.remove = remove

/**
 * The live toast queue, oldest first (dismissed toasts stay in it until their
 * leave transition ends). A reactive read: call it inside JSX, an `effect` or a
 * `computed` and it re-runs when a toast is added, updated or removed. The
 * array is the queue's own snapshot; treat it as read-only and change the
 * queue through `toast()` / `toast.update` / `toast.dismiss` / `toast.remove`.
 *
 * @example
 * <span>{() => toast.list().length} notifications</span>
 */
toast.list = (): readonly Readonly<Toast>[] => _toasts()

/**
 * Show a loading toast that updates on promise resolution or rejection.
 *
 * @example
 * toast.promise(saveTodo(), {
 *   loading: "Saving...",
 *   success: "Saved!",
 *   error: "Failed to save",
 * })
 */
toast.promise = function toastPromise<T>(
  promise: Promise<T>,
  opts: ToastPromiseOptions<T>,
): Promise<T> {
  const id = addToast(opts.loading, { type: 'info', duration: 0 })

  promise.then(
    (data) => {
      const msg = typeof opts.success === 'function' ? opts.success(data) : opts.success
      updateToast(id, { message: msg, type: 'success', duration: _defaultDuration })
    },
    (err: unknown) => {
      const msg = typeof opts.error === 'function' ? opts.error(err) : opts.error
      updateToast(id, { message: msg, type: 'error', duration: _defaultDuration })
    },
  )

  return promise
}

// ─── Reset ───────────────────────────────────────────────────────────────────

/**
 * @internal Take every toast away at once, without its `onDismiss` (that is an
 * app callback of the user who is leaving). `all`: also the counter, the
 * default duration and the pauses, which only a test puts back. Ids go on
 * counting otherwise, so a `toast.promise` that settles late finds no toast.
 */
export function _reset(all = true): void {
  for (const t of _toasts.peek()) {
    if (t.timer !== undefined) clearTimeout(t.timer)
    if (t.leaveTimer !== undefined) clearTimeout(t.leaveTimer)
  }
  _toasts.set([])
  if (!all) return
  _idCounter = 0
  _defaultDuration = DEFAULT_DURATION
  _pauseHolds.clear()
}

// Every toast belongs to the user who was signed in when it was shown.
_holds((kit) => _reset(kit.scope === 'test'))
