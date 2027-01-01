/**
 * Functions that can only run in response to a browser EVENT, never while a
 * component renders on the server.
 *
 * Server rendering calls a component body and the synchronous helpers it
 * calls. It never dispatches a DOM event, never calls a `ref`, and never fires
 * a library's `on*` callback (`onSuccess`, `onError`, `onChange` — those are
 * the library's own event hooks). So a browser global inside such a function
 * cannot fail during SSR, and an SSR rule that reports it is wrong.
 *
 * A function counts as event-only when it is:
 *
 *   1. the value of a JSX `on*` attribute or `ref`
 *      (`<button onClick={() => …}>`, `ref={(el) => …}`);
 *   2. the value of an `on*` property in an object literal
 *      (`useForm({ onSuccess: () => … })`);
 *   3. the `target` function of a `<Portal>`, which the browser calls when it
 *      mounts the Portal and the server never calls;
 *   4. a local function (`const go = () => …` / `function go() {}`) whose
 *      every reference is in one of those positions, or inside a function that
 *      is already event-only — `<button onClick={go}>`, or a helper only ever
 *      called from a handler. Resolved to a fixpoint.
 *
 * What is deliberately NOT here: `setTimeout`, `queueMicrotask`, `.then`,
 * `new Promise`. Those run on the server too when the component body schedules
 * them, so a browser global inside them really does fail there. A local
 * function referenced anywhere else (called from the body, passed to
 * something unknown, exported) stays analysed as code that may run during SSR.
 * A name bound more than once in the file is never treated as event-only, since
 * the references cannot be told apart by name.
 *
 * In a file of a compat layer the hooks of its framework count as well
 * ({@link BrowserCalls}): what `useEffect` or `onMounted` gets runs in a browser
 * only, and `const go = useCallback(() => …)` is a local function.
 */
import { visitorKeys } from 'oxc-parser'
import { getJSXAttribute } from './ast'
import type { BrowserCalls } from './browser-calls'
import { extractImportInfo } from './imports'

const EVENT_PROP = /^on[A-Z]/

function isFunctionNode(n: any): boolean {
  return (
    n?.type === 'ArrowFunctionExpression' ||
    n?.type === 'FunctionExpression' ||
    n?.type === 'FunctionDeclaration'
  )
}

function unwrap(n: any): any {
  let x = n
  while (
    x &&
    (x.type === 'ParenthesizedExpression' ||
      x.type === 'TSAsExpression' ||
      x.type === 'TSSatisfiesExpression' ||
      x.type === 'TSNonNullExpression')
  ) {
    x = x.expression
  }

  return x
}

/** The expression of a JSX attribute's value (`{x}`), or null. */
function attributeExpression(attribute: any): any {
  const value = attribute?.value

  return value?.type === 'JSXExpressionContainer' ? unwrap(value.expression) : null
}

function isEventAttribute(node: any): boolean {
  return node.name?.type === 'JSXIdentifier' && (EVENT_PROP.test(node.name.name) || node.name.name === 'ref')
}

function isEventProperty(node: any): boolean {
  if (node.computed || node.kind !== 'init') return false
  const name = node.key?.type === 'Identifier' ? node.key.name : node.key?.value

  return EVENT_PROP.test(String(name))
}

/** `Portal` for `<Portal>`, `Core.Portal` for `<Core.Portal>`, and nothing for a deeper name. */
function tagName(name: any): string {
  if (name?.type === 'JSXMemberExpression' && name.object?.type === 'JSXIdentifier') return `${name.object.name}.${name.property.name}`

  return name?.type === 'JSXIdentifier' ? name.name : ''
}

/**
 * The expression in an event slot (`onClick={x}`, `{ onSuccess: x }`, a Portal's `target={x}`), or null.
 * `portals` holds the names the file knows a Portal by.
 */
function eventSlotValue(node: any, portals: Set<string>): any {
  switch (node.type) {
    case 'JSXOpeningElement':
      return portals.has(tagName(node.name))
        ? attributeExpression(getJSXAttribute(node, 'target'))
        : null
    case 'JSXAttribute':
      return isEventAttribute(node) ? attributeExpression(node) : null
    case 'Property':
      return isEventProperty(node) ? unwrap(node.value) : null
    default:
      return null
  }
}

/**
 * The names a `<Portal>` has in this file: `Portal`, and what `import { Portal as X }` or `import * as X` calls it.
 * A `Portal` the file declares itself is not one, because it may call its `target` at any time.
 */
function portalNames(program: any): Set<string> {
  const names = new Set(['Portal'])
  for (const n of program.body ?? []) {
    const d = n.declaration ?? n
    if (d.id?.name === 'Portal' || d.declarations?.some((v: any) => v.id?.name === 'Portal')) names.delete('Portal')
  }
  for (const n of program.body ?? []) {
    if (n.type !== 'ImportDeclaration') continue
    for (const s of extractImportInfo(n)?.specifiers ?? []) {
      if (s.imported === 'Portal') names.add(s.local)
      if (s.imported === '*') names.add(`${s.local}.Portal`)
    }
  }

  return names
}

/** `const x = …` / `function x() {}`: the bound identifier and its function (or null). */
function declaredBinding(node: any, calls: BrowserCalls | null): { id: any; fn: any | null } | null {
  if (node.type === 'VariableDeclarator' && node.id?.type === 'Identifier') {
    const value = unwrap(node.init)
    const init = calls?.callback(value)[0] ?? value

    return { id: node.id, fn: isFunctionNode(init) ? init : null }
  }
  if (node.type === 'FunctionDeclaration' && node.id?.type === 'Identifier') {
    return { id: node.id, fn: node }
  }

  return null
}

const KEYED = new Set(['Property', 'MethodDefinition', 'PropertyDefinition'])

/** An identifier that names a member or key, not a variable (`a.b`, `{ b: 1 }`). */
function nonReferenceKey(node: any): any {
  if (node.computed) return null
  if (node.type === 'MemberExpression') return node.property ?? null
  if (KEYED.has(node.type)) return node.key ?? null

  return null
}

/**
 * Names an `export` makes visible to other modules. An exported function can
 * be called from another module, during SSR for all this file can tell, so it
 * is never event-only.
 */
function exportedNames(node: any): string[] {
  if (node.type !== 'ExportNamedDeclaration' && node.type !== 'ExportDefaultDeclaration') return []
  const names: string[] = []
  const d = node.declaration
  if (d?.type === 'FunctionDeclaration' && d.id) names.push(d.id.name)
  if (d?.type === 'Identifier') names.push(d.name)
  if (d?.type === 'VariableDeclaration') {
    for (const v of d.declarations ?? []) if (v.id?.type === 'Identifier') names.push(v.id.name)
  }
  for (const sp of node.specifiers ?? []) if (sp.local?.type === 'Identifier') names.push(sp.local.name)

  return names
}

/** Child nodes in source order, by oxc's own visitor keys. */
function childNodes(node: any): any[] {
  const out: any[] = []
  for (const key of visitorKeys[node.type] ?? []) {
    const child = node[key]
    if (Array.isArray(child)) {
      for (const c of child) if (c && typeof c.type === 'string') out.push(c)
    } else if (child && typeof child.type === 'string') {
      out.push(child)
    }
  }

  return out
}

interface Reference {
  /** The identifier itself sits directly in an event slot. */
  inEventSlot: boolean
  /** Enclosing function nodes, innermost last. */
  enclosing: any[]
}

/**
 * Compute the event-only function nodes of a program. One walk over the AST
 * plus a fixpoint over local function bindings. `calls` are the hooks of the
 * compat layer that runs the file.
 */
export function collectEventOnlyFunctions(program: any, calls: BrowserCalls | null = null): WeakSet<object> {
  const eventOnly = new WeakSet<object>()
  /** name → function node; `null` when the name is bound more than once. */
  const bindings = new Map<string, any | null>()
  const references = new Map<string, Reference[]>()
  /** Identifier nodes that are bindings or keys, not references. */
  const notReferences = new WeakSet<object>()
  const slotIdentifiers = new WeakSet<object>()
  const exported = new Set<string>()

  const bind = (name: string, fn: any) => {
    bindings.set(name, bindings.has(name) ? null : fn)
  }

  const portals = portalNames(program)

  const defer = (value: any): void => {
    if (isFunctionNode(value)) eventOnly.add(value)
    else if (value.type === 'Identifier') slotIdentifiers.add(value)
  }

  const walk = (node: any, fns: any[]): void => {
    if (!node || typeof node.type !== 'string') return

    const slot = eventSlotValue(node, portals)
    if (slot) defer(slot)
    if (calls) {
      for (const value of [...calls.browserOnly(node), ...calls.callback(node).slice(1)]) {
        // A list of dependencies only names functions, it calls none.
        for (const item of value.type === 'ArrayExpression' ? value.elements : [value]) if (item) defer(item)
      }
    }

    if (node.type === 'Identifier') {
      if (!notReferences.has(node)) {
        const list = references.get(node.name) ?? []
        list.push({ inEventSlot: slotIdentifiers.has(node), enclosing: fns })
        references.set(node.name, list)
      }

      return
    }

    const binding = declaredBinding(node, calls)
    if (binding) {
      notReferences.add(binding.id)
      bind(binding.id.name, binding.fn)
    }
    const key = nonReferenceKey(node)
    if (key) notReferences.add(key)
    for (const name of exportedNames(node)) exported.add(name)

    const nextFns = isFunctionNode(node) ? [...fns, node] : fns
    for (const child of childNodes(node)) walk(child, nextFns)
  }
  walk(program, [])
  for (const name of exported) bindings.set(name, null)

  const isDeferred = (ref: Reference, self: any): boolean => {
    if (ref.inEventSlot) return true
    for (const fn of ref.enclosing) if (fn === self || eventOnly.has(fn)) return true
    return false
  }

  let changed = true
  while (changed) {
    changed = false
    for (const [name, fn] of bindings) {
      if (!fn || eventOnly.has(fn)) continue
      // A self-reference (recursion) does not make a function reachable from
      // the render path; it is only reached if something else reaches it.
      const refs = (references.get(name) ?? []).filter((r) => !r.enclosing.includes(fn))
      if (refs.length === 0) continue
      if (refs.every((r) => isDeferred(r, fn))) {
        eventOnly.add(fn)
        changed = true
      }
    }
  }

  return eventOnly
}
