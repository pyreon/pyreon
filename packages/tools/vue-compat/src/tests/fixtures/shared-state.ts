/** A chunk whose top-level code watches a ref, as shared state of an app does. */
import { h, ref, watchEffect } from '../../index'

export const source = ref(0)
export const seen: number[] = []
watchEffect(() => void seen.push(source.value))

export default () => h('p', null, `seen ${seen.length}`)
