// What the callback of `onMount` or `effect` returns: a cleanup, or nothing.
//
// The web runs a returned function when the component goes away (before each re-run, for an effect) and ignores anything
// else. TypeScript allows only a function, `void` or `undefined` there, so a returned call either gives a cleanup or is
// made for what it does. This module tells them apart, and picks the native form: two separate blocks when one closure
// at the end is the cleanup, one function that returns its cleanup for every other shape.

import { withoutReturnedValues } from './callback-body'
import { forEachNestedStatement, mapNestedStatementLists } from './statement-lists'
import { unparenExpr } from './render-slots'
import { recordSourceLocation } from './source-location'
import { isFunctionNode } from './request-scope'
import { plainValue, readName, resultsOf, returnedBy, type AnyNode, type RouteSource } from './route-source'
import { containsAwait } from './throw-lowering'
import type { DeclIR, ExprIR, StatementIR, TypeIR } from './types'

export type Gives = 'cleanup' | 'nothing' | 'unknown'

/** What the component and its file say about a returned expression. */
export interface CleanupScope {
  readonly decls: readonly DeclIR[]
  infer(e: ExprIR): TypeIR
  /** What a function of the file gives, by name; undefined when the file has none. */
  fileFunction(name: string): Gives | undefined
  /** The action of a store or a model that `callee` names, with the scope its body reads. */
  action(callee: MemberExpr): { readonly fn: FunctionDecl; readonly scope: CleanupScope } | undefined
}

type MemberExpr = Extract<ExprIR, { kind: 'member' }>
type FunctionDecl = Extract<DeclIR, { kind: 'function' }>

/** A callback whose decls wait until every function of the component is known. */
export interface PendingRun {
  readonly body: StatementIR[]
  /** `effect` runs again when a signal it read changes, `onMount` does not. */
  readonly tracked: boolean
  /** An async callback gives a promise, which is no cleanup. */
  readonly isAsync: boolean
  /** The body of the one closure at the end of an `onMount`, when it reads nothing the callback declared. */
  readonly closure?: StatementIR[] | undefined
  /** Where it is written: `App.tsx:12:3`. */
  readonly at?: string | undefined
}

const strongest = (all: readonly Gives[]): Gives => (all.includes('cleanup') ? 'cleanup' : all.includes('unknown') ? 'unknown' : 'nothing')

type FunctionType = Extract<TypeIR, { kind: 'function' }>

/** The function a value of type `t` is, or can be. */
const functionIn = (t: TypeIR): FunctionType | undefined => (t.kind === 'function' ? t : t.kind === 'union' ? t.branches.map(functionIn).find((f) => f !== undefined) : undefined)

/** Whether a value of type `t` can be a function. */
export const holdsFunction = (t: TypeIR): boolean => functionIn(t) !== undefined

/** What a value of type `t` gives. A type the file only names can be a function, and a result nobody wrote down too. */
function typeGives(t: TypeIR): Gives {
  if (t.kind === 'function') return 'cleanup'
  if (t.kind === 'union') return strongest(t.branches.map(typeGives))
  if (t.kind === 'typeRef') return t.name === 'Promise' ? 'nothing' : 'unknown'

  return t.kind === 'unknown' && t.isVoid !== true ? 'unknown' : 'nothing'
}

/** Methods that give no function: the write of a signal, and what follows a promise. */
const GIVES_NO_FUNCTION: ReadonlySet<string> = new Set(['set', 'update', 'then', 'catch', 'finally'])

/** Objects of the platform. No method of theirs gives a function. */
const PLATFORM: ReadonlySet<string> = new Set(['console', 'window', 'document', 'navigator', 'history', 'location', 'localStorage', 'sessionStorage'])

/**
 * Whether the method `name` of what a hook gives (`flow.onConnect(fn)`) gives the function that ends it. The packages
 * declare these methods; `native-returned-cleanup.test.ts` reads them there.
 */
export const isSubscription = (name: string): boolean => /^on[A-Z]/.test(name) || ['subscribe', 'observe', 'direct', 'register', 'registerGroup', 'beforeEach', 'afterEach'].includes(name)

/** The name a chain of members starts at. */
const rootName = (e: ExprIR): string | undefined => (e.kind === 'member' ? rootName(e.object) : e.kind === 'identifier' ? e.name : undefined)

/** What a method gives that the types do not tell, by its name and its object. */
function methodGives(callee: MemberExpr, scope: CleanupScope): Gives | undefined {
  if (GIVES_NO_FUNCTION.has(callee.property)) return 'nothing'
  const root = rootName(callee)
  const own = scope.decls.find((d) => 'name' in d && d.name === root)
  if (own === undefined) return PLATFORM.has(root ?? '') ? 'nothing' : undefined
  if (own.kind === 'value' || own.kind === 'function') return undefined

  return isSubscription(callee.property) ? 'cleanup' : 'nothing'
}

/** What a body gives that is an expression, or statements that return. */
const bodyGives = (body: ExprIR | readonly StatementIR[], scope: CleanupScope, asked: ReadonlySet<FunctionDecl>): Gives =>
  'kind' in body ? gives(body, scope, asked) : strongest(returnedValues(body).map((x) => gives(x, scope, asked)))

/** What a call of `fn` gives. A function that calls itself gives what its other results are. */
const functionGives = (fn: FunctionDecl, scope: CleanupScope, asked: ReadonlySet<FunctionDecl>): Gives =>
  fn.async === true || asked.has(fn) ? 'nothing' : bodyGives(fn.body, scope, new Set([...asked, fn]))

/** What the call of a name gives that the types do not tell. */
function namedCallGives(name: string, e: Extract<ExprIR, { kind: 'call' }>, scope: CleanupScope, asked: ReadonlySet<FunctionDecl>): Gives | undefined {
  const own = scope.decls.find((d) => 'name' in d && d.name === name)
  if (own?.kind === 'function') return functionGives(own, scope, asked)
  if (own?.kind === 'computed') return bodyGives(own.expr ?? own.body ?? [], scope, asked)
  // What a hook gave, called itself (`navigate('/')`).
  if (own !== undefined && own.kind !== 'value' && own.kind !== 'signal') return 'nothing'
  const inFile = own === undefined ? scope.fileFunction(name) : undefined
  if (own !== undefined || inFile !== undefined) return inFile
  const [run] = e.args
  if (name === 'untrack' && run?.kind === 'arrow') return bodyGives(run.stmts ?? run.body, scope, asked)

  return name === 'batch' ? 'nothing' : undefined
}

function callGives(e: Extract<ExprIR, { kind: 'call' }>, scope: CleanupScope, asked: ReadonlySet<FunctionDecl>): Gives {
  const result = scope.infer(e)
  const { callee } = e
  const called = functionIn(scope.infer(callee))?.returnType
  const told = typeGives(result.kind === 'unknown' && called !== undefined ? called : result)
  if (told !== 'unknown') return told
  const action = callee.kind === 'member' ? scope.action(callee) : undefined
  if (action !== undefined) return functionGives(action.fn, action.scope, asked)
  const known = callee.kind === 'member' ? methodGives(callee, scope) : callee.kind === 'identifier' ? namedCallGives(callee.name, e, scope, asked) : undefined

  return known ?? 'unknown'
}

/** Expressions whose value is never a function. */
const HOLDS_NO_FUNCTION: ReadonlySet<ExprIR['kind']> = new Set([
  'literal', 'template', 'binary', 'comparison', 'update', 'await', 'array', 'object', 'spread', 'new-collection', 'json-stringify', 'json-parse', 'jsx-element', 'jsx-fragment',
])

/** What `e` gives when `onMount` or `effect` returns it. TypeScript lets it be a function or nothing there. */
export function gives(e: ExprIR, scope: CleanupScope, asked: ReadonlySet<FunctionDecl> = new Set()): Gives {
  switch (e.kind) {
    case 'arrow':
    case 'member':
    case 'index':
      return 'cleanup'
    case 'identifier':
      return e.name === 'undefined' ? 'nothing' : 'cleanup'
    case 'paren':
      return gives(e.inner, scope, asked)
    case 'unary':
      return e.op === 'non-null' ? gives(e.argument, scope, asked) : 'nothing'
    case 'ternary':
      return strongest([gives(e.then, scope, asked), gives(e.otherwise, scope, asked)])
    case 'logical':
      return e.op === '&&' ? gives(e.right, scope, asked) : strongest([gives(e.left, scope, asked), gives(e.right, scope, asked)])
    case 'call':
      return callGives(e, scope, asked)
    default:
      return HOLDS_NO_FUNCTION.has(e.kind) ? 'nothing' : typeGives(scope.infer(e))
  }
}

/** What the function `name` of the file gives, read from the source; `isCleanup` says it of a written result type. */
export function fileFunctionGives(name: string, file: RouteSource, isCleanup: (annotation: AnyNode) => boolean, asked: ReadonlySet<string> = new Set()): Gives | undefined {
  const held = file.declared.get(name)
  const fn = held?.type === 'VariableDeclarator' ? plainValue(held.init as AnyNode | null) : held
  if (fn === undefined || !isFunctionNode(fn)) return undefined
  if (asked.has(name) || fn.async === true) return 'nothing'
  const declared = (fn.returnType as { typeAnnotation?: AnyNode } | undefined)?.typeAnnotation
  if (declared !== undefined && isCleanup(declared)) return 'cleanup'
  const inside = new Set([...asked, name])
  const valueGives = (value: AnyNode): Gives => {
    const at = plainValue(value)
    if (at === undefined || (at.type === 'Identifier' && at.name === 'undefined')) return 'nothing'
    if (isFunctionNode(at) || at.type === 'Identifier' || at.type === 'MemberExpression') return 'cleanup'
    if (at.type === 'CallExpression') return nodeCallGives(plainValue(at.callee as AnyNode))
    const parts = resultsOf(at) ?? []

    return strongest((at.operator === '&&' ? parts.slice(1) : parts).map(valueGives))
  }
  const nodeCallGives = (callee: AnyNode | undefined): Gives => {
    if (callee?.type === 'Identifier') return fileFunctionGives(callee.name as string, file, isCleanup, inside) ?? (callee.name === 'batch' ? 'nothing' : 'unknown')
    if (callee?.type !== 'MemberExpression') return 'unknown'
    const object = plainValue(callee.object as AnyNode)

    return GIVES_NO_FUNCTION.has(readName(callee) ?? '') || (object?.type === 'Identifier' && PLATFORM.has(object.name as string)) ? 'nothing' : 'unknown'
  }

  return strongest(returnedBy(fn).map(valueGives))
}

const NO_CLEANUP: ExprIR = { kind: 'literal', value: null }

/**
 * The cleanup `e` gives, as a value both targets take: `ready && stop` gives `stop` or nothing (the web runs only a
 * function), and `off!` gives what `off` holds, which can be nothing at run time. In front of `||` a function is one
 * that is there.
 */
function cleanupValue(e: ExprIR): ExprIR {
  if (e.kind === 'paren') return { ...e, inner: cleanupValue(e.inner) }
  if (e.kind === 'unary' && e.op === 'non-null') return cleanupValue(e.argument)
  if (e.kind === 'ternary') return { ...e, then: cleanupValue(e.then), otherwise: cleanupValue(e.otherwise) }
  if (e.kind === 'logical' && e.op === '&&') return { kind: 'ternary', cond: e.left, then: cleanupValue(e.right), otherwise: NO_CLEANUP }
  if (e.kind === 'logical') return { ...e, op: '??', left: cleanupValue(e.left), right: cleanupValue(e.right) }

  return e
}

/** Every `return` of `body` itself. */
function returnsIn(body: readonly StatementIR[]): Extract<StatementIR, { kind: 'return' }>[] {
  const out: Extract<StatementIR, { kind: 'return' }>[] = []
  forEachNestedStatement(body, (st) => {
    if (st.kind === 'return') out.push(st)
  })

  return out
}

const withCleanupValues = (body: readonly StatementIR[]): StatementIR[] =>
  body.map((st) => (st.kind === 'return' && st.expr !== undefined ? { ...st, expr: cleanupValue(st.expr) } : mapNestedStatementLists(st, withCleanupValues)))

/** `return busy ? err.set('x') : stop`: a write is a statement on both targets, so the two results are returned apart. */
const withWritesApart = (body: readonly StatementIR[], scope: CleanupScope): StatementIR[] =>
  body.flatMap((st) => {
    const value = st.kind === 'return' && st.expr !== undefined ? unparenExpr(st.expr) : undefined
    if (value === undefined) return [mapNestedStatementLists(st, (inner) => withWritesApart(inner, scope))]
    const runs = (e: ExprIR): boolean => (e.kind === 'ternary' ? runs(e.then) || runs(e.otherwise) : e.kind === 'call' && gives(e, scope) === 'nothing')
    if (value.kind !== 'ternary' || !runs(value)) return [st]
    const { cond, then, otherwise } = value

    return [{ kind: 'if', cond, then: withWritesApart([{ kind: 'return', expr: then }], scope) }, ...withWritesApart([{ kind: 'return', expr: otherwise }], scope)]
  })

const returnedValues = (body: readonly StatementIR[]): ExprIR[] => returnsIn(body).flatMap((st) => (st.expr === undefined ? [] : [st.expr]))

/** The decls of `run`. `index` numbers the function of an effect; `lost` hears of a call that may give a cleanup nobody can see. */
export function runDecls(run: PendingRun, index: number, scope: CleanupScope, lost: (e: ExprIR) => void): DeclIR[] {
  const body = withCleanupValues(
    withoutReturnedValues(withWritesApart(run.body, scope), (e) => {
      const answer = run.isAsync ? 'nothing' : gives(e, scope)
      if (answer === 'unknown') lost(e)

      return answer !== 'cleanup'
    }),
  )
  // At the end a bare `return` says nothing.
  const last = body.at(-1)
  if (last?.kind === 'return' && last.expr === undefined) body.pop()
  const returns = returnsIn(body)
  const hasCleanup = returns.some((st) => st.expr !== undefined)
  if (!run.tracked && !hasCleanup) return [{ kind: 'on-mount', body, ...(run.isAsync && containsAwait(body) ? { async: true } : {}) }]
  if (run.closure !== undefined && returns.length === 1 && body.at(-1) === returns[0]) {
    return [{ kind: 'on-mount', body: body.slice(0, -1), cleanup: withoutReturnedValues(run.closure) }]
  }

  return effectDecls(body, index, hasCleanup, run)
}

/**
 * `effect(fn)` in a component body — the reactive side effect: `fn` runs once, then again whenever a signal it read
 * changes, and the function it returns (if any) runs before each re-run and when the component goes away.
 *
 * The body becomes a component-scope FUNCTION (`__pyEffectN`), so its locals, `if`s, loops and `try` lower exactly
 * as a handler's do, and a returned cleanup closure captures the locals it reads (`const id = …; return () => use(id)`)
 * — the web's closure semantics, which `onMount`'s split mount/cleanup hooks cannot give. The `effect` decl beside it
 * names the function; the emitters derive the re-run triggers from the body's reactive reads (`effect-deps.ts`).
 */
function effectDecls(body: StatementIR[], index: number, cleanup: boolean, { tracked, at }: PendingRun): DeclIR[] {
  const fn = `__pyEffect${index}`
  const returnType: TypeIR = cleanup
    ? {
        kind: 'union',
        branches: [{ kind: 'function', params: [], returnType: { kind: 'unknown' } }, { kind: 'undefined' }],
      }
    : { kind: 'unknown' }
  // With a cleanup, every exit returns one: a bare `return` returns none, and so does falling off the end.
  const finalBody = cleanup ? withExplicitUndefinedReturns(body) : body

  const effect: DeclIR = { kind: 'effect', fn, cleanup, tracked }
  if (at !== undefined) recordSourceLocation(effect, at)

  return [{ kind: 'function', name: fn, params: [], returnType, body: finalBody }, effect]
}

/** Every value-less `return` becomes `return undefined`, and a body that can fall off its end gains one. */
function withExplicitUndefinedReturns(body: StatementIR[]): StatementIR[] {
  const rewrite = (list: StatementIR[]): StatementIR[] =>
    list.map((st): StatementIR => {
      if (st.kind === 'return' && st.expr === undefined) return { kind: 'return', expr: NO_CLEANUP }
      return mapNestedStatementLists(st, rewrite)
    })
  const out = rewrite(body)
  const last = out[out.length - 1]
  if (last === undefined || last.kind !== 'return') out.push({ kind: 'return', expr: NO_CLEANUP })

  return out
}
