/**
 * Which declaration each name of a file means, by TypeScript's own rules: the innermost scope around the name that
 * declares it. The one place of the compiler that knows them.
 *
 * A name has two meanings that do not meet: a value (`Card` in `<Card />`) and a type (`Card` in `card: Card`), so
 * each scope keeps two tables. A class, an enum, a namespace and an import are in both.
 *
 * The table is built from one parsed file. What an import names in another module is `binding-resolve.ts`'s question.
 * `name-table.test.ts` compares every answer with TypeScript's checker.
 */

// oxc's ESTree output, read structurally.
// oxlint-disable-next-line typescript/no-explicit-any
type Node = any

type Space = 'value' | 'type'

/** Where a name is declared. `as` is the name in the file that was read: a later step can rename `id`. */
export type Declaration = {
  readonly id: Node
  readonly as: string
  /** Only a type, or a member of an enum, which the rest of the file reads by its key. */
  readonly only?: 'type' | 'key' | undefined
} & (
  /** By an import: `name` is the exported name, `default`, or `*` for the whole module. */
  | { readonly kind: 'import'; readonly module: string; readonly name: string }
  /** At the top level of the file. `by` is what declares it: a function, a class, a type, or one declarator of a `const`. */
  | { readonly kind: 'top'; readonly by: Node; readonly isConst: boolean; /** `declare const`, `declare function`: only declared here. */ readonly isDeclared: boolean }
  /** Inside the file: a parameter, a variable of a function or a block, a type parameter. */
  | { readonly kind: 'local' }
)

/** One place of the file that reads or writes a name. */
export interface Reference {
  readonly node: Node
  readonly name: string
  readonly space: Space
  /** `null` when nothing in the file declares it. */
  readonly declaration: Declaration | null
}

export interface NameTable {
  /** What the name at `node` means; `undefined` when `node` is no reference of this file. */
  at(node: object): Declaration | null | undefined
  /** What `name` means at the top level of the file. */
  top(name: string, space: Space): Declaration | undefined
  readonly references: readonly Reference[]
  /** Every declaration of the file, with each place that declares it: an overload has several. */
  readonly declarations: ReadonlyMap<Declaration, readonly Node[]>
  /** What the name at `node` is written in, where a name of its own could not stand for it: a call it is the callee of, a member it is the object of, a shorthand property. */
  around(node: object): Node | undefined
}

interface Scope {
  readonly parent: Scope | undefined
  /** The scope a `var` in here belongs to. */
  readonly vars: Scope
  readonly value: Map<string, Declaration>
  readonly type: Map<string, Declaration>
}

interface Asked {
  readonly node: Node
  readonly scope: Scope
  readonly space: Space | 'either'
}

type Visitor = (node: Node, scope: Scope) => void

function newScope(parent?: Scope, ownsVars = false): Scope {
  const scope = { parent, value: new Map(), type: new Map() } as { -readonly [K in keyof Scope]: Scope[K] }
  scope.vars = ownsVars || parent === undefined ? scope : parent.vars

  return scope
}

/** A function: declared, declared for its types alone, or a value. */
export const FUNCTIONS: ReadonlySet<string> = new Set(['FunctionDeclaration', 'TSDeclareFunction', 'FunctionExpression', 'ArrowFunctionExpression'])

/** The nodes a `var` inside does not leave. */
const OWNS_VARS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression', 'ClassDeclaration', 'ClassExpression', 'TSModuleDeclaration'])

/** Nodes with no reference inside: what they name is a label, or something of another module. */
const NO_REFERENCES = new Set([
  'ImportDeclaration',
  'ExportAllDeclaration',
  'BreakStatement',
  'ContinueStatement',
  'MetaProperty',
  'TSNamespaceExportDeclaration',
  'TSImportEqualsDeclaration',
])

/** `Stack` in `<Stack>` is a name, `div` in `<div>` is not. */
export const isComponentTag = (name: string): boolean => /^[^a-z]/.test(name) && !name.includes('-')

const exportedName = (node: Node): string => (node.name ?? node.value) as string

/** The exported name an import specifier brings in. */
function importedName(specifier: Node): string {
  if (specifier.type === 'ImportNamespaceSpecifier') return '*'

  return specifier.type === 'ImportDefaultSpecifier' ? 'default' : exportedName(specifier.imported)
}

const childrenOf = (node: Node, skipped?: string): unknown[] =>
  Object.keys(node).flatMap((key) => (key === 'type' || key === skipped ? [] : (node[key] as unknown)))

/** Read the names of the parsed file `program`. */
export function nameTable(program: Node): NameTable {
  const builder = new TableBuilder()
  builder.file(program)
  const references = builder.answers()
  const byNode = new WeakMap<object, Declaration | null>(references.map((r) => [r.node as object, r.declaration]))

  return {
    references,
    at: (node) => byNode.get(node),
    top: (name, space) => builder.root[space].get(name),
    declarations: builder.declarations,
    around: (node) => builder.around.get(node),
  }
}

/** Collects the scopes and the references in one walk. A name is looked up after it: a declaration holds above its line too. */
class TableBuilder {
  readonly root = newScope(undefined, true)
  readonly declarations = new Map<Declaration, Node[]>()
  readonly around = new Map<Node, Node>()
  private readonly asked: Asked[] = []

  file(program: Node): void {
    this.block(program.body, this.root)
  }

  answers(): Reference[] {
    return this.asked.map(({ node, scope, space }) => {
      const value = space === 'type' ? undefined : lookUp(node.name, scope, 'value')
      const declaration = value ?? (space === 'value' ? undefined : lookUp(node.name, scope, 'type')) ?? null

      return { node, name: node.name, space: space === 'type' ? 'type' : 'value', declaration }
    })
  }

  // ─── Declarations ──────────────────────────────────────────────────────────

  /** `statement` is the whole declaration, where `by` is one variable of it. */
  private declare(id: Node, scope: Scope, spaces: readonly Space[], by: Node, statement: Node = by): void {
    if (id?.type !== 'Identifier') return
    const only = by.type === 'TSEnumMember' ? 'key' : spaces.includes('value') ? undefined : 'type'
    for (const space of spaces) {
      const names = scope[space]
      const first = names.get(id.name)
      // A function beside a namespace of its name, or an overload: the first declaration stands for all.
      if (first !== undefined) this.declarations.get(first)?.push(id)
      else this.add(names, id, scope === this.root ? { kind: 'top', id, as: id.name, only, by, isConst: statement.kind === 'const', isDeclared: statement.declare === true } : { kind: 'local', id, as: id.name, only })
    }
  }

  private add(names: Map<string, Declaration>, id: Node, declaration: Declaration): void {
    names.set(id.name, declaration)
    this.declarations.set(declaration, [id])
  }

  /** Every name the pattern `node` binds (`a` and `b` in `{ a, x: [b] }`). */
  private declarePattern(node: Node, scope: Scope, by: Node, statement: Node = by): void {
    switch (node?.type) {
      case 'Identifier':
        return this.declare(node, scope, ['value'], by, statement)
      case 'RestElement':
        return this.declarePattern(node.argument, scope, by, statement)
      case 'AssignmentPattern':
        return this.declarePattern(node.left, scope, by, statement)
      case 'TSParameterProperty':
        return this.declarePattern(node.parameter, scope, by, statement)
      case 'ArrayPattern':
        for (const element of node.elements) this.declarePattern(element, scope, by, statement)
        return
      case 'ObjectPattern':
        for (const property of node.properties) this.declarePattern(property.type === 'RestElement' ? property : property.value, scope, by, statement)
    }
  }

  private declareStatement(statement: Node, scope: Scope): void {
    const node = statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration' ? statement.declaration : statement
    switch (node?.type) {
      case 'VariableDeclaration':
        if (node.kind !== 'var') for (const declarator of node.declarations) this.declarePattern(declarator.id, scope, declarator, node)
        return
      case 'FunctionDeclaration':
      case 'TSDeclareFunction':
        return this.declare(node.id, scope, ['value'], node)
      case 'ClassDeclaration':
      case 'TSEnumDeclaration':
      case 'TSModuleDeclaration':
      case 'TSImportEqualsDeclaration':
        return this.declare(node.id, scope, ['value', 'type'], node)
      case 'TSInterfaceDeclaration':
      case 'TSTypeAliasDeclaration':
        return this.declare(node.id, scope, ['type'], node)
      case 'ImportDeclaration':
        for (const specifier of node.specifiers) {
          const declaration: Declaration = { kind: 'import', id: specifier.local, as: specifier.local.name, module: node.source.value, name: importedName(specifier) }
          this.add(scope.value, specifier.local, declaration)
          this.add(scope.type, specifier.local, declaration)
        }
    }
  }

  /** The `var`s under `node`, however deep in its blocks they are written. */
  private declareVars(node: unknown, scope: Scope): void {
    if (Array.isArray(node)) {
      for (const child of node) this.declareVars(child, scope)
      return
    }
    const { type } = (node ?? {}) as Node
    if (typeof type !== 'string' || OWNS_VARS.has(type)) return
    if (type === 'VariableDeclaration' && (node as Node).kind === 'var') {
      for (const declarator of (node as Node).declarations) this.declarePattern(declarator.id, scope, declarator)
    }
    this.declareVars(childrenOf(node), scope)
  }

  private declareTypeParameters(node: Node, scope: Scope): void {
    for (const parameter of node?.params ?? []) this.declare(parameter.name, scope, ['type'], parameter)
  }

  // ─── Scopes ────────────────────────────────────────────────────────────────

  /** The statements of `scope`: all that they declare first, then what is inside them. */
  private block(statements: readonly Node[], scope: Scope): void {
    if (scope.vars === scope) this.declareVars(statements, scope)
    for (const statement of statements) this.declareStatement(statement, scope)
    for (const statement of statements) this.visit(statement, scope)
  }

  private function(node: Node, outer: Scope): void {
    // The name of a function expression is known inside it alone.
    const around = newScope(outer)
    if (node.type === 'FunctionExpression') this.declare(node.id, around, ['value'], node)
    const parameters = newScope(around, true)
    this.declareTypeParameters(node.typeParameters, parameters)
    for (const parameter of node.params) this.declarePattern(parameter, parameters, parameter)
    this.visit(node.typeParameters, parameters)
    for (const parameter of node.params) this.pattern(parameter, parameters)
    this.visit(node.returnType, parameters)
    if (node.body?.type === 'BlockStatement') this.block(node.body.body, newScope(parameters, true))
    else this.visit(node.body, parameters)
  }

  private class(node: Node, outer: Scope): void {
    const scope = newScope(outer)
    if (node.type === 'ClassExpression') this.declare(node.id, scope, ['value', 'type'], node)
    this.declareTypeParameters(node.typeParameters, scope)
    this.visitAll(node.decorators, outer)
    this.visit(node.typeParameters, scope)
    this.visit(node.superClass, scope)
    this.visit(node.superTypeArguments, scope)
    this.heritage(node.implements, scope)
    this.visit(node.body, scope)
  }

  private heritage(clauses: readonly Node[] | undefined, scope: Scope): void {
    for (const clause of clauses ?? []) {
      this.typeName(clause.expression, scope, 'type')
      this.visit(clause.typeArguments, scope)
    }
  }

  private loop(node: Node, outer: Scope): void {
    const scope = newScope(outer)
    const head = node.type === 'ForStatement' ? node.init : node.left
    if (head?.type === 'VariableDeclaration') this.declareStatement(head, scope)
    if (node.type !== 'ForStatement' && head.type !== 'VariableDeclaration') this.target(head, scope)
    else this.visit(head, scope)
    this.visit(node.test, scope)
    this.visit(node.update, scope)
    this.visit(node.right, scope)
    this.visit(node.body, scope)
  }

  private switch(node: Node, outer: Scope): void {
    this.visit(node.discriminant, outer)
    const scope = newScope(outer)
    for (const { consequent } of node.cases) for (const statement of consequent) this.declareStatement(statement, scope)
    for (const { test, consequent } of node.cases) {
      this.visit(test, scope)
      this.visitAll(consequent, scope)
    }
  }

  private enum(node: Node, outer: Scope): void {
    const scope = newScope(outer)
    const members: readonly Node[] = node.body?.members ?? node.members ?? []
    // A member reads the ones above it by their bare names.
    for (const member of members) this.declare(member.id, scope, ['value'], member)
    for (const member of members) this.visit(member.initializer, scope)
  }

  /** A signature: a function type, or a method of an interface. */
  private signature(node: Node, outer: Scope): void {
    const scope = newScope(outer)
    this.declareTypeParameters(node.typeParameters, scope)
    if (node.computed) this.visit(node.key, outer)
    for (const parameter of node.params ?? []) this.declarePattern(parameter, scope, parameter)
    this.visit(node.typeParameters, scope)
    for (const parameter of node.params ?? []) this.pattern(parameter, scope)
    this.visit(node.returnType, scope)
  }

  /** `A extends (infer B)[] ? C : D`: `B` is known in `C`, not in `D`. */
  private conditionalType(node: Node, outer: Scope): void {
    const scope = newScope(outer)
    this.declareInferred(node.extendsType, scope)
    this.visit(node.checkType, outer)
    this.visit(node.extendsType, scope)
    this.visit(node.trueType, scope)
    this.visit(node.falseType, outer)
  }

  private declareInferred(node: unknown, scope: Scope): void {
    if (node === null || typeof node !== 'object') return
    if ((node as Node).type === 'TSInferType') this.declare((node as Node).typeParameter.name, scope, ['type'], node)
    for (const child of Array.isArray(node) ? node : childrenOf(node)) this.declareInferred(child, scope)
  }

  // ─── References ────────────────────────────────────────────────────────────

  private refer(node: Node, scope: Scope, space: Asked['space']): void {
    this.asked.push({ node, scope, space })
  }

  /** What a declaring pattern reads: its defaults, computed keys and annotations. */
  private pattern(node: Node, scope: Scope): void {
    switch (node?.type) {
      case undefined:
        return
      case 'RestElement':
        this.pattern(node.argument, scope)
        break
      case 'AssignmentPattern':
        this.pattern(node.left, scope)
        return this.visit(node.right, scope)
      case 'TSParameterProperty':
        return this.pattern(node.parameter, scope)
      case 'ArrayPattern':
        for (const element of node.elements) this.pattern(element, scope)
        break
      case 'ObjectPattern':
        for (const property of node.properties) {
          if (property.computed) this.visit(property.key, scope)
          if (property.shorthand) this.around.set(property.value.left ?? property.value, property)
          this.pattern(property.type === 'RestElement' ? property : property.value, scope)
        }
    }
    this.visit(node.typeAnnotation, scope)
  }

  /** An assignment writes the names of its left side, and declares none. */
  private target(node: Node, scope: Scope): void {
    switch (node?.type) {
      case 'RestElement':
        return this.target(node.argument, scope)
      case 'AssignmentPattern':
        this.target(node.left, scope)
        return this.visit(node.right, scope)
      case 'ArrayPattern':
        for (const element of node.elements) this.target(element, scope)
        return
      case 'ObjectPattern':
        for (const property of node.properties) {
          if (property.computed) this.visit(property.key, scope)
          if (property.shorthand) this.around.set(property.value.left ?? property.value, property)
          this.target(property.type === 'RestElement' ? property : property.value, scope)
        }

        return
      default:
        this.visit(node, scope)
    }
  }

  /** The name a type starts from: `Card`, `ns` in `ns.Card`, `value` in `typeof value`. */
  private typeName(node: Node, scope: Scope, space: Space): void {
    if (node?.type === 'Identifier') this.refer(node, scope, space)
    else if (node?.type === 'TSQualifiedName') {
      this.around.set(node.left, node)
      this.typeName(node.left, scope, space)
    }
    else if (node?.type === 'MemberExpression') this.typeName(node.object, scope, space)
    else this.visit(node, scope)
  }

  private element(node: Node, scope: Scope): void {
    this.tag(node.openingElement.name, scope)
    this.tag(node.closingElement?.name, scope)
    this.visit(node.openingElement.typeArguments, scope)
    for (const attribute of node.openingElement.attributes) this.visit(attribute.type === 'JSXSpreadAttribute' ? attribute.argument : attribute.value, scope)
    this.visitAll(node.children, scope)
  }

  private tag(node: Node, scope: Scope): void {
    let root = node
    while (root?.type === 'JSXMemberExpression') {
      this.around.set(root.object, root)
      root = root.object
    }
    // `<props.icon />` reads `props`, `<div />` reads nothing.
    if (root?.type === 'JSXIdentifier' && (root !== node || isComponentTag(root.name))) this.refer(root, scope, 'value')
  }

  /** `export { a }` passes on whatever `a` is, a value or a type. */
  private exported(node: Node, scope: Scope): void {
    if (node.type === 'ExportDefaultDeclaration') {
      if (node.declaration.type === 'Identifier') this.refer(node.declaration, scope, 'either')
      else this.visit(node.declaration, scope)
    } else if (node.declaration) this.visit(node.declaration, scope)
    else if (!node.source) for (const { local } of node.specifiers) if (local.type === 'Identifier') this.refer(local, scope, 'either')
  }

  private visitAll(nodes: readonly unknown[] | undefined, scope: Scope): void {
    for (const node of nodes ?? []) this.visit(node, scope)
  }

  /** Every reference in `node`. */
  private visit(node: unknown, scope: Scope): void {
    if (Array.isArray(node)) return this.visitAll(node, scope)
    if (node === null || typeof node !== 'object' || typeof (node as Node).type !== 'string') return
    const { type } = node as Node
    if (NO_REFERENCES.has(type)) return
    const visitor = this.visitors[type as string]
    if (visitor === undefined) this.visitAll(childrenOf(node), scope)
    else visitor(node, scope)
  }

  /** A property, a method or a signature: its name is a reference only when it is computed. */
  private readonly keyed: Visitor = (n, scope) => {
    if (n.computed) this.visit(n.key, scope)
    this.visitAll(childrenOf(n, 'key'), scope)
  }

  private readonly anyFunction: Visitor = (n, scope) => this.function(n, scope)
  private readonly anyClass: Visitor = (n, scope) => this.class(n, scope)
  private readonly anyLoop: Visitor = (n, scope) => this.loop(n, scope)
  private readonly anySignature: Visitor = (n, scope) => this.signature(n, scope)
  private readonly anyExport: Visitor = (n, scope) => this.exported(n, scope)

  /** An interface or a type alias. */
  private readonly anyType: Visitor = (n, outer) => {
    const scope = newScope(outer)
    this.declareTypeParameters(n.typeParameters, scope)
    this.visit(n.typeParameters, scope)
    this.heritage(n.extends, scope)
    this.visit(n.body ?? n.typeAnnotation, scope)
  }

  /** By node type: how it is read when it is more than its children one after another. */
  private readonly visitors: Readonly<Partial<Record<string, Visitor>>> = {
    Identifier: (n, scope) => {
      this.refer(n, scope, 'value')
      this.visit(n.typeAnnotation, scope)
    },
    JSXElement: (n, scope) => this.element(n, scope),
    ExportNamedDeclaration: this.anyExport,
    ExportDefaultDeclaration: this.anyExport,
    LabeledStatement: (n, scope) => this.visit(n.body, scope),
    CallExpression: (n, scope) => {
      this.around.set(n.callee, n)
      this.visitAll(childrenOf(n), scope)
    },
    MemberExpression: (n, scope) => {
      if (!n.computed) this.around.set(n.object, n)
      this.visit(n.object, scope)
      if (n.computed) this.visit(n.property, scope)
    },
    Property: (n, scope) => {
      if (n.computed) this.visit(n.key, scope)
      if (n.shorthand) this.around.set(n.value, n)
      this.visit(n.value, scope)
    },
    VariableDeclarator: (n, scope) => {
      this.pattern(n.id, scope)
      this.visit(n.init, scope)
    },
    AssignmentExpression: (n, scope) => {
      this.target(n.left, scope)
      this.visit(n.right, scope)
    },

    FunctionDeclaration: this.anyFunction,
    FunctionExpression: this.anyFunction,
    ArrowFunctionExpression: this.anyFunction,
    TSDeclareFunction: this.anyFunction,
    TSEmptyBodyFunctionExpression: this.anyFunction,
    ClassDeclaration: this.anyClass,
    ClassExpression: this.anyClass,
    PropertyDefinition: this.keyed,
    MethodDefinition: this.keyed,
    AccessorProperty: this.keyed,
    TSAbstractPropertyDefinition: this.keyed,
    TSAbstractMethodDefinition: this.keyed,
    TSAbstractAccessorProperty: this.keyed,
    TSPropertySignature: this.keyed,

    BlockStatement: (n, scope) => this.block(n.body, newScope(scope)),
    StaticBlock: (n, scope) => this.block(n.body, newScope(scope, true)),
    ForStatement: this.anyLoop,
    ForInStatement: this.anyLoop,
    ForOfStatement: this.anyLoop,
    SwitchStatement: (n, scope) => this.switch(n, scope),
    CatchClause: (n, scope) => {
      const caught = newScope(scope)
      this.declarePattern(n.param, caught, n)
      this.pattern(n.param, caught)
      this.visit(n.body, caught)
    },

    TSEnumDeclaration: (n, scope) => this.enum(n, scope),
    TSEnumMember: (n, scope) => this.visit(n.initializer, scope),
    TSModuleDeclaration: (n, scope) => {
      if (Array.isArray(n.body?.body)) this.block(n.body.body, newScope(scope, true))
    },
    TSInterfaceDeclaration: this.anyType,
    TSTypeAliasDeclaration: this.anyType,
    TSTypeParameter: (n, scope) => {
      this.visit(n.constraint, scope)
      this.visit(n.default, scope)
    },
    TSMappedType: (n, outer) => {
      const scope = newScope(outer)
      this.declare(n.key, scope, ['type'], n)
      this.visitAll([n.constraint, n.nameType, n.typeAnnotation], scope)
    },
    TSConditionalType: (n, scope) => this.conditionalType(n, scope),
    TSInferType: (n, scope) => this.visit(n.typeParameter.constraint, scope),
    TSFunctionType: this.anySignature,
    TSConstructorType: this.anySignature,
    TSCallSignatureDeclaration: this.anySignature,
    TSConstructSignatureDeclaration: this.anySignature,
    TSMethodSignature: this.anySignature,
    TSIndexSignature: (n, scope) => {
      for (const parameter of n.parameters ?? []) this.visit(parameter.typeAnnotation, scope)
      this.visit(n.typeAnnotation, scope)
    },
    TSNamedTupleMember: (n, scope) => this.visit(n.elementType, scope),
    TSTypePredicate: (n, scope) => {
      if (n.parameterName?.type === 'Identifier') this.refer(n.parameterName, scope, 'value')
      this.visit(n.typeAnnotation, scope)
    },
    TSTypeReference: (n, scope) => {
      this.typeName(n.typeName, scope, 'type')
      this.visit(n.typeArguments, scope)
    },
    TSTypeQuery: (n, scope) => {
      this.typeName(n.exprName, scope, 'value')
      this.visit(n.typeArguments, scope)
    },
    TSImportType: (n, scope) => this.visit(n.typeArguments, scope),
  }
}

function lookUp(name: string, from: Scope, space: Space): Declaration | undefined {
  for (let scope: Scope | undefined = from; scope !== undefined; scope = scope.parent) {
    const declaration = scope[space].get(name)
    if (declaration !== undefined) return declaration
  }

  return undefined
}
