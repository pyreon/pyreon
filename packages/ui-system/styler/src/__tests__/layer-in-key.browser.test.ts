// The same CSS text in different layers, in a real cascade (happy-dom has none):
// an element is styled by its own layer whichever component came first, on a
// client render and on a page a server rendered.
import { afterEach, describe, expect, it } from 'vitest'
import { createSheet, type StyleSheet } from '../sheet'

const LAYERS = [undefined, 'pyr-low', 'pyr-high'] as const

const ORDERS = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
]

const RED = 'color: rgb(255, 0, 0);'
const BLUE = 'color: rgb(0, 0, 255);'

const styleTags = () => document.querySelectorAll('style')
const existing = new Set(styleTags())
const created: Element[] = []

afterEach(() => {
  for (const el of created.splice(0)) el.remove()
  for (const el of styleTags()) if (!existing.has(el)) el.remove()
})

const add = <T extends Element>(el: T): T => {
  created.push(document.head.appendChild(el))

  return el
}

/** The layers in order, and a blue rule in the middle one: it beats `pyr-low` and loses to `pyr-high` and to no layer. */
const page = (): void => {
  add(document.createElement('style')).textContent =
    `@layer pyr-low, pyr-middle, pyr-high; @layer pyr-middle { .mark { ${BLUE} } }`
}

const colour = (className: string): string => {
  const el = add(document.createElement('i'))
  el.className = `mark ${className}`

  return getComputedStyle(el).color
}

const insertAll = (sheet: StyleSheet, order: number[]): string[] => {
  const names: string[] = []
  for (const n of order) names[n] = sheet.insert(RED, LAYERS[n])

  return names
}

/** Each sheet on its own page: a sheet takes over a styler `<style>` that is there already. */
const newPage = (html = ''): void => {
  for (const el of styleTags()) if (el.hasAttribute('data-pyreon-styler')) el.remove()
  page()
  document.head.insertAdjacentHTML('beforeend', html)
}

const expected = ['rgb(255, 0, 0)', 'rgb(0, 0, 255)', 'rgb(255, 0, 0)']

describe('the same CSS text in different layers, in Chromium', () => {
  it.each(ORDERS)('client: every element follows its own layer, order %i %i %i', (...order) => {
    newPage()
    expect(insertAll(createSheet(), order).map(colour)).toEqual(expected)
  })

  it.each(ORDERS)('a server page, then hydrated in another order: %i %i %i', (...order) => {
    const server = createSheet()
    ;(server as unknown as { isSSR: boolean }).isSSR = true
    const names = insertAll(server, order)

    newPage(server.getStyleTag())
    expect(names.map(colour)).toEqual(expected)

    const client = createSheet()
    expect(insertAll(client, [...order].reverse())).toEqual(names)
    expect(names.map(colour)).toEqual(expected)
  })
})
