/**
 * Module-scope `signal()` / `computed()` — a file's SHARED reactive state.
 *
 * On the web a top-level `const count = signal(0)` is one value every component and helper in the file reads and
 * writes. It used to be skipped with a warning, and every read of it then failed the native build. It now lowers to
 * one observable singleton per file — Swift an `@Observable final class PyreonModuleState… { static let shared }`,
 * Kotlin an `object PyreonModuleState… { var count by mutableStateOf(…) }` — the same shape `defineStore` state takes,
 * so SwiftUI / Compose re-render whatever reads it. Every read and write of the name, in a component, a handler, a
 * helper or the state's own computeds, goes through that singleton (unless a local of the same name shadows it).
 *
 * The singleton's name carries the file's suffix (the one synthesized structs use), so two files of one app target
 * never declare the same type.
 */
import type { MemberEmitScope } from './emit-context'
import { synthStructSuffix } from './expr-utils'
import { nativeNames } from './own-names'
import type { ComponentIR, DeclIR, ModuleDeclIR, TypeIR } from './types'

/** Whether a module declaration is reactive module state rather than a plain binding. */
export function isModuleState(md: ModuleDeclIR): boolean {
  return md.reactive !== undefined
}

/** A signal or computed. */
export type StateDecl = Extract<DeclIR, { kind: 'signal' | 'computed' }>

/** The plain bindings of the module by name. */
export function moduleConstsByName(mds: readonly ModuleDeclIR[]): ReadonlyMap<string, ModuleDeclIR> {
  return new Map(mds.filter((md) => !isModuleState(md)).map((md) => [md.name, md]))
}

/** The module state as the component-shaped declarations inference already understands. */
export function moduleStateDecls(mds: readonly ModuleDeclIR[]): StateDecl[] {
  const out: StateDecl[] = []
  for (const md of mds) {
    if (md.reactive?.kind === 'signal') out.push({ kind: 'signal', name: md.name, type: md.type, initial: md.initial })
    else if (md.reactive?.kind === 'computed') out.push({ kind: 'computed', name: md.name, expr: md.initial, ...(md.type.kind === 'unknown' ? {} : { type: md.type }) })
  }
  return out
}

/** The type name of a file's singleton: the one being emitted, or the one whose synthesized names end in `suffix`. */
export function moduleStateClassName(suffix: string = synthStructSuffix()): string {
  return `PyreonModuleState${suffix}`
}

/** What a call by its name reaches inside a store or a model: a store's own functions, and the file's it has no name for. */
export function callableNames(scope: MemberEmitScope, ofFile: ReadonlySet<string>): Set<string> {
  const own = namesDeclared(scope)

  return new Set([...[...ofFile].filter((name) => !own.has(name)), ...functionNames(scope.declarations).filter((name) => own.has(name))])
}

/**
 * The names a store declares, with the ones that have no native form: none of them is the file's. A model declares none:
 * its code reads the members through `self`, so a bare name is the file's.
 */
export function namesDeclared({ declarations, leftOut, receiver }: MemberEmitScope): Set<string> {
  return receiver === undefined ? new Set([...declaredNames(declarations), ...(leftOut ?? [])]) : new Set()
}

/**
 * The members of a model by the names native code gives them, with their types. In the class of the model a bare name is
 * the member's, so what the file declares under one is reached through its alias.
 */
export function membersBehindReceiver({ declarations, receiver }: MemberEmitScope): ReadonlyMap<string, TypeIR> {
  if (receiver === undefined) return new Map()

  return new Map(
    declarations.flatMap((d): [string, TypeIR][] => {
      if (d.kind === 'function') return [[nativeNames(d.name), { kind: 'function', params: d.params.map(({ type }) => ({ type })), returnType: d.returnType ?? { kind: 'unknown' } }]]
      if (d.kind === 'signal') return [[nativeNames(d.name), d.type]]

      return d.kind === 'computed' ? [[nativeNames(d.name), { kind: 'unknown' }]] : []
    }),
  )
}

export function functionNames(decls: readonly DeclIR[]): string[] {
  return decls.flatMap((d) => (d.kind === 'function' ? [d.name] : []))
}

/** The names a component binds itself, which shadow module state of the same name. A prop it reads as `props.x` binds none. */
export function shadowingNames(c: ComponentIR): Set<string> {
  const props = c.propsParamName === undefined ? c.props.map((p) => p.name) : []

  return new Set([...declaredNames(c.decls), ...props])
}

function declaredNames(decls: readonly DeclIR[]): string[] {
  return decls.flatMap((d) => {
    const name = (d as { name?: unknown }).name

    return typeof name === 'string' ? [name] : []
  })
}
