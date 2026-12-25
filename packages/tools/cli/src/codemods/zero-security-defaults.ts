/* oxlint-disable complexity -- one options object, a branch per syntax shape the rewrite must leave alone */
import { type Ctx, isMemberName, moduleOf, parse } from './bindings'
import { declaredBy, walk } from './scope'
import { placeAt, takenFrom } from './taken-from'
import type { Codemod } from './types'

type TS = typeof import('typescript')
type Node = import('typescript').Node
type SourceFile = import('typescript').SourceFile
type ObjectLiteral = import('typescript').ObjectLiteralExpression
type Expression = import('typescript').Expression
type CallExpression = import('typescript').CallExpression
type ImportSpecifier = import('typescript').ImportSpecifier
type Edit = { start: number; end: number; text: string }

/** Each middleware factory the config replaced: where it was imported from and the config key that owns its job. */
const REPLACED = {
  securityHeaders: { from: '@pyreon/zero/cache', key: 'security' },
  compressionMiddleware: { from: '@pyreon/zero/compression', key: 'compression' },
} as const

type Factory = keyof typeof REPLACED

const ID = 'zero-security-defaults'
const NAMES = new Set(Object.keys(REPLACED))
const MODULES = new Set(Object.values(REPLACED).map(({ from }): string => from))

/** Local names of `name` imported from `from` as a value, aliases included, with the specifier each came from. */
function importLocals(ts: TS, sf: SourceFile, from: string, name: string): Map<string, ImportSpecifier> {
  const locals = new Map<string, ImportSpecifier>()
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier)) continue
    if (st.moduleSpecifier.text !== from || st.importClause?.isTypeOnly) continue
    const named = st.importClause?.namedBindings
    if (named === undefined || !ts.isNamedImports(named)) continue
    for (const el of named.elements) {
      if (!el.isTypeOnly && (el.propertyName ?? el.name).text === name) locals.set(el.name.text, el)
    }
  }

  return locals
}

/** The property `name` of an object literal, whatever form it is written in. */
function property(ts: TS, obj: ObjectLiteral, name: string): import('typescript').ObjectLiteralElementLike | undefined {
  return obj.properties.find(
    (p) => p.name !== undefined && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) && p.name.text === name,
  )
}

/** `[start, end)` of `node` with its trailing comma, and its whole line when nothing else is on it. */
function withLine(source: string, start: number, end: number): Edit {
  let to = end
  while (/[ \t]/.test(source[to] ?? '')) to++
  if (source[to] === ',') to++
  else to = end
  while (/[ \t]/.test(source[to] ?? '')) to++
  let from = start
  while (from > 0 && /[ \t]/.test(source[from - 1] as string)) from--
  const ownLine = (from === 0 || source[from - 1] === '\n') && (to >= source.length || /[\r\n]/.test(source[to] as string))
  if (!ownLine) return { start, end: to, text: '' }
  if (source[to] === '\r') to++

  return { start: from, end: Math.min(to + 1, source.length), text: '' }
}

/** Remove `gone` from a comma-separated list, keeping comments and the layout of what stays. */
function removeFromList(source: string, sf: SourceFile, list: readonly Node[], gone: ReadonlySet<Node>): Edit[] {
  const edits: Edit[] = []
  let kept: Node | undefined
  for (const [i, node] of list.entries()) {
    if (!gone.has(node)) {
      kept = node
      continue
    }
    const edit = withLine(source, node.getStart(sf), node.getEnd())
    // The last entries of a one-line list: the comma before them goes instead.
    const isTail = list.slice(i).every((n) => gone.has(n))
    if (isTail && kept !== undefined && /^\s*,[ \t]*$/.test(source.slice(kept.getEnd(), node.getStart(sf)))) {
      edits.push({ start: kept.getEnd(), end: list[list.length - 1]!.getEnd(), text: '' })
      break
    }
    edits.push(edit)
  }

  return edits
}

/** Add `text` as the last property of `obj`, in its own layout (one line, or one property per line). */
function appendProperty(source: string, sf: SourceFile, obj: ObjectLiteral, text: string): Edit {
  const last = obj.properties[obj.properties.length - 1]
  if (last === undefined) return { start: obj.getStart(sf), end: obj.getEnd(), text: `{ ${text} }` }
  const at = last.getEnd()
  const before = source.slice(0, last.getStart(sf))
  const indent = /\n([ \t]*)$/.exec(before)?.[1]

  return { start: at, end: at, text: indent === undefined ? `, ${text}` : `,\n${indent}${text}` }
}

/** Where the file uses what `specifier` imports. An export of it, or a type of it, is a use too. */
function usesOf(ctx: Ctx, specifier: ImportSpecifier): Node[] {
  const uses: Node[] = []
  walk(ctx, (node) => {
    if (!ctx.ts.isIdentifier(node) || node === specifier.name || node.text !== specifier.name.text) return
    if (!isMemberName(ctx.ts, node) && declaredBy(ctx, node) === specifier.name) uses.push(node)
  })

  return uses
}

/** Whether the server around the middleware still needs it: a `createHandler`, or a `createServer` that says `key: false`. */
function isNeeded(ctx: Ctx, node: Node, key: string): boolean {
  const { ts } = ctx
  for (let at = node.parent; at !== undefined; at = at.parent) {
    if (!ts.isCallExpression(at) || !ts.isIdentifier(at.expression)) continue
    const specifier = declaredBy(ctx, at.expression)?.parent
    if (specifier === undefined || !ts.isImportSpecifier(specifier)) continue
    const name = `${moduleOf(ts, specifier.parent.parent.parent.moduleSpecifier)} ${(specifier.propertyName ?? specifier.name).text}`
    if (name === '@pyreon/server createHandler') return true
    if (name !== '@pyreon/zero/server createServer') continue
    const options = at.arguments[0]
    const config = options !== undefined && ts.isObjectLiteralExpression(options) ? property(ts, options, 'config') : undefined
    if (config === undefined || !ts.isPropertyAssignment(config) || !ts.isObjectLiteralExpression(config.initializer)) return false
    const setting = property(ts, config.initializer, key)

    return setting !== undefined && ts.isPropertyAssignment(setting) && setting.initializer.kind === ts.SyntaxKind.FalseKeyword
  }

  return false
}

/**
 * `@pyreon/zero` 0.60 sends the security headers and compresses by default,
 * configured with `zero({ security, compression })`. The `securityHeaders()`
 * and `compressionMiddleware()` entries of `createServer`'s `middleware` list
 * do the same work a second time, which is an error in development.
 *
 * Removes both from an array literal passed to `createServer` (imported from
 * `@pyreon/zero/server`, aliases included). The options of
 * `compressionMiddleware(options)` move to `config.compression`; an empty
 * `middleware` list and imports nothing uses any more go away.
 *
 * Listed by hand, each with its line: a list that is not written inline, a
 * middleware wrapped in `compose(...)`, called by one of the app's own or
 * exported by a route, options that cannot be placed (a spread or a `config`
 * variable), and an app that already has the config key. `createHandler` of
 * `@pyreon/server` has no defaults, and with `security: false` the app sends its
 * own headers: those stay, and are not listed.
 */
export const zeroSecurityDefaults: Codemod = {
  id: ID,
  package: '@pyreon/zero',
  introducedIn: '0.60.0',
  description:
    'Drop `securityHeaders()` and `compressionMiddleware()` from the `createServer` middleware list: zero does both by default. Compression options move to `config.compression`.',
  matches: (p) => /\.[mc]?[jt]sx?$/.test(p),
  transform: (source, relPath) => migrated(source, relPath)?.next ?? null,
  byHand(source, relPath) {
    if (![...MODULES].some((from) => source.includes(from)) || ![...NAMES].some((name) => source.includes(name))) return []
    const plan = migrated(source, relPath)
    const ctx = plan?.ctx ?? parse(ID, source, relPath)
    const isRemoved = (node: Node): boolean => ctx.ts.isCallExpression(node.parent) && plan?.removed.has(node.parent) === true

    return takenFrom(ctx, MODULES, NAMES).flatMap(({ name, node }) => {
      const { key } = REPLACED[name as Factory]
      const places = ctx.ts.isImportSpecifier(node) ? usesOf(ctx, node) : [node]

      return places
        .filter((place) => !isRemoved(place) && !isNeeded(ctx, place, key))
        .map((place) => placeAt(ctx, place, `\`${name}()\`: \`createServer\` does this by default. Remove it and set its options as \`${key}\` in the zero config, or set \`${key}: false\` to keep it. With \`createHandler\` it stays`))
    })
  },
}

/** The rewritten file and the calls it no longer has, `null` when there is nothing the codemod can take out. */
function migrated(source: string, relPath: string): { next: string; removed: ReadonlySet<CallExpression>; ctx: Ctx } | null {
  if (!source.includes('@pyreon/zero/server') || !/\b(?:securityHeaders|compressionMiddleware)\b/.test(source)) return null
  const ctx = parse(ID, source, relPath)
  const { ts, sf } = ctx
  const servers = importLocals(ts, sf, '@pyreon/zero/server', 'createServer')
  const factories = new Map<string, Factory>()
  const specifiers: ImportSpecifier[] = []
  for (const name of Object.keys(REPLACED) as Factory[]) {
    for (const [local, specifier] of importLocals(ts, sf, REPLACED[name].from, name)) {
      factories.set(local, name)
      specifiers.push(specifier)
    }
  }
  if (servers.size === 0 || factories.size === 0) return null

  const edits: Edit[] = []
  const removed = new Set<CallExpression>()

  const migrate = (options: ObjectLiteral): void => {
    const list = property(ts, options, 'middleware')
    if (list === undefined || !ts.isPropertyAssignment(list) || !ts.isArrayLiteralExpression(list.initializer)) return
    const config = property(ts, options, 'config')
    const literal =
      config !== undefined && ts.isPropertyAssignment(config) && ts.isObjectLiteralExpression(config.initializer)
        ? config.initializer
        : undefined
    const entries = list.initializer.elements
    const gone = new Set<CallExpression>()
    const moved: { key: string; value: Expression }[] = []
    for (const name of Object.keys(REPLACED) as Factory[]) {
      const { key } = REPLACED[name]
      if (literal !== undefined && property(ts, literal, key) !== undefined) continue
      const calls = entries.filter(
        (e): e is CallExpression =>
          ts.isCallExpression(e) && ts.isIdentifier(e.expression) && factories.get(e.expression.text) === name,
      )
      const values = calls
        .flatMap((call) => [...call.arguments])
        .filter((arg) => !(ts.isObjectLiteralExpression(arg) && arg.properties.length === 0))
      if (values.length > 0) {
        const spread = options.properties.some((p) => ts.isSpreadAssignment(p))
        const placeable = literal !== undefined || (config === undefined && !spread)
        if (calls.length > 1 || values.length > 1 || ts.isSpreadElement(values[0]!) || !placeable) continue
        moved.push({ key, value: values[0]! })
      }
      for (const call of calls) gone.add(call)
    }
    if (gone.size === 0) return
    for (const node of gone) removed.add(node)
    const added = moved.map(({ key, value }) => `${key}: ${source.slice(value.getStart(sf), value.getEnd())}`)
    const empty = gone.size === entries.length
    if (literal !== undefined) for (const text of added) edits.push(appendProperty(source, sf, literal, text))
    if (added.length > 0 && literal === undefined) {
      const text = `config: { ${added.join(', ')} }`
      const at = list.getStart(sf)
      if (empty) {
        edits.push({ start: at, end: list.getEnd(), text })

        return
      }
      const indent = /\n([ \t]*)$/.exec(source.slice(0, at))?.[1]
      edits.push({ start: at, end: at, text: indent === undefined ? `${text}, ` : `${text},\n${indent}` })
    }
    if (empty) edits.push(...removeFromList(source, sf, options.properties, new Set<Node>([list])))
    else edits.push(...removeFromList(source, sf, entries, gone))
  }

  const visit = (node: Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && servers.has(node.expression.text)) {
      const options = node.arguments[0]
      if (options !== undefined && ts.isObjectLiteralExpression(options)) migrate(options)
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  if (removed.size === 0) return null

  // Names still used after the rewrite. The options that moved are walked: they stay in the file.
  const used = new Set<string>()
  const collect = (node: Node): void => {
    if (ts.isImportDeclaration(node)) return
    if (ts.isIdentifier(node)) used.add(node.text)
    if (ts.isCallExpression(node) && removed.has(node)) return node.arguments.forEach(collect)
    ts.forEachChild(node, collect)
  }
  collect(sf)
  const unused = new Set(specifiers.filter((s) => !used.has(s.name.text)))
  for (const named of new Set([...unused].map((s) => s.parent))) {
    const declaration = named.parent.parent
    if (named.elements.every((e) => unused.has(e)) && named.parent.name === undefined) {
      edits.push(withLine(source, declaration.getStart(sf), declaration.getEnd()))
    } else {
      edits.push(...removeFromList(source, sf, named.elements, unused))
    }
  }

  let out = source
  for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end)

  return { next: out, removed, ctx }
}
