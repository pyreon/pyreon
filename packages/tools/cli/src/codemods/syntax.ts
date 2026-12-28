type TS = typeof import('typescript')

interface SyntaxError {
  /** From 1. */
  line: number
  message: string
}

/** The syntax errors TypeScript finds in the file, in order. Types are not checked. */
export const syntaxErrors = (ts: TS, path: string, source: string): SyntaxError[] => {
  const { diagnostics } = ts.transpileModule(source.replace(/^\uFEFF/, ''), {
    // JSX is allowed in every JavaScript file. `transpileModule` throws for a declaration file, which has no output; its
    // syntax is that of any other file.
    fileName: path.replace(/\.[mc]?jsx?$/, '.tsx').replace(/\.d(\.(?:[^./]+\.)?[mc]?ts)$/, '$1'),
    reportDiagnostics: true,
    compilerOptions: { jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
  })

  return (diagnostics ?? [])
    .filter((d) => d.category === ts.DiagnosticCategory.Error)
    .map((d) => ({ line: source.slice(0, d.start ?? 0).split('\n').length, message: ts.flattenDiagnosticMessageText(d.messageText, ' ') }))
    .sort((a, b) => a.line - b.line)
}
