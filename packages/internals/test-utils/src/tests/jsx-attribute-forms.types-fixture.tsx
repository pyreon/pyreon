/** @jsxImportSource @pyreon/core */
import type { AnchorAttributes, ButtonAttributes, InputAttributes, PyreonHTMLAttributes, SvgAttributes } from '@pyreon/core'
import { createRef } from '@pyreon/core'

/**
 * Code that works and that TypeScript has to accept: every form an attribute
 * value can have, refs of single SVG elements, and components that extend the
 * attribute types. `tsc --noEmit` is the check.
 */
declare const bold: () => boolean
declare const end: string | null
declare const selected: boolean

// A name with a dash: a function, `null`, `false`.
export const dashedFunction = () => <text font-weight={() => (bold() ? 700 : 400)}>x</text>
export const dashedMaybe = () => <path marker-start={() => (bold() ? 'url(#a)' : undefined)} />
export const dashedCondition = () => <path marker-end={selected && 'url(#a)'} />
export const dashedNull = () => <path marker-end={end} />

export const dashedMany = () => (
  <g transform-origin={() => '0 0'}>
    <text font-family={() => 'x'} font-size={() => 2} font-style={() => 'italic'} alignment-baseline={() => 'middle'} />
    <path stroke-width={() => 2} stroke-dasharray={() => '1'} stroke-dashoffset={null} />
    <stop stop-color={() => 'red'} stop-opacity={() => 0.5} />
    <feDiffuseLighting lighting-color={() => 'red'} />
  </g>
)

export const dashedMeta = () => <meta http-equiv={selected && 'refresh'} />
export const dashedMetaFunction = () => <meta http-equiv={() => 'refresh'} />
export const dashedForm = () => <form accept-charset={null} />
// @ts-expect-error a function that returns a wrong value
export const dashedWrong = () => <path stroke-linecap={() => 'oval'} />

// A ref of an SVG element with a class of its own, and of any SVG element.
export const refCallback = () => <foreignObject ref={(el: SVGForeignObjectElement | null) => el?.getBBox()} width={1} />
export const refObject = () => <foreignObject ref={createRef<SVGForeignObjectElement>()} />
export const refAnySvg = () => <foreignObject ref={createRef<SVGElement>()} />
export const refAnimate = () => <animate ref={createRef<SVGAnimateElement>()} />
export const refAnimateCallback = () => <animate ref={(el) => el?.beginElement()} />
export const refEvent = () => <foreignObject onClick={(e) => e.currentTarget.getBBox()} data-x={1} aria-label="x" class="a" />

// Custom elements.
export const customEvent = () => <my-el class="a" onClick={(e: MouseEvent) => e.preventDefault()} data-x={1} />
export const customRef = () => <my-el ref={(el: HTMLElement | null) => el?.focus()}>text</my-el>
export const customOwnEvent = () => <my-el on-foo={() => {}} onFoo={(e: CustomEvent<{ a: 1 }>) => e.detail.a} />
export const customUndefined = () => <my-el onFoo={undefined} style={{ color: 'red' }} />
export const customTyped = () => <my-el onClick={(e) => e.clientX} onInput={(e) => e.currentTarget.value} />
export const customSpread = (p: PyreonHTMLAttributes) => <my-el {...p} />
export const customSpreadOwn = (p: PyreonHTMLAttributes<HTMLElement> & { kind: string }) => <my-el {...p} />
export const unknownTag = () => <unknowntag class="x" />

// The camelCase spellings.
export const camelInput = () => <input tabIndex={0} readOnly autoComplete="off" maxLength={3} spellCheck={false} />
export const camelInputMode = () => <input inputMode="numeric" enterKeyHint="go" formAction="/x" defaultValue="a" />
export const camelImage = () => <img srcSet="a" crossOrigin="anonymous" fetchPriority="high" loading="lazy" alt="" src="x" />
export const camelCell = () => <td colSpan={2} rowSpan={2} />
export const camelVideo = () => <video autoPlay playsInline muted controls crossOrigin="anonymous" />
export const camelLabel = () => <label for="a" class="b" />
export const camelPopover = () => <button popoverTarget="m" popoverTargetAction="toggle" commandFor="d" command="close" />

// Components that extend the attribute types with props of their own. A prop with
// the name of an attribute and another type replaces it through `Omit`.
export interface OwnInput extends Omit<InputAttributes, 'switch'> {
  switch?: 'on' | 'off'
}

export interface OwnSvg extends Omit<SvgAttributes, 'direction' | 'from' | 'max' | 'origin' | 'path' | 'side' | 'spacing'> {
  spacing?: number
  side?: 'top' | 'bottom'
  path?: string[]
  max?: number
  origin?: { x: number; y: number }
  from?: Date
  direction?: 'up' | 'down'
}

export interface OwnButton extends ButtonAttributes {
  hidden?: boolean
}

export interface OwnAnchor extends AnchorAttributes {
  popover?: 'auto' | 'manual'
}
