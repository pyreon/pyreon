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

/** What one file's refinement reads: its own module, the index, and each schema module's items (cached). */
class FileView {
  readonly self: string
  readonly selfKey: string
  private readonly modules = new Map<string, ModuleTypes | null>()
  private readonly homes = new Map<string, string | undefined>()
  private readonly foreign = new Map<string, readonly ExtModuleItem[] | undefined>()

  constructor(
    filename: string,
    private readonly items: readonly ExtModuleItem[],
    readonly resolution: ImportResolution | undefined,
  ) {
    this.self = isAbsolute(filename) ? filename : resolve(filename)
    this.selfKey = pathKey(this.self)
  }

  read(path: string): string | undefined {
    return this.resolution?.index.source(path, this.resolution.view)
  }

  /** The module that declares the type `name` as this file sees it. */
  typeHome(name: string): string | undefined {
    if (!this.homes.has(name)) this.homes.set(name, this.resolution === undefined ? undefined : typeHome(this.self, name, (p) => this.read(p), this.modules))

    return this.homes.get(name)
  }

  parsed(path: string) {
    const r = this.resolution

    return r?.index.program(path, r.view, (source) => r.parse(source, path))
  }

  /** The items of the module a schema lives in: this file's, or a sibling's parsed through the index. */
  itemsAt(path: string): readonly ExtModuleItem[] | undefined {
    if (pathKey(path) === this.selfKey) return this.items
    if (!this.foreign.has(path)) this.foreign.set(path, this.parsed(path)?.moduleItems)

    return this.foreign.get(path)
  }

  declares(path: string, name: string): boolean {
    return this.itemsAt(path)?.some((item) => item.name === name) === true
  }
}

/** Decodes grouped by the schema's module: each group is refined against that module's items alone, so two files' schemas of one name never meet. */
type Groups = Map<string, { path: string; decodes: StructRefinementTarget['decodes'][number][] }>

function addTo(groups: Groups, path: string, type: TypeIR, name: string, array: boolean): void {
  const key = pathKey(path)
  let group = groups.get(key)
  if (group === undefined) groups.set(key, (group = { path, decodes: [] }))
  group.decodes.push({ type, response: { binding: name, array } })
}

/** This file's own decodes whose schema is read: grouped, and recorded as evidence for the files that declare their types. */
function ownDecodes(view: FileView, decodes: readonly Decode[], groups: Groups): { proven: Set<Decode>; evidence: DecodeEvidence[] } {
  const proven = new Set<Decode>()
  const evidence: DecodeEvidence[] = []
  for (const d of decodes) {
    const r = d.response
    if (r === undefined) continue
    const path = r.home?.path ?? view.self
    const name = r.home?.name ?? r.binding
    if (!view.declares(path, name)) continue
    proven.add(d)
    addTo(groups, path, d.type, name, r.array)
    const typeHomes: Record<string, string> = {}
    for (const t of rootTypeNames(d.type)) {
      const home = view.typeHome(t)
      if (home !== undefined) typeHomes[t] = home
    }
    evidence.push({ type: d.type, schema: { path, name, array: r.array }, typeHomes })
  }

  return { proven, evidence }
}

/** Whether `ev` decodes a type this file has: same name AND same declaring module. */
function decodesOwnType(view: FileView, ev: DecodeEvidence, own: ReadonlySet<string>): boolean {
  return [...rootTypeNames(ev.type)].some((n) => {
    const there = ev.typeHomes[n]
    const here = own.has(n) ? view.typeHome(n) : undefined

    return there !== undefined && here !== undefined && pathKey(there) === pathKey(here)
  })
}

/** The build's decodes of a type this file has (declares, or copied in to type its own code): only from a file that names it. */
function buildDecodes(view: FileView, structs: readonly StructIR[], groups: Groups): void {
  const compiled = view.resolution?.index.compiledModules
  const own = new Set(structs.map((st) => st.name))
  if (compiled === undefined || own.size === 0) return
  const mentions = new RegExp(`\\b(?:${[...own].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`)
  for (const file of compiled) {
    if (pathKey(file) === view.selfKey || !mentions.test(view.read(file) ?? '')) continue
    const parsed = view.parsed(file)
    if (parsed === undefined) continue
    for (const ev of decodeEvidenceOf(parsed)) {
      if (decodesOwnType(view, ev, own) && view.declares(ev.schema.path, ev.schema.name)) addTo(groups, ev.schema.path, ev.type, ev.schema.name, ev.schema.array)
    }
  }
}

/**
 * Refine the file's structs from every schema its decodes, and the build's decodes of its types, name. Returns the
 * decodes whose schema was READ (the rest warn as schema-less decodes) and this file's evidence, for
 * {@link recordDecodeEvidence} once the parse result exists.
 */
export function refineDecodeTypes(input: RefineDecodeTypesInput): { proven: Set<Decode>; evidence: DecodeEvidence[] } {
  const view = new FileView(input.filename, input.items, input.resolution)
  const groups: Groups = new Map()
  const own = ownDecodes(view, input.decodes, groups)
  if (input.collect) buildDecodes(view, input.structs, groups)
  for (const group of groups.values()) {
    const items = view.itemsAt(group.path) ?? []
    for (const { refine } of input.refiners) refine({ structs: input.structs, items, decodes: group.decodes })
  }

  return own
}
