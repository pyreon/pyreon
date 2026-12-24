import { loadTs } from '../typescript'
import type { ByHand, Codemod } from './types'

type TS = typeof import('typescript')
type Node = import('typescript').Node
type Identifier = import('typescript').Identifier
type ExportDeclaration = import('typescript').ExportDeclaration
type ExportSpecifier = import('typescript').ExportSpecifier
type ImportDeclaration = import('typescript').ImportDeclaration
type ImportSpecifier = import('typescript').ImportSpecifier
type SourceFile = import('typescript').SourceFile
type Edit = { start: number; end: number; text: string }

const ID = 'ui-core-use-color-mode'
const OLD = 'useMode'
const NEW = 'useColorMode'
const SOURCES = new Set(['@pyreon/ui-core', '@pyreon/meta'])
const SETUP = "Call useColorMode() (from @pyreon/core) in the component's setup and mode() where you need it."

/**
 * Calls whose first argument runs while the component is active, with the
 * packages they come from. `computed` is lazy: its first read may be in a
 * handler. The functions of the same name in a compat package see no provider.
 */
const SETUP_CALLS = new Map([
  ['effect', ['@pyreon/reactivity', '@pyreon/store']],
  ['onMount', ['@pyreon/core']],
])

/** Calls whose first argument is rendered as a component. */
const RENDER_CALLS = new Map([
  ['h', ['@pyreon/core']],
  ['mount', ['@pyreon/runtime-dom']],
])

const parse = (ts: TS, relPath: string, source: string): SourceFile =>
  ts.createSourceFile(
    relPath,
    source,
    ts.ScriptTarget.ESNext,
    true,
    /\.[mc]?tsx$|\.[mc]?jsx?$/.test(relPath) ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )

/** The specifiers of `name` in the file's imports from a module that `isFrom` takes. */
const specifiers = (ts: TS, sf: SourceFile, isFrom: (module: string) => boolean, name: string): ImportSpecifier[] =>
  sf.statements.flatMap((st) => {
    if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier) || !isFrom(st.moduleSpecifier.text)) return []
    const named = st.importClause?.namedBindings

    return named && ts.isNamedImports(named) ? named.elements.filter((el) => (el.propertyName ?? el.name).text === name) : []
  })

const importOf = (ts: TS, el: ImportSpecifier): ImportDeclaration => ts.findAncestor(el, ts.isImportDeclaration)!
const isTypeOnly = (ts: TS, el: ImportSpecifier): boolean => el.isTypeOnly || importOf(ts, el).importClause?.isTypeOnly === true
const isCore = (module: string): boolean => module === '@pyreon/core'
const isSource = (module: string): boolean => SOURCES.has(module)

/** A name in a property position (`a.x`, `{ x: 1 }`, `<a x>`): no reference to a binding. */
const isPropertyName = (ts: TS, id: Identifier): boolean => {
  const p = id.parent

  return (
    (ts.isPropertyAccessExpression(p) && p.name === id) ||
    (ts.isBindingElement(p) && p.propertyName === id) ||
    ts.isJsxAttribute(p) ||
    ((ts.isPropertyAssignment(p) || ts.isMethodDeclaration(p) || ts.isAccessor(p) || ts.isPropertyDeclaration(p) || ts.isTypeElement(p) || ts.isEnumMember(p)) &&
      p.name === id)
  )
}

/** Whether `id` declares a binding: a variable, a parameter, a function, a class, a type, an import. */
const isDeclaration = (ts: TS, id: Identifier): boolean => {
  const p = id.parent

  return (
    (ts.isVariableDeclaration(p) ||
      ts.isParameter(p) ||
      ts.isBindingElement(p) ||
      ts.isFunctionDeclaration(p) ||
      ts.isFunctionExpression(p) ||
      ts.isClassLike(p) ||
      ts.isEnumDeclaration(p) ||
      ts.isInterfaceDeclaration(p) ||
      ts.isTypeAliasDeclaration(p) ||
      ts.isImportSpecifier(p) ||
      ts.isImportClause(p) ||
      ts.isNamespaceImport(p)) &&
    p.name === id
  )
}

const identifiers = (ts: TS, root: Node): Identifier[] => {
  const all: Identifier[] = []
  const visit = (node: Node): void => {
    if (ts.isIdentifier(node)) all.push(node)
    ts.forEachChild(node, visit)
  }
  visit(root)

  return all
}

/**
 * Whether the file reaches ui-core or meta in a way that cannot be followed
 * from name to call: a namespace, `import()`, `require`, a test mock, a module
 * augmentation. Any mention of the module that is not a plain import or export.
 */
const hasLooseAccess = (ts: TS, sf: SourceFile): boolean => {
  const visit = (node: Node): boolean => {
    if (ts.isImportDeclaration(node)) {
      const named = node.importClause?.namedBindings

      return named !== undefined && ts.isNamespaceImport(named) && ts.isStringLiteral(node.moduleSpecifier) && isSource(node.moduleSpecifier.text)
    }
    if (ts.isExportDeclaration(node)) return false

    return (ts.isStringLiteralLike(node) && isSource(node.text)) || (ts.forEachChild(node, visit) ?? false)
  }

  return visit(sf)
}

/** Every mention of `useMode`: a name, or the string of `ui['useMode']`. */
const mentions = (ts: TS, sf: SourceFile): Node[] => {
  const all: Node[] = []
  const visit = (node: Node): void => {
    if ((ts.isIdentifier(node) || ts.isStringLiteralLike(node)) && node.text === OLD) all.push(node)
    ts.forEachChild(node, visit)
  }
  visit(sf)

  return all
}

const isHandlerName = (name: string): boolean => /^on/i.test(name)

/** Whether `callee` is one of `calls`, imported from a package that has it. */
const isCallOf = (ts: TS, sf: SourceFile, calls: ReadonlyMap<string, readonly string[]>, callee: Node): boolean => {
  if (!ts.isIdentifier(callee)) return false
  const isOurs = [...calls].some(([name, from]) =>
    specifiers(ts, sf, (module) => from.includes(module), name).some((el) => el.name.text === callee.text),
  )

  return isOurs && identifiers(ts, sf).filter((id) => id.text === callee.text && isDeclaration(ts, id)).length === 1
}

/** Whether `id` stands where a component is rendered or exported: a tag, an export, `component: X`, `h(X)`, `mount(X)`. */
const isComponentUse = (ts: TS, sf: SourceFile, id: Identifier): boolean => {
  const p = id.parent
  if (ts.isCallExpression(p)) return p.arguments[0] === id && isCallOf(ts, sf, RENDER_CALLS, p.expression)
  if (ts.isPropertyAssignment(p)) return p.name.getText(sf) === 'component'

  return ts.isJsxOpeningLikeElement(p) || ts.isJsxClosingElement(p) || ts.isExportSpecifier(p) || ts.isExportAssignment(p)
}

/** Whether every use of `name` is that of a component. Anything else may call it with no component active. */
const isOnlyComponent = (ts: TS, sf: SourceFile, name: string): boolean =>
  identifiers(ts, sf).every((id) => id.text !== name || isPropertyName(ts, id) || isDeclaration(ts, id) || isComponentUse(ts, sf, id))

/** The `layout` of zero's `_layout` files, and the unnamed default export of a route file: components without a capital. */
const isRouteComponent = (ts: TS, sf: SourceFile, fn: Node, name: string | undefined): boolean => {
  if (name === 'layout') {
    const isTopLevel = ts.isSourceFile(fn.parent) || ts.isSourceFile(fn.parent.parent.parent.parent)

    return isTopLevel && /(^|\/)_layout\.[jt]sx?$/.test(sf.fileName)
  }
  const isDefault = ts.isExportAssignment(fn.parent) || ts.isFunctionDeclaration(fn)

  return name === undefined && isDefault && /(^|\/)routes\/(?!.*(_middleware|\.server)\.).*\.[jt]sx$/.test(sf.fileName)
}

/** The name of the component that the function `fn` is, or `undefined` when it is not surely one. */
const componentName = (ts: TS, sf: SourceFile, fn: Node): string | undefined => {
  let name: Node | undefined
  if (ts.isFunctionDeclaration(fn)) name = fn.name
  else if ((ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) && ts.isVariableDeclaration(fn.parent)) name = fn.parent.name

  const text = name && ts.isIdentifier(name) ? name.text : undefined

  return isRouteComponent(ts, sf, fn, text) ? (text ?? 'default') : text && /^[A-Z]/.test(text) ? text : undefined
}

/** Where an inline function goes on to run while its component is active: the node to go on from. */
const runsInSetup = (ts: TS, sf: SourceFile, fn: Node): Node | undefined => {
  let node = fn
  while (ts.isParenthesizedExpression(node.parent)) node = node.parent
  const p = node.parent
  if (ts.isCallExpression(p)) return p.arguments[0] === node && isCallOf(ts, sf, SETUP_CALLS, p.expression) ? p : undefined
  if (!ts.isJsxExpression(p)) return undefined
  // `{() => …}` as a child, or `class={() => …}` on an element. What a component
  // does with a function it is given is not known, and a `ref` runs later.
  if (!ts.isJsxAttribute(p.parent)) return p
  // `<form.Field>` and `<this.x>` are components too.
  const tag = p.parent.parent.parent.tagName

  return ts.isIdentifier(tag) && /^[a-z]/.test(tag.text) && p.parent.name.getText(sf) !== 'ref' ? p : undefined
}

/**
 * Why `call` is not surely in a component's setup, or `undefined` when it is:
 * directly in the body of a component, in its JSX, or in a function given
 * directly to JSX, `effect` or `onMount` there.
 */
const whyUnsure = (ts: TS, sf: SourceFile, call: Node): string | undefined => {
  let node = call
  while (!ts.isSourceFile(node.parent)) {
    const p: Node = node.parent
    const inner = node
    node = p
    if (ts.isJsxAttribute(p) && isHandlerName(p.name.getText(sf))) return 'is read for a handler'
    if (ts.isClassLike(p)) return 'is in a class'
    if (!ts.isFunctionLike(p)) continue
    const isPlain = ts.isArrowFunction(p) || ts.isFunctionExpression(p) || ts.isFunctionDeclaration(p)
    if (!isPlain || p.body !== inner || p.asteriskToken) return 'is in a method or a default value'
    if (p.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)) {
      return 'is in an async function, where no component is active after an `await`'
    }
    const component = componentName(ts, sf, p)
    if (component !== undefined) return isOnlyComponent(ts, sf, component) ? undefined : `is in ${component}, which is not only used as a component`
    const next: Node | undefined = ts.isFunctionDeclaration(p) ? undefined : runsInSetup(ts, sf, p)
    if (next === undefined) return 'is in a function that may run when no component is active'
    node = next
  }

  return 'runs when the module loads'
}

type Plan = {
  sf: SourceFile
  calls: Node[]
  byHand: { node: Node; reason: string }[]
  /** The import specifier to take out, when nothing of `useMode` stays. */
  unused: ImportSpecifier | undefined
}

/** Why no call in the file may be rewritten, whatever its place. */
const whyWholeFile = (ts: TS, sf: SourceFile, imported: readonly ImportSpecifier[]): string | undefined => {
  if (hasLooseAccess(ts, sf)) return `is in a file that uses ui-core through a namespace, import(), require or a mock. ${SETUP}`
  if (imported.length > 1) return `is imported more than once here. ${SETUP}`
  const [only] = imported
  if (only === undefined) return undefined
  if (isTypeOnly(ts, only)) return 'is imported as a type, and is gone. Use the types of useColorMode from @pyreon/core.'
  if (only.name.text !== OLD) return `is imported under another name. ${SETUP}`
  const declared = identifiers(ts, sf).filter((id) => isDeclaration(ts, id))
  if (declared.some((id) => id.text === OLD && id !== only.name)) return `is in a file with another useMode. ${SETUP}`
  const core = specifiers(ts, sf, isCore, NEW)
  const isPlainCore = (id: Identifier): boolean => core.some((el) => el.name === id && !isTypeOnly(ts, el))
  if (core.some((el) => el.name.text !== NEW) || declared.some((id) => id.text === NEW && !isPlainCore(id))) {
    return `is in a file with another useColorMode, or one under another name. ${SETUP}`
  }

  return undefined
}

/** What a name that is not called is: exported, a type, or a value. */
const whyNotCall = (ts: TS, node: Node): string => {
  if (ts.isExportSpecifier(node.parent) || ts.isExportAssignment(node.parent)) return 'is exported, and is gone. Export useColorMode from @pyreon/core.'
  if (ts.isTypeQueryNode(node.parent)) return 'is used as a type, and is gone. Use the types of useColorMode from @pyreon/core.'

  return 'is passed as a value. Pass the accessor that useColorMode() returns.'
}

/**
 * Where the file passes on all of ui-core or meta: `export * from`, `export * as`,
 * or a namespace import that is exported, spread or given another name. `useMode` need not be named there.
 */
const wholeExports = (ts: TS, sf: SourceFile): Node[] => {
  const isFromSource = (st: ExportDeclaration | ImportDeclaration): boolean =>
    st.moduleSpecifier !== undefined && ts.isStringLiteral(st.moduleSpecifier) && isSource(st.moduleSpecifier.text)
  const stars = sf.statements.filter((st) => ts.isExportDeclaration(st) && isFromSource(st) && !(st.exportClause && ts.isNamedExports(st.exportClause)))
  const namespaces = sf.statements.flatMap((st) => {
    const named = ts.isImportDeclaration(st) && isFromSource(st) ? st.importClause?.namedBindings : undefined

    return named && ts.isNamespaceImport(named) ? [named.name.text] : []
  })
  const isPassedOn = ({ parent: p }: Identifier): boolean =>
    ts.isExportAssignment(p) ||
    ts.isSpreadAssignment(p) ||
    (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) ||
    (ts.isExportSpecifier(p) && !p.parent.parent.moduleSpecifier)

  return [...stars, ...identifiers(ts, sf).filter((id) => namespaces.includes(id.text) && isPassedOn(id))]
}

/** The `useMode` of each `export { useMode } from` ui-core or meta. */
const reExports = (ts: TS, sf: SourceFile): ExportSpecifier[] =>
  sf.statements.flatMap((st) => {
    if (!ts.isExportDeclaration(st) || !st.moduleSpecifier || !ts.isStringLiteral(st.moduleSpecifier) || !isSource(st.moduleSpecifier.text)) return []

    return st.exportClause && ts.isNamedExports(st.exportClause) ? st.exportClause.elements.filter((el) => (el.propertyName ?? el.name).text === OLD) : []
  })

/** What to rewrite and what to report. `undefined` when the file does not name ui-core or meta. */
const plan = (ts: TS, source: string, relPath: string): Plan | undefined => {
  if (!/@pyreon\/(ui-core|meta)/.test(source)) return undefined
  const sf = parse(ts, relPath, source)
  const imported = specifiers(ts, sf, isSource, OLD)
  const exported = reExports(ts, sf)
  const byHand: Plan['byHand'] = [
    ...wholeExports(ts, sf).map((node) => ({ node, reason: 'is no longer in what this passes on. Files that take it from here need useColorMode from @pyreon/core.' })),
    ...exported.map((el) => ({ node: el, reason: whyNotCall(ts, el.name) })),
  ]
  const listed: Plan = { sf, calls: [], byHand, unused: undefined }
  if (!source.includes(OLD)) return listed
  const whole = whyWholeFile(ts, sf, imported)
  if (whole !== undefined) {
    // Everything that may be it: each mention, and each use of a local name of it.
    const locals = new Set(imported.map((el) => el.name.text))
    const uses = identifiers(ts, sf).filter((id) => locals.has(id.text) && !isPropertyName(ts, id))
    const nodes = new Set<Node>([...mentions(ts, sf), ...uses])
    for (const node of nodes) byHand.push({ node, reason: whole })

    return listed
  }
  if (imported.length === 0) return listed

  const calls: Node[] = []
  const [only] = imported
  const passedOn = byHand.length
  for (const id of identifiers(ts, sf)) {
    if (id.text !== OLD || id === only!.name || isPropertyName(ts, id) || exported.some((el) => el === id.parent)) continue
    const call = ts.isCallExpression(id.parent) && id.parent.expression === id ? id.parent : undefined
    const reason = call ? whyUnsure(ts, sf, call) : undefined
    if (!call) byHand.push({ node: id, reason: whyNotCall(ts, id) })
    else if (reason) byHand.push({ node: call, reason: `${reason}. ${SETUP}` })
    else if (!/^useMode\s*\(\s*\)$/.test(call.getText(sf))) byHand.push({ node: call, reason: `is called in an unusual way. ${SETUP}` })
    else calls.push(call)
  }

  return { sf, calls, byHand, unused: byHand.length === passedOn ? only : undefined }
}

/** The edit that brings `useColorMode` in from core, unless it is there. */
const addImport = (ts: TS, sf: SourceFile, from: ImportDeclaration): Edit | undefined => {
  if (specifiers(ts, sf, isCore, NEW).length > 0) return undefined
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier) || !isCore(st.moduleSpecifier.text)) continue
    const named = st.importClause?.namedBindings
    const last = !st.importClause?.isTypeOnly && named && ts.isNamedImports(named) ? named.elements.at(-1) : undefined
    if (last) return { start: last.end, end: last.end, text: `, ${NEW}` }
  }
  const quote = from.moduleSpecifier.getText(sf)[0]!
  const start = from.getStart(sf)
  const eol = sf.text.includes('\r\n') ? '\r\n' : '\n'

  return { start, end: start, text: `import { ${NEW} } from ${quote}@pyreon/core${quote}${sf.text[from.end - 1] === ';' ? ';' : ''}${eol}` }
}

/** The edits that take `el` out of its import. The names and comments beside it stay. */
const removeSpecifier = (ts: TS, sf: SourceFile, el: ImportSpecifier): Edit[] => {
  const source = sf.text
  const from = importOf(ts, el)
  const all = el.parent.elements
  const cut = (start: number, end: number): Edit => ({ start, end, text: '' })
  if (all.length === 1) {
    const other = from.importClause?.name
    // `import UI, { useMode } from …` keeps the default import.
    if (other) return [cut(other.end, el.parent.end)]

    return [cut(from.getStart(sf), from.end + (/^\r?\n/.exec(source.slice(from.end))?.[0].length ?? 0))]
  }
  const start = el.getStart(sf)
  const tokens = el.parent.getChildren(sf).flatMap((node) => (node.kind === ts.SyntaxKind.SyntaxList ? node.getChildren(sf) : []))
  const comma = tokens[tokens.indexOf(el) + 1]
  const lineStart = source.lastIndexOf('\n', start - 1) + 1
  const rest = /^,?[ \t]*(?:\/\/[^\r\n]*|\/\*[^\r\n]*?\*\/)?[ \t]*\r?\n/.exec(source.slice(el.end))
  // On a line of its own, with its comma or as the last one: the line goes, with the comment behind it.
  if (rest && source.slice(lineStart, start).trim() === '' && (!comma || comma.getStart(sf) === el.end)) return [cut(lineStart, el.end + rest[0].length)]
  const i = all.indexOf(el)
  const previous = all[i - 1]?.end ?? start
  const next = all[i + 1]?.getStart(sf)
  if (!/\/[/*]/.test(source.slice(previous, next ?? el.end))) return [next === undefined ? cut(previous, el.end) : cut(start, next)]

  // A comment beside it may end the line or hold a comma: only the name and its own comma token go.
  return [cut(start, el.end), ...(comma ? [cut(comma.getStart(sf), comma.end)] : [])]
}

/**
 * `@pyreon/ui-core` 0.60 removed `useMode()`; `useColorMode()` of
 * `@pyreon/core` is the one hook. It returns an ACCESSOR, so `useMode()`
 * becomes `useColorMode()()`, read at the same moment.
 *
 * Only a call that is surely in a component's setup is rewritten
 * (`whyUnsure`). Everything else is left and reported: a call with no active
 * component never saw the provider and always gave `'light'`, so no rewrite of
 * it is right, and one in an unknown callback may be such a call.
 */
export const uiCoreUseColorMode: Codemod = {
  id: ID,
  package: '@pyreon/ui-core',
  alsoMigrates: ['@pyreon/meta'],
  introducedIn: '0.60.0',
  description:
    "Rewrite `useMode()` to `useColorMode()()` from `@pyreon/core` where it is directly in a component's body, its JSX or its `effect` and `onMount`; every other use is reported.",
  note: "Without a provider, useMode() was always 'light'; useColorMode() follows the page and the system, so on a dark system the first render in the browser can differ from the server's HTML (https://github.com/pyreon/pyreon/issues/5474).",
  matches: (p) => /\.[mc]?[jt]sx?$/.test(p),
  transform(source, relPath) {
    if (!source.includes(OLD)) return null
    const ts = loadTs(ID)
    const found = plan(ts, source, relPath)
    if (!found || (found.calls.length === 0 && !found.unused)) return null
    const { sf, calls, unused } = found
    const edits: Edit[] = calls.map((call) => ({ start: call.getStart(sf), end: call.end, text: `${NEW}()()` }))
    const [el] = specifiers(ts, sf, isSource, OLD)
    const added = calls.length > 0 ? addImport(ts, sf, importOf(ts, el!)) : undefined
    if (added) edits.push(added)
    if (unused) edits.push(...removeSpecifier(ts, sf, unused))
    let out = source
    // From the end, so earlier positions stay right. The new import stands where the old one began.
    for (const e of edits.sort((a, b) => b.start - a.start || b.end - a.end)) out = out.slice(0, e.start) + e.text + out.slice(e.end)

    return out
  },
  byHand(source, relPath): ByHand[] {
    if (!/@pyreon\/(ui-core|meta)/.test(source)) return []
    const found = plan(loadTs(ID), source, relPath)
    if (!found) return []
    // One step per line: `const { useMode } = ui` has the name twice.
    const steps = new Map<number, ByHand>()
    for (const { node, reason } of found.byHand) {
      const line = found.sf.getLineAndCharacterOfPosition(node.getStart(found.sf)).line + 1
      if (!steps.has(line)) steps.set(line, { line, message: `${OLD} ${reason}` })
    }

    return [...steps.values()].sort((a, b) => a.line - b.line)
  },
}
