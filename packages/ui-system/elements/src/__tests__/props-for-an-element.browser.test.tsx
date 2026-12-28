/**
 * #5452 in Chromium: what `Util` and `Overlay` give to an element works with real layout, focus and CSS.
 *
 * vitest does not compile JSX as an app does, so a compiled element is written by hand here: `_tpl` with the HTML, a
 * function that binds what is live, and `1` for an element that is a value. The compiler itself is in
 * `props-for-an-element.test.ts`.
 */
import type { VNodeChild } from '@pyreon/core'
import { _rp, h } from '@pyreon/core'
import { renderEffect, signal } from '@pyreon/reactivity'
import { _setStyle, _tpl } from '@pyreon/runtime-dom'
import { query } from '@pyreon/test-utils'
import { flush, mountInBrowser } from '@pyreon/test-utils/browser'
import { afterEach, describe, expect, it } from 'vitest'
import { Overlay, Util } from '../index'

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
const item = (html: string, bind: (el: HTMLElement) => (() => void) | null = () => null) =>
  _tpl(html, bind as never, 1) as unknown as VNodeChild

const undo: (() => void)[] = []
afterEach(() => {
  for (const step of undo.splice(0)) step()
})

const show = (content: VNodeChild): HTMLElement => {
  const { container, unmount } = mountInBrowser(content as never)
  undo.push(unmount)

  return container
}

describe('a style beside the style of the element', () => {
  const LOOKED_AT = ['color', 'marginTop', 'marginLeft', 'paddingTop', 'paddingLeft', 'width', 'borderTopWidth', 'borderTopColor', 'backgroundColor', 'opacity'] as const
  const looks = (el: Element) => {
    const computed = getComputedStyle(el)

    return Object.fromEntries(LOOKED_AT.map((name) => [name, computed[name]]))
  }

  it.each([
    ['nothing in common', 'color: rgb(1, 1, 1)', { width: '40px' }, { width: '50px' }],
    ['the same declaration', 'color: rgb(1, 1, 1)', { color: 'rgb(2, 2, 2)' }, { color: 'rgb(3, 3, 3)' }],
    ['the same value', 'color: rgb(1, 1, 1)', { color: 'rgb(1, 1, 1)' }, { color: 'rgb(3, 3, 3)' }],
    ['a part of an added shorthand', 'margin-left: 1px', { margin: '4px' }, { margin: '6px' }],
    ['a shorthand above an added part', 'margin: 1px', { marginLeft: '4px' }, { marginLeft: '6px' }],
    ['a border', 'border-top-color: rgb(1, 1, 1)', { border: '2px solid rgb(2, 2, 2)' }, { border: '3px dashed rgb(3, 3, 3)' }],
    ['a var()', 'color: rgb(1, 1, 1); --size: 7px', { padding: 'var(--size)' }, { padding: '3px' }],
    ['a var() that comes', 'color: rgb(1, 1, 1); --size: 7px', { padding: '3px' }, { padding: 'var(--size)' }],
    ['text with !important', 'opacity: 0.5', 'width: 40px !important; opacity: 0.1', 'width: 50px'],
    ['a number', 'opacity: 0.5', { width: 40, opacity: 0.1 }, { width: 50 }],
  ])('%s: compiled as with h()', async (_name, own, one, two) => {
    const added = signal<unknown>(one)
    const style = _rp(() => added()) as never
    const root = show(
      <div>
        <Util style={style}>{h('b', { style: `display: block; ${own}` })}</Util>
        <Util style={style}>{item(`<b style="display: block; ${own}"></b>`)}</Util>
        {h('b', { style: `display: block; ${own}` })}
      </div>,
    )
    const [viaH, compiled, bare] = [...root.querySelectorAll('b')]
    expect(looks(compiled!)).toEqual(looks(viaH!))
    added.set(two)
    await flush()
    expect(looks(compiled!)).toEqual(looks(viaH!))
    added.set(undefined)
    await flush()
    expect(looks(compiled!)).toEqual(looks(bare!))
    added.set(one)
    await flush()
    expect(looks(compiled!)).toEqual(looks(viaH!))
  })

  it('a template that writes its own class and style again is never shown without the added ones', async () => {
    const sheet = document.head.appendChild(document.createElement('style'))
    sheet.textContent = '.hot { color: rgb(255, 0, 0) } .wide { width: 90px }'
    undo.push(() => sheet.remove())
    const on = signal(false)
    const el = query<HTMLElement>(
      show(
        <Util className="hot" style={{ height: '20px' }}>
          {item('<b></b>', (b) => {
            const ends = [renderEffect(() => void (b.className = on() ? 'wide' : 'slim')), renderEffect(() => _setStyle(b, `display: block; opacity: ${on() ? 1 : 0.5}`))]

            return () => ends.forEach((end) => end())
          })}
        </Util>,
      ),
      'b',
    )
    on.set(true)
    await frame()
    const { color, width, height, opacity } = getComputedStyle(el)
    expect([color, width, height, opacity]).toEqual(['rgb(255, 0, 0)', '90px', '20px', '1'])
  })
})

describe.each(['h()', 'compiled'])('Overlay with elements in both slots, %s', (written) => {
  const button = () => (written === 'h()' ? h('button', { type: 'button' }, 'open') : item('<button type="button">open</button>'))
  const menu = () =>
    written === 'h()'
      ? h('div', { 'data-menu': '', style: 'width: 160px; height: 90px' }, h('button', { type: 'button' }, 'inside'))
      : item('<div data-menu="" style="width: 160px; height: 90px"><button type="button">inside</button></div>')

  it('a dropdown opens at its trigger and closes by a click outside', async () => {
    const root = show(
      <div style="padding: 120px 0 0 80px">
        <Overlay type="dropdown" closeOn="clickOutsideContent" trigger={button() as never}>
          {menu()}
        </Overlay>
      </div>,
    )
    const trigger = query<HTMLButtonElement>(root, 'button')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    trigger.click()
    await flush()
    await frame()
    await frame()
    const at = trigger.getBoundingClientRect()
    const box = query<HTMLElement>(document, '[data-menu]').getBoundingClientRect()
    expect(Math.abs(box.top - at.bottom)).toBeLessThanOrEqual(8)
    expect(Math.abs(box.left - at.left)).toBeLessThanOrEqual(8)
    expect(box.width).toBe(160)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')

    // A click in the content is no click outside: the overlay knows its element.
    query<HTMLElement>(document, '[data-menu] button').click()
    await flush()
    expect(document.querySelector('[data-menu]')).not.toBeNull()
    document.body.click()
    await flush()
    expect(document.querySelector('[data-menu]')).toBeNull()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
  })

  it('a dialog takes the focus and gives it back', async () => {
    const root = show(
      <Overlay type="modal" trigger={button() as never}>
        {menu()}
      </Overlay>,
    )
    const trigger = query<HTMLButtonElement>(root, 'button')
    trigger.focus()
    trigger.click()
    await flush()
    await frame()
    const dialog = query<HTMLElement>(document, '[data-menu]')
    expect([dialog.getAttribute('role'), dialog.getAttribute('aria-modal')]).toEqual(['dialog', 'true'])
    expect(dialog.contains(document.activeElement)).toBe(true)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flush()
    await frame()
    expect(document.querySelector('[data-menu]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })
})
