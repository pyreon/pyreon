// Where a construct that cannot lower becomes a compile error: per target, and only where the emit reaches it.
//
// The parse is target-blind. Its IR still holds `<Web>` subtrees, both platforms' escape hatches and helpers nothing
// calls, and the emitters drop all three. A refusal decided on that IR made code an error that built and ran
// (`const r = rx.filter()` read only inside `<Web>`, an unused helper calling `useQuery`, `tail(…)` in a `<Web>` button).
// So the parse only RECORDS a `Refusal` (types.ts): the names whose read would be emitted as a name nothing declares.
// This pass runs once per target, just before the emit, on the IR the emitter receives. It walks what that target emits
// and raises the first refusal read there:
//
// - every component and module declaration, minus the escape hatches the target renders as nothing (Swift renders only
//   `<NativeIOS>`, Kotlin only `<NativeAndroid>`, neither renders `<Web>`; `ESCAPE_HATCHES_NOT_EMITTED` must match
//   `emitSwiftEscapeHatch` / `emitKotlinEscapeHatch`);
// - the helpers and module declarations reached from there, transitively.
//
// An import does not make a declaration reached: the file that imports it may read it only inside `<Web>`, or never. The
// declaring file leaves the refused helper out, and the IMPORTING file records the refusal under its own import
// (`importedRefusals`), so it is raised there, for the target whose emit of that file reads it.
//
// So iOS and Android can disagree: a read inside `<NativeAndroid>` refuses the Kotlin compile and not the Swift one.
// A helper that carries a refusal and is not reached is left out of this target's emit with a warning: emitted, it
// would hold the unlowered call.

import { componentScope } from './component-reads'
import { compileError, freeReadsOf } from './parse'
import type { ImportBinding } from './module-index'
import type { ComponentIR, ParseResult, Refusal } from './types'

/** The escape-hatch tags each target's emitter renders as nothing. Any other target renders only `<Web>` as nothing. */
const ESCAPE_HATCHES_NOT_EMITTED: Readonly<Record<string, ReadonlySet<string>>> = {
  swift: new Set(['Web', 'NativeAndroid']),
  kotlin: new Set(['Web', 'NativeIOS']),
}

const PLATFORM: Readonly<Record<string, string>> = { swift: 'iOS', kotlin: 'Android' }

/** What `target` cannot say in `module`. */
const refusalsOf = (module: ParseResult, target: string): readonly Refusal[] => (module.refusals ?? []).filter((r) => r.on === undefined || r.on === target)

/** The escape hatches `target` drops. */
export function escapeHatchesNotEmitted(target: string): ReadonlySet<string> {
  return ESCAPE_HATCHES_NOT_EMITTED[target] ?? new Set(['Web'])
}

/**
 * Raise the first refusal `module`'s emit for `target` reaches. A helper or module declaration that carries one and that
 * this target's emit never reads is left out of the emit, with a warning (so is one that reads such a declaration).
 * Mutates `module`: one target's compile owns it.
 */
export function raiseReachedRefusals(module: ParseResult, target: string): void {
  const refusals = refusalsOf(module, target)
  if (refusals.length === 0) return
  const skip = escapeHatchesNotEmitted(target)
  const declarations = new Map<string, Declaration>([...module.moduleDecls, ...module.helperFns].map((d) => [d.name, d]))
  const refused = new Set(refusals.filter((r) => r.component === undefined).flatMap((r) => r.names))
  const reached = reachedNames(module, declarations, refused, skip)
  for (const refusal of refusals) {
    if (isReached(refusal, module, reached, skip)) throw compileError(refusal.message, refusal.reasons)
  }
  const left = leftOut(declarations, reached, refused, skip)
  if (left.size === 0) return
  // What no target can say was a warning at the parse, before the target was known.
  module.warnings.push(...refusals.filter((r) => r.on !== undefined).map((r) => r.message))
  for (const [name, cause] of left) {
    module.warnings.push(`\`${name}\` is left out of the ${PLATFORM[target] ?? target} build: nothing it emits reads \`${name}\`, and it cannot lower there. ${cause}`)
  }
  module.helperFns = module.helperFns.filter((h) => !left.has(h.name))
  module.moduleDecls = module.moduleDecls.filter((d) => !left.has(d.name))
}

type Declaration = ParseResult['moduleDecls'][number] | ParseResult['helperFns'][number]

function isReached(refusal: Refusal, module: ParseResult, reached: ReadonlySet<string>, skip: ReadonlySet<string>): boolean {
  if (refusal.component === undefined) return refusal.names.some((n) => reached.has(n))
  const component = module.components.find((c) => c.name === refusal.component)

  return component !== undefined && freeReadsOf(component, new Set(refusal.names), skip).size > 0
}

/**
 * The file-scope names this target's emit reads: from a component or a module item (outside the escape hatches it
 * drops), then from each helper or module declaration so reached, transitively. A refused name (`Refusal.names`) is one
 * of them when it is read there.
 */
function reachedNames(module: ParseResult, declarations: ReadonlyMap<string, Declaration>, refused: ReadonlySet<string>, skip: ReadonlySet<string>): Set<string> {
  const candidates = new Set([...declarations.keys(), ...refused])
  const read = module.components.flatMap((c) => [...freeReadsOf(c, without(candidates, ownNames(c, module)), skip)])

  return readsThrough([...read, ...freeReadsOf(module.moduleItems, candidates, skip)], declarations, candidates, skip)
}

/** The names `component` declares itself, a declined declaration among them: a read of one is not a read of the file's. */
function ownNames(component: ComponentIR, module: ParseResult): ReadonlySet<string> {
  const owners = [...componentScope(component, () => false).owners].filter(([, owner]) => owner !== 'hidden').map(([name]) => name)

  return new Set([...owners, ...(module.refusals ?? []).filter((r) => r.component === component.name).flatMap((r) => r.names)])
}

const without = (names: ReadonlySet<string>, own: ReadonlySet<string>): ReadonlySet<string> => new Set([...names].filter((name) => !own.has(name)))

/** `from`, and every name in `candidates` read through the declarations it names, transitively. */
function readsThrough(from: Iterable<string>, declarations: ReadonlyMap<string, Declaration>, candidates: ReadonlySet<string>, skip: ReadonlySet<string>): Set<string> {
  const reached = new Set<string>()
  const frontier = [...from]
  while (frontier.length > 0) {
    const name = frontier.pop()!
    if (reached.has(name)) continue
    reached.add(name)
    const declaration = declarations.get(name)
    if (declaration !== undefined) frontier.push(...freeReadsOf(declaration, candidates, skip))
  }

  return reached
}

/** A sibling module's parse, its recorded refusals (its unreachable imports among them), and what it imports. */
export interface ModuleRefusals {
  readonly program: ParseResult
  readonly imports: ReadonlyMap<string, ImportBinding>
}

/**
 * The refusals the imports `bindings` carry into the importing file, each under the import's local name: the declaration
 * is refused in its own module, or reads a refused name there, through further imports too. The declaring file leaves
 * such a declaration out of the emit, so a read of the import names nothing there; it is raised where it is read.
 */
export function importedRefusals(bindings: ReadonlyMap<string, ImportBinding>, load: (path: string) => ModuleRefusals | undefined, target: string): Refusal[] {
  return [...bindings].flatMap(([local, binding]) => {
    const carried = carriedRefusal(binding, load, target, new Set())

    return carried === undefined ? [] : [{ names: [local], message: carried.message, reasons: [`\`${local}\` is imported from '${binding.spec}'`, ...carried.reasons] }]
  })
}

/** The refusal a read of the declaration `binding` resolves to would raise, or undefined when it can be emitted. */
function carriedRefusal({ home }: ImportBinding, load: (path: string) => ModuleRefusals | undefined, target: string, seen: Set<string>): Refusal | undefined {
  if (home === undefined) return undefined
  const key = `${home.path}\0${home.name}`
  if (seen.has(key)) return undefined
  seen.add(key)
  const module = load(home.path)
  if (module === undefined) return undefined
  const { program, imports } = module
  const refusals = refusalsOf(program, target).filter((r) => r.component === undefined)
  const declarations = new Map<string, Declaration>([...program.moduleDecls, ...program.helperFns].map((d) => [d.name, d]))
  const candidates = new Set([...declarations.keys(), ...refusals.flatMap((r) => r.names), ...imports.keys()])
  const read = readsThrough([home.name], declarations, candidates, escapeHatchesNotEmitted(target))
  const own = refusals.find((r) => r.names.some((n) => read.has(n)))
  if (own !== undefined) return own
  for (const [local, next] of imports) {
    const carried = read.has(local) ? carriedRefusal(next, load, target, seen) : undefined
    if (carried !== undefined) return carried
  }

  return undefined
}

/**
 * The unreached declarations that cannot be emitted, each with why: it is refused itself, reads a refused name, or reads
 * a declaration left out. The rest are emitted as before.
 */
function leftOut(declarations: ReadonlyMap<string, Declaration>, reached: ReadonlySet<string>, refused: ReadonlySet<string>, skip: ReadonlySet<string>): Map<string, string> {
  const out = new Map<string, string>()
  let grew = true
  while (grew) {
    grew = false
    for (const [name, declaration] of declarations) {
      if (reached.has(name) || out.has(name)) continue
      if (refused.has(name)) {
        out.set(name, 'It is refused when called (see the error a call of it gives).')
        grew = true
        continue
      }
      const read = [...freeReadsOf(declaration, new Set([...refused, ...out.keys()]), skip)][0]
      if (read === undefined) continue
      out.set(name, refused.has(read) ? 'It holds a call that cannot lower (the warnings above say why).' : `It reads \`${read}\`, which is left out too.`)
      grew = true
    }
  }

  return out
}
