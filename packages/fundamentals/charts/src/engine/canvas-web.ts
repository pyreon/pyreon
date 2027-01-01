// Web backend — executes a DrawCmd[] against a 2D canvas context.
//
// This is the whole platform-specific half on web: ~100 lines with no chart
// knowledge in it. The iOS and Android backends are the same shape against
// SwiftUI `Canvas` and Compose `Canvas`, which is the point of emitting a flat
// command list rather than drawing directly.

import { effect, signal } from '@pyreon/reactivity'
import { _held } from '@pyreon/reactivity/internal'
import { cornerRadii, hasCorners } from './corners'
import { patternImageCells, patternMarks } from './pattern'
import type { ChartGradient, ChartPattern, DrawCmd, MeasureText, Pt, Rect } from './types'

/**
 * Text measurement backed by the canvas itself, for `computeLayout`.
 *
 * The context's font is set and restored around the measurement: layout runs
 * before drawing, and leaving a different font behind would silently change
 * how every later label renders.
 *
 * Returns a FRESH measurer with an empty memo. A host that draws repeatedly
 * wants {@link sharedCanvasMeasure} instead, whose memo survives frames.
 */
export function canvasMeasure(ctx: CanvasRenderingContext2D, fontFamily: string): MeasureText {
  return measureWith(ctx, fontFamily, true)
}

function measureWith(ctx: CanvasRenderingContext2D, fontFamily: string, putsFontBack: boolean): MeasureText {
  // Memoized per measurer: a frame measures every tick label, every legend
  // entry and every preset button, and a hover re-measures the same strings.
  // `measureText` is a real layout call in Chromium; the cache turns the
  // repeats into a Map lookup. Bounded, and the bound is per FONT — a new
  // family or a new context gets a new measurer and a new cache.
  const cache = new Map<string, number>()
  return (text, fontSize) => {
    const key = fontSize + '|' + text
    const hit = cache.get(key)
    if (hit !== undefined) return hit
    const prev = putsFontBack ? ctx.font : ''
    ctx.font = `${fontSize}px ${fontFamily}`
    const w = ctx.measureText(text).width
    if (putsFontBack) ctx.font = prev
    if (cache.size >= 4096) cache.clear()
    cache.set(key, w)

    return w
  }
}

/**
 * Measurers that outlive a frame, one per (context, font family).
 *
 * The chart hosts used to call {@link canvasMeasure} inside every draw, so the
 * memo it carries — written for exactly the "hover re-measures the same
 * strings" case — was thrown away before a second frame could hit it: every
 * update, tween frame and hover frame measured every tick label, legend entry
 * and preset button cold. The font stays in the context: putting it back costs
 * as much as the measurement, and `paint` gives every text its own.
 *
 * Keyed WEAKLY on the context, so a measurer (and its ≤4,096-entry memo) is
 * released with its canvas — no registry to clean up, nothing retained past
 * the chart. A width depends only on the string, the size and the family: not
 * on the transform, the DPR or anything `prepareCanvas` resets, so reusing it
 * across frames, resizes and theme changes returns the same numbers a fresh
 * measurer would. (The family is a constant system-font stack; were it ever a
 * web font, a memo filled before the font loaded would hold fallback widths —
 * clear it on `document.fonts` `loadingdone` then.)
 */
const sharedMeasurers = new WeakMap<CanvasRenderingContext2D, Map<string, MeasureText>>()

export function sharedCanvasMeasure(ctx: CanvasRenderingContext2D, fontFamily: string): MeasureText {
  let byFamily = sharedMeasurers.get(ctx)
  if (byFamily === undefined) {
    byFamily = new Map()
    sharedMeasurers.set(ctx, byFamily)
  }
  let m = byFamily.get(fontFamily)
  if (m === undefined) {
    m = measureWith(ctx, fontFamily, false)
    byFamily.set(fontFamily, m)
  }

  return m
}

/**
 * Trace a rounded rect.
 *
 * Arcs rather than `ctx.roundRect`: the radii are already clamped by the
 * engine, the arc form works on every 2D context (including the ones a test
 * environment provides), and it is the same four arcs the SVG path and both
 * native canvases draw — which is what keeps the four backends visually
 * identical rather than approximately so.
 */
function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number[],
): void {
  const tl = r[0]!
  const tr = r[1]!
  const br = r[2]!
  const bl = r[3]!
  ctx.beginPath()
  ctx.moveTo(x + tl, y)
  ctx.lineTo(x + w - tr, y)
  if (tr > 0) ctx.arc(x + w - tr, y + tr, tr, -Math.PI / 2, 0)
  ctx.lineTo(x + w, y + h - br)
  if (br > 0) ctx.arc(x + w - br, y + h - br, br, 0, Math.PI / 2)
  ctx.lineTo(x + bl, y + h)
  if (bl > 0) ctx.arc(x + bl, y + h - bl, bl, Math.PI / 2, Math.PI)
  ctx.lineTo(x, y + tl)
  if (tl > 0) ctx.arc(x + tl, y + tl, tl, Math.PI, Math.PI * 1.5)
  ctx.closePath()
}

/** A radial gradient's radius — the distance from its centre to the point on its outer circle. */
function gradientRadius(grad: ChartGradient): number {
  return Math.hypot(grad.to.x - grad.from.x, grad.to.y - grad.from.y)
}

/** A canvas gradient from the engine's stops — or the solid fill when it has none. */
function fillStyleFor(
  ctx: CanvasRenderingContext2D,
  fill: string,
  grad: ChartGradient | undefined,
): string | CanvasGradient {
  if (grad === undefined || grad.stops.length === 0) return fill
  const g = grad.radial
    ? ctx.createRadialGradient(grad.from.x, grad.from.y, 0, grad.from.x, grad.from.y, gradientRadius(grad))
    : ctx.createLinearGradient(grad.from.x, grad.from.y, grad.to.x, grad.to.y)
  for (const st of grad.stops) g.addColorStop(Math.min(1, Math.max(0, st.offset)), st.color)

  return g
}

function tracePolyline(ctx: CanvasRenderingContext2D, points: Pt[]): void {
  ctx.beginPath()
  ctx.moveTo(points[0]!.x, points[0]!.y)
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i]!.x, points[i]!.y)
}

/**
 * Bounded: a chart names a handful of textures; an unbounded map would grow
 * with every URL ever drawn. Emptied by `resetScope()`: one may be the user's.
 */
const IMAGE_CACHE_LIMIT = 64
const imageCache = /* @__PURE__ */ _held(new Map<string, HTMLImageElement>())
/** Bumped when a pattern image finishes loading: `drawWithCanvas` draws again, so the first frame, painted without the image, does not stay. */
const imageVersion = signal(0)

/**
 * Runs `draw` when the canvas is there, and again whenever something that `draw` read has changed.
 *
 * The first drawing runs inside the effect: a drawing outside of it (from the canvas ref) would leave the effect without
 * the values it read, and the chart would ignore a change of its height or title until something else drew it again.
 *
 * Returns the switch for the canvas ref: `true` when the canvas is there, `false` when it is gone.
 */
export function drawWithCanvas(draw: () => void): (there: boolean) => void {
  const ready = signal(false)
  effect(() => {
    if (!ready()) return
    imageVersion()
    draw()
  })

  return (there) => ready.set(there)
}

function chartImage(src: string): HTMLImageElement | null {
  let img = imageCache.get(src)
  if (img === undefined) {
    if (typeof Image !== 'function') return null
    img = new Image()
    img.onload = () => imageVersion.set(imageVersion.peek() + 1)
    img.src = src
    imageCache.set(src, img)
    if (imageCache.size > IMAGE_CACHE_LIMIT) {
      const oldest = imageCache.keys().next().value
      if (oldest !== undefined) imageCache.delete(oldest)
    }
  }

  return img.complete && img.naturalWidth > 0 ? img : null
}

function paintPattern(ctx: CanvasRenderingContext2D, pattern: ChartPattern | undefined, bounds: Rect): void {
  if (pattern === undefined) return
  ctx.save()
  ctx.clip()
  if (pattern.kind === 'image' && pattern.image !== undefined) {
    const img = chartImage(pattern.image)
    if (img !== null) {
      for (const cell of patternImageCells(pattern, bounds, img.naturalWidth, img.naturalHeight)) {
        ctx.drawImage(img, cell.x, cell.y, cell.w, cell.h)
      }
    }
  }
  for (const m of patternMarks(pattern, bounds)) {
    if (m.kind === 'line') {
      ctx.strokeStyle = m.stroke
      ctx.lineWidth = m.width
      ctx.beginPath()
      ctx.moveTo(m.from.x, m.from.y)
      ctx.lineTo(m.to.x, m.to.y)
      ctx.stroke()
    } else if (m.kind === 'circle') {
      ctx.fillStyle = m.fill
      ctx.beginPath()
      ctx.arc(m.center.x, m.center.y, m.radius, 0, Math.PI * 2)
      ctx.fill()
    } else if (m.kind === 'polygon') {
      ctx.fillStyle = m.fill
      ctx.beginPath()
      tracePolyline(ctx, m.points)
      ctx.closePath()
      ctx.fill()
    }
  }
  ctx.restore()
}

/**
 * Paint a command list.
 *
 * Clears first, so a redraw on a data change replaces the previous frame rather
 * than compositing over it. `save`/`restore` bracket the whole pass so the
 * caller's context settings survive — a chart is usually one element on a
 * canvas the host also draws to.
 */
export function paint(
  ctx: CanvasRenderingContext2D,
  cmds: DrawCmd[],
  width: number,
  height: number,
  fontFamily: string,
): void {
  ctx.save()
  ctx.clearRect(0, 0, width, height)
  // Open clips: an `unclip` with none open is ignored, so it can never pop the frame's own save.
  let clips = 0
  for (const c of cmds) {
    if (c.kind === 'clip') {
      ctx.save()
      ctx.beginPath()
      ctx.rect(c.rect.x, c.rect.y, c.rect.w, c.rect.h)
      ctx.clip()
      clips++
    } else if (c.kind === 'unclip') {
      if (clips > 0) {
        ctx.restore()
        clips--
      }
    } else if (c.kind === 'rect') {
      ctx.fillStyle = fillStyleFor(ctx, c.fill, c.grad)
      const radii = cornerRadii(c.rect, c.corners)
      if (hasCorners(radii)) {
        traceRoundedRect(ctx, c.rect.x, c.rect.y, c.rect.w, c.rect.h, radii)
        ctx.fill()
      } else {
        ctx.fillRect(c.rect.x, c.rect.y, c.rect.w, c.rect.h)
      }
      if (c.pattern !== undefined) {
        if (hasCorners(radii)) traceRoundedRect(ctx, c.rect.x, c.rect.y, c.rect.w, c.rect.h, radii)
        else {
          ctx.beginPath()
          ctx.rect(c.rect.x, c.rect.y, c.rect.w, c.rect.h)
        }
        paintPattern(ctx, c.pattern, c.rect)
      }
    } else if (c.kind === 'line') {
      ctx.strokeStyle = c.stroke
      ctx.lineWidth = c.width
      // Set AND reset per command: a dash left on the context would turn every
      // later solid stroke in the same frame into a dashed one.
      ctx.setLineDash(c.dash ?? [])
      ctx.beginPath()
      ctx.moveTo(c.from.x, c.from.y)
      ctx.lineTo(c.to.x, c.to.y)
      ctx.stroke()
      ctx.setLineDash([])
    } else if (c.kind === 'polyline') {
      if (c.points.length > 1) {
        ctx.strokeStyle = c.stroke
        ctx.lineWidth = c.width
        ctx.setLineDash(c.dash ?? [])
        // Round joins/caps: a polyline through steep data otherwise grows
        // visible spikes at the vertices from mitred corners.
        ctx.lineJoin = 'round'
        ctx.lineCap = 'round'
        tracePolyline(ctx, c.points)
        ctx.stroke()
        ctx.setLineDash([])
      }
    } else if (c.kind === 'polygon') {
      if (c.points.length > 2) {
        ctx.fillStyle = fillStyleFor(ctx, c.fill, c.grad)
        tracePolyline(ctx, c.points)
        ctx.closePath()
        ctx.fill()
        if (c.pattern !== undefined) {
          tracePolyline(ctx, c.points)
          ctx.closePath()
          const xs = c.points.map((p) => p.x)
          const ys = c.points.map((p) => p.y)
          const x = Math.min(...xs)
          const y = Math.min(...ys)
          paintPattern(ctx, c.pattern, { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y })
        }
      }
    } else if (c.kind === 'circle') {
      ctx.fillStyle = c.fill
      ctx.beginPath()
      ctx.arc(c.center.x, c.center.y, c.radius, 0, Math.PI * 2)
      ctx.fill()
    } else {
      ctx.fillStyle = c.fill
      ctx.font = `${c.weight === 'bold' ? 'bold ' : ''}${c.size}px ${fontFamily}`
      ctx.textAlign = c.align === 'middle' ? 'center' : c.align
      ctx.textBaseline =
        c.baseline === 'middle' ? 'middle' : c.baseline === 'top' ? 'top' : 'alphabetic'
      const rot = c.rotate ?? 0
      // A halo is stroked under the fill, as zrender paints a textBorder.
      const paintText = (x: number, y: number): void => {
        if (c.stroke !== undefined && c.stroke !== '') {
          ctx.strokeStyle = c.stroke
          ctx.lineWidth = c.strokeWidth ?? 2
          ctx.lineJoin = 'miter'
          ctx.miterLimit = 2
          ctx.strokeText(c.text, x, y)
        }
        ctx.fillText(c.text, x, y)
      }
      if (rot !== 0) {
        // Rotate about the anchor: the text's own align/baseline then apply
        // in the rotated frame, which is what a slanted axis label wants.
        ctx.save()
        ctx.translate(c.at.x, c.at.y)
        ctx.rotate((rot * Math.PI) / 180)
        paintText(0, 0)
        ctx.restore()
      } else {
        paintText(c.at.x, c.at.y)
      }
    }
  }
  // A list that left a clip open does not leak it into the next frame.
  while (clips > 0) {
    ctx.restore()
    clips--
  }
  ctx.restore()
}

/**
 * The `<canvas>` size as vnode props, for the server-rendered element.
 *
 * `prepareCanvas` sizes the element on the client only, so an SSR canvas
 * carried no size at all and laid out at the HTML default (300x150) until the
 * first paint resized it — a guaranteed layout shift on hydrate. The style
 * fixes the CSS box; the attributes give the same box to a no-CSS reader.
 * Width is omitted when it is measured from the container (auto width): a
 * wrong guess would be a shift of its own.
 */
export function canvasSizeAttrs(
  width: number | undefined,
  height: number,
  ownsTouches: boolean,
): { style: string; width?: number; height: number } {
  const size = width === undefined ? `height:${height}px` : `width:${width}px;height:${height}px`
  return {
    // A zoomable/brushable/navigable chart owns its touches; a static one
    // leaves the page free to scroll over it.
    style: ownsTouches ? `${size};touch-action:none` : size,
    ...(width === undefined ? {} : { width }),
    height,
  }
}

/**
 * Size a canvas for the device pixel ratio and return its context.
 *
 * Without the DPR scale a chart is visibly soft on every retina display — the
 * backing store is half the resolution of the CSS box. The transform is set
 * rather than multiplied so repeated resizes cannot compound it.
 */
export function prepareCanvas(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  background: string = '',
): CanvasRenderingContext2D | null {
  // The theme's ground, or transparent — set on the element so it survives every repaint.
  if (canvas.style.background !== background) canvas.style.background = background
  const dpr = typeof globalThis.devicePixelRatio === 'number' ? globalThis.devicePixelRatio : 1
  const bw = Math.max(1, Math.round(width * dpr))
  const bh = Math.max(1, Math.round(height * dpr))
  // Assigning `width`/`height` REALLOCATES the backing store even when the
  // value is unchanged — and this runs on every repaint (each hover move).
  // Only reallocate when the size actually changed; otherwise `reset()` gives
  // the same blank canvas + default context state (clip, dash, alpha, …) the
  // paint relies on, without the allocation. Where `reset()` is missing the
  // old assignment is the fallback.
  const ctx = canvas.getContext('2d') as (CanvasRenderingContext2D & { reset?: () => void }) | null
  const resized = canvas.width !== bw || canvas.height !== bh
  if (resized || ctx === null || typeof ctx.reset !== 'function') {
    canvas.width = bw
    canvas.height = bh
  } else {
    ctx.reset()
  }
  const cssW = `${width}px`
  const cssH = `${height}px`
  if (canvas.style.width !== cssW) canvas.style.width = cssW
  if (canvas.style.height !== cssH) canvas.style.height = cssH
  if (ctx === null) return null
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

  return ctx
}

let following = false

/**
 * Tells every chart that what changes in this event follows a finger, the mouse
 * or the wheel. Each drawing of it is one frame of a movement already, so it is
 * shown at once, also in a chart that shares the window of the one that is moved.
 * A step that is no movement (a preset, an entry of the legend) does not call this.
 */
export function followPointer(): void {
  following = true
  queueMicrotask(() => {
    following = false
  })
}

/** Whether the drawing made just now follows the pointer, see {@link followPointer}. */
export const isFollowing = (): boolean => following

/** The time of a transition from one drawing to the next. */
export interface TweenClock {
  /** A transition starts. `isRunning`: it takes over from one that is not at its end. */
  start: (isRunning: boolean) => void
  /** How far the transition is at `now`, 0 to 1. */
  at: (now: number, duration: number, delay?: number) => number
}

/**
 * A transition counts from its first frame. One that takes over from a running
 * transition goes on from the last frame of that one: otherwise each is at 0 in
 * a first frame of its own, and a chart whose data changes in every frame
 * stands still until the changes stop.
 */
export function tweenClock(): TweenClock {
  let begin = -1.0
  let last = -1.0

  return {
    start: (isRunning) => {
      begin = isRunning ? Math.max(begin, last) : -1.0
      if (!isRunning) last = -1.0
    },
    at: (now, duration, delay = 0.0) => {
      if (begin < 0.0) begin = now + delay
      last = now

      return now < begin ? 0.0 : Math.min(1.0, (now - begin) / duration)
    },
  }
}
