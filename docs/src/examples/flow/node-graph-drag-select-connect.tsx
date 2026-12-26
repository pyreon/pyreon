import { useFlow, Flow, Background, MiniMap, Controls } from '@pyreon/flow'
import type { Signal } from '@pyreon/reactivity'

/**
 * Drag a node to move it, and click it to select it. Drag from its edge to another node to
 * connect them. `useFlow` keeps the graph, and `<Flow>` draws it.
 */
export default function NodeGraphDragSelectConnect(_props: {
  shared?: Signal<unknown>
}) {
  const flow = useFlow({
    fitView: true,
    nodes: [
      { id: 'a', type: 'input', position: { x: 20, y: 30 }, data: { label: 'Start' } },
      { id: 'b', position: { x: 200, y: 110 }, data: { label: 'Process' } },
      { id: 'c', type: 'output', position: { x: 380, y: 30 }, data: { label: 'End' } },
    ],
    edges: [
      { id: 'a-b', source: 'a', target: 'b' },
      { id: 'b-c', source: 'b', target: 'c' },
    ],
  })

  return (
    <div style="height: 280px; border: 1px solid var(--border); border-radius: 8px; overflow: hidden;">
      <Flow instance={flow}>
        <Background variant="dots" gap={20} size={1} />
        <MiniMap width={140} height={90} />
        <Controls position="bottom-left" />
      </Flow>
    </div>
  )
}
