/**
 * Two warnings about a variable that a component reads in its JSX and that changes later.
 *
 * # `variable-read-once`: the page never gets the later value
 *
 * A component runs once, and a plain value in its JSX is the one of that run:
 *
 *     let message = ''
 *     onMount(async () => { message = await load() })
 *
 *     return <p>{message}</p> // stays empty
 *
 * Nothing fails, the page is only never right, so the compiler says it. Reported
 * is a `let` or `var` of a component when
 *
 *  - JSX that the component's own run evaluates reads it (not JSX inside a
 *    function, which runs again: `{() => …}`, a `<For>` row, a handler), in an
 *    expression without a call (one with a call is a binding), and
 *  - it is assigned in a function that runs later, or further down.
 *
 * An element with a key, and a direct child of a component or a fragment, reads its
 * values when it is built (`taken-values.ts`). In `<Show when={ready}><p>{message}</p></Show>`
 * that is after the assignment, so nothing is reported in one.
 *
 * The callback of `.map()`, `.forEach()` and the like runs at once, so it counts
 * as part of the component. In a loop, and in such a callback, each round reads
 * its own value: `out.push(<li>{n}</li>); n++` is right. A function that is called
 * above the JSX may have made the assignment by then, so it is left out, and so is
 * a name that is declared twice.
 *
 * The same goes for a property of an object or an array that the component makes
 * itself, and of a `Map` or a `Set`: `errors.push('x')` with `{errors.length}`,
 * `form.error = …` with `{form.error}`. A variable of the module is left out. A function that assigns it
 * may well have run before the component did, and then the page is right.
 *
 * # `variable-read-late`: the page gets only the last value
 *
 * An expression with a call is a binding. It runs when the content is mounted, and
 * sees the variable as it is then:
 *
 *     let n = 0
 *     const rows = items.map((item) => {
 *       n++
 *       return <li key={item.id}>{format(n)}</li> // every row shows the last number
 *     })
 *
 * The JSX of a component has parts: templates, and what is in braces. A part runs where it
 * stands, or it waits until the part around it has run: the braces of a component, a
 * template at its mount. A live read is late when a part that waits is between it and the
 * change (`isBeforeMount`).
 *
 * An element with such a call is built where it stands when it can be (`built-here.ts`),
 * and then every row is right. One with a key, a direct child of a component or a fragment,
 * what is in their braces and the props of a component are not, and these are reported, when the component's own run
 * changes the variable after the JSX, or in another round of the same loop or callback.
 * A variable that each round declares anew is right, and so is a change in a function
 * that runs later: the binding is meant to see it.
 *
 * Mirrored by `read_once.rs`, with the same text.
 */
import { collectPatternNames, FUNCTION_NODE_TYPES, isComponentElement, unwrapTypeLayers } from './ast'

type N = any
type EachChild = (n: N, cb: (child: N) => void) => void

export const LOOPS: ReadonlySet<string> = new Set(['ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement'])

/** Methods that call their callback before they return. */
export const RUNS_AT_ONCE: ReadonlySet<string> = new Set(
  'forEach map filter reduce reduceRight some every find findIndex findLast findLastIndex flatMap sort toSorted replace replaceAll from batch untrack'.split(' '),
)

/** Where the template with this root is built. `null`: it is no template. */
export type TemplateBuiltAt = (element: N) => 'jsx' | 'mount' | null

export interface ReadOnce {
  code: 'variable-read-once' | 'variable-read-late'
  name: string
  /** Where the JSX reads it. */
  read: N
  /** Start of the later assignment. */
  write: number
  /** Not the variable is assigned: the object or array in it is changed. */
  isChange: boolean
}

/** A piece of the JSX that runs as one: a template, or what is in braces. */
interface Part {
  node: N
  /** The part that this one is in. `null`: the component. */
  around: Part | null
  /** It does not run where it stands, but when the part around it has run. */
  waits: boolean
}

/** What a part of the component is in. */
interface Place {
  /** In no function but the component. */
  own: boolean
  /** In a function that runs later. */
  later: boolean
  /** The name of that function, the outermost one. */
  helper: string | null
  /** The outermost JSX around it, in the same function. */
  jsx: N | null
  /** In an element that reads its values when it is built. */
  built: boolean
  /** The innermost part of the JSX around it. */
  part: Part | null
  /** Straight in a template, so an element is in it, too, and braces run when it is built. */
  inTemplate: boolean
  /** In braces that are a function in the output. The compiler makes no template there. */
  wrapped: boolean
  /** In a `return` of the component. */
  returned: boolean
}

interface Read {
  name: string
  node: N
  /** The property of it that is read, '' when that is not known. `null`: the variable itself. */
  path: string | null
  /** End of the outermost JSX around it. */
  end: number
  /** In an expression with a call: a binding. */
  live: boolean
  part: Part | null
  /** In what the component returns: nothing of it runs after that. */
  returned: boolean
}

interface Write {
  name: string
  /** The property of it that is written, as in `Read`. */
  path: string | null
  at: number
  later: boolean
  helper: string | null
}

const HAS_KEY = new Set(['Property', 'MethodDefinition', 'PropertyDefinition'])

/** Is `child` a name in `n` that is no variable: `x.child`, `{ child: 1 }`? */
function isKey(n: N, child: N): boolean {
  if (n.computed) return false

  return (n.type === 'MemberExpression' && n.property === child) || (HAS_KEY.has(n.type) && n.key === child && !n.shorthand)
}

/** Methods that change their array. */
export const CHANGES: ReadonlySet<string> = new Set('push pop shift unshift splice sort reverse fill copyWithin'.split(' '))

/** What a `Map` and a `Set` have beside them. */
export const CHANGES_KEYS: ReadonlySet<string> = new Set(['add', 'set', 'delete', 'clear'])

/** What a variable of the component was made as, when that is written there. */
type Made = 'object' | 'array' | 'keys'

function madeAs(init: N): Made | null {
  const n = unwrapTypeLayers(init)
  if (n.type === 'ArrayExpression') return 'array'
  if (n.type === 'ObjectExpression') return 'object'

  return n.type === 'NewExpression' && (n.callee.name === 'Set' || n.callee.name === 'Map') ? 'keys' : null
}

/** Of `form.user.name`: the variable and the first property. `null` when it is no variable's. */
function rootOf(member: N): { name: string; path: string } | null {
  const object = unwrapTypeLayers(member.object)
  if (object.type === 'MemberExpression') return rootOf(object)

  return object.type === 'Identifier' ? { name: object.name, path: member.computed ? '' : member.property.name } : null
}

/** The variable a call names: `fill()`, `rows.forEach(…)`. */
function calleeName(callee: N): string | null {
  if (callee.type === 'Identifier') return callee.name

  return callee.type === 'MemberExpression' && !callee.computed ? callee.property.name : null
}

/** One walk over a component. */
class Finder {
  /** Where a name is declared in it, once or more. */
  private bound = new Map<string, number[]>()
  private lets = new Set<string>()
  private made = new Map<string, Made>()
  private reads: Read[] = []
  private writes: Write[] = []
  private calls: { name: string | null; at: number }[] = []
  private rounds: N[] = []
  private atOnce = new Set<N>()
  private functionNames = new Map<N, string>()

  constructor(
    private component: N,
    private eachChild: EachChild,
    private isPlainCall: (call: N) => boolean,
    private isReadWhenBuilt: (element: N) => boolean,
    private templateBuiltAt: TemplateBuiltAt,
  ) {
    this.visit(component, { own: true, later: false, helper: null, jsx: null, built: false, part: null, inTemplate: false, wrapped: false, returned: false })
  }

  private bind(pattern: N | null | undefined, isLet = false): void {
    const names: string[] = []
    collectPatternNames(pattern, names)
    for (const name of names) {
      this.bound.set(name, [...(this.bound.get(name) ?? []), pattern.start])
      if (isLet) this.lets.add(name)
    }
  }

  private enterFunction(n: N, place: Place): Place {
    for (const p of n.params ?? []) this.bind(p)
    if (n === this.component) return place
    this.bind(n.id)
    const later = place.later || !this.atOnce.has(n)
    const name = n.id?.name ?? this.functionNames.get(n) ?? null

    return { ...place, own: false, later, helper: place.later || !later ? place.helper : name, jsx: null, returned: false }
  }

  private noteDeclaration(n: N, place: Place): void {
    for (const d of n.declarations) {
      this.bind(d.id, place.own && (n.kind === 'let' || n.kind === 'var'))
      if (d.id.type !== 'Identifier' || !d.init) continue
      this.functionNames.set(d.init, d.id.name)
      const made = madeAs(d.init)
      if (place.own && made) this.made.set(d.id.name, made)
    }
  }

  private noteWrite(n: N, target: N, { later, helper }: Place): void {
    const member = unwrapTypeLayers(target)
    if (member.type === 'MemberExpression') {
      const root = rootOf(member)
      if (root) this.writes.push({ ...root, at: n.start, later, helper })

      return
    }
    const names: string[] = []
    collectPatternNames(target, names)
    for (const name of names) this.writes.push({ name, path: null, at: n.start, later, helper })
  }

  private noteCall(n: N, place: Place): void {
    const name = calleeName(n.callee)
    if (n.callee.type === 'Identifier' && !place.later) this.calls.push({ name, at: n.start })
    const called = unwrapTypeLayers(n.callee)
    if (FUNCTION_NODE_TYPES.has(called.type) && !called.async) this.atOnce.add(called)
    if (called.type === 'MemberExpression' && name !== null) {
      const object = unwrapTypeLayers(called.object)
      const root = object.type === 'Identifier' ? { name: object.name, path: '' } : object.type === 'MemberExpression' && rootOf(object)
      const isChange = CHANGES.has(name) || (CHANGES_KEYS.has(name) && this.made.get(object.name) === 'keys')
      if (root && isChange) this.writes.push({ ...root, at: n.start, later: place.later, helper: place.helper })
    }
    if (name === null || !RUNS_AT_ONCE.has(name)) return
    for (const arg of n.arguments) {
      if (!FUNCTION_NODE_TYPES.has(arg.type) || arg.async) continue
      this.atOnce.add(arg)
      this.rounds.push(arg)
    }
  }

  private noteReads(container: N, place: Place): void {
    if (place.later || FUNCTION_NODE_TYPES.has(container.expression.type)) return
    const names: { node: N; path: string | null }[] = []
    let live = false
    const read = (n: N, path: string | null): void => {
      live ||= n.type === 'CallExpression' ? !this.isPlainCall(n) : n.type === 'NewExpression' || n.type === 'TaggedTemplateExpression'
      if (n.type === 'Identifier') names.push({ node: n, path })
      this.eachChild(n, (child) => {
        const isType = child.type.startsWith('TS') && unwrapTypeLayers(child) === child
        if (isType || child.type.startsWith('JSX') || FUNCTION_NODE_TYPES.has(child.type) || isKey(n, child)) return
        if (n.type === 'MemberExpression' && n.object === child) read(child, n.computed ? '' : n.property.name)
        else read(child, unwrapTypeLayers(n) === n ? null : path)
      })
    }
    read(container.expression, null)
    if (!live && place.built) return
    const { jsx, part, returned } = place
    for (const { node, path } of names) this.reads.push({ name: node.name, node, path, end: jsx.end, live, part, returned })
  }

  private note(n: N, place: Place): void {
    switch (n.type) {
      case 'VariableDeclaration':
        return this.noteDeclaration(n, place)
      case 'CatchClause':
        return this.bind(n.param)
      case 'ClassDeclaration':
      case 'ClassExpression':
        return this.bind(n.id)
      case 'AssignmentExpression':
      case 'ForInStatement':
      case 'ForOfStatement':
        return this.noteWrite(n, n.left, place)
      case 'UpdateExpression':
        return this.noteWrite(n, n.argument, place)
      case 'UnaryExpression':
        if (n.operator === 'delete') this.noteWrite(n, n.argument, place)
        return
      case 'CallExpression':
        return this.noteCall(n, place)
      case 'JSXExpressionContainer':
        return this.noteReads(n, place)
    }
  }

  /** Where the content of `n` is, when a part of the JSX begins or ends there. */
  private enterPart(n: N, place: Place): Place {
    if (n.type === 'JSXFragment') return { ...place, inTemplate: false }
    if (n.type === 'JSXExpressionContainer') {
      const waits = !place.inTemplate

      return { ...place, inTemplate: false, wrapped: place.wrapped || waits, part: { node: n, around: place.part, waits } }
    }
    if (n.type !== 'JSXElement' || (place.inTemplate && !isComponentElement(n))) return place
    const at = place.wrapped ? null : this.templateBuiltAt(n)
    if (at === null) return { ...place, inTemplate: false }

    return { ...place, inTemplate: true, part: { node: n, around: place.part, waits: at === 'mount' } }
  }

  private visit(n: N, around: Place): void {
    if (n.type === 'JSXAttribute') {
      // A key is read where the JSX stands, on purpose.
      if (n.name.name === 'key') return
      const content = n.value?.expression
      // A prop is a function in the output, unless it is only an element.
      if (content?.type === 'JSXElement' || content?.type === 'JSXFragment') return this.visit(content, around)
    }
    if (LOOPS.has(n.type)) this.rounds.push(n)
    const place = this.enterPart(n, around)
    this.note(n, place)
    let inner = place
    if (FUNCTION_NODE_TYPES.has(n.type)) inner = this.enterFunction(n, place)
    else if (n.type === 'ReturnStatement') inner = { ...place, returned: place.own }
    else if (place.jsx === null && (n.type === 'JSXElement' || n.type === 'JSXFragment')) inner = { ...place, jsx: n }
    if (n.type === 'JSXElement' && this.isReadWhenBuilt(n)) inner = { ...inner, built: true }
    this.eachChild(n, (child) => this.visit(child, inner))
  }

  /** Can `write` run after a plain read, which is over when the JSX is? */
  private isLater(write: Write, { node, end }: Read): boolean {
    if (write.later) return !this.calls.some((c) => c.name === write.helper && c.at < node.start)

    return write.at > end && !this.rounds.some((round) => has(round, node.start) && has(round, write.at))
  }

  /** Does `write` run between the JSX and the moment when a live read first runs? */
  private isBeforeMount(write: Write, { name, node, end, returned, part }: Read): boolean {
    if (write.later) return false
    // The innermost part with both of them, and the one in it that has the read.
    let both = part
    let reader: Part | null = null
    while (both && !has(both.node, write.at)) {
      reader = both
      both = both.around
    }
    if (!reader?.waits) return false
    const [declared] = this.bound.get(name)!
    const isOfBoth = (round: N): boolean => has(round, node.start) && has(round, write.at) && (!both || has(both.node, round.start))

    return (write.at > end && !returned) || (write.at < node.start && this.rounds.some((round) => isOfBoth(round) && !has(round, declared!)))
  }

  /** Does `write` change what is read: the variable, or that part of the object or array in it? */
  private concerns(write: Write, { name, path, live }: Read): boolean {
    if (write.name !== name) return false
    if (write.path === null) return this.lets.has(name)
    const made = this.made.get(name)
    if (!made) return false
    // `{format(sum)}` can read all of it, `{sum}` is followed by what shows it.
    if (path === null) return live

    return made !== 'object' || write.path === '' || path === '' || write.path === path
  }

  /** Does `write` make `read` wrong? */
  private spoils(write: Write, read: Read): boolean {
    if (!this.concerns(write, read)) return false

    return read.live ? this.isBeforeMount(write, read) : this.isLater(write, read)
  }

  /** The first read of each name, plain and live, that a write makes wrong. */
  found(): ReadOnce[] {
    const out = new Map<string, ReadOnce>()
    this.reads.sort((a, b) => a.node.start - b.node.start)
    this.writes.sort((a, b) => a.at - b.at)
    for (const read of this.reads) {
      const code = read.live ? 'variable-read-late' : 'variable-read-once'
      if (out.has(code + read.name) || this.bound.get(read.name)?.length !== 1) continue
      const write = this.writes.find((w) => this.spoils(w, read))
      if (write) out.set(code + read.name, { code, name: read.name, read: read.node, write: write.at, isChange: write.path !== null })
    }

    return [...out.values()]
  }
}

function has(round: N, position: number): boolean {
  return round.start <= position && position < round.end
}

/** `isPlainCall`: a call that is no binding, like `String(n)` or `path.slice(1)`. */
export function findReadOnce(
  component: N,
  eachChild: EachChild,
  isPlainCall: (call: N) => boolean,
  isReadWhenBuilt: (element: N) => boolean,
  templateBuiltAt: TemplateBuiltAt,
): ReadOnce[] {
  return new Finder(component, eachChild, isPlainCall, isReadWhenBuilt, templateBuiltAt).found()
}

/** `write`: the line of the assignment. */
export function readOnceMessage({ code, name, isChange }: ReadOnce, write: number): string {
  if (code === 'variable-read-late') {
    return (
      `[Pyreon] \`${name}\` is read here when this content is mounted. The ${isChange ? 'change' : 'assignment'} in line ${write} has run by then, ` +
      `so the page shows the last value. ` +
      (isChange ? 'Work the value out in a const above the JSX and show that one.' : 'Copy it into a const above the JSX and read that one.')
    )
  }
  const [what, make, read] = isChange ? ['change', 'signal or a store', '…'] : ['assignment', 'signal', name]

  return (
    `[Pyreon] \`${name}\` is read once here, so the ${what} in line ${write} does not reach the page. ` +
    `Make it a ${make}, or, if this content is mounted after the ${what}, read it in a function: {() => ${read}}.`
  )
}
