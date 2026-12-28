// What the source says an expression stands for, across the app's files: the function a callee calls, the object a
// variable holds, the export of a package under any name.
//
// An answer is exact or there is none (`undefined`): a parameter, a variable that is assigned again, a member another
// place assigns, a key only known at run time. The caller then follows where the value comes from (`route-follow.ts`).

import { activeRegistries } from './active-registries'
import type { ExportRole } from './export-roles'
import { isFunctionNode, namesBoundBy } from './request-scope'
import { appOf, declaredAt, exportHome, exportOf, factsOf, givenLater, HOLDS_DATA, identityOf, importedModule, isGlob, keyName, list, plainParameter, plainValue, readName, returnedBy, type AnyNode, type ImportedName, type Known, type Origin, type RouteSource } from './route-source'

/** The name of an export only known at run time (`Router[key]`): it can be any of them. */
const ANY_EXPORT = '[]'

const isAnyOf = (role: ExportRole | undefined, roles: readonly ExportRole[]): boolean => role !== undefined && roles.includes(role)

/** The name of the export `from` is when it has one of `roles`. */
function roleName(from: ImportedName | undefined, roles: readonly ExportRole[]): string | undefined {
  if (from === undefined) return undefined
  const declared = activeRegistries().exportRoles.get(from.module)
  if (from.name === ANY_EXPORT) return [...(declared ?? [])].find(([, role]) => isAnyOf(role, roles))?.[0]

  return isAnyOf(declared?.get(from.name), roles) ? from.name : undefined
}

/**
 * The package export `node` is that has one of `roles`: its name in the package. Read from an object the source does not
 * say (`import('…').then((r) => r.redirect())`), the name counts when a file of the app takes such a package whole.
 */
export function exportWithRole(node: AnyNode | undefined, roles: readonly ExportRole[], file: RouteSource): string | undefined {
  const at = plainValue(node)
  if (at?.type !== 'Identifier' && at?.type !== 'MemberExpression') return undefined
  const values = valueOf(at, file)
  if (values !== undefined) return values.map((it) => roleName(it.from, roles)).find((name) => name !== undefined)
  const name = at.type === 'MemberExpression' ? readName(at) : boundKey(at, file)
  if (name === undefined) return undefined

  return [...appOf(file).whole].some((module) => roleName({ module, name }, roles) !== undefined) ? name : undefined
}

/** The key a parameter's pattern reads for the variable `node` names. */
function boundKey(node: AnyNode, file: RouteSource): string | undefined {
  const own = declaredAt(node.name as string, node, file)
  const pattern = own === undefined ? undefined : own.parameter ? list(own.node.params).find((p) => p.type === 'ObjectPattern' && pathTo(p, node.name as string) !== undefined) : (own.node.id as AnyNode | undefined)

  return pattern?.type === 'ObjectPattern' ? pathTo(pattern, node.name as string)?.at(-1) : undefined
}

/** The package, not one of Pyreon's, that `node` is an export of, a part of one, or an answer of one (`createClient()`). */
export function packageOf(node: AnyNode, file: RouteSource): string | undefined {
  return (valueOf(node, file) ?? []).map(exportOfPackage).find((module) => module !== undefined && !module.startsWith('@pyreon/') && !HOLDS_DATA.test(module))
}

/** The module of the package that made `it`: its export, a part of one, or an answer of one. */
export function exportOfPackage(it: Known): string | undefined {
  if (it.made !== 'package') return undefined
  const maker = (it.node.callee ?? it.node.tag) as AnyNode | undefined
  if (it.from !== undefined || maker === undefined) return it.from?.module

  return (valueOf(maker, it.file) ?? []).map(exportOfPackage).find((module) => module !== undefined)
}

/** Whether `callee` runs the functions it is given after the page is there, or when the user acts. */
export const isForLater = (callee: AnyNode, file: RouteSource): boolean => exportWithRole(callee, ['later'], file) !== undefined

/** Whether `callee` hands its arguments back to the app, which reads them by name, instead of using them. */
export const isDefiner = (callee: AnyNode, file: RouteSource): boolean => exportWithRole(callee, ['definition', 'hook-definition', 'router'], file) !== undefined

/** Whether `callee` keeps the functions among its options and runs them later. */
export const keepsOptions = (callee: AnyNode, file: RouteSource): boolean => exportWithRole(callee, ['later-options'], file) !== undefined

const all = (values: readonly (readonly Known[] | undefined)[]): readonly Known[] | undefined => (values.every((v) => v !== undefined) ? values.flatMap((v) => v!) : undefined)

/** Expressions that hold no function: a text, a number, an element. */
export const DATA = /^(?:Literal|TemplateLiteral|BinaryExpression|UnaryExpression|UpdateExpression|JSX\w+|MetaProperty)$/

/** How many values are worked out inside each other. An app can have a longer chain than the stack has room for. */
const DEEPEST = 100

let depth = 0

/** Ends the work on a chain of values that is too long, until the value of `node` is there. */
class Awaited {
  constructor(
    readonly node: AnyNode,
    readonly file: RouteSource,
  ) {}
}

/** What `node` can be; empty for data, `undefined` when the source does not say. */
export function valueOf(node: AnyNode | null | undefined, file: RouteSource): readonly Known[] | undefined {
  const at = plainValue(node)
  if (at === undefined) return []
  if (file.values.has(at)) return file.values.get(at)
  if (depth === DEEPEST) throw new Awaited(at, file)

  return depth === 0 ? inTurn(at, file) : remembered(at, file)
}

/** The value of `node`, after the values it waits for. */
function inTurn(node: AnyNode, file: RouteSource): readonly Known[] | undefined {
  const waiting = [{ node, file }]
  for (let last = waiting.at(-1); last !== undefined; last = waiting.at(-1)) {
    try {
      remembered(last.node, last.file)
      waiting.pop()
    } catch (e) {
      // Only the depth ends a search half-way; an error of the compiler itself stays one.
      if (!(e instanceof Awaited)) throw e
      last.file.values.set(last.node, undefined)
      waiting.push(e)
    }
  }

  return file.values.get(node)
}

function remembered(node: AnyNode, file: RouteSource): readonly Known[] | undefined {
  // A value defined through itself is not known.
  file.values.set(node, undefined)
  depth++
  try {
    const value = computeValue(node, file)
    file.values.set(node, value)

    return value
  } catch (e) {
    file.values.delete(node)
    throw e
  } finally {
    depth--
  }
}

/** What `work` gives, with room for a chain of its own: nothing it starts is ended half-way. */
function apart<T>(work: () => T): T {
  const outer = depth
  depth = 0
  try {
    return work()
  } finally {
    depth = outer
  }
}

function computeValue(node: AnyNode, file: RouteSource): readonly Known[] | undefined {
  if (DATA.test(node.type)) return []
  if (isFunctionNode(node)) return [{ node, file }]
  switch (node.type) {
    case 'ObjectExpression':
    case 'ArrayExpression':
    case 'ClassDeclaration':
    case 'ClassExpression':
    case 'Program':
      return [{ node, file }]
    case 'Identifier':
      return variableValue(node, file)
    case 'MemberExpression':
      return memberValue(node, file)
    case 'ConditionalExpression':
      return all([valueOf(node.consequent as AnyNode, file), valueOf(node.alternate as AnyNode, file)])
    case 'LogicalExpression':
      return all([valueOf(node.left as AnyNode, file), valueOf(node.right as AnyNode, file)])
    case 'ImportExpression':
      return importedValue(node, file)
    case 'CallExpression':
      return exportWithRole(node.callee as AnyNode, ['hook-definition'], file) === undefined ? answerOf(node, file, resultOf) : [{ node, file, made: 'hook' }]
    case 'NewExpression':
      return answerOf(node, file, instanceOf)
    case 'TaggedTemplateExpression': {
      // `styled(Row)`…``: a package's value, made out of what its tag is.
      const tags = valueOf(node.tag as AnyNode, file)

      return tags?.every((it) => it.made === 'package') === true ? tags : undefined
    }
    default:
      return undefined
  }
}

/** What a promise has. `import('./a')` stands for its module, so on one these are the promise's, unless the file exports the name. */
const OF_A_PROMISE = /^(?:then|catch|finally)$/

/** Why the module that `node` is, or that it reads a member of, cannot be read; undefined when it can be, or is none. */
export function unreadModule(node: AnyNode, file: RouteSource): string | undefined {
  if (node.type === 'ImportExpression') {
    const from = importedModule(node)

    return from === undefined ? `it names a module that is only known at run time` : exportHome(from, file).unread
  }
  const name = node.type === 'MemberExpression' ? readName(node) : undefined
  const modules = name === undefined || OF_A_PROMISE.test(name) ? [] : (valueOf(node.object as AnyNode, file) ?? []).filter((it) => it.node.type === 'Program')

  return modules.map((it) => exportOf(it, name!).unread).find((why) => why !== undefined)
}

function memberValue(node: AnyNode, file: RouteSource): readonly Known[] | undefined {
  if (isGlob(node)) return undefined
  const name = readName(node)
  const objects = valueOf(node.object as AnyNode, file)
  if (name !== undefined || objects === undefined) return objects && all(objects.map((it) => memberOf(it, name!)))

  // What a package or the platform holds under any key is theirs.
  return objects.length > 0 && objects.every((it) => it.made === 'package') ? objects.map((it) => partOf(it, ANY_EXPORT)) : undefined
}

/** `import('./x')` */
function importedValue(node: AnyNode, file: RouteSource): readonly Known[] | undefined {
  const from = importedModule(node)
  if (from === undefined) return undefined
  const { home, packages } = exportHome(from, file)
  if (home !== undefined) return [home]

  return fromPackages(packages, node, file)
}

const fromPackages = (packages: readonly ImportedName[], node: AnyNode, file: RouteSource): readonly Known[] | undefined =>
  packages.length > 0 ? packages.map((from) => ({ node, file, made: 'package', from })) : undefined

/** A member of what a package gave: an export of a module held whole, or a part of an export. */
function partOf({ from, ...it }: Known, name: string): Known {
  return from === undefined ? it : { ...it, from: { module: from.module, name: from.name === '*' ? name : `${from.name}.${name}` } }
}

/** What `f(…)` or `new F(…)` gives, for everything the callee can be. */
function answerOf(call: AnyNode, file: RouteSource, answer: (it: Known, call: AnyNode, file: RouteSource) => readonly Known[] | undefined): readonly Known[] | undefined {
  const callees = valueOf(call.callee as AnyNode, file)

  return callees === undefined ? undefined : all(callees.map((it) => answer(it, call, file)))
}

function instanceOf(it: Known, call: AnyNode, file: RouteSource): readonly Known[] | undefined {
  if (it.made === 'package') return [{ node: call, file, made: 'package' }]

  return isClass(it) ? [{ ...it, made: 'instance', origin: cameOut(call, file, it) }] : undefined
}

/** Where an answer of `call`, which `callee` gives, comes from. */
const cameOut = (call: AnyNode, file: RouteSource, callee: Known): Origin => ({ call: { node: call, file }, of: callee.origin === undefined ? [] : [callee.origin] })

/** `values`, which came out of `origin` too. */
const outOf = (origin: Origin | undefined, values: readonly Known[] | undefined): readonly Known[] | undefined =>
  origin === undefined ? values : values?.map((it) => ({ ...it, origin: it.origin === undefined ? origin : { of: [origin, it.origin] } }))

const isClass = (it: Known): boolean => it.made === undefined && (it.node.type === 'ClassDeclaration' || it.node.type === 'ClassExpression')

function resultOf(it: Known, call: AnyNode, file: RouteSource): readonly Known[] | undefined {
  if (it.made === 'package') return [{ node: call, file, made: 'package' }]
  if (it.made === 'hook') return [{ ...it, made: 'store' }]
  if (it.made !== undefined || !isFunctionNode(it.node) || it.node.generator === true) return undefined

  return outOf(cameOut(call, file, it), all(returnedBy(it.node).map((r) => valueOf(r, it.file))))
}

/** What a declared variable, an import or a global holds. */
function variableValue(node: AnyNode, file: RouteSource): readonly Known[] | undefined {
  const name = node.name as string
  if (name === 'undefined' || name === 'NaN' || name === 'Infinity') return []
  if (name === 'arguments') return undefined
  const own = declaredAt(name, node, file)
  if (own?.parameter === true) return settledValue(own.node, name, file)
  if (own !== undefined) return declarationValue(own.node, name, file)
  const from = file.imported.get(name)
  if (from === undefined) return [{ node, file, made: 'package' }]
  const { home, packages } = exportHome(from, file)
  if (home !== undefined) return declarationValue(home.node, home.name, home.file)

  return fromPackages(packages, node, file)
}

/** What the function in `import('./a').then((a) => …)` is given: the module. Any other parameter depends on who calls. */
function settledValue(fn: AnyNode, name: string, file: RouteSource): readonly Known[] | undefined {
  const modules = settledModules(fn, file)
  const param = list(fn.params)[0]!
  if (modules === undefined || givenLater(name, file).length > 0) return undefined
  if (param.type === 'Identifier') return param.name === name ? modules : undefined

  return under(modules, param.type === 'ObjectPattern' ? pathTo(param, name) : undefined)
}

function settledModules(fn: AnyNode, file: RouteSource): readonly Known[] | undefined {
  const promise = factsOf(file).settled.get(fn)
  const modules = promise === undefined ? undefined : valueOf(promise, file)

  return modules !== undefined && modules.length > 0 && modules.every(givesItself) ? modules : undefined
}

/** Whether `call` is `import('./a').then((a) => …)`, and what its function reads of the module is known: nothing else of the module is used. */
export function readsModule(call: AnyNode, file: RouteSource): boolean {
  const fn = plainValue(list(call.arguments)[0])
  if (fn?.type !== 'ArrowFunctionExpression' || settledModules(fn, file) === undefined) return false

  return [...namesBoundBy(list(fn.params)[0])].every((name) => settledValue(fn, name, file) !== undefined)
}

/** Whether a promise of the module `it` gives the module: one with an export `then` gives what that says. */
function givesItself(it: Known): boolean {
  if (it.node.type !== 'Program') return false
  const { home, packages } = exportOf(it, 'then')

  return home === undefined && packages.length === 0
}

/** What `values` have under the keys of `path`. */
const under = (values: readonly Known[] | undefined, path: readonly string[] | undefined): readonly Known[] | undefined =>
  path?.reduce<readonly Known[] | undefined>((objects, key) => objects && all(objects.map((it) => memberOf(it, key))), values)

function declarationValue(node: AnyNode, name: string, file: RouteSource): readonly Known[] | undefined {
  if (node.type !== 'VariableDeclarator') return valueOf(node, file)
  const id = node.id as AnyNode
  if (node.init == null || givenLater(name, file).length > 0) return undefined
  if (id.type === 'Identifier') return valueOf(node.init as AnyNode, file)
  const path = id.type === 'ObjectPattern' ? pathTo(id, name) : undefined

  return path && under(valueOf(node.init as AnyNode, file), path)
}

/** The keys a pattern reads to give `name` its value, and what it falls back to; the rest of an object is read as all of it. */
export function bindingIn(pattern: AnyNode, name: string): { readonly keys: readonly string[]; readonly defaults: readonly AnyNode[] } | undefined {
  for (const prop of list(pattern.properties)) {
    if (prop.type === 'RestElement') {
      if ((prop.argument as AnyNode).name === name) return { keys: [], defaults: [] }
      continue
    }
    const key = keyName(prop)
    const value = prop.value as AnyNode
    const defaults = value.type === 'AssignmentPattern' ? [value.right as AnyNode] : []
    const target = defaults.length > 0 ? (value.left as AnyNode) : value
    if (key === undefined) continue
    if (target.type === 'Identifier' && target.name === name) return { keys: [key], defaults }
    const inner = target.type === 'ObjectPattern' ? bindingIn(target, name) : undefined
    if (inner !== undefined) return { keys: [key, ...inner.keys], defaults: [...defaults, ...inner.defaults] }
  }

  return undefined
}

/** The keys a pattern reads for `name`; undefined when the value can also be a default. */
function pathTo(pattern: AnyNode, name: string): readonly string[] | undefined {
  const bound = bindingIn(pattern, name)

  return bound?.defaults.length === 0 ? bound.keys : undefined
}

/** Whether some place of the app gives a member of this name something that is not plain data, or `it` any member. */
const isAssigned = (it: Known, name: string): boolean => appOf(it.file).held.get(name)?.some((one) => one.assigned && !DATA.test(one.value.type)) === true || isExtended(it)

/** The objects that are given members under a key only known at run time, by what they are known by; an entry goes with the facts of its app. */
const extended = new WeakMap<object, Map<string, Map<AnyNode, RouteSource>>>()

/** Whether `it` is one of them. Two objects of a file can have the same text: then their places tell them apart, unless the file is compiled from another text. */
const isExtended = (it: Known): boolean => [...(extendedIn(it.file).get(identityOf(it)) ?? [])].some(([node, { source }]) => source !== it.file.source || node.start === it.node.start)

function extendedIn(file: RouteSource): ReadonlyMap<string, ReadonlyMap<AnyNode, RouteSource>> {
  const app = appOf(file)
  const objects = extended.get(app)
  if (objects !== undefined) return objects
  const found = new Map<string, Map<AnyNode, RouteSource>>()
  extended.set(app, found)
  apart(() => {
    for (const { to, value, file: from } of app.unnamed) if (!DATA.test(value.type)) for (const it of objectsOf(to!, from)) found.set(identityOf(it), (found.get(identityOf(it)) ?? new Map<AnyNode, RouteSource>()).set(it.node, it.file))
  })

  return found
}

/** The objects `to` can be; for a parameter, what the calls of a function of its name give it. */
function objectsOf(to: AnyNode, file: RouteSource): readonly Known[] {
  const at = plainValue(to)
  const own = at?.type === 'Identifier' ? declaredAt(at.name as string, at, file) : undefined
  if (own?.parameter !== true || !isFunctionNode(own.node)) return valueOf(to, file) ?? []
  const index = list(own.node.params).findIndex((p) => plainParameter(p)?.name === at!.name)
  const names = new Set([(own.node.id as AnyNode | null | undefined)?.name, ...[...file.declared].flatMap(([name, node]) => (plainValue(node.init as AnyNode | undefined) === own.node ? [name] : [])), ...factsOf(file).held.flatMap((one) => (one.value === own.node ? [one.name] : []))])

  return appOf(file).calls.flatMap(({ node, file: from }) => {
    const callee = plainValue(node.callee as AnyNode)
    const arg = list(node.arguments)[index]
    const name = callee?.type === 'MemberExpression' ? readName(callee) : callee?.name

    return arg !== undefined && name !== undefined && names.has(name) ? (valueOf(arg, from) ?? []) : []
  })
}

/** What `it.name` is. */
const memberOf = (it: Known, name: string): readonly Known[] | undefined => outOf(it.origin, heldIn(it, name))

function heldIn(it: Known, name: string): readonly Known[] | undefined {
  if (it.made === 'package') return [partOf(it, name)]
  if (it.made === 'store') {
    const setup = plainValue(list(it.node.arguments).find((arg) => isFunctionNode(plainValue(arg)!)))

    return name === 'store' && setup !== undefined ? all(returnedBy(setup).map((r) => valueOf(r, it.file))) : [{ ...it, made: 'package' }]
  }
  if (it.node.type === 'Program') {
    const { home: at, packages } = exportOf(it, name)

    return at !== undefined ? declarationValue(at.node, at.name, at.file) : fromPackages(packages, it.node, it.file)
  }
  const held = it.node.type === 'ObjectExpression' ? list(it.node.properties) : it.made === 'instance' || isClass(it) ? classMembers(it) : []
  const member = held.findLast((p) => p.type !== 'SpreadElement' && keyName(p) === name)
  // Without the member, or with one a spread, a run-time key or another place can replace, the source does not say.
  if (member === undefined || held.some((p) => p.type === 'SpreadElement' || keyName(p) === undefined) || isAssigned(it, name)) return undefined

  return member.kind === 'get' ? all(returnedBy(member.value as AnyNode).map((r) => valueOf(r, it.file))) : valueOf(member.value as AnyNode, it.file)
}

/** The members `new C()` has of its own class, or the class itself has. */
function classMembers(it: Known): AnyNode[] {
  return list((it.node.body as AnyNode).body).filter((p) => p.key != null && (p.static === true) === (it.made !== 'instance'))
}
