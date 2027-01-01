// What a route guard evaluates. A guard is only as good as what it calls: a function, a `computed` or a store method
// that lowered in part (a statement left out with a warning) decides wrongly, and the app still builds. So a guard is
// followed through every declaration it reaches, and what did not lower in one of them is a compile error.
//
// Three passes share this file. The parser records what it could only warn about, on the node it was reading
// (`recordUnlowered`), and follows each guard (`followGuard`). The emitters meet constructs the parser accepted and only
// they refuse, so a followed node carries a mark they check (`guardedName`). And the names a guard reads from other files
// go to `compiler.ts`, which compiles those files with the same rule (`GuardRead`).

import { authorsNames } from './own-names'
import { irSideTable } from './source-location'
import type { ExtModuleItem } from './types'

/** What the parser warned about while it read a node. Read during the same parse, so it needs no side-table copy. */
const _unlowered = new WeakMap<object, readonly string[]>()

/** The nodes a guard evaluates, by the name the author knows them under. */
const _guarded = irSideTable(new WeakMap<object, string>())

/** Remember that part of `node` did not lower. */
export function recordUnlowered(node: object, warnings: readonly string[]): void {
  if (warnings.length > 0) _unlowered.set(node, warnings)
}

/** What was said about the parts of `node` that did not lower. */
export const unloweredIn = (node: object): readonly string[] => _unlowered.get(node) ?? []

/** The declaration a guard reaches `node` through; undefined when no guard evaluates it. */
export function guardedName(node: object): string | undefined {
  return _guarded.get(node)
}

/** The declarations a guard can name: those of its component, those of its file, and the plugins' module items. */
export interface GuardScope {
  /** What only the component's own code can name. Code at file level that spells one of these means the file's. */
  readonly local: ReadonlyMap<string, object>
  readonly decls: ReadonlyMap<string, object>
  readonly items: ReadonlyMap<string, ExtModuleItem>
}

/** A name a guard reads from another file, and every word it reads beside it: which members of a store it can use. */
export interface GuardRead {
  readonly name: string
  readonly words: readonly string[]
}

/** A `GuardRead` as the parser found it: `from` is the module the name is imported from. */
export interface GuardImport extends GuardRead {
  readonly from: string
}

/** What the guards of one file read: the names other files declare, and every word the guards and what they run spell. */
export interface GuardReads {
  readonly imports: readonly GuardImport[]
  readonly words: ReadonlySet<string>
}

export interface GuardReach {
  /** The first declaration that did not lower completely, with what the parser said about it. */
  readonly lost: { readonly name: string | undefined; readonly warnings: readonly string[] } | undefined
  /** Every name the guard and what it reaches spell and the component does not declare, declared in this file or not. */
  readonly names: ReadonlySet<string>
  /** `names`, and the property names and texts beside them. */
  readonly words: ReadonlySet<string>
}

/** IR fields whose string is not a reference: a node's kind, a member's own name, a literal's text. */
const NOT_A_REFERENCE: ReadonlySet<string> = new Set(['kind', 'property', 'value'])

/** A plugin's declaration: its own warnings are also advice (an option it ignores), so only its parts are judged. */
const isPluginDecl = (node: object): boolean => (node as { kind?: unknown }).kind === 'ext'

/**
 * Follow `root` through every declaration of `scope` it reaches, marking what the emitters must lower completely.
 * `alsoLost` says why a node cannot run in a guard although the parser accepted it; a plugin's declaration is exempt (a
 * query's own `queryFn` waits, and the guard reads its state). A store is entered by member: one the guard does
 * not name cannot change what it answers, so its warnings stay warnings.
 */
export function followGuard(root: unknown, scope: GuardScope, alsoLost: (node: object) => string | undefined, beside: Iterable<string> = []): GuardReach {
  const inComponent = new Set<string>()
  const names = new Set<string>()
  const words = new Set<string>(beside)
  const seen = new Set<object>()
  let lost: GuardReach['lost']
  const visit = (node: unknown, within: string | undefined, into: Set<string>, judged = true): void => {
    if (node === null || typeof node !== 'object' || seen.has(node)) return
    seen.add(node)
    const late = judged ? alsoLost(node) : undefined
    const warnings = _unlowered.get(node) ?? (late === undefined ? undefined : [late])
    if (warnings !== undefined && !isPluginDecl(node)) lost ??= { name: within, warnings }
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === 'string') {
        words.add(value)
        if (!NOT_A_REFERENCE.has(key)) into.add(value)
      } else visit(value, within, into, judged)
    }
  }
  const enter = (decl: object, name: string, into: Set<string>): void => {
    if (seen.has(decl)) return
    _guarded.set(decl, name)
    for (const part of Object.values(decl)) if (part !== null && typeof part === 'object') _guarded.set(part, name)
    visit(decl, name, into, !isPluginDecl(decl))
  }
  visit(root, undefined, inComponent)
  // A member's name can be read before or after the store it belongs to, so the pass repeats until nothing is new.
  for (let known = -1; known !== seen.size; ) {
    known = seen.size
    // A Set visits what is added to it while it is walked, so one walk follows every chain of calls.
    for (const name of inComponent) {
      const decl = scope.local.get(name)
      if (decl === undefined) names.add(name)
      else enter(decl, name, inComponent)
    }
    for (const name of names) {
      const decl = scope.decls.get(name)
      if (decl !== undefined) enter(decl, name, names)
    }
    for (const word of words) {
      const item = scope.items.get(word)
      if (item === undefined) continue
      for (const member of namedParts(item.payload)) if (words.has(member.name) || words.has(authorsNames(member.name))) enter(member, member.name, names)
    }
  }

  return { lost, names, words }
}

/** The named entries of a module item's lists: a store's state, computeds and methods. */
function namedParts(payload: ExtModuleItem['payload']): (object & { name: string })[] {
  return Object.values(payload)
    .flatMap((part): unknown[] => (Array.isArray(part) ? part : []))
    .filter((part): part is object & { name: string } => typeof (part as { name?: unknown } | null)?.name === 'string')
}
