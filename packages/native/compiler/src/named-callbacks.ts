// A function given by its name where a runtime calls it with a value of its own type: `<MiniMap nodeColor={color} />`.
//
// An arrow takes the type of its parameter from the place it stands in. A declared function has one of its own, and on
// Swift and Kotlin that is not the type of the runtime. In such a place the name stands for the arrow that says the same.

import { type Binding, bindingOf } from './binding'
import { scopeAt, walkScoped } from './scope-resolve'
import { cloneIr } from './source-location'
import type { ComponentIR, DeclIR, ExprIR, IdentifierIR, TypeIR } from './types'

type FunctionDecl = Extract<DeclIR, { kind: 'function' }>

/** A function written out: the list that declares it, and what a name that stands for it is bound to. */
interface Written {
  readonly list: DeclIR[]
  readonly binding: Binding
}

export interface NamedCallbacks {
  /** `e` as an arrow where it names a function that `component` sees, `e` itself where it does not. */
  readonly arrowOf: (e: ExprIR, component: ComponentIR) => ExprIR
  /** Leaves out the functions that only stand in such places and whose parameter has no native type. */
  readonly settle: () => void
}

/** Whether `e` names what `component` itself declares: no parameter around it, and nothing of the file. */
export const isOwnName = (e: ExprIR, component: ComponentIR): boolean => e.kind === 'identifier' && scopeAt(component, e)?.(e.name).own === true

/** Whether two names of one file stand for the same declaration. */
function isSame(a: Binding, b: Binding | undefined): boolean {
  if (a.kind === 'local') return b?.kind === 'local' && a.at === b.at

  return a.kind === 'app' && b?.kind === 'app' && a.file === b.file && a.name === b.name
}

/** The first name in `root` that stands for the same as `binding`, whatever holds it. */
function namedIn(root: unknown, binding: Binding): object | undefined {
  if (root === null || typeof root !== 'object') return undefined
  const node = root as ExprIR
  if (node.kind === 'identifier') return isSame(binding, bindingOf(node)) ? node : undefined
  for (const child of Object.values(root)) {
    const found = namedIn(child, binding)
    if (found !== undefined) return found
  }

  return undefined
}

/** Whether a name that the function reads is another one in the place it is written into. */
type IsHidden = (name: string) => boolean

/** A function or another declaration that a name stands for in a place. */
interface Named extends Written {
  readonly fn: DeclIR
  /** Whether this file declares it. */
  readonly isHere: boolean
  readonly isHidden: IsHidden
}

/** The first name that `fn` reads and that `isHidden` in the place it is written into. */
function hiddenName(fn: ExprIR | FunctionDecl, isHidden: IsHidden): string | undefined {
  const [root, params] = fn.kind === 'function' ? [fn.body, namesOf(fn)] : [fn, []]
  let hidden: string | undefined
  walkScoped(root, params, (e, isBound) => {
    if (e.kind === 'identifier' && !isBound(e.name) && isHidden(e.name)) hidden ??= e.name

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
  readonly placeOf: (node: object) => string
}

export function namedCallbacks({ helperFns, components, module, imported, warnings, isForeign, placeOf }: CallbackSources): NamedCallbacks {
  const written = new Map<DeclIR, Written>()

  const refuse = (at: object, name: string, why: string): never => {
    throw new Error(`[Pyreon] ${placeOf(at)}: The function \`${name}\` is called by a runtime of iOS and Android with a value of its own type, and ${why}. Write the arrow inline: \`(value) => …\`.`)
  }

  /** What `e` names. `undefined` for a parameter, a loop variable or a prop: whoever gives the value knows what it is. */
  const namedBy = (e: IdentifierIR, component: ComponentIR): Named | undefined => {
    const binding = bindingOf(e)
    const scope = scopeAt(component, e)
    if (scope === undefined || (binding?.kind !== 'app' && binding?.kind !== 'local')) return undefined
    const isDeclared = (d: DeclIR): boolean => 'name' in d && d.name === e.name
    // A function of the component reads the same names as the place, but for those that something around the place binds.
    if (binding.kind === 'local') {
      const fn = scope(e.name).own === true ? component.decls.find(isDeclared) : undefined

      return fn && { fn, list: component.decls, binding, isHere: true, isHidden: (name) => scope(name).kind === 'local' && scope(name).own !== true }
    }
    const isHere = binding.from === undefined
    const fn = (isHere ? helperFns : imported).find(isDeclared)

    return fn && { fn, list: helperFns, binding, isHere, isHidden: (name) => scope(name).kind === 'local' || component.props.some((prop) => prop.name === name) }
  }

  const arrowOf = (e: ExprIR, component: ComponentIR): ExprIR => {
    if (e.kind === 'paren') return arrowOf(e.inner, component)
    const named = e.kind === 'identifier' ? namedBy(e, component) : undefined
    if (e.kind !== 'identifier' || named === undefined) return e
    const { fn, list, binding, isHere, isHidden } = named
    if (fn.kind === 'function' && fn.params.length === 0) return { kind: 'arrow', params: [], body: { kind: 'call', callee: e, args: [] } }
    const arrow = fn.kind === 'value' ? fn.expr : fn
    if (arrow.kind !== 'function' && arrow.kind !== 'arrow') return e
    if (!isHere) refuse(e, e.name, 'it is declared in another file, where its parameter has another type')
    if (fn.kind === 'function' && fn.params.some((p) => p.defaultValue !== undefined)) refuse(e, e.name, 'one of its parameters has a default value')
    const hidden = hiddenName(arrow, isHidden)
    if (hidden !== undefined) refuse(e, e.name, `it reads \`${hidden}\`, which is something else in this place`)
    written.set(fn, { list, binding })

    return arrow.kind === 'arrow' ? cloneIr(arrow) : asArrow(arrow)
  }

  const settle = (): void => {
    for (const [fn, { list, binding }] of written) {
      const name = (fn as { name: string }).name
      const isTyped = parameterTypes(fn).every((t) => t !== undefined && t.kind !== 'unknown')
      const isOfRuntime = parameterTypes(fn).some((t) => t !== undefined && isForeign(t)) || (list === helperFns && warnings.some((w) => w.startsWith(parameterWarning(name))))
      if (isTyped && !isOfRuntime) continue
      const others = [...components.flatMap((c) => [c.returnExpr, ...c.decls]), ...helperFns, ...module].filter((part) => part !== fn)
      const other = others.map((part) => namedIn(part, binding)).find((found) => found !== undefined)
      if (other !== undefined && isOfRuntime) refuse(other, name, 'it is used here too, where its parameter has no native type')
      if (other !== undefined) continue
      list.splice(list.indexOf(fn), 1)
      for (let i = warnings.length - 1; i >= 0; i--) if (warnings[i]!.startsWith(parameterWarning(name))) warnings.splice(i, 1)
    }
  }

  return { arrowOf, settle }
}
