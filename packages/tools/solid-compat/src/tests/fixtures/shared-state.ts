/** A chunk whose top-level code subscribes, as shared state of an app does. */
import { createEffect, createRoot, createSignal, from } from '../../index'
import { jsx } from '../../jsx-runtime'

export const live = { count: 0 }

const subscribe = (set: (value: string) => void) => {
  live.count++
  set('value')

  return () => void live.count--
}

const plain = from(subscribe)
const rooted = createRoot(() => from(subscribe))

export const [source, setSource] = createSignal(0)
export const seen: number[] = []
createEffect(() => void seen.push(source()))

export default () => jsx('p', { children: `${plain()} ${rooted()}` })
