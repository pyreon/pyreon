/**
 * Every prop of the components of a flow follows a value that changes after mount: the page then looks like a page
 * mounted with the new value, written as JSX (through the real compiler) and with `h()` (`@pyreon/test-utils/follows`).
 */
import { h } from '@pyreon/core'
import type { ComponentFn } from '@pyreon/core'
import { follows, type Samples, summary } from '@pyreon/test-utils/follows'
import { expect, it } from 'vitest'
import { BaseEdge, type BaseEdgeProps, EdgeText, type EdgeTextProps } from '../components/edge-base'
import { Background } from '../components/background'
import { Controls } from '../components/controls'
import { Flow, type FlowComponentProps } from '../components/flow-component'
import { Handle } from '../components/handle'
import { MiniMap } from '../components/minimap'
import { NodeResizer, type NodeResizerProps } from '../components/node-resizer'
import { NodeToolbar, type NodeToolbarProps } from '../components/node-toolbar'
import { Panel } from '../components/panel'
import { createFlow } from '../flow'
import { type BackgroundProps, type ControlsProps, type HandleProps, type MiniMapProps, type PanelProps, Position } from '../types'

const flowOf = () =>
  createFlow({
    nodes: [
      { id: 'a', position: { x: 0, y: 0 }, data: { label: 'A' } },
      { id: 'b', position: { x: 200, y: 100 }, data: { label: 'B' } },
    ],
    edges: [{ id: 'ab', source: 'a', target: 'b' }],
  })

/** The part inside a flow of two nodes. */
const inFlow =
  (part: unknown, more: () => Record<string, unknown> = () => ({})): ComponentFn =>
  (props) =>
    h(Flow, { instance: flowOf() }, h(part as ComponentFn, Object.defineProperties(more(), Object.getOwnPropertyDescriptors(props))))

const sweep = async <P>(component: unknown, samples: Samples<P>, props: Record<string, unknown> = {}): Promise<string[]> =>
  summary(await follows<P>(component, samples, { props }))

const html = { class: ['one', 'two'], style: ['color: red', 'color: blue'], children: ['one', 'two'] } as const
const { class: names, style: styles, children } = html
const corner = ['top-left', 'bottom-right'] as const

it('<Flow>', async () => {
  const flow: Samples<FlowComponentProps> = {
    ...html,
    instance: 'the flow that it shows, provided once',
    nodeTypes: 'read when a node is made',
    edgeTypes: 'read when an edge is made',
    connectionLine: 'called while a connection is drawn',
    ariaLabel: ['one', 'two'],
    colorMode: ['light', 'dark'],
  }
  const own: ComponentFn = (props) => h(Flow, Object.defineProperties({ instance: flowOf() }, Object.getOwnPropertyDescriptors(props)) as never)
  expect(await sweep(own, flow)).toEqual([])
})

it('<Background>, <Controls>, <MiniMap> and <Panel>', async () => {
  const background: Samples<BackgroundProps> = { variant: ['dots', 'lines'], gap: [10, 20], size: [1, 3], color: ['red', 'blue'] }
  expect(await sweep(inFlow(Background), background)).toEqual([])
  const once = 'read once, see the note in Controls'
  const controls: Samples<ControlsProps> = {
    children,
    instance: 'the flow that it controls',
    showZoomIn: once,
    showZoomOut: once,
    showFitView: once,
    showLock: once,
    position: once,
  }
  expect(await sweep(inFlow(Controls), controls)).toEqual([])
  const map: Samples<MiniMapProps> = {
    class: names,
    style: styles,
    nodeColor: ['red', 'blue'],
    maskColor: ['red', 'blue'],
    width: [100, 200],
    height: [100, 200],
    pannable: 'asked for at the start of a drag',
    zoomable: 'asked for at a turn of the wheel',
  }
  expect(await sweep(inFlow(MiniMap), map)).toEqual([])
  expect(await sweep<PanelProps>(inFlow(Panel), { ...html, position: corner })).toEqual([])
})

it('<Handle>, <NodeResizer> and <NodeToolbar>', async () => {
  const handle: Samples<HandleProps> = {
    class: names,
    style: styles,
    type: { values: ['source', 'target'], optional: false },
    position: { values: [Position.Left, Position.Top], optional: false },
    id: ['one', 'two'],
    offset: [10, 20],
  }
  expect(await sweep(inFlow(Handle), handle, { type: 'source', position: Position.Left })).toEqual([])
  const resizer: Samples<NodeResizerProps> = {
    nodeId: 'read when a handle is dragged',
    instance: 'read when a handle is dragged',
    minWidth: 'read while a handle is dragged',
    minHeight: 'read while a handle is dragged',
    handleSize: [8, 12],
    showEdgeHandles: [true, false],
  }
  expect(await sweep(inFlow(NodeResizer, () => ({ nodeId: 'a', instance: flowOf() })), resizer)).toEqual([])
  const toolbar: Samples<NodeToolbarProps> = {
    ...html,
    position: ['top', 'left'],
    offset: [8, 16],
    showOnSelect: [true, false],
    selected: { values: [true, false], with: { showOnSelect: true } },
    nodeId: { values: ['a', 'b'], optional: false },
    align: ['start', 'end'],
  }
  expect(await sweep(inFlow(NodeToolbar), toolbar, { nodeId: 'a', showOnSelect: false })).toEqual([])
  const { nodeId: _, align: __, ...near } = toolbar
  expect(summary(await follows<NodeToolbarProps>(NodeToolbar, near, { props: { showOnSelect: false } }))).toEqual([])
})

it('<BaseEdge> and <EdgeText>', async () => {
  const label = { label: 'one', labelX: 1, labelY: 1 }
  const edge: Samples<BaseEdgeProps> = {
    class: names,
    style: styles,
    path: { values: ['M0 0', 'M1 1'], optional: false },
    markerStart: ['one', 'two'],
    markerEnd: ['one', 'two'],
    label: { values: ['one', 'two'], with: label },
    labelX: { values: [1, 2], with: label },
    labelY: { values: [1, 2], with: label },
    labelStyle: { values: styles, with: label },
  }
  expect(await sweep(BaseEdge, edge, { path: 'M0 0' })).toEqual([])
  const text: Samples<EdgeTextProps> = {
    x: { values: [1, 2], optional: false },
    y: { values: [1, 2], optional: false },
    label: { values: ['one', 'two'], optional: false },
    style: styles,
  }
  expect(await sweep(EdgeText, text, { x: 1, y: 1, label: 'one' })).toEqual([])
})
