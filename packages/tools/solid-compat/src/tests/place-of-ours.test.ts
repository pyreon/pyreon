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
import { createSignal, onCleanup, onMount } from '../index'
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

describe('@pyreon/solid-compat: what the app draws in a place of ours', () => {
  it('a component in it is a new one when the value changes, and the old one ends', async () => {
    const title = signal('one')
    const log: string[] = []

    const Part = (props: { text: string }): VNodeChild => {
      const { text } = props
      let el: HTMLElement | undefined
      onMount(() => {
        log.push(`+${text}`)
        el!.dataset.ready = text
      })
      onCleanup(() => log.push(`-${text}`))

      return jsx('b', { ref: (now: HTMLElement) => (el = now), children: text })
    }
    const stop = show(() => jsx(Part as never, { text: title() }))
    await settled()

    for (const text of ['two', 'three']) {
      title.set(text)
      await settled()
      expect(query(document.body, 'b').textContent).toBe(text)
      expect(query(document.body, 'b').dataset.ready).toBe(text)
    }
    stop()
    await settled()
    expect(log.toSorted()).toEqual(['+one', '+three', '+two', '-one', '-three', '-two'])
  })

  it('a component of the app that stands there keeps the state of its children when its own changes', async () => {
    let change: (next: string) => void = () => {}
    let changeInner: (next: string) => void = () => {}

    const Inner = (): VNodeChild => {
      const [text, setText] = createSignal('')
      changeInner = setText

      return jsx('i', { children: text() })
    }

    const Panel = (): VNodeChild => {
      const [text, setText] = createSignal('one')
      change = setText

      return jsx('b', { children: [text(), jsx(Inner as never, {})] })
    }
    const stop = show(Panel)
    await settled()
    changeInner('typed')
    await settled()
    expect(query(document.body, 'b').textContent).toBe('onetyped')
    change('two')
    await settled()
    expect(query(document.body, 'b').textContent).toBe('twotyped')
    stop()
  })
})
