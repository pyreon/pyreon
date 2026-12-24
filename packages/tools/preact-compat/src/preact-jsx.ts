/**
 * What is under `JSX` in a Preact app: the types of the layers, and the names of Preact 10. The runtime exports this
 * module as the namespace `JSX`. A `namespace` with a name such as `HTMLAttributes` in it, which the package exports as
 * well, would come out of the build as `type HTMLAttributes<T> = HTMLAttributes<T>`.
 */
import type { JSX as LayerJSX } from '@pyreon/runtime-dom/compat'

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

export type Element = LayerJSX.Element
export type ElementType = LayerJSX.ElementType
export interface ElementAttributesProperty extends LayerJSX.ElementAttributesProperty {}
export interface ElementChildrenAttribute extends LayerJSX.ElementChildrenAttribute {}
export interface IntrinsicElements extends SignalElements {}
export interface IntrinsicAttributes extends LayerJSX.IntrinsicAttributes {}
export interface IntrinsicClassAttributes<T> extends LayerJSX.IntrinsicClassAttributes<T> {}
export type LibraryManagedAttributes<C, P> = LayerJSX.LibraryManagedAttributes<C, P>

// The types of attributes and events. Preact 11 has them in `preact` only.
export type { AriaRole, CSSProperties } from '@pyreon/core'
export type { EventHandler } from '@pyreon/runtime-dom/compat'
export type { AriaAttributes, DetailedHTMLProps, DOMAttributes, HTMLAttributes, SVGAttributes } from './element-props'
export type * from './events'
