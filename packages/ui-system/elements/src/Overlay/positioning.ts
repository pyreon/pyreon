/**
 * Pure positioning helpers for the Overlay component. Split out from
 * `useOverlay.tsx` so the SSR-fallback branches (`typeof window === 'undefined'`)
 * can be exercised directly by tests that stub `globalThis.window` — the
 * `useOverlay` hook itself runs these via event handlers registered inside
 * `onMount`, which are unreachable during module-level test imports in
 * happy-dom (where `window` is always defined).
 */

export type OverlayPosition = Partial<{
  top: number | string
  bottom: number | string
  left: number | string
  right: number | string
}>

export type Align = 'bottom' | 'top' | 'left' | 'right'
export type AlignX = 'left' | 'center' | 'right'
export type AlignY = 'bottom' | 'top' | 'center'

export type PositionResult = {
  pos: OverlayPosition
  resolvedAlignX: AlignX
  resolvedAlignY: AlignY
}

const sel = <T,>(cond: boolean, a: T, b: T): T => (cond ? a : b)

const ALIGN_X = { start: 'left', center: 'center', end: 'right' } as const
const ALIGN_Y = { start: 'top', center: 'center', end: 'bottom' } as const

/**
 * Center a layer of `size` on the trigger, which goes `from` … `to`, in a window of `room`. One that runs out on a
 * side is lined up with the trigger on that side. Where that does not fit either, it stands at the edge of the window,
 * and one that is longer than the window shows its start.
 */
const centerIn = (
  from: number,
  to: number,
  size: number,
  room: number,
  offset: number,
): { at: number; aligned: keyof typeof ALIGN_X } => {
  const center = from + (to - from) / 2 - size / 2
  if (center >= 0 && center + size <= room) return { at: center, aligned: 'center' }
  const inWindow = (at: number): number => Math.max(0, Math.min(at, room - size))
  if (center < 0) return { at: inWindow(from + offset), aligned: 'start' }

  return { at: inWindow(to - offset - size), aligned: 'end' }
}

export const calcDropdownVertical = (
  c: DOMRect,
  t: DOMRect,
  align: 'top' | 'bottom',
  alignX: AlignX,
  offsetX: number,
  offsetY: number,
): PositionResult => {
  // SSR-fallback: positioning only runs in the mounted browser context, but
  // the explicit guard documents the SSR-safety contract at the callsite
  // and lets `no-window-in-ssr` prove it locally. Return shape mirrors the
  // "no element" path below (empty `pos`, alignment preserved).
  if (typeof window === 'undefined') return { pos: {}, resolvedAlignX: alignX, resolvedAlignY: align }
  const pos: OverlayPosition = {}

  const topPos = t.top - offsetY - c.height
  const bottomPos = t.bottom + offsetY
  const leftPos = t.left + offsetX
  const rightPos = t.right - offsetX - c.width

  const fitsTop = topPos >= 0
  const fitsBottom = bottomPos + c.height <= window.innerHeight
  const fitsLeft = leftPos + c.width <= window.innerWidth
  const fitsRight = rightPos >= 0

  const useTop = sel(align === 'top', fitsTop, !fitsBottom)
  pos.top = sel(useTop, topPos, bottomPos)
  const resolvedAlignY: AlignY = sel(useTop, 'top', 'bottom')

  let resolvedAlignX: AlignX = alignX
  if (alignX === 'left') {
    pos.left = sel(fitsLeft, leftPos, rightPos)
    resolvedAlignX = sel(fitsLeft, 'left', 'right')
  } else if (alignX === 'right') {
    pos.left = sel(fitsRight, rightPos, leftPos)
    resolvedAlignX = sel(fitsRight, 'right', 'left')
  } else {
    const { at, aligned } = centerIn(t.left, t.right, c.width, window.innerWidth, offsetX)
    pos.left = at
    resolvedAlignX = ALIGN_X[aligned]
  }

  return { pos, resolvedAlignX, resolvedAlignY }
}

export const calcDropdownHorizontal = (
  c: DOMRect,
  t: DOMRect,
  align: 'left' | 'right',
  alignY: AlignY,
  offsetX: number,
  offsetY: number,
): PositionResult => {
  if (typeof window === 'undefined') return { pos: {}, resolvedAlignX: align, resolvedAlignY: alignY }
  const pos: OverlayPosition = {}

  const leftPos = t.left - offsetX - c.width
  const rightPos = t.right + offsetX
  const topPos = t.top + offsetY
  const bottomPos = t.bottom - offsetY - c.height

  const fitsLeft = leftPos >= 0
  const fitsRight = rightPos + c.width <= window.innerWidth
  const fitsTop = topPos + c.height <= window.innerHeight
  const fitsBottom = bottomPos >= 0

  const useLeft = sel(align === 'left', fitsLeft, !fitsRight)
  pos.left = sel(useLeft, leftPos, rightPos)
  const resolvedAlignX: AlignX = sel(useLeft, 'left', 'right')

  let resolvedAlignY: AlignY = alignY
  if (alignY === 'top') {
    pos.top = sel(fitsTop, topPos, bottomPos)
    resolvedAlignY = sel(fitsTop, 'top', 'bottom')
  } else if (alignY === 'bottom') {
    pos.top = sel(fitsBottom, bottomPos, topPos)
    resolvedAlignY = sel(fitsBottom, 'bottom', 'top')
  } else {
    const { at, aligned } = centerIn(t.top, t.bottom, c.height, window.innerHeight, offsetY)
    pos.top = at
    resolvedAlignY = ALIGN_Y[aligned]
  }

  return { pos, resolvedAlignX, resolvedAlignY }
}

export const calcModalPos = (
  c: DOMRect,
  alignX: AlignX,
  alignY: AlignY,
  offsetX: number,
  offsetY: number,
): OverlayPosition => {
  if (typeof window === 'undefined') return {}
  const pos: OverlayPosition = {}

  switch (alignX) {
    case 'right':
      pos.right = offsetX
      break
    case 'left':
      pos.left = offsetX
      break
    case 'center':
      pos.left = window.innerWidth / 2 - c.width / 2
      break
    default:
      pos.right = offsetX
  }

  switch (alignY) {
    case 'top':
      pos.top = offsetY
      break
    case 'center':
      pos.top = window.innerHeight / 2 - c.height / 2
      break
    case 'bottom':
      pos.bottom = offsetY
      break
    default:
      pos.top = offsetY
  }

  return pos
}

export const adjustForAncestor = (
  pos: OverlayPosition,
  ancestor: { top: number; left: number },
): OverlayPosition => {
  if (ancestor.top === 0 && ancestor.left === 0) return pos

  const result = { ...pos }
  if (typeof result.top === 'number') result.top -= ancestor.top
  if (typeof result.bottom === 'number') result.bottom += ancestor.top
  if (typeof result.left === 'number') result.left -= ancestor.left
  if (typeof result.right === 'number') result.right += ancestor.left

  return result
}
