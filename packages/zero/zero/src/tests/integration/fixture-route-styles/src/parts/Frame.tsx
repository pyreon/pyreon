import type { VNodeChild } from '@pyreon/core'

export function Frame(props: { children?: VNodeChild }) {
  return <section>{props.children}</section>
}
