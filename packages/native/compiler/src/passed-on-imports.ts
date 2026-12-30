// An app often keeps its elements behind one file (`export { Button, Text } from '@pyreon/primitives'` in './ui', and
// `import { Button } from './ui'` on every page). Such a file declares nothing: the name IS the package's. The import is
// therefore read as if it named the package, before any other step reads the file, so each later rule about what a
// package's name means holds here too. The same goes for a package that passes another one's export on (`signal` of
// @pyreon/store).
import { isAbsolute, resolve } from 'node:path'
import { isCanonicalPrimitive } from './canonical-primitives'
import type { ImportedFrom, ModuleIndex, SourceView } from './module-index'
import { parseModule } from './module-language'
import { mayImportAppModule } from './module-resolve'
import { declaredExport, type PackageExport, passesPackagesOn } from './package-exports'
import { applyEdits, type Edit } from './source-trace'

// oxlint-disable-next-line typescript/no-explicit-any -- a parser node
type Node = any

/** The files as written: the names of a package are the same for every target. */
const AS_WRITTEN: SourceView = { key: 'as-written', rewrite: (source) => source, written: (name) => name, spelled: (name) => name, isRuntime: false }

/** A module without one of these passes nothing on. */
const PASSES_ON = /\bexport\s*(?:\*|\{|default\b|const\b)/

/** The elements of @pyreon/core. */
const CORE_ELEMENTS = new Set(['For', 'Show', 'Switch', 'Match', 'Suspense', 'ErrorBoundary', 'Portal', 'Dynamic', 'ColorModeProvider'])

/** The one package a passed-on name comes from; `undefined` when it is not one of ours, or several can hold it. */
function packageOf(sites: readonly ImportedFrom[]): ImportedFrom | undefined {
  const ours = sites.filter((s) => s.module.startsWith('@pyreon/') && s.name !== '*')
  if (sites.length === 1) return ours[0]

  // `export *` of several packages: an element is known by its name.
  return ours.find((s) => (s.module === '@pyreon/primitives' && isCanonicalPrimitive(s.name)) || (s.module === '@pyreon/core' && CORE_ELEMENTS.has(s.name)))
}

/** For an exported name of a module: the export of another package that it is, if it is one. */
type PassedOn = (name: string) => PackageExport | undefined

/** What the app's file at `home` passes on. */
const passedOnByFile = (home: string, index: ModuleIndex): PassedOn => (name) => {
  const found = index.resolveExport(home, name, AS_WRITTEN)
  const from = 'reason' in found ? packageOf(found.standsFor ?? []) : undefined

  return from && declaredExport(from.module, from.name)
}

/** What the package entry `module` passes on. */
const passedOnByPackage = (module: string): PassedOn => (name) => {
  const from = declaredExport(module, name)

  return from.module === module ? undefined : from
}

/** The modules that `source` imports from and that pass names of a package on. */
function passingModules(source: string, filename: string | undefined, index: ModuleIndex | undefined): Map<string, PassedOn> {
  const passing = new Map<string, PassedOn>()
  const specifiers = new Set([...source.matchAll(/\bfrom\s*['"]([^'"\n]+)['"]/g)].map(([, spec]) => spec!))
  for (const spec of specifiers) if (passesPackagesOn(spec)) passing.set(spec, passedOnByPackage(spec))
  if (filename === undefined || index === undefined) return passing
  // As in `inlineCustomHooks`: a file with only package imports that is compiled from memory reads no `tsconfig`.
  const caller = isAbsolute(filename) ? filename : resolve(filename)
  if (!mayImportAppModule(source, (spec) => index.readModule(caller) !== undefined && index.isAppImport(caller, spec))) return passing
  for (const spec of specifiers) {
    if (!index.isAppImport(filename, spec)) continue
    const file = index.resolve(filename, spec)
    if (file !== undefined && PASSES_ON.test(file.source)) passing.set(spec, passedOnByFile(file.path, index))
  }

  return passing
}

/** `source` with each import of a passed-on name written as the import of the package it comes from. */
export function importPassedOnNamesDirectly(source: string, filename: string | undefined, index: ModuleIndex | undefined): string {
  const passing = passingModules(source, filename, index)
  if (passing.size === 0) return source

  const edits: Edit[] = []
  for (const stmt of parseModule(filename ?? 'input.tsx', source).program.body as Node[]) {
    const passedOn = stmt.type === 'ImportDeclaration' && stmt.importKind !== 'type' ? passing.get(stmt.source.value) : undefined
    const text = passedOn && directImport(stmt, source, passedOn)
    if (text !== undefined) edits.push({ start: stmt.start, end: stmt.end, text, module: stmt.source.value })
  }

  return edits.length === 0 ? source : applyEdits(source, edits)
}

/** One import statement, its passed-on names taken out into imports of their packages; `undefined` when it has none. */
function directImport(stmt: Node, source: string, passedOn: PassedOn): string | undefined {
  const stay: { default?: string; named: string[] } = { named: [] }
  const direct: string[] = []
  for (const sp of stmt.specifiers as Node[]) {
    if (sp.type === 'ImportNamespaceSpecifier') return undefined
    const isDefault = sp.type === 'ImportDefaultSpecifier'
    const from = sp.importKind === 'type' ? undefined : passedOn(isDefault ? 'default' : (sp.imported.name ?? sp.imported.value))
    if (from !== undefined) direct.push(`import { ${from.name === sp.local.name ? from.name : `${from.name} as ${sp.local.name}`} } from '${from.module}'`)
    else if (isDefault) stay.default = sp.local.name
    else stay.named.push(source.slice(sp.start, sp.end))
  }
  if (direct.length === 0) return undefined
  const clause = [stay.default, stay.named.length > 0 ? `{ ${stay.named.join(', ')} }` : undefined].filter((part) => part !== undefined).join(', ')

  // The file is still imported, also when no name of it is left: it can hold statements, which run with the app.
  // It ends in a semicolon: the statement it replaces took its own along, and the next one can start on the same line.
  return `${[`import ${clause === '' ? '' : `${clause} from `}'${stmt.source.value}'`, ...direct].join('; ')};`
}
