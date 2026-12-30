/** What the stylesheet does on the screen of a phone: targets a finger can hit, and no text on a line or outside of its box. */
import { mount } from '@pyreon/runtime-dom'
import { page } from 'vitest/browser'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import '../../styles.css'
import { Calendar } from '../components'
import { createCalendar } from '../index'

let end = (): void => {}

const show = (view: 'month' | 'week' | 'day'): HTMLElement => {
  const root = document.createElement('div')
  document.body.append(root)
  const events = Array.from({ length: 9 }, (_, i) => ({ id: `${i}`, title: `Morgan ${i}`, start: '2027-01-13T10:00' as const, end: '2027-01-13T12:00' as const }))
  const calendar = createCalendar({ events: () => events, date: '2027-01-13', timeZone: () => 'UTC', locale: () => 'en-US', view })
  const unmount = mount(<Calendar calendar={calendar} />, root)
  end = () => {
    unmount()
    root.remove()
  }

  return root
}

const find = (root: Element, selector: string): HTMLElement => {
  const element = root.querySelector<HTMLElement>(selector)
  if (!element) throw new Error(`no ${selector}`)

  return element
}

/** The box of the text itself, which can be larger than the one of its element. */
const textOf = (element: Element): DOMRect => {
  const range = document.createRange()
  range.selectNodeContents(element)

  return range.getBoundingClientRect()
}

/** This browser has a mouse: let the rules for a finger count too. */
const useFinger = (): void => {
  const rules = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules])
  const coarse = rules.filter((rule): rule is CSSMediaRule => rule instanceof CSSMediaRule && rule.media.mediaText === '(pointer: coarse)')
  expect(coarse).toHaveLength(1)
  for (const { media } of coarse) {
    media.mediaText = 'all'
    restore = () => {
      media.mediaText = '(pointer: coarse)'
    }
  }
}

let restore = (): void => {}

beforeEach(async () => {
  await page.viewport(320, 700)
})

afterEach(() => {
  end()
  restore()
  restore = () => {}
})

describe('the calendar on a small screen', () => {
  it('month: "+N more" holds its own text, is large enough to press, and stays inside its day', () => {
    const more = find(show('month'), '.pcal-more')
    const box = more.getBoundingClientRect()
    const text = textOf(more)
    const day = (more.closest('.pcal-day') as HTMLElement).getBoundingClientRect()
    const bars = [...document.querySelectorAll('.pcal-month .pcal-event')].map((bar) => bar.getBoundingClientRect().bottom)

    expect(box.height).toBeGreaterThanOrEqual(24)
    expect(text.top).toBeGreaterThanOrEqual(box.top)
    expect(text.bottom).toBeLessThanOrEqual(box.bottom)
    expect(box.bottom).toBeLessThanOrEqual(day.bottom)
    expect(Math.max(...bars)).toBeLessThanOrEqual(box.top)
  })

  it.each(['week', 'day'] as const)('%s: the first hour stands under its line, and that line is drawn once', (view) => {
    const root = show(view)
    const allDay = find(root, '.pcal-allday').getBoundingClientRect()
    const first = find(root, '.pcal-row:first-child .pcal-gutter-cell[data-hour] span')
    expect(first.textContent).toMatch(/^12:00\sAM$/)
    expect(textOf(first).top).toBeGreaterThanOrEqual(allDay.bottom)
    // The next hours stay at the line that they name.
    const next = find(root, '.pcal-row:nth-child(2 of :has([data-hour]))')
    const name = textOf(find(next, '.pcal-gutter-cell span'))
    const line = next.getBoundingClientRect().top
    expect(name.top).toBeLessThan(line)
    expect(name.bottom).toBeGreaterThan(line)

    const borders = [find(root, '.pcal-allday'), find(root, '.pcal-body .pcal-slot')].map((e, i) => getComputedStyle(e)[i === 0 ? 'borderBottomWidth' : 'borderTopWidth'])
    expect(borders).toEqual(['1px', '0px'])
  })

  it('the buttons are 44 pixels large for a finger, and keep their size for a mouse', () => {
    const root = show('month')
    const heights = (): number[] => [...root.querySelectorAll('.pcal-btn')].map((e) => e.getBoundingClientRect().height)
    expect(new Set(heights())).toEqual(new Set([36]))
    useFinger()
    expect(new Set(heights())).toEqual(new Set([44]))
    find(root, '.pcal-more').click()
    const list = [...root.querySelectorAll('.pcal-popover-close, .pcal-popover-event')].map((e) => e.getBoundingClientRect().height)
    expect(list.length).toBeGreaterThan(5)
    expect(new Set(list)).toEqual(new Set([44]))
  })
})
