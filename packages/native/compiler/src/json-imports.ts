// `import en from './locales/en.json'`: the data is known when the app is built, so the import is read as the constant it
// is, `const en = { … }`, by every step after this one. What the app shows from it is native code like any other
// constant; what only the build reads (the messages of `createI18n`) leaves nothing behind (`unread-constants.ts`).
import { isAbsolute, resolve } from 'node:path'
import { AS_WRITTEN, type ModuleIndex, type SourceView } from './module-index'
import { parseModule } from './module-language'
import { applyEdits, type Edit } from './source-trace'

// oxlint-disable-next-line typescript/no-explicit-any -- a parser node
type Node = any

/** A rewritten source, and the names it declares that native code needs only where it reads them. */
export interface Declared {
  readonly source: string
  readonly made: ReadonlySet<string>
}

/** `source` with each import of a `.json` file of the app written as the constant it brings. */
export function writeJsonImports(source: string, filename: string | undefined, index: ModuleIndex | undefined): Declared {
  const made = new Set<string>()
  if (filename === undefined || index === undefined || !/\.json['"]/.test(source)) return { source, made }
  const from = isAbsolute(filename) ? filename : resolve(filename)
  const edits: Edit[] = []
  for (const stmt of parseModule(filename, source).program.body as Node[]) {
    const isImport = stmt.type === 'ImportDeclaration' && stmt.importKind !== 'type'
    if (!isImport && !(stmt.type === 'ExportNamedDeclaration' && stmt.source)) continue
    const file = index.resolveJson(from, stmt.source.value as string)
    if (file === undefined) continue
    const data = read(file)
    const text = isImport ? constants(stmt, data, made) : exports(stmt, data)
    edits.push({ start: stmt.start, end: stmt.end, text })
  }

  return { source: edits.length === 0 ? source : applyEdits(source, edits), made }
}

/** The files of the app as written, with the data they import: what a step reads that looks for a value in another file. */
export const withJsonImports = (index: ModuleIndex): SourceView => ({
  ...AS_WRITTEN,
  key: 'with-json',
  rewrite: (source, path) => writeJsonImports(source, path, index).source,
})

function read(file: { readonly path: string; readonly source: string }): unknown {
  try {
    return JSON.parse(file.source.replace(/^\uFEFF/, ''))
  } catch (cause) {
    throw new Error(`[Pyreon] ${file.path} is imported, and it is no valid JSON: ${cause instanceof Error ? cause.message : String(cause)}`, { cause })
  }
}

/** What the name `imported` of the file is: the whole of it as `default` and `*`, or one of its keys. */
function valueOf(imported: string, data: unknown): string {
  if (imported === 'default' || imported === '*') return JSON.stringify(data)
  const value: unknown = data !== null && typeof data === 'object' ? (data as Record<string, unknown>)[imported] : undefined

  return JSON.stringify(value) ?? 'undefined'
}

const nameOf = (node: Node): string => (node.name ?? node.value) as string

function constants(stmt: Node, data: unknown, made: Set<string>): string {
  return (stmt.specifiers as Node[])
    .filter((sp) => sp.importKind !== 'type')
    .map((sp) => {
      made.add(sp.local.name)
      const imported = sp.type === 'ImportNamespaceSpecifier' ? '*' : sp.type === 'ImportDefaultSpecifier' ? 'default' : nameOf(sp.imported)

      return `const ${sp.local.name} = ${valueOf(imported, data)};`
    })
    .join(' ')
}

/** `export { default as en } from './en.json'` */
function exports(stmt: Node, data: unknown): string {
  return (stmt.specifiers as Node[])
    .map((sp) => {
      const [value, name] = [valueOf(nameOf(sp.local), data), nameOf(sp.exported)]

      return name === 'default' ? `export default ${value};` : `export const ${name} = ${value};`
    })
    .join(' ')
}
