/**
 * Which method calls cannot read a signal: `trail.join('/')` on an array the file
 * made itself (`const trail = []`), `path.slice(1)` on a string it made.
 *
 * Every other call is a live expression, which first runs where the element is
 * mounted. For these that is too late, and needless:
 *
 *     const trail: string[] = []
 *     const links = parts.map((part) => {
 *       trail.push(part)
 *       return <a href={trail.join('/')}>{part}</a>   // each link its own path
 *     })
 *
 * Known is a variable whose every value is a string, a number or an array written
 * in the file: by name, so a parameter or an import of the same name makes it
 * unknown. The method is a built-in one, and nothing in the call is a function
 * (it could read a signal) or a property (it could be a store's).
 *
 * Mirrored by `built_in_calls.rs`.
 */
import { collectPatternNames, FUNCTION_NODE_TYPES, unwrapTypeLayers } from './ast'

type N = any
type EachChild = (n: N, cb: (child: N) => void) => void

export const METHODS: ReadonlySet<string> = new Set(
  (
    'at charAt charCodeAt codePointAt concat endsWith includes indexOf join lastIndexOf localeCompare normalize padEnd ' +
    'padStart pop push repeat replace replaceAll reverse shift slice splice split startsWith substring toFixed ' +
    'toLocaleLowerCase toLocaleString toLocaleUpperCase toLowerCase toPrecision toReversed toString toUpperCase trim ' +
    'trimEnd trimStart unshift'
  ).split(' '),
)

/** Of these, the ones that return an entry, which can be anything. */
const RETURNS_ENTRY = new Set(['at', 'pop', 'shift'])

export class BuiltInCalls {
  /** For each name: the names its values are, `null` when one can be anything. */
  private values = new Map<string, string[] | null>()

  constructor(
    program: N,
    private eachChild: EachChild,
  ) {
    this.visit(program)
  }

  private add(name: string, value: string[] | null): void {
    const known = this.values.get(name)
    this.values.set(name, value === null || known === null ? null : [...(known ?? []), ...value])
  }

  /** `target` gets the value of `expr`. Without one, or by a pattern: unknown. */
  private assign(target: N | null | undefined, expr?: N | null): void {
    const name = unwrapTypeLayers(target)
    if (name?.type === 'Identifier') return this.add(name.name, expr ? this.valueOf(expr) : null)
    const names: string[] = []
    collectPatternNames(target, names)
    for (const n of names) this.add(n, null)
  }

  private visit(n: N): void {
    switch (n.type) {
      case 'ImportDeclaration':
        for (const s of n.specifiers) this.assign(s.local)
        return
      case 'VariableDeclaration':
        for (const d of n.declarations) this.assign(d.id, d.init)
        break
      case 'AssignmentExpression':
        // `path += x` stays what `+` makes of it: a string or a number.
        if (n.operator === '=') this.assign(n.left, n.right)
        else if (/^(?:\|\||&&|\?\?)=$/.test(n.operator)) this.assign(n.left)
        break
      case 'ForInStatement':
      case 'ForOfStatement':
        if (n.left.type !== 'VariableDeclaration') this.assign(n.left)
        break
      case 'CatchClause':
        this.assign(n.param)
        break
      case 'ClassDeclaration':
      case 'ClassExpression':
        this.assign(n.id)
        break
      default:
        if (!FUNCTION_NODE_TYPES.has(n.type)) break
        this.assign(n.id)
        for (const p of n.params) this.assign(p)
    }
    this.eachChild(n, (child) => this.visit(child))
  }

  /** The names that decide what `raw` is: a string, number or array when they all are. `null`: unknown. */
  private valueOf(raw: N): string[] | null {
    const e = unwrapTypeLayers(raw)
    switch (e.type) {
      case 'Literal':
        return typeof e.value === 'string' || typeof e.value === 'number' ? [] : null
      case 'TemplateLiteral':
      case 'BinaryExpression':
      case 'ArrayExpression':
        return []
      case 'Identifier':
        return [e.name]
      case 'ConditionalExpression':
        return this.both(e.consequent, e.alternate)
      case 'LogicalExpression':
        return this.both(e.left, e.right)
      case 'CallExpression': {
        const method = methodName(e)

        return method === null || RETURNS_ENTRY.has(method) ? null : this.valueOf(e.callee.object)
      }
    }

    return null
  }

  private both(a: N, b: N): string[] | null {
    const [x, y] = [this.valueOf(a), this.valueOf(b)]

    return x === null || y === null ? null : [...x, ...y]
  }

  private isMadeHere(expr: N, seen: Set<string> = new Set()): boolean {
    const known = (names: string[] | null | undefined): boolean =>
      !!names &&
      names.every((name) => {
        if (seen.has(name)) return true
        seen.add(name)

        return known(this.values.get(name))
      })

    return known(this.valueOf(expr))
  }

  /** Is it certain that evaluating it runs no code of somebody else, a getter for example? */
  isInert(raw: N): boolean {
    const e = unwrapTypeLayers(raw)
    const all = (parts: N[]): boolean => parts.every((p) => p !== null && this.isInert(p))
    switch (e.type) {
      case 'Literal':
      case 'Identifier':
        return true
      case 'TemplateLiteral':
        return all(e.expressions)
      case 'ArrayExpression':
        return all(e.elements)
      case 'BinaryExpression':
      case 'LogicalExpression':
        return all([e.left, e.right])
      case 'ConditionalExpression':
        return all([e.test, e.consequent, e.alternate])
      case 'UnaryExpression':
        return e.operator !== 'delete' && this.isInert(e.argument)
      case 'MemberExpression':
        return !e.computed && e.property.name === 'length' && this.isInert(e.object) && this.isMadeHere(e.object)
      case 'CallExpression':
        return this.has(e)
    }

    return false
  }

  /** Is `call` a built-in method of a value made here, with nothing in it that can read a signal? */
  has(call: N): boolean {
    if (methodName(call) === null) return false
    const receiver = call.callee.object

    return this.isInert(receiver) && this.isMadeHere(receiver) && call.arguments.every((a: N) => this.isInert(a))
  }
}

function methodName(call: N): string | null {
  const { callee } = call
  if (callee.type !== 'MemberExpression' || callee.computed || call.optional || callee.optional) return null

  return METHODS.has(callee.property.name) ? callee.property.name : null
}
