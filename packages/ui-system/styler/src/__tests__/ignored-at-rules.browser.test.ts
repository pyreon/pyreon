/**
 * The development check of the sheet names at-rules that a browser ignores
 * inside the rule of a component. This asks the browser itself.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { keyframes } from '../keyframes'
import { createSheet } from '../sheet'

const IGNORED = {
  keyframes: '@keyframes ignored-a { to { opacity: 0; } }',
  'font-face': '@font-face { font-family: ignored-b; src: url(data:,); }',
  property: '@property --ignored-c { syntax: "*"; inherits: false; }',
  'counter-style': '@counter-style ignored-d { system: cyclic; symbols: "x"; }',
  page: '@page { margin: 1cm; }',
}

const WORKING = {
  media: '@media all { color: red; }',
  supports: '@supports (color: red) { color: red; }',
}

/** Whether the browser keeps `atRule` when it stands in a style rule. */
const keeps = (atRule: string): boolean => {
  const own = new CSSStyleSheet()
  own.replaceSync(`.x { top: 0; ${atRule} }`)

  return (own.cssRules[0] as CSSStyleRule).cssRules.length > 0
}

describe('at-rules inside the rule of a component', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each(Object.entries(IGNORED))('@%s is ignored by the browser, and the sheet says so', (name, atRule) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(keeps(atRule)).toBe(false)
    createSheet().insert(`top: 0; ${atRule}`)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(`'@${name}'`))
  })

  it.each(Object.entries(WORKING))('@%s works there, and the sheet says nothing', (_name, atRule) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(keeps(atRule)).toBe(true)
    createSheet().insert(`top: 0; ${atRule}`)
    expect(warn).not.toHaveBeenCalled()
  })

  it('keyframes() makes an animation that runs', () => {
    const fade = keyframes`from { opacity: 0.25; } to { opacity: 0.25; }`
    const box = document.createElement('div')
    box.className = createSheet().insert(`animation: ${fade} 10s infinite;`)
    document.body.append(box)
    expect(getComputedStyle(box).opacity).toBe('0.25')
    box.remove()
  })
})
