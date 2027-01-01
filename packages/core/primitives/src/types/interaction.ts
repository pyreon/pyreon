// Interaction primitive type definitions — Button / Press / Link.

import type { ChildrenProp, HtmlPassthroughProps } from './shared'

/**
 * `<Button>` — styled call-to-action button. Picks up platform-native
 * button chrome.
 *
 * Per-platform mapping:
 * - Web: `<button>` with default styling
 * - iOS: `Button(action: ...) { ... }`
 * - Android: `Button(onClick = ...) { ... }`
 */
export interface ButtonProps extends ChildrenProp, HtmlPassthroughProps {
  onPress: () => void
  disabled?: boolean
  /** Button visual variant. Default `primary`. */
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
}

/**
 * `<Press>` — un-styled press wrapper. Use for custom-chromed
 * interactive elements (a clickable card, an icon-only button).
 * Children render as-is; press behavior is overlaid. The whole box
 * takes the press: its padding, its background and the empty space
 * between the children, but not its margin.
 *
 * Per-platform mapping:
 * - Web: `<div role="button" onClick=...>` (with focusable + keyboard support)
 * - iOS: `Button { ... }` no chrome, its box inside the button
 * - Android: `Box(modifier=Modifier.clickable(onClick=...))`
 */
export interface PressProps extends ChildrenProp, HtmlPassthroughProps {
  onPress: () => void
  onLongPress?: () => void
  /**
   * Fires when a horizontally-dominant swipe ends ≥40px/pt/dp to the LEFT.
   * Web: pointer-delta polyfill (a swipe suppresses the same gesture's
   * click). iOS: simultaneous `DragGesture` (tap still fires `onPress`).
   * Android: `pointerInput { detectHorizontalDragGestures }` (direction-
   * locked — taps and vertical scrolls pass through).
   */
  onSwipeLeft?: () => void
  /** Right-swipe counterpart of `onSwipeLeft` — same thresholds/lowering. */
  onSwipeRight?: () => void
  /**
   * Fires when a VERTICALLY-dominant swipe ends ≥40px/pt/dp UPWARD. Web:
   * the same pointer-delta polyfill (the element gets `touch-action: pan-x`,
   * or `none` alongside a horizontal handler, so the browser does not claim
   * the drag as a page scroll). iOS: the same high-priority `DragGesture`
   * with a vertical-dominance guard. Android: `pointerInput {
   * detectVerticalDragGestures }` (direction-locked — taps and horizontal
   * drags pass through). A vertical swipe zone inside a vertical `<Scroll>`
   * claims the drags that start on it, so the list does not scroll from there.
   */
  onSwipeUp?: () => void
  /** Downward counterpart of `onSwipeUp` — same thresholds/lowering. */
  onSwipeDown?: () => void
  disabled?: boolean
}

/**
 * `<Link>` — navigation link. Router-AGNOSTIC: the web runtime has no
 * router dependency. The app wires client-side navigation once via
 * `init({ navigate })`; internal links then intercept clicks for SPA
 * navigation (and are a plain full-load `<a href>` otherwise). On
 * iOS/Android, PMTC emits the platform-native navigation API.
 *
 * Per-platform mapping:
 * - Web: `<a href=...>` + SPA-nav click interception when `init({ navigate })`
 *   is configured (see `@pyreon/primitives` `init`)
 * - iOS: `PyreonLink(to) { … }` — pushes `to` onto the native router
 * - Android: `PyreonLink(to) { navigate -> Box(Modifier.clickable { navigate() }) { … } }`
 */
export interface LinkProps extends ChildrenProp, HtmlPassthroughProps {
  to: string
  /**
   * Equivalent to `<a target="_blank" rel="noopener noreferrer">` on web.
   * NOT lowered on iOS/Android: the compiler warns and the link still
   * pushes `to` onto the in-app router. To open a website from native code,
   * keep `const linking = useLinking()` and call `linking.openUrl(url)`.
   */
  external?: boolean
}
