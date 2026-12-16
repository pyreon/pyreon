// The file's bindings that hold a native REFERENCE handle: the result of a call to a function imported from a
// `@pyreon/*` package (`useLatest(0)`, `createFlow(…)`, `signal(…)`, a store hook). The native runtime implements
// every such handle as a class (`PyreonLatest`, `PyreonFlowState`, …), so a write through it (`last.current = v`,
// `flow.config.reducedMotion = false`) reaches one shared value, as on the web. A binding of the same name declared
// any other way anywhere in the file is not a handle (a name is judged by all its declarations).

type Node = Record<string, unknown> & { type?: string }

export function collectReferenceHandles(program: Node): ReadonlySet<string> {
  const framework = new Set<string>()
  for (const st of (program.body as Node[] | undefined) ?? []) {
    if (st.type !== 'ImportDeclaration') continue
    const from = (st.source as { value?: unknown } | undefined)?.value
    if (typeof from !== 'string' || !from.startsWith('@pyreon/')) continue
    if ((st as { importKind?: string }).importKind === 'type') continue
    for (const sp of (st.specifiers as Node[] | undefined) ?? []) {
      const local = (sp.local as { name?: unknown } | undefined)?.name
      if (sp.type === 'ImportSpecifier' && typeof local === 'string') framework.add(local)
    }
  }
  const handles = new Set<string>()
  const others = new Set<string>()
  const visit = (n: unknown): void => {
    if (Array.isArray(n)) {
      for (const x of n) visit(x)
      return
    }
    if (n === null || typeof n !== 'object') return
    const node = n as Node
    if (node.type === 'VariableDeclarator') {
      const id = node.id as Node | undefined
      if (id?.type === 'Identifier' && typeof id.name === 'string') (isHandleCall(node.init, framework) ? handles : others).add(id.name)
    }
    for (const [k, v] of Object.entries(node)) if (k !== 'type') visit(v)
  }
  visit(program.body)
  for (const name of others) handles.delete(name)

  return handles
}

function isHandleCall(init: unknown, framework: ReadonlySet<string>): boolean {
  let e = init as Node | null | undefined
  while (e?.type === 'TSAsExpression' || e?.type === 'TSNonNullExpression' || e?.type === 'ParenthesizedExpression' || e?.type === 'TSSatisfiesExpression') {
    e = e.expression as Node
  }
  if (e?.type !== 'CallExpression') return false
  const callee = e.callee as Node | undefined

  return callee?.type === 'Identifier' && typeof callee.name === 'string' && framework.has(callee.name)
}
