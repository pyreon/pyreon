// What a route's code can reach, read from the source. A loader that leaves with `redirect()`, `notFound()` or a throw
// decides who sees the page, and so does a guard added to the router after it is created. Neither has a native form,
// and either can sit in another function or another file. So the search follows names: what the functions around the code
// declare, what its module declares, and what other modules of the app export. A package cannot be read.
//
// What code reaches is what it can RUN. A function held under a name (a store's method, a member of an object or a class,
// an export read through a namespace, a function declared inside another) runs only for code that reads that name, so it is
// searched when the name is read: a `login` that throws says nothing about a loader that reads `total`.
//
// Some code runs a function without naming it, and there the value is OPENED, which searches all it holds: an argument of
// a call, unless the call goes to a function of the app, whose own body says what it uses; and an object read by a key
// only known at run time.
//
// A called value that no name leads to is followed to every place that gives it (`route-follow.ts`). What no place
// accounts for is UNKNOWN: the search answers yes, no or "the source does not say", and its caller refuses the last like
// the first. The search may see too much, and must not see too little.

import { isFunctionNode, namesBoundBy, walkFree } from './request-scope'
import { Follower, type PackageCall, type Reaching, type Unknown } from './route-follow'
import { appOf, declaredAt, exportHome, exportOf, factsOf, givenLater, holdsDataOnly, importedModule, isGlob, keyName, list, plainValue, readName, resultsOf, returnedBy, textOf, type AnyNode, type Held, type Known, type Reached, type RouteSource } from './route-source'
import { isDefiner, isForLater, keepsOptions, readsModule, unreadModule, valueOf } from './route-value'

/** Whether this node is what the search is for. */
export type Finds = (node: AnyNode, file: RouteSource) => boolean

export interface ReachOptions {
  /**
   * What ends a function without a result. What a `try` or a promise runs is left out when its handler cannot end so: then
   * nothing leaves it. Given for a route's function and a component; the search then also stops at what it cannot read.
   */
  readonly ends?: Finds
  /** Whether what rejects a promise ends nothing: a component does not wait for one, so what runs in it is left out. */
  readonly ignoresPromises?: boolean
  /** Whether a node is left out: it is not part of the native app, or it runs later. */
  readonly skip?: (node: AnyNode, file: RouteSource) => boolean
  /** Every function of the main file runs, whether or not its name is read. */
  readonly wholeFile?: boolean
  /** Whether something unknown can be what is searched for in this app. */
  readonly isPossible?: (unknown: Unknown, file: RouteSource) => boolean
  /** Only whether there is an answer is asked: something the source does not say ends the search too. */
  readonly whether?: boolean
  /** After how many steps the search gives up: `isCut`. Whoever sets it has to take that for an answer. */
  readonly atMost?: number
}

/** A function held under a name: searched when code that is reached reads the name. */
interface Door extends Pick<Held, 'name' | 'value' | 'getter'> {
  /** The name of a variable, and not of a member. */
  readonly variable?: boolean
}

/** What a search says: what it was for, or what it cannot tell; neither when nothing reached is that. */
export interface Answer {
  readonly found?: Reached | undefined
  readonly unknown?: Unknown | undefined
  /** The calls that give a package an error that was caught, and those that ask a package for something. */
  readonly reports?: readonly PackageCall[]
  readonly asked?: readonly PackageCall[]
  /** The calls of functions that no file of the app sets. */
  readonly missed?: readonly Reached[]
  /** The search gave up: it can have missed something. */
  readonly isCut?: boolean
}

/** The name of a function that only its parameter's use runs: no code reads it. */
const NO_NAME = '\0'

/** Names the language reads itself, on a value it awaits or turns into a text. */
const READ_BY_LANGUAGE = ['then', 'toString', 'valueOf', 'toJSON']

/** The class or object members and the variables that hold a value a name can stand for. */
const canBeRun = (value: AnyNode): boolean => isFunctionNode(value) || value.type === 'Identifier' || value.type === 'MemberExpression'

/** What `node` holds under a name without running it. Naming a function, or a member, runs nothing either. */
function doorOf(node: AnyNode): Door | undefined {
  if (node.type === 'FunctionDeclaration' && node.id != null) return { name: (node.id as AnyNode).name as string, value: node, getter: false, variable: true }
  if (node.type === 'VariableDeclarator') {
    const init = plainValue(node.init as AnyNode | null)

    return init !== undefined && isFunctionNode(init) && (node.id as AnyNode).type === 'Identifier' ? { name: (node.id as AnyNode).name as string, value: init, getter: false, variable: true } : undefined
  }
  if (node.type !== 'Property' && node.type !== 'MethodDefinition' && node.type !== 'PropertyDefinition') return undefined
  const value = plainValue(node.value as AnyNode | null)
  const name = keyName(node)
  if (value === undefined || name === undefined || node.kind === 'constructor') return undefined

  return canBeRun(value) ? { name, value, getter: node.kind === 'get' } : undefined
}

/** The doors a file adds to objects that exist: `api.save = () => …`. */
const assignedDoors = (file: RouteSource): readonly Door[] =>
  factsOf(file).held.flatMap((one) => {
    const value = plainValue(one.value)

    // One under a key only known at run time is found by what it is given to: `route-follow.ts`.
    return one.assigned && one.name !== undefined && value !== undefined && canBeRun(value) ? [{ ...one, value }] : []
  })

/** The object patterns `node` takes a value apart with: a declaration's, a parameter's, an assignment's. */
function patternsOf(node: AnyNode): AnyNode[] {
  if (isFunctionNode(node)) return list(node.params).flatMap(objectPatternsIn)
  if (node.type === 'VariableDeclarator') return objectPatternsIn(node.id as AnyNode)

  return node.type === 'AssignmentExpression' ? objectPatternsIn(node.left as AnyNode) : []
}

function objectPatternsIn(p: AnyNode | null | undefined): AnyNode[] {
  if (p == null) return []
  if (p.type === 'ObjectPattern') return [p, ...list(p.properties).flatMap((prop) => objectPatternsIn((prop.type === 'RestElement' ? prop.argument : prop.value) as AnyNode))]
  if (p.type === 'ArrayPattern') return list(p.elements).flatMap(objectPatternsIn)

  return objectPatternsIn((p.type === 'AssignmentPattern' ? p.left : p.type === 'RestElement' ? p.argument : undefined) as AnyNode | undefined)
}

/** The name a pattern's property reads; undefined for a rest and for a key only known at run time. */
const readByPattern = (prop: AnyNode): string | undefined => (prop.type === 'RestElement' ? undefined : keyName(prop))

/** Whether a pattern takes more of its value than the names it gives. */
const takesUnnamed = (p: AnyNode): boolean => objectPatternsIn(p).some((o) => list(o.properties).some((prop) => readByPattern(prop) === undefined))

/** Every name a module exports, `export *` left out. */
function exportedNames(program: AnyNode): string[] {
  return list(program.body).flatMap((st) => {
    if (st.type === 'ExportDefaultDeclaration') return ['default']
    if (st.type !== 'ExportNamedDeclaration') return []
    const declaration = st.declaration as AnyNode | null
    const declared = declaration == null ? [] : declaration.type === 'VariableDeclaration' ? list(declaration.declarations).flatMap((d) => [...namesBoundBy(d.id as AnyNode)]) : [((declaration.id as AnyNode | null)?.name as string) ?? '']

    return [...declared, ...list(st.specifiers).map((sp) => ((sp.exported as AnyNode).name ?? (sp.exported as AnyNode).value) as string)]
  })
}

const isCall = (node: AnyNode): boolean => node.type === 'CallExpression' || node.type === 'NewExpression'

/** What `callee` can run: the functions it is known to be, or every one that the app holds under the name it calls. */
function runBy(callee: AnyNode, file: RouteSource): readonly Reached[] {
  const at = plainValue(callee)!
  const values = valueOf(at, file)
  if (values !== undefined) return values.filter((it) => it.made === undefined)
  const name = at.type === 'MemberExpression' ? readName(at) : undefined

  return name === undefined ? [] : (appOf(file).held.get(name) ?? []).map(({ value, file: from }) => ({ node: value, file: from }))
}

/** The `import()` that `node`, a value or the declaration of a variable, is. */
function importedBy(node: AnyNode): AnyNode | undefined {
  const value = plainValue(node.type === 'VariableDeclarator' ? (node.init as AnyNode | null) : node)

  return value?.type === 'ImportExpression' ? value : undefined
}

/** `import('./a').then((a) => …)`: the `import()`, and what the function has its module as. */
function importWithThen(call: AnyNode): { readonly pattern: AnyNode | undefined; readonly value: AnyNode } | undefined {
  const callee = plainValue(call.callee as AnyNode)!
  if (!isPromiseStep(callee) || readName(callee) !== 'then') return undefined
  const value = plainValue(callee.object as AnyNode)
  const then = plainValue(list(call.arguments)[0])
  if (value?.type !== 'ImportExpression' || then?.type !== 'ArrowFunctionExpression') return undefined

  return { pattern: list(then.params)[0], value }
}

/** What code uses of the modules around it. One that it only reads members of by name, `(await import('./a')).load()`, is not kept. */
interface Uses {
  readonly called: readonly Reached[]
  /** The modules that it uses whole, and the `import()` that give it such. */
  readonly modules: readonly Reached[]
  readonly imports: readonly AnyNode[]
  /** The variables from around it, and whether it uses more of them than members by name. */
  readonly free: ReadonlyMap<string, boolean>
}

function usesIn({ node: from, file }: Reached): Uses {
  const called: Reached[] = []
  const modules: Reached[] = []
  const imports: AnyNode[] = []
  const free = new Set<string>()
  const whole = new Set<string>()
  const byName = new Set<AnyNode>()
  /** The `import()` that only variables of this code have. */
  const names = new Map<AnyNode, readonly string[]>()
  const give = (pattern: AnyNode | undefined, value: AnyNode | undefined): void => {
    if (value !== undefined && (pattern?.type === 'Identifier' || (pattern?.type === 'ObjectPattern' && !takesUnnamed(pattern)))) names.set(value, [...namesBoundBy(pattern)])
  }
  walkFree(from, (name) => free.add(name), (node) => {
    const object = node.type === 'MemberExpression' ? plainValue(node.object as AnyNode) : undefined
    if (object !== undefined && readName(node) !== undefined && !(object.type === 'ImportExpression' && isPromiseStep(node))) byName.add(object)
    // A `var` can be used after the block it is in.
    if (node.type === 'VariableDeclaration' && node.kind !== 'var') for (const d of list(node.declarations)) give(d.id as AnyNode, plainValue(d.init as AnyNode | null))
    if (node.type === 'Identifier' && !byName.has(node)) whole.add(node.name as string)
    if (node.type === 'ImportExpression' && !byName.has(node)) imports.push(node)
    if (object !== undefined && !byName.has(node)) modules.push(...(valueOf(node, file) ?? []).filter((it) => it.node.type === 'Program'))
    if (!isCall(node)) return true
    called.push(...runBy(node.callee as AnyNode, file))
    const callee = plainValue(node.callee as AnyNode)!
    if (callee.type === 'Identifier') byName.add(callee)
    const loaded = importWithThen(node)
    if (loaded !== undefined) give(loaded.pattern, loaded.value)

    return true
  })

  return { called, modules, imports: imports.filter((node) => names.get(node)?.some((name) => whole.has(name)) ?? true), free: new Map([...free].map((name) => [name, whole.has(name)])) }
}

/** What the platform makes from data, without calling anything in it: `new URL(to.path)`, `console.log(user())`. */
const CALLS_NOTHING = /^(?:URL|URLSearchParams|String|Number|Boolean|BigInt|Date|\w*Error|RegExp|Headers|Math|console|parseInt|parseFloat|isNaN|isFinite|(?:en|de)codeURI(?:Component)?)$/

function callsNothing(call: AnyNode, file: RouteSource): boolean {
  const callee = plainValue(call.callee as AnyNode)!
  const root = callee.type === 'MemberExpression' ? plainValue(callee.object as AnyNode) : callee
  if (root?.type !== 'Identifier' || declaredAt(root.name as string, root, file) !== undefined || file.imported.has(root.name as string)) return false

  // The second argument of `JSON.stringify` and `JSON.parse` can be a function.
  return CALLS_NOTHING.test(root.name as string) || (root.name === 'JSON' && list(call.arguments).length === 1)
}

/** `load().then(…)`: what it is given runs when the promise settles. */
const isPromiseStep = (callee: AnyNode): boolean => callee.type === 'MemberExpression' && /^(?:then|catch|finally)$/.test(readName(callee) ?? '')

/** What an expression hands on: its value, or everything a list holds. */
function partsHandedOn(node: AnyNode): readonly (AnyNode | null | undefined)[] | undefined {
  if (node.type === 'SpreadElement') return [node.argument as AnyNode]

  return node.type === 'ArrayExpression' ? list(node.elements) : resultsOf(node)
}

/** Methods of lists, texts and promises that call the function they are given, and do not keep it. */
const CALLS_BACK = /^(?:then|catch|finally|map|flatMap|filter|find|findLast|findIndex|findLastIndex|some|every|reduce|reduceRight|sort|toSorted|replace|replaceAll)$/

/** `Promise.all`, `Promise.resolve`: what they are given is what the promise has. */
function isPromiseOf(callee: AnyNode, file: RouteSource): boolean {
  const object = callee.type === 'MemberExpression' ? (callee.object as AnyNode) : undefined

  return object?.type === 'Identifier' && object.name === 'Promise' && declaredAt('Promise', object, file) === undefined && /^(?:all|allSettled|any|race|resolve)$/.test(readName(callee) ?? '')
}

/** The expressions a statement throws away: `f()`, `await f()`, `ok || f()`. */
function unusedValues(node: AnyNode | undefined): AnyNode[] {
  const at = plainValue(node)
  if (at?.type === 'UnaryExpression') return unusedValues(at.argument as AnyNode)
  if (at?.type === 'LogicalExpression') return unusedValues(at.right as AnyNode)
  if (at?.type === 'ConditionalExpression') return [at.consequent, at.alternate].flatMap((part) => unusedValues(part as AnyNode))
  if (at?.type === 'SequenceExpression') return list(at.expressions).flatMap(unusedValues)

  return at === undefined ? [] : [at]
}

/** Calls whose answers go where the unused answer of `call` goes: `Promise.all([f()])`, `f().then(…)`. */
function unusedInCall(call: AnyNode, callee: AnyNode, file: RouteSource): AnyNode[] {
  if (callee.type !== 'MemberExpression') return []
  const object = callee.object as AnyNode
  const name = readName(callee) ?? ''
  if (/^(?:then|finally)$/.test(name)) return unusedValues(object)
  const isPromise = object.type === 'Identifier' && object.name === 'Promise' && declaredAt('Promise', object, file) === undefined && /^(?:all|allSettled|any|race)$/.test(name)
  const [all] = list(call.arguments)

  return isPromise && all?.type === 'ArrayExpression' ? list(all.elements).flatMap(unusedValues) : []
}

class Search implements Reaching {
  found: Reached | undefined
  unknown: Unknown | undefined
  readonly reported: PackageCall[] = []
  readonly asked: PackageCall[] = []
  readonly missed: Reached[] = []
  /** Every node searched, and every value opened. */
  private readonly seen = new Set<AnyNode>()
  private readonly opened = new Set<AnyNode>()
  private readonly held = new Set<AnyNode>()
  /** Every name that reached code reads: of a variable, and of a member. */
  private readonly variables = new Set<string>()
  readonly names = new Set<string>(READ_BY_LANGUAGE)
  /** The members of these names that it calls. */
  readonly calledNames = new Set<string>()
  private readonly files = new Set<RouteSource>()
  /** The code whose errors are handled, looked through for modules. */
  private readonly noted = new Set<AnyNode>()
  private readonly doors: { readonly door: Door; readonly file: RouteSource }[] = []
  /** The modules reached code holds whole, each with the exports already searched. */
  private readonly modules = new Map<AnyNode, { readonly file: RouteSource; readonly read: Set<string> }>()
  readonly calls: Reached[] = []
  private readonly follower = new Follower(this)
  /** The code found while other code is searched waits here: an app can be larger than the stack. */
  private readonly waiting: Reached[] = []
  private isSearching = false
  /** So does a value found while another one is opened. */
  private readonly opening: (Reached & { readonly all: boolean })[] = []
  private isOpening = false
  /** Functions that a parameter of an app's function stands for: searched where that is called. */
  private readonly passed = new Set<AnyNode>()
  /** Functions that a package or an element is given. */
  private readonly given = new Set<AnyNode>()
  /** Calls whose result nothing uses: they are there for what they do. */
  private readonly dropped = new Set<AnyNode>()
  /** While every function found is opened, whoever has it. */
  private opensAll = false
  /** Whether reached code spreads an object, which runs its getters. */
  private spreads = false
  /** Whether reached code can run any function found. */
  private everything = false
  /** The functions the search starts from: what they are called with is the router's data. */
  private readonly roots: ReadonlySet<AnyNode>

  constructor(
    root: AnyNode,
    private readonly main: RouteSource,
    private readonly options: ReachOptions,
    private readonly finds: Finds,
  ) {
    this.roots = new Set(valueOf(root, main)?.map((it) => it.node))
    this.run(root, main)
    this.settle()
  }

  private steps = 0

  /** One more value or node is looked at. */
  step(): void {
    this.steps++
  }

  get isCut(): boolean {
    return this.steps > (this.options.atMost ?? Infinity)
  }

  /** Whether the answer is known, so nothing else is searched. */
  get isDone(): boolean {
    return this.found !== undefined || (this.options.whether === true && this.unknown !== undefined) || this.isCut
  }

  /** What code has reached so far; it only grows. */
  private size(): number {
    return this.follower.size() + this.variables.size + this.calledNames.size + this.seen.size + this.opened.size + this.held.size + this.names.size + this.doors.length + this.modules.size + this.calls.length + Number(this.everything) + Number(this.spreads)
  }

  /** Behind a door, an export or a call can be a read of another name, so the pass repeats until nothing is new. */
  private settle(): void {
    for (let known = -1; !this.isDone; ) {
      if (known === this.size() && !this.follower.finish()) return
      known = this.size()
      this.openDoors()
      this.readModules()
      this.follower.settle()
    }
  }

  /** The router calls what the search starts from; a package or an element, what it is given. */
  isGivenAway(fn: AnyNode): boolean {
    return this.roots.has(fn) || this.given.has(fn)
  }

  cannotTell(unknown: Unknown): void {
    if (this.unknown === undefined && this.options.isPossible?.(unknown, this.main) !== false) this.unknown = unknown
  }

  reports(call: Unknown & PackageCall): void {
    if (this.options.ends === undefined) this.cannotTell(call)
    else this.reported.push(call)
  }

  asks(call: PackageCall): void {
    this.asked.push(call)
  }

  misses(call: Reached): void {
    this.missed.push(call)
  }

  private isRun({ name, getter, variable }: Door): boolean {
    return name === undefined || (variable === true ? this.variables : this.names).has(name) || (getter && this.spreads)
  }

  private openAll(value: AnyNode, file: RouteSource): void {
    this.opensAll = true
    this.open(value, file)
    this.opensAll = false
  }

  private openDoors(): void {
    for (const { door, file } of this.doors) {
      if (this.everything) this.openAll(door.value, file)
      else if (this.isRun(door)) this.hold(door.value, file)
      // `{ save: f }` and a call of `x.save`: `f` is called.
      if (door.name !== undefined && this.calledNames.has(door.name) && !isFunctionNode(door.value)) this.follower.call(door.value, [], file, false)
    }
  }

  private readModules(): void {
    for (const [program, { file, read }] of this.modules) {
      if (this.everything) this.openAll(program, file)
      for (const name of [...this.names]) {
        if (read.has(name)) continue
        read.add(name)
        this.runHome(exportOf({ node: program, file }, name).home)
      }
    }
  }

  private runHome(home: Reached | undefined): void {
    if (home?.node.type === 'Program') {
      if (!this.modules.has(home.node)) this.modules.set(home.node, { file: home.file, read: new Set() })
    } else if (home !== undefined) this.runDeclared(home.node, home.file)
  }

  /** The exports of a module that `import()` names are searched where they are read. */
  private readModule(node: AnyNode, file: RouteSource): void {
    const module = importedModule(node)
    if (module !== undefined) this.runHome(exportHome(module, file).home)
  }

  /** Search a declaration, and what its variables are given later. */
  private runDeclared(node: AnyNode, file: RouteSource): void {
    if (!this.seen.has(node)) this.run(node, file)
    this.holdGiven(node, file)
  }

  /** What the variables of a declaration are given later, by whatever code. */
  private holdGiven(node: AnyNode, file: RouteSource): void {
    if (this.held.has(node) || node.id == null) return
    this.held.add(node)
    for (const own of namesBoundBy(node.id as AnyNode)) {
      for (const { target, value } of givenLater(own, file)) {
        if (declaredAt(own, target, file)?.node !== node) continue
        this.takeNames(objectPatternsIn(target))
        if (takesUnnamed(target)) this.open(value, file)
        else this.hold(value, file)
      }
    }
  }

  /** A variable that is reached can hold `value`: its functions are searched, the code that made it is not run. */
  hold(value: AnyNode | null | undefined, file: RouteSource): void {
    const node = plainValue(value)
    if (node === undefined || this.held.has(node) || this.isDone || valueOf(node, file)?.length === 0) return
    this.held.add(node)
    if (isCall(node)) return this.holdResult(node, file)
    const results = resultsOf(node)
    if (results !== undefined) return results.forEach((part) => this.hold(part, file))
    switch (node.type) {
      case 'Identifier':
        return this.holdVariable(node, file)
      case 'SpreadElement':
        return this.hold(node.argument as AnyNode, file)
      case 'ArrayExpression':
        for (const element of list(node.elements)) this.hold(element, file)

        return
      case 'ObjectExpression':
        for (const p of list(node.properties)) {
          const door = doorOf(p)
          if (door !== undefined) this.doors.push({ door, file })
          else this.hold((p.type === 'SpreadElement' ? p.argument : p.value) as AnyNode, file)
        }

        return
      case 'ImportExpression':
        return this.readModule(node, file)
      case 'MemberExpression':
        this.read(node, file)

        return this.hold(node.object as AnyNode, file)
      default:
        this.run(node, file)
    }
  }

  /** What a function that is called back answers can be in the result; what it throws belongs to the call. */
  private holdAnswers(arg: AnyNode, file: RouteSource): void {
    const values = valueOf(arg, file)
    if (values === undefined) return this.open(arg, file)
    for (const it of values) if (it.made === undefined && isFunctionNode(it.node)) for (const result of returnedBy(it.node)) this.hold(result, it.file)
  }

  /** `value = data`: what `data` holds is searched, the code that `data` gets it from is not run. */
  private holdVariable(node: AnyNode, file: RouteSource): void {
    const name = node.name as string
    const declared = declaredAt(name, node, file)
    if (declared?.parameter === true) for (const it of valueOf(node, file) ?? []) if (it.node.type === 'Program') this.runHome(it)
    if (declared === undefined || declared.parameter || declared.node.type !== 'VariableDeclarator') return this.run(node, file)
    this.variables.add(name)
    const id = declared.node.id as AnyNode
    const init = declared.node.init as AnyNode | null
    this.takeNames(objectPatternsIn(id))
    if (takesUnnamed(id)) this.open(init, file)
    else this.hold(init, file)
    this.holdGiven(declared.node, file)
  }

  private holdResult(call: AnyNode, file: RouteSource): void {
    const callee = plainValue(call.callee as AnyNode)!
    const args = list(call.arguments)
    if (isPromiseOf(callee, file)) return args.forEach((arg) => this.hold(arg, file))
    if (callee.type === 'MemberExpression' && CALLS_BACK.test(readName(callee) ?? '') && !appOf(file).held.has(readName(callee)!)) {
      const object = plainValue(callee.object as AnyNode)!
      if (object.type !== 'ImportExpression' || usesIn({ node: call, file }).imports.includes(object)) this.hold(object, file)

      return args.forEach((arg) => this.holdAnswers(arg, file))
    }
    const callees = valueOf(call.callee as AnyNode, file)
    for (const it of callees ?? []) {
      if (it.made === undefined && isFunctionNode(it.node)) for (const result of returnedBy(it.node)) this.hold(result, it.file)
      else if (it.made !== 'package') this.run(it.node, it.file)
    }
    if (!this.isRead(call, file)) this.openArguments(call, file)
  }

  /** Search `from` and everything it names. */
  run(from: AnyNode, file: RouteSource): void {
    this.waiting.push({ node: from, file })
    if (this.isSearching) return
    this.isSearching = true
    for (const next of this.waiting) this.search(next)
    this.waiting.length = 0
    this.isSearching = false
  }

  private search({ node: from, file }: Reached): void {
    if (this.isDone) return
    if (!this.files.has(file)) {
      this.files.add(file)
      for (const door of assignedDoors(file)) this.doors.push({ door, file })
    }
    const free = new Set<string>()
    walkFree(from, (name) => free.add(name), (node) => this.enter(node, from, file))
    for (const name of free) {
      if (this.isDone) return
      const declared = declaredAt(name, from, file)
      const imported = file.imported.get(name)
      if (declared !== undefined) {
        if (!declared.parameter) this.runDeclared(declared.node, file)
      } else if (imported !== undefined) this.runHome(exportHome(imported, file).home)
    }
  }

  private enter(node: AnyNode, from: AnyNode, file: RouteSource): boolean {
    if (this.isDone || this.seen.has(node) || this.options.skip?.(node, file) === true) return false
    if (this.options.ignoresPromises === true && node.async === true) return false
    const isListed = this.options.wholeFile === true && file === this.main
    if (node !== from && this.passed.has(node) && !isListed) return false
    const door = node === from || isListed ? undefined : doorOf(node)
    if (door !== undefined) {
      this.doors.push({ door, file })

      return false
    }
    this.seen.add(node)
    this.step()
    const patterns = patternsOf(node)
    const hit = [node, ...patterns].find((n) => this.finds(n, file))
    if (hit !== undefined) {
      this.found = { node: hit, file }

      return false
    }
    if (this.options.ends !== undefined && this.handles(node, file)) return false
    this.read(node, file)
    this.takeApart(node, patterns, file)

    return !this.isDone
  }

  /** A `try` or a promise with a handler: whether that is what `node` is, searched for what still leaves it. */
  private handles(node: AnyNode, file: RouteSource): boolean {
    if (node.type === 'TryStatement' && node.handler != null) {
      const block = node.block as AnyNode
      this.run(node.handler as AnyNode, file)
      if (node.finalizer != null) this.run(node.finalizer as AnyNode, file)
      if (this.canEnd((node.handler as AnyNode).body as AnyNode, file)) this.run(block, file)
      else {
        this.noteModules(block, file)
        for (const answer of returnedBy({ type: 'ArrowFunctionExpression', body: block })) this.runPromise(answer, file)
      }

      return true
    }
    const callee = node.type === 'CallExpression' ? plainValue(node.callee as AnyNode) : undefined
    const name = callee?.type === 'MemberExpression' ? readName(callee) : undefined
    const args = list(node.arguments)
    const handler = name === 'catch' ? args[0] : name === 'then' ? args[1] : undefined
    if (handler === undefined || !this.isFunction(handler, file) || this.canEnd(handler, file)) return false
    this.noteModules(callee!.object as AnyNode, file)
    this.runNow(callee!.object as AnyNode, file)
    for (const arg of args) this.run(arg, file)

    return true
  }

  /**
   * What `from` throws is handled, so what it runs is not searched. But a variable can keep a module that it names, also in
   * what it calls, and what comes after it reads that: `try { api = await import('./api') } catch {}` and `api.load()`.
   */
  private noteModules(from: AnyNode, file: RouteSource): void {
    const waiting: Reached[] = [{ node: from, file }]
    for (const at of waiting) {
      if (this.noted.has(at.node)) continue
      this.noted.add(at.node)
      this.step()
      const used = usesIn(at)
      waiting.push(...used.called)
      for (const module of used.modules) this.runHome(module)
      for (const node of used.imports) this.readModule(node, at.file)
      for (const [name, isWhole] of used.free) {
        const declared = declaredAt(name, at.node, at.file)
        const imported = declared === undefined ? at.file.imported.get(name) : undefined
        const home = imported === undefined ? undefined : exportHome(imported, at.file).home
        if (home?.node.type !== 'Program') waiting.push(...(home === undefined ? [] : [home]))
        else if (isWhole) this.runHome(home)
        if (declared === undefined || declared.parameter) continue
        const values = [declared.node, ...givenLater(name, at.file).map(({ value }) => value)]
        waiting.push(...values.filter((node) => isWhole || importedBy(node) === undefined).map((node) => ({ node, file: at.file })))
      }
    }
  }

  private isFunction(node: AnyNode, file: RouteSource): boolean {
    const values = valueOf(node, file)

    return values !== undefined && values.length > 0 && values.every((it) => it.made === 'package' || (it.made === undefined && isFunctionNode(it.node)))
  }

  /** Whether a handler can end without a result itself: it throws again, or the source does not say. */
  private canEnd(handler: AnyNode, file: RouteSource): boolean {
    const { found, unknown } = new Search(handler, file, { ends: this.options.ends!, whether: true }, this.options.ends!)

    return found !== undefined || unknown !== undefined
  }

  /** A `try` hands on a promise that nobody awaits in it: what rejects it leaves the `try`. */
  private runPromise(value: AnyNode, file: RouteSource): void {
    if (value.type === 'AwaitExpression') return
    const node = plainValue(value)
    if (node === undefined) return
    const parts = node.type === 'ArrayExpression' ? undefined : partsHandedOn(node)
    if (parts !== undefined) return parts.forEach((part) => part != null && this.runPromise(part, file))
    if (node.type === 'Identifier') {
      const own = declaredAt(node.name as string, node, file)
      if (own?.node.type === 'VariableDeclarator' && own.node.init != null) this.runPromise(own.node.init as AnyNode, file)
    } else if (isCall(node) && !this.answersAtOnce(node, file, 0)) this.run(node, file)
  }

  /** Whether a call goes to functions of the app that answer with a value and not with a promise. */
  private answersAtOnce(call: AnyNode, file: RouteSource, depth: number): boolean {
    if (depth > 8 || !this.isRead(call, file)) return false

    return valueOf(call.callee as AnyNode, file)!.every((it) => it.node.async !== true && returnedBy(it.node).every((r) => !isCall(plainValue(r) ?? r) || this.answersAtOnce(plainValue(r)!, it.file, depth + 1)))
  }

  /** A promise whose rejection is handled: only what its call throws at once leaves it. */
  private runNow(value: AnyNode, file: RouteSource): void {
    const node = plainValue(value)
    if (node === undefined || node.type === 'NewExpression') return
    if (node.type !== 'CallExpression') return this.run(node, file)
    const callee = plainValue(node.callee as AnyNode)!
    if (callee.type === 'MemberExpression' && /^(?:then|catch|finally)$/.test(readName(callee) ?? '')) return this.runNow(callee.object as AnyNode, file)
    const callees = this.isRead(node, file) ? valueOf(callee, file)! : undefined
    const start = callees?.every((it) => it.node.async === true || this.startOf(it.node) !== undefined) === true ? callees : undefined
    if (start === undefined) return this.run(node, file)
    for (const arg of list(node.arguments)) this.run(arg, file)
    for (const it of start) {
      const { statements, answer } = it.node.async === true ? { statements: [], answer: undefined } : this.startOf(it.node)!
      for (const st of statements) this.run(st, it.file)
      if (answer !== undefined) this.runNow(answer, it.file)
    }
  }

  /** The statements of a function and what it answers at its end; undefined when it can answer earlier. */
  private startOf(fn: AnyNode): { readonly statements: readonly AnyNode[]; readonly answer: AnyNode | undefined } | undefined {
    const body = fn.body as AnyNode
    if (body.type !== 'BlockStatement') return { statements: [], answer: body }
    const last = list(body.body).at(-1)

    return last?.type === 'ReturnStatement' && returnedBy(fn).length === 1 ? { statements: list(body.body).slice(0, -1), answer: (last.argument ?? undefined) as AnyNode | undefined } : undefined
  }

  /** The names `node` itself reads, and what it gives away whole. */
  private read(node: AnyNode, file: RouteSource): void {
    if (node.type === 'Identifier') this.variables.add(node.name as string)
    else if (node.type === 'MemberExpression') {
      const name = readName(node)
      if (name === undefined) this.open(node.object as AnyNode, file)
      else this.names.add(name)
    } else if (isCall(node)) this.readCall(node, file)
    else if (node.type === 'TaggedTemplateExpression') {
      this.follower.call(node.tag as AnyNode, [], file, false)
      for (const part of list((node.quasi as AnyNode).expressions)) this.open(part, file)
    } else if (node.type === 'ImportExpression') {
      this.readModule(node, file)
    } else if (node.type === 'ObjectExpression') this.spreads ||= list(node.properties).some((p) => p.type === 'SpreadElement')
    else if (node.type === 'JSXExpressionContainer') this.given.add(plainValue(node.expression as AnyNode)!)
    else if (node.type === 'ExpressionStatement') for (const value of unusedValues(node.expression as AnyNode)) this.dropped.add(value)
    else if (node.type === 'UnaryExpression' && node.operator === 'void') for (const value of unusedValues(node.argument as AnyNode)) this.dropped.add(value)
  }

  private readCall(node: AnyNode, file: RouteSource): void {
    const callee = plainValue(node.callee as AnyNode)!
    if ((this.options.ends !== undefined && isForLater(callee, file)) || (this.options.ignoresPromises === true && isPromiseStep(callee))) return this.leaveOut(list(node.arguments))
    this.calls.push({ node, file })
    if (this.dropped.has(node)) for (const value of unusedInCall(node, callee, file)) this.dropped.add(value)
    // `checks.forEach((check) => check())` uses no result.
    if (callee.type === 'MemberExpression' && readName(callee) === 'forEach') for (const arg of list(node.arguments)) if (arg.type === 'ArrowFunctionExpression') this.dropped.add(plainValue(arg.body as AnyNode)!)
    if (this.isRead(node, file)) for (const arg of list(node.arguments)) this.passOn(arg, file)
    else if (!isDefiner(callee, file) && !keepsOptions(callee, file) && !callsNothing(node, file)) this.openArguments(node, file)
    this.follower.call(node.callee as AnyNode, list(node.arguments), file, this.dropped.has(node))
  }

  /** What runs later is no part of what runs now. */
  private leaveOut(args: readonly AnyNode[]): void {
    for (const arg of args) for (const node of [arg, plainValue(arg)!]) this.passed.add(node)
  }

  /** A function of the app that a function of the app is given runs where that calls its parameter. */
  private passOn(arg: AnyNode, file: RouteSource): void {
    const node = plainValue(arg)
    const values = node === undefined || !/^(?:Identifier|MemberExpression|\w*Function\w*)$/.test(node.type) ? undefined : valueOf(node, file)
    if (values === undefined || values.length === 0 || values.some((it) => it.made !== undefined || !isFunctionNode(it.node))) return
    this.passed.add(arg)
    this.passed.add(node!)
    for (const it of values) this.doors.push({ door: { name: NO_NAME, value: it.node, getter: false }, file: it.file })
  }

  /** Patterns read the members they name. */
  private takeNames(patterns: readonly AnyNode[]): void {
    for (const name of patterns.flatMap((p) => list(p.properties)).map(readByPattern)) if (name !== undefined) this.names.add(name)
  }

  private takeApart(node: AnyNode, patterns: readonly AnyNode[], file: RouteSource): void {
    this.takeNames(patterns)
    if (isFunctionNode(node)) list(node.params).forEach((p, index) => takesUnnamed(p) && this.openParameter(node, index, file, p))
    else if (patterns.some(takesUnnamed)) {
      const value = (node.type === 'VariableDeclarator' ? node.init : node.right) as AnyNode | null
      // A loop's variable: what it goes over is not beside it.
      if (value == null) this.everything = true
      else this.open(value, file)
    }
  }

  /** Whether a call goes to functions of the app, whose own bodies say what they use of the arguments. */
  isRead(call: AnyNode, file: RouteSource): boolean {
    const callees = valueOf(call.callee as AnyNode, file)

    return callees !== undefined && callees.length > 0 && callees.every((it) => it.made === undefined && (isFunctionNode(it.node) || it.node.type.startsWith('Class')))
  }

  private openArguments(call: AnyNode, file: RouteSource): void {
    for (const arg of list(call.arguments)) this.open(arg, file)
  }

  /** `value` goes where what it holds can be run without a name, so all of it is searched. */
  open(value: AnyNode | null | undefined, file: RouteSource): void {
    const node = plainValue(value)
    if (node === undefined || this.isDone) return
    if (!this.opensAll) this.given.add(node)
    if (this.opened.has(node)) return
    this.opened.add(node)
    this.opening.push({ node, file, all: this.opensAll })
    if (this.isOpening) return
    const { opensAll } = this
    this.isOpening = true
    for (const next of this.opening) {
      this.opensAll = next.all
      if (!this.isDone) this.openNext(next)
    }
    this.opening.length = 0
    this.isOpening = false
    this.opensAll = opensAll
  }

  private openNext({ node, file }: Reached): void {
    if (isFunctionNode(node)) {
      this.run(node, file)

      return returnedBy(node).forEach((result) => this.open(result, file))
    }
    if (isCall(node)) return this.openResult(node, file)
    const parts = partsHandedOn(node)
    if (parts !== undefined) return parts.forEach((part) => this.open(part, file))
    this.openMissing(node, file, unreadModule(node, file))
    switch (node.type) {
      case 'Identifier':
        return this.openVariable(node, file)
      case 'MemberExpression': {
        const values = valueOf(node, file)
        if (values === undefined) return this.open(node.object as AnyNode, file)

        return values.forEach((it) => this.openKnown(it))
      }
      case 'ObjectExpression':
        return list(node.properties).forEach((p) => this.openHeld((p.type === 'SpreadElement' ? p.argument : p.value) as AnyNode, file))
      case 'ClassDeclaration':
      case 'ClassExpression':
        for (const m of list((node.body as AnyNode).body)) {
          // What a `static` block holds is code that runs, not a value.
          if (m.type === 'StaticBlock') this.run(m, file)
          else this.openHeld(m.value as AnyNode | null, file)
        }

        return this.open(node.superClass as AnyNode | null, file)
      case 'Program':
        return this.openModule(node, file)
      case 'ThisExpression':
      case 'Super':
      case 'YieldExpression':
        this.everything = true

        return
      default:
        // A value that holds no function, or one the source does not say.
        if (valueOf(node, file) === undefined) this.everything = true
        else valueOf(node, file)!.forEach((it) => it.node !== node && this.openKnown(it))
    }
  }

  private openHeld(value: AnyNode | null, file: RouteSource): void {
    if (value == null) return
    this.run(value, file)
    this.open(value, file)
  }

  private openKnown(it: Known): void {
    // `defineStore(id, setup)`: what the setup returns.
    if (it.made === 'hook' || it.made === 'store') this.openArguments(it.node, it.file)
    else this.open(it.node, it.file)
  }

  /** What a call answers: the results of the app's function, or anything the call was given. */
  private openResult(call: AnyNode, file: RouteSource): void {
    const callee = plainValue(call.callee as AnyNode)!
    if (isGlob(callee)) return this.openMissing(callee, file, holdsDataOnly(call) ? undefined : 'only the bundler knows its modules')
    const callees = valueOf(callee, file)
    const answers = callees?.every((it) => it.made === undefined && isFunctionNode(it.node)) === true
    if (!answers) this.openArguments(call, file)
    this.calls.push({ node: call, file })
    if (callees !== undefined) {
      for (const it of callees) {
        if (it.made === undefined && isFunctionNode(it.node)) for (const result of returnedBy(it.node)) this.open(result, it.file)
        else this.openKnown(it)
      }

      return
    }
    if (!readsModule(call, file)) this.open(callee.type === 'MemberExpression' ? (callee.object as AnyNode) : callee, file)
  }

  /** What is opened is a module that cannot be read. */
  private openMissing(node: AnyNode, file: RouteSource, why: string | undefined): void {
    if (why !== undefined && this.options.ends !== undefined) this.cannotTell({ node, file, why: `\`${textOf({ node, file })}\` cannot be read: ${why}`, kind: 'file' })
  }

  private openVariable(node: AnyNode, file: RouteSource): void {
    const name = node.name as string
    if (name === 'arguments') {
      this.everything = true

      return
    }
    const declared = declaredAt(name, node, file)
    if (declared?.parameter === true) {
      const values = valueOf(node, file)
      if (values !== undefined) return values.forEach((it) => this.openKnown(it))
      if (isFunctionNode(declared.node)) this.openParameter(declared.node, list(declared.node.params).findIndex((p) => namesBoundBy(p).has(name)), file, node)

      return
    }
    const imported = file.imported.get(name)
    const from = declared === undefined && imported !== undefined ? exportHome(imported, file) : undefined
    this.openMissing(node, file, from?.unread)
    const at = declared !== undefined ? { node: declared.node, file } : from?.home
    if (at === undefined) return
    if (at.node.type !== 'VariableDeclarator') return this.open(at.node, at.file)
    this.open(at.node.init as AnyNode | null, at.file)
    for (const own of namesBoundBy(at.node.id as AnyNode)) for (const { value } of givenLater(own, at.file)) this.open(value, at.file)
  }

  private openParameter(fn: AnyNode, index: number, file: RouteSource, at: AnyNode): void {
    if (this.roots.has(fn)) return
    const param = list(fn.params)[index]
    if (param?.type === 'AssignmentPattern') this.open(param.right as AnyNode, file)
    this.follower.opened(fn, index, file, at)
  }

  private openModule(program: AnyNode, file: RouteSource): void {
    for (const name of exportedNames(program)) {
      const { home } = exportOf({ node: program, file }, name)
      if (home === undefined) continue
      this.runHome(home)
      this.open((home.node.type === 'VariableDeclarator' ? home.node.init : home.node) as AnyNode | null, home.file)
    }
    for (const st of list(program.body)) {
      if (st.type !== 'ExportAllDeclaration') continue
      const { home } = exportHome({ module: (st.source as { value: string }).value, name: '*' }, file)
      if (home !== undefined) this.open(home.node, home.file)
    }
  }
}

/** The first node `finds` accepts in what `root` can run, itself included; or what in it the source does not say. */
export function findReached(root: AnyNode, main: RouteSource, options: ReachOptions, finds: Finds): Answer {
  const { found, unknown, reported, asked, missed, isCut } = new Search(root, main, options, finds)

  return found !== undefined ? { found } : { unknown, reports: reported, asked, missed, isCut }
}

/** What a file holds, by what is searched for; an entry goes with the file. */
const heldIn = new WeakMap<RouteSource, Map<Finds, boolean>>()

/** Whether some file of the app has a node that `finds` accepts, reached or not. */
export const isHeld = (finds: Finds, file: RouteSource): boolean =>
  appOf(file).files.some((one) => {
    const answers = heldIn.get(one) ?? new Map<Finds, boolean>()
    heldIn.set(one, answers)
    const answer = answers.get(finds) ?? holds(one, finds)
    answers.set(finds, answer)

    return answer
  })

function holds(file: RouteSource, finds: Finds): boolean {
  let held = false
  for (const st of list(file.program.body)) {
    walkFree(st, () => {}, (node) => {
      held ||= [node, ...patternsOf(node)].some((n) => finds(n, file))

      return !held
    })
  }

  return held
}
