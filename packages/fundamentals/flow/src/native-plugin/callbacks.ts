import { bindingOf, type ComponentIR, type ExprIR, namingAll, type ParseRefinement } from '@pyreon/native-compiler/plugin-api'
import { FLOW_PLUGIN_NAME } from './names'

/** The names of the flows that a component has (`const flow = createFlow(…)`). */
const flowsOf = (c: ComponentIR): ReadonlySet<string> => new Set(c.decls.flatMap((d) => (d.kind === 'ext' && d.plugin === FLOW_PLUGIN_NAME ? [d.name] : [])))

/** Whether an element is the package's `MiniMap`. Nothing declares it in a file without the import. */
function isMiniMap(e: Extract<ExprIR, { kind: 'jsx-element' }>): boolean {
  if (e.tag !== 'MiniMap') return false
  const binding = bindingOf(e)

  return binding?.kind === 'package' ? binding.module === FLOW_PLUGIN_NAME : binding?.kind !== 'app' && binding?.kind !== 'local'
}

/** What gives a list of the flow's own nodes or edges: `flow.nodes()`, `flow.getIncomers(id)`. */
const LISTS: ReadonlySet<string> = new Set([
  'nodes',
  'edges',
  'getNodes',
  'getEdges',
  'getConnectedEdges',
  'getIncomers',
  'getOutgoers',
  'getChildNodes',
  'getOverlappingNodes',
  'getIntersectingNodes',
  'findNodes',
  'searchNodes',
])

/** What gives a list of the same elements that it is called on. After a `map` they are others. */
const SAME_ELEMENTS: ReadonlySet<string> = new Set(['filter', 'slice', 'sort', 'toSorted', 'reverse', 'toReversed'])

const bare = (e: ExprIR): ExprIR => (e.kind === 'paren' ? bare(e.inner) : e)

/** Whether `e` gives a list of the nodes or edges of a flow: `flow.nodes().filter(isOpen)`. */
function givesElements(e: ExprIR, isFlow: (e: ExprIR) => boolean): boolean {
  const call = bare(e)
  const callee = call.kind === 'call' ? bare(call.callee) : undefined
  if (callee?.kind !== 'member') return false
  if (SAME_ELEMENTS.has(callee.property)) return givesElements(callee.object, isFlow)
  const list = callee.property === 'peek' ? bare(callee.object) : callee

  return list.kind === 'member' && LISTS.has(list.property) && isFlow(bare(list.object))
}

/**
 * The runtime calls `nodeColor`, a listener (`flow.onNodeClick(open)`) and what a list of nodes is given
 * (`flow.nodes().filter(isOpen)`) with its own nodes and edges, so a function given by its name stands there as an arrow.
 * An arrow that takes nothing (`flow.onPaneClick(() => close())`) names what it is given all the same: Swift asks for it.
 */
export const inlineNamedCallbacks: ParseRefinement = ({ components, arrowOf, isOwnName }) => {
  for (const component of components) {
    const flows = flowsOf(component)
    const isFlow = (e: ExprIR): boolean => e.kind === 'identifier' && flows.has(e.name) && isOwnName(e, component)
    const visit = (n: unknown): void => {
      if (n === null || typeof n !== 'object') return
      const e = n as ExprIR
      if (e.kind === 'jsx-element' && isMiniMap(e)) {
        for (const a of e.attrs) if (a.kind === 'attr' && a.name === 'nodeColor') a.value = arrowOf(a.value, component)
      }
      if (e.kind === 'call' && e.callee.kind === 'member') {
        const { object, property } = e.callee
        // The runtime gives every function that a flow takes one value, and that of `batch` none.
        if (isFlow(object)) e.args = e.args.map((arg) => (property === 'batch' ? arrowOf(arg, component) : namingAll(arrowOf(arg, component), 1)))
        else if (givesElements(object, isFlow)) e.args = e.args.map((arg) => arrowOf(arg, component))
      }
      Object.values(n).forEach(visit)
    }
    visit(component)
  }
}
