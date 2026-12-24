import ts from 'typescript'

/** The names that a binding pattern declares. */
function bindingNames(name: ts.BindingName, out: ts.Identifier[]): void {
  if (ts.isIdentifier(name)) {
    out.push(name)
    return
  }
  for (const el of name.elements) {
    if (!ts.isOmittedExpression(el)) bindingNames(el.name, out)
  }
}

/** A `var` in a block, or in the head of a loop, belongs to the function around it. */
function hoistedNames(scope: ts.Node, out: ts.Identifier[]): void {
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclarationList(node) && (node.flags & ts.NodeFlags.BlockScoped) === 0) {
      for (const d of node.declarations) bindingNames(d.name, out)
    }
    if (!ts.isFunctionLike(node) && !ts.isModuleBlock(node)) ts.forEachChild(node, visit)
  }
  ts.forEachChild(scope, visit)
}

/** The names that `scope` declares as a type. A class, an enum and an import are a value as well. */
function typeNames(scope: ts.Node): ts.Identifier[] {
  const parameters = ts.isFunctionLike(scope) || ts.isClassLike(scope) || ts.isInterfaceDeclaration(scope) || ts.isTypeAliasDeclaration(scope) ? scope.typeParameters : undefined
  const names = parameters?.map((parameter) => parameter.name) ?? []
  ts.forEachChild(scope, (node) => {
    if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) names.push(node.name)
  })

  return names
}

const isTypeToo = ({ parent }: ts.Identifier): boolean =>
  ts.isClassLike(parent) || ts.isEnumDeclaration(parent) || ts.isImportSpecifier(parent) || ts.isImportClause(parent) || ts.isImportEqualsDeclaration(parent)

/** Which declaration a name means, by the scopes around it. For one file. */
export class LexicalScopes {
  private readonly cache = new Map<ts.Node, ts.Identifier[]>()

  /** Identifiers a scope node declares directly. */
  private declarationsOf(scope: ts.Node): ts.Identifier[] {
    const cached = this.cache.get(scope)
    if (cached) return cached
    const out: ts.Identifier[] = []
    if (ts.isFunctionLike(scope)) {
      for (const p of scope.parameters) bindingNames(p.name, out)
    }
    if ((ts.isFunctionExpression(scope) || ts.isClassExpression(scope)) && scope.name) out.push(scope.name)
    // The clauses of a `switch` are one scope.
    const statements =
      ts.isSourceFile(scope) || ts.isBlock(scope) || ts.isModuleBlock(scope)
        ? scope.statements
        : ts.isCaseBlock(scope)
          ? scope.clauses.flatMap((clause) => [...clause.statements])
          : undefined
    if (statements) {
      for (const s of statements) {
        if (ts.isVariableStatement(s)) {
          for (const d of s.declarationList.declarations) bindingNames(d.name, out)
        } else if (
          (ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s) || ts.isEnumDeclaration(s)) &&
          s.name
        ) {
          out.push(s.name)
        } else if (ts.isImportEqualsDeclaration(s) || (ts.isModuleDeclaration(s) && ts.isIdentifier(s.name))) {
          out.push(s.name as ts.Identifier)
        } else if (ts.isImportDeclaration(s) && s.importClause) {
          const clause = s.importClause
          if (clause.name) out.push(clause.name)
          const nb = clause.namedBindings
          if (nb && ts.isNamespaceImport(nb)) out.push(nb.name)
          if (nb && ts.isNamedImports(nb)) for (const el of nb.elements) out.push(el.name)
        }
      }
    }
    if (
      (ts.isForStatement(scope) || ts.isForInStatement(scope) || ts.isForOfStatement(scope)) &&
      scope.initializer &&
      ts.isVariableDeclarationList(scope.initializer)
    ) {
      for (const d of scope.initializer.declarations) bindingNames(d.name, out)
    }
    if (ts.isCatchClause(scope) && scope.variableDeclaration) {
      bindingNames(scope.variableDeclaration.name, out)
    }
    if (ts.isFunctionLike(scope) || ts.isSourceFile(scope) || ts.isModuleBlock(scope)) hoistedNames(scope, out)
    this.cache.set(scope, out)
    return out
  }

  /** The declaration identifier `id` refers to, or undefined (a global). */
  resolve(id: ts.Identifier): ts.Identifier | undefined {
    let node: ts.Node | undefined = id.parent
    while (node) {
      for (const d of this.declarationsOf(node)) if (d.text === id.text) return d
      node = node.parent
    }
    return undefined
  }

  /** The same for a name in the place of a type, which a variable or a parameter does not hide. */
  resolveType(id: ts.Identifier): ts.Identifier | undefined {
    for (let scope: ts.Node | undefined = id.parent; scope; scope = scope.parent) {
      const found = [...typeNames(scope), ...this.declarationsOf(scope).filter(isTypeToo)].find((name) => name.text === id.text)
      if (found) return found
    }
    return undefined
  }
}
