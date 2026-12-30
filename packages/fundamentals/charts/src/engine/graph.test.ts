import { describe, expect, it } from 'vitest'
import { layoutGraph, renderGraph } from './graph'
import { hitGraph } from './graph-hit'
import { graphToSvg } from './family-svg'
import { approxTextWidth } from './treemap'

const box = { x: 0, y: 0, w: 400, h: 300 }
const nodes = [{ id: 'a', value: 10 }, { id: 'b', value: 5 }, { id: 'c' }, { id: 'd' }, { id: 'e' }, { id: 'f' }]

const links = [
  { source: 'a', target: 'b', value: 2 },
  { source: 'a', target: 'c' },
  { source: 'b', target: 'c' },
  { source: 'd', target: 'e' },
]

const dist = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.hypot(p.x - q.x, p.y - q.y)

describe('graph layout', () => {
  it('force: deterministic, inside the box, no two symbols overlap, linked closer than unlinked', () => {
    const a = layoutGraph(nodes, links, box)
    const b = layoutGraph(nodes, links, box)
    expect(a.nodes.map((n) => n.at)).toEqual(b.nodes.map((n) => n.at))
    for (const n of a.nodes) {
      expect(n.at.x).toBeGreaterThanOrEqual(n.radius - 1e-9)
      expect(n.at.x).toBeLessThanOrEqual(400 - n.radius + 1e-9)
      expect(n.at.y).toBeGreaterThanOrEqual(n.radius - 1e-9)
      expect(n.at.y).toBeLessThanOrEqual(300 - n.radius + 1e-9)
    }
    for (let i = 0; i < a.nodes.length; i++)
      for (let j = i + 1; j < a.nodes.length; j++)
        expect(dist(a.nodes[i]!.at, a.nodes[j]!.at)).toBeGreaterThan(a.nodes[i]!.radius + a.nodes[j]!.radius)
    const by = (id: string) => a.nodes.find((n) => n.id === id)!
    expect(dist(by('a').at, by('b').at)).toBeLessThan(dist(by('a').at, by('f').at))
    expect(a.dropped).toEqual([])
  })
  it.each([[1100, 540], [360, 240], [600, 600]])('force: a graph spreads over a box of %i x %i and keeps off its edge', (w, h) => {
    const tree = (count: number) => Array.from({ length: count - 1 }, (_, i) => ({ source: `n${Math.floor(i / 3)}`, target: `n${i + 1}` }))
    const ring = Array.from({ length: 12 }, (_, i) => ({ source: `n${i}`, target: `n${(i + 1) % 12}` }))
    for (const [count, edges] of [[12, ring], [40, tree(40)], [100, tree(100)], [10, []]] as const) {
      const l = layoutGraph(Array.from({ length: count }, (_, i) => ({ id: `n${i}` })), edges, { x: 0, y: 0, w, h })
      const xs = l.nodes.map((n) => n.at.x)
      const ys = l.nodes.map((n) => n.at.y)
      const share = ((Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys))) / (w * h)
      expect(share, `${count} nodes`).toBeGreaterThan(0.35)
      expect(share, `${count} nodes`).toBeLessThan(0.8)
      const onEdge = l.nodes.filter((n) => Math.min(n.at.x, w - n.at.x, n.at.y, h - n.at.y) < n.radius + 1)
      expect(onEdge, `${count} nodes`).toHaveLength(0)
    }
  })
  it('force: two linked nodes rest where the push of `repulsion` and the pull of `linkDistance` are equal', () => {
    // repulsion / d² = d² / linkDistance, so d⁴ = repulsion * linkDistance.
    const pair = (repulsion: number, linkDistance: number) => {
      const l = layoutGraph([{ id: 'a' }, { id: 'b' }], [{ source: 'a', target: 'b' }], { x: 0, y: 0, w: 900, h: 900 }, { repulsion, linkDistance, gravity: 0 })

      return dist(l.nodes[0]!.at, l.nodes[1]!.at)
    }
    expect(Math.abs(pair(1e6, 100) - 100)).toBeLessThan(2)
    expect(Math.abs(pair(16e6, 100) - 200)).toBeLessThan(2)
  })
  it('a different seed gives a different arrangement', () => {
    const a = layoutGraph(nodes, links, box, { seed: 1 })
    const b = layoutGraph(nodes, links, box, { seed: 2 })
    expect(a.nodes.map((n) => n.at)).not.toEqual(b.nodes.map((n) => n.at))
  })
  it('symbol radius scales with value between 0.6x and 2x of half the base', () => {
    const l = layoutGraph(nodes, links, box, { symbolSize: 20 })
    const by = (id: string) => l.nodes.find((n) => n.id === id)!
    expect(by('a').radius).toBeCloseTo(20, 9)
    expect(by('c').radius).toBeCloseTo(10, 9)
    expect(by('b').radius).toBeGreaterThan(by('c').radius)
    expect(by('b').radius).toBeLessThan(by('a').radius)
  })
  it('circular: evenly spaced on a circle in input order, starting at 12 o clock', () => {
    const l = layoutGraph(nodes, links, box, { layout: 'circular' })
    const c = { x: 200, y: 150 }
    const r = dist(l.nodes[0]!.at, c)
    for (const n of l.nodes) expect(dist(n.at, c)).toBeCloseTo(r, 6)
    expect(l.nodes[0]!.at.x).toBeCloseTo(200, 6)
    expect(l.nodes[0]!.at.y).toBeLessThan(150)
    expect(dist(l.nodes[0]!.at, l.nodes[1]!.at)).toBeCloseTo(dist(l.nodes[1]!.at, l.nodes[2]!.at), 6)
  })
  it('none: data coordinates are scaled into the box with a symbol pad', () => {
    const l = layoutGraph([{ id: 'p', x: 0, y: 0 }, { id: 'q', x: 10, y: 5 }, { id: 'r', x: 5, y: 2.5 }], [], box, { layout: 'none', symbolSize: 10 })
    expect(l.nodes[0]!.at).toEqual({ x: 10, y: 10 })
    expect(l.nodes[1]!.at).toEqual({ x: 390, y: 290 })
    expect(l.nodes[2]!.at).toEqual({ x: 200, y: 150 })
  })
  it('drops links with unknown endpoints by name; categories colour nodes', () => {
    const l = layoutGraph([{ id: 'a', category: 1 }, { id: 'b', category: 1 }, { id: 'c', category: 0 }], [{ source: 'a', target: 'zzz' }], box, { categories: ['x', 'y'] })
    expect(l.links).toEqual([])
    expect(l.dropped).toEqual(['a -> zzz'])
    expect(l.nodes[0]!.color).toBe(l.nodes[1]!.color)
    expect(l.nodes[0]!.color).not.toBe(l.nodes[2]!.color)
  })
  it('renders links (width by value) under symbols, labels opt-in, entrance converges from the centre', () => {
    const l = layoutGraph(nodes, links, box)
    const cmds = renderGraph(l, box)
    const lines = cmds.filter((c) => c.kind === 'line')
    expect(lines).toHaveLength(4)
    const widths = lines.map((c) => (c.kind === 'line' ? c.width : 0))
    expect(Math.max(...widths)).toBeCloseTo(4, 9)
    expect(Math.min(...widths)).toBeCloseTo(1, 9)
    expect(cmds.filter((c) => c.kind === 'circle')).toHaveLength(6)
    expect(cmds.filter((c) => c.kind === 'text')).toHaveLength(0)
    expect(renderGraph(l, box, { showLabels: true }).filter((c) => c.kind === 'text')).toHaveLength(6)
    const start = renderGraph(l, box, { progress: 0 }).filter((c) => c.kind === 'circle')
    for (const c of start) if (c.kind === 'circle') expect(c.center).toEqual({ x: 200, y: 150 })
  })
  it('a name stands right of its node, and left of it where the right side has no room', () => {
    // Every letter is 6 px wide. The box starts at 50, so its own edges count and not those of the picture.
    const place = (x: number, name: string) => {
      const node = { id: 'n', name, index: 0, at: { x, y: 40 }, radius: 5, color: '#000', category: undefined, value: undefined }
      const cmds = renderGraph({ mode: 'none', nodes: [node], links: [], dropped: [] }, { x: 50, y: 0, w: 200, h: 80 }, { showLabels: true }, (text) => text.length * 6)
      const text = cmds.find((c) => c.kind === 'text')
      if (text?.kind !== 'text') throw new Error('no name drawn')

      return `${text.align} ${text.at.x}`
    }
    expect(place(100, 'ten chars.')).toBe('start 108')
    // 60 px of room, exactly the width of the name, and one pixel less.
    expect(place(182, 'ten chars.')).toBe('start 190')
    expect(place(183, 'ten chars.')).toBe('end 175')
    // Too long for both sides: the side with more room.
    expect(place(140, 'a name that is far too long for it')).toBe('start 148')
    expect(place(160, 'a name that is far too long for it')).toBe('end 152')
  })
  it('no name of a spread graph leaves the box when it has room on one side', () => {
    const named = Array.from({ length: 40 }, (_, i) => ({ id: `n${i}`, name: ['Sales', 'Customer retention', 'Quarterly report 2026'][i % 3]! }))
    const tree = Array.from({ length: 39 }, (_, i) => ({ source: `n${Math.floor(i / 3)}`, target: `n${i + 1}` }))
    const small = { x: 0, y: 0, w: 360, h: 240 }
    const names = renderGraph(layoutGraph(named, tree, small), small, { showLabels: true }).filter((c) => c.kind === 'text')
    expect(names).toHaveLength(40)
    for (const c of names) {
      const wide = approxTextWidth(c.text, c.size)
      const from = c.align === 'end' ? c.at.x - wide : c.at.x
      expect(from, c.text).toBeGreaterThanOrEqual(0)
      expect(from + wide, c.text).toBeLessThanOrEqual(360)
    }
  })
  it('graphToSvg places the names by the measure it was given', () => {
    const svg = (wide: number) => graphToSvg({ nodes: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 1, y: 1 }], links: [], width: 300, height: 200, graph: { layout: 'none', showLabels: true }, measure: () => wide })
    expect(svg(2)).not.toContain('text-anchor="end"')
    expect(svg(40).split('text-anchor="end"')).toHaveLength(2)
  })
  it('hit-testing finds the symbol under the point', () => {
    const l = layoutGraph(nodes, links, box)
    const a = l.nodes[0]!
    expect(hitGraph(l, a.at.x + 1, a.at.y - 1)!.id).toBe('a')
    expect(hitGraph(l, -50, -50)).toBeNull()
  })
  it('graphToSvg renders and describes; empty input is fine', () => {
    const svg = graphToSvg({ nodes, links, title: 'Net' })
    expect(svg).toContain('<circle')
    expect(svg).toContain('6 nodes, 4 links')
    expect(svg).not.toContain('NaN')
    expect(graphToSvg({ nodes: [], links: [] })).toContain('<svg')
  })
})

