// A function given by its name where a runtime calls it with a value of its own type: `<MiniMap nodeColor={color} />`.
//
// An arrow takes the type of its parameter from the place it stands in. A declared function has one of its own, and on
// Swift and Kotlin that is not the type of the runtime. In such a place the name stands for the arrow that says the same.

import { walkScoped } from './scope-resolve'
import { cloneIr, type PlaceOf } from './source-location'
import type { ComponentIR, DeclIR, ExprIR, StatementIR, TypeIR } from './types'

type FunctionDecl = Extract<DeclIR, { kind: 'function' }>

export interface NamedCallbacks {
  /** `e` as an arrow where it names a function that `component` sees, `e` itself where it does not. */
  readonly arrowOf: (e: ExprIR, component: ComponentIR) => ExprIR
  /** Leaves out the functions that only stand in such places and whose parameter has no native type. */
  readonly settle: () => void
}

/** The first identifier called `name` in `root`, whatever holds it. */
export function namedIn(root: unknown, name: string): object | undefined {
  if (root === null || typeof root !== 'object') return undefined
  const node = root as { kind?: string; name?: string }
  if (node.kind === 'identifier') return node.name === name ? node : undefined
  for (const child of Object.values(root)) {
    const found = namedIn(child, name)
    if (found !== undefined) return found
  }

  return undefined
}

/**
 * The name of the file that `root` reads and that `component` has another one of, so that `root` written into the component
 * would read that one. `own` are the names that `root` gets as parameters.
 */
export function hiddenName(root: ExprIR | readonly StatementIR[], component: ComponentIR, own: readonly string[]): string | undefined {
  const names = new Set([...component.props, ...component.decls].flatMap((d) => ('name' in d ? [d.name as string] : [])))
  let hidden: string | undefined
  walkScoped(root, own, (e, isBound) => {
    if (e.kind === 'identifier' && names.has(e.name) && !isBound(e.name)) hidden ??= e.name

    return false
  })

  return hidden
}

function parameterTypes(fn: DeclIR): readonly (TypeIR | undefined)[] {
  if (fn.kind === 'function') return fn.params.map((p) => p.type)
  const arrow = fn.kind === 'value' && fn.expr.kind === 'arrow' ? fn.expr : undefined

  return arrow?.params.map((_, i) => arrow.paramTypes?.[i]) ?? []
}

const namesOf = (fn: FunctionDecl): string[] => fn.params.map((p) => p.name)

/** The arrow that says the same as `fn`. */
function asArrow(fn: FunctionDecl): ExprIR {
  const body = cloneIr(fn.body)
  const [only] = body
  const head = { kind: 'arrow' as const, params: namesOf(fn), ...(fn.async === true ? { async: true } : {}) }
  if (body.length === 1 && only!.kind === 'return' && only!.expr !== undefined) return { ...head, body: only!.expr }

  return { ...head, body: { kind: 'literal', value: '' }, ...(body.length > 0 ? { stmts: body } : {}) }
}

const parameterWarning = (name: string): string => `Helper function \`${name}\`: parameter type `

/** What a file knows of the functions that its places of a runtime may name. */
export interface CallbackSources {
  readonly helperFns: FunctionDecl[]
  readonly components: readonly ComponentIR[]
  /** Every other part of the file that may name a function. */
  readonly module: readonly unknown[]
  /** The functions that other files of the app export and this one imports. */
  readonly imported: readonly FunctionDecl[]
  /** The warnings raised so far. */
  readonly warnings: string[]
  /** Whether a type is one of a package that has no native form (`FlowNode`). */
  readonly isForeign: (type: TypeIR) => boolean
  /** Where a node stands in the source: `Board.tsx:7:3`. */
  readonly placeOf: PlaceOf
}

export function namedCallbacks({ helperFns, components, module, imported, warnings, isForeign, placeOf }: CallbackSources): NamedCallbacks {
  /** The functions written out, with the list that declares each. */
  const written = new Map<DeclIR, DeclIR[]>()

  const refuse = (at: object, name: string, why: string): never => {
    throw new Error(`[Pyreon] ${placeOf(at)}: The function \`${name}\` is called by a runtime of iOS and Android with a value of its own type, and ${why}. Write the arrow inline: \`(value) => …\`.`)
  }

  const arrowOf = (e: ExprIR, component: ComponentIR): ExprIR => {
    if (e.kind === 'paren') return arrowOf(e.inner, component)
    if (e.kind !== 'identifier' || component.props.some((p) => p.name === e.name)) return e
    const own = component.decls.find((d) => 'name' in d && d.name === e.name)
    if (own?.kind === 'value' && own.expr.kind === 'arrow') {
      written.set(own, component.decls)

      return cloneIr(own.expr)
    }
    const isHere = own !== undefined || helperFns.some((h) => h.name === e.name)
    const fn = own ?? [...helperFns, ...imported].find((h) => h.name === e.name)
    if (fn?.kind !== 'function') return e
    if (fn.params.length === 0) return { kind: 'arrow', params: [], body: { kind: 'call', callee: e, args: [] } }
    if (!isHere) refuse(e, e.name, 'it is declared in another file, where its parameter has another type')
    if (fn.params.some((p) => p.defaultValue !== undefined)) refuse(e, e.name, 'one of its parameters has a default value')
    const hidden = own === undefined ? hiddenName(fn.body, component, namesOf(fn)) : undefined
    if (hidden !== undefined) refuse(e, e.name, `it reads \`${hidden}\` of the file, which \`${component.name}\` has another one of`)
    written.set(fn, own === undefined ? helperFns : component.decls)

    return asArrow(fn)
  }

  const settle = (): void => {
    for (const [fn, list] of written) {
      const name = (fn as { name: string }).name
      const isTyped = parameterTypes(fn).every((t) => t !== undefined && t.kind !== 'unknown')
      const isOfRuntime = parameterTypes(fn).some((t) => t !== undefined && isForeign(t)) || (list === helperFns && warnings.some((w) => w.startsWith(parameterWarning(name))))
      if (isTyped && !isOfRuntime) continue
      const others = [...components.flatMap((c) => [c.returnExpr, ...c.decls]), ...helperFns, ...module].filter((part) => part !== fn)
      const other = others.map((part) => namedIn(part, name)).find((found) => found !== undefined)
      if (other !== undefined && isOfRuntime) refuse(other, name, 'it is used here too, where its parameter has no native type')
      if (other !== undefined) continue
      list.splice(list.indexOf(fn), 1)
      for (let i = warnings.length - 1; i >= 0; i--) if (warnings[i]!.startsWith(parameterWarning(name))) warnings.splice(i, 1)
    }
  }

  return { arrowOf, settle }
}
