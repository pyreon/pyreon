// Which top-level functions of a file produce a VIEW, in any form.
//
// A camelCase function with no JSX in its final `return` is a value helper (#5044): it is emitted as a plain
// `func` / `fun` and its return type is inferred. That reading looked only at the returned expression's own shape, so
// a function that produces views some other way became a value helper too: `['a', 'b'].map((s) => <Text>{s}</Text>)`
// was declared `-> [Any]` and rendered as the array's debug text, with no warning. A view can come back through a
// `.map` callback, an array of elements, a local holding one, or a call to another function that returns one, so the
// test is the function's whole body: any JSX in it (no value helper can lower an element), or a returned call to a
// function this pass already found, to a fixed point. Such a function keeps the component path and its named
// "calls a JSX-returning helper as a FUNCTION" warning where it is called.

type Node = { type: string; [key: string]: unknown }

/** The file's top-level functions (declarations and `const f = () => …`) that return a view in any form. */
export function collectViewFunctions(program: Node): Set<string> {
  const fns = topLevelFunctions(program)
  const views = new Set<string>()
  for (const [name, fn] of fns) if (containsJsx(fn.body)) views.add(name)
  for (let grew = true; grew; ) {
    grew = false
    for (const [name, fn] of fns) {
      if (views.has(name) || !returnedExprs(fn).some((e) => callsOneOf(e, views))) continue
      views.add(name)
      grew = true
    }
  }

  return views
}

function topLevelFunctions(program: Node): Map<string, Node> {
  const out = new Map<string, Node>()
  for (const top of (program.body as Node[] | undefined) ?? []) {
    const node = top.type === 'ExportNamedDeclaration' || top.type === 'ExportDefaultDeclaration' ? (top.declaration as Node | undefined) : top
    if (node?.type === 'FunctionDeclaration') {
      const id = node.id as { name?: string } | undefined
      if (typeof id?.name === 'string') out.set(id.name, node)
    } else if (node?.type === 'VariableDeclaration') {
      for (const d of (node.declarations as Node[] | undefined) ?? []) {
        const id = d.id as { type?: string; name?: string } | undefined
        const init = d.init as Node | undefined
        if (id?.type !== 'Identifier' || typeof id.name !== 'string') continue
        if (init?.type === 'ArrowFunctionExpression' || init?.type === 'FunctionExpression') out.set(id.name, init)
      }
    }
  }

  return out
}

const SKIPPED_KEYS = new Set(['type', 'loc', 'range', 'span', 'start', 'end'])

function containsJsx(node: unknown): boolean {
  if (node === null || typeof node !== 'object') return false
  if (Array.isArray(node)) return node.some(containsJsx)
  const n = node as Node
  if (n.type === 'JSXElement' || n.type === 'JSXFragment') return true

  return Object.entries(n).some(([k, v]) => !SKIPPED_KEYS.has(k) && containsJsx(v))
}

/** The expressions `fn` itself returns: an arrow's expression body, and every `return` outside nested functions. */
function returnedExprs(fn: Node): Node[] {
  const body = fn.body as Node | undefined
  if (body === undefined) return []
  if (body.type !== 'BlockStatement') return [body]
  const out: Node[] = []
  const visit = (n: unknown): void => {
    if (n === null || typeof n !== 'object') return
    if (Array.isArray(n)) {
      for (const x of n) visit(x)
      return
    }
    const node = n as Node
    if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') return
    if (node.type === 'ReturnStatement' && node.argument !== null && typeof node.argument === 'object') out.push(node.argument as Node)
    for (const [k, v] of Object.entries(node)) if (!SKIPPED_KEYS.has(k)) visit(v)
  }
  visit(body.body)

  return out
}

/** Whether `e` evaluates to a call of one of `names` (through parentheses, `? :` and `&&` / `||` / `??`). */
function callsOneOf(e: Node, names: ReadonlySet<string>): boolean {
  if (e.type === 'ParenthesizedExpression' || e.type === 'TSAsExpression' || e.type === 'TSNonNullExpression') {
    return callsOneOf(e.expression as Node, names)
  }
  if (e.type === 'ConditionalExpression') return callsOneOf(e.consequent as Node, names) || callsOneOf(e.alternate as Node, names)
  if (e.type === 'LogicalExpression') return callsOneOf(e.left as Node, names) || callsOneOf(e.right as Node, names)
  const callee = e.type === 'CallExpression' ? (e.callee as { type?: string; name?: string }) : undefined

  return callee?.type === 'Identifier' && typeof callee.name === 'string' && names.has(callee.name)
}

/** The warning for a view function whose return is not one element (`parse.ts` renders nothing for it). */
export function viewFunctionWarning(name: string): string {
  return (
    `\`${name}\` produces views without returning one element (a \`.map\` to elements, an array of them, a local ` +
    `holding one, or a call to another view function). It is not a value helper, and native has no lowering for ` +
    `that return, so it renders NOTHING on iOS/Android. Return one element (wrap a list in \`<Stack>\`, or render ` +
    `\`<For each={…}>\` inside a component).`
  )
}
