/* oxlint-disable complexity -- each walker lists the syntax positions where a reference stays in place, one flat condition per position; splitting the list would hide which positions are covered. */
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
  /** A function with no return type is of the kind when every value it returns is (`returns`). */
  readonly inferReturns?: boolean
}

const COLLECTIONS = new Set(['Map', 'Set', 'ReadonlyMap', 'ReadonlySet'])

const referenceName = (n: Node): string | undefined => {
  const name = n.type === 'TSTypeReference' ? (n.typeName as { name?: unknown } | undefined)?.name : undefined

  return typeof name === 'string' ? name : undefined
}

const COLLECTION_KIND: BindingKind = {
  inferReturns: true,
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
  const annotated = annotatedAs(fn, 'returnType', kind)
  if (annotated !== undefined || kind.inferReturns !== true) return annotated === true
  // No return type: every value it returns makes one (`return new Map()`, `return x ? a : b` of such values, a
  // parameter or a local of the kind), #5172.
  const values = returnedValues(fn)

  return values.length > 0 && values.every((v) => madeBy(v, fn, kind))
}

function bare(e: Node | null | undefined): Node | undefined {
  let x = e ?? undefined
  while (x?.type === 'TSAsExpression' || x?.type === 'TSNonNullExpression' || x?.type === 'ParenthesizedExpression' || x?.type === 'TSSatisfiesExpression') {
    x = x.expression as Node
  }

  return x
}

/** Whether the returned expression is a value of the kind: made here, a branch of such values, or a binding of the kind. */
function madeBy(e: Node | undefined, fn: Node, kind: BindingKind): boolean {
  const x = bare(e)
  if (x === undefined) return false
  if (kind.initialised(x)) return true
  if (x.type === 'ConditionalExpression') return madeBy(x.consequent as Node, fn, kind) && madeBy(x.alternate as Node, fn, kind)
  if (x.type !== 'Identifier' || typeof x.name !== 'string') return false
  const param = ((fn.params as Node[] | undefined) ?? []).find((p) => p.type === 'Identifier' && p.name === x.name)
  if (param !== undefined) return annotatedAs(param, 'typeAnnotation', kind) === true
  const local = localDeclarator(fn.body as Node | undefined, x.name)

  return local !== undefined && bindingIs(local, kind)
}

/** The function's own `const name = …` (not one of a nested function), if any. */
function localDeclarator(body: Node | undefined, name: string): Node | undefined {
  let found: Node | undefined
  walkOwn(body, (n) => {
    if (n.type === 'VariableDeclarator' && (n.id as Node | undefined)?.type === 'Identifier' && (n.id as Node).name === name) found = n
  })

  return found
}

/** The values a function returns: its expression body, or every `return` argument of its own body. */
function returnedValues(fn: Node): (Node | undefined)[] {
  const body = fn.body as Node | undefined
  if (body === undefined || body === null) return []
  if (body.type !== 'BlockStatement') return [body]
  const out: (Node | undefined)[] = []
  walkOwn(body, (n) => {
    if (n.type === 'ReturnStatement') out.push((n.argument as Node | null | undefined) ?? undefined)
  })

  return out
}

/** Visits every node of `root` outside nested functions. */
function walkOwn(root: unknown, visit: (n: Node) => void): void {
  if (Array.isArray(root)) {
    for (const x of root) walkOwn(x, visit)
    return
  }
  if (root === null || typeof root !== 'object') return
  const n = root as Node
  if (typeof n.type !== 'string') return
  if (n.type === 'ArrowFunctionExpression' || n.type === 'FunctionExpression' || n.type === 'FunctionDeclaration') return
  visit(n)
  for (const [k, v] of Object.entries(n)) if (k !== 'type') walkOwn(v, visit)
}

/**
 * The file's functions that return a NEW `Map` / `Set` on every path, so a call of one is the only copy of what it
 * returns (#5340): every returned value is `new Map(…)` / `new Set(…)`, a ternary of such values, or a `const` of the
 * function's own that holds one and is used only as a method receiver or a property read (`m.set(…)`, `m.size`) and
 * never inside a nested function. A function that returns a parameter, a module binding, or a local that was handed
 * on is left out: its result may be shared. A name bound any other way too is left out.
 */
export function collectFreshCollectionFunctions(program: Node): ReadonlySet<string> {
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
      const init = node.type === 'VariableDeclarator' ? bare(node.init as Node | null | undefined) : node
      const fn = init?.type === 'ArrowFunctionExpression' || init?.type === 'FunctionExpression' || init?.type === 'FunctionDeclaration' ? init : undefined
      ;(fn !== undefined && returnsFresh(fn) ? yes : no).add(id.name)
    }
    for (const [k, v] of Object.entries(node)) if (k !== 'type') visit(v)
  }
  visit(program.body)
  for (const name of no) yes.delete(name)

  return yes
}

function returnsFresh(fn: Node): boolean {
  const values = returnedValues(fn)

  return values.length > 0 && values.every((v) => freshValue(v, fn))
}

function freshValue(e: Node | undefined, fn: Node): boolean {
  const x = bare(e)
  if (x === undefined) return false
  if (COLLECTION_KIND.initialised(x)) return true
  if (x.type === 'ConditionalExpression') return freshValue(x.consequent as Node, fn) && freshValue(x.alternate as Node, fn)
  if (x.type !== 'Identifier' || typeof x.name !== 'string') return false
  const local = localDeclarator(fn.body as Node | undefined, x.name)
  if (local === undefined || !COLLECTION_KIND.initialised(bare(local.init as Node | null | undefined) ?? {})) return false

  return onlyUsedInPlace(fn.body as Node, x.name, local)
}

/**
 * Whether every reference to `name` in `body` (nested functions included) is its declaration, a `return name`, the
 * receiver of a member access (`name.set(…)`, `name.size`), or the test of a returned ternary: nothing else holds it.
 */
function onlyUsedInPlace(body: Node, name: string, decl: Node): boolean {
  let ok = true
  const visit = (n: unknown, parent: Node | undefined, key: string): void => {
    if (!ok) return
    if (Array.isArray(n)) {
      for (const x of n) visit(x, parent, key)
      return
    }
    if (n === null || typeof n !== 'object') return
    const node = n as Node
    if (typeof node.type !== 'string') return
    if (node.type === 'Identifier' && node.name === name) {
      const fine =
        (parent === decl && key === 'id') ||
        (parent?.type === 'MemberExpression' && key === 'object') ||
        parent?.type === 'ReturnStatement' ||
        (parent?.type === 'ConditionalExpression' && key !== 'test' && returnedTernary(parent, body)) ||
        // A nested function's own parameter or local of the same name is another binding.
        (parent?.type === 'MemberExpression' && key === 'property' && parent.computed !== true)
      if (!fine) ok = false
      return
    }
    // A nested function that declares the name itself does not reach this local.
    const fnLike = node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression' || node.type === 'FunctionDeclaration'
    if (fnLike && ((node.params as Node[] | undefined) ?? []).some((p) => p.type === 'Identifier' && p.name === name)) return
    // A reference inside a nested function escapes: the closure holds it beyond the return.
    if (fnLike) {
      let inside = false
      const probe = (m: unknown): void => {
        if (inside || m === null || typeof m !== 'object') return
        if (Array.isArray(m)) {
          for (const x of m) probe(x)
          return
        }
        const q = m as Node
        if (q.type === 'Identifier' && q.name === name) inside = true
        for (const [k, v] of Object.entries(q)) if (k !== 'type') probe(v)
      }
      probe(node.body)
      if (inside) ok = false

      return
    }
    for (const [k, v] of Object.entries(node)) if (k !== 'type') visit(v, node, k)
  }
  visit(body, undefined, '')

  return ok
}

/** Whether a ternary is (part of) a returned value of the function body. */
function returnedTernary(t: Node, body: Node): boolean {
  let found = false
  walkOwn(body, (n) => {
    if (n.type !== 'ReturnStatement') return
    let x = bare(n.argument as Node | null | undefined)
    const stack: (Node | undefined)[] = [x]
    while (stack.length > 0) {
      x = bare(stack.pop())
      if (x === undefined) continue
      if (x === t) found = true
      if (x.type === 'ConditionalExpression') stack.push(x.consequent as Node, x.alternate as Node)
    }
  })

  return found
}

/** The names that the components of the file declare themselves, outside of their functions. */
function namesInComponents(program: Node): ReadonlySet<string> {
  const names = new Set<string>()
  const nameOf = (at: unknown): string => String((at as { name?: unknown } | null | undefined)?.name ?? '')
  for (const statement of (program.body as Node[] | undefined) ?? []) {
    const declared = /^Export(?:Named|Default)Declaration$/.test(statement.type ?? '') ? ((statement.declaration as Node | null | undefined) ?? statement) : statement
    const functions = declared.type === 'VariableDeclaration' ? (declared.declarations as Node[]).map((d) => [nameOf(d.id), d.init] as const) : [[nameOf(declared.id), declared] as const]
    for (const [name, f] of functions) {
      if (!/^[A-Z]/.test(name)) continue
      const body = (bare(f as Node | null | undefined)?.body as Node | undefined)?.body
      for (const inner of Array.isArray(body) ? (body as Node[]) : []) if (inner.type === 'VariableDeclaration') for (const d of inner.declarations as Node[]) names.add(nameOf(d.id))
    }
  }

  return names
}

/**
 * Of the file's `Map` / `Set` bindings (`names`), those the file reads as a VALUE anywhere: bound to another name,
 * passed, stored, returned, spread or captured as a whole (#5340). On iOS each of those holds its own copy, so a write
 * to the binding itself is proven to reach every holder only when the file never hands it on: it is used only as a
 * method receiver or a property read (`M.set(…)`, `M.size`) or reassigned (`M = new Map()`).
 */
export function collectHandedOnCollections(program: Node, names: ReadonlySet<string>): ReadonlySet<string> {
  const out = new Set<string>()
  const ofComponents = namesInComponents(program)
  const visit = (n: unknown, parent: Node | undefined, key: string): void => {
    if (Array.isArray(n)) {
      for (const x of n) visit(x, parent, key)
      return
    }
    if (n === null || typeof n !== 'object') return
    const node = n as Node
    if (typeof node.type !== 'string') return
    if (node.type === 'Identifier' && typeof node.name === 'string' && names.has(node.name)) {
      const inPlace =
        (parent?.type === 'MemberExpression' && (key === 'object' || (key === 'property' && parent.computed !== true))) ||
        (parent?.type === 'VariableDeclarator' && key === 'id') ||
        (parent?.type === 'AssignmentExpression' && key === 'left') ||
        ((parent?.type === 'Property' || parent?.type === 'ObjectProperty') && key === 'key' && parent.shorthand !== true && parent.computed !== true) ||
        parent?.type === 'ImportSpecifier' ||
        parent?.type === 'ExportSpecifier' ||
        (parent?.type === 'FunctionDeclaration' && key === 'id') ||
        // A loop hands on what is in it, and not the collection. A change in a turn of it is judged there (`walk-changes.ts`).
        // One that a component declares is another one on iOS each time it is read.
        (parent?.type === 'ForOfStatement' && key === 'right' && !ofComponents.has(node.name)) ||
        key === 'typeName'
      if (!inPlace) out.add(node.name)
      return
    }
    if (node.type.startsWith('TS')) return
    for (const [k, v] of Object.entries(node)) if (k !== 'type' && k !== 'typeAnnotation' && k !== 'returnType') visit(v, node, k)
  }
  visit(program.body, undefined, '')

  return out
}
