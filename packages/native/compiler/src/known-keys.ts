// `r['name']` and `r[KEY]`. On the web they are `r.name`. Natively a type has fixed fields and no subscript, so a key that is
// known when the code is compiled becomes the field, and any other key is reported. A `Record`, a list and a text keep the
// subscript: they have one.

import { constInitializer, frozenLiteral } from './const-type'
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

interface Variable {
  readonly declarator: Node
  readonly isConst: boolean
}

/** Each variable of a file that starts with a value (`KEY = 'name'`), by the place of its name. */
const variables = new WeakMap<object, ReadonlyMap<number, Variable>>()

function variablesOf(program: Node): ReadonlyMap<number, Variable> {
  const known = variables.get(program)
  if (known !== undefined) return known
  const found = new Map<number, Variable>()
  const visit = (node: Node): void => {
    if (node === null || typeof node !== 'object') return
    if (node.type === 'VariableDeclaration') {
      for (const one of node.declarations as Node[]) {
        if (one.id.type === 'Identifier' && one.init != null) found.set(one.id.start, { declarator: one, isConst: node.kind === 'const' })
      }
    }
    for (const part of Object.values(node)) visit(part)
  }
  visit(program)
  variables.set(program, found)

  return found
}

/** The variable that the name `node` stands for, in this file. */
function variableOf(node: Node, program: Node): Variable | undefined {
  const place = placeOf(node)
  const at = place === undefined || 'made' in place ? undefined : place.declaration?.id.start

  return at === undefined ? undefined : variablesOf(program).get(at)
}

/** What was followed so far: `const a = b; const b = a` ends. */
type Followed = ReadonlySet<Node>

/** `written` without the layers that only say a type, through the names of `const`s, and the declarations on the way. */
function valueOf(written: Node, program: Node, followed: Followed): { readonly node: Node; readonly through: readonly Node[] } {
  const through: Node[] = []
  let node = unwrapTypeLayers(written)
  while (node?.type === 'Identifier') {
    const next = variableOf(node, program)
    if (next?.isConst !== true || followed.has(next.declarator) || through.includes(next.declarator)) break
    through.push(next.declarator)
    node = unwrapTypeLayers(next.declarator.init)
  }

  return { node, through }
}

/** The text of the field `name` in a type that allows no other: `{ first: 'name' }`. */
function onlyText(type: Node, name: string): string | undefined {
  const members = type?.type === 'TSTypeLiteral' ? (type.members as Node[]) : []
  const field = members.find((m) => m.type === 'TSPropertySignature' && m.computed !== true && (m.key.name ?? m.key.value) === name)
  const text = field?.typeAnnotation?.typeAnnotation

  return text?.type === 'TSLiteralType' && typeof text.literal.value === 'string' ? (text.literal.value as string) : undefined
}

/**
 * The text that the field `name` of a constant object always has. A `const` holds the same object for ever, but its fields
 * can be written: `as const`, `Object.freeze(…)` and a type that allows one text say that they are not.
 */
function constantField(object: Node, name: string, program: Node, followed: Followed): string | undefined {
  const { through } = valueOf(object, program, followed)
  const type = through.map((one) => one.id.typeAnnotation?.typeAnnotation).find((one) => one != null)
  const text = onlyText(type, name)
  if (text !== undefined) return text
  const init = through.at(-1)?.init ?? object
  const { node, literal } = constInitializer(init)
  const fields = unwrapTypeLayers(frozenLiteral(unwrapTypeLayers(init))) ?? (literal && type === undefined ? node : undefined)
  if (fields?.type !== 'ObjectExpression') return undefined
  const field = (fields.properties as Node[]).findLast((prop) => prop.type === 'SpreadElement' || staticPropKey(prop) === name)

  return field?.type === 'Property' ? knownKey(field.value, program, new Set([...followed, ...through])) : undefined
}

/** The text of a key that is known when the code is compiled: `'name'`, `KEY`, `KEYS.name`. */
export function knownKey(written: Node, program: Node, followed: Followed = new Set()): string | undefined {
  const { node: key, through } = valueOf(written, program, followed)
  if (key?.type === 'MemberExpression') {
    const inside = new Set([...followed, ...through])
    const name = key.computed === true ? knownKey(key.property, program, inside) : (key.property.name as string)

    return name === undefined ? undefined : constantField(key.object, name, program, inside)
  }
  if (key?.type !== 'TemplateLiteral' && typeof key?.value !== 'string') return undefined

  return staticPropKey({ type: 'Property', computed: true, key })
}

/**
 * The names of the fields of an object whose type nobody wrote: `const LIMITS = { min: 1, max: 9 }`, or a field of it. Its
 * native type is made from the literal, so it has these fields and no subscript. Undefined for everything else.
 */
export function literalFields(object: Node, program: Node): ReadonlySet<string> | undefined {
  const names = literalOf(object, program, new Set())?.properties.map((prop: Node) => staticPropKey(prop)) as (string | undefined)[] | undefined

  return names === undefined || names.includes(undefined) ? undefined : new Set(names as string[])
}

/** The object literal that a variable without a type of its own starts with, or a field of one. */
function literalOf(written: Node, program: Node, followed: Followed): Node | undefined {
  const { node } = constInitializer(written)
  if (node?.type === 'ObjectExpression') return node
  if (node?.type === 'MemberExpression') {
    const name = node.computed === true ? knownKey(node.property, program) : (node.property.name as string)
    const field = (literalOf(node.object, program, followed)?.properties as Node[] | undefined)?.findLast((prop) => staticPropKey(prop) === name)

    return name === undefined || field === undefined ? undefined : literalOf(field.value, program, followed)
  }
  const declarator = node?.type === 'Identifier' ? variableOf(node, program)?.declarator : undefined
  if (declarator === undefined || declarator.id.typeAnnotation != null || followed.has(declarator)) return undefined

  return literalOf(declarator.init, program, new Set([...followed, declarator]))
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

/** Reports a read or a write of `r[key]` that is no field: the key is not known here (a constant of another file is not), or no field has that name. */
export function reportUnknownKey(e: IndexRead, ctx: InferenceCtx, warnings: string[]): void {
  if (e.ofLiteral !== true && !hasFields(e.object, ctx)) return
  const key = e.key === undefined ? 'with a key that is not known when this file is compiled' : `with '${e.key}', a key its type does not have`
  const message = `A value with fixed fields is read ${key} (\`r[key]\`). A type of Swift or Kotlin has no form of that, so it does not build. Name the field (\`key === 'name' ? r.name : r.label\`), or give the value the type \`Record<string, T>\` and read it with a fallback (\`r[key] ?? other\`).`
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
