import { For } from '@pyreon/core'
import type { VNode, VNodeChild } from '@pyreon/core'

/**
 * Shows its child while `when` is true. `<Show>` makes the child anew each time that `when` is asked again, and with
 * `when={props.summary !== undefined}` that is for every new text. This one keeps it, and with it the focus and what
 * somebody has typed.
 */
export function Present(props: { when: boolean; children: () => VNode }): VNodeChild {
  return (
    <For each={() => (props.when ? [0] : [])} by={(one) => one}>
      {() => props.children()}
    </For>
  )
}
