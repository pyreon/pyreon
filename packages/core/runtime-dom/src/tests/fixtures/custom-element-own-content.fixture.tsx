/**
 * Compiled by the REAL Pyreon transform (see `../compiled-fixtures-plugin.ts`) for
 * `custom-element-own-content.browser.test.tsx`. One component for each way to write the
 * attribute.
 */
import type { VNodeChild } from '@pyreon/core'

export interface Given {
  v: VNodeChild
  a: { b: string }
  rest: Record<string, unknown>
}

const same = <T,>(value: T): T => value
const Kid = () => <b>v</b>

export function Prop(props: Given) {
  const v = props.v

  return <main><x-own-content state={props.a.b}>{v}</x-own-content></main>
}

export function Call(props: Given) {
  const v = props.v

  return <main><x-own-content state={same(props.a.b)}>{v}</x-own-content></main>
}

export function Const(props: Given) {
  const v = props.v
  const state = props.a.b

  return <main><x-own-content state={state}>{v}</x-own-content></main>
}

export function Ternary(props: Given) {
  const v = props.v

  return <main><x-own-content state={props.a.b === 'open' ? 'open' : 'closed'}>{v}</x-own-content></main>
}

export function TemplateString(props: Given) {
  const v = props.v

  return <main><x-own-content state={`${props.a.b}`}>{v}</x-own-content></main>
}

export function Key(props: Given) {
  const v = props.v

  return <main><x-own-content key="k" state={props.a.b}>{v}</x-own-content></main>
}

export function PropAndComponent(props: Given) {
  return <main><x-own-content state={props.a.b}><Kid /></x-own-content></main>
}

export function Spread(props: Given) {
  const v = props.v

  return <main><x-own-content {...props.rest}>{v}</x-own-content></main>
}

export function SpreadOfCall(props: Given) {
  const v = props.v

  return <main><x-own-content {...same(props.rest)}>{v}</x-own-content></main>
}

export function SpreadAndComponent(props: Given) {
  return <main><x-own-content {...props.rest}><Kid /></x-own-content></main>
}
