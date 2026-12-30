// `r['name']` and `r[KEY]`. On the web they are `r.name`. Natively a type has fixed fields and no subscript, so a key that is
// known when the code is compiled becomes the field, and any other key is reported. A `Record`, a list and a text keep the
// subscript: they have one.

import { forEachExpr } from './expr-walk'
import { type InferenceCtx, inferType, unwrapOptionalType } from './infer-type'
import { placeOf } from './parsed-binding'
import { staticPropKey, unwrapTypeLayers } from './plugin-ast'
import type { ExprIR, TypeIR } from './types'
import { chainRoot } from './write-sites'

// oxc's ESTree output, read structurally.
// oxlint-disable-next-line typescript/no-explicit-any
type Node = any
type IndexRead = Extract<ExprIR, { kind: 'index' }>
type FieldRead = Extract<ExprIR, { kind: 'member' }>

/** What each `const` of a file is set to, by the place of its name. */
const constants = new WeakMap<object, ReadonlyMap<number, Node>>()

function constantsOf(program: Node): ReadonlyMap<number, Node> {
  const known = constants.get(program)
  if (known !== undefined) return known
  const found = new Map<number, Node>()
  const visit = (node: Node): void => {
    if (node === null || typeof node !== 'object') return
    if (node.type === 'VariableDeclaration' && node.kind === 'const') {
      for (const { id, init } of node.declarations as Node[]) if (id.type === 'Identifier' && init != null) found.set(id.start, init)
    }
    for (const part of Object.values(node)) visit(part)
  }
  visit(program)
  constants.set(program, found)

  return found
}

/** What a name stands for when it is a `const` of this file; the node itself when it is anything else. */
function valueOf(written: Node, program: Node): Node {
  const node = unwrapTypeLayers(written)
  const place = node?.type === 'Identifier' ? placeOf(node) : undefined
  const at = place === undefined || 'made' in place ? undefined : place.declaration?.id.start
  const value = at === undefined ? undefined : constantsOf(program).get(at)

  return value === undefined ? node : valueOf(value, program)
}

/** The text of a key that is known when the code is compiled: `'name'`, `KEY`, `KEYS.name`. */
export function knownKey(written: Node, program: Node): string | undefined {
  const key = valueOf(written, program)
  if (key?.type === 'MemberExpression') {
    const name = key.computed === true ? knownKey(key.property, program) : (key.property.name as string)
    const holder = valueOf(key.object, program)
    const field = holder?.type === 'ObjectExpression' ? (holder.properties as Node[]).findLast((prop) => prop.type === 'SpreadElement' || staticPropKey(prop) === name) : undefined

    return field?.type === 'Property' ? knownKey(field.value, program) : undefined
  }
  if (key?.type !== 'TemplateLiteral' && typeof key?.value !== 'string') return undefined

  return staticPropKey({ type: 'Property', computed: true, key })
}

/** `r[KEY]` as the read of a field and the type of it, when `r` has a field of that name. */
export function keyedField(e: IndexRead, ctx: InferenceCtx): { read: FieldRead; type: TypeIR } | undefined {
  if (e.key === undefined || !(hasFields(e.object, ctx) || (e.key === 'length' && hasLength(e.object, ctx)))) return undefined
  const read: FieldRead = { kind: 'member', object: e.object, property: e.key, ...(e.optional === true ? { optional: true } : {}) }
  const type = inferType(read, ctx)

  return type.kind === 'unknown' ? undefined : { read, type }
}

function hasLength(object: ExprIR, ctx: InferenceCtx): boolean {
  const { kind } = unwrapOptionalType(inferType(object, ctx))

  return kind === 'array' || kind === 'string'
}

/** Whether the type of `object` has fixed fields, or it is the props of a component. */
function hasFields(object: ExprIR, ctx: InferenceCtx): boolean {
  if (object.kind === 'identifier' && object.name === ctx.propsParamName) return true
  const type = unwrapOptionalType(inferType(object, ctx))
  if (type.kind === 'unknown') return object.kind === 'identifier' && ctx.objectLocals.has(object.name)

  return isFieldsType(type, ctx)
}

function isFieldsType(type: TypeIR, ctx: InferenceCtx): boolean {
  return type.kind === 'object' || (type.kind === 'typeRef' && ctx.structs.has(type.name))
}

/** Whether something in a node is read by a known key. Asked once for each node: few files have such a read. */
const holding = new WeakMap<object, boolean>()

function holdsKey(node: object): boolean {
  const known = holding.get(node)
  if (known !== undefined) return known
  holding.set(node, false)
  let holds = isKeyed(node)
  for (const part of Object.values(node)) if (part !== null && typeof part === 'object') holds = holdsKey(part as object) || holds
  holding.set(node, holds)

  return holds
}

const isKeyed = (node: object): node is IndexRead => (node as Partial<IndexRead>).kind === 'index' && (node as IndexRead).key !== undefined

/** The names that a node declares for what is inside it. */
function declaredBy(node: object): readonly string[] {
  const { kind, params, item, stmt } = node as { kind?: unknown; params?: readonly (string | { name?: string })[]; item?: string; stmt?: { name?: string } }
  if ((kind === 'arrow' || kind === 'function') && Array.isArray(params)) return params.map((param) => (typeof param === 'string' ? param : (param.name ?? '')))
  if (kind === 'for-of' || kind === 'for-range') return [item ?? '']

  return kind === 'let' && stmt?.name !== undefined ? [stmt.name] : []
}

/**
 * Makes each `r[KEY]` in `node` the read of the field, where `r` has a field of that name. In place, before anything asks
 * what the code reads or tests: `if (r['nick'] === undefined) return` narrows as `r.nick` does. A name that `node` itself
 * declares has no type yet, so its reads wait until the emitter comes to them.
 */
export function nameFields(node: object, ctx: InferenceCtx, outer: readonly string[] = []): void {
  if (!holdsKey(node)) return
  const names = [...outer, ...declaredBy(node)]
  for (const part of Object.values(node) as unknown[]) {
    if (part === null || typeof part !== 'object') continue
    nameFields(part, ctx, names)
    const { kind, name } = part as { kind?: unknown; name?: unknown }
    if (Array.isArray(node) && (kind === 'let' || kind === 'declare') && typeof name === 'string') names.push(name)
  }
  if (!isKeyed(node)) return
  const root = chainRoot(node.object)
  const field = root.kind === 'identifier' && names.includes(root.name) ? undefined : keyedField(node, ctx)
  if (field !== undefined) turnInto(node, field.read)
}

/** `node` becomes `next` and stays the same object: what the parser noted about it still holds. */
function turnInto(node: IndexRead, next: FieldRead): void {
  for (const name of Object.keys(node)) Reflect.deleteProperty(node, name)
  Object.assign(node, next)
}

/** Reports a read or a write of `r[key]` that is no field: the key is only known when the app runs, or no field has that name. */
export function reportUnknownKey(e: IndexRead, ctx: InferenceCtx, warnings: string[]): void {
  if (!hasFields(e.object, ctx)) return
  const key = e.key === undefined ? 'with a key that is only known when the app runs' : `with '${e.key}', a key its type does not have`
  const message = `A value with fixed fields is read ${key} (\`r[key]\`). A type of Swift or Kotlin has no form of that, so it does not build. Name the field (\`key === 'name' ? r.name : r.label\`), or give the value the type \`Record<string, T>\`.`
  if (!warnings.includes(message)) warnings.push(message)
}

/** `nameFields` for a function that gets rows of a list and is read apart from it: `by={(row) => row['id']}`, a comparator. */
export function nameRowFields(rows: ExprIR, callback: Extract<ExprIR, { kind: 'arrow' }>, ctx: InferenceCtx, warnings: string[]): void {
  const reads: IndexRead[] = []
  forEachExpr(callback.body, (part) => {
    if (part.kind === 'index' && part.object.kind === 'identifier' && callback.params.includes(part.object.name)) reads.push(part)
  })
  const type = reads.length === 0 ? undefined : unwrapOptionalType(inferType(rows, ctx))
  if (type?.kind !== 'array') return
  const inside: InferenceCtx = { ...ctx, locals: new Map([...ctx.locals, ...callback.params.map((name) => [name, type.element] as const)]) }
  nameFields(callback.body, inside)
  for (const read of reads) if (read.kind === 'index') reportUnknownKey(read, inside, warnings)
}
