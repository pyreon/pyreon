/**
 * Nodes and edges are followed id by id (by-id.ts): a write reaches the readers of
 * the ids it changed, and costs the same number of evaluations in a graph of any size.
 */
import { h } from '@pyreon/core'
import { batch, effect } from '@pyreon/reactivity'
import { mountReactive } from '@pyreon/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { idSet, listById } from '../by-id'
import { Flow } from '../components/flow-component'
import { MiniMap } from '../components/minimap'
import { createFlow } from '../flow'
import type { FlowNode } from '../types'

const node = (id: string, x = 0, rest: Partial<FlowNode> = {}): FlowNode => ({ id, position: { x, y: 0 }, data: {}, ...rest })

const line = (count: number) =>
  createFlow({
    nodes: Array.from({ length: count }, (_, i) => node(`n${i}`, i * 200)),
    edges: Array.from({ length: count - 1 }, (_, i) => ({ id: `e${i}`, source: `n${i}`, target: `n${i + 1}` })),
  })

/** How often each part of the reactive core works while `run` runs. */
function counted(run: () => void): Record<string, number> {
  const counts: Record<string, number> = {}
  const at = globalThis as { __pyreon_count__?: (name: string) => void }
  at.__pyreon_count__ = (name) => {
    counts[name] = (counts[name] ?? 0) + 1
  }
  try {
    run()
  } finally {
    delete at.__pyreon_count__
  }

  return counts
}

/** Every value `read` had, with the first one. */
function heard<T>(read: () => T): T[] {
  const values: T[] = []
  effect(() => {
    values.push(read())
  })

  return values
}

describe('a write costs what it changed, not what the graph holds', () => {
  let cleanups: (() => void)[] = []
  afterEach(() => {
    for (const cleanup of cleanups) cleanup()
    cleanups = []
  })

  const work = (count: number, write: (flow: ReturnType<typeof line>) => void): Record<string, number> => {
    const flow = line(count)
    cleanups.push(mountReactive(h(Flow, { instance: flow }, h(MiniMap, {}))).cleanup)

    return counted(() => write(flow))
  }

  it.each([
    ['one node moves', (flow: ReturnType<typeof line>) => flow.updateNode('n3', { position: { x: 610, y: 5 } })],
    ['one node is selected', (flow: ReturnType<typeof line>) => flow.selectNode('n3')],
    ['one node is measured', (flow: ReturnType<typeof line>) => flow._setNodeMeasurement('n3', 90, 30)],
    ['one edge changes', (flow: ReturnType<typeof line>) => flow.updateEdge('e3', { label: 'new' })],
  ])('%s', (_, write) => {
    const small = work(10, write)
    expect(small['reactivity.computedRecompute']).toBeGreaterThan(0)
    expect(work(100, write)).toEqual(small)
  })
})

describe('the values of a flow by id', () => {
  it('are up to date in the middle of a batch', () => {
    const flow = line(3)
    const start = heard(() => flow._edgeGeometry('e0')()?.sourceX)[0]!
    batch(() => {
      flow.updateNode('n0', { position: { x: 50, y: 0 } })
      expect(flow._nodeById('n0')()?.position.x).toBe(50)
      expect(flow._edgeGeometry('e0')()?.sourceX).toBe(start + 50)
      flow.selectNode('n0')
      expect(flow.isNodeSelected('n0')).toBe(true)
    })
  })

  it('follow a node that leaves and comes back, and the edge to it', () => {
    const flow = line(2)
    const xs = heard(() => flow._nodeById('n1')()?.position.x)
    const drawn = heard(() => flow._edgeGeometry('e0')() !== null)
    const all = flow.nodes()
    flow.nodes.set([all[0]!])
    // A change of the ids in between: the readers of `n1` are still there.
    flow.addNode(node('other'))
    flow.nodes.set([all[0]!, node('n1', 700)])
    expect(xs).toEqual([200, undefined, 700])
    expect(drawn).toEqual([true, false, true])
  })

  it('see a list that the app changed in place and set as a copy', () => {
    const flow = line(3)
    const xs = heard(() => flow._nodeById('n1')()?.position.x)
    const all = flow.nodes()
    all[1] = node('n1', 5)
    flow.nodes.set([...all])
    expect(xs).toEqual([200, 5])
    expect(flow.getNode('n1')?.position.x).toBe(5)
  })

  it('of measured sizes also follow a map that is set as a whole', () => {
    const flow = line(2)
    const ends = heard(() => flow._edgeGeometry('e0')()?.sourceX)
    flow.measurements.set(new Map([['n0', { width: 400, height: 40 }]]))
    expect(ends).toHaveLength(2)
    expect(ends[1]).not.toBe(ends[0])
  })

  it('make another list of rows for hidden and nested nodes, and none for a node that moves', () => {
    const flow = line(3)
    const rows = heard(() => flow._nodeRows().map((n) => `${n.id}${n.hidden ? ' hidden' : ''}${n.parentId ? ' nested' : ''}`).join())
    flow.updateNode('n1', { position: { x: 1, y: 1 } })
    expect(rows).toHaveLength(1)
    flow.updateNode('n1', { hidden: true })
    flow.updateNode('n2', { parentId: 'n0' })
    flow.nodes.set([...flow.nodes()].reverse())
    flow.addNode(node('n3'))
    flow.removeNode('n0')
    expect(rows.slice(1)).toEqual([
      'n0,n1 hidden,n2',
      'n0,n1 hidden,n2 nested',
      'n2 nested,n1 hidden,n0',
      'n2 nested,n1 hidden,n0,n3',
      flow.nodes().map((n) => `${n.id}${n.hidden ? ' hidden' : ''}${n.parentId ? ' nested' : ''}`).join(),
    ])
  })
})

describe('listById', () => {
  const list = (items: { id: string; n: number }[]) => listById(items, (item) => item.id, () => true, () => {})

  it('takes the last one of two items with the same id, wherever a write puts them', () => {
    const { list: items, of, peek } = list([{ id: 'a', n: 1 }, { id: 'a', n: 2 }])
    const ns = heard(() => of('a')()?.n)
    items.set([{ id: 'a', n: 3 }, items.peek()[1]!])
    expect(peek('a')?.n).toBe(2)
    items.set([items.peek()[1]!])
    items.set([...items.peek(), { id: 'a', n: 4 }])
    items.set([...items.peek(), { id: 'b', n: 5 }, { id: 'b', n: 6 }])
    expect(ns).toEqual([2, 4])
    expect(peek('b')?.n).toBe(6)
  })

  it('keeps nothing for an id that has gone and that nobody follows', () => {
    const { list: items, of } = list([{ id: 'a', n: 1 }])
    const before = of('a')
    items.set([])
    expect(of('a')).not.toBe(before)
  })
})

describe('idSet', () => {
  it('tells the ids that came and the ones that went, and no other', () => {
    const { ids, has } = idSet()
    const [a, b, c] = ['a', 'b', 'c'].map((id) => heard(() => has(id)))
    ids.set(new Set(['a', 'b']))
    ids.set(new Set(['b']))
    expect([a, b, c]).toEqual([[false, true, false], [false, true], [false]])
  })
})
