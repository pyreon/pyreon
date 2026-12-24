/**
 * When a plain value in the JSX is read, for an element that is built where it is
 * mounted (which ones are: `built-here.ts`). There are two groups, as they always were:
 *
 *  - An element with a key, a child of a fragment and the content of a component read
 *    their values when they are BUILT. `<Show when={open}><p>{clicks}</p></Show>` shows the
 *    clicks there are when it opens.
 *  - Every other element takes them where the JSX STANDS, as `h()` does:
 *    `const el = <p>{n}</p>`.
 *
 * The first group has one exception, a COUNTER:
 *
 *     let n = 0
 *     const rows = items.map((item) => {
 *       n++
 *       return <li key={item.id}>{n}. {item.title}</li>
 *     })
 *
 * All rows are built after the last round, so `n` has to be the one of the place
 * where the JSX stands. This file finds the counters: a variable is one when
 *
 *  - a loop, or the callback of `.map()` and the like, that is around the JSX changes
 *    it, and it is declared outside of that: each round leaves another value. Or any
 *    other function around the JSX does, above the JSX (`const row = (item) => { n++; … }`),
 *    and nothing below it changes it again, and
 *  - nothing else does. A function that does not contain the JSX, like a handler, can
 *    run between the JSX and the build, and then the page has to show what it did.
 *
 * The same goes for an object or an array that is written there (`const sum = { hours: 0 }`,
 * `const seen = []`) and changed in it: `sum.hours += item.hours`, `seen.push(item)`.
 * It must not be handed to anybody, who could change it as well. Whenever this is not
 * certain, the value is read when the element is built.
 *
 * Mirrored by `taken_values.rs`, with the same result.
 */
import { collectPatternNames, FUNCTION_NODE_TYPES, unwrapTypeLayers } from './ast'
import { CHANGES, LOOPS, RUNS_AT_ONCE } from './read-once'

type N = any
type EachChild = (n: N, cb: (child: N) => void) => void

/**
 * How a value gets to an element that is read when it is built. `null`: it is read
 * there. `[]`: it is taken where the JSX stands. Names: only these variables are, and
 * the rest of it is read when the element is built.
 */
export type TakeAs = string[] | null

export interface Binding {
  /** The part of the file where the name is this variable. */
  scope: N
  at: number
  /** It holds an object or an array that is written there. */
  isMade: boolean
  isImported: boolean
  /** It holds a text, a number or an element that is written there. */
  isFixed: boolean
  /** `signal`, where `const unit = signal('kg')` calls it. */
  signal: N | null
  /** Where it gets another value, or what is in it changes. */
  changes: Change[]
  /** Somebody else can have the object, or it is changed in a way that is not followed. */
  isShared: boolean
}

interface Change {
  at: number
  /** The function around it, or the program. */
  fn: N
  /** Not the variable is assigned: the object or the array in it changes. */
  isPart: boolean
}

interface Around {
  fn: N
  block: N
  /** In JSX, in the same function. */
  inJsx: boolean
}

const BLOCKS = new Set([...LOOPS, 'BlockStatement', 'SwitchStatement', 'CatchClause', 'StaticBlock'])
const ASSIGNS = new Set(['AssignmentExpression', 'ForInStatement', 'ForOfStatement'])

/** Methods of an array that do not, and keep nothing of it. */
const READS = new Set(
  'at concat every filter find findIndex findLast findLastIndex flat flatMap forEach includes indexOf join lastIndexOf map reduce reduceRight slice some toReversed toSorted toSpliced toString with'.split(
    ' ',
  ),
)

/** What can be different later, whatever it is made of. */
const UNKNOWN = new Set([
  'ThisExpression',
  'NewExpression',
  'TaggedTemplateExpression',
  'AssignmentExpression',
  'UpdateExpression',
  'AwaitExpression',
  'YieldExpression',
  'ImportExpression',
  'JSXMemberExpression',
])

/** Names in the syntax tree that are no variables. */
const NO_VARIABLES = new Set(['BreakStatement', 'ContinueStatement', 'MetaProperty', 'JSXClosingElement'])
const HAS_KEY = new Set(['Property', 'MethodDefinition', 'PropertyDefinition'])

export const has = (outer: N, position: number): boolean => outer.start <= position && position < outer.end

/** Without the layers of types and the one of `a?.b`. */
export function bare(n: N): N {
  const node = unwrapTypeLayers(n)

  return node.type === 'ChainExpression' ? bare(node.expression) : node
}

/** Of `form.user.name`: the name `form`, and 2 for how deep it goes. */
export function rootOf(member: N): { root: N; depth: number } {
  let root = bare(member)
  let depth = 0
  while (root.type === 'MemberExpression') {
    root = bare(root.object)
    depth++
  }

  return { root, depth }
}

/** The parts of `n` that are evaluated: no types, no names of properties, attributes and labels. */
export function parts(n: N, eachChild: EachChild): N[] {
  const out: N[] = []
  // `export { n } from './other'` is no variable of this file either.
  if (NO_VARIABLES.has(n.type) || (n.type === 'ExportNamedDeclaration' && n.source)) return out
  eachChild(n, (c) => {
    if (c.type.startsWith('TS') && unwrapTypeLayers(c) === c && !/^TS(?:Module|Export|ParameterProperty)/.test(c.type)) return
    if (n.type === 'MemberExpression' && c === n.property && !n.computed) return
    if (HAS_KEY.has(n.type) && c === n.key && !n.computed && !n.shorthand) return
    if (n.type === 'JSXAttribute' && c === n.name) return
    if (n.type === 'JSXMemberExpression' && c === n.property) return
    if (n.type === 'LabeledStatement' && c === n.label) return
    out.push(c)
  })

  return out
}

export class TakenValues {
  private bindings = new Map<string, Binding[]>()
  /** The functions and loops of the file. */
  private rounds: N[] = []
  /** Those of them that run once for each item: the loops, and the callback of `.map()`. */
  private repeats = new Set<N>()
  private exported = new Set<string>()
  /** `import { signal } from '@pyreon/reactivity'` */
  private isPyreons = false

  constructor(
    private program: N,
    private eachChild: EachChild,
    /** Becomes a binding or an accessor, so it runs later. */
    private isLive: (expr: N) => boolean,
  ) {
    const top = { fn: program, block: program, inJsx: false }
    this.declare(program, top)
    this.use(program, top, false)
  }

  // ── The variables of the file ─────────────────────────────────────────────

  private around(n: N, { fn, block, inJsx }: Around): Around {
    if (FUNCTION_NODE_TYPES.has(n.type)) return { fn: n, block: n, inJsx: false }

    return { fn, block: BLOCKS.has(n.type) ? n : block, inJsx: inJsx || n.type.startsWith('JSX') }
  }

  private bind(pattern: N | null | undefined, scope: N, init?: N, isImported = false): void {
    const names: string[] = []
    collectPatternNames(pattern, names)
    const made = pattern?.type === 'Identifier' && init ? unwrapTypeLayers(init) : null
    const isMade =
      made?.type === 'ArrayExpression' ||
      (made?.type === 'ObjectExpression' && made.properties.every((p: N) => p.type === 'SpreadElement' || p.kind === 'init'))
    const isFixed = made?.type === 'Literal' || made?.type === 'JSXElement'
    const signal = made?.type === 'CallExpression' && made.callee.name === 'signal' ? made.callee : null
    for (const name of names) {
      const list = this.bindings.get(name) ?? []
      // Declared twice: which value it has is not followed.
      const same = list.filter((b) => b.scope === scope)
      for (const b of same) b.isShared = true
      list.push({ scope, at: pattern.start, isMade, isImported, isFixed, signal, changes: [], isShared: same.length > 0 })
      this.bindings.set(name, list)
    }
  }

  private declare(n: N, around: Around): void {
    if (FUNCTION_NODE_TYPES.has(n.type)) {
      this.bind(n.id, n.type === 'FunctionDeclaration' ? around.block : n)
      for (const p of n.params ?? []) this.bind(p, n)
      this.rounds.push(n)
    }
    if (LOOPS.has(n.type)) {
      this.rounds.push(n)
      this.repeats.add(n)
    }
    if (n.type === 'CallExpression') this.noteCallbacks(n)
    this.declareNames(n, around)
    const inner = this.around(n, around)
    for (const child of parts(n, this.eachChild)) this.declare(child, inner)
  }

  private declareNames(n: N, around: Around): void {
    switch (n.type) {
      case 'VariableDeclaration':
        for (const d of n.declarations) this.bind(d.id, n.kind === 'var' ? around.fn : around.block, d.init)
        break
      case 'ClassDeclaration':
        this.bind(n.id, around.block)
        break
      case 'CatchClause':
        this.bind(n.param, n)
        break
      case 'ImportDeclaration':
        for (const s of n.specifiers) {
          this.bind(s.local, this.program, undefined, true)
          this.isPyreons ||= n.source.value === '@pyreon/reactivity' && s.local.name === 'signal' && s.imported?.name === 'signal'
        }
        break
      case 'ExportNamedDeclaration': {
        const names: string[] = []
        if (n.source) break
        for (const d of n.declaration?.declarations ?? []) collectPatternNames(d.id, names)
        for (const s of n.specifiers) names.push(s.local.name)
        for (const name of names) this.exported.add(name)
      }
    }
  }

  private noteCallbacks(call: N): void {
    const callee = bare(call.callee)
    if (callee.type !== 'MemberExpression' || callee.computed || !RUNS_AT_ONCE.has(callee.property.name)) return
    for (const arg of call.arguments) if (FUNCTION_NODE_TYPES.has(arg.type)) this.repeats.add(arg)
  }

  resolve(name: string, position: number): Binding | undefined {
    const size = (b: Binding): number => b.scope.end - b.scope.start
    let found: Binding | undefined
    for (const b of this.bindings.get(name) ?? []) {
      if (has(b.scope, position) && (!found || size(b) < size(found))) found = b
    }

    return found
  }

  /** Is it a variable that always holds a signal which this file makes? */
  isSignal(id: N): boolean {
    const b = this.resolve(id.name, id.start)
    if (!b?.signal || b.isShared || b.changes.length > 0) return false

    return this.isPyreons && this.resolve('signal', b.signal.start)?.isImported === true
  }

  /** Can somebody else change a variable in `expr`, or a function that does not contain it? */
  isChangedElsewhere(expr: N): boolean {
    const b = expr.type === 'Identifier' ? this.resolve(expr.name, expr.start) : undefined
    if (b && (b.isShared || this.isExported(b, expr.name) || b.changes.some((c) => !has(c.fn, expr.start)))) return true

    return parts(expr, this.eachChild).some((child) => this.isChangedElsewhere(child))
  }

  private isExported(b: Binding, name: string): boolean {
    return b.scope === this.program && this.exported.has(name)
  }

  /** Is it a variable that always holds the text or the element that is written there? */
  isFixed(id: N): boolean {
    const b = this.resolve(id.name, id.start)

    return b !== undefined && b.isFixed && !b.isShared && b.changes.length === 0
  }

  /** The variable that `id` declares, when that is its only value and no other file has it. */
  keepsValue(id: N): Binding | undefined {
    const b = this.resolve(id.name, id.start)
    const isOnly = this.bindings.get(id.name)?.filter((other) => other.scope === b?.scope).length === 1

    return b && isOnly && b.changes.length === 0 && !this.isExported(b, id.name) ? b : undefined
  }

  private change(target: N, { fn, inJsx }: Around): void {
    const { root, depth } = rootOf(target)
    if (root.type !== 'Identifier') return this.shareAll(target)
    const b = this.resolve(root.name, root.start)
    b?.changes.push({ at: root.start, fn, isPart: depth > 0 })
    // A change in the JSX runs when that part of the page is built.
    if (b && inJsx) b.isShared = true
  }

  /** `[a, b.c] = next()`, `for (a of list)`: not followed. */
  private shareAll(target: N): void {
    const b = target.type === 'Identifier' ? this.resolve(target.name, target.start) : undefined
    if (b) b.isShared = true
    for (const child of parts(target, this.eachChild)) this.shareAll(child)
  }

  /** `isSeen`: `n` is only looked at, the object in it does not get any further. */
  private use(n: N, around: Around, isSeen: boolean): void {
    if (ASSIGNS.has(n.type) && n.left.type !== 'VariableDeclaration') {
      if (n.type === 'AssignmentExpression') this.change(n.left, around)
      else this.shareAll(n.left)
    }
    if (n.type === 'UpdateExpression' || (n.type === 'UnaryExpression' && n.operator === 'delete')) this.change(n.argument, around)
    if (n.type === 'Identifier' && !isSeen) this.shareObject(n)
    if (n.type === 'CallExpression') this.useMethod(n, around)
    const inner = this.around(n, around)
    for (const child of parts(n, this.eachChild)) {
      this.use(child, inner, bare(n) === n ? this.isRead(n, child) : isSeen)
    }
  }

  /** Is `child` only looked at in `n`, or the variable that is declared or assigned? */
  private isRead(n: N, child: N): boolean {
    switch (n.type) {
      case 'MemberExpression':
        return child === n.object
      case 'SpreadElement':
      case 'JSXSpreadAttribute':
      case 'UnaryExpression':
      case 'UpdateExpression':
      case 'ImportSpecifier':
        return true
      case 'VariableDeclarator':
        return child === n.id
      case 'AssignmentExpression':
        return child === n.left
      case 'ForInStatement':
      case 'ForOfStatement':
        return child === n.right
    }

    return false
  }

  private shareObject(id: N): void {
    const b = this.resolve(id.name, id.start)
    if (b?.isMade) b.isShared = true
  }

  /** `list.push(x)` changes it, `list.join()` does not, and any other method can do anything. */
  private useMethod(call: N, around: Around): void {
    const callee = bare(call.callee)
    if (callee.type !== 'MemberExpression') return
    const { root } = rootOf(callee)
    if (root.type !== 'Identifier') return
    const method = callee.computed ? '' : callee.property.name
    if (CHANGES.has(method)) this.change(callee, around)
    else if (!READS.has(method)) this.shareObject(root)
  }

  /** Is `b` a counter for the JSX at `position`? */
  private isCounter(b: Binding, name: string, position: number): boolean {
    const { changes } = b
    if (b.isShared || changes.length === 0 || this.isExported(b, name)) return false
    const isPart = changes[0]!.isPart
    if (changes.some((c) => c.isPart !== isPart || !has(c.fn, position)) || (isPart && !b.isMade)) return false

    const isLast = changes.every((c) => c.at < position)

    return this.rounds.some(
      (r) => has(r, position) && !has(r, b.at) && (isLast || this.repeats.has(r)) && changes.some((c) => has(r, c.at)),
    )
  }

  // ── One value ─────────────────────────────────────────────────────────────

  /**
   * How `expr`, a plain value of `element`, gets to it. `isKeyed`: it is a row that is
   * built as soon as all of them are there, so what it reads is there at the JSX too.
   */
  takeAs(expr: N, element: N, isKeyed: boolean): TakeAs {
    const names = new Set<string>()
    const closed = new Set<string>()
    /** It reads a changed object, which cannot be handed over as it was. */
    let whole = false
    /** It reads something that can be different, or not there, before the element is built. */
    let open = false

    const read = (id: N, later: boolean): void => {
      const b = this.resolve(id.name, id.start)
      if (b && this.isCounter(b, id.name, element.start)) {
        if (b.isMade && b.changes[0]!.isPart) whole ||= !later
        else (later ? closed : names).add(id.name)
      } else if (!later && id.name !== 'undefined') open ||= !b || b.changes.length > 0 || b.isShared || this.isBelow(b, element)
    }
    const visit = (n: N, later: boolean): void => {
      if (n.type === 'Identifier' || (n.type === 'JSXIdentifier' && /^[^a-z]/.test(n.name))) return read(n, later)
      if (!later) open ||= this.isOpen(n, element)
      const inner = later || this.runsLater(n)
      const callee = n.type === 'CallExpression' ? bare(n.callee) : null
      for (const child of parts(n, this.eachChild)) {
        // Outside of a function only calls of built-ins come here: `String(n)`, `path.join(n)`.
        if (inner || !callee || child !== n.callee) visit(child, inner)
        else if (callee.type === 'MemberExpression') visit(callee.object, inner)
      }
    }
    visit(expr, false)

    const needsWhole = whole || [...names].some((name) => closed.has(name))
    if ((names.size > 0 || whole) && (!open || (needsWhole && isKeyed))) return []

    return names.size > 0 && !needsWhole ? [...names].sort() : null
  }

  /** Can `n` itself be different, or not there, before the element is built? Not what is in it. */
  private isOpen(n: N, element: N): boolean {
    switch (n.type) {
      case 'BinaryExpression':
        return n.operator === 'in'
      case 'UnaryExpression':
        return n.operator === 'delete'
      case 'MemberExpression':
        return !this.isKnown(n, element)
      case 'SpreadElement':
      case 'JSXSpreadAttribute':
        return !this.isKnown(n.argument, element)
    }

    return UNKNOWN.has(n.type)
  }

  /** Does what is in `n` run later: in a function, or because it is live? */
  private runsLater(n: N): boolean {
    if (n.type === 'JSXExpressionContainer') return this.isLive(n.expression)
    if (n.type === 'JSXSpreadAttribute') return this.isLive(n.argument)

    return FUNCTION_NODE_TYPES.has(n.type) || n.type === 'ClassExpression'
  }

  /** Is it declared below the element, so that it cannot be read yet where the JSX stands? */
  private isBelow(b: Binding, element: N): boolean {
    if (b.at < element.start) return false
    // One of the module is there when a function runs.
    return b.scope !== this.program || !this.rounds.some((r) => has(r, element.start) && !LOOPS.has(r.type))
  }

  /**
   * `sum`, `sum.hours` or `seen[0]` of a counter, or of an object that never changes. Not
   * deeper: what is in it can be an object of somebody else.
   */
  private isKnown(n: N, element: N): boolean {
    const { root, depth } = rootOf(n)
    const b = root.type === 'Identifier' && depth < 2 ? this.resolve(root.name, root.start) : undefined
    if (!b?.isMade) return false
    if (this.isCounter(b, root.name, element.start)) return true

    return b.changes.length === 0 && !b.isShared && !(b.scope === this.program && this.exported.has(root.name)) && !this.isBelow(b, element)
  }
}
