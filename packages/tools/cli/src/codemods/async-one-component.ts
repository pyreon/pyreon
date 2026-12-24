import { loadTs } from '../typescript'
import type { ByHand, Codemod } from './types'

type TS = typeof import('typescript')
type Node = import('typescript').Node
type Identifier = import('typescript').Identifier
type ImportSpecifier = import('typescript').ImportSpecifier
type JsxTag = import('typescript').JsxOpeningElement | import('typescript').JsxSelfClosingElement
type ContentFunction = import('typescript').ArrowFunction | import('typescript').FunctionExpression
type Symbol_ = import('typescript').Symbol

const CORE = '@pyreon/core'
const QUERY = '@pyreon/query'

/** Names of `@pyreon/query` that do the same under their plain name. */
const RENAMED: Readonly<Record<string, string>> = {
  useSuspenseQuery: 'useQuery',
  useSuspenseInfiniteQuery: 'useInfiniteQuery',
  useSuspenseQueries: 'useQueries',
  UseSuspenseQueryResult: 'UseQueryResult',
  UseSuspenseInfiniteQueryResult: 'UseInfiniteQueryResult',
}

/** Removed types with no one-to-one replacement. */
const REMOVED_TYPES: Readonly<Record<string, string>> = {
  QuerySuspenseProps: '`AsyncProps` of `@pyreon/core`',
  UseSuspenseQueriesResult: '`UseQueriesResult`',
}

const ATTRIBUTES: Readonly<Record<string, string>> = { query: 'of', fallback: 'pending' }

interface Edit {
  start: number
  end: number
  text: string
}

/** One file under migration: its tree, who refers to what, and what the passes decided. */
interface FileState {
  ts: TS
  source: string
  sf: import('typescript').SourceFile
  /** The symbol an identifier refers to; for `{ x }` the variable, not the property. */
  symbolOf: (id: Identifier) => Symbol_ | undefined
  /** Every identifier that refers to a symbol, its declaration left out. */
  refs: Map<Symbol_, Identifier[]>
  edits: Edit[]
  note: (at: Node, message: string) => void
}

/**
 * 0.60 has one component for "loading, failed, empty, data":
 *  - `<Async>` hands its content an ACCESSOR per source, so the content updates
 *    in place: `{(rows) => <p>{rows.length}</p>}` → `{(rows) => <p>{rows().length}</p>}`;
 *  - `<QuerySuspense query fallback>` is `<Async of pending>`, and `q.data()` in
 *    its content becomes the accessor;
 *  - `useSuspenseQuery`, `useSuspenseInfiniteQuery` and `useSuspenseQueries` are
 *    `useQuery`, `useInfiniteQuery` and `useQueries`.
 *
 * A content function that is not written in place, a spread, a re-export and
 * every other site this cannot be sure about stays as it is and is listed.
 */
export const asyncOneComponent: Codemod = {
  id: 'async-one-component',
  package: QUERY,
  alsoMigrates: [CORE],
  introducedIn: '0.60.0',
  description:
    'Give the content of `<Async>` its data as an accessor, and rewrite `<QuerySuspense>` and the `useSuspense…` hooks to `<Async>`, `useQuery`, `useInfiniteQuery` and `useQueries`.',
  matches: (p) => /\.[mc]?[jt]sx?$/.test(p),
  transform(source, relPath) {
    const edits = analyse(source, relPath)?.edits ?? []
    if (edits.length === 0) return null
    let out = source
    for (const e of edits.sort((a, b) => b.start - a.start || b.end - a.end)) out = out.slice(0, e.start) + e.text + out.slice(e.end)

    return out
  },
  byHand: (source, relPath) => analyse(source, relPath)?.byHand ?? [],
}

function analyse(source: string, relPath: string): { edits: Edit[]; byHand: ByHand[] } | null {
  if (!/\bAsync\b|QuerySuspense|[uU]seSuspense/.test(source)) return null
  if (!source.includes(CORE) && !source.includes(QUERY)) return null
  const ts = loadTs('async-one-component')
  const { sf, checker } = bindOneFile(ts, source, relPath)
  const symbolOf = (id: Identifier): Symbol_ | undefined =>
    ts.isShorthandPropertyAssignment(id.parent)
      ? checker.getShorthandAssignmentValueSymbol(id.parent)
      : ts.isExportSpecifier(id.parent)
        ? checker.getExportSpecifierLocalTargetSymbol(id.parent)
        : checker.getSymbolAtLocation(id)
  const byHand: ByHand[] = []
  const file: FileState = {
    ts,
    source,
    sf,
    symbolOf,
    refs: collectRefs(ts, sf, symbolOf),
    edits: [],
    note: (at, message) => void byHand.push({ line: sf.getLineAndCharacterOfPosition(at.getStart(sf)).line + 1, message }),
  }

  const imports = readImports(file)
  const drop = new Set<ImportSpecifier>()
  for (const spec of imports.async) for (const ref of refsOf(file, spec.name)) migrateAsync(file, ref, imports.forLists)
  migrateSuspense(file, imports, drop)
  for (const spec of imports.query) migrateName(file, spec, drop)
  dropSpecifiers(file, drop)

  return { edits: file.edits, byHand }
}

/** A program over this one file: enough to resolve names, with no libraries and no other modules. */
function bindOneFile(ts: TS, source: string, relPath: string) {
  const name = /\.[mc]?tsx?$/.test(relPath) ? `/f${/\.[mc]?tsx?$/.exec(relPath)![0]}` : '/f.jsx'
  const sf = ts.createSourceFile(name, source, ts.ScriptTarget.ESNext, true)
  const host: import('typescript').CompilerHost = {
    getSourceFile: (f) => (f === name ? sf : undefined),
    getDefaultLibFileName: () => 'lib.d.ts',
    writeFile: () => {},
    getCurrentDirectory: () => '/',
    getCanonicalFileName: (f) => f,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    fileExists: (f) => f === name,
    readFile: () => undefined,
  }
  const options = { noLib: true, noResolve: true, allowJs: true, jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ESNext }

  return { sf, checker: ts.createProgram([name], options, host).getTypeChecker() }
}

/** Identifiers that name a member (`x.name`, `{ name: … }`, `<A name>`), not a variable. */
function isMemberName(ts: TS, id: Identifier): boolean {
  const p = id.parent

  return (
    (ts.isPropertyAccessExpression(p) && p.name === id) ||
    (ts.isPropertyAssignment(p) && p.name === id) ||
    (ts.isBindingElement(p) && p.propertyName === id) ||
    (ts.isPropertySignature(p) && p.name === id) ||
    (ts.isMethodDeclaration(p) && p.name === id) ||
    ts.isJsxAttribute(p)
  )
}

function collectRefs(ts: TS, sf: Node, symbolOf: FileState['symbolOf']): FileState['refs'] {
  const refs: FileState['refs'] = new Map()
  const visit = (node: Node): void => {
    if (ts.isImportDeclaration(node)) return
    if (ts.isIdentifier(node) && !isMemberName(ts, node)) {
      const symbol = symbolOf(node)
      const isDeclaration = symbol?.declarations?.some((d) => (d as { name?: Node }).name === node) === true
      if (symbol !== undefined && (!isDeclaration || ts.isShorthandPropertyAssignment(node.parent))) {
        const list = refs.get(symbol)
        if (list === undefined) refs.set(symbol, [node])
        else list.push(node)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)

  return refs
}

/** The references to what `name` declares, inside `within` when given. */
function refsOf(file: FileState, name: Identifier, within?: Node): Identifier[] {
  const symbol = file.symbolOf(name)
  const all = symbol === undefined ? [] : (file.refs.get(symbol) ?? [])

  return within === undefined ? all : all.filter((id) => id.pos >= within.pos && id.end <= within.end)
}

interface Imports {
  async: ImportSpecifier[]
  query: ImportSpecifier[]
  suspense: ImportSpecifier[]
  /** The symbols of `For`: its `each` takes an accessor as it is. */
  forLists: Set<Symbol_>
}

function readImports(file: FileState): Imports {
  const { ts, sf } = file
  const found: Imports = { async: [], query: [], suspense: [], forLists: new Set() }
  for (const st of sf.statements) {
    if (!(ts.isImportDeclaration(st) || ts.isExportDeclaration(st)) || !st.moduleSpecifier) continue
    const from = (st.moduleSpecifier as import('typescript').StringLiteral).text
    if (from !== CORE && from !== QUERY) continue
    if (ts.isExportDeclaration(st)) noteReExports(file, st, from)
    else if (st.importClause?.namedBindings !== undefined) readBindings(file, st.importClause.namedBindings, from, found)
  }

  return found
}

function readBindings(file: FileState, bindings: import('typescript').NamedImportBindings, from: string, found: Imports): void {
  const { ts } = file
  if (ts.isNamespaceImport(bindings)) {
    noteNamespaceUses(file, bindings.name, from)

    return
  }
  for (const el of bindings.elements) {
    const imported = (el.propertyName ?? el.name).text
    if (from === CORE && imported === 'Async') found.async.push(el)
    if (from === CORE && imported === 'For') found.forLists.add(file.symbolOf(el.name)!)
    if (from === QUERY && imported === 'QuerySuspense') found.suspense.push(el)
    if (from === QUERY && imported in RENAMED) found.query.push(el)
    if (from === QUERY && imported in REMOVED_TYPES) file.note(el, `the type \`${imported}\` is gone; use ${REMOVED_TYPES[imported]}`)
  }
}

const isAffected = (from: string, name: string): boolean =>
  from === QUERY && (name === 'QuerySuspense' || name in RENAMED || name in REMOVED_TYPES)

function noteReExports(file: FileState, st: import('typescript').ExportDeclaration, from: string): void {
  if (st.exportClause === undefined || !file.ts.isNamedExports(st.exportClause)) return
  for (const el of st.exportClause.elements) {
    const name = (el.propertyName ?? el.name).text
    if (isAffected(from, name)) file.note(el, `\`${name}\` is gone from ${QUERY}; decide what this module exports instead`)
  }
}

function noteNamespaceUses(file: FileState, name: Identifier, from: string): void {
  for (const ref of refsOf(file, name)) {
    const member = file.ts.isPropertyAccessExpression(ref.parent) ? ref.parent.name.text : undefined
    if (member === undefined) continue
    if (isAffected(from, member)) file.note(ref, `\`${name.text}.${member}\` is gone; see \`${RENAMED[member] ?? 'Async'}\``)
    if (from === CORE && member === 'Async') file.note(ref, 'the content of `<Async>` gets an accessor per source now: read `rows()`')
  }
}

/** The JSX tag `ref` names, or `undefined` for the closing tag and every other use. */
function openedBy(ts: TS, ref: Identifier): JsxTag | undefined {
  const p = ref.parent

  return (ts.isJsxOpeningElement(p) || ts.isJsxSelfClosingElement(p)) && p.tagName === ref ? p : undefined
}

type Content =
  | { kind: 'function'; fn: ContentFunction }
  /** Elements and text that were built before the component decided what to show. */
  | { kind: 'elements'; nodes: readonly Node[] }
  | { kind: 'other'; at: Node }
  | { kind: 'none' }

function contentOf(file: FileState, tag: JsxTag): Content {
  const { ts } = file
  const attribute = tag.attributes.properties.find((a) => ts.isJsxAttribute(a) && a.name.getText(file.sf) === 'children')
  const initializer = attribute !== undefined && ts.isJsxAttribute(attribute) ? attribute.initializer : undefined
  const nodes = initializer !== undefined ? [initializer] : ts.isJsxOpeningElement(tag) ? meaningfulChildren(ts, tag.parent) : []
  const [only] = nodes
  if (only === undefined) return { kind: 'none' }
  if (nodes.some((n) => ts.isJsxExpression(n))) {
    let expression = nodes.length === 1 && ts.isJsxExpression(only) ? only.expression : undefined
    while (expression !== undefined && ts.isParenthesizedExpression(expression)) expression = expression.expression
    if (expression !== undefined && (ts.isArrowFunction(expression) || ts.isFunctionExpression(expression))) {
      return { kind: 'function', fn: expression }
    }

    return { kind: 'other', at: only }
  }

  return { kind: 'elements', nodes }
}

/** The children that render something: no blank text between lines, no `{/* comment *\/}`. */
const meaningfulChildren = (ts: TS, element: import('typescript').JsxElement): Node[] =>
  element.children.filter((c) => !(ts.isJsxText(c) && c.containsOnlyTriviaWhiteSpaces) && !(ts.isJsxExpression(c) && c.expression === undefined))

// ─── <Async>: the value becomes an accessor ─────────────────────────────────

function migrateAsync(file: FileState, ref: Identifier, forLists: ReadonlySet<Symbol_>): void {
  const { ts } = file
  if (ts.isJsxClosingElement(ref.parent)) return
  const tag = openedBy(ts, ref)
  if (tag === undefined) return file.note(ref, 'the content of `<Async>` gets an accessor per source now: read `rows()`')
  if (tag.typeArguments !== undefined) file.note(tag, 'the type argument of `<Async>` is the type of `of` now; it can usually go')
  const content = contentOf(file, tag)
  if (content.kind === 'function') return migrateContent(file, content.fn, forLists)

  return file.note(tag, 'the content of this `<Async>` is not written in place; it gets an accessor per source now: read `rows()`')
}

function migrateContent(file: FileState, fn: ContentFunction, forLists: ReadonlySet<Symbol_>): void {
  const { ts, sf, edits, note } = file
  const [param] = fn.parameters
  if (param === undefined) return
  if (param.initializer !== undefined || param.dotDotDotToken !== undefined) return note(param, 'this parameter is an accessor now: read `rows()`')
  // The variables that held (a part of) the value, and what reads it from now on.
  const reads = ts.isIdentifier(param.name)
    ? [{ variable: param.name, read: `${param.name.text}()` }]
    : readsOfPattern(file, param.name, freeName(file, fn, ['data', 'loaded', 'value']))
  if (reads === undefined) return note(param, 'this parameter is an accessor now, so it cannot be destructured: read `data().name`')

  const next: Edit[] = []
  for (const { variable, read } of reads) {
    for (const ref of refsOf(file, variable, fn)) {
      const p = ref.parent
      // Migrated by hand before, or data that is a function itself: nothing in one file tells which.
      if (variable === param.name && ts.isCallExpression(p) && p.expression === ref) {
        return note(ref, `this content calls \`${read}\` already, so it stays as it is. Check that every other read of \`${variable.text}\` is a call too`)
      }
      if (isWriteOrType(ts, ref)) return note(ref, `\`${variable.text}\` is an accessor now, and this use needs its value: read it into a variable first`)
      if (variable === param.name && isEachOfFor(file, ref, forLists)) continue
      next.push({ start: ref.getStart(sf), end: ref.getEnd(), text: ts.isShorthandPropertyAssignment(p) ? `${ref.text}: ${read}` : read })
    }
  }
  if (!ts.isIdentifier(param.name)) next.push({ start: param.name.getStart(sf), end: param.name.getEnd(), text: accessorOf(reads) })
  if (param.type !== undefined) next.push({ start: param.type.getStart(sf), end: param.type.getStart(sf), text: '() => ' })
  edits.push(...next)
}

/** `data().items` → `data`. Every read of one pattern starts with the same accessor. */
const accessorOf = (reads: readonly { read: string }[]): string => reads[0]!.read.split('(')[0]!

function readsOfPattern(
  file: FileState,
  pattern: import('typescript').BindingPattern,
  accessor: string | undefined,
): { variable: Identifier; read: string }[] | undefined {
  const { ts } = file
  if (accessor === undefined || !ts.isObjectBindingPattern(pattern) || pattern.elements.length === 0) return undefined
  const reads: { variable: Identifier; read: string }[] = []
  for (const el of pattern.elements) {
    const key = el.propertyName ?? el.name
    if (!ts.isIdentifier(el.name) || !ts.isIdentifier(key) || el.initializer !== undefined || el.dotDotDotToken !== undefined) return undefined
    reads.push({ variable: el.name, read: `${accessor}().${key.text}` })
  }

  return reads
}

/** Assigned to, counted up, or used as a type (`typeof rows`): none of these work on an accessor. */
function isWriteOrType(ts: TS, ref: Identifier): boolean {
  const p = ref.parent
  if (ts.isTypeQueryNode(p)) return true
  if (ts.isPostfixUnaryExpression(p)) return true
  if (ts.isPrefixUnaryExpression(p)) return p.operator === ts.SyntaxKind.PlusPlusToken || p.operator === ts.SyntaxKind.MinusMinusToken

  return (
    ts.isBinaryExpression(p) &&
    p.left === ref &&
    p.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
    p.operatorToken.kind <= ts.SyntaxKind.LastAssignment
  )
}

/** `<For each={rows}>`: `each` takes the accessor itself. */
function isEachOfFor(file: FileState, ref: Identifier, forLists: ReadonlySet<Symbol_>): boolean {
  const { ts } = file
  const attribute = ref.parent.parent
  if (!ts.isJsxExpression(ref.parent) || !ts.isJsxAttribute(attribute) || attribute.name.getText(file.sf) !== 'each') return false
  const tagName = attribute.parent.parent.tagName
  const symbol = ts.isIdentifier(tagName) ? file.symbolOf(tagName) : undefined

  return symbol !== undefined && forLists.has(symbol)
}

/** The first of `names` that no variable inside `scope` uses. */
function freeName(file: FileState, scope: Node, names: readonly string[]): string | undefined {
  const used = new Set<string>()
  const visit = (node: Node): void => {
    if (file.ts.isIdentifier(node) && !isMemberName(file.ts, node)) used.add(node.text)
    file.ts.forEachChild(node, visit)
  }
  visit(scope)

  return names.find((n) => !used.has(n))
}

// ─── <QuerySuspense> → <Async> ──────────────────────────────────────────────

function migrateSuspense(file: FileState, imports: Imports, drop: Set<ImportSpecifier>): void {
  const { ts, sf, edits, note } = file
  const [spec] = imports.suspense
  if (spec === undefined) return
  const local = imports.async[0]?.name.text ?? freeName(file, sf, ['Async', 'PyreonAsync']) ?? 'PyreonAsync'
  let migrated = 0
  let left = 0
  for (const ref of refsOf(file, spec.name)) {
    if (ts.isJsxClosingElement(ref.parent)) continue
    const tag = openedBy(ts, ref)
    if (tag !== undefined && migrateSuspenseTag(file, tag, local)) migrated++
    else left++
    if (tag === undefined) note(ref, '`QuerySuspense` is gone; use `<Async of={…} pending={…}>` of `@pyreon/core`')
  }
  if (left === 0) drop.add(spec)
  if (migrated > 0 && imports.async.length === 0) edits.push(importAsync(file, spec, local))
}

function migrateSuspenseTag(file: FileState, tag: JsxTag, local: string): boolean {
  const { ts, sf, edits, note } = file
  const attributes = tag.attributes.properties
  const content = contentOf(file, tag)
  if (attributes.some((a) => ts.isJsxSpreadAttribute(a)) || content.kind === 'other') {
    note(tag, '`<QuerySuspense>` is `<Async of={…} pending={…}>` now, and its content is a function that gets an accessor per source')

    return false
  }
  const named = attributes.filter((a) => ts.isJsxAttribute(a))
  for (const a of named) {
    const next = ATTRIBUTES[a.name.getText(sf)]
    if (next !== undefined) edits.push({ start: a.name.getStart(sf), end: a.name.getEnd(), text: next })
  }
  if (!named.some((a) => a.name.getText(sf) === 'error')) {
    note(tag, 'this `<QuerySuspense>` had no `error`, so a failed load was thrown; `<Async>` shows nothing then and warns in development. Pass `error`')
  }
  edits.push({ start: tag.tagName.getStart(sf), end: tag.tagName.getEnd(), text: local })
  if (ts.isJsxOpeningElement(tag)) {
    const { tagName } = tag.parent.closingElement
    edits.push({ start: tagName.getStart(sf), end: tagName.getEnd(), text: local })
  }
  const query = named.find((a) => a.name.getText(sf) === 'query')?.initializer
  migrateSuspenseContent(file, content, query !== undefined && ts.isJsxExpression(query) ? query.expression : undefined)

  return true
}

function migrateSuspenseContent(file: FileState, content: Content, query: Node | undefined): void {
  const { sf, edits, source } = file
  if (content.kind === 'function') {
    const { fn } = content
    if (fn.parameters.length > 0) return
    const params = accessorsFor(file, query, [fn])
    if (params === '') return
    const at = source.indexOf('(', fn.getStart(sf)) + 1
    edits.push({ start: at, end: at, text: params })
  }
  if (content.kind === 'elements') {
    const { nodes } = content
    const params = accessorsFor(file, query, nodes)
    const [open, close] = nodes.length > 1 || file.ts.isJsxText(nodes[0]!) ? ['(<>', '</>)'] : ['(', ')']
    const start = nodes[0]!.getStart(sf)
    const end = nodes.at(-1)!.getEnd()
    edits.push({ start, end: start, text: `{(${params}) => ${open}` }, { start: end, end, text: `${close}}` })
  }
}

/**
 * Turn `q.data()` inside the content into a read of the accessor `<Async>`
 * hands over, and return the parameters for it. Empty when the content does not
 * read the data of a source that `query` names directly.
 */
function accessorsFor(file: FileState, query: Node | undefined, content: readonly Node[]): string {
  const { ts, sf, edits } = file
  if (query === undefined) return ''
  const sources = ts.isArrayLiteralExpression(query) ? [...query.elements] : [query]
  if (!sources.every((s) => ts.isIdentifier(s))) return ''
  const isFree = (name: string): boolean => content.every((c) => freeName(file, c, [name]) !== undefined)
  const names = sources.map((s) => (sources.length === 1 && isFree('data') ? 'data' : `${s.text}Data`))
  if (!names.every(isFree)) return ''

  let last = 0
  sources.forEach((s, i) => {
    for (const ref of content.flatMap((c) => refsOf(file, s, c))) {
      const access = ref.parent
      if (!ts.isPropertyAccessExpression(access) || access.name.text !== 'data') continue
      last = i + 1
      edits.push({ start: access.getStart(sf), end: access.getEnd(), text: names[i]! })
    }
  })

  return names.slice(0, last).join(', ')
}

/** `Async` joins the import of `@pyreon/core`, or gets its own line above the one of `@pyreon/query`. */
function importAsync(file: FileState, spec: ImportSpecifier, local: string): Edit {
  const { ts, sf, source } = file
  const name = local === 'Async' ? 'Async' : `Async as ${local}`
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || (st.moduleSpecifier as import('typescript').StringLiteral).text !== CORE) continue
    const named = st.importClause?.namedBindings
    if (st.importClause?.isTypeOnly === true || named === undefined || !ts.isNamedImports(named)) continue
    const last = named.elements.at(-1)
    if (last !== undefined) return { start: last.getEnd(), end: last.getEnd(), text: `, ${name}` }
  }
  const own = spec.parent.parent.parent
  const quote = own.moduleSpecifier.getText(sf)[0]!
  const start = own.getStart(sf)

  return { start, end: start, text: `import { ${name} } from ${quote}${CORE}${quote}${source[own.getEnd() - 1] === ';' ? ';' : ''}\n` }
}

// ─── The hooks and types under their plain names ────────────────────────────

function migrateName(file: FileState, spec: ImportSpecifier, drop: Set<ImportSpecifier>): void {
  const { ts, sf, edits, note } = file
  const imported = (spec.propertyName ?? spec.name).text
  const next = RENAMED[imported]!
  const refs = refsOf(file, spec.name)
  if (imported === 'useSuspenseQueries') for (const ref of refs) migrateQueriesResult(file, ref)
  if (spec.propertyName !== undefined) {
    edits.push({ start: spec.propertyName.getStart(sf), end: spec.propertyName.getEnd(), text: next })

    return
  }
  const isImported = spec.parent.elements.some((el) => el !== spec && el.propertyName === undefined && el.name.text === next)
  const exported = refs.find((ref) => ts.isExportSpecifier(ref.parent))
  if (exported !== undefined) note(exported, `this module still exports \`${imported}\`, now an alias of \`${next}\``)
  if (exported !== undefined || (!isImported && freeName(file, sf, [next]) === undefined)) {
    // Its own name is taken here or is public: only what it points at changes.
    edits.push({ start: spec.name.getStart(sf), end: spec.name.getEnd(), text: `${next} as ${imported}` })

    return
  }
  if (isImported) drop.add(spec)
  else edits.push({ start: spec.name.getStart(sf), end: spec.name.getEnd(), text: next })
  for (const ref of refs) {
    edits.push({ start: ref.getStart(sf), end: ref.getEnd(), text: ts.isShorthandPropertyAssignment(ref.parent) ? `${imported}: ${next}` : next })
  }
}

/** `useSuspenseQueries<T>(…)`: the types come from the queries now, `x.results()` is `x()`, `x.isPending()` is `x.pending()`. */
function migrateQueriesResult(file: FileState, ref: Identifier): void {
  const { ts, edits, note, source } = file
  const call = ref.parent
  if (!ts.isCallExpression(call) || call.expression !== ref) return
  if (call.typeArguments !== undefined) edits.push({ start: ref.getEnd(), end: source.indexOf('(', call.typeArguments.end), text: '' })
  const holder = call.parent
  if (!ts.isVariableDeclaration(holder)) return
  if (!ts.isIdentifier(holder.name)) {
    note(holder, '`useQueries` returns the signal of all results; there is no `results` in it')

    return
  }
  for (const use of refsOf(file, holder.name)) {
    const access = use.parent
    if (!ts.isPropertyAccessExpression(access)) continue
    if (access.name.text === 'results') edits.push({ start: use.getEnd(), end: access.getEnd(), text: '' })
    if (access.name.text === 'isPending') edits.push({ start: access.name.getStart(file.sf), end: access.getEnd(), text: 'pending' })
    if (access.name.text === 'isError') note(access, '`useQueries` has no `isError`; `error()` is undefined when nothing failed')
  }
}

function dropSpecifiers(file: FileState, drop: ReadonlySet<ImportSpecifier>): void {
  const { sf, edits, source } = file
  for (const named of new Set([...drop].map((spec) => spec.parent))) {
    const { elements } = named
    const firstKept = elements.findIndex((el) => !drop.has(el))
    if (firstKept === -1) {
      const own = named.parent.parent
      const defaultName = named.parent.name
      const end = own.getEnd()
      edits.push(
        defaultName === undefined
          ? { start: own.getStart(sf), end: source[end] === '\n' ? end + 1 : end, text: '' }
          : { start: defaultName.getEnd(), end: named.getEnd(), text: '' },
      )
      continue
    }
    elements.forEach((el, i) => {
      if (!drop.has(el)) return
      const range = i < firstKept ? [el.getStart(sf), elements[i + 1]!.getStart(sf)] : [elements[i - 1]!.getEnd(), el.getEnd()]
      edits.push({ start: range[0]!, end: range[1]!, text: '' })
    })
  }
}
