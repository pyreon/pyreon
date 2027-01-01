import { bindingOf, type ComponentIR, type ExprIR, namingAll, type ParseRefinement } from '@pyreon/native-compiler/plugin-api'
import { FLOW_PLUGIN_NAME } from './names'

/** The names of the flows that a component has (`const flow = createFlow(…)`). */
const flowsOf = (c: ComponentIR): ReadonlySet<string> => new Set(c.decls.flatMap((d) => (d.kind === 'ext' && d.plugin === FLOW_PLUGIN_NAME ? [d.name] : [])))

/** `flow.onNodeClick(…)`: the runtime gives every function that a flow takes one value, and that of `batch` none. */
const givesOneValue = (callee: ExprIR): boolean => callee.kind === 'member' && callee.property !== 'batch' && callee.object.kind === 'identifier'

/** Whether an element is the package's `MiniMap`. Nothing declares it in a file without the import. */
function isMiniMap(e: Extract<ExprIR, { kind: 'jsx-element' }>): boolean {
  if (e.tag !== 'MiniMap') return false
  const binding = bindingOf(e)

  return binding?.kind === 'package' ? binding.module === FLOW_PLUGIN_NAME : binding?.kind !== 'app' && binding?.kind !== 'local'
}

/** The name that a chain of calls and reads starts with: `flow` of `flow.nodes().filter`. */
function rootOf(e: ExprIR): Extract<ExprIR, { kind: 'identifier' }> | undefined {
  let x = e
  while (x.kind !== 'identifier') {
    if (x.kind === 'call') x = x.callee
    else if (x.kind === 'member') x = x.object
    else if (x.kind === 'paren') x = x.inner
    else return undefined
  }

  return x
}

/**
 * The runtime calls `nodeColor`, a listener (`flow.onNodeClick(open)`) and what a list of nodes is given
 * (`flow.nodes().filter(isOpen)`) with its own nodes and edges, so a function given by its name stands there as an arrow.
 * An arrow that takes nothing (`flow.onPaneClick(() => close())`) names what it is given all the same: Swift asks for it.
 */
export const inlineNamedCallbacks: ParseRefinement = ({ components, arrowOf, isOwnName }) => {
  for (const component of components) {
    const flows = flowsOf(component)
    const isFlow = (e: ExprIR | undefined): boolean => e?.kind === 'identifier' && flows.has(e.name) && isOwnName(e, component)
    const visit = (n: unknown): void => {
      if (n === null || typeof n !== 'object') return
      const e = n as ExprIR
      if (e.kind === 'jsx-element' && isMiniMap(e)) {
        for (const a of e.attrs) if (a.kind === 'attr' && a.name === 'nodeColor') a.value = arrowOf(a.value, component)
      }
      if (e.kind === 'call' && e.callee.kind === 'member' && isFlow(rootOf(e.callee))) {
        const isGiven = givesOneValue(e.callee)
        e.args = e.args.map((arg) => (isGiven ? namingAll(arrowOf(arg, component), 1) : arrowOf(arg, component)))
      }
      Object.values(n).forEach(visit)
    }
    visit(component)
  }
}
