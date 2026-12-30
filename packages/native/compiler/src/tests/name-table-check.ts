/** Every name of a source text: what `name-table.ts` says it means beside what TypeScript's own checker says. */
import { parseSync } from 'oxc-parser'
import ts from 'typescript'
import { type Declaration, nameTable } from '../name-table'

export interface Comparison {
  /** How many names the table answered. */
  readonly names: number
  /** `line name: what differs`. */
  readonly differences: readonly string[]
}

const OPTIONS: ts.CompilerOptions = { noLib: true, noResolve: true, jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext }

/** One file checked alone: a name of another module is declared by its import. */
function checked(name: string, text: string): { file: ts.SourceFile; checker: ts.TypeChecker } {
  const file = ts.createSourceFile(name, text, ts.ScriptTarget.ESNext, true, name.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const program = ts.createProgram({
    rootNames: [name],
    options: OPTIONS,
    host: {
      getSourceFile: (wanted) => (wanted === name ? file : undefined),
      getDefaultLibFileName: () => 'lib.d.ts',
      writeFile() {},
      getCurrentDirectory: () => '/',
      getCanonicalFileName: (path) => path,
      useCaseSensitiveFileNames: () => true,
      getNewLine: () => '\n',
      fileExists: (path) => path === name,
      readFile: () => undefined,
    },
  })

  return { file, checker: program.getTypeChecker() }
}

function symbolOf(id: ts.Identifier, checker: ts.TypeChecker): ts.Symbol | undefined {
  if (ts.isShorthandPropertyAssignment(id.parent) && id.parent.name === id) return checker.getShorthandAssignmentValueSymbol(id.parent)

  return ts.isExportSpecifier(id.parent) ? checker.getExportSpecifierLocalTargetSymbol(id.parent) : checker.getSymbolAtLocation(id)
}

/** Where the name of `declaration` starts. */
function nameStart(declaration: ts.Declaration, file: ts.SourceFile): number {
  const name = ts.getNameOfDeclaration(declaration) ?? (declaration as { name?: ts.Node }).name

  return (name ?? declaration).getStart(file)
}

/** A name that TypeScript reads as an expression or as a type: the table must answer it. */
function isRead(id: ts.Identifier): boolean {
  const { parent } = id
  const isExpression = (ts as unknown as { isExpressionNode(node: ts.Node): boolean }).isExpressionNode(id)
  if (!isExpression && !ts.isTypeReferenceNode(parent)) return false
  // The name of a function expression, of a member (`a.b`, `typeof a.b`), and `div` in `<div>`.
  if ((ts.isFunctionExpression(parent) || ts.isPropertyAccessExpression(parent)) && parent.name === id) return false
  if (ts.isQualifiedName(parent) && parent.right === id) return false
  if (ts.isJsxOpeningLikeElement(parent) || ts.isJsxClosingElement(parent)) return !/^[a-z]/.test(id.text)

  return !ts.isJsxAttribute(parent) && !ts.isMetaProperty(parent)
}

const said = (declaration: Declaration | null): string => (declaration === null ? 'nothing' : `${declaration.kind}@${declaration.id.start}`)

/** Compare all names of `text`; `undefined` when it is no module that both parsers read. */
export function compareNames(path: string, text: string): Comparison | undefined {
  const name = path.endsWith('x') ? 'a.tsx' : 'a.ts'
  const parsed = parseSync(name, text)
  if (parsed.errors.length > 0) return undefined
  const { file, checker } = checked(name, text)
  const ids = new Map<number, ts.Identifier>()
  const collect = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) ids.set(node.getStart(file), node)
    node.forEachChild(collect)
  }
  collect(file)
  const at = (offset: number, what: string): string => `${path}:${file.getLineAndCharacterOfPosition(offset).line + 1} ${what}`
  const differences: string[] = []
  const answered = new Set<number>()
  const { references } = nameTable(parsed.program)
  for (const { node, declaration } of references) {
    answered.add(node.start)
    const id = ids.get(node.start)
    if (id === undefined) {
      differences.push(at(node.start, `${node.name}: TypeScript has no name here`))
      continue
    }
    const declared = (symbolOf(id, checker)?.declarations ?? []).filter((d) => d.getSourceFile() === file).map((d) => nameStart(d, file))
    const isSame = declaration === null ? declared.length === 0 : declared.includes(declaration.id.start)
    if (!isSame) differences.push(at(node.start, `${node.name}: the table says ${said(declaration)}, TypeScript ${declared.length === 0 ? 'nothing' : declared.join(' / ')}`))
  }
  for (const [offset, id] of ids) if (!answered.has(offset) && isRead(id)) differences.push(at(offset, `${id.text}: not in the table`))

  return { names: references.length, differences }
}
