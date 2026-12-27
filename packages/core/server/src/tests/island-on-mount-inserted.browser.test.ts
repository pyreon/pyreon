/** `onMount` of a component in an island runs when it is in the document (#5537), also when the browser renders it. */
import { createRef, h, onMount } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { expect, it } from 'vitest'
import { island } from '../client'

it('an island that is mounted in the browser', async () => {
  const seen: { connected: boolean; focused: boolean; laidOut: boolean }[] = []
  const Search = () => {
    const input = createRef<HTMLInputElement>()
    onMount(() => {
      const el = input.current as HTMLInputElement
      el.focus()
      seen.push({
        connected: el.isConnected,
        focused: document.activeElement === el,
        laidOut: el.offsetWidth > 0,
      })
    })

    return h('input', { ref: input })
  }
  const Page = () => h('section', null, h(Search, null))
  const Island = island(async () => ({ default: Page }), { name: 'OnMountInserted', hydrate: 'load' })
  const root = document.createElement('div')
  document.body.append(root)
  const dispose = mount(h('main', null, h(Island as never, null)), root)
  try {
    await expect.poll(() => seen.length).toBe(1)
    expect(seen).toEqual([{ connected: true, focused: true, laidOut: true }])
  } finally {
    dispose()
    root.remove()
  }
})
