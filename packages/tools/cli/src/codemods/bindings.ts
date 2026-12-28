/** What the codemods that rename an imported name have in common. */
import { loadTs } from '../typescript'

type TS = typeof import('typescript')
type Node = import('typescript').Node
type Identifier = import('typescript').Identifier

export interface Ctx {
  ts: TS
  sf: import('typescript').SourceFile
  edits: { start: number; end: number; text: string }[]
}

/** One file, parsed. */
export function parse(codemod: string, source: string, relPath: string): Ctx {
  const ts = loadTs(codemod)
  const kind = /\.[mc]?tsx$|\.jsx$/.test(relPath) ? ts.ScriptKind.TSX : ts.ScriptKind.TS

  return { ts, sf: ts.createSourceFile(relPath, source, ts.ScriptTarget.ESNext, true, kind), edits: [] }
}

/** The source with the collected edits and its own line ends, `null` when there are none. */
export function applyEdits(ctx: Ctx, source: string): string | null {
  if (ctx.edits.length === 0) return null
  const newline = source.includes('\r\n') ? '\r\n' : '\n'
  let out = source
  // Of two edits at one place the insertion comes last, in front of the replaced text.
  for (const e of ctx.edits.sort((a, b) => b.start - a.start || b.end - a.end)) {
    out = out.slice(0, e.start) + e.text.replaceAll('\n', newline) + out.slice(e.end)
  }

  return out
}

export const insert = (ctx: Ctx, at: number, text: string): void => {
  ctx.edits.push({ start: at, end: at, text })
}

/** Add `name` to the named imports of `module`, or import it in a line of its own. */
export function addImport(ctx: Ctx, module: string, name: string): void {
  const { ts, sf } = ctx
  const imports = sf.statements.filter(ts.isImportDeclaration)
  for (const { importClause, moduleSpecifier } of imports) {
    const named = importClause?.namedBindings
    if (moduleOf(ts, moduleSpecifier) !== module || importClause?.isTypeOnly || !named || !ts.isNamedImports(named)) continue
    // Under another name, or as a type, it is not the one the caller writes.
    if (named.elements.some((el) => el.name.text === name && !el.isTypeOnly)) return
    const last = named.elements.at(-1)
    if (!last) continue
    insert(ctx, last.getEnd(), `, ${name}`)

    return
  }
  const after = imports.at(-1)
  if (after) insert(ctx, after.getEnd(), `\nimport { ${name} } from '${module}'`)
  else insert(ctx, startOfFirst(ctx), `import { ${name} } from '${module}'\n`)
}

/** Where the first statement starts, with a doc comment right above it: that one stays with it. */
function startOfFirst({ ts, sf }: Ctx): number {
  const [first] = sf.statements
  if (!first) return 0
  const start = first.getStart(sf)
  const above = ts.getLeadingCommentRanges(sf.text, first.getFullStart())?.at(-1)
  const isDoc = above !== undefined && sf.text.startsWith('/**', above.pos) && /^[^\S\n]*\n[^\S\n]*$/.test(sf.text.slice(above.end, start))

  return isDoc ? above.pos : start
}

export const replace = (ctx: Ctx, n: Node, text: string): void => {
  ctx.edits.push({ start: n.getStart(ctx.sf), end: n.getEnd(), text })
}

/**
 * Take statements out of the lists they are in, each with the line it stands on when nothing else is on that line.
 *
 * Without braces the next statement would take its place: in `if (dev) log(); else connect()` a `{}` stays, and where the line
 * before has no semicolon and the next one starts with a bracket, a `;`.
 */
export function removeStatements(ctx: Ctx, gone: readonly Node[]): void {
  const { ts, sf } = ctx
  const { text } = sf
  const isGone = (node: Node): boolean => gone.includes(node)
  for (const node of gone) {
    const { parent } = node
    const end = endOf(ctx, node)
    if (!(ts.isSourceFile(parent) || ts.isBlock(parent) || ts.isModuleBlock(parent) || ts.isCaseOrDefaultClause(parent))) {
      ctx.edits.push({ start: node.getStart(sf), end, text: '{}' })
      continue
    }
    const list: readonly Node[] = parent.statements
    const at = list.indexOf(node)
    const above = list.slice(0, at).findLast((other) => !isGone(other))
    const below = list[at + 1]
    // Of several in a row the last one keeps the lines apart.
    const joins = end === node.getEnd() && above !== undefined && below !== undefined && !isGone(below) && text[above.getEnd() - 1] !== ';' && '([`/+-<'.includes(text[below.getStart(sf)]!)
    if (joins) replace(ctx, node, ';')
    else removeLine(ctx, node.getStart(sf), end)
  }
}

/** Where a statement ends, without a semicolon on a line below: that one stands in front of the next statement, `;(b)()`. */
function endOf({ ts, sf }: Ctx, node: Node): number {
  if (!ts.isExpressionStatement(node)) return node.getEnd()
  const end = node.expression.getEnd()

  return sf.text.slice(end, node.getEnd()).includes('\n') ? end : node.getEnd()
}

function removeLine(ctx: Ctx, start: number, end: number): void {
  const { text } = ctx.sf
  const before = text.lastIndexOf('\n', start - 1) + 1
  const after = text.indexOf('\n', end)
  const isAlone = text.slice(before, start).trim() === '' && text.slice(end, after === -1 ? undefined : after).trim() === ''
  ctx.edits.push(isAlone ? { start: before, end: after === -1 ? text.length : after + 1, text: '' } : { start, end, text: '' })
}

export function moduleOf(ts: TS, spec: import('typescript').Expression | undefined): string {
  return spec !== undefined && ts.isStringLiteral(spec) ? spec.text : ''
}

/** Is `id` a property or member NAME (`x.id`, `{ id: 1 }`, `<a id>`), not a variable? */
export function isMemberName(ts: TS, id: Identifier): boolean {
  const p = id.parent
  if (ts.isPropertyAccessExpression(p) || ts.isJsxAttribute(p) || ts.isMetaProperty(p)) return p.name === id
  if (ts.isQualifiedName(p)) return p.right === id
  if (ts.isBindingElement(p) || ts.isImportSpecifier(p) || ts.isExportSpecifier(p)) return p.propertyName === id && !ts.isExportSpecifier(p)
  if (ts.isShorthandPropertyAssignment(p)) return false

  return (ts.isClassElement(p) || ts.isTypeElement(p) || ts.isObjectLiteralElement(p) || ts.isEnumMember(p)) && p.name === id
}

/** Is `id` the name being declared by its parent? */
export function isDeclared(id: Identifier): boolean {
  return (id.parent as { name?: Node }).name === id
}

/**
 * Rename the binding `from` to `to` across the file, or, when that is not
 * provably safe (either name is declared again, `to` is used for something
 * else, or the binding is exported), import it under its old name.
 */
export function renameBinding(ctx: Ctx, spec: import('typescript').ImportSpecifier, from: string, to: string): void {
  const { ts } = ctx
  const refs: Identifier[] = []
  let safe = true
  const visit = (node: Node): void => {
    if (ts.isIdentifier(node) && node.parent !== spec && (node.text === from || node.text === to) && !isMemberName(ts, node)) {
      const shorthand = ts.isShorthandPropertyAssignment(node.parent)
      if (node.text === to || ts.isExportSpecifier(node.parent) || (isDeclared(node) && !shorthand)) safe = false
      else refs.push(node)
    }
    ts.forEachChild(node, visit)
  }
  visit(ctx.sf)
  if (!safe) {
    replace(ctx, spec.name, `${to} as ${from}`)

    return
  }
  replace(ctx, spec.name, to)
  for (const ref of refs) replace(ctx, ref, ts.isShorthandPropertyAssignment(ref.parent) ? `${from}: ${to}` : to)
}
