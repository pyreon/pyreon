import { loadTs } from '../typescript'
import { parse } from './bindings'
import { placeAt, takenFrom } from './taken-from'
import type { Codemod } from './types'

type TS = typeof import('typescript')
type Node = import('typescript').Node
type Sym = import('typescript').Symbol
type Edit = { start: number; end: number; text: string }

/** The entries `setLocale` was exported from. `@pyreon/ambient`'s own `setLocale(tag)` is a different function. */
const ZERO_ENTRIES = new Set(['@pyreon/zero', '@pyreon/zero/i18n-routing'])

/**
 * `@pyreon/zero` 0.60 renamed `setLocale(locale, config)` to `switchLocale(locale)`:
 * the config is the one `zero({ i18n })` registered, so the second argument goes.
 *
 * It follows the BINDING, not the word: a parameter, a destructured value or a
 * local function that is also called `setLocale` keeps its name and arguments, and
 * so does `@pyreon/ambient`'s `setLocale`. Covered: named imports (aliased or
 * not), `import * as zero` with `zero.setLocale(...)`, and re-exports, which keep
 * the name they export (`export { switchLocale as setLocale }`), because other
 * files import it. A file that already has a `switchLocale` of its own keeps
 * `setLocale` as the local name.
 *
 * Listed by hand: `const { setLocale } = zero`, `zero['setLocale']` and
 * `import('@pyreon/zero')`. And review the result: `switchLocale` rejects with a
 * `[Pyreon]` error for a tag that is not a configured locale (`setLocale` wrote it
 * into the cookie and the URL), and does nothing on the server.
 */
export const zeroSwitchLocale: Codemod = {
  id: 'zero-switch-locale',
  package: '@pyreon/zero',
  introducedIn: '0.60.0',
  description:
    "Rename zero's `setLocale(locale, config)` to `switchLocale(locale)`; the config is the one `zero({ i18n })` registered.",
  matches: (p) => /\.[mc]?[jt]sx?$/.test(p),
  transform(source, relPath) {
    if (!source.includes('@pyreon/zero') || !/\bsetLocale\b/.test(source)) return null
    const ts: TS = loadTs('zero-switch-locale')
    const { sf, checker } = bindOneFile(ts, source, relPath)

    const edits: Edit[] = []
    const rename = (node: Node, text = 'switchLocale') =>
      edits.push({ start: node.getStart(sf), end: node.getEnd(), text })
    // The new name is taken in this file: alias the import, keep the references.
    const taken = /\bswitchLocale\b/.test(source)

    // `functions`: symbols bound to zero's setLocale, `renamed` the ones whose references change too.
    const functions = new Set<Sym>()
    const renamed = new Set<Sym>()
    const namespaces = new Set<Sym>()
    for (const st of sf.statements) {
      for (const el of exportedFromZero(ts, st)) {
        if (el.propertyName === undefined) rename(el.name, 'switchLocale as setLocale')
        else rename(el.propertyName)
      }
      if (!ts.isImportDeclaration(st) || !isZero(ts, st.moduleSpecifier)) continue
      const bindings = st.importClause?.namedBindings
      if (bindings === undefined) continue
      if (ts.isNamespaceImport(bindings)) {
        const symbol = checker.getSymbolAtLocation(bindings.name)
        if (symbol) namespaces.add(symbol)
        continue
      }
      for (const el of bindings.elements) {
        if ((el.propertyName ?? el.name).text !== 'setLocale') continue
        const symbol = checker.getSymbolAtLocation(el.name)
        if (symbol === undefined) continue
        functions.add(symbol)
        if (el.propertyName !== undefined) rename(el.propertyName)
        else if (taken) rename(el.name, 'switchLocale as setLocale')
        else {
          rename(el.name)
          renamed.add(symbol)
        }
      }
    }

    const isNamespaceMember = (node: Node): node is import('typescript').PropertyAccessExpression =>
      ts.isPropertyAccessExpression(node) && node.name.text === 'setLocale' && has(namespaces, checker.getSymbolAtLocation(node.expression))

    const visit = (node: Node): void => {
      if (ts.isImportDeclaration(node)) return
      if (ts.isExportSpecifier(node)) {
        // `export { setLocale } from '…'` was handled above; here only an export of the local binding.
        const local = node.propertyName ?? node.name
        if (node.parent.parent.moduleSpecifier === undefined && has(renamed, checker.getExportSpecifierLocalTargetSymbol(node))) {
          rename(local, node.propertyName === undefined ? 'switchLocale as setLocale' : 'switchLocale')
        }

        return
      }
      if (ts.isCallExpression(node)) {
        const callee = node.expression
        const ours = isNamespaceMember(callee) || (ts.isIdentifier(callee) && has(functions, checker.getSymbolAtLocation(callee)))
        const [first, second] = node.arguments
        if (ours && first !== undefined && second !== undefined && !ts.isSpreadElement(first)) {
          edits.push({ start: first.getEnd(), end: node.arguments[node.arguments.length - 1]!.getEnd(), text: '' })
        }
      }
      if (isNamespaceMember(node)) rename(node.name)
      if (ts.isShorthandPropertyAssignment(node)) {
        // `{ setLocale }` keeps its key.
        if (has(renamed, checker.getShorthandAssignmentValueSymbol(node))) rename(node.name, 'setLocale: switchLocale')
      } else if (ts.isIdentifier(node) && has(renamed, checker.getSymbolAtLocation(node))) {
        rename(node)
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
    if (edits.length === 0) return null

    let out = source
    for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end)

    return out
  },
  byHand(source, relPath) {
    if (!source.includes('@pyreon/zero') || !/\bsetLocale\b/.test(source)) return []
    const ctx = parse('zero-switch-locale', source, relPath)
    const isDone = (node: Node): boolean => ctx.ts.isPropertyAccessExpression(node) && ctx.ts.isIdentifier(node.expression)

    return takenFrom(ctx, ZERO_ENTRIES, new Set(['setLocale']))
      .filter(({ node, by }) => by !== 'name' && !isDone(node))
      .map(({ node }) => placeAt(ctx, node, "zero's `setLocale(locale, config)` is `switchLocale(locale)` now: take that one, and call it without the config"))
  },
}

const has = (set: Set<Sym>, symbol: Sym | undefined): boolean => symbol !== undefined && set.has(symbol)

function isZero(ts: TS, specifier: Node | undefined): boolean {
  return specifier !== undefined && ts.isStringLiteral(specifier) && ZERO_ENTRIES.has(specifier.text)
}

/** The names in `export { setLocale } from '@pyreon/zero'`. */
function exportedFromZero(ts: TS, st: Node): import('typescript').ExportSpecifier[] {
  if (!ts.isExportDeclaration(st) || !isZero(ts, st.moduleSpecifier) || !st.exportClause || !ts.isNamedExports(st.exportClause)) return []

  return st.exportClause.elements.filter((el) => (el.propertyName ?? el.name).text === 'setLocale')
}

/** The file with its names resolved: a program of this one file, which reads nothing from disk. */
function bindOneFile(ts: TS, source: string, relPath: string) {
  const kind = /\.[mc]?tsx$|\.jsx$/.test(relPath) ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const name = kind === ts.ScriptKind.TSX ? 'file.tsx' : 'file.ts'
  const sf = ts.createSourceFile(name, source, ts.ScriptTarget.ESNext, true, kind)
  const program = ts.createProgram({
    rootNames: [name],
    options: { noLib: true, noResolve: true, types: [], jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
    host: {
      getSourceFile: (file) => (file === name ? sf : undefined),
      getDefaultLibFileName: () => 'lib.d.ts',
      writeFile: () => {},
      getCurrentDirectory: () => '',
      getCanonicalFileName: (file) => file,
      useCaseSensitiveFileNames: () => true,
      getNewLine: () => '\n',
      fileExists: (file) => file === name,
      readFile: () => undefined,
    },
  })

  return { sf, checker: program.getTypeChecker() }
}
