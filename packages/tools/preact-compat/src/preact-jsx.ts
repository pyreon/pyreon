/**
 * What is under `JSX` in a Preact app: the types of the layers, and the names of Preact 10.
 *
 * TypeScript looks at `ElementType` and `LibraryManagedAttributes` in the namespace without following an export: it
 * crashes on the first and ignores the second. So what TypeScript itself reads is declared in the namespace. The names
 * that the package exports as well are exported there again: `type HTMLAttributes<T> = Props.HTMLAttributes<T>` would
 * come out of the build as `type HTMLAttributes<T> = HTMLAttributes<T>`. Only a `declare namespace` can hold both.
 */
import type { AriaRole, CSSProperties } from '@pyreon/core'
import type { EventHandler, JSX as LayerJSX } from '@pyreon/runtime-dom/compat'
import type { AriaAttributes, DetailedHTMLProps, DOMAttributes, HTMLAttributes, SVGAttributes } from './element-props'
import type {
  AnimationEventHandler,
  ClipboardEventHandler,
  CompositionEventHandler,
  DragEventHandler,
  FocusEventHandler,
  GenericEventHandler,
  InputEventHandler,
  KeyboardEventHandler,
  MouseEventHandler,
  PointerEventHandler,
  SubmitEventHandler,
  TargetedAnimationEvent,
  TargetedClipboardEvent,
  TargetedCompositionEvent,
  TargetedDragEvent,
  TargetedEvent,
  TargetedFocusEvent,
  TargetedInputEvent,
  TargetedKeyboardEvent,
  TargetedMouseEvent,
  TargetedPointerEvent,
  TargetedSubmitEvent,
  TargetedToggleEvent,
  TargetedTouchEvent,
  TargetedTransitionEvent,
  TargetedUIEvent,
  TargetedWheelEvent,
  ToggleEventHandler,
  TouchEventHandler,
  TransitionEventHandler,
  UIEventHandler,
  WheelEventHandler,
} from './events'

/** What an attribute reads of a signal. The signals of `@pyreon/preact-compat/signals` have it. */
export interface SignalLike<T> {
  value: T
  peek(): T
  subscribe(fn: (value: T) => void): () => void
}

/** A value, or a signal that holds one. */
export type Signalish<T> = T | SignalLike<T>

/** An attribute takes a signal as well: a new value then updates only that attribute. A list does not, as in Preact. */
type WithSignals<P> = {
  [K in keyof P]: K extends 'children' | 'dangerouslySetInnerHTML' | 'key' | 'ref' | `on${string}`
    ? P[K]
    : P[K] | SignalLike<Exclude<P[K], (() => unknown) | readonly unknown[]>>
}

type SignalElements = { [Tag in keyof LayerJSX.IntrinsicElements]: WithSignals<LayerJSX.IntrinsicElements[Tag]> }

export declare namespace JSX {
  export type Element = LayerJSX.Element
  export type ElementType = LayerJSX.ElementType
  export interface ElementAttributesProperty extends LayerJSX.ElementAttributesProperty {}
  export interface ElementChildrenAttribute extends LayerJSX.ElementChildrenAttribute {}
  export interface IntrinsicElements extends SignalElements {}
  export interface IntrinsicAttributes extends LayerJSX.IntrinsicAttributes {}
  export interface IntrinsicClassAttributes<T> extends LayerJSX.IntrinsicClassAttributes<T> {}
  export type LibraryManagedAttributes<C, P> = LayerJSX.LibraryManagedAttributes<C, P>

  // The types of attributes and events. Preact 11 has them in `preact` only.
  export type { AriaRole, CSSProperties, EventHandler, Signalish, SignalLike }
  export type { AriaAttributes, DetailedHTMLProps, DOMAttributes, HTMLAttributes, SVGAttributes }
  export type {
    AnimationEventHandler,
    ClipboardEventHandler,
    CompositionEventHandler,
    DragEventHandler,
    FocusEventHandler,
    GenericEventHandler,
    InputEventHandler,
    KeyboardEventHandler,
    MouseEventHandler,
    PointerEventHandler,
    SubmitEventHandler,
    TargetedAnimationEvent,
    TargetedClipboardEvent,
    TargetedCompositionEvent,
    TargetedDragEvent,
    TargetedEvent,
    TargetedFocusEvent,
    TargetedInputEvent,
    TargetedKeyboardEvent,
    TargetedMouseEvent,
    TargetedPointerEvent,
    TargetedSubmitEvent,
    TargetedToggleEvent,
    TargetedTouchEvent,
    TargetedTransitionEvent,
    TargetedUIEvent,
    TargetedWheelEvent,
    ToggleEventHandler,
    TouchEventHandler,
    TransitionEventHandler,
    UIEventHandler,
    WheelEventHandler,
  }
}
