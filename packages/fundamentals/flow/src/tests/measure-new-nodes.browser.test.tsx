/**
 * Nodes added to a graph on the page are measured together, after all of them are inserted (#5783): reading the size of
 * one while the next is still to come makes the browser lay out the whole page for each node.
 */
import { h } from '@pyreon/core'
import { batch } from '@pyreon/reactivity'
import { flush, mountInBrowser } from '@pyreon/test-utils/browser'
import { afterEach, expect, it, vi } from 'vitest'
import { Flow } from '../components/flow-component'
import { createFlow } from '../flow'
import type { NodeComponentProps } from '../types'

const Wide = (props: NodeComponentProps) => <div style="width: 220px; height: 90px">{props.id}</div>

const show = async () => {
  const flow = createFlow({ nodes: [{ id: 'first', type: 'wide', position: { x: 0, y: 0 }, data: {} }] })
  const { container } = mountInBrowser(
    <div style="width: 800px; height: 600px">{h(Flow, { instance: flow, nodeTypes: { wide: Wide } })}</div>,
  )
  await flush()
  const count = () => container.querySelectorAll('.pyreon-flow-node').length

  return { flow, count }
}

const add = (flow: Awaited<ReturnType<typeof show>>['flow'], id: string) =>
  flow.addNode({ id, type: 'wide', position: { x: 300, y: 200 }, data: {} })

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

it('no node is measured before all nodes of the update are on the page', async () => {
  const { flow, count } = await show()
  const seen: number[] = []
  const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth')!.get!
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    if (this.classList.contains('pyreon-flow-node')) seen.push(count())
    return width.call(this) as number
  })
  batch(() => {
    for (let i = 0; i < 10; i++) add(flow, `n${i}`)
  })
  expect(seen).toEqual(Array.from({ length: 10 }, () => 11))
})

it('the size is known when addNode() returns, for layout() or fitView() right after it', async () => {
  const { flow } = await show()
  add(flow, 'second')
  expect(flow.getNodeDimensions('second')).toMatchObject({ width: 220, height: 90 })
  add(flow, 'third')
  expect(flow.getNodeDimensions('third')).toMatchObject({ width: 220, height: 90 })
})

it('a node that is added and removed in one update leaves no size behind', async () => {
  const { flow } = await show()
  add(flow, 'second')
  batch(() => {
    add(flow, 'third')
    flow.removeNode('second')
    flow.removeNode('third')
  })
  expect([...flow.measurements.peek().keys()].filter((id) => id !== 'first')).toEqual([])
})
