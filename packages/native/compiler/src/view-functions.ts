// Which top-level functions of a file RETURN a view, in any form.
//
// A camelCase function with no JSX in its final `return` is a value helper (#5044): it is emitted as a plain
// `func` / `fun` and its return type is inferred. That reading looked only at the returned expression's own shape, so
// a function that returns views some other way became a value helper too: `['a', 'b'].map((s) => <Text>{s}</Text>)`
// was declared `-> [Any]` and rendered as the array's debug text, with no warning. What decides is what the function
// RETURNS (JSX anywhere else in its body, `const views = xs.map(…); return views.length`, is a value helper's own
// business): a returned element, an array holding one, a `.map` / `.flatMap` whose callback returns one, a local whose
// initializer is one of these, or a call to a function this pass already found, to a fixed point. Such a function
// keeps the component path and its named "calls a JSX-returning helper as a FUNCTION" warning where it is called.

type Node = { type: string; [key: string]: unknown }

/** The file's top-level functions (declarations and `const f = () => …`) that return a view in any form. */
export function collectViewFunctions(program: Node): Set<string> {
  const fns = topLevelFunctions(program)
  const views = new Set<string>()
  for (let grew = true; grew; ) {
    grew = false
    for (const [name, fn] of fns) {
      if (views.has(name)) continue
      const locals = localInitializers(fn)
      if (!returnedExprs(fn).some((e) => producesView(e, locals, views, new Set()))) continue
      views.add(name)
      grew = true
    }
  }

  return views
}

/** Whether `e` evaluates to a view: an element, an array of them, a `.map` to them, a local holding one, a view call. */
function producesView(e: Node, locals: ReadonlyMap<string, Node>, views: ReadonlySet<string>, seen: Set<string>): boolean {
  const again = (x: unknown): boolean => x !== null && typeof x === 'object' && producesView(x as Node, locals, views, seen)
  switch (e.type) {
    case 'JSXElement':
    case 'JSXFragment':
      return true
    case 'ParenthesizedExpression':
    case 'TSAsExpression':
    case 'TSSatisfiesExpression':
    case 'TSNonNullExpression':
    case 'SpreadElement':
      return again(e.expression ?? e.argument)
    case 'ConditionalExpression':
      return again(e.consequent) || again(e.alternate)
    case 'LogicalExpression':
      return again(e.left) || again(e.right)
    case 'ArrayExpression':
      return ((e.elements as unknown[] | undefined) ?? []).some(again)
    case 'Identifier': {
      const name = e.name as string
      const init = locals.get(name)
      if (init === undefined || seen.has(name)) return false
      seen.add(name)

      return again(init)
    }
    case 'CallExpression':
      return callProducesView(e, locals, views, seen)
    default:
      return false
  }
}

/** A call to a view function, a `.map` / `.flatMap` whose callback returns a view, or an array method passing views on. */
function callProducesView(e: Node, locals: ReadonlyMap<string, Node>, views: ReadonlySet<string>, seen: Set<string>): boolean {
  const callee = e.callee as Node
  if (callee.type === 'Identifier') return views.has(callee.name as string)
  if (callee.type !== 'MemberExpression' && callee.type !== 'StaticMemberExpression') return false
  const method = (callee.property as { name?: string } | undefined)?.name
  const fn = ((e.arguments as Node[] | undefined) ?? [])[0]
  const callbackViews =
    (method === 'map' || method === 'flatMap') &&
    fn !== undefined &&
    (fn.type === 'ArrowFunctionExpression' || fn.type === 'FunctionExpression') &&
    returnedExprs(fn).some((r) => producesView(r, new Map([...locals, ...localInitializers(fn)]), views, seen))

  // `rows().slice(1)`, `views.filter(…)`: the receiver's views come back.
  return callbackViews || (method !== undefined && ARRAY_PASSING.has(method) && producesView(callee.object as Node, locals, views, seen))
}

/** Array methods whose result holds the receiver's own elements. */
const ARRAY_PASSING = new Set(['slice', 'filter', 'concat', 'reverse', 'toReversed', 'sort', 'toSorted', 'flat', 'at', 'find', 'findLast'])

/** Each `const` / `let` of `fn`'s own body (not nested functions) by name, mapped to its initializer. */
function localInitializers(fn: Node): Map<string, Node> {
  const out = new Map<string, Node>()
  const visit = (n: unknown): void => {
    if (n === null || typeof n !== 'object') return
    if (Array.isArray(n)) {
      for (const x of n) visit(x)
      return
    }
    const node = n as Node
    if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') return
    if (node.type === 'VariableDeclarator') {
      const id = node.id as { type?: string; name?: string } | undefined
      const init = node.init as Node | null | undefined
      if (id?.type === 'Identifier' && typeof id.name === 'string' && init != null) out.set(id.name, init)
    }
    for (const [k, v] of Object.entries(node)) if (!SKIPPED_KEYS.has(k)) visit(v)
  }
  visit((fn.body as Node | undefined)?.type === 'BlockStatement' ? (fn.body as Node).body : undefined)

  return out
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

/** The warning for a view function whose return is not one element (`parse.ts` renders nothing for it). */
export function viewFunctionWarning(name: string): string {
  return (
    `\`${name}\` produces views without returning one element (a \`.map\` to elements, an array of them, a local ` +
    `holding one, or a call to another view function). It is not a value helper, and native has no lowering for ` +
    `that return, so it renders NOTHING on iOS/Android. Return one element (wrap a list in \`<Stack>\`, or render ` +
    `\`<For each={…}>\` inside a component).`
  )
}
