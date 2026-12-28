/**
 * The attributes of the elements as types for the props of a component:
 * `interface Props extends ButtonHTMLAttributes<HTMLButtonElement> { … }`.
 * All of them are taken from the types of the tags in JSX; there is no second list here.
 */
import type {
  AriaOf,
  AttributesOf,
  CommonAttributes,
  ElementType,
  HandlersOf,
  OwnProps,
  PropsOf,
  PropsWithoutRef,
  RefAttributes,
  RefOf,
  TagsOf,
} from '@pyreon/runtime-dom/compat'
import type { JSX, WithReactEvents } from './react-jsx'

/** What every element has. `T` is the element. */
export type HTMLAttributes<T = HTMLElement> = OwnProps<WithReactEvents<CommonAttributes<T>>, T>

/** The `aria-…` attributes. */
export interface AriaAttributes extends AriaOf<HTMLAttributes> {}
/** The handlers of an element, and its content. */
export interface DOMAttributes<T = Element> extends HandlersOf<HTMLAttributes<T>> {}

/** What the element of one tag has, for an element `T`. */
type Of<Tag extends keyof JSX.IntrinsicElements, T> = AttributesOf<
  JSX.IntrinsicElements,
  HTMLAttributes<T>,
  Tag,
  T
>

export type AnchorHTMLAttributes<T = HTMLAnchorElement> = Of<'a', T>
export type AreaHTMLAttributes<T = HTMLAreaElement> = Of<'area', T>
export type AudioHTMLAttributes<T = HTMLAudioElement> = Of<'audio', T>
export type BaseHTMLAttributes<T = HTMLBaseElement> = Of<'base', T>
export type BlockquoteHTMLAttributes<T = HTMLQuoteElement> = Of<'blockquote', T>
export type ButtonHTMLAttributes<T = HTMLButtonElement> = Of<'button', T>
export type CanvasHTMLAttributes<T = HTMLCanvasElement> = Of<'canvas', T>
export type ColHTMLAttributes<T = HTMLTableColElement> = Of<'col', T>
export type ColgroupHTMLAttributes<T = HTMLTableColElement> = Of<'colgroup', T>
export type DataHTMLAttributes<T = HTMLDataElement> = Of<'data', T>
export type DelHTMLAttributes<T = HTMLModElement> = Of<'del', T>
export type DetailsHTMLAttributes<T = HTMLDetailsElement> = Of<'details', T>
export type DialogHTMLAttributes<T = HTMLDialogElement> = Of<'dialog', T>
export type EmbedHTMLAttributes<T = HTMLEmbedElement> = Of<'embed', T>
export type FieldsetHTMLAttributes<T = HTMLFieldSetElement> = Of<'fieldset', T>
export type FormHTMLAttributes<T = HTMLFormElement> = Of<'form', T>
export type HtmlHTMLAttributes<T = HTMLHtmlElement> = Of<'html', T>
export type IframeHTMLAttributes<T = HTMLIFrameElement> = Of<'iframe', T>
export type ImgHTMLAttributes<T = HTMLImageElement> = Of<'img', T>
export type InputHTMLAttributes<T = HTMLInputElement> = Of<'input', T>
export type InsHTMLAttributes<T = HTMLModElement> = Of<'ins', T>
export type LabelHTMLAttributes<T = HTMLLabelElement> = Of<'label', T>
export type LiHTMLAttributes<T = HTMLLIElement> = Of<'li', T>
export type LinkHTMLAttributes<T = HTMLLinkElement> = Of<'link', T>
export type MapHTMLAttributes<T = HTMLMapElement> = Of<'map', T>
export type MenuHTMLAttributes<T = HTMLMenuElement> = Of<'menu', T>
export type MetaHTMLAttributes<T = HTMLMetaElement> = Of<'meta', T>
export type MeterHTMLAttributes<T = HTMLMeterElement> = Of<'meter', T>
export type ObjectHTMLAttributes<T = HTMLObjectElement> = Of<'object', T>
export type OlHTMLAttributes<T = HTMLOListElement> = Of<'ol', T>
export type OptgroupHTMLAttributes<T = HTMLOptGroupElement> = Of<'optgroup', T>
export type OptionHTMLAttributes<T = HTMLOptionElement> = Of<'option', T>
export type OutputHTMLAttributes<T = HTMLOutputElement> = Of<'output', T>
export type ParamHTMLAttributes<T = HTMLParamElement> = Of<'param', T>
export type ProgressHTMLAttributes<T = HTMLProgressElement> = Of<'progress', T>
export type QuoteHTMLAttributes<T = HTMLQuoteElement> = Of<'q', T>
export type ScriptHTMLAttributes<T = HTMLScriptElement> = Of<'script', T>
export type SelectHTMLAttributes<T = HTMLSelectElement> = Of<'select', T>
export type SlotHTMLAttributes<T = HTMLSlotElement> = Of<'slot', T>
export type SourceHTMLAttributes<T = HTMLSourceElement> = Of<'source', T>
export type StyleHTMLAttributes<T = HTMLStyleElement> = Of<'style', T>
export type TableHTMLAttributes<T = HTMLTableElement> = Of<'table', T>
export type TdHTMLAttributes<T = HTMLTableCellElement> = Of<'td', T>
export type TextareaHTMLAttributes<T = HTMLTextAreaElement> = Of<'textarea', T>
export type ThHTMLAttributes<T = HTMLTableCellElement> = Of<'th', T>
export type TimeHTMLAttributes<T = HTMLTimeElement> = Of<'time', T>
export type TrackHTMLAttributes<T = HTMLTrackElement> = Of<'track', T>
export type VideoHTMLAttributes<T = HTMLVideoElement> = Of<'video', T>
/** What `<audio>` and `<video>` share. */
export type MediaHTMLAttributes<T = HTMLMediaElement> = Of<'audio', T>
export type SVGAttributes<T = SVGElement> = Of<'svg', T>
export type SVGProps<T = SVGElement> = SVGAttributes<T>

/** The attributes of the tags that make a `T`: those of an `<input>` for an `HTMLInputElement`. */
export type HTMLProps<T> = Of<TagsOf<T> & keyof JSX.IntrinsicElements, T>

/** `Attributes`, and the ref to a `T`. */
export type DetailedHTMLProps<Attributes, T> = Attributes & RefAttributes<T>

export type HTMLAttributeAnchorTarget = NonNullable<AnchorHTMLAttributes['target']>
export type HTMLAttributeReferrerPolicy = NonNullable<AnchorHTMLAttributes['referrerPolicy']>
export type HTMLInputTypeAttribute = NonNullable<InputHTMLAttributes['type']>
export type HTMLInputAutoCompleteAttribute = NonNullable<InputHTMLAttributes['autoComplete']>

/** The props of a tag or a component: `ComponentProps<'button'>`, `ComponentProps<typeof Card>`. */
export type ComponentProps<T extends ElementType> = PropsOf<JSX.IntrinsicElements, T>
export type ComponentPropsWithRef<T extends ElementType> = ComponentProps<T>
export type ComponentPropsWithoutRef<T extends ElementType> = PropsWithoutRef<ComponentProps<T>>
/** What the ref of a tag or a component holds. */
export type ComponentRef<T extends ElementType> = RefOf<T>
export type ElementRef<T extends ElementType> = RefOf<T>
