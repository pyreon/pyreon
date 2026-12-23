/**
 * Compiled by the REAL Pyreon transform (see `../compiled-fixtures-plugin.ts`)
 * for `input-value-limits.browser.test.tsx`: a range whose `value` is written
 * before the attributes that limit it, in every form an `<input>` can take. The
 * `<p>` makes it part of a template; alone it is an `h()` call. The rows whose
 * `type` is in a spread rely on the `trackInputLimits()` that the other rows bring.
 */
import type { Signal } from '@pyreon/reactivity'

interface Range {
  value: Signal<number>
  max: Signal<number>
}

export const RANGES = {
  'by name, value first': (p: Range) => <p><input value={p.value()} type="range" max={p.max()} /></p>,
  'by name, value last': (p: Range) => <p><input type="range" max={p.max()} value={p.value()} /></p>,
  // @ts-expect-error The types of `max` know no function; an app in JavaScript may pass one.
  'by name, signals as they are': (p: Range) => <p><input value={p.value} type="range" max={p.max} /></p>,
  'without a template, value first': (p: Range) => <input value={p.value()} type="range" max={p.max()} />,
  'a call in a spread': (p: Range) => <p><input {...{ value: p.value(), type: 'range', max: p.max() }} /></p>,
  'max behind a spread': (p: Range) => <p><input {...{ value: p.value(), type: 'range' }} max={p.max()} /></p>,
  'value before a spread': (p: Range) => <p><input value={p.value()} {...{ type: 'range', max: p.max() }} /></p>,
  'defaultValue': (p: Range) => <p><input defaultValue={p.value()} type="range" max={p.max()} /></p>,
}

export const Static = () => <p><input value={150} type="range" max={200} /></p>

export const MinAndStep = (p: { min: Signal<number>; step: Signal<number> }) => (
  <p><input type="range" value={-30} min={p.min()} step={p.step()} /></p>
)

export const Typed = (p: { value: Signal<string | undefined>; type: Signal<string> }) => (
  <p><input value={p.value()} type={p.type()} /></p>
)
