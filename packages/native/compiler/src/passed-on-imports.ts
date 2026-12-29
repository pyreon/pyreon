// An app often keeps its elements behind one file (`export { Button, Text } from '@pyreon/primitives'` in './ui', and
// `import { Button } from './ui'` on every page). Such a file declares nothing: the name IS the package's. The import is
// therefore read as if it named the package, before any other step reads the file, so each later rule about what a
// package's name means holds here too.
import { isAbsolute, resolve } from 'node:path'
import { isCanonicalPrimitive } from './canonical-primitives'
import type { ImportedFrom, ModuleIndex, SourceView } from './module-index'
import { parseModule } from './module-language'
import { mayImportAppModule } from './module-resolve'
import { applyEdits, type Edit } from './source-trace'

// oxlint-disable-next-line typescript/no-explicit-any -- a parser node
type Node = any

/** The files as written: the names of a package are the same for every target. */
const AS_WRITTEN: SourceView = { key: 'as-written', rewrite: (source) => source, written: (name) => name }

/** A module without one of these passes nothing on. */
const PASSES_ON = /\bexport\s*(?:\*|\{|default\b)/

/** The elements of @pyreon/core. */
const CORE_ELEMENTS = new Set(['For', 'Show', 'Switch', 'Match', 'Suspense', 'ErrorBoundary', 'Portal', 'Dynamic', 'ColorModeProvider'])

/** The one package a passed-on name comes from; `undefined` when it is not one of ours, or several can hold it. */
function packageOf(sites: readonly ImportedFrom[]): ImportedFrom | undefined {
  const ours = sites.filter((s) => s.module.startsWith('@pyreon/') && s.name !== '*')
  if (sites.length === 1) return ours[0]

  // `export *` of several packages: an element is known by its name.
  return ours.find((s) => (s.module === '@pyreon/primitives' && isCanonicalPrimitive(s.name)) || (s.module === '@pyreon/core' && CORE_ELEMENTS.has(s.name)))
}

/** `source` with each import of a passed-on name written as the import of the package it comes from. */
export function importPassedOnNamesDirectly(source: string, filename: string | undefined, index: ModuleIndex | undefined): string {
  if (filename === undefined || index === undefined) return source
  // As in `inlineCustomHooks`: a file with only package imports that is compiled from memory reads no `tsconfig`.
  const caller = isAbsolute(filename) ? filename : resolve(filename)
  if (!mayImportAppModule(source, (spec) => index.readModule(caller) !== undefined && index.isAppImport(caller, spec))) return source

  const passing = new Set<string>()
  for (const [, spec] of source.matchAll(/\bfrom\s*['"]([^'"\n]+)['"]/g)) {
    if (passing.has(spec!) || !index.isAppImport(filename, spec!)) continue
    if (PASSES_ON.test(index.resolve(filename, spec!)?.source ?? '')) passing.add(spec!)
  }
  if (passing.size === 0) return source

  const edits: Edit[] = []
  for (const stmt of parseModule(filename, source).program.body as Node[]) {
    if (stmt.type !== 'ImportDeclaration' || stmt.importKind === 'type' || !passing.has(stmt.source.value)) continue
    const text = directImport(stmt, source, index, index.resolve(filename, stmt.source.value)!.path)
    if (text !== undefined) edits.push({ start: stmt.start, end: stmt.end, text, module: stmt.source.value })
  }

  return edits.length === 0 ? source : applyEdits(source, edits)
}

/** One import statement, its passed-on names taken out into imports of their packages; `undefined` when it has none. */
function directImport(stmt: Node, source: string, index: ModuleIndex, home: string): string | undefined {
  const stay: { default?: string; named: string[] } = { named: [] }
  const direct: string[] = []
  for (const sp of stmt.specifiers as Node[]) {
    if (sp.type === 'ImportNamespaceSpecifier') return undefined
    const isDefault = sp.type === 'ImportDefaultSpecifier'
    const found = sp.importKind === 'type' ? undefined : index.resolveExport(home, isDefault ? 'default' : (sp.imported.name ?? sp.imported.value), AS_WRITTEN)
    const from = found !== undefined && 'reason' in found ? packageOf(found.standsFor ?? []) : undefined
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
