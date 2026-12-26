/** The JSX types of the Solid layer: core's, with `classList`. */
type CoreElement = globalThis.JSX.Element
type CoreElementType = globalThis.JSX.ElementType
type CoreElements = globalThis.JSX.IntrinsicElements
type CoreAttributes = globalThis.JSX.IntrinsicAttributes

export type ClassList = Record<string, boolean | undefined>

type SolidElements = {
  [Tag in keyof CoreElements]: CoreElements[Tag] & { classList?: ClassList | (() => ClassList) | undefined }
}

export namespace JSX {
  export type Element = CoreElement
  export type ElementType = CoreElementType
  export interface ElementChildrenAttribute {
    children: unknown
  }
  export interface IntrinsicElements extends SolidElements {}
  export interface IntrinsicAttributes extends CoreAttributes {}
}
