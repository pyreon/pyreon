import type { ComponentIR, ExprIR, ParseRefinement } from '@pyreon/native-compiler/plugin-api'
import { FLOW_PLUGIN_NAME } from './names'

/** The names of the flows that a component has (`const flow = createFlow(…)`). */
const flowsOf = (c: ComponentIR): ReadonlySet<string> => new Set(c.decls.flatMap((d) => (d.kind === 'ext' && d.plugin === FLOW_PLUGIN_NAME ? [d.name] : [])))

/** The name that a chain of calls and reads starts with: `flow` of `flow.nodes().filter`. */
function rootOf(e: ExprIR): string | undefined {
  let x = e
  while (x.kind !== 'identifier') {
    if (x.kind === 'call') x = x.callee
    else if (x.kind === 'member') x = x.object
    else if (x.kind === 'paren') x = x.inner
    else return undefined
  }

  return x.name
}

/**
 * The runtime calls `nodeColor`, a listener (`flow.onNodeClick(open)`) and what a list of nodes is given
 * (`flow.nodes().filter(isOpen)`) with its own nodes and edges, so a function given by its name stands there as an arrow.
 */
export const inlineNamedCallbacks: ParseRefinement = ({ components, arrowOf }) => {
  for (const component of components) {
    const flows = flowsOf(component)
    const visit = (n: unknown): void => {
      if (n === null || typeof n !== 'object') return
      const e = n as ExprIR
      if (e.kind === 'jsx-element' && e.tag === 'MiniMap') {
        for (const a of e.attrs) if (a.kind === 'attr' && a.name === 'nodeColor') a.value = arrowOf(a.value, component)
      }
      if (e.kind === 'call' && e.callee.kind === 'member' && flows.has(rootOf(e.callee) ?? '')) e.args = e.args.map((arg) => arrowOf(arg, component))
      Object.values(n).forEach(visit)
    }
    visit(component)
  }
}
