/**
 * A scope ORACLE for the Plain Mode pre-pass: the TypeScript checker decides,
 * for every occurrence of a name, whether it refers to the plain-state binding.
 * The pre-pass must rewrite exactly those occurrences (`count` → `count()`),
 * and leave every other one — a shadowing function, parameter, class, enum,
 * namespace, merged namespace member — as written.
 *
 * Occurrences are compared in source order: the pre-pass neither reorders nor
 * duplicates an identifier in the shapes this oracle is given (a caller
 * checks the occurrence counts agree and skips a case where they do not).
 */
import ts from 'typescript'

/** Duplicate / redeclaration errors: the binding is ambiguous, so no oracle. */
const AMBIGUOUS = new Set([2300, 2395, 2440, 2451, 2567, 2813, 2814, 2433, 2434])

export interface OracleResult {
  /** Per occurrence of `name` in source order: does it read the plain state? */
  reads: boolean[]
  /** The case is not a clean program (syntax error or ambiguous binding). */
  invalid: string | null
}

const OPTIONS: ts.CompilerOptions = {
  noLib: true,
  noEmit: true,
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  jsx: ts.JsxEmit.Preserve,
  experimentalDecorators: false,
  types: [],
}

function occurrences(sf: ts.SourceFile, name: string, from = 0): ts.Identifier[] {
  const out: ts.Identifier[] = []
  const visit = (n: ts.Node): void => {
    if (ts.isIdentifier(n) && n.text === name && n.getStart(sf) >= from) out.push(n)
    ts.forEachChild(n, visit)
  }
  visit(sf)

  return out
}

/** Is `id` the name being declared (not a reference)? */
function isDeclarationName(id: ts.Identifier): boolean {
  const p = id.parent as ts.Node & { name?: ts.Node }
  return p.name === id && !ts.isPropertyAccessExpression(p) && !ts.isQualifiedName(p)
}

/**
 * Resolve every occurrence of `name` in `code` (a `.tsx` module whose first
 * declaration of `name` is the plain binding), from offset `from` on.
 */
export function resolveReads(code: string, name: string, from = 0): OracleResult {
  const fileName = '/case.tsx'
  const host = ts.createCompilerHost(OPTIONS)
  const sf = ts.createSourceFile(fileName, code, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TSX)
  host.getSourceFile = (f) => (f === fileName ? sf : undefined)
  host.fileExists = (f) => f === fileName
  host.readFile = (f) => (f === fileName ? code : undefined)
  const program = ts.createProgram([fileName], OPTIONS, host)
  const syntax = program.getSyntacticDiagnostics(sf)
  if (syntax.length > 0) return { reads: [], invalid: `syntax: ${ts.flattenDiagnosticMessageText(syntax[0]!.messageText, ' ')}` }
  const ambiguous = program.getSemanticDiagnostics(sf).find((d) => AMBIGUOUS.has(d.code))
  if (ambiguous) return { reads: [], invalid: `ambiguous: ${ts.flattenDiagnosticMessageText(ambiguous.messageText, ' ')}` }
  const checker = program.getTypeChecker()
  const decl = occurrences(sf, name).find((id) => ts.isVariableDeclaration(id.parent) && id.parent.name === id)
  if (!decl) throw new Error(`[oracle] no \`let ${name} = state(…)\` declaration`)
  const state = checker.getSymbolAtLocation(decl)

  return {
    reads: occurrences(sf, name, from).map((id) => !isDeclarationName(id) && checker.getSymbolAtLocation(id) === state),
    invalid: null,
  }
}

/** Per occurrence of `name` in compiled `code` (from offset `from`): was it rewritten to a call (`name()`)? */
export function rewrittenReads(code: string, name: string, from = 0): boolean[] {
  const sf = ts.createSourceFile('/out.tsx', code, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TSX)

  return occurrences(sf, name, from).map(
    (id) => ts.isCallExpression(id.parent) && id.parent.expression === id && id.parent.arguments.length === 0,
  )
}
