/** A chunk whose top-level code follows a signal, as shared state of an app does. */
import { h } from '@pyreon/core'
import { computed, effect, signal } from '@pyreon/reactivity'

export const count = signal(1)
const twice = computed(() => count() * 2)
export const seen: number[] = []

effect(() => {
  seen.push(twice())
})

export default () => h('p', null, `twice ${twice()}`)
