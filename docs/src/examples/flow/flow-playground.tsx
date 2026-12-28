import { Background, Controls, Flow, MiniMap, useFlow } from '@pyreon/flow'
import type { LayoutAlgorithm, LayoutOptions } from '@pyreon/flow'
import { signal } from '@pyreon/reactivity'
import type { Signal } from '@pyreon/reactivity'

type Layout = { id: string; label: string; algorithm: LayoutAlgorithm; options: LayoutOptions }

const layouts: Layout[] = [
  {
    id: 'layered-right',
    label: 'layered →',
    algorithm: 'layered',
    options: { direction: 'RIGHT', nodeSpacing: 40, layerSpacing: 90 },
  },
  {
    id: 'layered-down',
    label: 'layered ↓',
    algorithm: 'layered',
    options: { direction: 'DOWN', nodeSpacing: 40, layerSpacing: 90 },
  },
  { id: 'tree', label: 'tree', algorithm: 'tree', options: { direction: 'DOWN', nodeSpacing: 40 } },
  { id: 'force', label: 'force', algorithm: 'force', options: { nodeSpacing: 80 } },
]

/**
 * Drag a node, or drag from the edge of one node to another to connect them.
 * The buttons compute a layout for the whole graph and move the nodes to their new places.
 */
export default function FlowPlayground(_props: { shared?: Signal<unknown> }) {
  const flow = useFlow({
    fitView: true,
    nodes: [
      { id: 'source', type: 'input', position: { x: 40, y: 140 }, data: { label: 'Source' } },
      { id: 'validate', position: { x: 240, y: 60 }, data: { label: 'Validate' } },
      { id: 'transform', position: { x: 240, y: 220 }, data: { label: 'Transform' } },
      { id: 'merge', position: { x: 460, y: 140 }, data: { label: 'Merge' } },
      { id: 'store', type: 'output', position: { x: 680, y: 60 }, data: { label: 'Store' } },
      { id: 'notify', type: 'output', position: { x: 680, y: 220 }, data: { label: 'Notify' } },
    ],
    edges: [
      { id: 'e1', source: 'source', target: 'validate' },
      { id: 'e2', source: 'source', target: 'transform' },
      { id: 'e3', source: 'validate', target: 'merge' },
      { id: 'e4', source: 'transform', target: 'merge' },
      { id: 'e5', source: 'merge', target: 'store' },
      { id: 'e6', source: 'merge', target: 'notify' },
    ],
  })
  const current = signal('manual')

  const arrange = (layout: Layout) => {
    current.set(layout.id)
    void flow.layout(layout.algorithm, layout.options)
  }

  return (
    <div class="col">
      <div class="row">
        {layouts.map((layout) => (
          <button data-testid={`flow-layout-${layout.id}`} onClick={() => arrange(layout)}>
            {layout.label}
          </button>
        ))}
        <span class="muted">
          Layout: <span data-testid="flow-layout-current">{current()}</span>
        </span>
      </div>
      <div
        style={{
          height: '340px',
          border: '1px solid var(--border)',
          borderRadius: '8px',
          overflow: 'hidden',
        }}
      >
        <Flow instance={flow}>
          <Background variant="dots" gap={20} size={1} />
          <MiniMap width={150} height={100} />
          <Controls position="bottom-left" />
        </Flow>
      </div>
    </div>
  )
}
