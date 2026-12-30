import { signal } from '@pyreon/reactivity'
import { flush, mountInBrowser } from '@pyreon/test-utils/browser'
import { describe, expect, it } from 'vitest'
import { CandlestickChart } from './CandlestickChart'
import { PlotChart } from './Chart'
import { HeatmapChart } from './HeatmapChart'
import { createChartLink } from './link'
import { MapChart } from './MapChart'
import { bars } from './marks'
import { visualMap } from './visual-map'

/**
 * A finger, the mouse and the wheel are shown at once: each drawing is one
 * frame of a movement already. A change of data moves there, and it arrives
 * also when the next change comes before the end. When each drawing started a
 * transition from its own first frame, a chart that changed in every frame
 * stood still until the changes stopped.
 */
const frame = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => done()))
const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 600))

const canvasOf = (container: Element): HTMLCanvasElement => container.querySelector('canvas')!
const picture = (c: HTMLCanvasElement): string => c.toDataURL()

const pointer = (c: HTMLCanvasElement, type: string, x: number, y: number): void => {
  const box = c.getBoundingClientRect()
  c.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: box.left + x, clientY: box.top + y, bubbles: true, isPrimary: true, buttons: 1 }))
}

const wheel = (c: HTMLCanvasElement, deltaY: number): void => {
  const box = c.getBoundingClientRect()
  c.dispatchEvent(new WheelEvent('wheel', { deltaY, clientX: box.left + 200, clientY: box.top + 100, bubbles: true, cancelable: true }))
}

const size = { animate: false, width: 400, height: 200 } as const
const SQUARE = [{ name: 'A', rings: [[{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]] }]
const ROWS = Array.from({ length: 60 }, (_, i) => ({ k: `r${i}`, v: ((i * 7) % 11) + 1 }))
const CELLS = [{ x: 'a', y: 'r', v: 5 }, { x: 'b', y: 'r', v: 80 }]

const map = (): unknown => MapChart({ ...size, roam: true, map: SQUARE, values: { A: 1 } })
const plot = (extra: object = {}): unknown => PlotChart({ ...size, data: ROWS, x: (d) => d.k, marks: [bars((d) => d.v)], dataZoom: true, initialZoom: { start: 0.5, end: 0.8 }, ...extra })

const candles = (): unknown =>
  CandlestickChart({ ...size, data: ROWS, x: (d) => d.k, open: (d) => d.v, close: (d) => d.v + 3, low: () => 0, high: () => 20, zoom: { slider: false, window: { start: 0.5, end: 0.8 } } })

/** The upper handle of the colour legend, and how often it has changed the range. */
const handle = { x: 0, y: 0, changes: 0 }

const heat = (): unknown =>
  HeatmapChart({ ...size, data: CELLS, x: (d) => d.x, y: (d) => d.y, value: (d) => d.v, visualMap: visualMap({ domain: [0, 100], calculable: true, stops: ['#000000', '#0000ff'] }), onVisualMapChange: () => handle.changes++ })

/** Looks for the handle in the right half and keeps the pointer on it. */
function takeHandle(c: HTMLCanvasElement): void {
  handle.changes = 0
  for (handle.y = 0; handle.y < 200; handle.y += 3) {
    for (handle.x = 200; handle.x < 400; handle.x += 3) {
      pointer(c, 'pointerdown', handle.x, handle.y)
      pointer(c, 'pointermove', handle.x, handle.y + 4)
      if (handle.changes > 0) return
      pointer(c, 'pointerup', handle.x, handle.y + 4)
    }
  }
}

type Step = (c: HTMLCanvasElement, k: number) => void
const press: Step = (c) => pointer(c, 'pointerdown', 100, 100)
const pan: Step = (c, k) => pointer(c, 'pointermove', 100 + 12 * k, 100)

/** Moves the chart in twenty frames and compares the frame after the last step with the chart at rest. */
async function follow(chart: () => unknown, begin: Step, step: Step, shown = canvasOf): Promise<{ changed: boolean; isAtRest: boolean }> {
  const { container, unmount } = mountInBrowser(chart as never)
  await flush()
  await settle()
  const moved = canvasOf(container)
  const before = picture(shown(container))
  begin(moved, 0)
  for (let k = 1; k <= 20; k++) {
    step(moved, k)
    await frame()
  }
  const last = picture(shown(container))
  await settle()
  const rest = picture(shown(container))
  unmount()

  return { changed: rest !== before, isAtRest: last === rest }
}

describe('a chart follows the pointer (real browser)', () => {
  it.each<[string, () => unknown, Step, Step]>([
    ['a map that is dragged', map, press, pan],
    ['a map under the wheel', map, () => {}, (c) => wheel(c, -20)],
    ['a handle of a colour legend', heat, takeHandle, (c, k) => pointer(c, 'pointermove', handle.x, handle.y + 4 * k)],
    ['a plot that is dragged', plot, press, pan],
    ['candles that are dragged', candles, press, pan],
  ])('%s is at its place in the frame after the last step', async (_name, chart, begin, step) => {
    expect(await follow(chart, begin, step)).toEqual({ changed: true, isAtRest: true })
  })

  it('a chart that shares the window of the dragged one follows too', async () => {
    const link = createChartLink()
    link.zoom.set({ start: 0.5, end: 0.8 })
    const both = (): unknown => [plot({ link }), plot({ link, marks: [bars<(typeof ROWS)[0]>((d) => 12 - d.v)] })]
    expect(await follow(both, press, pan, (container) => container.querySelectorAll('canvas')[1]!)).toEqual({ changed: true, isAtRest: true })
  })
})

describe('a chart whose data changes', () => {
  const FRAMES = 120
  const RED = '#ff0000'

  /** How high the red of the chart reaches at `x`, in pixels from below. */
  function height(c: HTMLCanvasElement, x: number): number {
    const dpr = window.devicePixelRatio || 1
    const column = c.getContext('2d')!.getImageData(Math.round(x * dpr), 0, 1, c.height).data
    for (let y = 0; y < c.height; y++) if (column[y * 4]! > 200 && column[y * 4 + 1]! < 80 && column[y * 4 + 3]! > 200) return (c.height - y) / dpr

    return 0
  }

  const CHARTS: Record<string, (value: () => number) => unknown> = {
    'a plot': (value) => PlotChart({ ...size, data: () => [{ v: value() }], marks: [bars((d) => d.v, { color: RED })], yDomain: { min: 0, max: 130 } }),
    'a family chart': (value) =>
      CandlestickChart({ ...size, data: () => [{ c: value() }], open: () => 0, close: (d) => d.c, low: () => 0, high: () => 130, candle: { upColor: RED, downColor: RED, widthRatio: 0.9 } }),
  }

  /** The height of the bar in each frame, while its value grows by 1 a frame and the chart is told of it `every` so many frames. */
  async function heights(chart: (value: () => number) => unknown, every: number): Promise<{ at: number[]; rest: number }> {
    const value = signal(1)
    const { container, unmount } = mountInBrowser(() => chart(value) as never)
    await flush()
    await settle()
    const c = canvasOf(container)
    const at = [height(c, 100)]
    for (let k = 1; k <= FRAMES; k++) {
      if (k % every === 0) value.set(k)
      await frame()
      at.push(height(c, 100))
    }
    await settle()
    const rest = height(c, 100)
    unmount()

    return { at, rest }
  }

  it.each(Object.keys(CHARTS).flatMap((name) => [1, 2, 3, 6, 30].map((every) => [name, every] as const)))('%s that is told every %i frames never goes back, and is not far behind', async (name, every) => {
    const { at, rest } = await heights(CHARTS[name]!, every)
    const step = (rest - at[0]!) / (FRAMES - 1)
    expect(step).toBeGreaterThan(0.5)
    const behind = at.map((h, k) => k - 1 - (h - at[0]!) / step)
    // eslint-disable-next-line no-console
    console.log(`BEHIND ${name} every ${every}: ${Math.max(...behind).toFixed(1)} frames; at 30, 60, 90, 120: ${[30, 60, 90, 120].map((k) => behind[k]!.toFixed(1)).join(' ')}`)
    expect(at.every((h, k) => k === 0 || h >= at[k - 1]!)).toBe(true)
    // A third of the transition, and the frames the chart was not told of the change.
    expect(Math.max(...behind)).toBeLessThan(12 + every)
  })

  it('still moves there after the pointer has moved the chart', async () => {
    const value = signal(20)
    const { container, unmount } = mountInBrowser(() => CHARTS['a plot']!(value) as never)
    await flush()
    await settle()
    const c = canvasOf(container)
    wheel(c, -20)
    await settle()
    const from = height(c, 100)
    value.set(120)
    await frame()
    await frame()
    await frame()
    const soon = height(c, 100)
    await settle()
    expect(soon).toBeLessThan((from + height(c, 100)) / 2)
    unmount()
  })
})
