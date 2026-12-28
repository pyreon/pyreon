/**
 * The two boxes of an element differ only where there is layout, so this runs in Chromium: padding, a border, a scrollbar, a
 * transform and vertical text.
 */
import { h } from '@pyreon/core'
import { effect } from '@pyreon/reactivity'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { afterEach, describe, expect, it } from 'vitest'
import { type Size, useElementSize, type UseElementSizeOptions } from '../useElementSize'

const STYLE = 'box-sizing: border-box; width: 200px; height: 100px; padding: 10px 20px; border: 5px solid'
const frame = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))

let stop: (() => void) | undefined
afterEach(() => stop?.())

/** Show an element with `style`, and note every size the hook gives. */
async function measured(style: string, options?: UseElementSizeOptions): Promise<{ el: HTMLElement; sizes: Size[] }> {
  let el!: HTMLElement
  const sizes: Size[] = []
  const Box = () => {
    const size = useElementSize(() => el, options)
    effect(() => void sizes.push(size()))

    return h('div', { style, ref: (node: HTMLElement | null) => node && (el = node) })
  }
  stop = mountInBrowser(h(Box, null)).unmount
  await frame()

  return { el, sizes }
}

describe('useElementSize with padding and a border', () => {
  it('gives the room for the children, from the first value on and after a change back', async () => {
    const { el, sizes } = await measured(STYLE)
    const content = { width: 150, height: 70 }
    expect(sizes).toEqual([{ width: 0, height: 0 }, content])
    el.style.width = '300px'
    await frame()
    el.style.width = '200px'
    await frame()
    expect(sizes.slice(1)).toEqual([content, { width: 250, height: 70 }, content])
  })

  it('gives the whole element with `border-box`, and follows its padding', async () => {
    const { el, sizes } = await measured(STYLE.replace('box-sizing: border-box; ', ''), { box: 'border-box' })
    expect(sizes.at(-1)).toEqual({ width: 250, height: 130 })
    el.style.padding = '0'
    await frame()
    expect(sizes.at(-1)).toEqual({ width: 210, height: 110 })
  })

  it.each(['vertical-rl', 'sideways-lr'])('width is width in %s text', async (mode) => {
    const { sizes } = await measured(`${STYLE}; writing-mode: ${mode}`, { box: 'border-box' })
    expect(sizes.at(-1)).toEqual({ width: 200, height: 100 })
  })

  it('a transform does not change it', async () => {
    const { sizes } = await measured(`${STYLE}; transform: scale(2)`, { box: 'border-box' })
    expect(sizes).toEqual([{ width: 0, height: 0 }, { width: 200, height: 100 }])
  })
})
