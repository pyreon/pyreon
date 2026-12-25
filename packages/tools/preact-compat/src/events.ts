/** Preact's types of events: the event of the browser, and the element that has the handler. */
import type { EventHandler } from '@pyreon/runtime-dom/compat'

export type TargetedEvent<T extends EventTarget = EventTarget, E extends Event = Event> = E & {
  readonly currentTarget: T
}

export type TargetedInputEvent<T extends EventTarget = EventTarget> = TargetedEvent<T, InputEvent>
export type TargetedSubmitEvent<T extends EventTarget = EventTarget> = TargetedEvent<T, SubmitEvent>
export type TargetedMouseEvent<T extends EventTarget = EventTarget> = TargetedEvent<T, MouseEvent>
export type TargetedKeyboardEvent<T extends EventTarget = EventTarget> = TargetedEvent<T, KeyboardEvent>
export type TargetedFocusEvent<T extends EventTarget = EventTarget> = TargetedEvent<T, FocusEvent>
export type TargetedDragEvent<T extends EventTarget = EventTarget> = TargetedEvent<T, DragEvent>
export type TargetedPointerEvent<T extends EventTarget = EventTarget> = TargetedEvent<T, PointerEvent>
export type TargetedTouchEvent<T extends EventTarget = EventTarget> = TargetedEvent<T, TouchEvent>
export type TargetedClipboardEvent<T extends EventTarget = EventTarget> = TargetedEvent<T, ClipboardEvent>
export type TargetedCompositionEvent<T extends EventTarget = EventTarget> = TargetedEvent<T, CompositionEvent>
export type TargetedToggleEvent<T extends EventTarget = EventTarget> = TargetedEvent<T, ToggleEvent>
export type TargetedAnimationEvent<T extends EventTarget = EventTarget> = TargetedEvent<T, AnimationEvent>
export type TargetedTransitionEvent<T extends EventTarget = EventTarget> = TargetedEvent<T, TransitionEvent>
export type TargetedUIEvent<T extends EventTarget = EventTarget> = TargetedEvent<T, UIEvent>
export type TargetedWheelEvent<T extends EventTarget = EventTarget> = TargetedEvent<T, WheelEvent>

export type GenericEventHandler<T extends EventTarget = EventTarget> = EventHandler<TargetedEvent<T>>
export type InputEventHandler<T extends EventTarget = EventTarget> = EventHandler<TargetedInputEvent<T>>
export type SubmitEventHandler<T extends EventTarget = EventTarget> = EventHandler<TargetedSubmitEvent<T>>
export type MouseEventHandler<T extends EventTarget = EventTarget> = EventHandler<TargetedMouseEvent<T>>
export type KeyboardEventHandler<T extends EventTarget = EventTarget> = EventHandler<TargetedKeyboardEvent<T>>
export type FocusEventHandler<T extends EventTarget = EventTarget> = EventHandler<TargetedFocusEvent<T>>
export type DragEventHandler<T extends EventTarget = EventTarget> = EventHandler<TargetedDragEvent<T>>
export type PointerEventHandler<T extends EventTarget = EventTarget> = EventHandler<TargetedPointerEvent<T>>
export type TouchEventHandler<T extends EventTarget = EventTarget> = EventHandler<TargetedTouchEvent<T>>
export type ClipboardEventHandler<T extends EventTarget = EventTarget> = EventHandler<TargetedClipboardEvent<T>>
export type CompositionEventHandler<T extends EventTarget = EventTarget> = EventHandler<TargetedCompositionEvent<T>>
export type ToggleEventHandler<T extends EventTarget = EventTarget> = EventHandler<TargetedToggleEvent<T>>
export type AnimationEventHandler<T extends EventTarget = EventTarget> = EventHandler<TargetedAnimationEvent<T>>
export type TransitionEventHandler<T extends EventTarget = EventTarget> = EventHandler<TargetedTransitionEvent<T>>
export type UIEventHandler<T extends EventTarget = EventTarget> = EventHandler<TargetedUIEvent<T>>
export type WheelEventHandler<T extends EventTarget = EventTarget> = EventHandler<TargetedWheelEvent<T>>
