// A function given by its name where a runtime calls it with a value of its own type: `<MiniMap nodeColor={color} />`.
//
// An arrow takes the type of its parameter from the place it stands in. A declared function has one of its own, and on
// Swift and Kotlin that is not the type of the runtime. In such a place the name stands for the arrow that says the same.

import { type Binding, bindingOf } from './binding'
import { foreignIn } from './package-typed'
import { scopeAt, topScope, walkScoped } from './scope-resolve'
import { cloneIr, type PlaceOf } from './source-location'
import type { ComponentIR, DeclIR, ExprIR, IdentifierIR, ModuleDeclIR, TypeIR } from './types'

type FunctionDecl = Extract<DeclIR, { kind: 'function' }>
type Arrow = Extract<ExprIR, { kind: 'arrow' }>

/** What declares a name: a part of a component, a function of the file, or a constant of the file. */
type Declared = DeclIR | ModuleDeclIR

/** A function written out: the list that declares it, and what a name that stands for it is bound to. */
interface Written {
  readonly list: Declared[]
  readonly binding: Binding
}

export interface NamedCallbacks {
  /**
   * `e` as an arrow where it names a function that `component` sees, `e` itself where it does not. An `e` that is not in
   * the component stands at its top: an option that a plugin reads is kept in the declaration of the plugin.
   */
  readonly arrowOf: (e: ExprIR, component: ComponentIR) => ExprIR
  /** Leaves out the functions that only stand in such places and whose parameter has no native type. */
  readonly settle: () => void
}

/** Whether `e` names what `component` itself declares: no parameter around it, and nothing of the file. */
export const isOwnName = (e: ExprIR, component: ComponentIR): boolean => e.kind === 'identifier' && scopeAt(component, e)?.(e.name).own === true

/** Whether two names of one file stand for the same declaration. */
export function isSame(a: Binding, b: Binding | undefined): boolean {
  if (a.kind === 'local') return b?.kind === 'local' && a.at === b.at

  return a.kind === 'app' && b?.kind === 'app' && a.file === b.file && a.name === b.name
}

/** The first name in `root` whose binding `isMeant`, whatever holds it. */
function firstName(root: unknown, isMeant: (binding: Binding | undefined) => boolean): object | undefined {
  if (root === null || typeof root !== 'object') return undefined
  const node = root as ExprIR
  if (node.kind === 'identifier') return isMeant(bindingOf(node)) ? node : undefined
  for (const child of Object.values(root)) {
    const found = firstName(child, isMeant)
    if (found !== undefined) return found
  }

  return undefined
}

/** The first name in `root` that stands for the same as `binding`. */
export const namedIn = (root: unknown, binding: Binding): object | undefined => firstName(root, (one) => isSame(binding, one))

/** Whether something in `root` is written `name` and stands for a declaration at the top of the file, not for a parameter or a local of that name. */
export const readsTopLevel = (root: unknown, name: string): boolean => firstName(root, (one) => one !== undefined && one.kind !== 'local' && one.written === name) !== undefined

/** Whether a name that the function reads is another one in the place it is written into. */
export type IsHidden = (name: string) => boolean

/** A function or another declaration that a name stands for in a place. */
interface Named extends Written {
  readonly fn: Declared
  /** Whether this file declares it. */
  readonly isHere: boolean
  readonly isHidden: IsHidden
}

/** The first name that `fn` reads and that `isHidden` in the place it is written into. */
export function hiddenName(fn: ExprIR | FunctionDecl, isHidden: IsHidden): string | undefined {
  const [root, params] = fn.kind === 'function' ? [fn.body, namesOf(fn)] : [fn, []]
  let hidden: string | undefined
  walkScoped(root, params, (e, isBound) => {
    if (e.kind === 'identifier' && !isBound(e.name) && isHidden(e.name)) hidden ??= e.name

    return false
  })

  return hidden
}

/** The function that a declaration gives its name, `undefined` where it is none. */
function functionOf(d: Declared): FunctionDecl | Arrow | undefined {
  if (!('kind' in d)) return d.reactive === undefined && !d.mutable && d.initial.kind === 'arrow' ? d.initial : undefined
  if (d.kind === 'function') return d

  return d.kind === 'value' && d.expr.kind === 'arrow' ? d.expr : undefined
}

function parameterTypes(d: Declared): readonly (TypeIR | undefined)[] {
  const fn = functionOf(d)
  const stated = 'kind' in d || d.type.kind !== 'function' ? [] : d.type.params

  return fn?.kind === 'arrow' ? fn.params.map((_, i) => fn.paramTypes?.[i] ?? stated[i]?.type) : (fn?.params.map((p) => p.type) ?? [])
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
  /** The constants of the file: an arrow that returns nothing is one of them. */
  readonly moduleDecls: ModuleDeclIR[]
  readonly components: readonly ComponentIR[]
  /** Every other part of the file that may name a function. */
  readonly module: readonly unknown[]
  /** The functions and constants that other files of the app export and this one imports. */
  readonly imported: readonly (FunctionDecl | ModuleDeclIR)[]
  /** The warnings raised so far. */
  readonly warnings: string[]
  /** Whether a type is one of a package that has no native form (`FlowNode`). */
  readonly isForeign: (type: TypeIR) => boolean
  /** Where a node stands in the source: `Board.tsx:7:3`. */
  readonly placeOf: PlaceOf
}

export function namedCallbacks({ helperFns, moduleDecls, components, module, imported, warnings, isForeign, placeOf }: CallbackSources): NamedCallbacks {
  const replaced = new Map<Declared, Written>()

  const refuse = (at: object, name: string, why: string): never => {
    throw new Error(`[Pyreon] ${placeOf(at)}: The function \`${name}\` is called by a runtime of iOS and Android with a value of its own type, and ${why}. Write the arrow inline: \`(value) => …\`.`)
  }

  /** What `e` names. `undefined` for a parameter, a loop variable or a prop: whoever gives the value knows what it is. */
  const namedBy = (e: IdentifierIR, component: ComponentIR): Named | undefined => {
    const binding = bindingOf(e)
    if (binding?.kind !== 'app' && binding?.kind !== 'local') return undefined
    const scope = scopeAt(component, e) ?? topScope(component)
    const isDeclared = (d: Declared): boolean => 'name' in d && d.name === e.name
    // A function of the component reads the same names as the place, but for those that something around the place binds.
    if (binding.kind === 'local') {
      const fn = scope(e.name).own === true ? component.decls.find(isDeclared) : undefined

      return fn && { fn, list: component.decls, binding, isHere: true, isHidden: (name) => scope(name).kind === 'local' && scope(name).own !== true }
    }
    const isHere = binding.from === undefined
    const list: Declared[] = isHere && moduleDecls.some(isDeclared) ? moduleDecls : helperFns
    const fn = (isHere ? list : imported).find(isDeclared)

    return fn && { fn, list, binding, isHere, isHidden: (name) => scope(name).kind === 'local' || component.props.some((prop) => prop.name === name) }
  }

  const arrowOf = (e: ExprIR, component: ComponentIR): ExprIR => {
    if (e.kind === 'paren') return arrowOf(e.inner, component)
    const named = e.kind === 'identifier' ? namedBy(e, component) : undefined
    if (e.kind !== 'identifier' || named === undefined) return e
    const { fn, list, binding, isHere, isHidden } = named
    const written = functionOf(fn)
    if (written === undefined) return e
    if (written.params.length === 0 && !('kind' in fn && fn.kind === 'value')) return { kind: 'arrow', params: [], body: { kind: 'call', callee: e, args: [] } }
    if (!isHere) refuse(e, e.name, 'it is declared in another file, where its parameter has another type')
    if (written.kind === 'function' && written.params.some((p) => p.defaultValue !== undefined)) refuse(e, e.name, 'one of its parameters has a default value')
    const hidden = hiddenName(written, isHidden)
    if (hidden !== undefined) refuse(e, e.name, `it reads \`${hidden}\`, which is something else in this place`)
    replaced.set(fn, { list, binding })

    return written.kind === 'arrow' ? cloneIr(written) : asArrow(written)
  }

  const settle = (): void => {
    for (const [fn, { list, binding }] of replaced) {
      const name = (fn as { name: string }).name
      const isTyped = parameterTypes(fn).every((t) => t !== undefined && t.kind !== 'unknown')
      const isOfRuntime = foreignIn(parameterTypes(fn), isForeign) !== undefined || (list === helperFns && warnings.some((w) => w.startsWith(parameterWarning(name))))
      // A constant of the file is a closure without types: only where the name is used does anything need it.
      if (isTyped && !isOfRuntime && list !== moduleDecls) continue
      const others = [...components.flatMap((c) => [c.returnExpr, ...c.decls]), ...helperFns, ...moduleDecls, ...module].filter((part) => part !== fn)
      const other = others.map((part) => namedIn(part, binding)).find((found) => found !== undefined)
      if (other !== undefined && isOfRuntime) refuse(other, name, 'it is used here too, where its parameter has no native type')
      if (other !== undefined) continue
      if (list.includes(fn)) list.splice(list.indexOf(fn), 1)
      for (let i = warnings.length - 1; i >= 0; i--) if (warnings[i]!.startsWith(parameterWarning(name))) warnings.splice(i, 1)
    }
  }

  return { arrowOf, settle }
}
