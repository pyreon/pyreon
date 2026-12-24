import { addImport, applyEdits, type Ctx, insert, isDeclared, isMemberName, moduleOf, parse, renameBinding, replace } from './bindings'
import { declaredBy, resolved, scopeOf, walk } from './scope'
import { givesAlways, isNone, isThere } from './search-check'
import type { ByHand, Codemod } from './types'

type Node = import('typescript').Node
type Identifier = import('typescript').Identifier
type ImportSpecifier = import('typescript').ImportSpecifier

const ROUTER = '@pyreon/router'
const OLD = 'validateSearch'
const NEW = 'search'
/** Makes the `search` of a route, in a table and in a route file. */
const DEFINE = 'defineSearch'

/** Router exports that only got a new name. */
const RENAMED = new Map([
  ['useValidatedSearch', 'useSearch'],
  ['lazyValidateSearch', 'lazySearch'],
  ['SearchValidator', 'SearchReader'],
])

/** Router exports whose replacement depends on what the code wants. */
const GONE = new Set(['useSearchParams', 'useTypedSearchParams'])

/** The fields of a route whose function got the text of the address as `query`. */
const LOADERS = new Set(['loader', 'serverLoader', 'loaderKey'])

const isRouteFile = (relPath: string): boolean => /(?:^|\/)routes\//.test(relPath)

/** The file next to a page that holds its server code: the codemod sees one file at a time, so not the page's `search`. */
const isServerSibling = (relPath: string): boolean => isRouteFile(relPath) && /\.server\.[mc]?[jt]sx?$/.test(relPath)

const isLayoutFile = (relPath: string): boolean => isRouteFile(relPath) && /(?:^|\/)_layout\.[mc]?[jt]sx?$/.test(relPath)

/** The named imports of the router, by exported name. */
function routerImports({ ts, sf }: Ctx): ImportSpecifier[] {
  return sf.statements.flatMap((st) => {
    if (!ts.isImportDeclaration(st) || moduleOf(ts, st.moduleSpecifier) !== ROUTER) return []
    const named = st.importClause?.namedBindings

    return named && ts.isNamedImports(named) ? [...named.elements] : []
  })
}

const importedName = (el: ImportSpecifier): string => (el.propertyName ?? el.name).text

/** Does the file know the router? Another library may have objects with a `path` and a `validateSearch`, too. */
const importsRouter = ({ ts, sf }: Ctx): boolean =>
  sf.statements.some((st) => ts.isImportDeclaration(st) && `${moduleOf(ts, st.moduleSpecifier)}/`.startsWith(`${ROUTER}/`))

/** The text of a name: `a`, `'a'` or `['a']`. */
function textOf({ ts }: Ctx, name: Node | undefined): string | undefined {
  const plain = name && ts.isComputedPropertyName(name) ? name.expression : name

  return plain && (ts.isIdentifier(plain) ? plain === name : ts.isStringLiteral(plain)) ? (plain as Identifier).text : undefined
}

/** The name of a property. */
const keyOf = (ctx: Ctx, node: Node): string | undefined => textOf(ctx, (node as { name?: Node }).name)

/** What `{ a }`, `{ a: b }` and `{ 'a': b }` take out of an object. */
const takenOf = (ctx: Ctx, el: import('typescript').BindingElement): string | undefined => textOf(ctx, el.propertyName ?? el.name)

/** Has the file a value of this name at its top level, in any form? */
function isTaken(ctx: Ctx, name: string): boolean {
  const { ts } = ctx
  let taken = false
  walk(ctx, (node) => {
    if (ts.isIdentifier(node) && node.text === name && isDeclared(node) && !isMemberName(ts, node) && scopeOf(ctx, node) === ctx.sf) taken = true
  })

  return taken
}

function isAsync(ctx: Ctx, value: Node): boolean {
  const { ts } = ctx
  const fn = resolved(ctx, value)

  return ts.canHaveModifiers(fn) && ts.getModifiers(fn)?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) === true
}

/** Does `defineSearch` mean something else in this file? Then the codemod cannot write it. */
function hasOwnDefine(ctx: Ctx): boolean {
  const { ts } = ctx
  const isValue = (el: ImportSpecifier): boolean => !el.isTypeOnly && !el.parent.parent.isTypeOnly
  const routers = new Set<Node>(routerImports(ctx).filter((el) => importedName(el) === DEFINE && el.name.text === DEFINE && isValue(el)))
  let own = false
  walk(ctx, (node) => {
    if (ts.isIdentifier(node) && node.text === DEFINE && isDeclared(node) && !isMemberName(ts, node) && !routers.has(node.parent)) own = true
  })

  return own
}

const OWN_DEFINE = `\`${DEFINE}\` means something else in this file: import the one of ${ROUTER} under another name, and write \`${NEW}: ${DEFINE}(…)\` with it`
const ASYNC = `a \`${NEW}\` is synchronous, and this \`${OLD}\` is not: do the async part in the loader, and give the rest to \`${DEFINE}\``

const REFUSES = `an address this check refuses is not found now. It refuses every key when it throws or gives no object, and then the page is there only when it takes the empty search: see that it does, give the keys defaults, and pass the schema itself`
const REMOVE = `there is no check here: remove this \`${OLD}\``
const MAYBE = `there may be no check here, and the page of a \`${DEFINE}(undefined)\` is never found`
const MERGED = `the \`${NEW}\` of a layout and of the page in it are read together now: \`useSearch()\` gives the keys of both, those of the page over those of the layout`

type RouteObject = import('typescript').ObjectLiteralExpression
type RouteField = import('typescript').ObjectLiteralElementLike

/** Is `value` what `lazyValidateSearch()` gave? `lazySearch()` gives the value a route takes. */
const isLazyCall = (ctx: Ctx, value: Node): boolean =>
  ctx.ts.isCallExpression(value) &&
  routerImports(ctx).some((el) => importedName(el) === 'lazyValidateSearch' && el.name.text === value.expression.getText())

/** The check that `field` holds. */
function checkOf({ ts }: Ctx, field: RouteField): Node {
  if (ts.isPropertyAssignment(field)) return field.initializer

  return ts.isShorthandPropertyAssignment(field) ? field.name : field
}

/** A method that is no longer one inside of `defineSearch(function …)`, an accessor or a generator. */
function isOwnMethod({ ts }: Ctx, field: RouteField): boolean {
  if (ts.isAccessor(field)) return true
  let own = ts.isMethodDeclaration(field) && field.asteriskToken !== undefined
  const visit = (node: Node): void => {
    if (node.kind === ts.SyntaxKind.ThisKeyword || node.kind === ts.SyntaxKind.SuperKeyword) own = true
    ts.forEachChild(node, visit)
  }
  if (ts.isMethodDeclaration(field)) visit(field)

  return own
}

/**
 * Why the `validateSearch` of `object` stays as it is, `null` when it becomes
 * `search: defineSearch(…)`. A route written by hand is an object with a
 * `path` in a file that imports the router.
 */
function whyFieldStays(ctx: Ctx, object: RouteObject, ownDefine: boolean): string | null {
  const field = object.properties.find((p) => keyOf(ctx, p) === OLD)
  if (!field) return null
  const keys = object.properties.map((p) => keyOf(ctx, p))
  if (!keys.includes('path') || !importsRouter(ctx)) return `if this is a route: its \`${OLD}\` is \`${NEW}: ${DEFINE}(…)\` now, with \`${DEFINE}\` of ${ROUTER}`
  if (keys.includes(NEW)) return `this object has a \`${NEW}\` and a \`${OLD}\`: the router reads only \`${NEW}\``
  const value = checkOf(ctx, field)
  if (isNone(ctx, value)) return REMOVE
  if (isAsync(ctx, value)) return ASYNC
  if (!isThere(ctx, value)) return `${MAYBE}: write \`...(check && { ${NEW}: ${DEFINE}(check) })\``
  if (isOwnMethod(ctx, field)) return `write this one as a field, without \`this\` and \`super\`: \`${NEW}: ${DEFINE}((raw) => …)\``

  return ownDefine && !isLazyCall(ctx, value) ? OWN_DEFINE : null
}

/** The objects of the file with a `validateSearch`, and why it stays (`null`: it does not). */
function fields(ctx: Ctx): { object: RouteObject; stays: string | null }[] {
  const found: { object: RouteObject; stays: string | null }[] = []
  const ownDefine = hasOwnDefine(ctx)
  walk(ctx, (node) => {
    if (ctx.ts.isObjectLiteralExpression(node) && node.properties.some((p) => keyOf(ctx, p) === OLD)) {
      found.push({ object: node, stays: whyFieldStays(ctx, node, ownDefine) })
    }
  })

  return found
}

/** The field of a route written by hand: `validateSearch: check` is `search: defineSearch(check)`. Is `defineSearch` used? */
function renameField(ctx: Ctx, route: RouteObject): boolean {
  const { ts } = ctx
  let defines = false
  for (const p of route.properties) {
    if (keyOf(ctx, p) !== OLD || !p.name) continue
    if (ts.isShorthandPropertyAssignment(p)) replace(ctx, p.name, `${NEW}: ${DEFINE}(${OLD})`)
    else if (ts.isMethodDeclaration(p)) {
      replace(ctx, p.name, `${NEW}: ${DEFINE}(function `)
      insert(ctx, p.getEnd(), ')')
    } else if (ts.isPropertyAssignment(p)) {
      replace(ctx, p.name, NEW)
      if (isLazyCall(ctx, p.initializer)) continue
      insert(ctx, p.initializer.getStart(ctx.sf), `${DEFINE}(`)
      insert(ctx, p.initializer.getEnd(), ')')
    } else continue
    defines = true
  }

  return defines
}

interface Exported {
  name: Identifier
  exported: Node
  statement: Node
  /** The value of `export const validateSearch = …`; none for a function. */
  value?: Node
  /** A constant without a type. */
  plain: boolean
  /** The statement exports other names too. */
  shared: boolean
  /** A function with overloads: several statements, one name. */
  overloaded: boolean
}

/** The keyword `export` in front of a statement that exports under its own name, not as `default`. */
function exportKeyword({ ts }: Ctx, st: Node): Node | undefined {
  const modifiers = (ts.canHaveModifiers(st) && ts.getModifiers(st)) || []

  return modifiers.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword) ? undefined : modifiers.find((m) => m.kind === ts.SyntaxKind.ExportKeyword)
}

/** The top-level declaration `export const validateSearch` / `export function validateSearch`. */
function exportedDeclaration(ctx: Ctx): Exported | null {
  const { ts, sf } = ctx
  const overloaded = sf.statements.filter((st) => ts.isFunctionDeclaration(st) && st.name?.text === OLD).length > 1
  for (const st of sf.statements) {
    const exported = exportKeyword(ctx, st)
    if (!exported) continue
    if (ts.isFunctionDeclaration(st) && st.name?.text === OLD) return { name: st.name, exported, statement: st, plain: false, shared: false, overloaded }
    if (!ts.isVariableStatement(st)) continue
    const { declarations } = st.declarationList
    for (const { name, initializer, type } of declarations) {
      if (ts.isIdentifier(name) && name.text === OLD && initializer) {
        return { name, exported, statement: st, value: initializer, plain: type === undefined, shared: declarations.length > 1, overloaded }
      }
    }
  }

  return null
}

type ExportedName = import('typescript').ExportSpecifier | import('typescript').NamespaceExport

/** `export { validateSearch }`, from here or from another module, and `export * as validateSearch from`. */
const exportSpecifiers = ({ ts, sf }: Ctx, name: string): ExportedName[] =>
  sf.statements.flatMap((st): ExportedName[] => {
    const clause = ts.isExportDeclaration(st) ? st.exportClause : undefined
    const names = !clause ? [] : ts.isNamedExports(clause) ? [...clause.elements] : [clause]

    return names.filter((el) => el.name.text === name)
  })

/** The exports `validateSearch` of a file that hold no value of its own: `export { … }`, `export const { validateSearch } = rules`. */
function exportsElsewhere(ctx: Ctx): Node[] {
  const { ts, sf } = ctx
  const patterns = sf.statements.flatMap((st) => (ts.isVariableStatement(st) && exportKeyword(ctx, st) ? st.declarationList.declarations.map((d) => d.name) : []))
  const parts = patterns.flatMap((name) => (ts.isObjectBindingPattern(name) ? name.elements.filter((el) => el.name.getText() === OLD) : []))

  return [...exportSpecifiers(ctx, OLD), ...parts]
}

/** Why the export of a route file stays as it is, `null` when it becomes `search`. */
function whyExportStays(ctx: Ctx, declared: Exported): string | null {
  if (isTaken(ctx, NEW) || exportSpecifiers(ctx, NEW).length > 0) {
    return `\`${NEW}\` means something else in this file: rename that, then write \`export const ${NEW} = ${DEFINE}(${OLD})\``
  }
  const check = declared.value ?? declared.statement
  if (isNone(ctx, check)) return REMOVE
  if (declared.shared) return `give \`${OLD}\` a statement of its own, then write \`export const ${NEW} = ${DEFINE}(…)\``
  if (isAsync(ctx, check)) return ASYNC
  if (!isThere(ctx, check)) return `${MAYBE}: write \`export const ${NEW} = ${DEFINE}(…)\` with one that is always there`
  if (declared.overloaded) return `\`${OLD}\` has overloads: take \`export\` off each, and write \`export const ${NEW} = ${DEFINE}(${OLD})\` after the last`

  return hasOwnDefine(ctx) ? OWN_DEFINE : null
}

/** Add `code` as a statement of its own after `statement`, behind a comment at the end of its line. */
function insertAfter({ ts, sf, edits }: Ctx, statement: Node, code: string): void {
  const { text } = sf
  const at = ts.getTrailingCommentRanges(text, statement.getEnd())?.at(-1)?.end ?? statement.getEnd()
  const next = sf.statements[sf.statements.findIndex((st) => st === statement) + 1]
  const start = next?.getStart(sf) ?? text.length
  // Without a semicolon a line that starts with one of these goes on with the one before it.
  const ends = text[statement.getEnd() - 1] === ';' || /[([`+\-*/.,<]/.test(text[start] ?? '')
  const goesOn = next !== undefined && !text.slice(at, start).includes('\n')
  edits.push({ start: at, end: at, text: `\n${code}${ends ? ';' : ''}${goesOn ? '\n' : ''}` })
}

/**
 * The route file's own export. Nothing else uses it: `export const search =
 * defineSearch(…)`. Something does, or it is a function or has a type: that
 * stays, under its name, and `search` is made of it. Is `defineSearch` used?
 */
function defineRouteExport(ctx: Ctx): boolean {
  const { ts, sf } = ctx
  const declared = exportedDeclaration(ctx)
  if (!declared || whyExportStays(ctx, declared) !== null) return false
  let used = false
  walk(ctx, (node) => {
    if (ts.isIdentifier(node) && node.text === OLD && node !== declared.name && !isMemberName(ts, node)) used = true
  })
  if (declared.value && declared.plain && !used) {
    replace(ctx, declared.name, NEW)
    if (isLazyCall(ctx, declared.value)) return false
    insert(ctx, declared.value.getStart(sf), `${DEFINE}(`)
    insert(ctx, declared.value.getEnd(), ')')

    return true
  }
  const end = declared.exported.getEnd()
  ctx.edits.push({ start: declared.exported.getStart(sf), end: end + /^\s*/.exec(sf.text.slice(end))![0].length, text: '' })
  insertAfter(ctx, declared.statement, `export const ${NEW} = ${DEFINE}(${OLD})`)

  return true
}

/** What the function `node` does with its first parameter, the context of a loader: where it reads `query`, and where it hands the context on. */
function contextUses(ctx: Ctx, node: Node): { query: Node[]; handedOn: Node[] } {
  const { ts } = ctx
  const uses = { query: [] as Node[], handedOn: [] as Node[] }
  const param = ts.isFunctionLike(node) ? node.parameters[0]?.name : undefined
  const take = (pattern: import('typescript').ObjectBindingPattern): void => {
    for (const el of pattern.elements) {
      if (el.dotDotDotToken) uses.handedOn.push(el)
      else if (takenOf(ctx, el) === 'query') uses.query.push(el)
    }
  }
  const see = (id: Identifier): void => {
    const { parent } = id
    if (ts.isVariableDeclaration(parent) && ts.isObjectBindingPattern(parent.name)) return take(parent.name)
    const isRead = (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) && parent.expression === id
    const key = !isRead ? undefined : ts.isPropertyAccessExpression(parent) ? parent.name.text : textOf(ctx, parent.argumentExpression)
    if (key === 'query') uses.query.push(parent)
    // `ctx[name]`: any of its fields.
    else if (key === undefined || (ts.isElementAccessExpression(parent) && ts.isIdentifier(parent.argumentExpression))) uses.handedOn.push(id)
  }
  const visit = (n: Node, name: string): void => {
    // A function in it with a parameter of that name means its own.
    if (n !== node && ts.isFunctionLike(n) && n.parameters.some((p) => p.name.getText() === name)) return
    if (ts.isIdentifier(n) && n.text === name && !isDeclared(n) && !isMemberName(ts, n)) see(n)
    ts.forEachChild(n, (child) => visit(child, name))
  }
  if (param && ts.isObjectBindingPattern(param)) take(param)
  if (param && ts.isIdentifier(param) && 'body' in node && node.body) visit(node.body as Node, param.text)

  return uses
}

/** The loader functions of a route file. */
function loadersOfFile(ctx: Ctx): Node[] {
  const { ts, sf } = ctx
  const found: Node[] = []
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st) && LOADERS.has(st.name?.text ?? '')) found.push(st)
    if (!ts.isVariableStatement(st)) continue
    for (const { name, initializer } of st.declarationList.declarations) {
      if (ts.isIdentifier(name) && LOADERS.has(name.text) && initializer) found.push(resolved(ctx, initializer))
    }
  }
  for (const name of LOADERS) {
    for (const el of exportSpecifiers(ctx, name)) {
      const local = ts.isExportSpecifier(el) ? (el.propertyName ?? el.name) : el.name
      found.push(ts.isIdentifier(local) && declaredBy(ctx, local) ? resolved(ctx, local) : el)
    }
  }

  return found
}

/** The loader functions of the routes in this file that declare a `validateSearch`: the value, or the name of one from elsewhere. */
function loadersWithSearch(ctx: Ctx, relPath: string): Node[] {
  const { ts } = ctx
  const declares = isRouteFile(relPath) && (exportedDeclaration(ctx) || exportsElsewhere(ctx).length > 0)
  const found = new Set<Node>(declares ? loadersOfFile(ctx) : [])
  for (const { object } of importsRouter(ctx) ? fields(ctx) : []) {
    for (const p of object.properties) {
      if (!LOADERS.has(keyOf(ctx, p) ?? '')) continue
      if (ts.isPropertyAssignment(p)) found.add(resolved(ctx, p.initializer))
      else found.add(ts.isShorthandPropertyAssignment(p) ? resolved(ctx, p.name) : p)
    }
  }

  return [...found]
}

/** Is `callee` the `defineSearch` or the `lazySearch` of the router, under any name? */
const makesSearch = (ctx: Ctx, callee: Node): boolean =>
  /^(?:\w+\.)?(?:defineSearch|lazySearch)$/.test(callee.getText()) ||
  routerImports(ctx).some((el) => el.name.text === callee.getText() && /^(?:defineSearch|lazySearch)$/.test(importedName(el)))

/** An export `search` of a route file that `defineSearch` did not make: the name has a meaning now. */
function otherSearchExport(ctx: Ctx): Node | null {
  const { ts, sf } = ctx
  for (const st of sf.statements) {
    if (!exportKeyword(ctx, st)) continue
    if (ts.isFunctionDeclaration(st) && st.name?.text === NEW) return st.name
    if (!ts.isVariableStatement(st)) continue
    for (const { name, initializer } of st.declarationList.declarations) {
      if (!ts.isIdentifier(name) || name.text !== NEW) continue

      return initializer && ts.isCallExpression(initializer) && makesSearch(ctx, initializer.expression) ? null : name
    }
  }

  return exportSpecifiers(ctx, NEW)[0] ?? null
}

/** Where this file reads the `validateSearch` of another module, or of a route: `m.validateSearch`, `m['validateSearch']`, `import { validateSearch }`, `({ validateSearch }) => …`. */
function readElsewhere(ctx: Ctx): Node[] {
  const { ts } = ctx
  const found: Node[] = []
  walk(ctx, (node) => {
    if (ts.isPropertyAccessExpression(node) && node.name.text === OLD) found.push(node.name)
    if (ts.isImportSpecifier(node) && importedName(node) === OLD) found.push(node)
    if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent) && takenOf(ctx, node) === OLD) found.push(node)
    if (ts.isStringLiteral(node) && node.text === OLD && (ts.isElementAccessExpression(node.parent) || ts.isLiteralTypeNode(node.parent))) found.push(node)
  })

  return found
}

/** The routes of a table whose `children` have a `validateSearch`, too. */
const nestedChecks = (ctx: Ctx): Node[] => {
  const objects = new Set<Node>(fields(ctx).flatMap(({ object, stays }) => (stays === null ? [object] : [])))
  const above = (node: Node): Node | undefined => (node.parent === undefined || objects.has(node.parent) ? node.parent : above(node.parent))

  return [...objects].filter((object) => above(object) !== undefined)
}

const LOADER_GETS = `a route with a \`${NEW}\` gives its loader the checked \`${NEW}\`, not \`query\``

/** The names of the router that are written without an import of their own: `R.useSearchParams`, `export { … } from`. */
function otherNames(ctx: Ctx): { node: Node; name: string }[] {
  const { ts, sf } = ctx
  const found: { node: Node; name: string }[] = []
  const spaces = new Set<string>()
  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st) && moduleOf(ts, st.moduleSpecifier) === ROUTER) {
      const named = st.importClause?.namedBindings
      if (named && ts.isNamespaceImport(named)) spaces.add(named.name.text)
    }
    if (ts.isExportDeclaration(st) && moduleOf(ts, st.moduleSpecifier) === ROUTER && st.exportClause && ts.isNamedExports(st.exportClause)) {
      for (const el of st.exportClause.elements) found.push({ node: el, name: (el.propertyName ?? el.name).text })
    }
  }
  walk(ctx, (node) => {
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && spaces.has(node.expression.text)) found.push({ node, name: node.name.text })
    if (ts.isQualifiedName(node) && ts.isIdentifier(node.left) && spaces.has(node.left.text)) found.push({ node, name: node.right.text })
  })

  return found.filter(({ name }) => RENAMED.has(name) || GONE.has(name))
}

/** Says `message` about the line of `node`. */
type Say = (node: Node, message: string) => void

/** The names of the router that are gone, or that the codemod cannot rename. */
function sayNames(ctx: Ctx, say: Say): void {
  const { ts } = ctx
  const gone = new Map(routerImports(ctx).filter((el) => GONE.has(importedName(el))).map((el) => [el.name.text, importedName(el)]))
  walk(ctx, (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && gone.has(node.expression.text)) say(node, goneNote(gone.get(node.expression.text)!))
  })
  for (const { node, name } of otherNames(ctx)) say(node, GONE.has(name) ? goneNote(name) : `\`${name}\` is \`${RENAMED.get(name)}\` now`)
}

/** The routes written by hand. */
function sayFields(ctx: Ctx, say: Say): void {
  for (const { object, stays } of fields(ctx)) {
    const field = object.properties.find((p) => keyOf(ctx, p) === OLD)!
    if (stays !== null) say(field, stays)
    else if (!givesAlways(ctx, checkOf(ctx, field))) say(field, REFUSES)
  }
  for (const child of nestedChecks(ctx)) say(child, MERGED)
}

/** The exports of a route file. */
function sayExports(ctx: Ctx, relPath: string, say: Say): void {
  const declared = exportedDeclaration(ctx)
  const other = declared ? null : otherSearchExport(ctx)
  if (declared) {
    const stays = whyExportStays(ctx, declared)
    if (stays !== null) say(declared.name, stays)
    else if (!givesAlways(ctx, declared.value ?? declared.statement)) say(declared.name, REFUSES)
    if (isLayoutFile(relPath)) say(declared.name, MERGED)
  }
  if (other) say(other, `the export \`${NEW}\` of a route file is the check of its address now, and only \`${DEFINE}(…)\` makes one: give this another name, or make it with \`${DEFINE}\``)
  for (const el of exportsElsewhere(ctx)) {
    say(el, `the export \`${OLD}\` of a route file is \`${NEW}\` now, and \`${DEFINE}\` makes it: import the schema when it is from another file, and write \`export const ${NEW} = ${DEFINE}(…)\``)
  }
}

/** The loaders that read `query`, or may do so. */
function sayLoaders(ctx: Ctx, relPath: string, say: Say): void {
  const loaders = loadersWithSearch(ctx, relPath)
  for (const loader of loaders) {
    const { query, handedOn } = contextUses(ctx, loader)
    for (const read of query) say(read, `${LOADER_GETS}: read the value from \`${NEW}\``)
    for (const use of handedOn) say(use, `${LOADER_GETS}: see that what gets the context from here reads \`${NEW}\``)
    if (!ctx.ts.isFunctionLike(loader)) say(loader, `${LOADER_GETS}: see that this one reads \`${NEW}\``)
  }
  for (const loader of isServerSibling(relPath) ? loadersOfFile(ctx) : []) {
    if (loaders.includes(loader)) continue
    for (const read of contextUses(ctx, loader).query) say(read, `${LOADER_GETS}: when the page next to this file has one, read the value from it`)
  }
}

const goneNote = (name: string): string =>
  `\`${name}\` is gone: declare the keys with their defaults in the \`search\` of the route, read them with \`useSearch()\` and write them with \`useUrlState(search)\` of @pyreon/url-state`

/**
 * 0.60 has one way to read the address, the `search` of a route, and one way
 * to write a key of it, a URL cell.
 *
 * - The field `validateSearch: check` of a route written by hand (an object
 *   with a `path`, in a file that imports the router) becomes `search:
 *   defineSearch(check)`, and so does the export of a route file: `export
 *   const search = defineSearch(…)`. Used in the file, it keeps its name, and
 *   `search` is made of it.
 * - `useValidatedSearch` becomes `useSearch`, `lazyValidateSearch` becomes
 *   `lazySearch`, the type `SearchValidator` becomes `SearchReader`.
 *
 * Left with a note: `useSearchParams` and `useTypedSearchParams` (the types
 * and defaults belong into the `search` of the route), a loader that reads
 * `query` or hands its context on, on a route with a `search`, and every
 * `validateSearch` that cannot be told to be a route's, is async, has
 * overloads, is re-exported, is `undefined` or may be, or stands in a file
 * where `search` or `defineSearch` means something else. Changed, with a
 * note: a check that is not known to give an object at every address, and one
 * of a layout or of a route in another one.
 */
export const routerSearch: Codemod = {
  id: 'router-search',
  package: ROUTER,
  alsoMigrates: ['@pyreon/zero'],
  introducedIn: '0.60.0',
  description:
    'The search of a route: `validateSearch` becomes `search: defineSearch(…)`, the export of a route file `export const search = defineSearch(…)`, `useValidatedSearch` becomes `useSearch`, `lazyValidateSearch` becomes `lazySearch`.',
  matches: (p) => /\.[mc]?[jt]sx?$/.test(p),
  transform(source, relPath) {
    if (!/validateSearch|useValidatedSearch|lazyValidateSearch|SearchValidator/.test(source)) return null
    const ctx = parse('router-search', source, relPath)
    for (const el of routerImports(ctx)) {
      const next = RENAMED.get(importedName(el))
      if (next === undefined) continue
      if (el.propertyName) replace(ctx, el.propertyName, next)
      else renameBinding(ctx, el, el.name.text, next)
    }
    let defines = false
    for (const { object, stays } of fields(ctx)) if (stays === null && renameField(ctx, object)) defines = true
    if (isRouteFile(relPath) && defineRouteExport(ctx)) defines = true
    if (defines) addImport(ctx, ROUTER, DEFINE)

    return applyEdits(ctx, source)
  },
  byHand(source, relPath) {
    const about = /useSearchParams|useTypedSearchParams|validateSearch|useValidatedSearch|SearchValidator/i.test(source)
    if (!about && !(isRouteFile(relPath) && /\bsearch\b/.test(source)) && !(isServerSibling(relPath) && /\bquery\b/.test(source))) return []
    const ctx = parse('router-search', source, relPath)
    const places: ByHand[] = []
    const say: Say = (node, message) => {
      places.push({ line: ctx.sf.getLineAndCharacterOfPosition(node.getStart(ctx.sf)).line + 1, message })
    }
    sayNames(ctx, say)
    sayFields(ctx, say)
    if (isRouteFile(relPath)) sayExports(ctx, relPath, say)
    const own = isRouteFile(relPath) ? exportsElsewhere(ctx) : []
    for (const read of readElsewhere(ctx)) {
      if (!own.includes(read)) say(read, `a route file exports \`${NEW}\` in place of \`${OLD}\` now, and a route has the field \`${NEW}\`: when this is one of the two, read \`${NEW}\``)
    }
    sayLoaders(ctx, relPath, say)

    return places.sort((a, b) => a.line - b.line)
  },
}
