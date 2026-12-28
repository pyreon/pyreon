import { onMount } from '@pyreon/core'
import { getFocusable, type Layer, openLayer } from '@pyreon/core/internal'
import { isServer, watch } from '@pyreon/reactivity'
import { _lasting } from '@pyreon/reactivity/internal'

/**
 * Where focus should land when the trap ACTIVATES.
 *
 * - `false` / omitted — leave focus where it is (the pre-0.x default; the
 *   caller or a native `<dialog>` owns initial focus).
 * - `true` — focus the `[data-autofocus]` descendant when present, else the
 *   first tabbable descendant of the container.
 * - a CSS selector string — focus the first matching descendant.
 * - an element or `() => element` — focus that node.
 */
export type InitialFocusTarget =
  | boolean
  | string
  | HTMLElement
  | (() => HTMLElement | null)

export interface UseFocusTrapOptions {
  /**
   * Whether the trap is armed. Pass a getter (`() => isOpen()`) to arm/disarm
   * it reactively — while inactive the keydown listener is removed and no
   * cycling happens. Defaults to `true` (armed for the hook's whole lifetime).
   */
  enabled?: boolean | (() => boolean)
  /**
   * Move focus INTO the container when the trap activates. Defaults to `false`
   * (no focus move — byte-identical to the pre-0.x single-arg behavior). Set
   * `true` for the first tabbable, or a selector / element / getter to target a
   * specific node. With focus already inside the container, `true` never
   * moves it; a named target moves it only on the first activation or when a
   * user event at the focused element (a toggle inside the container)
   * activated the trap — never when focus is already inside the target, and
   * not when the trap re-arms while the user works inside.
   */
  initialFocus?: InitialFocusTarget
}

/**
 * Whether the current synchronous code runs inside a user event (click, key)
 * whose target is the focused element or inside it — i.e. the focused element
 * is what just activated a trap. `window.event` is the event being dispatched
 * right now (undefined outside a dispatch, e.g. after an `await`).
 */
function activatedByFocusedElement(): boolean {
  // Called only from the activation watcher, which runs after mount — in a
  // browser — so `window` and `document` exist here.
  // pyreon-lint-disable-next-line pyreon/no-window-in-ssr -- client-only: reached from the post-mount activation watcher
  const ev = (window as { event?: Event }).event
  // pyreon-lint-disable-next-line pyreon/no-window-in-ssr -- client-only: reached from the post-mount activation watcher
  const focused = document.activeElement
  // pyreon-lint-disable-next-line pyreon/no-window-in-ssr -- client-only: reached from the post-mount activation watcher
  if (!ev || !focused || focused === document.body) return false
  const t = ev.target

  return t instanceof Node && focused.contains(t)
}

/** Resolve an {@link InitialFocusTarget} against the container. */
function resolveInitialFocus(
  container: HTMLElement,
  target: InitialFocusTarget | undefined,
): HTMLElement | null {
  if (target === undefined || target === false) return null
  if (target === true) {
    // `[data-autofocus]` is the author's declarative "focus me on open" marker
    // (the safe Cancel button in a destructive-action dialog, the search field
    // in a command palette). It wins over document-order-first when present.
    return (
      container.querySelector<HTMLElement>('[data-autofocus]') ??
      getFocusable(container)[0] ??
      null
    )
  }
  if (typeof target === 'string') {
    return container.querySelector<HTMLElement>(target)
  }
  if (typeof target === 'function') return target()

  return target
}

/**
 * Trap focus within a container element — Tab / Shift+Tab edge wrapping PLUS
 * focusin containment (a programmatic `.focus()` or mouse click that lands
 * focus outside the container is recaptured back in), with optional reactive
 * arming + initial-focus placement.
 *
 * Concurrent traps form a STACK, which a modal `Overlay` of `@pyreon/elements`
 * joins: activation order is stacking order, only the topmost trap whose
 * container exists handles events, and deactivating / unmounting the top trap
 * reactivates the one beneath (two stacked modals no longer fight over the same
 * Tab event). Arm each trap with `enabled` tied to its open state so the stack
 * tracks OPEN order, not mount order.
 *
 * The second argument accepts either a plain `enabled` getter/boolean (the
 * shorthand documented on this hook) or a full options object:
 *
 * @example
 * ```tsx
 * const isOpen = signal(false)
 * const modalRef = signal<HTMLElement | null>(null)
 *
 * // Shorthand: arm/disarm reactively.
 * useFocusTrap(() => modalRef(), () => isOpen())
 *
 * // Options object: also move focus to the first field on open.
 * useFocusTrap(() => modalRef(), {
 *   enabled: () => isOpen(),
 *   initialFocus: true, // or '[name=email]', or an element, or a getter
 * })
 * ```
 *
 * Backward-compatible: the original single-argument call
 * (`useFocusTrap(() => el)`) is unchanged — armed for the hook's lifetime, no
 * focus move. SSR-safe (no-op on the server) and self-cleaning (the listener +
 * reactive watcher are removed on unmount).
 */
export function useFocusTrap(
  getEl: () => HTMLElement | null,
  options?: UseFocusTrapOptions | boolean | (() => boolean),
): void {
  /* v8 ignore next — SSR/isServer guard; tests run with happy-dom */
  /* v8 ignore next — `isServer` is a module-load constant from
     @pyreon/reactivity and this suite runs under happy-dom, so the true side
     is unreachable without mocking that module, which the test-environment
     rules forbid. The guard documents the client-only contract for the
     no-window-in-ssr lint rule. Same shape as `useDatabase`'s isServer arm. */
  if (isServer) return

  // Normalize the overloaded 2nd arg. A boolean / function is the `enabled`
  // shorthand (the form the README + manifest already document positionally);
  // an object is the full options bag; undefined is the single-arg call.
  let opts: UseFocusTrapOptions
  if (typeof options === 'object' && options !== null) {
    opts = options
  } else if (options === undefined) {
    opts = {}
  } else {
    opts = { enabled: options }
  }

  // The place in the stack and the element that had the focus last as long as the component.
  _lasting(useFocusTrap, { getEl, opts }, (now) => {
    // The layer + DOM access live inside `onMount` so their
    // browser-only references are co-located with their browser-only
    // registration.
    onMount(() => {
      const isActive = (): boolean => {
        const { enabled = true } = now().opts

        return typeof enabled === 'function' ? enabled() : enabled
      }
      const element = (): HTMLElement | null => now().getEl()
      // Tab alone misses a call of `focus()` and a click on something outside. The focus that this sets lands inside,
      // so it does not start over.
      const recapture = (el: HTMLElement) => (resolveInitialFocus(el, true) ?? el).focus?.()
      const layer: Layer = { el: element, traps: isActive, recapture }
      let release: (() => void) | null = null
      let focusRun = 0

      const attach = () => {
        release ??= openLayer(layer)
      }
      const detach = () => {
        release?.()
        release = null
        focusRun++
      }

      // Initial focus waits one microtask (#4355). The write that activates the
      // trap often also reveals its content (`hidden={!open()}`, a `<Show>`), and
      // whether that content's binding runs before or after this watcher depends
      // only on which subscribed first: content mounted after the trap runs
      // second, so a synchronous `focus()` would hit a still-hidden target and be
      // a no-op. A microtask runs after the whole synchronous flush. `focusRun`
      // drops a pending focus when the trap deactivates or unmounts first.
      //
      // When focus is already INSIDE the container, initial focus would steal it
      // from wherever the user is working — unless that focused element is what
      // activated the trap. A menu button inside the header it traps
      // (pyreon.dev's nav) is focused by its own click; a trap that re-arms
      // after `saving()` clears while the user types in a field must leave the
      // field alone. So, with focus inside:
      // - `initialFocus: true` ("somewhere sensible") never moves it;
      // - a NAMED target (selector, element, getter) moves it only on the first
      //   activation, or when the activation ran inside a user event (click,
      //   key) dispatched at the focused element — the trigger — and never when
      //   focus is already inside that target.
      // Focus outside the container always moves in.
      let activatedBefore = false
      const applyInitialFocus = () => {
        const run = ++focusRun
        const first = !activatedBefore
        activatedBefore = true
        const byFocusedTrigger = activatedByFocusedElement()
        queueMicrotask(() => {
          if (run !== focusRun || !release) return
          const el = element()
          const { initialFocus } = now().opts
          if (!el) return
          const current = document.activeElement
          const inside = el.contains(current)
          if (inside && (initialFocus === true || !(first || byFocusedTrigger))) return
          const target = resolveInitialFocus(el, initialFocus)
          if (!target || target.contains(current)) return
          target.focus?.()
        })
      }

      // Arm / disarm on the reactive `enabled` state. `immediate` runs the current
      // state at mount, so a trap that mounts already-active is armed straight
      // away (matching the pre-0.x always-on behavior for the default case).
      const stop = watch(
        isActive,
        (active, was) => {
          if (active === was) return
          if (active) {
            attach()
            applyInitialFocus()
          } else {
            detach()
          }
        },
        { immediate: true },
      )

      return () => {
        stop()
        detach()
      }
    })  })
}

export default useFocusTrap
