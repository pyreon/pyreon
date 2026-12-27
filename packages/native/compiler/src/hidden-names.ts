// Which names of a file mean more than one thing where they are read.
//
// The emitters keep ONE type for a name (`InferenceCtx.locals`, then the signals, consts and props around it). In
//
//     const v = xs.length
//     for (const w of ys) { const v = w; sum += v ?? 0 }
//     rows.map((v) => v ?? 0)
//
// that is the type of the first `v`, so what is only right for a type that is certain, like leaving out a needless
// `?? 0`, has to know that the name is declared again.

import type { ComponentIR, DeclIR, ExprIR, ExtModuleItem, StatementIR } from './types'

type HelperIR = Extract<DeclIR, { kind: 'function' }>

/** What a file declares: see `ParseResult`. */
export interface NamedFile {
  readonly components: readonly ComponentIR[]
  readonly helperFns: readonly HelperIR[]
  readonly moduleItems: readonly ExtModuleItem[]
  /** The module's own declarations, and those it imports. */
  readonly moduleDecls: readonly unknown[]
}

/**
 * The names of `file` that are declared again where they can already be read (in a nested block, as a parameter of a
 * callback), or twice in one body: the emitters keep the type of a block's local after the block.
 */
export function hiddenNames(file: NamedFile): ReadonlySet<string> {
  const walk = new NameWalk()
  walk.within([...namesOf(file.moduleDecls), ...namesOf(file.helperFns)], () => {
    for (const helper of file.helperFns) walk.visit(helper)
    for (const c of file.components) {
      const own = [...namesOf(c.props), ...namesOf(c.decls)]
      walk.within(c.propsParamName === undefined ? own : [...own, c.propsParamName], () => walk.visit([c.decls, c.returnExpr]))
    }
    // What a plugin keeps in a module item is its own shape: the names are those of the lists in it (a store's fields).
    for (const { payload } of file.moduleItems) walk.within(Object.values(payload).flatMap(namesOf), () => walk.visit(payload))
  })

  return walk.hidden
}

const namesOf = (list: unknown): string[] =>
  Array.isArray(list) ? list.flatMap((one: { name?: unknown } | null) => (typeof one?.name === 'string' ? [one.name] : [])) : []

/** The nodes that declare a name. */
type Scoped = Extract<StatementIR, { kind: 'let' | 'declare' | 'for-of' | 'for-range' | 'try' }> | Extract<ExprIR, { kind: 'arrow' }> | HelperIR

class NameWalk {
  readonly hidden = new Set<string>()
  /** How many declarations of a name can be read here. */
  private readonly open = new Map<string, number>()
  /** The locals of this body so far, also of its closed blocks. */
  private body = new Set<string>()

  /** `run`, where `names` can be read too. */
  within(names: readonly string[], run: () => void): void {
    for (const name of names) this.declare(name)
    run()
    for (const name of names) this.open.set(name, this.open.get(name)! - 1)
  }

  visit(node: unknown): void {
    if (typeof node !== 'object' || node === null) return
    if (Array.isArray(node)) return this.list(node)
    const n = node as Scoped
    if (n.kind === 'arrow' || (n.kind === 'function' && Array.isArray(n.body))) {
      return this.nested(n.params.map((p) => (typeof p === 'string' ? p : p.name)), Object.values(n))
    }
    if (n.kind === 'for-of' || n.kind === 'for-range') return this.local(n.item, Object.values(n))
    if (n.kind === 'try' && n.catchParam !== undefined) this.local(n.catchParam, [])
    for (const part of Object.values(n)) this.visit(part)
  }

  /** A list of statements is a block: its locals end with it. */
  private list(parts: readonly unknown[]): void {
    const own: string[] = []
    for (const part of parts) {
      this.visit(part)
      const s = part as Scoped | null
      if (s?.kind !== 'let' && s?.kind !== 'declare') continue
      this.declare(s.name)
      this.body.add(s.name)
      own.push(s.name)
    }
    for (const name of own) this.open.set(name, this.open.get(name)! - 1)
  }

  private local(name: string, parts: readonly unknown[]): void {
    this.within([name], () => parts.forEach((part) => this.visit(part)))
    this.body.add(name)
  }

  /** A function: what it declares is gone after it. */
  private nested(params: readonly string[], parts: readonly unknown[]): void {
    const around = this.body
    this.body = new Set(around)
    this.within(params, () => parts.forEach((part) => this.visit(part)))
    this.body = around
  }

  private declare(name: string): void {
    const already = this.open.get(name) ?? 0
    if (already > 0 || this.body.has(name)) this.hidden.add(name)
    this.open.set(name, already + 1)
  }
}
