/**
 * Real-Chromium twin of `transition-compiled-child.test.tsx` (#4382): a
 * `<Transition>` over a compiled `_tpl` child applies its leave classes to the
 * real element in Chromium, removes it when its transition ends, and enters on
 * re-show. The compiled shape is the one the happy-dom twin
 * locks through `transformJSX`: `_tpl(html, () => null, 1)`.
 */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { query } from '@pyreon/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { _tpl, mount } from '../index'
import { Transition } from '../transition'

const css = document.createElement('style')

css.textContent = `
  .fade-enter-active, .fade-leave-active { transition: opacity 40ms linear; }
  .fade-enter-from, .fade-leave-to { opacity: 0; }
`

document.head.appendChild(css)

const hosts: HTMLElement[] = []

afterEach(() => {
  for (const el of hosts.splice(0)) el.remove()
})

const frames = async (n: number): Promise<void> => {
  for (let i = 0; i < n; i++) await new Promise<void>((r) => requestAnimationFrame(() => r()))
  await new Promise<void>((r) => setTimeout(r, 0))
}

describe('<Transition> over a compiled child in Chromium (#4382)', () => {
  it('applies the leave classes to the compiled element and removes it on transitionend, then enters', async () => {
    const show = signal(true)
    const host = document.createElement('div')
    document.body.appendChild(host)
    hosts.push(host)
    const child = _tpl('<div class="box">x</div>', () => null, 1)
    mount(h(Transition, { name: 'fade', show: () => show() }, child as never), host)
    const first = query<HTMLElement>(host, '.box')

    show.set(false)
    await frames(2)
    // Leaving, not gone: the leave classes are on the SAME compiled element.
    expect(host.querySelector('.box')).toBe(first)
    expect(first.classList.contains('fade-leave-active')).toBe(true)
    expect(first.classList.contains('fade-leave-to')).toBe(true)
    // Its own 40 ms transition ends the leave.
    await vi.waitFor(() => expect(host.querySelector('.box')).toBeNull(), { timeout: 2000 })

    show.set(true)
    await frames(2)
    const entered = query<HTMLElement>(host, '.box')
    expect(entered.classList.contains('fade-enter-active')).toBe(true)
  })
})
