// Web implementation of `<Press>` — un-styled press wrapper.

import { onUnmount } from '@pyreon/core'
import type { VNode } from '@pyreon/core'
import type { PressProps } from '../types/interaction'
import { contentOf, draw } from './passthrough'

/**
 * `<Press>` — un-styled press wrapper for custom-chromed interactive
 * elements (clickable cards, icon-only buttons, etc.). Children
 * render as-is; press behavior is overlaid.
 *
 * Web impl: `<div role="button" tabIndex={0} onClick onKeyDown>`.
 * - `role="button"` + `tabIndex={0}` make the div keyboard-focusable
 *   and screen-reader-announced as a button.
 * - `onKeyDown` handles Enter + Space to trigger `onPress` (matches
 *   ARIA-button keyboard contract).
 *
 * Long-press on web: not natively supported; `onLongPress` fires
 * after 500ms of pointer-down (basic polyfill). Native targets use
 * platform gestures (`.onLongPressGesture` / `combinedClickable`).
 *
 * Compiles to:
 * - Web (this impl): `<div role="button">` with keyboard + click handlers
 * - iOS (via PMTC): `Button { ... }` (no chrome — invisible button)
 * - Android (via PMTC): `Box(modifier=Modifier.clickable(onClick=...))`
 */
export const Press = (props: PressProps): VNode => {
  // Swipe polyfill — pointer-delta tracking. A swipe that fires a
  // handler SUPPRESSES the click the browser dispatches after the same
  // pointerup (one gesture must not be both a swipe and a press) —
  // matching the native lowering, where the drag recognizer claims the
  // gesture. Thresholds mirror the native emits: ≥40px end-delta along the
  // dominant axis.
  const swipesX = (): boolean => props.onSwipeLeft !== undefined || props.onSwipeRight !== undefined
  const swipesY = (): boolean => props.onSwipeUp !== undefined || props.onSwipeDown !== undefined
  let startX = 0
  let startY = 0
  let suppressClick = false

  // Whether it is disabled is asked at the press, never at setup.
  const onClick = (e: MouseEvent): void => {
    if (props.disabled) return
    if (suppressClick) {
      suppressClick = false
      e.preventDefault()

      return
    }
    props.onPress()
  }
  const onKeyDown = (e: KeyboardEvent): void => {
    if (props.disabled || (e.key !== 'Enter' && e.key !== ' ')) return
    e.preventDefault()
    props.onPress()
  }

  // Long-press polyfill — 500ms pointer-down without release.
  // Browsers don't have a native long-press event, so we synthesize
  // via pointerdown + setTimeout, cancel on pointerup/pointerleave.
  let longPressTimer: ReturnType<typeof setTimeout> | undefined
  const onPointerDown = (e: PointerEvent): void => {
    startX = e.clientX
    startY = e.clientY
    clearTimeout(longPressTimer)
    if (props.disabled || !props.onLongPress) return
    longPressTimer = setTimeout(() => {
      if (!props.disabled) props.onLongPress?.()
      longPressTimer = undefined
    }, 500)
  }
  const onPointerUp = (e: PointerEvent): void => {
    clearTimeout(longPressTimer)
    longPressTimer = undefined
    if (props.disabled || e.type !== 'pointerup') return
    const dx = e.clientX - startX
    const dy = e.clientY - startY
    if (swipesX() && Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) {
      suppressClick = true
      if (dx < 0) props.onSwipeLeft?.()
      else props.onSwipeRight?.()
    } else if (swipesY() && Math.abs(dy) >= 40 && Math.abs(dy) > Math.abs(dx)) {
      suppressClick = true
      if (dy < 0) props.onSwipeUp?.()
      else props.onSwipeDown?.()
    }
  }
  onUnmount(() => clearTimeout(longPressTimer))
  const tracksPointer = ['onLongPress', 'onSwipeLeft', 'onSwipeRight', 'onSwipeUp', 'onSwipeDown'].some((name) => name in props)

  const style = (): Record<string, string> => ({
    cursor: props.disabled ? 'not-allowed' : 'pointer',
    'user-select': 'none',
    // A touch drag the browser claims as a scroll or zoom ends in
    // `pointercancel`, never `pointerup`, so the swipe never fires. A vertical
    // swipe keeps the horizontal pan for the browser (`pan-x`); with both axes
    // the element takes every touch drag (`none`).
    ...(swipesY() && { 'touch-action': swipesX() ? 'none' : 'pan-x' }),
  })

  return draw(
    'div',
    props,
    {
      style,
      attrs: (bind) => ({
        role: bind('role', (role) => role ?? 'button'),
        tabIndex: bind('disabled', (disabled) => (disabled ? -1 : 0)),
        // ARIA attrs are strings, not booleans — set "true" explicitly.
        'aria-disabled': bind('disabled', (disabled) => (disabled ? 'true' : undefined)),
        onClick,
        onKeyDown,
        ...(tracksPointer && { onPointerDown, onPointerUp, onPointerLeave: onPointerUp }),
      }),
    },
    contentOf(props, 'children'),
  )
}
