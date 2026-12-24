// Which calls of an app run a function, which hand it on, and what an object is given by its methods: read once per app.

import { isFunctionNode, namesBoundBy, walkFree } from './request-scope'
import { attributeValue, nameValue } from './route-props'
import { appOf, both, declaredAt, exportHome, factsOf, identityOf, keyName, list, plainValue, readName, returnedBy, type AnyNode, type AppFacts, type Held, type Known, type Lists, type Reached, type RouteSource } from './route-source'
import { bindingIn, valueOf } from './route-value'

/** The function a call of `it` runs with the call's arguments. */
export const runBy = (it: Known): AnyNode | undefined =>
  it.made !== undefined ? undefined : it.node.type.startsWith('Class') ? (list((it.node.body as AnyNode).body).find((m) => m.kind === 'constructor')?.value as AnyNode | undefined) : it.node

/** `f(a)`, and what `f.call(it, a)`, `f.apply(it, [a])` and `f.bind(it, a)` stand for. */
export function writtenCall(call: AnyNode): { readonly callee: AnyNode; readonly args: readonly AnyNode[] } {
  const callee = plainValue(call.callee as AnyNode)!
  const args = list(call.arguments)
  const object = callee.type === 'MemberExpression' ? plainValue(callee.object as AnyNode)! : undefined
  // `Reflect.apply(f, it, args)`
  if (object?.type === 'Identifier' && object.name === 'Reflect') return { callee, args }
  const method = callee.type === 'MemberExpression' ? readName(callee) : undefined
  if (method !== 'call' && method !== 'apply' && method !== 'bind') return { callee, args }
  const given = args.slice(1)

  return { callee: object!, args: method === 'apply' ? given.map((argument) => ({ type: 'SpreadElement', argument, start: argument.start!, end: argument.end! })) : given }
}

/** Whether calling `it` can run any function: a package or the platform gives back what it was given (`all.get(kind)`). */
const isGivenBack = (it: Known): boolean => it.made === 'package' && (it.node.type === 'CallExpression' || it.node.type === 'NewExpression')

interface MethodCall extends Reached {
  readonly method: string | undefined
  /** What the method belongs to: see `ownersOf`. */
  readonly of: readonly string[] | undefined
}

interface Assigned extends Held, Reached {
  /** The object: see `MethodCall`. */
  readonly of: readonly string[] | undefined
}

interface CallIndex {
  /** By function: the calls that run it, and those that are given it. */
  readonly byFunction: Lists<string, Reached>
  /** The calls of a member of something that is not said, by its name; and of a variable that is not. */
  readonly byName: Lists<string, Reached>
  readonly ofUnknown: readonly Reached[]
  /** Those of them that call a member by a key only known at run time. */
  readonly ofUnknownMember: readonly Reached[]
  /** The answers of `isHandedAround`. */
  readonly handedAround: WeakMap<AnyNode, boolean>
  /** The names a function is held under. */
  readonly names: Lists<string, string>
  readonly methods: ByOwner<MethodCall>
  readonly handedOut: ReadonlySet<string>
  /** What is given to an object that exists. */
  readonly assigned: ByOwner<Assigned>
}

/** By what an object is known by; under undefined, those of an object that can be any. */
type ByOwner<T> = Lists<string | undefined, T>

function byOwner<T extends { readonly of: readonly string[] | undefined }>(all: readonly T[]): ByOwner<T> {
  const out = new Map<string | undefined, T[]>()
  for (const one of all) {
    for (const owner of one.of ?? [undefined]) {
      const own = out.get(owner)
      if (own === undefined) out.set(owner, [one])
      else own.push(one)
    }
  }

  return out
}

const ownedBy = <T>(all: ByOwner<T>, owners: readonly (string | undefined)[]): readonly T[] => [...new Set(owners.flatMap((owner) => all.get(owner) ?? []))]

/** An index goes with the facts of its app. */
const indexes = new WeakMap<object, CallIndex>()

const indexOf = (file: RouteSource): CallIndex => indexOfApp(appOf(file))

function indexOfApp(app: AppFacts): CallIndex {
  let index = indexes.get(app)
  if (index === undefined) indexes.set(app, (index = app.parts === undefined ? readCalls(app) : joined(...(app.parts.map(indexOfApp) as [CallIndex, CallIndex]))))

  return index
}

const joined = (a: CallIndex, b: CallIndex): CallIndex => ({
  byFunction: both(a.byFunction, b.byFunction),
  byName: both(a.byName, b.byName),
  ofUnknown: [...a.ofUnknown, ...b.ofUnknown],
  ofUnknownMember: [...a.ofUnknownMember, ...b.ofUnknownMember],
  handedAround: new WeakMap(),
  names: both(a.names, b.names),
  methods: both(a.methods, b.methods),
  handedOut: new Set([...a.handedOut, ...b.handedOut]),
  assigned: both(a.assigned, b.assigned),
})

const functionsIn = (value: AnyNode, file: RouteSource): readonly Known[] => (valueOf(value, file) ?? []).filter((it) => it.made === undefined && isFunctionNode(it.node))

function readCalls(app: AppFacts): CallIndex {
  const { calls } = app
  const byFunction = new Map<string, Set<Reached>>()
  const byName = new Map<string, Reached[]>()
  const ofUnknown: Reached[] = []
  const names = new Map<string, Set<string>>()
  const add = <T>(map: Map<string, Set<T>>, key: string, value: T): void => void (map.get(key) ?? map.set(key, new Set()).get(key)!).add(value)
  for (const call of calls) {
    const { node, file } = call
    const { callee, args } = writtenCall(node)
    const callees = valueOf(callee, file)
    const name = memberName(callee, file)
    for (const it of callees ?? []) if (runBy(it) !== undefined) add(byFunction, identityOf({ node: runBy(it)!, file: it.file }), call)
    for (const arg of args) for (const it of functionsIn(arg, file)) add(byFunction, identityOf(it), call)
    if (callees === undefined && name !== undefined) listAt(byName, name).push(call)
    else if (callees === undefined || callees.some(isGivenBack)) ofUnknown.push(call)
  }
  const held = app.files.flatMap((file) => factsOf(file).held.map((one) => ({ ...one, node: one.value, file })))
  for (const one of held) if (one.name !== undefined) for (const it of functionsIn(one.value, one.file)) add(names, identityOf(it), one.name)
  const methods = calls.flatMap((call): MethodCall[] => {
    const callee = plainValue(call.node.callee as AnyNode)!

    return callee.type === 'MemberExpression' && list(call.node.arguments).length > 0 ? [{ ...call, method: readName(callee), of: ownersOf(callee.object as AnyNode, call.file) }] : []
  })

  const assigned = held.flatMap((one) => (one.to === undefined ? [] : [{ ...one, of: ownersOf(one.to, one.file) }]))

  const ofUnknownMember = ofUnknown.filter(({ node }) => writtenCall(node).callee.type === 'MemberExpression')

  return { byFunction: asLists(byFunction), byName, ofUnknown, ofUnknownMember, handedAround: new WeakMap(), names: asLists(names), methods: byOwner(methods), handedOut: readHandedOut(app), assigned: byOwner(assigned) }
}

const asLists = <T>(sets: ReadonlyMap<string, ReadonlySet<T>>): Lists<string, T> => new Map([...sets].map(([key, set]) => [key, [...set]]))

/**
 * The calls of reached code, in their order, by what they can run: a parameter is compared with the calls that can be of
 * its function, and not with all. The lists grow as more code is reached.
 */
export class ReachedCalls {
  readonly all: Reached[] = []
  private readonly byFunction = new Map<string, Reached[]>()
  private readonly byName = new Map<string, Reached[]>()
  /** Those that do not say what they run, not even by a member's name. */
  private readonly unnamed: Reached[] = []
  private readonly apps = new Set<CallIndex>()

  add(call: Reached): void {
    const { node, file } = call
    const { callee, args } = writtenCall(node)
    const callees = valueOf(callee, file)
    const name = callees === undefined ? memberName(callee, file) : undefined
    const run = (callees ?? []).flatMap((it) => (runBy(it) === undefined ? [] : [identityOf({ node: runBy(it)!, file: it.file })]))
    const given = args.flatMap((arg) => functionsIn(arg, file).map(identityOf))
    this.all.push(call)
    this.apps.add(indexOf(file))
    for (const key of new Set([...run, ...given])) listAt(this.byFunction, key).push(call)
    if (name !== undefined) listAt(this.byName, name).push(call)
    else if (callees === undefined) this.unnamed.push(call)
  }

  /** The calls that can run `fn` or are given it; `isPassed`: a function of the app has it, under a name of its own. */
  of(fn: AnyNode, file: RouteSource, isPassed: boolean): readonly (readonly Reached[])[] {
    const key = identityOf({ node: fn, file })
    const names = new Set([indexOf(file), ...this.apps].flatMap((index) => [...(index.names.get(key) ?? [])]))

    return [listAt(this.byFunction, key), ...[...names].map((name) => listAt(this.byName, name)), ...(isPassed ? [this.unnamed] : [])]
  }
}

function listAt(map: Map<string, Reached[]>, key: string): Reached[] {
  let calls = map.get(key)
  if (calls === undefined) map.set(key, (calls = []))

  return calls
}

/** The calls of the app that run `fn` or are given it. */
export function callsOf(fn: AnyNode, file: RouteSource): readonly Reached[] {
  const { byFunction, byName, names } = indexOf(file)
  const key = identityOf({ node: fn, file })

  return [...(byFunction.get(key) ?? []), ...[...(names.get(key) ?? [])].flatMap((name) => byName.get(name) ?? [])]
}

/** The calls of the app that can run `fn` without a name of it: `check(to)` of a parameter, `handlers[kind]()`. */
export function callsOfUnknown(fn: AnyNode, file: RouteSource): readonly Reached[] {
  const { ofUnknown, ofUnknownMember, handedAround } = indexOf(file)
  let is = handedAround.get(fn)
  if (is === undefined) handedAround.set(fn, (is = isHandedAround(fn, file)))

  return is ? ofUnknown : ofUnknownMember
}

/** What a file does with its names and functions, other than calling them. */
interface Uses {
  readonly names: ReadonlySet<string>
  /** Its functions that no variable and no member names. */
  readonly loose: ReadonlySet<AnyNode>
  readonly nameOf: ReadonlyMap<AnyNode, string>
  /** A name, and another one for the same: `import { a as b }`, `export { a as b }`, `const { a: b } = it`. */
  readonly also: readonly (readonly [string, string])[]
}

const uses = new WeakMap<RouteSource, Uses>()

function usesOf(file: RouteSource): Uses {
  let own = uses.get(file)
  if (own === undefined) uses.set(file, (own = readUses(file)))

  return own
}

const nameOfSpecifier = (at: unknown): string => (at as { name?: string; value?: string }).name ?? (at as { value?: string }).value ?? 'default'

/** The names a pattern gives the members it takes. */
const renamedBy = (pattern: AnyNode): [string, string][] => list(pattern.properties).flatMap((p) => [...namesBoundBy((p.value ?? p.argument) as AnyNode)].map((local): [string, string] => [p.type === 'RestElement' ? local : (keyName(p) ?? local), local]))

/** The names an export gives what the file declares. */
function renamedByExport(st: AnyNode): [string, string][] {
  if (!st.type.startsWith('Export')) return []
  const declaration = st.declaration as (AnyNode & { readonly name?: string }) | null | undefined
  const own = (declaration?.id as { readonly name?: string } | null | undefined)?.name ?? declaration?.name
  const named = list(st.specifiers).map((sp): [string, string] => [nameOfSpecifier(sp.local), nameOfSpecifier(sp.exported)])

  return st.type === 'ExportDefaultDeclaration' && own !== undefined ? [[own, 'default']] : named
}

/** The value a declaration or a member names. */
function namedBy(node: AnyNode): readonly [AnyNode | undefined, string | undefined] | undefined {
  if (node.type === 'FunctionDeclaration') return [node, (node.id as { name?: string } | null)?.name]
  if (node.type === 'VariableDeclarator') return [plainValue(node.init as AnyNode | null), (node.id as { name?: string }).name]

  return /^(?:Property|MethodDefinition|PropertyDefinition)$/.test(node.type) ? [plainValue(node.value as AnyNode | null), keyName(node)] : undefined
}

function readUses({ program, imported }: RouteSource): Uses {
  const names = new Set<string>()
  const loose = new Set<AnyNode>()
  const nameOf = new Map<AnyNode, string>()
  const also = [...imported].map(([local, from]): [string, string] => [from.name, local])
  const called = new Set<AnyNode | undefined>()
  const enter = (node: AnyNode): boolean => {
    const [value, name] = namedBy(node) ?? []
    if (value !== undefined && name !== undefined) nameOf.set(value, name)
    if (node.type === 'VariableDeclarator' && (node.id as AnyNode).type === 'ObjectPattern') also.push(...renamedBy(node.id as AnyNode))
    if (node.type === 'CallExpression' || node.type === 'NewExpression') called.add(plainValue(node.callee as AnyNode))
    if (called.has(node)) return true
    if (node.type === 'Identifier') names.add(node.name as string)
    if (node.type === 'MemberExpression') names.add(readName(node) ?? '')
    if (isFunctionNode(node) && !nameOf.has(node)) loose.add(node)

    return true
  }
  for (const st of list(program.body)) {
    also.push(...renamedByExport(st))
    walkFree(st, () => {}, enter)
  }

  return { names, loose, nameOf, also }
}

/** Whether the app does more with `fn` than calling it: a list, a map or a variable has it, another function is given it. */
function isHandedAround(fn: AnyNode, file: RouteSource): boolean {
  const own = usesOf(file)
  if (own.loose.has(fn)) return true
  const app = appOf(file).files.map(usesOf)
  const names = new Set([own.nameOf.get(fn) ?? '', ...(indexOf(file).names.get(identityOf({ node: fn, file })) ?? [])])
  for (let known = 0; known < names.size; ) {
    known = names.size
    for (const { also } of app) for (const [from, to] of also) if (names.has(from)) names.add(to)
  }

  return app.some((one) => [...names].some((name) => one.names.has(name)))
}

/** The member a callee is: `api.save`, or `save` of `const { save } = api` and `const save = api.save`. */
export function memberName(callee: AnyNode, file: RouteSource): string | undefined {
  if (callee.type === 'MemberExpression') return readName(callee)
  if (callee.type !== 'Identifier') return undefined
  const name = callee.name as string
  const own = declaredAt(name, callee, file)
  if (own === undefined) return undefined
  const patterns = own.parameter ? list(own.node.params).map((p) => (p.type === 'AssignmentPattern' ? (p.left as AnyNode) : p)) : [own.node.id as AnyNode]
  const key = patterns.map((p) => (p?.type === 'ObjectPattern' ? bindingIn(p, name)?.keys.at(-1) : undefined)).find((k) => k !== undefined)
  const init = own.parameter ? undefined : plainValue(own.node.init as AnyNode | null | undefined)

  return key ?? (init?.type === 'MemberExpression' ? readName(init) : undefined)
}

/** What `node` is known by: its value, and its declaration or its name; undefined for one that can be any. */
function ownersOf(node: AnyNode, file: RouteSource): readonly string[] | undefined {
  const values = (valueOf(node, file) ?? []).flatMap((it) => (it.from !== undefined ? [`${it.from.module} ${it.from.name}`] : [it.node.type === 'Identifier' ? `global ${it.node.name}` : identityOf(it)]))
  const own = ownerOf(node, file)
  const all = own === undefined ? values : [own, ...values]

  return all.length === 0 ? undefined : all
}

/** The declaration of a variable, or the name of a member or a global; undefined for a value that can be any of them. */
function ownerOf(node: AnyNode, file: RouteSource, seen: Set<AnyNode> = new Set()): string | undefined {
  const at = plainValue(node)
  switch (at?.type) {
    // `this.all[kind]`, `(this.all[kind] ??= [])`, `all.get(kind)`: what is in it counts as in what holds it.
    case 'AssignmentExpression':
      return ownerOf(at.left as AnyNode, file, seen)
    case 'CallExpression':
      return heldIn(plainValue(at.callee as AnyNode)!, file, seen)
    case 'MemberExpression':
      return readName(at) ?? ownerOf(at.object as AnyNode, file, seen)
    case 'Identifier':
      return ownerOfVariable(at, file, seen)
    default:
      return undefined
  }
}

function ownerOfVariable(node: AnyNode, file: RouteSource, seen: Set<AnyNode>): string | undefined {
  const name = node.name as string
  const own = declaredAt(name, node, file)
  if (own?.parameter === true) return undefined
  const from = file.imported.get(name)
  if (own === undefined && from === undefined) return `global ${name}`
  const home = own !== undefined ? { node: own.node, file } : exportHome(from!, file).home
  const alias = plainValue(home?.node.init as AnyNode | null | undefined)
  if ((alias?.type === 'MemberExpression' || alias?.type === 'Identifier') && !seen.has(alias)) return ownerOf(alias, home!.file, seen.add(alias))

  return home === undefined ? `${from?.module} ${from?.name}` : identityOf(home)
}

const heldIn = (callee: AnyNode, file: RouteSource, seen: Set<AnyNode>): string | undefined => (callee.type === 'MemberExpression' && /^(?:get|at)$/.test(readName(callee) ?? '') ? ownerOf(callee.object as AnyNode, file, seen) : undefined)

/** The calls of methods of `to`, a variable or a member, anywhere in the app: `handlers.push(f)`, `current.set(f)`. */
export function givenTo(to: AnyNode, file: RouteSource, isGiving: (method: string | undefined) => boolean): readonly Reached[] {
  const own = ownersOf(to, file)

  return own === undefined ? [] : ownedBy(indexOf(file).methods, own).filter(({ method }) => isGiving(method))
}

/** The calls of methods of an object that can be any, so `to` too. They are the same for every `to` of an app. */
export function givenToUnknown(to: AnyNode, file: RouteSource, isGiving: (method: string | undefined) => boolean): readonly Reached[] {
  return ownersOf(to, file) === undefined ? [] : (indexOf(file).methods.get(undefined) ?? []).filter(({ method }) => isGiving(method))
}

/** What a variable or a member is given by assignments to its members: `handlers[kind] = f`, `client.onError = f`. */
export function assignedTo(to: AnyNode, file: RouteSource): readonly Assigned[] {
  const own = ownersOf(to, file)

  return own === undefined ? [] : ownedBy(indexOf(file).assigned, own)
}

/** What the app gives the global object under a name: `globalThis.check = f`. */
export const givenToGlobal = (name: string, file: RouteSource): readonly Assigned[] => ownedBy(indexOf(file).assigned, GLOBAL).filter((one) => one.name === name)

const GLOBAL = ['globalThis', 'window', 'self', 'global'].map((name) => `global ${name}`)

/** Whether a package or the platform has `fn`, and calls it with what is theirs. */
export const isHandedOut = (fn: AnyNode, file: RouteSource): boolean => indexOf(file).handedOut.has(identityOf({ node: fn, file }))

/** Whether another file can name `fn`: its own exports it, or something holds it. */
export function isNamedElsewhere(fn: AnyNode, file: RouteSource): boolean {
  if (indexOf(file).names.has(identityOf({ node: fn, file }))) return true
  const own = [...file.declared].find(([, node]) => node === fn || plainValue(node.init as AnyNode | null | undefined) === fn)?.[0]

  return list(file.program.body).some((st) => {
    if (!st.type.startsWith('Export')) return false
    const names = [st.declaration as AnyNode | null | undefined, ...list(st.specifiers).map((sp) => sp.local as AnyNode)].map((at) => (at?.type === 'Identifier' ? at.name : undefined))

    return (st.start! <= fn.start! && st.end! >= fn.end!) || (own !== undefined && names.includes(own))
  })
}

/** Every function in what a package is given: itself, a member of an object, what another one answers. */
function handOut(value: AnyNode | null | undefined, file: RouteSource, out: Set<string>, seen: Set<AnyNode>): void {
  const node = plainValue(value)
  if (node === undefined || seen.has(node)) return
  seen.add(node)
  for (const it of valueOf(node, file) ?? []) {
    if (it.made !== undefined) continue
    if (isFunctionNode(it.node)) {
      out.add(identityOf(it))
      for (const answer of returnedBy(it.node)) handOut(answer, it.file, out, seen)
    } else if (it.node.type === 'ArrayExpression') for (const element of list(it.node.elements)) handOut(element?.type === 'SpreadElement' ? (element.argument as AnyNode) : element, it.file, out, seen)
    else if (it.node.type === 'ObjectExpression') for (const p of list(it.node.properties)) handOut((p.type === 'SpreadElement' ? p.argument : p.value) as AnyNode, it.file, out, seen)
  }
}

const isPackageOnly = (value: AnyNode, file: RouteSource): boolean => valueOf(value, file)?.every((it) => it.made === 'package') === true

function readHandedOut({ calls, elements }: AppFacts): Set<string> {
  const out = new Set<string>()
  const seen = new Set<AnyNode>()
  for (const { node, file } of calls) if (isPackageOnly(node.callee as AnyNode, file)) for (const arg of list(node.arguments)) handOut(arg.type === 'SpreadElement' ? (arg.argument as AnyNode) : arg, file, out, seen)
  for (const { node, file } of elements) {
    const opening = node.openingElement as AnyNode
    const tag = nameValue(opening.name as AnyNode)
    if (tag !== undefined && !isPackageOnly(tag, file)) continue
    for (const attribute of list(opening.attributes)) handOut(attribute.type === 'JSXSpreadAttribute' ? (attribute.argument as AnyNode) : attributeValue(attribute), file, out, seen)
    for (const child of list(node.children)) handOut(attributeValue({ type: 'JSXAttribute', value: child }), file, out, seen)
  }

  return out
}
