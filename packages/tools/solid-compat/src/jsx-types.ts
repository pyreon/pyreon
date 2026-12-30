/** The JSX types of the Solid layer: core's, with what Solid takes on an element. */
import type { CSSProperties, PyreonHTMLAttributes, Ref as RefObject, TargetedEvent, VNodeChild } from '@pyreon/core'

type CoreElement = globalThis.JSX.Element
type CoreElementType = globalThis.JSX.ElementType
type CoreElements = globalThis.JSX.IntrinsicElements
type CoreAttributes = globalThis.JSX.IntrinsicAttributes

export type ClassList = Record<string, boolean | undefined>

/** `onClick={[select, row]}`: the handler gets the data before the event. */
type Bound<Handler> = Handler extends (event: infer E) => void ? readonly [handler: (data: never, event: E) => void, data: unknown] : never

/** A listener of the element itself, with its options if it is an object. */
type Listener<E> = ((event: E) => void) | ({ handleEvent: (event: E) => void } & AddEventListenerOptions) | undefined

type KnownListeners<El extends Element> = {
  [Name in keyof HTMLElementEventMap as `on:${Name}` | `oncapture:${Name}`]?: Listener<TargetedEvent<El, HTMLElementEventMap[Name]>>
}

interface Namespaced<El extends Element> extends KnownListeners<El> {
  [listener: `on:${string}` | `oncapture:${string}`]: Listener<never>
  /** Always a property, always an attribute, and an attribute that is there or not. */
  [property: `prop:${string}`]: unknown
  [attribute: `attr:${string}`]: string | number | boolean | null | undefined
  [flag: `bool:${string}`]: unknown
  /** `use:model={value()}`: a function of that name gets the element, and a function for the value. */
  [directive: `use:${string}`]: unknown
}

type RefOf<Attributes> = Attributes extends { ref?: infer R } ? R : never
/** The element that a function given as `ref` gets. */
type ElementOf<Attributes> = Extract<RefOf<Attributes>, (el: never) => void> extends (el: infer El) => void ? El & Element : Element

type SolidAttributes<Attributes, El extends Element> = Omit<Attributes, 'ref' | `on${string}`> & {
  // `onclick` is the same as `onClick`.
  [Name in keyof Attributes as Name extends `on${string}` ? Name | Lowercase<Name> : never]: Attributes[Name] | Bound<Attributes[Name]>
} & Namespaced<El> & {
    classList?: ClassList | (() => ClassList) | undefined
    /** A variable, or a function that gets the element. */
    ref?: El | ((el: El) => void) | RefObject<El> | undefined
  }

type SolidElements = {
  [Tag in keyof CoreElements]: SolidAttributes<CoreElements[Tag], ElementOf<CoreElements[Tag]>>
}

/** What TypeScript asks for when it checks a tag. */
export namespace TagJSX {
  export type Element = CoreElement
  export type ElementType = CoreElementType
  export interface ElementChildrenAttribute {
    children: unknown
  }
  export interface IntrinsicElements extends SolidElements {}
  export interface IntrinsicAttributes extends CoreAttributes {}
}

/**
 * `import type { JSX } from 'solid-js'`. The build puts all types into one file, where `export type CSSProperties = …` would mean
 * itself. Only a `declare namespace` can give a name from outside.
 */
export declare namespace JSX {
  /** What a component gives and takes as `children`: also a text, a list, a function or nothing. */
  export type Element = VNodeChild
  export type IntrinsicElements = TagJSX.IntrinsicElements
  export type { CSSProperties }
  export type EventHandler<T extends globalThis.Element, E extends Event> = (event: TargetedEvent<T, E>) => void
  export type EventHandlerUnion<T extends globalThis.Element, E extends Event> = EventHandler<T, E> | Bound<EventHandler<T, E>>
  export type HTMLAttributes<T extends HTMLElement> = SolidAttributes<PyreonHTMLAttributes<T>, T>
  export type AnchorHTMLAttributes<_T = HTMLAnchorElement> = IntrinsicElements['a']
  export type ButtonHTMLAttributes<_T = HTMLButtonElement> = IntrinsicElements['button']
  export type FormHTMLAttributes<_T = HTMLFormElement> = IntrinsicElements['form']
  export type ImgHTMLAttributes<_T = HTMLImageElement> = IntrinsicElements['img']
  export type InputHTMLAttributes<_T = HTMLInputElement> = IntrinsicElements['input']
  export type LabelHTMLAttributes<_T = HTMLLabelElement> = IntrinsicElements['label']
  export type SelectHTMLAttributes<_T = HTMLSelectElement> = IntrinsicElements['select']
  export type TextareaHTMLAttributes<_T = HTMLTextAreaElement> = IntrinsicElements['textarea']
}
