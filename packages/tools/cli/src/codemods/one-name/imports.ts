import type ts from 'typescript'
import type { Exported } from './declarations'
import { type Name, nowCalled, Places } from './places'

/** Imports, exports, and the other places that name a module: `import()`, a mock, `declare module`. */
export class Imports extends Places {
  // ---- imports and exports -------------------------------------------------------------------------------------------

  protected visitModule(call: ts.CallExpression): void {
    const text = call.arguments[0]
    if (text === undefined || !this.ts.isStringLiteralLike(text)) return
    const to = this.modules.get(text.text)
    if (to) this.replaceText(text, to)
  }

  /** The object a mocked `@pyreon` module is replaced by: no type says what its names are. */
  protected visitMock(call: ts.CallExpression): void {
    const { ts } = this
    const [path, ...given] = call.arguments
    if (this.input.link || path === undefined || !ts.isStringLiteralLike(path) || !ts.isPropertyAccessExpression(call.expression) || !/mock$/i.test(call.expression.name.text)) return
    const pkg = /^@pyreon\/[^/]+/.exec(path.text)?.[0]
    if (pkg === undefined) return
    const visit = (n: ts.Node): void => {
      const key = ts.isObjectLiteralElementLike(n) ? n.name : undefined
      if (key && (ts.isIdentifier(key) || ts.isStringLiteralLike(key))) this.leaveMocked(pkg, key)
      n.forEachChild(visit)
    }
    for (const g of given) visit(g)
  }

  protected leaveMocked(pkg: string, key: Name): void {
    const exported = this.exports.get(`${pkg}|${key.text}`)
    const names = exported ? [`\`${exported.to}\`${exported.toPkg ? ` of \`${exported.toPkg}\`` : ''} now`] : [...new Set(this.changesOf(pkg, key.text).map(nowCalled))]
    if (names.length > 0) this.leave(key, `\`${key.text}\` in the mock of ${pkg} is ${names.join(' or ')}`)
  }

  /** `import('@pyreon/zero/theme').Theme`. */
  protected visitImportType(node: ts.ImportTypeNode): void {
    const { ts } = this
    const path = ts.isLiteralTypeNode(node.argument) ? node.argument.literal : undefined
    if (path === undefined || !ts.isStringLiteral(path)) return
    const name = node.qualifier && ts.isIdentifier(node.qualifier) ? node.qualifier : undefined
    const isOwn = name !== undefined && this.isOwnName(this.checker.getSymbolAtLocation(path), name.text)
    const change = name === undefined || isOwn || !this.words.has(name.text) ? undefined : this.exportHit(this.checker.getSymbolAtLocation(name))
    if (change && name) this.replace(name, change.to)
    const to = change?.toPkg ?? this.modules.get(path.text)
    if (to) this.replaceText(path, to)
    if (change?.hint && name) this.leave(name, `\`${change.from}\` is \`${change.to}\` now, which ${change.hint}`)
  }

  /** `declare module '@pyreon/…' { … }`: what it adds to can have another name or place. */
  protected visitAugmentation(node: ts.ModuleDeclaration): void {
    const { ts } = this
    if (!ts.isStringLiteral(node.name)) return
    const pkg = /^@pyreon\/[^/]+/.exec(node.name.text)?.[0]
    if (pkg === undefined) return
    const to = this.modules.get(node.name.text)
    if (to) this.leave(node.name, `\`${node.name.text}\` is \`${to}\` now: declare the additions for that one`)
    if (node.body === undefined || !ts.isModuleBlock(node.body)) return
    for (const s of node.body.statements) {
      const name = ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s) ? s.name : undefined
      const change = name && this.exports.get(`${pkg}|${name.text}`)
      if (change) this.leave(name!, `\`${change.from}\` is \`${change.to}\` of \`${change.toPkg ?? change.pkg}\` now: declare the additions for that one`)
    }
  }

  protected renameImports(sf: ts.SourceFile): void {
    const { ts } = this
    const moved = new Map<string, Set<string>>()
    for (const statement of sf.statements) {
      if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue
      const from = statement.moduleSpecifier
      if (from && ts.isStringLiteral(from) && this.modules.has(from.text)) this.replaceText(from, this.modules.get(from.text)!)
      if (ts.isImportDeclaration(statement)) this.renameImport(statement, moved)
      else this.renameReexport(statement)
    }
    if (this.input.link) this.dropMovedTypes(sf, moved)
    this.addImports(sf, moved)
  }

  protected renameReexport(statement: ts.ExportDeclaration): void {
    const { ts } = this
    if (statement.exportClause === undefined || !ts.isNamedExports(statement.exportClause)) return
    const gone = new Set<ts.ExportSpecifier>()
    for (const spec of statement.exportClause.elements) {
      const source = spec.propertyName ?? spec.name
      if (!this.words.has(source.text)) continue
      if (statement.moduleSpecifier && this.isOwnName(this.checker.getSymbolAtLocation(statement.moduleSpecifier), source.text)) continue
      const change = this.exportHit(statement.moduleSpecifier ? this.checker.getSymbolAtLocation(source) : this.checker.getExportSpecifierLocalTargetSymbol(spec))
      if (change === undefined) continue
      if (this.isMovedAway(change)) gone.add(spec)
      // `renameImported` has the names that the file imports first.
      else if (statement.moduleSpecifier === undefined) continue
      else if (change.toPkg) this.leave(spec, `\`${change.from}\` is \`${change.to}\` of \`${change.toPkg}\` now: export it from there`)
      else if (this.input.link) this.replace(source, change.to)
      // The app's own name stays: other files import it.
      else this.replace(source, spec.propertyName ? change.to : `${change.to} as ${source.text}`)
    }
    // `export {}` has nothing to drop and stays: it makes the file a module.
    if (gone.size === 0) return
    if (gone.size === statement.exportClause.elements.length) this.dropStatement(statement)
    else this.dropElements(statement.exportClause.elements, gone)
  }

  /** A type this repository has once from now on: a package that had its own no longer exports it. */
  protected isMovedAway(change: Exported | undefined): boolean {
    return this.input.link === true && change?.toPkg !== undefined && isTypeName(change.from)
  }

  protected dropElements<T extends ts.Node>(elements: readonly T[], gone: ReadonlySet<T>): void {
    const kept = elements.findLastIndex((e) => !gone.has(e))
    elements.forEach((e, i) => {
      if (gone.has(e) && i < kept) this.edits.push({ start: e.getStart(this.file), end: elements[i + 1]!.getStart(this.file), text: '' })
    })
    const last = elements.at(-1)
    // The end of the list goes with the comma before it.
    if (last && gone.has(last)) this.edits.push({ start: kept === -1 ? elements[0]!.getStart(this.file) : elements[kept]!.getEnd(), end: last.getEnd(), text: '' })
  }

  protected dropStatement(statement: ts.Node): void {
    const { text } = this.file
    const comments = (statement as { jsDoc?: readonly ts.Node[] }).jsDoc
    let end = statement.getEnd()
    if (text[end] === ';') end++
    while (text[end] === '\n' || text[end] === '\r') end++
    this.edits.push({ start: comments?.[0]?.getStart(this.file) ?? statement.getStart(this.file), end, text: '' })
  }

  /** This repository declares a type that another package owns: the declaration goes, its uses in the file read the other one. */
  protected dropMovedTypes(sf: ts.SourceFile, moved: Map<string, Set<string>>): void {
    const { ts } = this
    for (const statement of sf.statements) {
      if (!ts.isTypeAliasDeclaration(statement) && !ts.isInterfaceDeclaration(statement)) continue
      const change = this.exportOf(statement, statement.name.text)
      if (change?.toPkg === undefined) continue
      const symbol = this.checker.getSymbolAtLocation(statement.name)
      const name = this.importedAs(change) ?? change.to
      let uses = 0
      const visit = (n: ts.Node): void => {
        if (n === statement) return
        if (ts.isIdentifier(n) && n.text === change.from && this.checker.getSymbolAtLocation(n) === symbol) {
          this.replace(n, name)
          uses++
        }
        n.forEachChild(visit)
      }
      sf.forEachChild(visit)
      this.dropStatement(statement)
      if (uses > 0 && this.importedAs(change) === undefined) moved.set(change.toPkg, (moved.get(change.toPkg) ?? new Set()).add(change.to))
    }
  }

  protected renameImport(statement: ts.ImportDeclaration, moved: Map<string, Set<string>>): void {
    const { ts } = this
    const named = statement.importClause?.namedBindings
    if (named === undefined || !ts.isNamedImports(named)) return
    const gone = new Set<ts.ImportSpecifier>()
    for (const spec of named.elements) {
      const source = spec.propertyName ?? spec.name
      if (!this.words.has(source.text)) continue
      if (this.isOwnName(this.checker.getSymbolAtLocation(statement.moduleSpecifier), source.text)) continue
      const change = this.exportHit(this.checker.getSymbolAtLocation(spec.name))
      if (change === undefined || source.text !== change.from) continue
      if (this.renameImported(spec, change, moved)) gone.add(spec)
      if (change.hint) this.leave(spec, `\`${change.from}\` is \`${change.to}\` now, which ${change.hint}`)
    }
    if (gone.size > 0) this.dropSpecifiers(statement, named, gone)
  }

  /** Rename one imported name and its uses in this file; `true` when it has to leave this import. */
  protected renameImported(spec: ts.ImportSpecifier, change: Exported, moved: Map<string, Set<string>>): boolean {
    const target = this.importedAs(change)
    const local = spec.name.text
    const free = spec.propertyName === undefined && (target !== undefined || !new RegExp(`(?<![\\w$.])${change.to}(?![\\w$])`).test(this.file.text))
    const name = target ?? (free ? change.to : local)
    const before = this.edits.length
    if (name !== local) this.renameUses(spec, name)
    // The file only passed the type on, and it no longer does.
    if (this.isMovedAway(change) && name !== local && this.edits.length === before) return true
    if (change.toPkg === undefined && target === undefined) {
      this.replace(spec.propertyName ?? spec.name, name === change.to ? change.to : spec.propertyName ? change.to : `${change.to} as ${local}`)

      return false
    }
    if (change.toPkg && target === undefined) {
      const names = moved.get(change.toPkg) ?? new Set()
      moved.set(change.toPkg, names.add(name === change.to ? change.to : `${change.to} as ${local}`))
    }

    return true
  }

  /** The local name of the new export when the file imports it already. */
  protected importedAs(change: Exported): string | undefined {
    const { ts } = this
    for (const s of this.file.statements) {
      if (!ts.isImportDeclaration(s) || !ts.isStringLiteral(s.moduleSpecifier) || s.moduleSpecifier.text !== (change.toPkg ?? change.pkg)) continue
      const named = s.importClause?.namedBindings
      if (named === undefined || !ts.isNamedImports(named)) continue
      const spec = named.elements.find((e) => (e.propertyName ?? e.name).text === change.to)
      if (spec) return spec.name.text
    }

    return undefined
  }

  protected renameUses(spec: ts.ImportSpecifier, name: string): void {
    const { ts } = this
    const symbol = this.checker.getSymbolAtLocation(spec.name)
    const visit = (n: ts.Node): void => {
      if (n === spec) return
      if (ts.isIdentifier(n) && n.text === spec.name.text) this.renameUse(n, symbol, name)
      n.forEachChild(visit)
    }
    this.file.forEachChild(visit)
  }

  protected renameUse(id: ts.Identifier, symbol: ts.Symbol | undefined, name: string): void {
    const { ts } = this
    const p = id.parent
    if (ts.isShorthandPropertyAssignment(p)) {
      if (this.checker.getShorthandAssignmentValueSymbol(p) === symbol) this.replace(id, `${id.text}: ${name}`)

      return
    }
    if (ts.isExportSpecifier(p)) {
      if (this.isMovedAway(this.exportHit(symbol))) return
      if (p.propertyName === undefined && this.checker.getExportSpecifierLocalTargetSymbol(p) === symbol) this.replace(id, `${name} as ${id.text}`)
      else if (p.propertyName === id) this.replace(id, name)

      return
    }
    if (this.checker.getSymbolAtLocation(id) === symbol) this.replace(id, name)
  }

  protected dropSpecifiers(statement: ts.ImportDeclaration, named: ts.NamedImports, gone: ReadonlySet<ts.ImportSpecifier>): void {
    const text = this.file.text
    if (gone.size === named.elements.length && statement.importClause?.name === undefined) {
      let end = statement.getEnd()
      while (text[end] === '\r' || text[end] === '\n') {
        end++
        if (text[end - 1] === '\n') break
      }
      this.edits.push({ start: statement.getStart(this.file), end, text: '' })

      return
    }
    this.dropElements(named.elements, gone)
  }

  protected addImports(sf: ts.SourceFile, moved: ReadonlyMap<string, ReadonlySet<string>>): void {
    const { ts } = this
    for (const [pkg, names] of moved) {
      const list = [...names]
      if (this.input.declares?.(sf.fileName, pkg) === false) this.leave(sf, `\`${list.join('`, `')}\` is imported from \`${pkg}\` now, which package.json does not have: add it`)
      const imports = sf.statements.filter((s): s is ts.ImportDeclaration => ts.isImportDeclaration(s))
      const same = imports.find((s) => ts.isStringLiteral(s.moduleSpecifier) && s.moduleSpecifier.text === pkg && s.importClause?.namedBindings !== undefined && ts.isNamedImports(s.importClause.namedBindings))
      const named = same?.importClause?.namedBindings
      if (same && named && ts.isNamedImports(named) && named.elements.length > 0) {
        const typeOnly = same.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword
        this.insert(named.elements[named.elements.length - 1]!.getEnd(), list.map((n) => `, ${!typeOnly && isTypeName(n) ? 'type ' : ''}${n}`).join(''))
        continue
      }
      const newline = sf.text.includes('\r\n') ? '\r\n' : '\n'
      const kind = list.every(isTypeName) ? 'import type' : 'import'
      const first = imports[0] ?? sf.statements[0]!
      this.insert(first.getStart(sf), `${kind} { ${list.join(', ')} } from '${pkg}'${newline}`)
    }
  }
}

/** Every moved export that starts with a capital letter is a type. */
function isTypeName(name: string): boolean {
  return /^[A-Z]/.test(name)
}
