/**
 * `./closest-edge` replaced `@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge`.
 * The original stays a devDependency so this test can use it as an oracle: for
 * random rects, pointer positions (inside, on and outside the rect) and allowed
 * edge lists (any subset, any order, repeats, empty), our `attachClosestEdge` /
 * `extractClosestEdge` must report the same edge as the original's.
 */
import {
  attachClosestEdge as oracleAttach,
  extractClosestEdge as oracleExtract,
} from '@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge'
import { describe, expect, it } from 'vitest'
import { attachClosestEdge, closestEdge, extractClosestEdge } from '../closest-edge'
import type { DropEdge } from '../types'

const EDGES: readonly DropEdge[] = ['top', 'right', 'bottom', 'left']

/** A small deterministic PRNG (mulberry32), so a failure reproduces from its seed. */
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function elementWithRect(x: number, y: number, width: number, height: number): Element {
  const el = document.createElement('div')
  el.getBoundingClientRect = () => new DOMRect(x, y, width, height)
  return el
}

/** The original's Input type carries every pointer field; only clientX/clientY are read. */
function input(clientX: number, clientY: number) {
  return {
    altKey: false,
    button: 0,
    buttons: 0,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    clientX,
    clientY,
    pageX: clientX,
    pageY: clientY,
  }
}

function both(el: Element, clientX: number, clientY: number, allowedEdges: DropEdge[]) {
  const ours = extractClosestEdge(attachClosestEdge({ k: 1 }, { element: el, input: input(clientX, clientY), allowedEdges }))
  const theirs = oracleExtract(oracleAttach({ k: 1 }, { element: el, input: input(clientX, clientY), allowedEdges }))
  return { ours, theirs }
}

describe('closest edge: same answer as the pragmatic-drag-and-drop hitbox', () => {
  it('agrees over 20 000 random rects, pointers and allowed-edge lists', () => {
    const rand = rng(0x5eed)
    const pick = (n: number) => Math.floor(rand() * n)
    for (let i = 0; i < 20_000; i++) {
      // Integer and fractional geometry, zero-size rects included.
      const frac = rand() < 0.5
      const num = (max: number) => (frac ? rand() * max : pick(max))
      const x = num(400) - 100
      const y = num(400) - 100
      const w = rand() < 0.05 ? 0 : num(300)
      const h = rand() < 0.05 ? 0 : num(300)
      // Pointer inside, on an edge, at the centre (ties) or outside the rect.
      const mode = pick(4)
      const px = mode === 1 ? x + (rand() < 0.5 ? 0 : w) : mode === 2 ? x + w / 2 : x - 50 + num(w + 100)
      const py = mode === 1 ? y + (rand() < 0.5 ? 0 : h) : mode === 2 ? y + h / 2 : y - 50 + num(h + 100)
      // Any subset in any order, sometimes with repeats.
      const allowed: DropEdge[] = []
      const len = pick(6)
      for (let j = 0; j < len; j++) allowed.push(EDGES[pick(4)] ?? 'top')

      const { ours, theirs } = both(elementWithRect(x, y, w, h), px, py, allowed)
      if (ours !== theirs) {
        throw new Error(
          `mismatch at case ${i}: rect=(${x},${y},${w},${h}) pointer=(${px},${py}) allowed=${JSON.stringify(allowed)} ours=${ours} theirs=${theirs}`,
        )
      }
    }
  })

  it('agrees on every exact tie: square centre and corners, all edge orders', () => {
    const el = elementWithRect(0, 0, 100, 100)
    const orders: DropEdge[][] = [
      ['top', 'right', 'bottom', 'left'],
      ['left', 'bottom', 'right', 'top'],
      ['bottom', 'top'],
      ['right', 'left'],
    ]
    for (const allowed of orders) {
      for (const [px, py] of [
        [50, 50],
        [0, 0],
        [100, 100],
        [0, 100],
        [100, 0],
      ] as const) {
        const { ours, theirs } = both(el, px, py, allowed)
        expect(ours).toBe(theirs)
      }
    }
  })

  it('returns null with no allowed edges, like the original', () => {
    const { ours, theirs } = both(elementWithRect(0, 0, 10, 10), 5, 5, [])
    expect(ours).toBeNull()
    expect(theirs).toBeNull()
  })
})

describe('closest edge: data handling', () => {
  it('copies the data and leaves the input object unchanged', () => {
    const data = { id: 'a', [Symbol.for('x')]: 1 }
    const out = attachClosestEdge(data, {
      element: elementWithRect(0, 0, 10, 10),
      input: { clientX: 5, clientY: 1 },
      allowedEdges: ['top', 'bottom'],
    })
    expect(out).not.toBe(data)
    expect(out.id).toBe('a')
    expect(out[Symbol.for('x')]).toBe(1)
    expect(Object.getOwnPropertySymbols(data)).toHaveLength(1)
    expect(extractClosestEdge(out)).toBe('top')
  })

  it('reads null from data that carries no edge, or a string key that looks like one', () => {
    expect(extractClosestEdge({})).toBeNull()
    expect(extractClosestEdge({ closestEdge: 'top', edge: 'bottom' })).toBeNull()
  })

  it('does not read an edge the original attached (separate private keys)', () => {
    const theirs = oracleAttach({}, { element: elementWithRect(0, 0, 10, 10), input: input(5, 1), allowedEdges: ['top'] })
    expect(extractClosestEdge(theirs)).toBeNull()
  })

  it('measures each edge on its own axis', () => {
    const rect = new DOMRect(10, 20, 100, 50)
    expect(closestEdge(rect, { clientX: 60, clientY: 22 }, EDGES)).toBe('top')
    expect(closestEdge(rect, { clientX: 108, clientY: 45 }, EDGES)).toBe('right')
    expect(closestEdge(rect, { clientX: 60, clientY: 69 }, EDGES)).toBe('bottom')
    expect(closestEdge(rect, { clientX: 11, clientY: 45 }, EDGES)).toBe('left')
    // Outside the rect the distance is absolute: just above the top is still "top".
    expect(closestEdge(rect, { clientX: 60, clientY: 5 }, EDGES)).toBe('top')
  })
})
