// One drawing after the other, with frames counted by hand: where a transition
// starts, which curve it takes, and what it still draws.
import { h } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { queryAll } from '@pyreon/test-utils'
import { CandlestickChart } from './CandlestickChart'
import { PlotChart } from './Chart'
import type { PlotChartProps } from './Chart'
import { createChartLink } from './link'
import { bars } from './marks'

interface Row { k: string; v: number }
interface Bar { x: number; y: number; w: number; h: number }

const RED = '#ff0000'
const shown = new WeakMap<HTMLCanvasElement, Bar[]>()
const contexts = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>()
const realContext = HTMLCanvasElement.prototype.getContext
const realRequest = globalThis.requestAnimationFrame
const realCancel = globalThis.cancelAnimationFrame
let queue = new Map<number, FrameRequestCallback>()
let lastId = 0
let now = 0

const round = (px: number): number => Math.round(px * 100) / 100

/** A context that keeps the red rectangles of the last picture, to a hundredth of a pixel. */
function recorder(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const state: Record<string | symbol, unknown> = {
    measureText: (text: string) => ({ width: text.length * 6 }),
    // `prepareCanvas` sets the transform once per picture, before anything is painted.
    setTransform: () => { shown.set(canvas, []) },
    fillRect: (x: number, y: number, w: number, height: number) => {
      if (state.fillStyle === RED) shown.get(canvas)?.push({ x: round(x), y: round(y), w: round(w), h: round(height) })
    },
  }

  return new Proxy(state, { get: (t, k) => (k in t ? t[k] : () => undefined) }) as unknown as CanvasRenderingContext2D
}

beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
    const ctx = contexts.get(this) ?? recorder(this)
    contexts.set(this, ctx)

    return ctx
  } as unknown as HTMLCanvasElement['getContext']
  globalThis.requestAnimationFrame = (cb) => {
    lastId += 1
    queue.set(lastId, cb)

    return lastId
  }
  globalThis.cancelAnimationFrame = (id) => { queue.delete(id) }
})

afterAll(() => {
  HTMLCanvasElement.prototype.getContext = realContext
  globalThis.requestAnimationFrame = realRequest
  globalThis.cancelAnimationFrame = realCancel
})

/** One animation frame, 10 ms later: a tenth of a transition here. */
function frame(): void {
  const due = queue
  queue = new Map()
  now += 10
  for (const cb of due.values()) cb(now)
}

function frames(count: number): void {
  for (let i = 0; i < count; i++) frame()
}

function mounted(chart: VNodeChild): { canvases: HTMLCanvasElement[]; dispose: () => void } {
  const root = document.createElement('div')
  document.body.append(root)
  const dispose = mount(chart, root)

  return {
    canvases: queryAll<HTMLCanvasElement>(root, 'canvas'),
    dispose: () => {
      dispose()
      root.remove()
    },
  }
}

const size = { animate: false, width: 400, height: 200, updateDuration: 100, accessibleTable: false } as const
const rowsFrom = (first: number, count: number): Row[] => Array.from({ length: count }, (_, i) => ({ k: `r${first + i}`, v: ((first + i) % 7) + 1 }))
const barsOf = (canvas: HTMLCanvasElement): Bar[] => shown.get(canvas) ?? []
const visible = (canvas: HTMLCanvasElement): Bar[] => barsOf(canvas).filter((b) => b.w > 0 && b.h > 0)

const plot = (data: () => Row[], extra: Partial<PlotChartProps<Row>>): VNodeChild =>
  h(PlotChart<Row>, { ...size, data, x: (d: Row) => d.k, marks: [bars<Row>((d) => d.v, { color: RED, borderRadius: 0 })], yDomain: { min: 0, max: 10 }, ...extra })

type Gesture = (c: HTMLCanvasElement) => Promise<void>

/** Lets the event end, and paints one frame. */
async function afterEvent(): Promise<void> {
  await Promise.resolve()
  frame()
}

const pointer = async (c: HTMLCanvasElement, type: string, x: number, pointerId = 1): Promise<void> => {
  c.dispatchEvent(new PointerEvent(type, { pointerId, clientX: x, clientY: 100, bubbles: true, isPrimary: pointerId === 1, buttons: 1 }))
  await afterEvent()
}

const wheel: Gesture = async (c) => {
  for (let i = 0; i < 5; i++) {
    c.dispatchEvent(Object.assign(new WheelEvent('wheel', { deltaY: -20, bubbles: true, cancelable: true }), { clientX: 200, clientY: 100 }))
    await afterEvent()
  }
}

const drag: Gesture = async (c) => {
  await wheel(c)
  await pointer(c, 'pointerdown', 200)
  for (let i = 1; i <= 5; i++) await pointer(c, 'pointermove', 200 - 12 * i)
  await pointer(c, 'pointerup', 140)
}

const pinch: Gesture = async (c) => {
  await pointer(c, 'pointerdown', 180)
  await pointer(c, 'pointerdown', 220, 2)
  for (let i = 1; i <= 5; i++) await pointer(c, 'pointermove', 220 + 12 * i, 2)
  await pointer(c, 'pointerup', 280, 2)
  await pointer(c, 'pointerup', 180)
}

describe('a chart with universalTransition', () => {
  it.each<[string, Gesture]>([['the wheel', wheel], ['a drag', drag], ['two fingers', pinch]])('morphs new rows from the picture after %s, also in a linked chart', async (_name, gesture) => {
    const data = signal(rowsFrom(0, 40))
    const link = createChartLink()
    const one = (): VNodeChild => plot(() => data(), { dataZoom: true, universalTransition: true, link })
    const { canvases, dispose } = mounted([one(), one()])
    const atStart = canvases.map(visible)
    await gesture(canvases[0]!)
    frames(12)
    const before = canvases.map(visible)
    data.set(rowsFrom(0, 43))
    const first = canvases.map(visible)
    frames(12)
    const rest = canvases.map(visible)
    dispose()
    expect(before[0]!.length).toBeLessThan(atStart[0]!.length)
    expect(before[1]).toEqual(before[0])
    expect(first).toEqual(before)
    expect(rest).not.toEqual(before)
  })
})

describe('updateEasing', () => {
  const inOut = (power: number) => (t: number): number => (t < 0.5 ? (2 * t) ** power / 2 : 1 - (2 - 2 * t) ** power / 2)
  /** One candle from 0 to its value: its height is `value` of 100 parts of the full one. */
  const candle = (value: () => number, updateEasing?: (t: number) => number): VNodeChild =>
    h(CandlestickChart<{ c: number }>, { ...size, data: () => [{ c: value() }], open: () => 0, close: (d) => d.c, low: () => 0, high: () => 100, candle: { upColor: RED, downColor: RED }, ...(updateEasing === undefined ? {} : { updateEasing }) })
  const height = (c: HTMLCanvasElement): number => Math.max(0, ...barsOf(c).map((b) => b.h))

  it.each<[string, ((t: number) => number) | undefined]>([
    ['none', undefined],
    ['linear', (t) => t],
    ['ease-in-out, squared', inOut(2)],
    ['ease-in-out, cubed', inOut(3)],
    ['ease-in', (t) => t ** 4],
  ])('a chart that changes in every frame keeps up with its data (%s)', (_name, easing) => {
    const value = signal(0)
    const { canvases, dispose } = mounted(candle(() => value(), easing))
    for (let k = 1; k <= 100; k++) {
      value.set(k)
      frame()
    }
    const last = height(canvases[0]!)
    frames(12)
    const rest = height(canvases[0]!)
    dispose()
    expect(rest).toBeGreaterThan(100)
    expect(last / rest).toBeGreaterThan(0.95)
  })

  it('shapes a transition that starts from rest, and the one that takes over goes on with the default', () => {
    const value = signal(0)
    const { canvases, dispose } = mounted(candle(() => value(), (t) => t ** 2))
    const c = canvases[0]!
    // Two changes before the first frame are still a start from rest.
    value.set(50)
    value.set(100)
    frames(6)
    const half = height(c)
    // Two changes in the same frame: the first took over, the second goes on.
    value.set(90)
    value.set(100)
    expect(height(c)).toBeCloseTo(half)
    frames(5)
    const later = height(c)
    frames(12)
    const full = height(c)
    value.set(0)
    frames(6)
    const back = height(c)
    dispose()
    expect(half / full).toBeCloseTo(0.25)
    expect(later / full).toBeCloseTo(1 - 0.75 * 0.125)
    expect(back / full).toBeCloseTo(0.75)
  })
})

describe('a window that slides over keyed rows', () => {
  it.each([false, true])('draws no more bars the longer it slides (horizontal: %s)', (horizontal) => {
    const data = signal(rowsFrom(0, 20))
    const { canvases, dispose } = mounted(plot(() => data(), { by: (d) => d.k, horizontal }))
    const drawn: number[] = []
    for (let k = 1; k <= 200; k++) {
      data.set(rowsFrom(k, 20))
      frame()
      drawn.push(barsOf(canvases[0]!).length)
    }
    frames(12)
    const rest = barsOf(canvases[0]!).length
    dispose()
    expect(rest).toBe(20)
    expect(Math.max(...drawn.slice(180))).toBe(Math.max(...drawn.slice(40, 60)))
  })
})
