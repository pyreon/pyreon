/** Where the toasts are and what of them can be seen and pressed, on the screen of a phone. */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { query } from '@pyreon/test-utils'
import { page } from 'vitest/browser'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { _reset, toast } from '../toast'
import { Toaster } from '../toaster'
import type { ToastPosition } from '../types'

const SENTENCE = 'Your booking for Saturday, 3 January at 8:30 PM was moved to table 4.'
const WORD = `https://example.com/${'a-very-long-address-'.repeat(6)}`
const POSITIONS: ToastPosition[] = ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right']

let dispose: () => void

const show = async (message: string, position: ToastPosition = 'top-right', offset = 16): Promise<HTMLElement> => {
  const root = document.createElement('div')
  document.body.append(root)
  dispose = mount(h(Toaster, { position, offset }), root)
  toast(message, { duration: 0, action: { label: 'Undo', onClick: () => {} } })
  await expect.poll(() => getComputedStyle(query(document, '.pyreon-toast')).opacity).toBe('1')

  return query(document, '.pyreon-toast')
}

const button = (name: 'action' | 'dismiss'): DOMRect => query(document, `.pyreon-toast__${name}`).getBoundingClientRect()

beforeEach(async () => {
  _reset()
  await page.viewport(320, 640)
})

afterEach(() => {
  dispose()
  document.body.innerHTML = ''
  document.querySelector('style[data-pyreon-toast]')?.remove()
  _reset()
})

describe('toasts on a small screen', () => {
  it.each(POSITIONS)('%s: a sentence and a long word stay between the two offsets, and use that room', async (position) => {
    for (const message of [SENTENCE, WORD]) {
      const { left, right } = (await show(message, position, 20)).getBoundingClientRect()
      expect([left, right]).toEqual([20, 300])
      dispose()
      _reset()
    }
  })

  it.each([
    ['top-left', 'left'],
    ['top-right', 'right'],
  ] as const)('%s: a short toast is only as wide as it needs, at the %s', async (position, side) => {
    const box = (await show('Saved', position)).getBoundingClientRect()
    expect(box.width).toBeLessThan(200)
    expect(side === 'left' ? box.left : 320 - box.right).toBe(16)
  })

  it('a short toast in the center is in the middle', async () => {
    const box = (await show('Saved', 'bottom-center')).getBoundingClientRect()
    expect(box.width).toBeLessThan(200)
    expect(box.left).toBeCloseTo(320 - box.right, 0)
  })

  describe('with a stylesheet of the app', () => {
    const sheet = document.createElement('style')
    const rule = (css: string): void => {
      sheet.textContent = css
      document.head.prepend(sheet)
    }

    afterEach(() => {
      sheet.remove()
      document.documentElement.removeAttribute('dir')
    })

    it.each([
      ['top-left', 26],
      ['bottom-center', 70],
      ['top-right', 94],
    ] as const)('%s: its width and its margin win, and the side stays', async (position, begin) => {
      rule('.pyreon-toast-container { width: 200px; margin: 10px; }')
      const { left, width } = (await show('Saved', position)).getBoundingClientRect()
      expect([left, width]).toEqual([begin, 200])
    })

    it('a width in a layer wins too', async () => {
      rule('@layer app { .pyreon-toast-container { width: 200px; } }')
      expect((await show('Saved')).getBoundingClientRect().width).toBe(200)
    })

    it.each(POSITIONS)('%s: a limit wider than the screen leaves the toast on it, in both directions', async (position) => {
      rule('section { max-width: 480px; }')
      for (const dir of ['ltr', 'rtl']) {
        document.documentElement.dir = dir
        const { left, right } = (await show(SENTENCE, position)).getBoundingClientRect()
        expect(left).toBeGreaterThanOrEqual(0)
        expect(right).toBeLessThanOrEqual(320)
        dispose()
        _reset()
      }
    })
  })

  it('a long text is there as a whole', async () => {
    const element = await show(`${SENTENCE} `.repeat(5))
    expect(element.scrollHeight).toBe(element.clientHeight)
    expect(element.clientHeight).toBeGreaterThan(200)
  })

  it('a text longer than the screen scrolls, from its first line to its last', async () => {
    const element = await show(`${SENTENCE} `.repeat(30))
    const box = element.getBoundingClientRect()
    const text = (): DOMRect => query(document, '.pyreon-toast__message').getBoundingClientRect()
    // The last step of the way in can leave a millionth of a pixel.
    expect([Math.round(box.top), Math.round(box.bottom)]).toEqual([16, 624])
    expect(text().top).toBeGreaterThanOrEqual(box.top)
    element.scrollTop = element.scrollHeight
    expect(text().bottom).toBeLessThanOrEqual(box.bottom)
  })

  it('the buttons are 24 pixels or larger, and 44 for a finger', async () => {
    await show('Saved')
    for (const name of ['action', 'dismiss'] as const) {
      expect(button(name).width).toBeGreaterThanOrEqual(24)
      expect(button(name).height).toBeGreaterThanOrEqual(24)
    }

    // This browser has a mouse: let the rules for a finger count here too.
    const { sheet } = query<HTMLStyleElement>(document, 'style[data-pyreon-toast]')
    const rules = [...sheet!.cssRules].filter((rule): rule is CSSMediaRule => rule instanceof CSSMediaRule)
    const coarse = rules.find(({ media }) => media.mediaText === '(pointer: coarse)')
    coarse!.media.mediaText = 'all'
    expect(button('action').height).toBe(44)
    expect([button('dismiss').width, button('dismiss').height]).toEqual([44, 44])
  })
})
