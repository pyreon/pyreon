/** @jsxImportSource @pyreon/core */
import type { PyreonHTMLAttributes, RefProp, SvgAttributes } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

/**
 * SVG attributes that a component passes on: spread props, a ref from a prop,
 * and a signal as a value. `tsc --noEmit` is the check.
 */
const width = signal(1)
declare const open: () => boolean

// Spread on the elements whose `ref` has a class of its own.
export const spread = (p: SvgAttributes) => <foreignObject {...p} />
export const spreadAndValue = (p: SvgAttributes) => <animate {...p} dur="1s" />
export const spreadGlobal = (p: PyreonHTMLAttributes<SVGElement>) => <set {...p} to="1" />
export const spreadOwn = (p: JSX.IntrinsicElements['animate']) => <animate {...p} />

export interface OwnProps extends Omit<JSX.IntrinsicElements['foreignObject'], 'x'> {
  x?: Date
}

export const refFromProp = (p: { r?: RefProp<SVGElement> | undefined }) => <foreignObject ref={p.r} />
export const refOfAnyElement = () => <foreignObject ref={(el: Element | null) => el?.id} key="a" style={{ color: 'red' }} />
export const refInferred = () => <animateMotion ref={(el) => el?.endElement()} path="M0" rotate="auto" onClick={() => {}} />

export const signalAndCondition = () => (
  <path marker-end={() => open() && 'url(#a)'} stroke-width={width()} stroke-dasharray={open() ? () => '1' : null} />
)

// @ts-expect-error a misspelt name
export const misspelt = () => <foreignObject wdith={1} />
// @ts-expect-error a number is no marker
export const wrongValue = () => <path marker-end={3} />

// Reading an attribute: name its type, because it can also be a function.
export const read = (p: SvgAttributes): SvgAttributes['font-size'] => p['font-size']
// @ts-expect-error narrower than the attribute
export const readNarrower = (p: SvgAttributes): string | number | undefined => p['font-size']
