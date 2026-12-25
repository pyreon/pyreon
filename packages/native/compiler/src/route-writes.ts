// What the code of an app's modules gives its variables. It runs once, when the web app loads, and has no native form:
// `let isAllowed = () => true` and then `isAllowed = () => user() !== ''`. A variable it writes has another value there.
//
// The code is each file's statements, and the initializers that run something (`const ready = restore()`): Swift runs one
// only when its variable is read. In it, every use of a variable that is not known to be a read is a write.

import { isFunctionNode, walkFree } from './request-scope'
import { appOf, declaredAt, exportHome, exportOf, givenLater, keyName, list, plainValue, readName, resultsOf, returnedBy, type AnyNode, type AppFacts, type Known, type Reached, type RouteSource } from './route-source'
import { findReached } from './route-reach'
import { isComponent } from './route-props'
import { bindingIn, exportOfPackage, isForLater, valueOf } from './route-value'

/** Top-level statements, and not declarations. */
export const TOP_LEVEL_STATEMENTS: ReadonlySet<string> = new Set([
  'ExpressionStatement',
  'IfStatement',
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
  'BlockStatement',
  'TryStatement',
  'SwitchStatement',
  'LabeledStatement',
  'ThrowStatement',
])

/** Methods that change what they are called on: of arrays, maps, sets, dates and signals. */
const CHANGES = /^(?:set\w*|update|push|pop|shift|unshift|splice|sort|reverse|fill|copyWithin|add|delete|clear)$/

/** Methods that leave what they are called on as it is. */
const READS: ReadonlySet<string> = new Set([
  ...[Array, String, Number, Boolean, Map, Set, Date, RegExp, Promise, Object].flatMap((type) => Object.getOwnPropertyNames(type.prototype)).filter((name) => !CHANGES.test(name)),
  'peek',
  'subscribe',
])

/** Functions of the platform that change their first argument. */
const CHANGES_ARGUMENT = /^(?:Object\.(?:assign|define\w+|setPrototypeOf)|Reflect\.(?:set\w*|define\w+|delete\w+))$/

/** What an expression reads: a variable, and the members and answers it takes from it (`()`). */
interface Use {
  /** The declaration of the variable: of a file, of a function, a function's parameter, or an object for `this`. */
  readonly of: AnyNode
  /** The variable; one pattern declares several. */
  readonly name: string
  readonly file: RouteSource
  readonly path: readonly string[]
}

const MAX_DEPTH = 8

const under = (uses: readonly Use[], ...path: readonly string[]): Use[] => uses.map((use) => ({ ...use, path: [...use.path, ...path] }))

/** Every variable that `node` can be, or can be a part of: `auth.user` is that of `const auth = { user }`, and `user`. */
function usesOf(value: AnyNode | null | undefined, file: RouteSource, depth = 0): Use[] {
  const node = plainValue(value)
  if (node === undefined || depth > MAX_DEPTH) return []
  const results = resultsOf(node)
  if (results !== undefined) return results.flatMap((part) => usesOf(part, file, depth + 1))
  switch (node.type) {
    case 'Identifier':
      return usesOfName(node, file, depth)
    case 'ThisExpression':
      return ownerOf(node, file)
    case 'MemberExpression': {
      const name = readName(node) ?? ''

      return [...under(usesOf(node.object as AnyNode, file, depth + 1), name), ...membersOf(node, name, file).flatMap((it) => usesOf(it.node, it.file, depth + 1))]
    }
    case 'CallExpression': {
      const answers = (valueOf(node.callee as AnyNode, file) ?? []).filter(isOwnFunction).flatMap((it) => returnedBy(it.node).flatMap((r) => usesOf(r, it.file, depth + 1)))

      return [...under(usesOf(node.callee as AnyNode, file, depth + 1), '()'), ...answers]
    }
    default:
      return []
  }
}

const memberOf = (object: AnyNode, name: string): AnyNode => ({ type: 'MemberExpression', object, property: { type: 'Identifier', name }, computed: false })

const isOwnFunction = (it: Known): boolean => it.made === undefined && isFunctionNode(it.node)

/** What the source holds under the member that `node` reads: in the object, in a module, and what is assigned to it. */
function membersOf(node: AnyNode, name: string, file: RouteSource): Reached[] {
  const held = (valueOf(node.object as AnyNode, file) ?? []).flatMap((it): Reached[] => {
    if (it.node.type === 'Program') {
      const { home } = exportOf(it, name)

      return home === undefined ? [] : [{ node: { type: 'Identifier', name: home.name }, file: home.file }]
    }

    return it.node.type === 'ObjectExpression' ? list(it.node.properties).flatMap((p) => (p.type !== 'SpreadElement' && keyName(p) === name ? [{ node: p.value as AnyNode, file: it.file }] : [])) : []
  })
  const given = appOf(file).held.get(name)?.filter((one) => one.assigned && !isFunctionNode(one.node)) ?? []

  return [...held, ...given]
}

function usesOfName(node: AnyNode, file: RouteSource, depth: number): Use[] {
  const name = node.name as string
  const own = declaredAt(name, node, file)
  if (own !== undefined) return usesOfVariable(own.node, name, file, depth)
  const from = file.imported.get(name)
  const home = from === undefined ? undefined : exportHome(from, file).home

  return home === undefined || home.node.type === 'Program' ? [] : usesOfVariable(home.node, home.name, home.file, depth)
}

/** The variable itself, and what it is given: `const open = flags` is `flags` too. */
function usesOfVariable(of: AnyNode, name: string, file: RouteSource, depth: number): Use[] {
  const own: Use = { of, name, file, path: [] }
  if (of.type !== 'VariableDeclarator') return [own]
  // `const { f } = value` gives `f` what `value.f` reads.
  const usesIn = (target: AnyNode, value: AnyNode | null): Use[] => usesOf(value === null ? null : (bindingIn(target, name)?.keys ?? []).reduce(memberOf, value), file, depth + 1)
  const later = givenLater(name, file).filter(({ target }) => declaredAt(name, target, file)?.node === of)

  return [own, ...usesIn(of.id as AnyNode, of.init as AnyNode | null), ...later.flatMap(({ target, value, each }) => (each ? list(plainValue(value)?.elements) : [value]).flatMap((one) => usesIn(target, one)))]
}

const isAround = (outer: AnyNode, inner: AnyNode): boolean => (outer.start ?? 0) <= (inner.start ?? 0) && (inner.end ?? 0) <= (outer.end ?? 0)

/** The declaration of the file that the object of `this` is written in. */
function ownerOf(node: AnyNode, file: RouteSource): Use[] {
  return [...file.declared].flatMap(([name, of]) => (isAround(of, node) ? [{ of, name, file, path: ['this'] }] : []))
}

/** The variables a target gives another value, and those whose value it changes a part of. */
function changedBy(target: AnyNode | null | undefined, file: RouteSource): Use[] {
  const at = plainValue(target)
  switch (at?.type) {
    case 'Identifier':
      return usesOfName(at, file, MAX_DEPTH)
    case 'MemberExpression':
      return usesOf(at.object as AnyNode, file)
    case 'ObjectPattern':
      return list(at.properties).flatMap((p) => changedBy((p.type === 'RestElement' ? p.argument : p.value) as AnyNode, file))
    case 'ArrayPattern':
      return list(at.elements).flatMap((p) => changedBy(p, file))
    case 'AssignmentPattern':
      return changedBy(at.left as AnyNode, file)
    case 'RestElement':
      return changedBy(at.argument as AnyNode, file)
    default:
      return []
  }
}

/** The variables that `node` itself writes. */
function writtenBy(node: AnyNode, file: RouteSource): Use[] {
  switch (node.type) {
    case 'AssignmentExpression':
      return changedBy(node.left as AnyNode, file)
    case 'UpdateExpression':
      return changedBy(node.argument as AnyNode, file)
    case 'UnaryExpression':
      return node.operator === 'delete' ? changedBy(node.argument as AnyNode, file) : []
    case 'ForOfStatement':
    case 'ForInStatement':
      return (node.left as AnyNode).type === 'VariableDeclaration' ? [] : changedBy(node.left as AnyNode, file)
    case 'CallExpression':
      return [...changedByCall(node, file), ...changedByArguments(node, file), ...changedInList(node, file)]
    case 'NewExpression':
      return changedByArguments(node, file)
    default:
      return []
  }
}

/** `roles.push('admin')`: what the function is read from, when it can change that. */
function changedByCall(call: AnyNode, file: RouteSource): Use[] {
  let callee = plainValue(call.callee as AnyNode)!
  // `user.set.call(user, '')`
  if (callee.type === 'MemberExpression' && /^(?:call|apply|bind)$/.test(readName(callee) ?? '') && plainValue(callee.object as AnyNode)?.type === 'MemberExpression') callee = plainValue(callee.object as AnyNode)!
  const from = usesOf(callee, file).filter(({ path }) => path.length > 0 && path.at(-1) !== '()' && !READS.has(path.at(-1)!))
  if (from.length === 0) return []
  const functions = valueOf(callee, file)
  // What a function of the app does to a variable of a file is in its body. What it does to its own object is not.
  const isRead = functions !== undefined && functions.length > 0 && functions.every((it) => isOwnFunction(it) && !changesOwn(it.node, it.file))

  return isRead ? [] : from
}

/** `fill(session)`, `Object.assign(session, saved)`: the variables that a call is given and can change. */
function changedByArguments(call: AnyNode, file: RouteSource): Use[] {
  const args = list(call.arguments)
  if (args.length === 0) return []
  const callee = plainValue(call.callee as AnyNode)!
  const callees = valueOf(callee, file)
  const own = callees?.filter((it) => it.made === undefined && functionOf(it) !== undefined)
  const isOwn = own !== undefined && own.length > 0 && own.length === callees!.length
  const isTheirs = !isOwn && !readsArguments(callee, callees, file)

  return args.flatMap((arg, index) => {
    if (arg.type === 'SpreadElement') return []

    return partsOf(arg, []).flatMap(({ value, path }) => {
      // `init(user())` is given what the call answers.
      const uses = usesOf(value, file).filter((use) => use.path.at(-1) !== '()')
      // `setTimeout(user.set)` hands on the function that changes it.
      const handed = uses.filter((use) => use.path.length > 0 && CHANGES.test(use.path.at(-1)!))
      if (handed.length > 0) return handed
      if (uses.length === 0 || !canChange(value, file)) return []
      if (isOwn) return own.some((it) => changesParameter(functionOf(it)!, index, path, it.file)) ? uses : []

      return isTheirs || (index === 0 && CHANGES_ARGUMENT.test(platformName(callee, file) ?? '')) ? uses : []
    })
  })
}

/** `[user, token].forEach((one) => one.set(''))` */
function changedInList(call: AnyNode, file: RouteSource): Use[] {
  const callee = plainValue(call.callee as AnyNode)!
  if (callee.type !== 'MemberExpression') return []
  const lists = (valueOf(callee.object as AnyNode, file) ?? []).filter((it) => it.node.type === 'ArrayExpression')
  const changes = lists.length > 0 && (valueOf(list(call.arguments)[0], file) ?? []).some((it) => isOwnFunction(it) && changesParameter(it.node, 0, [], it.file))

  return changes ? lists.flatMap((it) => list(it.node.elements).flatMap((element) => usesOf(element, it.file))) : []
}

/** What a call runs: the function, or the constructor of the class. */
function functionOf(it: Known): AnyNode | undefined {
  if (isFunctionNode(it.node)) return it.node

  return it.node.type.startsWith('Class') ? (list((it.node.body as AnyNode).body).find((m) => m.kind === 'constructor')?.value as AnyNode | undefined) : undefined
}

/** An argument, or each value of an object that is written out as one, with the keys that lead to it. */
function partsOf(arg: AnyNode, path: readonly string[]): { readonly value: AnyNode; readonly path: readonly string[] }[] {
  const node = plainValue(arg)
  if (node?.type !== 'ObjectExpression') return node === undefined ? [] : [{ value: node, path }]

  return list(node.properties).flatMap((p) => (p.type === 'SpreadElement' ? [] : partsOf(p.value as AnyNode, [...path, keyName(p) ?? ''])))
}

/** Whether what `node` is can be changed by who has it: a text, a number and a function cannot. */
const canChange = (node: AnyNode, file: RouteSource): boolean => valueOf(node, file)?.every((it) => isFunctionNode(it.node) || it.node.type.startsWith('Class') || it.node.type === 'Program') !== true

/** `Object.assign`: the name of a function that the platform has. */
function platformName(callee: AnyNode, file: RouteSource): string | undefined {
  const root = callee.type === 'MemberExpression' ? plainValue(callee.object as AnyNode) : callee
  if (root?.type !== 'Identifier' || declaredAt(root.name as string, root, file) !== undefined || file.imported.has(root.name as string)) return undefined

  return callee === root ? (root.name as string) : `${root.name as string}.${readName(callee) ?? ''}`
}

/** Whether a call that goes to no function of the app leaves its arguments as they are: one of the platform or of Pyreon. */
const readsArguments = (callee: AnyNode, callees: readonly Known[] | undefined, file: RouteSource): boolean =>
  callees !== undefined && callees.every((it) => exportOfPackage(it) === undefined ? it.made === 'package' && isOfPlatform(callee, file) : exportOfPackage(it)!.startsWith('@pyreon/'))

/** Whether `node` starts at a name that nothing declares: `console.log`, `window.dispatchEvent`, `[].concat`. */
function isOfPlatform(node: AnyNode, file: RouteSource): boolean {
  let at: AnyNode | undefined = node
  while (at?.type === 'MemberExpression' || at?.type === 'CallExpression' || at?.type === 'NewExpression') at = plainValue((at.object ?? at.callee) as AnyNode)

  return at?.type !== 'Identifier' || (declaredAt(at.name as string, at, file) === undefined && !file.imported.has(at.name as string))
}

/** Every write in `fn`, whoever runs the functions in it. */
const writesIn = new WeakMap<AnyNode, readonly Use[]>()

function allWrites(fn: AnyNode, file: RouteSource): readonly Use[] {
  const known = writesIn.get(fn)
  if (known !== undefined) return known
  // A function that calls itself writes what the rest of it writes.
  writesIn.set(fn, [])
  const all: Use[] = []
  walkFree(fn, () => {}, (node) => {
    all.push(...writtenBy(node, file))
    for (const it of node.type === 'CallExpression' ? (valueOf(node.callee as AnyNode, file) ?? []) : []) if (isOwnFunction(it) && !isAround(fn, it.node)) all.push(...allWrites(it.node, it.file))

    return true
  })
  writesIn.set(fn, all)

  return all
}

/** Whether `fn` writes what the object it belongs to is made of: `this`, or a variable of the function around it. */
const changesOwn = (fn: AnyNode, file: RouteSource): boolean => allWrites(fn, file).some((use) => use.path[0] === 'this' || (use.file.declared.get(use.name) !== use.of && !(use.of === fn || isAround(fn, use.of))))

/** The members of what `pattern` is given that lead to its variable `name`. */
function keysIn(pattern: AnyNode, name: string): readonly string[] | undefined {
  if (pattern.type === 'ObjectPattern') return bindingIn(pattern, name)?.keys

  return pattern.type === 'Identifier' && pattern.name === name ? [] : undefined
}

/** Whether `fn` changes what it is given at `index`, or what that holds under `path`. */
function changesParameter(fn: AnyNode, index: number, path: readonly string[], file: RouteSource): boolean {
  const params = list(fn.params)
  const param = params[index] ?? params.at(-1)

  return allWrites(fn, file).some((use) => {
    if (use.of !== fn || param === undefined) return false
    const keys = keysIn(param.type === 'AssignmentPattern' ? (param.left as AnyNode) : param, use.name)
    const written = keys === undefined ? undefined : [...keys, ...use.path]

    return written !== undefined && path.every((key, at) => written[at] === undefined || written[at] === key)
  })
}

/** Code of a module that runs when the app loads: a statement, or the initializer of the variables `own`. */
interface ModuleCode extends Reached {
  readonly statement: AnyNode
  readonly own: readonly AnyNode[]
}

/** Whether evaluating `node` calls or changes something; what is in a function does not count. */
function runsCode(node: AnyNode): boolean {
  let runs = false
  walkFree(node, () => {}, (part) => {
    runs ||= /^(?:Call|New|TaggedTemplate|Assignment|Update)Expression$/.test(part.type)

    return !runs && !isFunctionNode(part)
  })

  return runs
}

function moduleCode(file: RouteSource): ModuleCode[] {
  return list(file.program.body).flatMap((statement): ModuleCode[] => {
    if (TOP_LEVEL_STATEMENTS.has(statement.type)) return [{ node: statement, file, statement, own: [] }]
    const declaration = (/^Export(?:Named|Default)Declaration$/.test(statement.type) ? statement.declaration : statement) as AnyNode | null
    if (declaration == null) return []
    if (declaration.type === 'VariableDeclaration') return list(declaration.declarations).flatMap((d) => (d.init != null && runsCode(d.init as AnyNode) ? [{ node: d.init as AnyNode, file, statement, own: [d] }] : []))
    if (declaration.type.startsWith('Class')) {
      const statics = list((declaration.body as AnyNode).body).filter((m) => m.type === 'StaticBlock' || (m.type === 'PropertyDefinition' && m.static === true && m.value != null))

      return statics.map((m) => ({ node: (m.type === 'StaticBlock' ? { ...m, type: 'BlockStatement' } : m.value) as AnyNode, file, statement, own: [declaration] }))
    }

    return statement.type === 'ExportDefaultDeclaration' && !isFunctionNode(declaration) && runsCode(declaration) ? [{ node: declaration, file, statement, own: [] }] : []
  })
}

/** Whether the build compiles `file`: what its components do, they do on iOS and Android too. */
function isCompiled({ path, resolution }: RouteSource): boolean {
  const compiled = resolution?.index.compiledModules

  return path === undefined || compiled === undefined || compiled.includes(path)
}

/** What runs natively as well, or not when the app loads: a component, and what a package keeps. */
const isNative = (own: readonly AnyNode[]) => (node: AnyNode, file: RouteSource): boolean => {
  if (isFunctionNode(node)) return isCompiled(file) && isComponent(node, file) && holdsElement(node)
  if (node.type !== 'CallExpression') return false
  const callee = plainValue(node.callee as AnyNode)!

  // The value of a variable that a package of Pyreon makes: `const http = createHttp({ onResponse })`.
  return own.length > 0 && !isForLater(callee, file) && valueOf(callee, file)?.every((it) => it.from?.module.startsWith('@pyreon/') === true) === true
}

function holdsElement(fn: AnyNode): boolean {
  let holds = false
  walkFree(fn, () => {}, (node) => {
    holds ||= node.type === 'JSXElement' || node.type === 'JSXFragment'

    return !holds
  })

  return holds
}

const keyOf = ({ file, name }: { readonly file: RouteSource; readonly name: string }): string => `${file.path ?? ''}\0${name}`

/** The variables of files that one piece of code writes. */
function writesOfCode({ node, file, own }: ModuleCode): Set<string> {
  const keys = new Set<string>()
  findReached(node, file, { skip: isNative(own) }, (at, from) => {
    for (const use of writtenBy(at, from)) if (use.file.declared.get(use.name) === use.of && !own.includes(use.of)) keys.add(keyOf(use))

    return false
  })

  return keys
}

/** What an app's code writes. An entry goes with the facts of its app. */
interface Writes {
  /** The names of the variables that something in the app writes, whether or not that runs when it loads. */
  readonly names: ReadonlySet<string>
  readonly code: readonly ModuleCode[]
  readonly found: Map<ModuleCode, ReadonlySet<string>>
}

const written = new WeakMap<AppFacts, Writes>()

function writesOf(app: AppFacts): Writes {
  let writes = written.get(app)
  if (writes !== undefined) return writes
  const names = new Set<string>()
  for (const file of app.files) {
    const visit = (node: AnyNode): boolean => {
      for (const use of writtenBy(node, file)) names.add(keyOf(use))

      return true
    }
    for (const st of list(file.program.body)) walkFree(st, () => {}, visit)
  }
  written.set(app, (writes = { names, code: app.files.flatMap(moduleCode), found: new Map() }))

  return writes
}

/** The statement of a module that gives the variable `name` of `file` another value; undefined when none does. */
export function writtenAtLoad(name: string, file: RouteSource): Reached | undefined {
  const key = keyOf({ file, name })
  const { names, code, found } = writesOf(appOf(file))
  if (!names.has(key)) return undefined
  const one = code.find((it) => {
    let keys = found.get(it)
    if (keys === undefined) found.set(it, (keys = writesOfCode(it)))

    return keys.has(key)
  })

  return one === undefined ? undefined : { node: one.statement, file: one.file }
}
