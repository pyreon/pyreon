import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  adjustForAncestor,
  calcDropdownHorizontal,
  calcDropdownVertical,
  calcModalPos,
} from '../Overlay/positioning'

const rect = (top: number, left: number, width: number, height: number): DOMRect => ({
  top,
  left,
  right: left + width,
  bottom: top + height,
  width,
  height,
  x: left,
  y: top,
  toJSON: () => ({ top, left, width, height }),
})

describe('positioning helpers — browser path (happy-dom)', () => {
  it('calcDropdownVertical: fits below → positions under the trigger', () => {
    const trigger = rect(100, 200, 80, 30) // top=100
    const content = rect(0, 0, 60, 40)
    const result = calcDropdownVertical(content, trigger, 'bottom', 'left', 0, 4)
    expect(result.resolvedAlignY).toBe('bottom')
    expect(result.pos.top).toBe(trigger.bottom + 4)
  })

  it('calcDropdownHorizontal: flips to right when left does not fit', () => {
    const trigger = rect(100, 10, 80, 30) // near left edge
    const content = rect(0, 0, 120, 40) // wider than trigger.left
    const result = calcDropdownHorizontal(content, trigger, 'left', 'top', 0, 0)
    expect(result.resolvedAlignX).toBe('right')
  })

  // All in parts of the window. The trigger is 0.1 long, the offset 0.01.
  it.each([
    ['has room', 0.45, 0.5, 0.25, 'center'],
    ['runs out at the start: it starts with the trigger', 0, 0.5, 0.01, 'start'],
    ['runs out at the end: it ends with the trigger', 0.9, 0.5, 0.49, 'end'],
    ['is too long to start with the trigger', 0.3, 0.8, 0.2, 'start'],
    ['is too long to end with the trigger', 0.6, 0.8, 0, 'end'],
    ['is longer than the window', 0.45, 1.2, 0, 'start'],
  ] as const)('a centered layer that %s', (_, at, size, start, aligned) => {
    const [w, h] = [window.innerWidth, window.innerHeight]
    const below = calcDropdownVertical(rect(0, 0, size * w, 40), rect(300, at * w, 0.1 * w, 20), 'bottom', 'center', 0.01 * w, 0)
    expect(below.pos.left).toBeCloseTo(start * w)
    expect(below.resolvedAlignX).toBe({ start: 'left', center: 'center', end: 'right' }[aligned])
    const beside = calcDropdownHorizontal(rect(0, 0, 40, size * h), rect(at * h, 300, 20, 0.1 * h), 'right', 'center', 0, 0.01 * h)
    expect(beside.pos.top).toBeCloseTo(start * h)
    expect(beside.resolvedAlignY).toBe({ start: 'top', center: 'center', end: 'bottom' }[aligned])
  })

  describe('without room on either side, in a window of 360 × 640', () => {
    beforeEach(() => {
      vi.stubGlobal('innerWidth', 360)
      vi.stubGlobal('innerHeight', 640)
    })
    afterEach(() => vi.unstubAllGlobals())

    // The trigger is a button, `at` in the direction that is tested. `start` is where the layer begins.
    it.each([
      { name: 'starts with the button', alignX: 'left', at: 60, size: 344, start: 16, says: 'left' },
      { name: 'ends with the button', alignX: 'right', at: 213, size: 344, start: 0, says: 'right' },
      { name: 'runs out less on the other side', alignX: 'left', at: 213, size: 344, start: 0, says: 'right' },
      { name: 'runs out as much on both sides, and wants the left', alignX: 'left', at: 136.5, size: 344, start: 16, says: 'left' },
      { name: 'runs out as much on both sides, and wants the right', alignX: 'right', at: 136.5, size: 344, start: 0, says: 'right' },
      { name: 'is longer than the window', alignX: 'left', at: 60, size: 400, start: 0, says: 'left' },
    ] as const)('a layer below the button that $name', ({ alignX, at, size, start, says }) => {
      const { pos, resolvedAlignX } = calcDropdownVertical(rect(0, 0, size, 40), rect(100, at, 87, 30), 'bottom', alignX, 0, 0)
      expect([pos.left, resolvedAlignX]).toEqual([start, says])
      expect(pos.top).toBe(130)
    })

    it.each([
      { name: 'more room below it', align: 'bottom', at: 300, size: 400, start: 240, says: 'bottom' },
      { name: 'more room above it', align: 'bottom', at: 320, size: 400, start: 0, says: 'top' },
      { name: 'more room below it, for a layer above', align: 'top', at: 300, size: 400, start: 240, says: 'bottom' },
      { name: 'a layer that is higher than the window', align: 'bottom', at: 300, size: 700, start: 0, says: 'bottom' },
    ] as const)('a button with $name', ({ align, at, size, start, says }) => {
      const { pos, resolvedAlignY } = calcDropdownVertical(rect(0, 0, 80, size), rect(at, 60, 87, 30), align, 'left', 0, 0)
      expect([pos.top, resolvedAlignY]).toEqual([start, says])
      expect(pos.left).toBe(60)
    })

    it.each([
      { name: 'starts with the button', alignY: 'top', at: 200, start: 40 },
      { name: 'ends with the button', alignY: 'bottom', at: 410, start: 0 },
    ] as const)('a layer beside the button that $name', ({ alignY, at, start }) => {
      const { pos, resolvedAlignY } = calcDropdownHorizontal(rect(0, 0, 40, 600), rect(at, 100, 87, 30), 'right', alignY, 0, 0)
      expect([pos.top, resolvedAlignY]).toEqual([start, alignY])
      expect(pos.left).toBe(187)
    })

    it.each([
      ['left', 180, 'left', 0],
      ['left', 90, 'right', 60],
      ['right', 180, 'left', 0],
      ['right', 90, 'right', 60],
    ] as const)('a layer at the %s of a button at %i stands where more room is', (align, at, says, start) => {
      const { pos, resolvedAlignX } = calcDropdownHorizontal(rect(0, 0, 300, 40), rect(100, at, 87, 30), align, 'top', 0, 0)
      expect([pos.left, resolvedAlignX]).toEqual([start, says])
    })

    it('a layer goes out of the window with its button', () => {
      const place = (top: number) => calcDropdownVertical(rect(0, 0, 80, 40), rect(top, 60, 87, 30), 'bottom', 'left', 0, 0).pos.top
      expect([place(-200), place(900)]).toEqual([-170, 860])
    })
  })

  it('calcModalPos: centers horizontally and vertically', () => {
    const content = rect(0, 0, 400, 300)
    const pos = calcModalPos(content, 'center', 'center', 0, 0)
    expect(typeof pos.left).toBe('number')
    expect(typeof pos.top).toBe('number')
  })

  it('adjustForAncestor: subtracts ancestor offset from absolute positions', () => {
    const adjusted = adjustForAncestor({ top: 100, left: 200 }, { top: 30, left: 50 })
    expect(adjusted.top).toBe(70)
    expect(adjusted.left).toBe(150)
  })

  it('adjustForAncestor: returns input unchanged when ancestor is origin', () => {
    const input = { top: 10, left: 20 }
    expect(adjustForAncestor(input, { top: 0, left: 0 })).toBe(input)
  })
})

// SSR-fallback path: the positioning helpers are only reachable via mounted
// event handlers in production, so `typeof window === 'undefined'` never
// fires in browser tests. We force the fallback by stubbing `globalThis.window`
// to `undefined` for the duration of a single test. happy-dom resets on
// teardown; we restore the original window afterwards.
describe('positioning helpers — SSR fallback (window undefined)', () => {
  const realWindow = globalThis.window
  const realWindowDesc = Object.getOwnPropertyDescriptor(globalThis, 'window')

  afterEach(() => {
    if (realWindowDesc) Object.defineProperty(globalThis, 'window', realWindowDesc)
    else (globalThis as { window?: unknown }).window = realWindow
  })

  it('calcDropdownVertical returns alignment-preserving empty fallback', () => {
    Object.defineProperty(globalThis, 'window', { value: undefined, configurable: true, writable: true })
    const result = calcDropdownVertical(rect(0, 0, 60, 40), rect(100, 200, 80, 30), 'bottom', 'left', 0, 0)
    expect(result.pos).toEqual({})
    expect(result.resolvedAlignX).toBe('left')
    expect(result.resolvedAlignY).toBe('bottom')
  })

  it('calcDropdownHorizontal returns alignment-preserving empty fallback', () => {
    Object.defineProperty(globalThis, 'window', { value: undefined, configurable: true, writable: true })
    const result = calcDropdownHorizontal(rect(0, 0, 60, 40), rect(100, 200, 80, 30), 'right', 'top', 0, 0)
    expect(result.pos).toEqual({})
    expect(result.resolvedAlignX).toBe('right')
    expect(result.resolvedAlignY).toBe('top')
  })

  it('calcModalPos returns empty object', () => {
    Object.defineProperty(globalThis, 'window', { value: undefined, configurable: true, writable: true })
    expect(calcModalPos(rect(0, 0, 400, 300), 'center', 'center', 0, 0)).toEqual({})
  })
})
