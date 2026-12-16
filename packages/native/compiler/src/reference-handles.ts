// The file's bindings that hold a native REFERENCE handle: the result of a call, imported from a `@pyreon/*` package,
// whose lowering is a runtime CLASS (`FRAMEWORK_CALL_RESULTS` in `framework-calls.ts`: `useLatest(0)`,
// `createFlow(…)`). A write through one (`last.current = v`, `flow.config.reducedMotion = false`) reaches one shared
// value, as on the web. A binding of the same name declared any other way anywhere in the file is not a handle (a
// name is judged by all its declarations). Also the file's `Map` / `Set` bindings, whose `set` / `add` / `delete` /
// `clear` are writes.

import { lowersToReference } from './framework-calls'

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

  return callee?.type === 'Identifier' && typeof callee.name === 'string' && framework.has(callee.name) && lowersToReference(callee.name)
}

/** What a binding of one kind looks like: its type annotation, and an initialiser that makes one. */
interface BindingKind {
  readonly annotated: (annotation: Node) => boolean
  readonly initialised: (init: Node) => boolean
}

const COLLECTIONS = new Set(['Map', 'Set'])

const referenceName = (n: Node): string | undefined => {
  const name = n.type === 'TSTypeReference' ? (n.typeName as { name?: unknown } | undefined)?.name : undefined

  return typeof name === 'string' ? name : undefined
}

const COLLECTION_KIND: BindingKind = {
  annotated: (a) => COLLECTIONS.has(referenceName(a) ?? ''),
  initialised: (e) => {
    const callee = e.type === 'NewExpression' ? (e.callee as { type?: string; name?: unknown } | undefined) : undefined

    return callee?.type === 'Identifier' && typeof callee.name === 'string' && COLLECTIONS.has(callee.name)
  },
}

const ARRAY_KIND: BindingKind = {
  annotated: (a) => a.type === 'TSArrayType' || referenceName(a) === 'Array',
  initialised: (e) => e.type === 'ArrayExpression',
}

/**
 * The file's bindings that are a `Map` or a `Set` (`new Map(…)` / `new Set(…)`, or annotated `Map<…>` / `Set<…>`), and
 * its functions declared to return one (a call of such a name is a collection). A name bound any other way too is left
 * out.
 */
export function collectCollectionBindings(program: Node): ReadonlySet<string> {
  return collectBindingsOf(program, COLLECTION_KIND)
}

/** The file's array bindings (`[…]`, or annotated `T[]` / `Array<T>`) and functions declared to return one. */
export function collectArrayBindings(program: Node): ReadonlySet<string> {
  return collectBindingsOf(program, ARRAY_KIND)
}

function collectBindingsOf(program: Node, kind: BindingKind): ReadonlySet<string> {
  const yes = new Set<string>()
  const no = new Set<string>()
  const visit = (n: unknown): void => {
    if (Array.isArray(n)) {
      for (const x of n) visit(x)
      return
    }
    if (n === null || typeof n !== 'object') return
    const node = n as Node
    const id = node.type === 'VariableDeclarator' || node.type === 'FunctionDeclaration' ? (node.id as Node | undefined) : undefined
    if (id?.type === 'Identifier' && typeof id.name === 'string') {
      const is = node.type === 'VariableDeclarator' ? bindingIs(node, kind) : returns(node, kind)
      ;(is ? yes : no).add(id.name)
    }
    for (const [k, v] of Object.entries(node)) if (k !== 'type') visit(v)
  }
  visit(program.body)
  for (const name of no) yes.delete(name)

  return yes
}

/** Whether the annotation names the kind, `undefined` when there is none. */
function annotatedAs(holder: Node | null | undefined, key: 'typeAnnotation' | 'returnType', kind: BindingKind): boolean | undefined {
  const annotation = ((holder?.[key] as Node | null | undefined)?.typeAnnotation as Node | undefined) ?? undefined

  return annotation === undefined ? undefined : kind.annotated(annotation)
}

function bindingIs(decl: Node, kind: BindingKind): boolean {
  const annotated = annotatedAs(decl.id as Node, 'typeAnnotation', kind)
  if (annotated !== undefined) return annotated
  let e = decl.init as Node | null | undefined
  while (e?.type === 'TSAsExpression' || e?.type === 'TSNonNullExpression' || e?.type === 'ParenthesizedExpression' || e?.type === 'TSSatisfiesExpression') {
    e = e.expression as Node
  }
  if (e === null || e === undefined) return false
  // `const mk = (): Map<K, V> => …`: its CALL gives one.
  if (e.type === 'ArrowFunctionExpression' || e.type === 'FunctionExpression') return returns(e, kind)

  return kind.initialised(e)
}

function returns(fn: Node, kind: BindingKind): boolean {
  return annotatedAs(fn, 'returnType', kind) === true
}
