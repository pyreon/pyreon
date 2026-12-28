/* oxlint-disable complexity, max-lines-per-function -- `follow` is one set of mutually recursive lookups over the file's syntax tree, each a flat list of syntax shapes; splitting it means passing the TypeScript instance and the cycle guard to each. */
import { loadTs } from '../typescript'
import type { ByHand, Codemod } from './types'

type Ts = typeof import('typescript')
type Node = import('typescript').Node
type Expression = import('typescript').Expression
type Identifier = import('typescript').Identifier

const ID = 'form-register-name-last'
const MODULE = '@pyreon/form'
const FORM_HOOKS = new Set(['useForm', 'useFormContext', 'useField'])
const FORM_TYPES = new Set(['FormState', 'UseFieldResult'])

/**
 * `form`: a form or field of `@pyreon/form`. `other`: something else for certain. `unknown`: the file does not say.
 */
type Origin = 'form' | 'other' | 'unknown'

/**
 * `@pyreon/form` 0.60: the bag of `register()` has a `name` of its own, so a `name` written before the spread is
 * overwritten (and `undefined` outside `<Form of>`). This moves it directly behind the last `register()` spread of the
 * element. The bag had no `name` before, so the element keeps the one it had. Nothing else moves.
 *
 * The form is followed inside the file: `useForm()`, `useFormContext()` or `useField()` from `@pyreon/form`, a `const`
 * alias, a destructured `register`, a `const` that holds the bag, or a binding typed `FormState` / `UseFieldResult`.
 * The file is reported for its author when a form cannot be followed (a prop, an import), when another spread between
 * the two may set a `name` too, and when the bag is spread into an object (`h('input', { … })`).
 */
export const formRegisterNameLast: Codemod = {
  id: ID,
  package: MODULE,
  introducedIn: '0.60.0',
  description:
    'Move a `name` written before a `register()` spread behind it, where the `name` that `register()` now returns cannot overwrite it.',
  matches: (p) => /\.[mc]?[jt]sx?$/.test(p),
  transform(source, relPath) {
    const { edits, byHand } = analyse(source, relPath)
    // One form of the file cannot be followed: its author does them all, so the file is not half and half.
    if (edits.length === 0 || byHand.length > 0) return null
    let out = source
    for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end)

    return out
  },
  byHand: (source, relPath) => analyse(source, relPath).byHand,
}

interface Edit {
  start: number
  end: number
  text: string
}

function analyse(source: string, relPath: string): { edits: Edit[]; byHand: ByHand[] } {
  if (!/\bregister\b/.test(source) || !/\bname\b/.test(source)) return { edits: [], byHand: [] }
  const ts = loadTs(ID)
  const kind = /\.[mc]?ts$/.test(relPath) ? ts.ScriptKind.TS : ts.ScriptKind.TSX
  const sf = ts.createSourceFile(relPath, source, ts.ScriptTarget.ESNext, true, kind)
  const { spreadOrigin } = follow(ts)

  const edits: Edit[] = []
  const sites: { line: number; why?: string }[] = []
  const report = (node: Node, why?: string): void => {
    sites.push({ line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1, ...(why === undefined ? {} : { why }) })
  }

  const visitElement = (attrs: import('typescript').JsxAttributes): void => {
    const props = attrs.properties
    const names = props.filter((p) => ts.isJsxAttribute(p) && ts.isIdentifier(p.name) && p.name.text === 'name')
    const name = names[0]
    const lastName = names.at(-1)
    if (name === undefined || lastName === undefined) return
    const behind = props.slice(props.indexOf(name) + 1).filter((p) => ts.isJsxSpreadAttribute(p))
    const origins = behind.map((p) => spreadOrigin(p.expression))
    const last = Math.max(origins.lastIndexOf('form'), origins.lastIndexOf('unknown'))
    const target = behind[last]
    if (target === undefined || props.indexOf(lastName) > props.indexOf(target)) return
    const upTo = origins.slice(0, last + 1)
    if (upTo.includes('unknown')) return report(name, 'the form cannot be followed')
    if (upTo.includes(undefined) || upTo.includes('other')) return report(name, 'a spread between the two may set a `name` as well')
    if (names.length > 1) return report(name, 'it is written twice')

    // Only whitespace goes with the attribute: a comment beside it stays where it is.
    const next = props[props.indexOf(name) + 1]!
    const gap = source.slice(name.getEnd(), next.getStart(sf))
    const start = name.getStart(sf)
    edits.push({ start, end: gap.trim() === '' ? next.getStart(sf) : name.getEnd(), text: '' })
    const before = source.slice(props[props.indexOf(target) - 1]!.getEnd(), target.getStart(sf))
    const separator = /\s*$/.exec(before)![0] || ' '
    edits.push({ start: target.getEnd(), end: target.getEnd(), text: separator + source.slice(start, name.getEnd()) })
    report(name)
  }

  const visitObject = (object: import('typescript').ObjectLiteralExpression): void => {
    let name: Node | undefined
    for (const p of object.properties) {
      if (p.name !== undefined && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) && p.name.text === 'name') name = p
      // Any object may hold the result of some `register()`: only a form that was followed is worth a report.
      else if (name !== undefined && ts.isSpreadAssignment(p) && spreadOrigin(p.expression) === 'form') {
        report(name, 'the bag is spread into an object')
        name = undefined
      }
    }
  }

  const visit = (node: Node): void => {
    if (ts.isJsxAttributes(node)) visitElement(node)
    else if (ts.isObjectLiteralExpression(node)) visitObject(node)
    ts.forEachChild(node, visit)
  }
  visit(sf)

  if (!sites.some((s) => s.why !== undefined)) return { edits, byHand: [] }

  return {
    edits,
    byHand: sites
      .sort((a, b) => a.line - b.line)
      .map((s) => ({ line: s.line, message: `write \`name\` after the \`register()\` spread of a \`${MODULE}\` form${s.why === undefined ? '' : ` (${s.why})`}` })),
  }
}

/** Where the value of an expression comes from, as far as this file shows it. */
function follow(ts: Ts) {
  const seen = new Set<Node>()

  /** The expression inside parentheses, casts and `!`. */
  const bare = (expr: Expression): Expression => {
    let e = expr
    while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isNonNullExpression(e)) {
      e = e.expression
    }

    return e
  }

  /** The declaration `id` refers to: a variable, parameter, binding element, import or function. */
  const declarationOf = (id: Identifier): Node | undefined => {
    const inPattern = (name: import('typescript').BindingName, owner: Node): Node | undefined => {
      if (ts.isIdentifier(name)) return name.text === id.text ? owner : undefined
      for (const el of name.elements) {
        const found = ts.isBindingElement(el) ? inPattern(el.name, el) : undefined
        if (found !== undefined) return found
      }

      return undefined
    }
    const inStatement = (st: Node): Node | undefined => {
      if (ts.isVariableStatement(st)) return inList(st.declarationList)
      if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.name?.text === id.text) return st
      if (!ts.isImportDeclaration(st)) return undefined
      const clause = st.importClause
      if (clause?.name?.text === id.text) return clause
      const named = clause?.namedBindings
      if (named !== undefined && ts.isNamespaceImport(named)) return named.name.text === id.text ? named : undefined

      return named?.elements.find((el) => el.name.text === id.text)
    }
    const inList = (list: import('typescript').VariableDeclarationList): Node | undefined =>
      first(list.declarations, (d) => inPattern(d.name, d))

    for (let scope: Node | undefined = id.parent; scope !== undefined; scope = scope.parent) {
      let found: Node | undefined
      if (ts.isFunctionLike(scope)) found = first(scope.parameters, (p) => inPattern(p.name, p))
      else if (ts.isBlock(scope) || ts.isSourceFile(scope) || ts.isModuleBlock(scope) || ts.isCaseClause(scope)) {
        found = first(scope.statements, inStatement)
      } else if (ts.isForStatement(scope) || ts.isForOfStatement(scope) || ts.isForInStatement(scope)) {
        const init = scope.initializer
        if (init !== undefined && ts.isVariableDeclarationList(init)) found = inList(init)
      } else if (ts.isCatchClause(scope) && scope.variableDeclaration !== undefined) {
        found = inPattern(scope.variableDeclaration.name, scope.variableDeclaration)
      }
      if (found !== undefined) return found
    }

    return undefined
  }

  const moduleOf = (node: Node): string | undefined => {
    let n: Node | undefined = node
    while (n !== undefined && !ts.isImportDeclaration(n)) n = n.parent

    return n !== undefined && ts.isStringLiteral(n.moduleSpecifier) ? n.moduleSpecifier.text : undefined
  }

  /** A type written as `FormState<…>` or `UseFieldResult<…>` of `@pyreon/form`. */
  const isFormType = (type: import('typescript').TypeNode | undefined): boolean => {
    if (type === undefined || !ts.isTypeReferenceNode(type) || !ts.isIdentifier(type.typeName)) return false
    const decl = declarationOf(type.typeName)

    return (
      decl !== undefined && ts.isImportSpecifier(decl) && moduleOf(decl) === MODULE && FORM_TYPES.has((decl.propertyName ?? decl.name).text)
    )
  }

  /** The `const` initializer of a declaration: a `let` may hold another value by the time it is read. */
  const constValue = (decl: Node): Expression | undefined =>
    ts.isVariableDeclaration(decl) && (decl.parent.flags & ts.NodeFlags.Const) !== 0 ? decl.initializer : undefined

  /** Runs `read` unless `node` is being read already (`const a = a`). */
  const once = (node: Node, read: () => Origin): Origin => {
    if (seen.has(node)) return 'unknown'
    seen.add(node)
    try {
      return read()
    } finally {
      seen.delete(node)
    }
  }

  const keyOf = (el: import('typescript').BindingElement): string | undefined => {
    const key = el.propertyName ?? el.name

    return el.dotDotDotToken === undefined && (ts.isIdentifier(key) || ts.isStringLiteral(key)) ? key.text : undefined
  }

  /** The origin of a value that should be a form. */
  const formOrigin = (expr: Expression): Origin => {
    const e = bare(expr)
    if (ts.isIdentifier(e)) {
      const decl = declarationOf(e)
      if (decl === undefined) return 'unknown'
      if ((ts.isVariableDeclaration(decl) || ts.isParameter(decl)) && isFormType(decl.type)) return 'form'
      if (ts.isBindingElement(decl)) {
        const owner = decl.parent.parent
        const type = (ts.isParameter(owner) || ts.isVariableDeclaration(owner)) && owner.type !== undefined ? owner.type : undefined
        const member =
          type !== undefined && ts.isTypeLiteralNode(type)
            ? type.members.find((m) => m.name !== undefined && ts.isIdentifier(m.name) && m.name.text === keyOf(decl))
            : undefined

        return member !== undefined && ts.isPropertySignature(member) && isFormType(member.type) ? 'form' : 'unknown'
      }
      const value = constValue(decl)

      return value === undefined ? 'unknown' : once(decl, () => formOrigin(value))
    }
    if (!ts.isCallExpression(e)) return 'unknown'
    const callee = bare(e.expression)
    if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression)) {
      const ns = declarationOf(callee.expression)

      return ns !== undefined && ts.isNamespaceImport(ns) ? fromModule(moduleOf(ns), callee.name.text) : 'unknown'
    }
    const hook = ts.isIdentifier(callee) ? declarationOf(callee) : undefined

    return hook !== undefined && ts.isImportSpecifier(hook) ? fromModule(moduleOf(hook), (hook.propertyName ?? hook.name).text) : 'unknown'
  }

  const fromModule = (module: string | undefined, hook: string): Origin => {
    if (module === 'react-hook-form') return 'other'

    return module === MODULE && FORM_HOOKS.has(hook) ? 'form' : 'unknown'
  }

  /** The origin of the form behind a `register` function; `undefined` when `expr` is no such function. */
  const registerOrigin = (expr: Expression): Origin | undefined => {
    const e = bare(expr)
    if (ts.isPropertyAccessExpression(e)) return e.name.text === 'register' ? formOrigin(e.expression) : undefined
    if (!ts.isIdentifier(e)) return undefined
    const decl = declarationOf(e)
    if (decl !== undefined && ts.isBindingElement(decl)) {
      if (keyOf(decl) !== 'register') return undefined
      const owner = decl.parent.parent
      if (ts.isParameter(owner)) return isFormType(owner.type) ? 'form' : 'unknown'
      const value = constValue(owner)
      if (ts.isVariableDeclaration(owner) && isFormType(owner.type)) return 'form'

      return value === undefined ? 'unknown' : once(decl, () => formOrigin(value))
    }
    const value = decl === undefined ? undefined : constValue(decl)
    if (decl !== undefined && value !== undefined) {
      let origin: Origin | undefined
      once(decl, () => (origin = registerOrigin(value)) ?? 'unknown')
      if (origin !== undefined) return origin
    }

    return e.text === 'register' ? 'unknown' : undefined
  }

  /** The origin of the form whose `register()` bag is spread; `undefined` when the spread shows no `register()`. */
  const spreadOrigin = (expr: Expression): Origin | undefined => {
    const e = bare(expr)
    if (ts.isCallExpression(e)) {
      const origin = registerOrigin(e.expression)
      if (origin !== undefined) return origin
    }
    if (ts.isIdentifier(e)) {
      const decl = declarationOf(e)
      const value = decl === undefined ? undefined : constValue(decl)
      let origin: Origin | undefined
      if (decl !== undefined && value !== undefined) once(decl, () => (origin = spreadOrigin(value)) ?? 'unknown')

      return origin
    }
    // `cond ? form.register('a') : {}`, `wrap(form.register('a'))`: a bag is in there, but not for certain.
    let inside: Origin | undefined
    const visit = (node: Node): void => {
      if (ts.isFunctionLike(node)) return
      if (ts.isCallExpression(node)) {
        const origin = registerOrigin(node.expression)
        if (origin === 'form' || origin === 'unknown') inside = 'unknown'
      }
      ts.forEachChild(node, visit)
    }
    visit(e)

    return inside
  }

  return { spreadOrigin }
}

function first<T extends Node>(nodes: Iterable<T>, find: (node: T) => Node | undefined): Node | undefined {
  for (const n of nodes) {
    const found = find(n)
    if (found !== undefined) return found
  }

  return undefined
}
