/**
 * Type-only fixture for `ref-element.types.test.ts`: the element that `ref` and
 * the events of a tag have. Checked by `tsc --noEmit` (core's vitest config has
 * no JSX transform, so no test imports it).
 */
import { signal } from '@pyreon/reactivity'
import { createRef, elementRef } from '../ref'
import type {} from '../jsx-runtime'

const box = signal<HTMLDivElement | null>(null)
const row = signal<HTMLTableRowElement | null>(null)
const field = signal<HTMLInputElement | null>(null)
const anyElement = signal<HTMLElement | null>(null)

export const setter = <div ref={box.set} />
export const setterOfRow = <tr ref={row.set} />
export const setterOfAny = <div ref={anyElement.set} />
export const callback = <div ref={(el) => box.set(el)} />
export const event = <p onScroll={(e) => e.currentTarget.align} />

// An object for any HTML element holds a `<div>` as well.
export const objects = [
  <div ref={createRef<HTMLElement>()} />,
  <div ref={createRef<HTMLDivElement>()} />,
  <div ref={elementRef<HTMLDivElement>()} />,
  <div ref={elementRef()} />,
]

// @ts-expect-error a `<div>` has no `value`: the signal holds an `<input>`
export const otherSetter = <div ref={field.set} />
// @ts-expect-error a `<tr>` is no `<input>`
export const otherRow = <tr ref={field.set} />
// @ts-expect-error the object holds a `<canvas>`
export const otherObject = <input ref={createRef<HTMLCanvasElement>()} />
