/**
 * What an app draws in a place of a component of ours (`_childInLayer`: a slot, a function among the children). When the value
 * there changes, its component is a new one, as in an app without this layer: its `onMount` runs for the new element, and the
 * cleanup of the old one ends what that had opened.
 */
import type { VNodeChild } from '@pyreon/core'
import { _childInLayer } from '@pyreon/core/internal'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { query } from '@pyreon/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { onDestroy, onMount, writable } from '../index'
import { jsx } from '../jsx-runtime'

const settled = () => new Promise((resolve) => setTimeout(resolve, 5))

const show = (read: () => VNodeChild): (() => void) =>
  mount(
    _childInLayer(read, (value) => value as VNodeChild),
    document.body.appendChild(document.createElement('div')),
  )

afterEach(() => {
  document.body.innerHTML = ''
})

describe('@pyreon/svelte-compat: what the app draws in a place of ours', () => {
  const title = signal('one')
  const store = writable('one')
  const fromStore = (): string => {
    let now = ''
    store.subscribe((next) => (now = next))

    return now
  }

  it.each<[string, () => string, (next: string) => void]>([
    ['a signal', () => title(), (next) => title.set(next)],
    ['a store', fromStore, (next) => store.set(next)],
  ])('a component in it is a new one when %s changes, and the old one ends', async (_name, read, write) => {
    const log: string[] = []

    const Part = (props: { text: string }): VNodeChild => {
      const { text } = props
      let el: HTMLElement | undefined
      onMount(() => {
        log.push(`+${text}`)
        el!.dataset.ready = text
      })
      onDestroy(() => log.push(`-${text}`))

      return jsx('b', { ref: (now: HTMLElement) => (el = now), children: text })
    }
    const stop = show(() => jsx(Part as never, { text: read() }))
    await settled()

    for (const text of ['two', 'three']) {
      write(text)
      await settled()
      expect(query(document.body, 'b').textContent).toBe(text)
      expect(query(document.body, 'b').dataset.ready).toBe(text)
    }
    stop()
    await settled()
    expect(log.toSorted()).toEqual(['+one', '+three', '+two', '-one', '-three', '-two'])
  })
})
