/** The JSX types of the React and the Preact layer. */
import type { CSSProperties, PyreonHTMLAttributes } from '@pyreon/core'
import type { Component } from './compat-class'
import type { CompatRef } from './compat-hooks'
import type { ComponentClass, EventHandler, ReactElement, Ref, RefCallback } from './compat-types'

type CoreElementType = globalThis.JSX.ElementType
type CoreElements = globalThis.JSX.IntrinsicElements
type CoreAttributes = globalThis.JSX.IntrinsicAttributes

/** The tags of HTML and SVG, and the element that each of them makes. */
export type TagElements = HTMLElementTagNameMap &
  Omit<SVGElementTagNameMap, keyof HTMLElementTagNameMap>

/**
 * The handlers of an element, see `EventHandler`, and its ref: core knows a
 * `<div>` as an `HTMLElement`, a callback here gets the element `E` itself.
 */
type Handlers<P, E> = {
  [K in keyof P]: K extends `on${string}`
    ? NonNullable<P[K]> extends (event: infer Event) => void
      ? EventHandler<Event> | undefined
      : P[K]
    : K extends 'ref'
      ? Extract<P[K], { current: unknown }> | RefCallback<E> | null | undefined
      : P[K]
}

type Camel<S extends string> = S extends `${infer First}-${infer Rest}` ? `${First}${Capitalize<Camel<Rest>>}` : S

/** The attributes that React writes with a capital inside. The browser reads both spellings. */
interface Spelled {
  charset: 'charSet'
  datetime: 'dateTime'
  hreflang: 'hrefLang'
  srcdoc: 'srcDoc'
  srclang: 'srcLang'
}

/** The second name of an attribute: `onClickCapture`, `strokeWidth`, `dateTime`. */
type SecondName<K> = K extends `data-${string}` | `aria-${string}`
  ? never
  : K extends `on${string}`
    ? `${K}Capture`
    : K extends `${string}-${string}`
      ? Camel<K>
      : K extends keyof Spelled
        ? Spelled[K]
        : never

type NamesOf<P> = P extends unknown ? keyof P : never

/** `{ strokeWidth: 'stroke-width' }` for all tags at once: worked out for each tag, it makes a type check slow. */
type SecondNames = {
  [K in NamesOf<CoreElements[keyof TagElements & keyof CoreElements]> as SecondName<K>]: K
}

/** The attributes under their second names. */
type Seconds<P> = {
  [K in keyof SecondNames as SecondNames[K] extends keyof P ? K : never]?: P[SecondNames[K] & keyof P]
}

/** Silences a warning of React that there is none of here. */
interface Silenced {
  suppressContentEditableWarning?: boolean | undefined
}

/**
 * The attributes of an element, also under the names that React has for them.
 * `Seconds` does not depend on `E`, so tags with the same attributes share it.
 */
export type LayerAttributes<P, E> = Handlers<P, E> & Seconds<Handlers<P, Element>> & Silenced

/** React's name for what a `<select>` starts with. A Pyreon app writes a plain `value`. */
type Select = Omit<CoreElements['select'], 'defaultValue'> & {
  defaultValue?: string | number | readonly string[] | undefined
}

type LayerElements = {
  [Tag in keyof CoreElements]: LayerAttributes<
    Tag extends 'select' ? Select : CoreElements[Tag],
    Tag extends keyof TagElements ? TagElements[Tag] : Element
  >
}

/**
 * The attributes of an element as a component has them in its own props. In
 * JSX an element takes more: a function that gives the value, and every form
 * of a class. A component that reads `className` from its props gets a text.
 */
export type OwnProps<P, E> = {
  [K in keyof P]: K extends 'ref'
    ? Ref<E>
    : K extends 'className' | 'class'
      ? string | undefined
      : K extends 'style'
        ? CSSProperties | undefined
        : K extends `on${string}` | 'children'
          ? P[K]
          : Exclude<P[K], () => unknown>
}

/** What every element has, before a layer gives the handlers its own events. */
export type CommonAttributes<T> = LayerAttributes<
  PyreonHTMLAttributes<T extends Element ? T : Element>,
  T
>

/** `Common`, and what the element of one tag has on top of it. */
export type AttributesOf<Elements, Common, Tag extends keyof Elements, T> = Common &
  OwnProps<Omit<Elements[Tag], keyof Common>, T>

/** The `aria-…` names of the attributes `P`. */
export type AriaOf<P> = { [K in keyof P as K extends `aria-${string}` ? K : never]: P[K] }

/** What the attributes `P` have for the DOM only: the handlers and the content. */
export type HandlersOf<P> = {
  [K in keyof P as K extends `on${string}` | 'children' | 'dangerouslySetInnerHTML' ? K : never]: P[K]
}

/** The tags that make a `T`: `'input'` for an `HTMLInputElement`. */
export type TagsOf<T> = {
  [Tag in keyof TagElements]: [T, TagElements[Tag]] extends [TagElements[Tag], T] ? Tag : never
}[keyof TagElements]

/** The props of a tag or a component; `Elements` are the tags of the layer. */
export type PropsOf<Elements, T> = T extends keyof TagElements & keyof Elements
  ? OwnProps<Elements[T], TagElements[T]>
  : T extends ComponentClass<infer P> | ((props: infer P) => unknown)
    ? P
    : object

/** What the ref of a tag or a component holds. */
export type RefOf<T> = T extends keyof TagElements
  ? TagElements[T]
  : T extends new (props: never) => infer Instance
    ? Instance
    : T extends (props: infer P) => unknown
      ? P extends { ref?: infer R }
        ? Extract<R, { current: unknown }> extends { current: infer E }
          ? NonNullable<E>
          : never
        : never
      : never

/** The JSX types of `@pyreon/core`, with class components and React's names. */
export namespace JSX {
  // oxlint-disable-next-line typescript/no-explicit-any -- as in React: the type of a JSX expression does not say which props it has
  export type Element = ReactElement<any>
  export type ElementType = CoreElementType | (new (props: never, context?: unknown) => Component<object, object>)
  export interface ElementAttributesProperty {
    props: object
  }
  export interface ElementChildrenAttribute {
    children: unknown
  }
  export interface IntrinsicElements extends LayerElements {}
  export interface IntrinsicAttributes extends CoreAttributes {}
  export interface IntrinsicClassAttributes<T> {
    ref?: CompatRef<T>
  }
  export type LibraryManagedAttributes<C, P> = C extends { defaultProps: infer D }
    ? Omit<P, keyof D> & Partial<P>
    : P
}
