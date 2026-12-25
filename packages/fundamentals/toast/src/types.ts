import type { VNodeChild } from '@pyreon/core'

// ─── Public types ────────────────────────────────────────────────────────────

export type ToastPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right'

export type ToastType = 'info' | 'success' | 'warning' | 'error'

export interface ToastOptions {
  /** Toast variant — controls styling. */
  type?: ToastType
  /**
   * Auto-dismiss delay in ms. Default: the Toaster's `duration` (4000). Set 0
   * (or `Infinity`) for persistent. Values a timer cannot hold (non-finite,
   * negative, or above 2^31-1 ms) are treated as persistent.
   */
  duration?: number
  /** Optional secondary line rendered under the message. */
  description?: string | VNodeChild
  /** Optional leading icon (any VNode — e.g. an SVG or `<Icon>`). */
  icon?: VNodeChild
  /** Whether the toast shows a dismiss button. Default: true. */
  dismissible?: boolean
  /**
   * Accessible name of this toast's dismiss button. Overrides the Toaster's
   * `dismissLabel` for this one toast. Default: the Toaster's `dismissLabel`.
   */
  dismissLabel?: string
  /** Optional action button. */
  action?: ToastAction
  /** Called when the toast is dismissed (manually or by timeout). */
  onDismiss?: () => void
}

/** What an action button's `onClick` receives. */
export interface ToastActionContext {
  /** The id of the toast the action belongs to. */
  id: string
  /** Dismiss that toast (soft — plays the leave transition). */
  dismiss: () => void
}

/** An action button rendered in a toast. */
export interface ToastAction {
  label: string
  /**
   * Called with the toast's id and a `dismiss()` bound to it, so an "Undo"
   * can close its own toast without having kept the id `toast()` returned.
   */
  onClick: (ctx: ToastActionContext) => void
}

export interface ToasterProps {
  /** Default position for all toasts. Default: "top-right". */
  position?: ToastPosition
  /** Maximum visible toasts; `0` shows none. Default: 5. */
  max?: number
  /** Gap between toasts in px. Default: 8. */
  gap?: number
  /** Offset from viewport edge in px. Default: 16. */
  offset?: number
  /** Default auto-dismiss duration in ms for toasts that don't set their own. Default: 4000. Set 0 for persistent-by-default. */
  duration?: number
  /**
   * Accessible name of the toast region (the `<section>` landmark). Pass an
   * accessor to follow a locale signal. Default: `"Notifications"`.
   */
  label?: string | (() => string)
  /**
   * Accessible name of every toast's dismiss button (a toast's own
   * `dismissLabel` option wins). Pass an accessor to follow a locale signal.
   * Default: `"Dismiss"`.
   */
  dismissLabel?: string | (() => string)
  /**
   * CSP nonce for the `<style data-pyreon-toast>` element the Toaster injects,
   * so a `style-src 'nonce-…'` policy accepts it. Ignored when
   * `injectStyles` is `false`.
   */
  nonce?: string
  /**
   * Whether the Toaster injects its stylesheet as a `<style>` element.
   * Default: `true`. Set `false` under a CSP without `'unsafe-inline'` (and no
   * nonce) and load the same rules as a file instead:
   * `import '@pyreon/toast/styles.css'`.
   */
  injectStyles?: boolean
}

export interface ToastPromiseOptions<T> {
  loading: string | VNodeChild
  success: string | VNodeChild | ((data: T) => string | VNodeChild)
  error: string | VNodeChild | ((err: unknown) => string | VNodeChild)
}

// ─── Internal types ──────────────────────────────────────────────────────────

export type ToastState = 'entering' | 'visible' | 'exiting'

export interface Toast {
  id: string
  message: string | VNodeChild
  type: ToastType
  duration: number
  description: string | VNodeChild | undefined
  icon: VNodeChild | undefined
  dismissible: boolean
  dismissLabel: string | undefined
  action: ToastAction | undefined
  onDismiss: (() => void) | undefined
  state: ToastState
  timer: ReturnType<typeof setTimeout> | undefined
  /**
   * Leave-animation timer. A soft `dismiss` flips `state` to `'exiting'` (so the
   * CSS leave transition plays) and schedules the hard removal via this timer.
   * A hard `remove` (or `_reset`) clears it. `undefined` while the toast is
   * `entering`/`visible`.
   */
  leaveTimer: ReturnType<typeof setTimeout> | undefined
  /** Remaining ms when timer was paused (hover). */
  remaining: number
  /** Timestamp when current timer started. */
  timerStart: number
}
