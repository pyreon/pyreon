// A page from the server that links stylesheets and brings no rules marks where
// the rules of the browser go: in front of those stylesheets, as on a page with
// rules. In Chromium, because the order decides which rule wins.
import { afterEach, describe, expect, it } from 'vitest'
import { createSheet } from '../sheet'

const place = '<meta name="pyreon-styler" content="rules">'
const linked = '<style id="linked">.page{color: rgb(0, 0, 255);}</style>'

const page = (head: string) => {
  document.querySelector('style[data-pyreon-styler]')?.remove()
  document.head.insertAdjacentHTML('beforeend', head)
  const sheet = createSheet()
  const text = document.createElement('p')
  text.className = `page ${sheet.insert('color: rgb(255, 0, 0);')}`
  document.body.append(text)

  return getComputedStyle(text).color
}

/** The elements of the head that the test made, by their names. */
const order = () =>
  [...document.head.querySelectorAll('meta[name="pyreon-styler"], #linked, style[data-pyreon-styler]')].map(
    (el) => el.id || (el.localName === 'meta' ? 'place' : 'rules'),
  )

afterEach(() => {
  for (const el of document.querySelectorAll('meta[name="pyreon-styler"], #linked, style[data-pyreon-styler], p')) el.remove()
})

describe('where the rules of the browser go', () => {
  it('to the mark: a stylesheet of the page wins over them', () => {
    expect(page(place + linked)).toBe('rgb(0, 0, 255)')
    expect(order()).toEqual(['rules', 'place', 'linked'])
  })

  it('into the tag of the server, where the page has one', () => {
    expect(page(`<style data-pyreon-styler="">.other{color: red;}</style>${linked}${place}`)).toBe('rgb(0, 0, 255)')
    expect(order()).toEqual(['rules', 'linked', 'place'])
  })

  it('to the end of the head without a mark', () => {
    expect(page(linked)).toBe('rgb(255, 0, 0)')
    expect(order()).toEqual(['linked', 'rules'])
  })
})
