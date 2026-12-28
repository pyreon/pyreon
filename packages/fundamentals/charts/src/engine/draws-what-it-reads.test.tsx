// A chart follows every value its drawing reads: after a change it shows what a
// chart mounted with the new value shows. The change is the first thing that
// happens to the chart, once with `animate` off and once after the entrance.
import { _rp, h } from '@pyreon/core'
import type { VNode } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { query } from '@pyreon/test-utils'
import { PlotChart } from './Chart'
import { Bar, Chart, Line, Zoom } from './grammar'
import { bars } from './marks'
import { PieChart } from './PieChart'
import type { Pt } from './types'

type Row = { name: string; value: number }
type Props = Record<string, unknown>
interface Case { name: string; props?: Props; prop: string; from: unknown; to: unknown }

const ROWS: Row[] = [{ name: 'a', value: 3 }, { name: 'b', value: 1 }, { name: 'c', value: 2 }]

/** What each canvas was told, frame by frame: every call and every style, without the measuring. */
const framesOf = new WeakMap<HTMLCanvasElement, string[][]>()
let queue = new Map<number, FrameRequestCallback>()
let lastId = 0
let now = 0

function recorder(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const frames: string[][] = []
  framesOf.set(canvas, frames)
  const state: Record<string | symbol, unknown> = {}
  const note = (line: string): void => { frames.at(-1)?.push(line) }

  return new Proxy(state, {
    get: (t, k) => {
      if (k in t) return t[k]
      if (k === 'measureText') return (text: string) => ({ width: text.length * 6 })
      // `prepareCanvas` sets the transform once per frame, before anything is painted.
      if (k === 'setTransform') return () => { frames.push([`${canvas.style.width} x ${canvas.style.height}`]) }

      return (...args: unknown[]) => { note(`${String(k)}(${args.join(' ')})`) }
    },
    set: (t, k, v) => {
      t[k] = v
      if (k !== 'font') note(`${String(k)} = ${String(v)}`)

      return true
    },
  }) as unknown as CanvasRenderingContext2D
}

const contexts = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>()
const realContext = HTMLCanvasElement.prototype.getContext
const realRequest = globalThis.requestAnimationFrame
const realCancel = globalThis.cancelAnimationFrame

beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
    let ctx = contexts.get(this)
    if (ctx === undefined) {
      ctx = recorder(this)
      contexts.set(this, ctx)
    }

    return ctx
  } as unknown as HTMLCanvasElement['getContext']
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback): number => {
    lastId += 1
    queue.set(lastId, cb)

    return lastId
  }
  globalThis.cancelAnimationFrame = (id: number): void => { queue.delete(id) }
})

afterAll(() => {
  HTMLCanvasElement.prototype.getContext = realContext
  globalThis.requestAnimationFrame = realRequest
  globalThis.cancelAnimationFrame = realCancel
})

/** One animation frame, 100 ms later. */
function tick(): void {
  const due = queue
  queue = new Map()
  now += 100
  for (const cb of due.values()) cb(now)
}

/** Runs the animations to their end. */
function settle(): void {
  for (let i = 0; i < 40 && queue.size > 0; i++) tick()
  expect(queue.size).toBe(0)
}

function mounted(node: VNode): { root: HTMLElement; frames: () => string[][]; dispose: () => void } {
  const root = document.createElement('div')
  document.body.append(root)
  const dispose = mount(node, root)

  return {
    root,
    frames: () => framesOf.get(query<HTMLCanvasElement>(root, 'canvas')) ?? [],
    dispose: () => {
      dispose()
      root.remove()
    },
  }
}

const plot = (props: Props, mark: Props = {}): VNode =>
  h(Chart, { data: ROWS, x: 'name', accessibleTable: false, ...props } as never, h(Bar, { y: 'value', label: 'Value', ...mark } as never))

const pie = (props: Props): VNode =>
  h(PieChart, { data: ROWS, value: (d: Row) => d.value, label: (d: Row) => d.name, accessibleTable: false, ...props } as never)

const CHROME: Case[] = [
  { name: 'height', prop: 'height', from: 300, to: 200 },
  { name: 'width', prop: 'width', from: 500, to: 400 },
  { name: 'title', props: { showTitle: true }, prop: 'title', from: 'first', to: 'second' },
  { name: 'subtitle', props: { showTitle: true, title: 'Name' }, prop: 'subtitle', from: 'first', to: 'second' },
  { name: 'showTitle', props: { title: 'Name' }, prop: 'showTitle', from: false, to: true },
  { name: 'legendPosition', props: { showLegend: true }, prop: 'legendPosition', from: 'top', to: 'right' },
]

const PLOT: Case[] = [
  ...CHROME,
  { name: 'yTitle', prop: 'yTitle', from: 'first', to: 'second' },
  { name: 'showGrid', prop: 'showGrid', from: true, to: false },
  { name: 'yDomain', prop: 'yDomain', from: { min: 0, max: 3 }, to: { min: 0, max: 9 } },
  { name: 'horizontal', prop: 'horizontal', from: false, to: true },
]

const MARK: Case[] = [
  { name: 'color', prop: 'color', from: '#111111', to: '#222222' },
  { name: 'showValues', prop: 'showValues', from: false, to: true },
]

const flat = (points: Pt[]): Pt[] => points.map((p) => ({ x: p.x, y: 0 }))
const PIE: Case[] = [...CHROME, { name: 'innerRadius', prop: 'innerRadius', from: 0, to: 0.5 }]

/** Mounts with `from`, changes to `to`, and compares with a chart mounted with `to`. */
function follows(build: (value: unknown) => VNode, c: Case): void {
  const value = signal(c.from)
  const chart = mounted(build(_rp(() => value())))
  const fresh = mounted(build(c.to))
  settle()
  expect(chart.frames().at(-1)).not.toEqual(fresh.frames().at(-1))
  value.set(c.to)
  settle()
  expect(chart.frames().at(-1)).toEqual(fresh.frames().at(-1))
  chart.dispose()
  fresh.dispose()
}

describe.each([['without an entrance', { animate: false }], ['after the entrance', {}]])('a chart follows what it draws, %s', (_when, entrance) => {
  it.each(PLOT)('Chart: $name', (c) => follows((v) => plot({ ...entrance, ...c.props, [c.prop]: v }), c))
  it.each(MARK)('Chart, an option of its mark: $name', (c) => follows((v) => plot(entrance, { [c.prop]: v }), c))
  it.each(PIE)('PieChart: $name', (c) => follows((v) => pie({ ...entrance, ...c.props, [c.prop]: v }), c))
})

describe('what only the drawing reads', () => {
  it('a signal in the curve of a line', () => {
    const on = signal(false)
    const line = (isFlat: () => boolean): VNode =>
      h(Chart, { data: ROWS, x: 'name', animate: false } as never, h(Line, { y: 'value', curve: (points: Pt[]) => (isFlat() ? flat(points) : points) } as never))
    const chart = mounted(line(() => on()))
    const fresh = mounted(line(() => true))
    on.set(true)
    expect(chart.frames().at(-1)).toEqual(fresh.frames().at(-1))
    chart.dispose()
    fresh.dispose()
  })

  it.each([['Chart', plot], ['PieChart', pie]] as const)('%s: a signal in the number format', (_name, build) => {
    const unit = signal('EUR')
    const format = (read: () => string): Props => ({ animate: false, showValues: true, tooltip: false, format: (v: number) => `${v} ${read()}` })
    const chart = mounted(build(format(() => unit())))
    const fresh = mounted(build(format(() => 'USD')))
    unit.set('USD')
    expect(chart.frames().at(-1)).toEqual(fresh.frames().at(-1))
    chart.dispose()
    fresh.dispose()
  })

  const scaled = (by: () => number): Record<string, VNode> => {
    const y = (d: Row): number => d.value * by()
    const x = (d: Row): string => `${d.name}${by()}`
    const pan = h(Zoom, { navigator: true, brush: () => undefined })

    return {
      'the value of a mark': plot({ animate: false }, { y }),
      'the value of a mark, in the navigator': h(Chart, { data: ROWS, animate: false, accessibleTable: false } as never, h(Bar, { y } as never), pan),
      'the value of a PlotChart': h(PlotChart, { data: ROWS, marks: [bars(y)], animate: false, accessibleTable: false } as never),
      'the name of a row': plot({ animate: false, x }),
    }
  }
  it.each(Object.keys(scaled(() => 1)))('a signal in %s, in the drawing and in the description', (name) => {
    const by = signal(1)
    const chart = mounted(scaled(() => by())[name]!)
    const fresh = mounted(scaled(() => 7)[name]!)
    settle()
    by.set(7)
    settle()
    expect(chart.frames().at(-1)).toEqual(fresh.frames().at(-1))
    const said = (root: HTMLElement): string | null => query(root, 'canvas').getAttribute('aria-label')
    expect(said(chart.root)).toBe(said(fresh.root))
    chart.dispose()
    fresh.dispose()
  })

  it('a pattern image is there as soon as it has loaded', () => {
    const RealImage = globalThis.Image
    const images: { onload: (() => void) | null; complete: boolean; naturalWidth: number }[] = []
    globalThis.Image = class {
      onload: (() => void) | null = null
      complete = false
      naturalWidth = 0
      naturalHeight = 0
      src = ''
      constructor() { images.push(this) }
    } as unknown as typeof Image
    const chart = mounted(plot({ animate: false }, { pattern: { kind: 'image', image: 'chart.png' } }))
    const without = chart.frames().length
    expect(images).toHaveLength(1)
    Object.assign(images[0]!, { complete: true, naturalWidth: 8, naturalHeight: 8 })
    images[0]!.onload!()
    expect(chart.frames()).toHaveLength(without + 1)
    expect(chart.frames().at(-1)!.length).toBeGreaterThan(chart.frames()[0]!.length)
    chart.dispose()
    globalThis.Image = RealImage
  })
})

describe('how often a chart draws', () => {
  it.each([['Chart', plot], ['PieChart', pie]] as const)('%s: once at the start, and once per change', (_name, build) => {
    const title = signal('first')
    const height = signal(300)
    const chart = mounted(build({ animate: false, updateAnimation: false, showTitle: true, title: _rp(() => title()), height: _rp(() => height()) }))
    expect(chart.frames()).toHaveLength(1)
    title.set('second')
    expect(chart.frames()).toHaveLength(2)
    height.set(200)
    expect(chart.frames()).toHaveLength(3)
    settle()
    expect(chart.frames()).toHaveLength(3)
    chart.dispose()
  })

  it('the entrance draws its first frame and one per tick', () => {
    const chart = mounted(plot({}))
    expect(chart.frames()).toHaveLength(1)
    tick()
    expect(chart.frames()).toHaveLength(2)
    settle()
    const done = chart.frames().length
    const finished = mounted(plot({ animate: false }))
    expect(chart.frames().at(-1)).toEqual(finished.frames().at(-1))
    expect(chart.frames()).toHaveLength(done)
    chart.dispose()
    finished.dispose()
  })

  it('a change during the entrance is drawn, and the entrance goes on', () => {
    const title = signal('first')
    const chart = mounted(plot({ showTitle: true, title: _rp(() => title()) }))
    tick()
    tick()
    title.set('second')
    expect(chart.frames()).toHaveLength(4)
    expect(chart.frames().at(-1)!.some((line) => line.includes('second'))).toBe(true)
    expect(queue.size).toBe(1)
    settle()
    const fresh = mounted(plot({ animate: false, showTitle: true, title: 'second' }))
    expect(chart.frames().at(-1)).toEqual(fresh.frames().at(-1))
    chart.dispose()
    fresh.dispose()
  })

  it('a chart that leaves in the middle of its entrance draws no more', () => {
    const title = signal('first')
    const chart = mounted(plot({ showTitle: true, title: _rp(() => title()) }))
    const frames = framesOf.get(query<HTMLCanvasElement>(chart.root, 'canvas'))!
    tick()
    const before = frames.length
    chart.dispose()
    title.set('second')
    settle()
    expect(frames).toHaveLength(before)
  })

  it('onRendered is called once per drawing, and the chart does not follow what the handler reads', () => {
    const title = signal('first')
    const other = signal(0)
    let calls = 0
    const chart = mounted(plot({ animate: false, showTitle: true, title: _rp(() => title()), onRendered: () => { calls += 1; other() } }))
    expect(calls).toBe(1)
    title.set('second')
    expect(calls).toBe(2)
    other.set(1)
    expect(calls).toBe(2)
    expect(chart.frames()).toHaveLength(2)
    chart.dispose()
  })
})

it('a selection made while new data arrived can still be cleared', () => {
  const rows = signal(ROWS)
  const chart = mounted(h(Chart, { data: () => rows(), x: 'name', animate: false, width: 300, height: 200, updateAnimation: false } as never, h(Bar, { y: 'value' } as never), h(Zoom, { brush: () => undefined })))
  const canvas = query<HTMLCanvasElement>(chart.root, 'canvas')
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 300, height: 200, right: 300, bottom: 200, x: 0, y: 0, toJSON: () => ({}) })
  const at = (type: string, clientX: number): void => { canvas.dispatchEvent(new PointerEvent(type, { clientX, clientY: 90, pointerId: 1, shiftKey: true, bubbles: true })) }
  at('pointerdown', 60)
  at('pointermove', 200)
  rows.set(ROWS.map((r) => ({ ...r, value: r.value + 1 })))
  at('pointerup', 200)
  const selected = chart.frames().at(-1)
  // The click that ends the drag is not a click; the next one clears the selection.
  canvas.dispatchEvent(new MouseEvent('click', { clientX: 200, clientY: 90, bubbles: true }))
  expect(chart.frames().at(-1)).toEqual(selected)
  canvas.dispatchEvent(new MouseEvent('click', { clientX: 200, clientY: 90, bubbles: true }))
  expect(chart.frames().at(-1)).not.toEqual(selected)
  const plain = mounted(h(Chart, { data: rows(), x: 'name', animate: false, width: 300, height: 200 } as never, h(Bar, { y: 'value' } as never)))
  expect(chart.frames().at(-1)).toEqual(plain.frames().at(-1))
  chart.dispose()
  plain.dispose()
})
