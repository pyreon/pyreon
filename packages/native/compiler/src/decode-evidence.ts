/**
 * A decode type's `Int`/`Double` evidence across files (#5162).
 *
 * A TS `number` lowers to an integer unless something proves it may be fractional; for a type a request DECODES, that
 * proof is the request's `response` schema (`s.number()` vs `s.number().int()`), read by each schema plugin's
 * `CompilerPlugin.refineStructs`. The schema, the endpoint, the decode type and the call that pairs a type with an
 * endpoint can each live in a different file, and three things must then agree:
 *
 *   - the CALLING file reads the schema from the module that declares it (`ResponseSchemaRef.home`), so its own copy of
 *     the type is typed like the declaration;
 *   - the file that DECLARES the type (it emits the struct) learns which schema it is decoded with from the compiled files
 *     that decode it, though it never sees those calls: each parse records its decodes on its result
 *     ({@link recordDecodeEvidence}), and the declaring file's own compile reads them from its importers, parsed through
 *     the build's index (once per build each), matching a type by name AND declaring module;
 *   - a decode whose schema cannot be read (a lone `transform`, which has no index, or a schema that is not a plugin's
 *     item) is NOT proven, so the integer-decode warning names it instead of an `Int` going out in silence.
 *
 * Only a compile's own parse reads its importers (`collect`): a sibling parsed for its facts never does, so no parse
 * waits on another and the result does not depend on the order the build compiles its files in.
 */
import type { ImportResolution } from './module-index'
import type { StructRefinement, StructRefinementTarget } from './module-items'
import type { ResponseSchemaRef } from './module-scan'
import type { ExtModuleItem, StructIR, TypeIR } from './types'
import { isAbsolute, resolve } from 'node:path'
import { pathKey } from './module-index'
import { typeHome, type ModuleTypes } from './inline-hooks'

/** One decode a file made: its type, the schema's declaring module and name, and the declaring module of each type it names. */
export interface DecodeEvidence {
  readonly type: TypeIR
  readonly schema: { readonly path: string; readonly name: string; readonly array: boolean }
  readonly typeHomes: Readonly<Record<string, string>>
}

/** Each parse's decode evidence, by its result. Weak: an entry lives exactly as long as that parse. */
const evidenceByResult = new WeakMap<object, readonly DecodeEvidence[]>()

export function recordDecodeEvidence(result: object, evidence: readonly DecodeEvidence[]): void {
  evidenceByResult.set(result, evidence)
}

export function decodeEvidenceOf(result: object): readonly DecodeEvidence[] {
  return evidenceByResult.get(result) ?? []
}

/** The struct names a decode type reaches at its root (`T`, `T[]`, `Record<string, T>`, `T | null`). */
function rootTypeNames(t: TypeIR, out: Set<string> = new Set()): Set<string> {
  if (t.kind === 'typeRef') out.add(t.name)
  else if (t.kind === 'array') rootTypeNames(t.element, out)
  else if (t.kind === 'map') rootTypeNames(t.value, out)
  else if (t.kind === 'union') for (const b of t.branches) rootTypeNames(b, out)

  return out
}

type Decode = { readonly type: TypeIR; readonly response: ResponseSchemaRef | undefined }

export interface RefineDecodeTypesInput {
  readonly structs: StructIR[]
  readonly items: readonly ExtModuleItem[]
  readonly decodes: readonly Decode[]
  readonly filename: string
  readonly resolution: ImportResolution | undefined
  /** Read the decodes of this build's other compiled files (a compile's own parse only, never a sibling's). */
  readonly collect: boolean
  readonly refiners: readonly { readonly refine: StructRefinement }[]
}

/**
 * Refine the file's structs from every schema its decodes, and the build's decodes of its types, name. Returns the
 * decodes whose schema was READ (the rest warn as schema-less decodes) and this file's evidence, for
 * {@link recordDecodeEvidence} once the parse result exists.
 */
export function refineDecodeTypes(input: RefineDecodeTypesInput): { proven: Set<Decode>; evidence: DecodeEvidence[] } {
  const { structs, items, decodes, resolution, refiners } = input
  const self = isAbsolute(input.filename) ? input.filename : resolve(input.filename)
  const selfKey = pathKey(self)
  const index = resolution?.index
  const read = (path: string): string | undefined => (index === undefined || resolution === undefined ? undefined : index.source(path, resolution.view))
  const modules = new Map<string, ModuleTypes | null>()
  const homeOf = new Map<string, string | undefined>()
  const typeHomeHere = (name: string): string | undefined => {
    if (!homeOf.has(name)) homeOf.set(name, index === undefined ? undefined : typeHome(self, name, read, modules))
    return homeOf.get(name)
  }
  // The items of the module a schema lives in: this file's, or a sibling's parsed through the index.
  const foreignItems = new Map<string, readonly ExtModuleItem[] | undefined>()
  const itemsAt = (path: string): readonly ExtModuleItem[] | undefined => {
    if (pathKey(path) === selfKey) return items
    if (!foreignItems.has(path)) {
      const parsed = index === undefined || resolution === undefined ? undefined : index.program(path, resolution.view, (source) => resolution.parse(source, path))
      foreignItems.set(path, parsed?.moduleItems)
    }
    return foreignItems.get(path)
  }
  // Grouped by the schema's module: each group is refined against that module's items alone, so two files' schemas of
  // one name never meet.
  const groups = new Map<string, { path: string; decodes: StructRefinementTarget['decodes'][number][] }>()
  const add = (path: string, type: TypeIR, name: string, array: boolean): void => {
    const key = pathKey(path)
    let group = groups.get(key)
    if (group === undefined) groups.set(key, (group = { path, decodes: [] }))
    group.decodes.push({ type, response: { binding: name, array } })
  }
  const proven = new Set<Decode>()
  const evidence: DecodeEvidence[] = []
  for (const d of decodes) {
    const r = d.response
    if (r === undefined) continue
    const path = r.home?.path ?? self
    const name = r.home?.name ?? r.binding
    if (itemsAt(path)?.some((item) => item.name === name) !== true) continue
    proven.add(d)
    add(path, d.type, name, r.array)
    const typeHomes: Record<string, string> = {}
    for (const t of rootTypeNames(d.type)) {
      const home = typeHomeHere(t)
      if (home !== undefined) typeHomes[t] = home
    }
    evidence.push({ type: d.type, schema: { path, name, array: r.array }, typeHomes })
  }
  // The build's decodes of a type this file has (declares, or copied in to type its own code): only from a file that
  // names it.
  const compiled = index?.compiledModules
  const own = new Set(structs.map((st) => st.name))
  if (input.collect && compiled !== undefined && resolution !== undefined && own.size > 0) {
    const mentions = new RegExp(`\\b(?:${[...own].map((n) => n.replace(/[$]/g, '\\$')).join('|')})\\b`)
    for (const file of compiled) {
      if (pathKey(file) === selfKey || !mentions.test(read(file) ?? '')) continue
      const parsed = index!.program(file, resolution.view, (source) => resolution.parse(source, file))
      if (parsed === undefined) continue
      for (const ev of decodeEvidenceOf(parsed)) {
        const names = [...rootTypeNames(ev.type)].filter((n) => own.has(n) && ev.typeHomes[n] !== undefined && typeHomeHere(n) !== undefined)
        if (!names.some((n) => pathKey(ev.typeHomes[n]!) === pathKey(typeHomeHere(n)!))) continue
        if (itemsAt(ev.schema.path)?.some((item) => item.name === ev.schema.name) !== true) continue
        add(ev.schema.path, ev.type, ev.schema.name, ev.schema.array)
      }
    }
  }

  for (const group of groups.values()) {
    const groupItems = itemsAt(group.path) ?? []
    for (const { refine } of refiners) refine({ structs, items: groupItems, decodes: group.decodes })
  }

  return { proven, evidence }
}
