/** @jsxImportSource @pyreon/core */
/** A layer near an edge of the window stays in the window, where it fits there. Real layout: happy-dom has none. */
import { query } from '@pyreon/test-utils'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { afterEach, describe, expect, it } from 'vitest'
import { Overlay } from '../Overlay'

type Side = 'top' | 'bottom' | 'left' | 'right'

let unmount = (): void => {}
afterEach(() => unmount())

/** Where the layer stands along the edge that it is centered on. All in parts of the window. */
async function place(align: Side, at: number, size: number): Promise<{ start: number; end: number; trigger: number; says: string }> {
  const across = align === 'top' || align === 'bottom'
  const room = across ? window.innerWidth : window.innerHeight
  const px = (part: number): string => `${part * room}px`
  const trigger = across
    ? `left: ${px(at)}; top: 300px; width: ${px(0.1)}; height: 20px`
    : `top: ${px(at)}; left: 150px; height: ${px(0.1)}; width: 20px`
  const layer = across ? `width: ${px(size)}; height: 40px` : `height: ${px(size)}; width: 40px`
  unmount()
  ;({ unmount } = mountInBrowser(
    <Overlay
      isOpen
      type="popover"
      align={align}
      alignX={across ? 'center' : 'left'}
      alignY={across ? 'bottom' : 'center'}
      trigger={(t) => <button ref={t.ref} style={`position: fixed; padding: 0; border: 0; ${trigger}`} />}
    >
      {(c) => <div ref={c.ref} id="layer" data-x={() => c.alignX} data-y={() => c.alignY} style={layer} />}
    </Overlay>,
  ))
  const element = query<HTMLElement>(document, '#layer')
  await expect.poll(() => element.style.top).toMatch(/px|rem/)
  const box = element.getBoundingClientRect()
  const [start, end] = across ? [box.left, box.right] : [box.top, box.bottom]
  const says = (across ? element.dataset.x : element.dataset.y) ?? ''

  return { start: start / room, end: end / room, trigger: at, says }
}

describe.each([
  ['bottom', 'left', 'right'],
  ['top', 'left', 'right'],
  ['right', 'top', 'bottom'],
  ['left', 'top', 'bottom'],
] as const)('a centered layer at the %s of its trigger', (align, first, last) => {
  it('is centered where there is room', async () => {
    const { start, end, says } = await place(align, 0.45, 0.5)
    expect(start).toBeCloseTo(0.25)
    expect(end).toBeCloseTo(0.75)
    expect(says).toBe('center')
  })

  it(`starts with the trigger at the ${first} edge of the window`, async () => {
    const { start, trigger, says } = await place(align, 0, 0.5)
    expect(start).toBeCloseTo(trigger)
    expect(says).toBe(first)
  })

  it(`ends with the trigger at the ${last} edge of the window`, async () => {
    const { end, trigger, says } = await place(align, 0.9, 0.5)
    expect(end).toBeCloseTo(trigger + 0.1)
    expect(says).toBe(last)
  })

  it('stays in the window when it is too long for that', async () => {
    const early = await place(align, 0.3, 0.8)
    expect(early.end).toBeCloseTo(1)
    expect(early.start).toBeCloseTo(0.2)
    const late = await place(align, 0.6, 0.8)
    expect(late.start).toBeCloseTo(0)
    expect(late.end).toBeCloseTo(0.8)
  })

  it('shows its start when it is longer than the window', async () => {
    const { start } = await place(align, 0.45, 1.2)
    expect(start).toBeCloseTo(0)
  })
})

/** All in parts of the window: a button 0.2 long that starts at `at`, and a layer of `size`, both in the direction that is short of room. */
async function between(where: { align: Side; alignX?: 'left' | 'right'; alignY?: 'top' | 'bottom' }, at: number, size: number, isWide: boolean) {
  const room = isWide ? window.innerWidth : window.innerHeight
  const px = (part: number): string => `${part * room}px`
  const trigger = isWide ? `left: ${px(at)}; top: 100px; width: ${px(0.2)}; height: 20px` : `top: ${px(at)}; left: 100px; height: ${px(0.2)}; width: 20px`
  unmount()
  ;({ unmount } = mountInBrowser(
    <Overlay
      isOpen
      type="dropdown"
      {...where}
      trigger={(t) => <button ref={t.ref} style={`position: fixed; padding: 0; border: 0; ${trigger}`} />}
    >
      {(c) => <div ref={c.ref} id="layer" style={isWide ? `width: ${px(size)}; height: 40px` : `height: ${px(size)}; width: 40px`} />}
    </Overlay>,
  ))
  const element = query<HTMLElement>(document, '#layer')
  await expect.poll(() => element.style.top).toMatch(/px|rem/)
  const box = element.getBoundingClientRect()

  return isWide ? [box.left / room, box.right / room] : [box.top / room, box.bottom / room]
}

describe('a layer without room on either side of its button', () => {
  it.each([
    { name: 'below, starts with it', where: { align: 'bottom', alignX: 'left' }, at: 0.2, size: 0.95, isWide: true, start: 0.05 },
    { name: 'below, ends with it', where: { align: 'bottom', alignX: 'right' }, at: 0.6, size: 0.95, isWide: true, start: 0 },
    { name: 'below, higher than both sides', where: { align: 'bottom', alignX: 'left' }, at: 0.3, size: 0.7, isWide: false, start: 0.3 },
    { name: 'above, higher than both sides', where: { align: 'top', alignX: 'left' }, at: 0.5, size: 0.7, isWide: false, start: 0 },
    { name: 'at the right, starts with it', where: { align: 'right', alignY: 'top' }, at: 0.2, size: 0.95, isWide: false, start: 0.05 },
    { name: 'at the right, ends with it', where: { align: 'right', alignY: 'bottom' }, at: 0.6, size: 0.95, isWide: false, start: 0 },
    { name: 'at the right, wider than both sides', where: { align: 'right', alignY: 'top' }, at: 0.3, size: 0.7, isWide: true, start: 0.3 },
  ] as const)('$name', async ({ where, at, size, isWide, start }) => {
    const [from, to] = await between(where, at, size, isWide)
    expect(from).toBeCloseTo(start)
    expect(to).toBeCloseTo(start + size)
  })
})
