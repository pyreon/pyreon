/** The JSX types of a React app: those of the layers, and handlers that get React's events. */
import type { EventHandler, JSX as LayerJSX } from '@pyreon/runtime-dom/compat'
import type { Filled, SyntheticEvent } from './synthetic-event'

/** The events whose `target` is the element in React's types. */
type Targeted = `on${'Change' | 'Focus' | 'Blur'}${'' | 'Capture'}`

/** The event as the browser types it: core gives its `currentTarget` the type of the element. */
type Native<E extends Event> = Omit<E, 'currentTarget'> & Pick<Event, 'currentTarget'>

type Handler<E extends Event, K> = EventHandler<
  E extends { currentTarget: infer T }
    ? E & SyntheticEvent<T, Native<E>> & Filled<E> & (K extends Targeted ? { readonly target: T } : unknown)
    : E
>

/** Every handler of an element with the event it gets. */
export type WithReactEvents<P> = {
  [K in keyof P]: K extends `on${string}`
    ? NonNullable<P[K]> extends (event: infer E extends Event) => void
      ? Handler<E, K> | undefined
      : P[K]
    : P[K]
}

type ReactElements = {
  [Tag in keyof LayerJSX.IntrinsicElements]: WithReactEvents<LayerJSX.IntrinsicElements[Tag]>
}

export namespace JSX {
  export type Element = LayerJSX.Element
  export type ElementType = LayerJSX.ElementType
  export interface ElementAttributesProperty extends LayerJSX.ElementAttributesProperty {}
  export interface ElementChildrenAttribute extends LayerJSX.ElementChildrenAttribute {}
  export interface IntrinsicElements extends ReactElements {}
  export interface IntrinsicAttributes extends LayerJSX.IntrinsicAttributes {}
  export interface IntrinsicClassAttributes<T> extends LayerJSX.IntrinsicClassAttributes<T> {}
  export type LibraryManagedAttributes<C, P> = LayerJSX.LibraryManagedAttributes<C, P>
}
