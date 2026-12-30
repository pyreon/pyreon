import { css } from '@pyreon/styler'
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest'

const KNOWN = new Set(['-webkit-line-clamp', 'future-gap', 'future'])

/** A fresh module: each name is reported once for a page. */
const load = async (supports?: (name: string) => boolean) => {
  vi.resetModules()
  vi.stubGlobal('CSS', supports && { supports })
  const { default: styles } = await import('../styles/styles')

  return (theme: Record<string, unknown>) =>
    String(styles({ theme, css, rootSize: 16 })).replace(/\s+/g, ' ').trim()
}

describe('a key that names a CSS property and draws nothing', () => {
  let warn: MockInstance<typeof console.warn>

  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    warn.mockRestore()
  })

  const said = () => warn.mock.calls.map(([text]) => String(text))

  it.each([
    ['borderWidthTop', 'borderTopWidth'],
    ['borderStyleX', 'borderXStyle'],
    ['borderColorLeft', 'borderLeftColor'],
    ['borderRadiusBottom', 'borderBottomRadius'],
    ['borderRadiusTopLeft', 'borderTopLeftRadius'],
  ])('`%s` is reported with the key that works, `%s`, also on a server', async (old, key) => {
    const render = await load()
    expect(render({ [old]: 1 })).toBe('')
    expect(render({ [old]: 2 })).toBe('')
    expect(said()).toEqual([`[Pyreon] The style key \`${old}\` draws nothing. Write \`${key}\`.`])
    expect(render({ [key]: 1 })).not.toBe('')
  })

  it('a property the browser knows is reported with what works', async () => {
    const render = await load((name) => KNOWN.has(name))
    render({ WebkitLineClamp: 3, futureGap: 8, future: 1 })
    expect(said().map((text) => text.replace(/^.*nothing\. /, ''))).toEqual([
      "Write the CSS name: `'-webkit-line-clamp'`.",
      "Write the CSS name: `'future-gap'`.",
      "Write it in `extendCss: 'future: …;'`.",
    ])
    expect(render({ 'future-gap': '8px' })).toBe('future-gap: 8px;')
  })

  it.each([
    ['lineClamp', '-webkit-line-clamp'],
    ['boxOrient', '-webkit-box-orient'],
    ['fontSmooth', '-webkit-font-smoothing'],
  ])('`%s`, which no browser has, is reported with `%s`', async (key, name) => {
    const render = await load()
    render({ [key]: 3 })
    expect(said()).toEqual([
      `[Pyreon] The style key \`${key}\` draws nothing. Write the CSS name: \`'${name}'\`.`,
    ])
  })

  it('a key of the app is never reported', async () => {
    const own = { toneFill: 'red', hover: { color: 'red' }, compact: true, borderWidthTopmost: 1 }
    const known = await load((name) => KNOWN.has(name))
    known(own)
    // happy-dom says yes to every name, and a server has no `CSS`
    const all = await load(() => true)
    all(own)
    const server = await load()
    server({ ...own, futureGap: 8 })
    expect(said()).toEqual([])
  })

  it('a key without a value is not reported', async () => {
    const render = await load()
    render({ borderWidthTop: undefined, borderColorTop: null })
    expect(said()).toEqual([])
  })
})
