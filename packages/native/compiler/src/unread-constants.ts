// A constant that only the build reads. The messages of `createI18n`, the data of a `.json` file, the parts of an object
// that a top-level pattern takes: each is a constant of the file, and often no component reads it, because the build put its
// value where it is needed. Then nothing native needs it, and it is left out, with what was said about it.
import type { ImportBinding } from './module-index'
import { freeReadsOf } from './parse'
import { unloweredIn } from './guard-reach'
import { escapeHatchesNotEmitted, ownNames, readsThrough, without } from './refusals'
import type { ParseResult } from './types'

/**
 * Leave out of `module` what the build for `target` made (`made`) or read itself (`ParseResult.staticReads`) and nothing
 * it emits reads. An import that was only read by the build needs no native declaration, so the warning about it goes.
 */
export function leaveOutUnread(module: ParseResult, made: ReadonlySet<string>, target: string, imports: ReadonlyMap<string, ImportBinding>): void {
  const readByBuild = module.staticReads ?? new Set()
  if (made.size === 0 && readByBuild.size === 0) return
  const exported = new Set(module.crossFile?.exported ?? [])
  const mayGo = new Map(
    module.moduleDecls.flatMap((d) => ((made.has(d.name) || (readByBuild.has(d.name) && d.initial.kind === 'object')) && !exported.has(d.name) ? [[d.name, d] as const] : [])),
  )
  const fromImports = [...readByBuild].filter((name) => imports.has(name))
  const candidates = new Set([...mayGo.keys(), ...fromImports])
  const skip = escapeHatchesNotEmitted(target)
  const stays = [module.moduleItems, module.helperFns, module.moduleDecls.filter((d) => !mayGo.has(d.name))]
  const read = [
    ...module.components.flatMap((c) => [...freeReadsOf(c, without(candidates, ownNames(c, module)), skip)]),
    ...stays.flatMap((nodes) => [...freeReadsOf(nodes, candidates, skip)]),
  ]
  const reached = readsThrough(read, mayGo, candidates, skip)
  const gone = [...mayGo].flatMap(([name, decl]) => (reached.has(name) ? [] : [decl]))
  const said = [...gone.flatMap(unloweredIn), ...fromImports.flatMap((name) => (reached.has(name) ? [] : [imports.get(name)!.unreachable]))]
  for (const warning of said) {
    const at = warning === undefined ? -1 : module.warnings.indexOf(warning)
    if (at >= 0) module.warnings.splice(at, 1)
  }
  module.moduleDecls = module.moduleDecls.filter((d) => !gone.includes(d))
}
