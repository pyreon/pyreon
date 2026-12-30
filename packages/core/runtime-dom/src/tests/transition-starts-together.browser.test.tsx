/**
 * All phases that start in one frame start together. Each used to ask the
 * browser for its animations between two class changes, so every question
 * computed the style again and listed everything that ran: 1,000 rows that left
 * at once blocked the page for 1.8 s, 2,000 rows for 16 s.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { query } from '@pyreon/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cdp, server } from 'vitest/browser'
import { mount } from '../index'
import { Transition as _Transition, TransitionGroup as _TransitionGroup } from '../transition'
import { type AnimationsOf, watchAnimations } from './watch-animations'

const Transition = _Transition as unknown as ComponentFn<Record<string, unknown>>
const TransitionGroup = _TransitionGroup as unknown as ComponentFn<Record<string, unknown>>

const css = `
  .many-enter-active, .many-leave-active, .many-move { transition: all 100ms linear; }
  .many-enter-from, .many-leave-to { opacity: 0; }
  .slow-leave-active { transition: opacity 3s linear; }
  .slow-leave-to { opacity: 0; }
`

const addCss = (doc: Document) => {
  const style = doc.createElement('style')
  style.textContent = css
  doc.head.appendChild(style)
}

addCss(document)

const cleanups: (() => void)[] = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  vi.restoreAllMocks()
})

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** Only Chromium has a DevTools session. */
const hasDevTools = server.browser === 'chromium'

const send = (method: string, params?: unknown): Promise<unknown> =>
  (cdp() as unknown as { send: (method: string, params?: unknown) => Promise<unknown> }).send(method, params)

const show = (vnode: VNodeChild, body: Element = document.body) => {
  const host = body.ownerDocument.createElement('div')
  body.appendChild(host)
  const dispose = mount(vnode, host)
  cleanups.push(() => {
    dispose()
    host.remove()
  })

  return host
}

const box = (name: string, open: () => boolean, more: Record<string, unknown> = {}) =>
  h(Transition, { name, show: open, ...more }, h('p', { class: 'box' }, 'x'))

/** How often the browser is asked while `count` rows enter, change places and leave. */
const questions = async (count: number): Promise<number[]> => {
  const items = signal<number[]>([0])
  let ended = 0
  const end = () => {
    ended++
  }
  const host = show(
    h(TransitionGroup, {
      name: 'many',
      items: () => items(),
      by: (id: number) => id,
      render: (id: number) => h('p', null, String(id)),
      onAfterEnter: end,
      onAfterLeave: end,
    }),
  )
  await wait(30)
  let asked = 0
  const askDocument = Document.prototype.getAnimations
  vi.spyOn(Document.prototype, 'getAnimations').mockImplementation(function (this: Document) {
    asked++
    return askDocument.call(this)
  })
  const askElement = Element.prototype.getAnimations
  vi.spyOn(Element.prototype, 'getAnimations').mockImplementation(function (this: Element, options) {
    asked++
    return askElement.call(this, options)
  })
  const after = async (change: () => void, done: () => void): Promise<number> => {
    asked = 0
    ended = 0
    change()
    await vi.waitFor(done, { timeout: 5000 })

    return asked
  }
  const rows = Array.from({ length: count }, (_, i) => i + 1)
  const result = [
    await after(() => items.set([0, ...rows]), () => expect(ended).toBe(count)),
    await after(() => items.set([...rows.toReversed(), 0]), () => {
      expect(asked).toBeGreaterThan(0)
      expect(host.querySelector('.many-move')).toBeNull()
    }),
    await after(() => items.set([0]), () => expect(ended).toBe(count)),
  ]
  expect(host.querySelectorAll('p')).toHaveLength(1)
  vi.restoreAllMocks()

  return result
}

describe('phases that start in one frame start together', () => {
  it('asks the browser as often for 200 rows as for 5: enter, move and leave', async () => {
    const few = await questions(5)
    expect(await questions(200)).toEqual(few)
    // Before and after the class changes. Entering rows push the first one down: a move, one frame later.
    expect(few[2]).toBe(2)
  })

  it('in two documents and in a shadow tree', async () => {
    const frame = document.body.appendChild(document.createElement('iframe'))
    cleanups.push(() => frame.remove())
    const inner = frame.contentDocument
    if (!inner) throw new Error('the iframe has no document')
    addCss(inner)
    const outside = document.body.appendChild(document.createElement('div'))
    cleanups.push(() => outside.remove())
    const shadow = outside.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    style.textContent = css
    const inShadow = document.createElement('section')
    shadow.append(style, inShadow)

    const open = signal(true)
    const animations = watchAnimations([document, inner, shadow])
    const ends: AnimationsOf[] = []
    const onAfterLeave = (el: HTMLElement) => ends.push(animations.of(el))
    const hosts = [document.body, inner.body, inShadow].map((body) => show(box('many', () => open(), { onAfterLeave }), body))
    await wait(50)
    open.set(false)
    await vi.waitFor(() => expect(ends).toHaveLength(3), { timeout: 3000 })
    for (const { finished, open: running } of ends) expect([finished.length, running.length]).toEqual([1, 0])
    for (const host of hosts) expect(host.querySelector('.box')).toBeNull()
  })

  it('a class change that stops another start, or takes its element away', async () => {
    const back = signal(true)
    const gone = signal(true)
    const log: string[] = []
    const afterLeave = (name: string) => ({ onAfterLeave: () => log.push(name) })
    let react: () => void = () => undefined
    customElements.define(
      'x-reacts-to-class',
      class extends HTMLElement {
        static observedAttributes = ['class']

        attributeChangedCallback() {
          if (this.classList.contains('many-leave-to')) react()
        }
      },
    )
    const open = signal(true)
    show(h(Transition, { name: 'many', show: () => open(), ...afterLeave('first') }, h('x-reacts-to-class', null)))
    const stays = show(box('many', () => back(), afterLeave('stays')))
    const taken = show(box('many', () => gone(), afterLeave('taken')))
    await wait(50)
    react = () => {
      react = () => undefined
      back.set(true)
      query(taken, '.box').remove()
    }
    open.set(false)
    back.set(false)
    gone.set(false)
    await vi.waitFor(() => expect(log).toContain('first'), { timeout: 3000 })
    await wait(300)
    expect(log.toSorted()).toEqual(['first', 'taken'])
    expect(query(stays, '.box').className).toBe('box')
  })

  it.runIf(hasDevTools)('keeps no element that has left, while another one of the same frame still leaves', async () => {
    const open = signal(true)
    const slow = show(box('slow', () => open()))
    const quick = show(box('many', () => open()))
    const left = new WeakRef(query(quick, '.box'))
    await wait(50)
    open.set(false)
    await vi.waitFor(() => expect(quick.querySelector('.box')).toBeNull(), { timeout: 2000 })
    await vi.waitFor(async () => {
      await send('HeapProfiler.collectGarbage')
      expect(left.deref()).toBeUndefined()
    }, { timeout: 2000 })
    expect(slow.querySelector('.box')).not.toBeNull()
  })

  it.runIf(hasDevTools)('waits for an animation that DevTools slows down', async () => {
    await send('Animation.enable')
    await send('Animation.setPlaybackRate', { playbackRate: 0.2 })
    try {
      const open = signal(true)
      // DevTools slows down the clock of the page, which its animations run by. `finished` is no measure: the
      // browser announces an end with the frame after it.
      const now = (): number => Number(document.timeline.currentTime)
      const ends: number[] = []
      const host = show(box('many', () => open(), { onAfterLeave: () => ends.push(now()) }))
      await wait(50)
      open.set(false)
      const fade = await vi.waitFor(() => {
        const [running] = query(host, '.box').getAnimations()
        expect(running).toBeDefined()

        return running!
      }, { interval: 5 })
      await fade.ready
      const start = Number(fade.startTime)
      await vi.waitFor(() => expect(host.querySelector('.box')).toBeNull(), { timeout: 5000, interval: 10 })
      expect(ends).toHaveLength(1)
      expect(ends[0]! - start).toBeGreaterThan(99.9)
    } finally {
      await send('Animation.setPlaybackRate', { playbackRate: 1 })
      await send('Animation.disable')
    }
  })
})
