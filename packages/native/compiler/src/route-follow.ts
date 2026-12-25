// Whether the source says what a call runs. `route-reach.ts` searches the code that a name reaches; a function can also
// come from code that nothing here reaches: a handler another file sets, a list another function fills, a parameter.
// So each called value is followed to every place that gives it. A function found there is searched, and a value that no
// place accounts for is reported as unknown: the caller then stops the build instead of taking it for harmless.

import { isFunctionNode, namesBoundBy, walkFree } from './request-scope'
import { assignedTo, callsOf, callsOfUnknown, givenTo, givenToGlobal, givenToUnknown, isHandedOut, isNamedElsewhere, memberName, ReachedCalls, runBy, writtenCall } from './route-calls'
import { appOf, declaredAt, exportHome, givenLater, holdsDataOnly, isGlob, isSame, list, plainParameter, plainValue, readName, resultsOf, returnedBy, textOf, type AnyNode, type Given, type Held, type Known, type Origin, type Reached, type RouteSource } from './route-source'
import { attributeValue, isComponent, propsGiven } from './route-props'
import { isCaught } from './route-errors'
import { bindingIn, DATA, isDefiner, packageOf, readsModule, unreadModule, valueOf } from './route-value'

/** What the search cannot tell, and where. */
export interface Unknown extends Reached {
  readonly why: string
  /** A value the app sets elsewhere and calls, or gives to a package; a file that cannot be read; a package, with what its call is given. */
  readonly kind: 'given' | 'opened' | 'file' | 'package'
  readonly given?: readonly AnyNode[]
}

/** A reached call of a package that cannot be read. */
export interface PackageCall extends Reached {
  readonly module: string
}

/** The search as this file uses it. */
export interface Reaching {
  /** The calls of reached code. */
  readonly calls: readonly Reached[]
  /** The names reached code reads, and the members of these names it calls. */
  readonly names: Set<string>
  readonly calledNames: Set<string>
  /** Whether the answer is known, so nothing else is followed. */
  readonly isDone: boolean
  /** One more value is followed. */
  step(): void
  /** Whether the router, a package or an element calls the function, with what is theirs. */
  isGivenAway(fn: AnyNode): boolean
  /** Whether a call goes to functions of the app only. */
  isRead(call: AnyNode, file: RouteSource): boolean
  run(node: AnyNode, file: RouteSource): void
  open(node: AnyNode, file: RouteSource): void
  hold(node: AnyNode, file: RouteSource): void
  cannotTell(unknown: Unknown): void
  /** A package is given an error that was caught: it reports it. */
  reports(call: Unknown & PackageCall): void
  /** A package is asked for something that the code uses. */
  asks(call: PackageCall): void
  /** The code calls a function that no file of the app sets. */
  misses(call: Reached): void
}

/**
 * What is done with a value: it is `called`, a member of it is `read`, a package has it, which `opened` it, or nothing,
 * and the calls that `created` it are what is looked for. In front, how that is reached from the value: `[]` through something it holds, `()` through what calling it answers. So
 * `for (const f of all) f()` uses `all` as `[]called`, and `make()()` uses `make` as `()called`.
 */
type End = 'called' | 'read' | 'opened' | 'created'
type Use = End | `[]${string}` | `()${string}`

const ANY_CALLED = '[]called'

/** Something that a value holds is used so. A list in a list counts as one. */
const held = (use: Use): Use => (use.startsWith('[]') ? use : `[]${use}`)

/** What calling a value answers is used so. */
const answer = (use: Use): Use => `()${use}`

/** The use without its first step. */
const rest = (use: Use): Use => (/^(?:\[\]|\(\))/.test(use) ? (use.slice(2) as Use) : use)

/** A value that is put back into where it comes from is used in ever more steps: `next = next()`. */
const isDeep = (use: Use): boolean => use.lastIndexOf(')') > 7 || use.lastIndexOf(']') > 7

const isCalled = (use: Use): boolean => use === 'called' || (use.startsWith('()') && !isCreated(use))

const isCreated = (use: Use): boolean => use.endsWith('created')

/** The call whose value is followed; `dropped`: for what it does, and not for what it answers. */
interface FollowedCall extends Reached {
  readonly dropped: boolean
  readonly given: readonly AnyNode[]
}

/**
 * The reached calls; when none of them runs the function (it was found by its name, or gives something a handler), all
 * calls of the app that name it; and then those that do not say what they run.
 */
type Among = 'reached' | 'app' | 'unknown'

/**
 * Where the variables are declared that keep a followed value. A function that holds them all got it from the call that
 * runs it now; any other one can have been called at any time (`setExpired(f)`), so all its calls count.
 */
type Kept = Holder | 'anywhere' | undefined

/** A function of a file, and the one it is in. */
interface Holder {
  readonly file: RouteSource
  readonly start: number
  readonly end: number
  readonly around: Holder | undefined
}

/** The functions of a file in the order they start. They go with the file. */
const holdersIn = new WeakMap<RouteSource, readonly Holder[]>()

function holdersOf(file: RouteSource): readonly Holder[] {
  const known = holdersIn.get(file)
  if (known !== undefined) return known
  const functions: AnyNode[] = []
  walkFree(file.program, () => {}, (node) => {
    if (isFunctionNode(node)) functions.push(node)

    return true
  })
  const all: Holder[] = []
  for (const { start = 0, end = 0 } of functions.sort((a, b) => a.start! - b.start! || b.end! - a.end!)) all.push({ file, start, end, around: holding(all.at(-1), start, end) })
  holdersIn.set(file, all)

  return all
}

/** The innermost of `from` and the functions around it that holds a place. */
function holding(from: Holder | undefined, start: number, end: number): Holder | undefined {
  let holder = from
  while (holder !== undefined && (holder.start > start || holder.end < end)) holder = holder.around

  return holder
}

/**
 * Where a variable that `node` declares is kept: in the innermost function around it. The same functions hold that one
 * and the variable, so what two variables of a function keep is followed once, and not once for each.
 */
function keptBy({ start, end }: AnyNode, file: RouteSource): Kept {
  if (start === undefined || end === undefined) return 'anywhere'
  const holders = holdersOf(file)
  let [low, high] = [0, holders.length]
  while (low < high) {
    const middle = (low + high) >> 1
    if (holders[middle]!.start <= start) low = middle + 1
    else high = middle
  }

  return holding(holders[low - 1], start, end) ?? 'anywhere'
}

/** The same for what is kept already and is now found at `node`, or in a variable there: the function around both. */
const keptAround = (kept: Kept, { start, end }: AnyNode, file: RouteSource): Kept =>
  typeof kept !== 'object' ? kept : kept.file !== file || start === undefined || end === undefined ? 'anywhere' : (holding(kept, start, end) ?? 'anywhere')

/** A value to be followed, and for what. */
interface Followed extends Reached {
  readonly use: Use
  readonly at: FollowedCall | undefined
  readonly kept: Kept
}

interface Parameter {
  readonly fn: AnyNode
  readonly file: RouteSource
  readonly index: number
  readonly use: Use
  /** The call that needs it. */
  readonly call: FollowedCall
  /** Whether what it was called with is kept, so that every call counts. */
  readonly isKept: boolean
  /** The calls it is compared with. */
  among: Among
  /** How many calls of each list are compared with it. */
  compared: Map<readonly Reached[], number>
  /** The calls of the app it is compared with. */
  ofApp?: readonly Reached[]
  /** Whether a call that runs the function is known. */
  met: boolean
  /** Whether a call that the source says runs it, or something the function is given to, sets the parameter. */
  isSet: boolean
  /** Whether the function is given to one of the app, which can call it under another name. */
  passed: boolean
}

/** The methods of what the language, the platform and `signal(…)` make (`map`, `then`, `toFixed`, `json`, `peek`). */
const PLATFORM_METHODS: ReadonlySet<string> = new Set([
  'peek',
  'set',
  'update',
  'subscribe',
  ...['Object', 'Function', 'String', 'Number', 'Boolean', 'BigInt', 'Symbol', 'Array', 'Map', 'Set', 'WeakMap', 'WeakSet', 'Date', 'RegExp', 'Promise', 'Error', 'ArrayBuffer', 'DataView', 'URL', 'URLSearchParams', 'Headers', 'Request', 'Response', 'Blob', 'FormData', 'AbortController', 'AbortSignal', 'EventTarget', 'TextEncoder', 'TextDecoder', 'ReadableStream']
    .map((name) => (globalThis as unknown as Record<string, { readonly prototype?: object } | undefined>)[name]?.prototype)
    .flatMap((prototype) => (prototype === undefined ? [] : Object.getOwnPropertyNames(prototype))),
])

/** The methods that give an array, a map, a set or a signal what it holds. */
const PUTS = /^(?:push|unshift|splice|fill|add|set|update)$/

/** `f.call(…)`, `f.apply(…)`, `f.bind(…)`: the function itself. */
const CALLS_ITS_OBJECT = /^(?:call|apply|bind)$/

const isCall = (node: AnyNode): boolean => node.type === 'CallExpression' || node.type === 'NewExpression'

const objectOf = (callee: AnyNode): readonly AnyNode[] => (callee.type === 'MemberExpression' ? [callee.object as AnyNode] : [])

const isFunctionType = (p: AnyNode | undefined): boolean => ((p?.typeAnnotation as AnyNode | undefined)?.typeAnnotation as AnyNode | undefined)?.type === 'TSFunctionType'

export class Follower {
  private readonly followed = new Map<string, Set<AnyNode>>()
  /** By app: the lists of it that were followed, each once for every use. */
  private readonly lists = new Map<object, Set<string>>()
  private readonly parameters: Parameter[] = []
  private readonly byFunction = new Map<AnyNode, Parameter[]>()
  /** The reached calls, and those that made what reached code uses. */
  private readonly calls = new ReachedCalls()
  /** By the calls that do not say what they run: the uses in which all they give is followed. */
  private readonly ofUnknown = new Map<readonly Reached[], Set<string>>()
  private readonly created = new Set<AnyNode>()
  /** The calls of packages that are there for what they do. */
  private readonly ofPackages: (Unknown & PackageCall)[] = []
  private at: FollowedCall | undefined
  private kept: Kept
  /** What is found while a value is followed waits here: an app can be larger than the stack. */
  private readonly waiting: Followed[] = []
  private isFollowing = false

  constructor(private readonly search: Reaching) {}

  /** What it has followed so far; it only grows. */
  size(): number {
    return [...this.followed.values()].reduce((sum, nodes) => sum + nodes.size, this.parameters.length + this.calls.all.length + this.parameters.filter((p) => p.met).length)
  }

  /** What a use is told apart by: a value is followed once for each. */
  private keyOf(use: string): string {
    const { kept } = this

    return `${use} ${this.at?.dropped} ${typeof kept === 'object' ? `${kept.start} ${kept.file.path}` : kept}`
  }

  /** Whether `node` is met for the first time in this use. */
  private isNew(node: AnyNode, use: string): boolean {
    const key = this.keyOf(use)
    const nodes = this.followed.get(key) ?? new Set()
    this.followed.set(key, nodes)

    return !nodes.has(node) && nodes.add(node) !== undefined
  }

  /** Whether a list of the app of `file` is met for the first time in this use: what it holds is the same each time. */
  private isNewList(what: string, file: RouteSource, use: string): boolean {
    const app = appOf(file)
    const known = this.lists.get(app) ?? new Set()
    this.lists.set(app, known)
    const key = `${what} ${this.keyOf(use)}`

    return !known.has(key) && known.add(key) !== undefined
  }

  /** Follow what the call of `callee` runs. */
  call(callee: AnyNode, given: readonly AnyNode[], file: RouteSource, dropped: boolean): void {
    this.from({ node: callee, file, dropped, given }, undefined, () => this.follow(callee, file, 'called'))
  }

  /** Follow for a call, or for a value that is kept. */
  private from(at: FollowedCall | undefined, kept: Kept, follow: () => void): void {
    const around = [this.at, this.kept] as const
    this.at = at
    this.kept = kept
    follow()
    ;[this.at, this.kept] = around
  }

  /** Follow what the variable, or the object in it, was given at another time. */
  private keptIn(home: Reached | undefined, follow: () => void): void {
    const kept = home === undefined ? 'anywhere' : this.kept === undefined ? keptBy(home.node, home.file) : keptAround(this.kept, home.node, home.file)
    this.from(this.at, kept, follow)
  }

  /** The declaration of the variable that `node` starts from. */
  private rootOf(node: AnyNode, file: RouteSource): Reached | undefined {
    let at = plainValue(node)
    while (at?.type === 'MemberExpression') at = plainValue(at.object as AnyNode)
    const own = at?.type === 'Identifier' ? declaredAt(at.name as string, at, file) : undefined

    return own === undefined || own.parameter ? undefined : { node: own.node, file }
  }

  /** Compare the parameters met so far with the calls met so far. */
  settle(): void {
    for (const call of this.search.calls.slice(this.reached)) this.count(call)
    this.reached = this.search.calls.length
    for (const parameter of this.parameters) this.from(parameter.call, parameter.isKept ? 'anywhere' : undefined, () => this.compare(parameter))
  }

  /** A package, or code that is not said, has what `fn` is called with. */
  opened(fn: AnyNode, index: number, file: RouteSource, at: AnyNode): void {
    this.from({ node: at, file, dropped: false, given: [] }, undefined, () => {
      if (isComponent(fn, file)) this.allProps(fn, file)
      else this.need(fn, index, file, 'opened')
    })
  }

  /** The reached calls that run `fn` or are given it. */
  private reachedCallsOf(fn: AnyNode, file: RouteSource): readonly Reached[] {
    const it = { fn, file, among: 'reached', passed: false } as const

    return this.calls.of(fn, file, false).flat().filter(({ node, file: from }) => {
      const { callee, args } = writtenCall(node)

      return this.runs(callee, from, it) || args.some((arg) => this.isIt(arg, from, it))
    })
  }

  /** Nothing new is reached: whether a parameter is to be compared with more calls. */
  finish(): boolean {
    const isTheirs = (p: Parameter): boolean => this.search.isGivenAway(p.fn) || isHandedOut(p.fn, p.file)
    const waiting = this.parameters.filter((p) => p.isKept || (!p.met && !isTheirs(p)))
    const next = waiting.filter((p) => p.among !== 'unknown')
    for (const parameter of next) Object.assign(parameter, { among: parameter.among === 'reached' ? 'app' : 'unknown', compared: new Map() })
    if (next.length > 0) return true
    // No other call of the app runs the function: it does not run. Unless there are files this compile does not know.
    for (const { call, use, ...p } of waiting) {
      const { complete, broken } = appOf(p.file)
      const isSet = complete ? p.isSet || isTheirs({ call, use, ...p }) : p.met ? !isNamedElsewhere(p.fn, p.file) : isTheirs({ call, use, ...p })
      if (isCreated(use) || isSet) continue
      const why = use === 'opened' ? `\`${textOf(call)}\` can hold a function that is passed in elsewhere` : this.givenLater(call)
      if (!complete) this.search.cannotTell({ ...call, why, kind: use === 'opened' ? 'opened' : 'given' })
      else if (broken.length > 0) this.search.cannotTell({ ...call, why: `${why}, and '${broken[0]!}' cannot be read: it has a syntax error`, kind: 'file' })
      else if (use === 'called') this.search.misses(call)
    }
    for (const call of this.ofPackages) {
      if (call.given!.some((arg) => isCaught(arg, call.file, (fn, file) => this.reachedCallsOf(fn, file)))) this.search.reports(call)
      else this.search.cannotTell(call)
    }

    return false
  }

  private reached = 0

  private count(call: Reached): void {
    if (this.created.has(call.node)) return
    this.created.add(call.node)
    this.calls.add(call)
  }

  /** The calls that a value came out of have run: what they were given can be what it uses. */
  private countOrigin(of: Origin | undefined, seen = new Set<Origin>()): void {
    if (of === undefined || seen.has(of)) return
    seen.add(of)
    if (of.call !== undefined) this.count(of.call)
    for (const one of of.of) this.countOrigin(one, seen)
  }

  private givenLater(at: Reached): string {
    return `\`${textOf(at).split('\n')[0]!.slice(0, 60)}(…)\` runs a function that is set or passed in elsewhere`
  }

  private cannotTell(why = this.givenLater(this.at!), kind: Unknown['kind'] = 'given'): void {
    this.search.cannotTell({ ...this.at!, why, kind })
  }

  private follow(value: AnyNode | null | undefined, file: RouteSource, use: Use): void {
    const node = plainValue(value)
    if (node === undefined || DATA.test(node.type)) return
    this.from(this.at, keptAround(this.kept, node, file), () => {
      if (this.isNew(node, use)) this.waiting.push({ node, file, use, at: this.at, kept: this.kept })
    })
    if (this.isFollowing) return
    this.isFollowing = true
    for (const next of this.waiting) if (!this.search.isDone) this.from(next.at, next.kept, () => this.step(next))
    this.waiting.length = 0
    this.isFollowing = false
  }

  private step({ node, file, use }: Followed): void {
    this.search.step()
    if (use === 'opened') return this.search.open(node, file)
    if (isDeep(use)) return isCreated(use) ? undefined : this.anyDepth(node, file)
    if (isCreated(use) && isCall(node)) this.count({ node, file })
    if (isFunctionNode(node) || node.type.startsWith('Class')) return this.fn(node, file, use)
    const results = resultsOf(node)
    if (results !== undefined) return results.forEach((part) => this.follow(part, file, use))
    if (node.type === 'ArrayExpression' || node.type === 'ObjectExpression') return this.literal(node, file, use)
    if (node.type === 'CallExpression') return this.result(node, file, use)
    if (node.type !== 'Identifier' && node.type !== 'MemberExpression') return this.other(node, file, use)
    if (use === 'called') this.fromPackage(node, file)
    if (node.type === 'Identifier') this.variable(node, file, use)
    else this.member(node, file, use)
  }

  /** An array or an object, written out. */
  private literal(node: AnyNode, file: RouteSource, use: Use): void {
    if (use.startsWith('[]')) this.members(node, file, use)
    else if (use !== 'read' && !isCreated(use)) this.search.hold(node, file)
  }

  /** `this`, a new instance, a module: what they hold is found by its name. */
  private other(node: AnyNode, file: RouteSource, use: Use): void {
    if (this.cannotRead(node, file) || isCreated(use)) return
    if (valueOf(node, file) === undefined && !/^(?:ThisExpression|Super|NewExpression|TaggedTemplateExpression|ImportExpression)$/.test(node.type)) this.cannotTell()
    else if (use.startsWith('[]')) this.search.open(node, file)
  }

  /** Whether `node` is a module of the app that is not there, or a member of one. */
  private cannotRead(node: AnyNode, file: RouteSource): boolean {
    const why = unreadModule(node, file)
    if (why !== undefined) this.cannotTell(`\`${textOf({ node, file })}\` cannot be read: ${why}`, 'file')

    return why !== undefined
  }

  /** Whatever the value holds or answers, and what that holds or answers, can be called. */
  private anyDepth(node: AnyNode, file: RouteSource): void {
    this.search.open(node, file)
    for (const use of ['called', '[]called', '()called'] as const) this.follow(node, file, use)
  }

  private fn(node: AnyNode, file: RouteSource, use: Use): void {
    if (use === 'read' || (isCreated(use) && !use.startsWith('()'))) return
    if (!isCreated(use)) this.search.run(node, file)
    if (use.startsWith('()')) return this.answers(node, file, rest(use))
    // Nothing uses the result of the call, so nothing uses what the function answers with either.
    if (use === 'called' && this.at!.dropped) for (const last of returnedBy(node).map(plainValue)) if (last?.type === 'CallExpression') this.follow(last.callee as AnyNode, file, 'called')
  }

  /** `requireUser()` of a package that cannot be read, called for nothing but what it does: it can leave the page. */
  private fromPackage(node: AnyNode, file: RouteSource): void {
    // `requireUser().then(…)`: the call before it is the one of the package.
    const module = node.type === 'MemberExpression' && /^(?:then|finally)$/.test(readName(node) ?? '') ? undefined : packageOf(node, file)
    if (module === undefined) return
    const call = { ...this.at!, node, file, module }
    if (this.at!.dropped) this.ofPackages.push({ ...call, why: `\`${textOf({ node, file })}(…)\` is called for what it does, and the compiler cannot read the package '${module}'`, kind: 'package' })
    else this.search.asks(call)
  }

  /** Something that an array or an object holds is used. */
  private members(node: AnyNode, file: RouteSource, use: Use): void {
    for (const p of node.type === 'ArrayExpression' ? list(node.elements) : list(node.properties)) {
      if (p == null) continue
      if (p.type === 'SpreadElement') this.follow(p.argument as AnyNode, file, use)
      else this.follow((node.type === 'ArrayExpression' ? p : p.value) as AnyNode, file, rest(use))
    }
  }

  private variable(node: AnyNode, file: RouteSource, use: Use): void {
    const name = node.name as string
    const own = declaredAt(name, node, file)
    if (own?.parameter === true) {
      const values = valueOf(node, file)
      if (values !== undefined) {
        for (const it of values) if (it.made === undefined) this.follow(it.node, it.file, use)

        return rest(use) === use ? undefined : this.handed(node, file, use)
      }
      // What a `catch` names is an error.
      if (isFunctionNode(own.node)) this.parameter(own.node, name, file, use)

      return
    }
    if (own !== undefined) {
      // What a pattern takes is known by its value: `const { list } = kit`, and `kit.list.push(f)` elsewhere.
      if ((own.node.id as AnyNode | undefined)?.type === 'ObjectPattern') {
        for (const it of valueOf(node, file) ?? []) if (it.made === undefined) this.follow(it.node, it.file, use)
        if (rest(use) !== use) this.handed(node, file, use)
      }

      return this.declared(own.node, name, file, use)
    }
    const from = file.imported.get(name)
    if (from === undefined) return name === 'arguments' && !isCreated(use) ? this.cannotTell() : givenToGlobal(name, file).forEach((one) => this.heldUnder(one, use))
    const { home, unread } = exportHome(from, file)
    if (unread !== undefined) this.cannotTell(`\`${textOf({ node, file })}\` cannot be read: ${unread}`, 'file')
    else if (home !== undefined) this.declared(home.node, home.name, home.file, use)
  }

  private declared(node: AnyNode, name: string, file: RouteSource, use: Use): void {
    if (node.type !== 'VariableDeclarator') return this.follow(node, file, use)
    const id = node.id as AnyNode
    if (id.type === 'Identifier') this.follow(node.init as AnyNode | null, file, use)
    else this.unpacked(id, name, node.init as AnyNode | null, file, use)
    for (const given of givenLater(name, file)) if (declaredAt(name, given.target, file)?.node === node) this.keptIn({ node, file }, () => this.given(given, name, file, use))
    if (rest(use) !== use && id.type === 'Identifier') this.handed(id, file, use)
  }

  private given({ target, value, each }: Given, name: string, file: RouteSource, use: Use): void {
    if (target.type !== 'Identifier') this.unpacked(target, name, value, file, use)
    else this.follow(value, file, each ? held(use) : use)
  }

  /** `const { name } = value`, `const [name] = value` */
  private unpacked(pattern: AnyNode, name: string, value: AnyNode | null, file: RouteSource, use: Use): void {
    if (value === null) return
    const bound = pattern.type === 'ObjectPattern' ? bindingIn(pattern, name) : undefined
    if (bound === undefined) return this.follow(value, file, held(use))
    for (const fallback of bound.defaults) this.follow(fallback, file, use)
    const key = bound.keys.at(-1)
    if (key === undefined) this.follow(value, file, use)
    else this.key(key, value, file, use)
  }

  private member(node: AnyNode, file: RouteSource, use: Use): void {
    const object = node.object as AnyNode
    const name = readName(node)
    if (use === 'called' && name !== undefined && CALLS_ITS_OBJECT.test(name)) return this.follow(object, file, 'called')
    if (this.cannotRead(node, file)) return
    if (name === undefined || /^\d+$/.test(name)) return this.follow(object, file, held(use))
    const values = valueOf(node, file)
    if (rest(use) !== use) this.handed(node, file, use)
    if (values === undefined || this.isContent(object, file)) this.key(name, object, file, use)
    else for (const it of values) this.known(it, name, object, file, use)
  }

  private known(it: Known, name: string, object: AnyNode, file: RouteSource, use: Use): void {
    this.countOrigin(it.origin)
    if (it.made === undefined) return this.follow(it.node, it.file, use)
    if (it.made !== 'package') return
    if (isCalled(use)) this.handlers(object, file)
    for (const one of assignedTo(object, file)) if (one.name === undefined || one.name === name) this.heldUnder(one, use, this.rootOf(object, file))
    // `mergeProps(defaults, props).save`: a member of what the package was given.
    if (isCall(it.node)) for (const arg of list(it.node.arguments)) if (/^(?:Identifier|MemberExpression)$/.test(arg.type) && valueOf(arg, it.file) === undefined) this.key(name, arg, it.file, use)
  }

  /** The member `name` of an object the source does not say: whatever the app holds under that name. */
  private key(name: string, object: AnyNode, file: RouteSource, use: Use): void {
    const at = plainValue(object)
    const own = at?.type === 'Identifier' ? declaredAt(at.name as string, at, file) : undefined
    if (own?.parameter === true && isFunctionNode(own.node) && isComponent(own.node, file)) return this.prop(name, own.node, file, use)
    if (at !== undefined && !this.isNew(at, `${use} ${name}`)) return
    const known = this.byName(name, file, use)
    for (const one of assignedTo(object, file)) if (one.name === undefined) this.heldUnder(one, use, this.rootOf(object, file))
    // The function can use what the call that made its object was given: `one = make(f)` and `one.run()`.
    if (isCalled(use) && known) return this.follow(object, file, 'created')
    if (isCalled(use) && PLATFORM_METHODS.has(name)) return
    // Nothing of the app has the name: it can only be one that is known at run time.
    if (isCalled(use) && this.isNewList('unnamed', file, use)) for (const one of appOf(file).unnamed) this.heldUnder(one, use)
    this.follow(object, file, 'read')
  }

  /** Whatever the app holds under a name; whether it holds anything. */
  private byName(name: string, file: RouteSource, use: Use): boolean {
    const places = appOf(file).held.get(name) ?? []
    this.search.names.add(name)
    if (isCalled(use)) this.search.calledNames.add(name)
    if (this.isNewList(`held ${name}`, file, use)) for (const one of places) if (isCalled(use) || one.assigned) this.heldUnder(one, use)

    return places.length > 0
  }

  /** The prop `name` of a component: what the elements of the app give it. */
  private prop(name: string, fn: AnyNode, file: RouteSource, use: Use): void {
    if (!this.isNew(fn, `${use} ${name}`)) return
    for (const { given, from, element } of propsGiven(fn, file)) {
      if (given.type !== 'JSXAttribute') this.follow({ type: 'MemberExpression', object: given, property: { type: 'Identifier', name }, computed: false, start: given.start!, end: given.end! }, from, use)
      else if ((given.name as { name?: unknown }).name === name) this.follow(attributeValue(given), from, use)
      if (name === 'children') for (const child of list(element?.children)) this.follow(attributeValue({ type: 'JSXAttribute', value: child }), from, use)
    }
  }

  private allProps(fn: AnyNode, file: RouteSource): void {
    if (!this.isNew(fn, 'props')) return
    for (const { given, from } of propsGiven(fn, file)) this.follow(given.type === 'JSXAttribute' ? attributeValue(given) : given, from, 'opened')
  }

  /** What an object that exists is given; `to`: the one it is given to, when that is said. */
  private heldUnder(one: Held & Reached, use: Use, to?: Reached): void {
    if (this.kept !== 'anywhere' && one.assigned) return this.keptIn(to, () => this.heldUnder({ ...one, assigned: false }, use))
    const value = plainValue(one.value)
    if (one.getter && value !== undefined && isFunctionNode(value)) {
      this.search.run(value, one.file)
      for (const result of returnedBy(value)) this.follow(result, one.file, use)
    } else this.follow(value, one.file, use)
  }

  /** What a call answers is used. */
  private result(call: AnyNode, file: RouteSource, use: Use): void {
    const callee = plainValue(call.callee as AnyNode)!
    if (isGlob(callee)) return holdsDataOnly(call) ? undefined : this.cannotTell(`\`${textOf({ node: callee, file })}(…)\` gives modules that only the bundler knows`, 'file')
    const object = callee.type === 'MemberExpression' ? (callee.object as AnyNode) : undefined
    const name = object === undefined ? undefined : readName(callee)
    if (object !== undefined && name !== undefined && CALLS_ITS_OBJECT.test(name)) return this.follow(object, file, name === 'bind' ? use : answer(use))
    const callees = valueOf(callee, file)
    if (callees !== undefined) return callees.forEach((it) => this.answered(it, call, file, use))
    this.follow(callee, file, answer(use))
    // `rows.filter(…)`, `handlers.get(key)`: something the object holds.
    if (object === undefined || (name !== undefined && !PLATFORM_METHODS.has(name) && appOf(file).held.has(name))) return
    if (!readsModule(call, file)) this.follow(object, file, held(use))
    this.givenBack(call, file, use)
  }

  private answers(fn: AnyNode, file: RouteSource, use: Use): void {
    if (fn.generator === true && !isCreated(use)) this.search.open(fn, file)
    for (const result of returnedBy(fn)) this.follow(result, file, use)
  }

  private answered(it: Known, call: AnyNode, file: RouteSource, use: Use): void {
    this.countOrigin({ call: { node: call, file }, of: it.origin === undefined ? [] : [it.origin] })
    if (it.made === undefined && isFunctionNode(it.node)) return this.answers(it.node, it.file, use)
    if (it.made !== 'package') return
    const callee = plainValue(call.callee as AnyNode)!
    // `current()` and `handlers.get(key)`
    const from = [callee, ...objectOf(callee)]
    const keeper = from.find((one) => this.isKeeper(one, file) || this.isContent(one, file))
    if (keeper !== undefined) this.follow(keeper, file, held(use))
    else if (isDefiner(callee, file) || this.isGlobal(from.at(-1)!, file)) {
      if (use !== 'called' || !isDefiner(callee, file)) this.givenBack(call, file, use)
    } else if (use !== 'read' && !isCreated(use)) for (const arg of list(call.arguments)) this.search.open(arg, file)
  }

  /** The platform and `signal(…)` answer with what they are given: `Object.values(api)`, `rows.map((row) => row.run)`. */
  private givenBack(call: AnyNode, file: RouteSource, use: Use): void {
    const inner = rest(use)
    for (const arg of list(call.arguments)) {
      const fn = plainValue(arg)
      if (fn !== undefined && isFunctionNode(fn)) for (const result of returnedBy(fn)) this.follow(result, file, inner)
      else this.follow(arg.type === 'SpreadElement' ? (arg.argument as AnyNode) : arg, file, held(inner))
      // `signal(f)()`
      if (use.startsWith('()') && arg.type !== 'SpreadElement') this.follow(arg, file, inner)
    }
  }

  private isGlobal(node: AnyNode, file: RouteSource): boolean {
    const at = plainValue(node)

    return at?.type === 'Identifier' && declaredAt(at.name as string, at, file) === undefined && !file.imported.has(at.name as string)
  }

  /** Whether `node` keeps what the app puts into it and gives it back: `signal(…)`, `new Map()`. */
  private isKeeper(node: AnyNode, file: RouteSource): boolean {
    return this.madeBy(node, file, (callee, it) => isDefiner(callee, it.file) || (it.node.type === 'NewExpression' && this.isGlobal(callee, it.file)))
  }

  /** Whether `node` comes out of such a value: `user()`, `handlers.get(key)`. */
  private isContent(node: AnyNode, file: RouteSource): boolean {
    return this.madeBy(node, file, (callee, it) => {
      return [callee, ...objectOf(callee)].some((from) => this.isKeeper(from, it.file) || (from !== node && this.isContent(from, it.file)))
    })
  }

  private madeBy(node: AnyNode, file: RouteSource, by: (callee: AnyNode, it: Known) => boolean): boolean {
    return valueOf(node, file)?.some((it) => it.made === 'package' && isCall(it.node) && by(plainValue(it.node.callee as AnyNode)!, it)) === true
  }

  /** What an array, a map or a signal is given is what it holds: a function, or a list of them. */
  private handed(to: AnyNode, file: RouteSource, use: Use): void {
    const inner = rest(use)
    const hold = (value: AnyNode, from: RouteSource): void => {
      this.follow(value, from, inner)
      if (plainValue(value)?.type !== 'ObjectExpression') this.follow(value, from, held(inner))
    }
    const home = this.rootOf(to, file)
    const isPut = (method: string | undefined): boolean => method === undefined || PUTS.test(method)
    const put = ({ node, file: from }: Reached): void => {
      for (const arg of list(node.arguments)) {
        const fn = plainValue(arg)
        hold(arg.type === 'SpreadElement' ? (arg.argument as AnyNode) : arg, from)
        // `handlers.update((all) => [...all, f])`
        if (fn !== undefined && isFunctionNode(fn)) for (const result of returnedBy(fn)) hold(result, from)
      }
    }
    for (const one of assignedTo(to, file)) this.heldUnder(one, inner, home)
    for (const call of givenTo(to, file, isPut)) this.keptIn(home, () => put(call))
    // What puts something into an object that can be any does not say where it is kept.
    this.keptIn(undefined, () => {
      const unknown = givenToUnknown(to, file, isPut)
      if (unknown.length > 0 && this.isNewList('puts', file, inner)) for (const call of unknown) put(call)
    })
  }

  /** A client of a package runs the functions that it is given later: `http.onUnauthorized(() => …)`. */
  private handlers(client: AnyNode, file: RouteSource): void {
    if (!/^(?:Identifier|MemberExpression)$/.test(plainValue(client)!.type) || !this.isNew(client, ANY_CALLED)) return
    if (!this.isGlobal(client, file)) for (const one of assignedTo(client, file)) this.heldUnder(one, 'called')
    const isSetting = (method: string | undefined): boolean => method === undefined || !PLATFORM_METHODS.has(method)
    const unknown = givenToUnknown(client, file, isSetting)
    const all = unknown.length > 0 && this.isNewList('handlers', file, 'called') ? unknown : []
    for (const { node: call, file: from } of [...givenTo(client, file, isSetting), ...all]) {
      for (const arg of list(call.arguments)) {
        const node = plainValue(arg)!
        const own = node.type === 'Identifier' ? declaredAt(node.name as string, node, from) : undefined
        const param = own?.parameter === true ? list(own.node.params).map(plainParameter).find((p) => p?.name === node.name) : undefined
        if (isFunctionType(param) || valueOf(node, from)?.some((it) => it.made === undefined && isFunctionNode(it.node)) === true) this.keptIn(undefined, () => this.follow(node, from, 'called'))
        else if (isCall(node)) this.search.open(node, from)
      }
    }
  }

  private parameter(fn: AnyNode, name: string, file: RouteSource, use: Use): void {
    const index = list(fn.params).findIndex((p) => namesBoundBy(p).has(name))
    const written = list(fn.params)[index]!
    if (written.type === 'AssignmentPattern') this.follow(written.right as AnyNode, file, use)
    for (const given of givenLater(name, file)) if (declaredAt(name, given.target, file)?.node === fn) this.keptIn({ node: written, file }, () => this.given(given, name, file, use))
    const pattern = written.type === 'AssignmentPattern' ? (written.left as AnyNode) : written
    const bound = pattern.type === 'ObjectPattern' ? bindingIn(pattern, name) : undefined
    const key = bound?.keys.at(-1)
    for (const fallback of bound?.defaults ?? []) this.follow(fallback, file, use)
    if (isComponent(fn, file)) return key === undefined ? this.allProps(fn, file) : this.prop(key, fn, file, use)
    if (key !== undefined) this.byName(key, file, use)
    const isWhole = pattern.type === 'Identifier' || pattern.type === 'TSParameterProperty'
    this.need(fn, index, file, isWhole ? use : bound === undefined ? held(use) : 'read')
  }

  private need(fn: AnyNode, index: number, file: RouteSource, use: Use): void {
    const { at, kept } = this
    const isKept = kept !== undefined && (kept === 'anywhere' || kept.file !== file || fn.start! > kept.start || fn.end! < kept.end)
    const own = this.byFunction.get(fn) ?? []
    if (own.some((p) => p.index === index && p.use === use && p.isKept === isKept && p.call.dropped === at!.dropped)) return
    const parameter: Parameter = { fn, file, index, use, call: at!, isKept, among: isKept ? 'app' : 'reached', compared: new Map(), met: false, isSet: false, passed: false }
    this.byFunction.set(fn, [...own, parameter])
    this.parameters.push(parameter)
  }

  /** Follow what the calls give a parameter: those that run its function, and those that give it to something. */
  private compare(parameter: Parameter): void {
    if (parameter.among === 'unknown') return this.compareUnknown(parameter)
    for (const calls of this.callsFor(parameter)) this.compareWith(parameter, calls)
  }

  /** Any function can be what these calls run, so what they give is followed once for each use. */
  private compareUnknown(parameter: Parameter): void {
    const calls = callsOfUnknown(parameter.fn, parameter.file)
    const known = this.ofUnknown.get(calls) ?? new Set()
    this.ofUnknown.set(calls, known)
    parameter.met ||= calls.length > 0
    const key = this.keyOf(parameter.use)
    if (known.has(key)) return
    known.add(key)
    this.compareWith(parameter, calls)
  }

  private compareWith(parameter: Parameter, calls: readonly Reached[]): void {
    const { fn, index, compared } = parameter
    for (let at = compared.get(calls) ?? 0; at < calls.length; at++) {
      compared.set(calls, at + 1)
      const { node: call, file } = calls[at]!
      const { callee, args } = writtenCall(call)
      if (this.runs(callee, file, parameter)) {
        // An unknown function can have some of its parameters given already.
        const all = parameter.among === 'unknown' || args.some((arg) => arg.type === 'SpreadElement') || list(fn.params)[index]?.type === 'RestElement'
        for (const arg of all ? args : args.slice(index, index + 1)) {
          if (arg.type === 'SpreadElement') this.follow(arg.argument as AnyNode, file, held(parameter.use))
          else this.follow(arg, file, all && parameter.use.startsWith('[]') ? rest(parameter.use) : parameter.use)
        }
        parameter.met = true
        parameter.isSet ||= parameter.among !== 'unknown'
      }
      // One that is given the function is a call of the app that names it.
      if (parameter.among === 'unknown' || !args.some((arg) => this.isIt(arg, file, parameter))) continue
      parameter.met = true
      parameter.isSet = true
      if (!this.search.isRead(call, file)) this.givenByPackage(call, parameter, file)
      // The function it is given to can call it, under the name of a parameter.
      else parameter.passed = true
    }
  }

  private callsFor(parameter: Parameter): readonly (readonly Reached[])[] {
    const { among, fn, file, passed } = parameter

    return among === 'reached' ? this.calls.of(fn, file, passed) : [(parameter.ofApp ??= callsOf(fn, file))]
  }

  private runs(callee: AnyNode, file: RouteSource, parameter: Pick<Parameter, 'fn' | 'file' | 'among' | 'passed'>): boolean {
    if (parameter.among === 'unknown') return true
    const callees = valueOf(callee, file)
    const own = { node: parameter.fn, file: parameter.file }
    if (callees !== undefined) {
      return callees.some((it) => {
        const node = runBy(it)

        return node !== undefined && isSame({ node, file: it.file }, own)
      })
    }
    const name = memberName(callee, file)
    if (name === undefined) return parameter.passed

    return appOf(file).held.get(name)?.some((one) => this.isIt(one.value, one.file, parameter)) === true
  }

  /** Whether `value` is the function of the parameter. */
  private isIt(value: AnyNode, file: RouteSource, parameter: Pick<Parameter, 'fn' | 'file'>): boolean {
    return valueOf(value, file)?.some((it) => it.made === undefined && isSame(it, { node: parameter.fn, file: parameter.file })) === true
  }

  /** A callback's parameters are what the call goes over, and what else it is given. */
  private givenByPackage(call: AnyNode, parameter: Parameter, file: RouteSource): void {
    const callee = plainValue(call.callee as AnyNode)!
    const use = parameter.use === 'opened' ? 'opened' : held(parameter.use)
    if (callee.type === 'MemberExpression' && !this.isGlobal(callee.object as AnyNode, file)) this.follow(callee.object as AnyNode, file, use)
    for (const arg of list(call.arguments)) if (!this.isIt(arg, file, parameter)) this.follow(arg.type === 'SpreadElement' ? (arg.argument as AnyNode) : arg, file, use)
  }
}
