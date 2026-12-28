import type { EventHandler } from '@pyreon/runtime-dom/compat'

/** What a handler gets: the event of the browser, with React's additions. */
export type SyntheticEvent<T = Element, E extends Event = Event> = E & {
  readonly currentTarget: T
  readonly nativeEvent: E
  isDefaultPrevented(): boolean
  isPropagationStopped(): boolean
  persist(): void
}

/** An event of React with nothing said of its elements: they are `any`, as in React. */
// oxlint-disable-next-line typescript/no-explicit-any -- as in React: a form library reads `event.target.value` of an event that it does not know
export type BaseSyntheticEvent<E = object, C = any, T = any> = Omit<
  SyntheticEvent,
  'currentTarget' | 'nativeEvent' | 'target'
> & { currentTarget: C; nativeEvent: E; target: T }

/** What an event has when a user causes it. The browser's types also know events that a script makes. */
export type Filled<E> = E extends globalThis.DragEvent
  ? { readonly dataTransfer: DataTransfer }
  : E extends globalThis.ClipboardEvent
    ? { readonly clipboardData: DataTransfer }
    : E extends globalThis.MouseEvent
      ? unknown // it has every property of a `FocusEvent`
      : E extends globalThis.FocusEvent
        ? { readonly relatedTarget: Element | null }
        : unknown

export type ChangeEvent<T = Element, Target = T> = SyntheticEvent<T> & { readonly target: Target }
export type FormEvent<T = Element> = SyntheticEvent<T>
export type InvalidEvent<T = Element> = SyntheticEvent<T>

/** `E` is the event of the browser, such as a `PointerEvent`. */
export type MouseEvent<T = Element, E extends Event = globalThis.MouseEvent> = SyntheticEvent<
  T,
  E & globalThis.MouseEvent
>

export type KeyboardEvent<T = Element> = SyntheticEvent<T, globalThis.KeyboardEvent>

export type FocusEvent<T = Element, Related = Element> = Filled<globalThis.FocusEvent> &
  SyntheticEvent<T, globalThis.FocusEvent> & {
    readonly target: T
    readonly relatedTarget: Related | null
  }

export type InputEvent<T = Element> = SyntheticEvent<T, globalThis.InputEvent>
export type SubmitEvent<T = Element> = SyntheticEvent<T, globalThis.SubmitEvent>

export type DragEvent<T = Element> = Filled<globalThis.DragEvent> &
  SyntheticEvent<T, globalThis.DragEvent>

export type PointerEvent<T = Element> = SyntheticEvent<T, globalThis.PointerEvent>
export type TouchEvent<T = Element> = SyntheticEvent<T, globalThis.TouchEvent>

export type ClipboardEvent<T = Element> = Filled<globalThis.ClipboardEvent> &
  SyntheticEvent<T, globalThis.ClipboardEvent>

export type CompositionEvent<T = Element> = SyntheticEvent<T, globalThis.CompositionEvent>
export type ToggleEvent<T = Element> = SyntheticEvent<T, globalThis.ToggleEvent>
export type AnimationEvent<T = Element> = SyntheticEvent<T, globalThis.AnimationEvent>
export type TransitionEvent<T = Element> = SyntheticEvent<T, globalThis.TransitionEvent>
export type WheelEvent<T = Element> = SyntheticEvent<T, globalThis.WheelEvent>

export type UIEvent<T = Element, E extends Event = globalThis.UIEvent> = SyntheticEvent<
  T,
  E & globalThis.UIEvent
>

export type Touch = globalThis.Touch
export type TouchList = globalThis.TouchList

export type ReactEventHandler<T = Element> = EventHandler<SyntheticEvent<T>>
export type ChangeEventHandler<T = Element, Target = T> = EventHandler<ChangeEvent<T, Target>>
export type FormEventHandler<T = Element> = EventHandler<FormEvent<T>>
export type InputEventHandler<T = Element> = EventHandler<InputEvent<T>>
export type SubmitEventHandler<T = Element> = EventHandler<SubmitEvent<T>>
export type MouseEventHandler<T = Element> = EventHandler<MouseEvent<T>>
export type KeyboardEventHandler<T = Element> = EventHandler<KeyboardEvent<T>>
export type FocusEventHandler<T = Element> = EventHandler<FocusEvent<T>>
export type DragEventHandler<T = Element> = EventHandler<DragEvent<T>>
export type PointerEventHandler<T = Element> = EventHandler<PointerEvent<T>>
export type TouchEventHandler<T = Element> = EventHandler<TouchEvent<T>>
export type ClipboardEventHandler<T = Element> = EventHandler<ClipboardEvent<T>>
export type CompositionEventHandler<T = Element> = EventHandler<CompositionEvent<T>>
export type ToggleEventHandler<T = Element> = EventHandler<ToggleEvent<T>>
export type AnimationEventHandler<T = Element> = EventHandler<AnimationEvent<T>>
export type TransitionEventHandler<T = Element> = EventHandler<TransitionEvent<T>>
export type WheelEventHandler<T = Element> = EventHandler<WheelEvent<T>>
export type UIEventHandler<T = Element> = EventHandler<UIEvent<T>>

type ReactEvent = Pick<SyntheticEvent, 'isDefaultPrevented' | 'isPropagationStopped' | 'nativeEvent' | 'persist'> & {
  type: string
  currentTarget: EventTarget | null
}

/**
 * What a handler gets, as in React: an object with the event's data as fields of
 * its own, the event of the browser as `nativeEvent`, and React's methods. A
 * field is read when it is used: some make the browser compute the layout.
 */
function reactEvent(nativeEvent: Event, type: string): ReactEvent {
  const event: ReactEvent = {
    nativeEvent,
    type,
    currentTarget: null,
    isDefaultPrevented: () => nativeEvent.defaultPrevented,
    isPropagationStopped: () => nativeEvent.cancelBubble,
    // React kept a pool of events once. Libraries still call this.
    persist: () => {},
  }
  for (let own = nativeEvent; own !== Object.prototype; own = Object.getPrototypeOf(own)) {
    for (const key of Object.getOwnPropertyNames(own)) {
      if (key in event) continue
      Object.defineProperty(event, key, {
        enumerable: true,
        get: () => {
          const value: unknown = nativeEvent[key as keyof Event]

          return typeof value === 'function' ? value.bind(nativeEvent) : value
        },
      })
    }
  }

  return event
}

const made = new WeakMap<Event, ReactEvent>()

/** `el`: the element of the handler, where the browser does not say it (any more). */
export type ReactHandler = (nativeEvent: Event, el?: EventTarget | null) => unknown

/** A handler as the app wrote it, for the renderer: it gets React's event. */
export function withReactEvent(
  handler: (event: Event) => unknown,
  type: string,
): ReactHandler {
  return (nativeEvent, el = nativeEvent.currentTarget) => {
    let event = made.get(nativeEvent)
    if (event?.type !== type) made.set(nativeEvent, (event = reactEvent(nativeEvent, type)))
    event.currentTarget = el

    return handler(event as unknown as Event)
  }
}
