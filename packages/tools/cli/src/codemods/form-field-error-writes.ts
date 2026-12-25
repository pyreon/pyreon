import { loadTs } from '../typescript'
import type { Codemod } from './types'

type TS = typeof import('typescript')
type Node = import('typescript').Node
type Expression = import('typescript').Expression
type SourceFile = import('typescript').SourceFile

/**
 * 0.60 made the form the one owner of a field's error: `FieldState.error` is a
 * read-only accessor, so the two ways code wrote it directly move to the form.
 *  - `form.fields.email.error.set(msg)` → `form.setFieldError('email', msg)`
 *    (also `form.fields['address.city'].error.set(msg)`);
 *  - `bindFileField(uploader, form.fields.avatar, opts?)` (`@pyreon/upload/form`) →
 *    `bindFileField(uploader, form, 'avatar', opts?)`.
 * `setFieldError` writes the same error signal, so the rewrite is
 * behaviour-preserving. Any other write (through a variable holding the field,
 * or `useField(...).error.set`) is left for the type checker to point at.
 */
export const formFieldErrorWrites: Codemod = {
  id: 'form-field-error-writes',
  package: '@pyreon/form',
  alsoMigrates: ['@pyreon/upload'],
  introducedIn: '0.60.0',
  description:
    'Move direct field-error writes to the form: `form.fields.x.error.set(v)` → `form.setFieldError("x", v)`, `bindFileField(u, form.fields.x)` → `bindFileField(u, form, "x")`.',
  matches: (p) => /\.[mc]?[jt]sx?$/.test(p),
  transform(source, relPath) {
    const usesForm = source.includes('@pyreon/form')
    const usesUpload = source.includes('@pyreon/upload/form') && source.includes('bindFileField')
    if (!usesForm && !usesUpload) return null
    if (!source.includes('.fields')) return null
    const ts = loadTs('form-field-error-writes')
    const kind = /\.[mc]?tsx$|\.jsx$/.test(relPath) ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    const sf = ts.createSourceFile(relPath, source, ts.ScriptTarget.ESNext, true, kind)
    const bindFileFieldName = usesUpload ? importedLocalName(ts, sf, '@pyreon/upload/form', 'bindFileField') : undefined

    const edits: { start: number; end: number; text: string }[] = []
    const visit = (node: Node): void => {
      if (ts.isCallExpression(node)) {
        const rewritten =
          (usesForm ? rewriteErrorSet(ts, sf, node) : undefined) ??
          (bindFileFieldName !== undefined ? rewriteBindFileField(ts, sf, node, bindFileFieldName) : undefined)
        if (rewritten !== undefined) {
          edits.push({ start: node.getStart(sf), end: node.getEnd(), text: rewritten })
          return
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
    if (edits.length === 0) return null
    let out = source
    for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end)

    return out
  },
}

/** `expr` without what only the type checker sees: `x as T`, `<T>x`, `x satisfies T`, `x!`, `(x)`. */
function withoutTypes(ts: TS, expr: Expression): Expression {
  let inner = expr
  while (
    ts.isAsExpression(inner) ||
    ts.isTypeAssertionExpression(inner) ||
    ts.isSatisfiesExpression(inner) ||
    ts.isNonNullExpression(inner) ||
    ts.isParenthesizedExpression(inner)
  ) {
    inner = inner.expression
  }

  return inner
}

/** `<form>.fields.<name>` / `<form>.fields['<name>']` → `{ form, name }`. */
function fieldAccess(ts: TS, sf: SourceFile, access: Expression): { form: string; name: string } | undefined {
  const expr = withoutTypes(ts, access)
  let owner: Expression
  let name: string
  if (ts.isPropertyAccessExpression(expr) && !expr.questionDotToken && ts.isIdentifier(expr.name)) {
    owner = expr.expression
    name = expr.name.text
  } else if (
    ts.isElementAccessExpression(expr) &&
    !expr.questionDotToken &&
    (ts.isStringLiteral(expr.argumentExpression) || ts.isNoSubstitutionTemplateLiteral(expr.argumentExpression))
  ) {
    owner = expr.expression
    name = expr.argumentExpression.text
  } else {
    return undefined
  }
  if (!ts.isPropertyAccessExpression(owner) || owner.questionDotToken || owner.name.text !== 'fields') return undefined

  return { form: owner.expression.getText(sf), name }
}

/** `<form>.fields.<name>.error.set(<arg>)` → `<form>.setFieldError('<name>', <arg>)`. */
function rewriteErrorSet(ts: TS, sf: SourceFile, call: import('typescript').CallExpression): string | undefined {
  const callee = call.expression
  if (!ts.isPropertyAccessExpression(callee) || callee.questionDotToken || callee.name.text !== 'set') return undefined
  const errorAccess = callee.expression
  if (!ts.isPropertyAccessExpression(errorAccess) || errorAccess.questionDotToken || errorAccess.name.text !== 'error') {
    return undefined
  }
  if (call.arguments.length !== 1) return undefined
  const field = fieldAccess(ts, sf, errorAccess.expression)
  if (field === undefined) return undefined
  const arg = call.arguments[0]
  if (arg === undefined) return undefined

  return `${field.form}.setFieldError(${quote(field.name)}, ${arg.getText(sf)})`
}

/** `bindFileField(<u>, <form>.fields.<name>, ...rest)` → `bindFileField(<u>, <form>, '<name>', ...rest)`. */
function rewriteBindFileField(
  ts: TS,
  sf: SourceFile,
  call: import('typescript').CallExpression,
  localName: string,
): string | undefined {
  if (!ts.isIdentifier(call.expression) || call.expression.text !== localName) return undefined
  const [uploader, fieldArg, ...rest] = call.arguments
  if (uploader === undefined || fieldArg === undefined) return undefined
  const field = fieldAccess(ts, sf, fieldArg)
  if (field === undefined) return undefined
  const args = [uploader.getText(sf), field.form, quote(field.name), ...rest.map((a) => a.getText(sf))]

  return `${call.expression.getText(sf)}(${args.join(', ')})`
}

/** The local name `imported` is bound to by an import from `pkg`, if any. */
function importedLocalName(ts: TS, sf: SourceFile, pkg: string, imported: string): string | undefined {
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier) || st.moduleSpecifier.text !== pkg) {
      continue
    }
    const bindings = st.importClause?.namedBindings
    if (bindings === undefined || !ts.isNamedImports(bindings)) continue
    for (const el of bindings.elements) {
      if ((el.propertyName ?? el.name).text === imported) return el.name.text
    }
  }

  return undefined
}

/** A single-quoted string literal for a field name. */
function quote(name: string): string {
  return `'${name.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
}
