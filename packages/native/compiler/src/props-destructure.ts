/**
 * Props destructuring → `props.x` reads, for the native targets.
 *
 * A native component's props ARE its fields: `props.title` lowers to the field `title`. Destructuring them is the most
 * common way to write a component, and two shapes did not lower:
 *
 * - `const { title, count: n } = props` in the body bound `__pyDestr0 = props`, a `props` that does not exist natively;
 * - a destructured parameter with a rename or a default (`function Card({ title, size = 'm' }: P)`) declared NO props at
 *   all, so the component's body read unbound names.
 *
 * Both compiled with zero warnings and failed in `swiftc` / `kotlinc`. This pass rewrites them, before the component is
 * parsed, into the member-read form the parser already lowers: each destructured name becomes `props.key`, and a
 * default becomes `(props.key ?? <default>)` — `??` because native has one nullish value, so an omitted optional prop
 * and an explicit `null` reach the default alike.
 *
 * It follows the scopes of the file (`name-table.ts`): where a nested function or block declares a destructured name again,
 * the name stays. It refuses, with a named warning, what it cannot reproduce faithfully: a rest element, a nested pattern,
 * a computed key, or a default that reads another destructured name. Plain-Mode files never reach this pass with a
 * destructure left (the Plain pre-pass rewrites them the same way, for the same reason). The plain `{ a, b }` parameter
 * with no rename and no default is already lowered by the parser and is left untouched, unless a name in it can mean
 * something else in the compiled file (`own-names.ts`).
 */

import { collectAllIdentifierNames, lineEnd, walkRefs } from './inline-hooks'
import { applyEdits, type Edit } from './source-trace'
import { parseModule } from './module-language'
import { nameTable, type NameTable } from './name-table'
import { authorsNames } from './own-names'
import type { ComponentIR } from './types'

type Node = any

export interface PropsDestructureResult {
  readonly code: string
  readonly warnings: string[]
  /** The components whose parameter took the props apart: each of these reads is the value that was there at the start. */
  readonly takenApart: ReadonlySet<string>
}

interface Entry {
  readonly key: string
  readonly local: string
  /** What declares `local` in the pattern. */
  readonly id: Node
  /** Source text of the default, when the entry has one. */
  readonly defaultText: string | undefined
  readonly defaultNode: Node | undefined
}

const COMPONENT_NAME = /^[A-Z]/

/** Rewrite props destructuring in every component of the file; `null` when there is nothing to rewrite. `isTaken` says which names the compiler knows as something else. */
export function rewritePropsDestructuring(source: string, filename: string, isTaken: (name: string) => boolean = () => false): PropsDestructureResult | null {
  // Cheap gate: no destructuring pattern anywhere means nothing to do.
  if (!/[({,]\s*\{/.test(source) && !/(const|let)\s*\{/.test(source)) return null
  const parsed = parseModule(filename, source)
  if (parsed.errors.length > 0) return null
  const edits: Edit[] = []
  const warnings: string[] = []
  const takenApart = new Set<string>()
  const exports = exportsRead(parsed.program as Node)
  let table: NameTable | undefined
  const file = { text: source, isTaken: (name: string) => isTaken(name) || exports.has(name), names: () => (table ??= nameTable(parsed.program)) }
  for (const { name, fn } of components(parsed.program as Node)) {
    const before = edits.length
    rewriteComponent(name, fn, file, edits, warnings)
    if (edits.length > before && fn.params[0].type === 'ObjectPattern') takenApart.add(name)
  }
  if (edits.length === 0 && warnings.length === 0) return null
  return { code: edits.length > 0 ? applyEdits(source, edits) : source, warnings, takenApart }
}

/** Say in the components of the `parsed` file which of them `rewritten` found taken apart. */
export function markTakenApart(parsed: readonly ComponentIR[], rewritten: PropsDestructureResult | null): void {
  for (const c of parsed) if (rewritten?.takenApart.has(authorsNames(c.name)) === true) c.propsTakenApart = true
}

/** Top-level PascalCase functions: declarations (exported or not) and `const X = (…) => …` / function expressions. */
function components(program: Node): { name: string; fn: Node }[] {
  const out: { name: string; fn: Node }[] = []
  for (const stmt of program.body as Node[]) {
    const decl =
      (stmt.type === 'ExportNamedDeclaration' || stmt.type === 'ExportDefaultDeclaration') && stmt.declaration
        ? stmt.declaration
        : stmt
    if (decl.type === 'FunctionDeclaration' && decl.id && COMPONENT_NAME.test(decl.id.name)) {
      out.push({ name: decl.id.name, fn: decl })
    } else if (decl.type === 'VariableDeclaration') {
      for (const d of decl.declarations as Node[]) {
        const init = d.init
        if (
          d.id?.type === 'Identifier' &&
          COMPONENT_NAME.test(d.id.name) &&
          (init?.type === 'ArrowFunctionExpression' || init?.type === 'FunctionExpression')
        ) {
          out.push({ name: d.id.name, fn: init })
        }
      }
    }
  }
  return out
}

/** What the file takes from other modules, by the names that those give it (`toast` in `{ toast as notify }`, and in `T.toast` of a namespace import). */
function exportsRead(program: Node): Set<string> {
  const names = new Set<string>()
  const namespaces = new Set<string>()
  for (const { type, specifiers } of program.body as Node[]) {
    if (type !== 'ImportDeclaration') continue
    for (const { imported, local } of specifiers) {
      if (imported === undefined) namespaces.add(local.name)
      else names.add(imported.name ?? imported.value)
    }
  }
  const visit = (node: Node): void => {
    if (node === null || typeof node !== 'object') return
    if (node.type === 'MemberExpression' && namespaces.has(node.object.name)) names.add(node.property.name)
    for (const key of Object.keys(node)) visit(node[key])
  }
  if (namespaces.size > 0) visit(program.body)

  return names
}

interface ReadFile {
  readonly text: string
  /** Whether a name means something of another module, or may. */
  readonly isTaken: (name: string) => boolean
  readonly names: () => NameTable
}

function rewriteComponent(name: string, fn: Node, { text: source, isTaken, names }: ReadFile, edits: Edit[], warnings: string[]): void {
  const param = (fn.params as Node[] | undefined)?.[0]
  if (!param) return
  const statements: Node[] = fn.body?.type === 'BlockStatement' ? (fn.body.body as Node[]) : []
  const localEdits: Edit[] = []
  const allEntries: Entry[] = []
  const removed = new Set<Node>()
  let propsName: string

  if (param.type === 'ObjectPattern') {
    const entries = readPattern(param, source)
    if (typeof entries === 'string') {
      warnings.push(refusal(name, `its props parameter ${entries}`))
      return
    }
    // The plain `{ a, b }` shape is lowered by the parser directly.
    if (entries.every((e) => e.key === e.local && e.defaultText === undefined && !isTaken(e.local))) return
    const annotation = param.typeAnnotation
    if (!annotation) {
      warnings.push(refusal(name, 'its destructured props parameter has no type annotation'))
      return
    }
    propsName = freshName(fn, 'props')
    localEdits.push({ start: param.start, end: param.end, text: propsName + source.slice(annotation.start, annotation.end) })
    allEntries.push(...entries)
  } else if (param.type === 'Identifier') {
    propsName = param.name
    for (const stmt of statements) {
      const d = stmt.type === 'VariableDeclaration' && (stmt.declarations as Node[]).length === 1 ? stmt.declarations[0] : undefined
      if (d?.id?.type !== 'ObjectPattern' || d.init?.type !== 'Identifier' || d.init.name !== propsName) continue
      if (stmt.kind !== 'const') {
        warnings.push(refusal(name, `it destructures \`${propsName}\` with \`${stmt.kind}\`; only \`const\` is rewritten`))
        return
      }
      const entries = readPattern(d.id, source)
      if (typeof entries === 'string') {
        warnings.push(refusal(name, `its \`const { … } = ${propsName}\` ${entries}`))
        return
      }
      allEntries.push(...entries)
      localEdits.push({ start: stmt.start, end: lineEnd(source, stmt.end), text: '' })
      removed.add(stmt)
    }
    if (allEntries.length === 0) return
  } else {
    return
  }

  const locals = new Set(allEntries.map((e) => e.local))
  // A default that reads another destructured name would need that name substituted inside copied text.
  for (const e of allEntries) {
    if (!e.defaultNode) continue
    let mentioned: string | undefined
    walkRefs(e.defaultNode, (id, kind) => {
      if (kind !== 'binding' && locals.has(id.name)) mentioned ??= id.name as string
    })
    if (mentioned !== undefined) {
      warnings.push(refusal(name, `the default of \`${e.local}\` reads \`${mentioned}\`, another destructured prop`))
      return
    }
  }
  const texts = new Map(allEntries.map((e) => [e.id, read(propsName, e)]))
  // By its place in the text: a shorthand property has one node for its key and one for its value.
  const reads = new Map(names().references.map(({ node, declaration }) => [node.start as number, declaration === null ? undefined : texts.get(declaration.id)]))
  const refEdits: Edit[] = []
  // The removed `const { … } = props` statements are not walked: their names are the bindings being replaced.
  const scope = fn.body?.type === 'BlockStatement' ? statements.filter((st) => !removed.has(st)) : fn.body
  walkRefs(scope, (id, kind) => {
    const replacement = reads.get(id.start)
    if (replacement === undefined) return
    refEdits.push(
      kind === 'shorthand'
        ? { start: id.start, end: id.end, text: `${id.name}: ${replacement}` }
        : { start: id.start, end: id.end, text: replacement },
    )
  })
  edits.push(...localEdits, ...refEdits)
}

/** The entries of a props pattern, or the reason it cannot be rewritten. */
function readPattern(pattern: Node, source: string): Entry[] | string {
  const entries: Entry[] = []
  for (const p of pattern.properties as Node[]) {
    if (p.type === 'RestElement') return 'uses a rest element (`...rest`)'
    if (p.computed) return 'uses a computed key'
    // A native prop is a field, so its key must be a plain name.
    const key = p.key?.type === 'Identifier' ? (p.key.name as string) : undefined
    if (key === undefined) return 'uses a key that is not a plain name'
    if (p.value?.type === 'Identifier') {
      entries.push({ key, local: p.value.name, id: p.value, defaultText: undefined, defaultNode: undefined })
    } else if (p.value?.type === 'AssignmentPattern' && p.value.left?.type === 'Identifier') {
      const right = p.value.right
      entries.push({ key, local: p.value.left.name, id: p.value.left, defaultText: source.slice(right.start, right.end), defaultNode: right })
    } else {
      return `destructures \`${key}\` into a nested pattern`
    }
  }
  return entries.length > 0 ? entries : 'is empty'
}

/**
 * Defaults that bind looser than `??` (or cannot stand beside it): `a ?? c ? x : y` is `(a ?? c) ? x : y`, and `??`
 * mixed with `||` / `&&` without parentheses is a syntax error (#5208).
 */
const LOOSER_THAN_COALESCE = new Set([
  'ConditionalExpression',
  'LogicalExpression',
  'AssignmentExpression',
  'SequenceExpression',
  'ArrowFunctionExpression',
  'YieldExpression',
])

function read(propsName: string, e: Entry): string {
  const access = `${propsName}.${e.key}`
  if (e.defaultText === undefined) return access
  const grouped = LOOSER_THAN_COALESCE.has(e.defaultNode?.type as string) ? `(${e.defaultText})` : e.defaultText

  return `(${access} ?? ${grouped})`
}

function freshName(fn: Node, base: string): string {
  const taken = collectAllIdentifierNames(fn)
  if (!taken.has(base)) return base
  for (let i = 1; ; i++) if (!taken.has(`${base}${i}`)) return `${base}${i}`
}

function refusal(component: string, reason: string): string {
  return (
    `Component ${component}: props destructuring was not lowered to native — ${reason}. ` +
    'Read the props off the parameter instead (`props.title`, `props.size ?? \'m\'`).'
  )
}
