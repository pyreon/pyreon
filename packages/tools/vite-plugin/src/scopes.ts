/** The scopes of a module, and what the names in them are. */
import type {
  BindingPattern,
  BindingRestElement,
  FormalParameterRest,
  ParamPattern,
  VisitorObject,
} from 'oxc-parser'

/** `fixed`: nothing may be assigned to the name. */
export type Declaration = 'fixed' | 'variable'

export interface Scope {
  readonly names: Map<string, Declaration>
  readonly parent: Scope | undefined
  /** `var` lands in the nearest one of these. */
  readonly holdsVar: boolean
}

/** What `name` is where `from` is the innermost scope, or nothing when no scope declares it. */
export function declarationOf(name: string, from: Scope): Declaration | undefined {
  for (let s: Scope | undefined = from; s; s = s.parent) {
    const declared = s.names.get(name)
    if (declared) return declared
  }

  return undefined
}

/**
 * The part of a `Visitor` that follows the scopes, and the innermost one at the node that is visited now. A declaration counts
 * in all of its scope, also above its own line, so look names up when the visit is over.
 */
export function trackScopes(): { visitor: VisitorObject; current: () => Scope } {
  const module: Scope = { names: new Map(), parent: undefined, holdsVar: true }
  let scope = module
  const open = (holdsVar: boolean): void => {
    scope = { names: new Map(), parent: scope, holdsVar }
  }
  const close = (): void => {
    scope = scope.parent ?? module
  }
  const openBlock = (): void => open(false)
  const openFunction = (params: readonly ParamPattern[]): void => {
    open(true)
    for (const p of params) declare(p.type === 'TSParameterProperty' ? p.parameter : p, scope, 'variable')
  }
  const visitor: VisitorObject = {
    ImportDeclaration(node) {
      if (node.importKind === 'type') return
      for (const sp of node.specifiers) {
        if (sp.type !== 'ImportSpecifier' || sp.importKind !== 'type') {
          scope.names.set(sp.local.name, 'fixed')
        }
      }
    },
    TSImportEqualsDeclaration(node) {
      if (node.importKind !== 'type') declare(node.id, scope, 'fixed')
    },
    VariableDeclaration(node) {
      let target = scope
      while (node.kind === 'var' && !target.holdsVar && target.parent) target = target.parent
      const kind = node.kind === 'let' || node.kind === 'var' ? 'variable' : 'fixed'
      for (const { id } of node.declarations) declare(id, target, kind)
    },
    FunctionDeclaration(node) {
      declare(node.id, scope, 'variable')
      openFunction(node.params)
    },
    'FunctionDeclaration:exit': close,
    FunctionExpression(node) {
      openFunction(node.params)
      // A parameter of the same name hides the function.
      if (node.id && !scope.names.has(node.id.name)) declare(node.id, scope, 'fixed')
    },
    'FunctionExpression:exit': close,
    ArrowFunctionExpression: (node) => openFunction(node.params),
    'ArrowFunctionExpression:exit': close,
    ClassDeclaration(node) {
      declare(node.id, scope, 'variable')
    },
    ClassExpression(node) {
      openBlock()
      declare(node.id, scope, 'fixed')
    },
    'ClassExpression:exit': close,
    TSEnumDeclaration(node) {
      declare(node.id, scope, 'fixed')
    },
    BlockStatement: openBlock,
    'BlockStatement:exit': close,
    StaticBlock: () => open(true),
    'StaticBlock:exit': close,
    ForStatement: openBlock,
    'ForStatement:exit': close,
    ForInStatement: openBlock,
    'ForInStatement:exit': close,
    ForOfStatement: openBlock,
    'ForOfStatement:exit': close,
    SwitchStatement: openBlock,
    'SwitchStatement:exit': close,
    CatchClause(node) {
      openBlock()
      declare(node.param, scope, 'variable')
    },
    'CatchClause:exit': close,
    TSModuleBlock: () => open(true),
    'TSModuleBlock:exit': close,
  }

  return { visitor, current: () => scope }
}

/** Add every name a pattern binds to `scope`. */
function declare(
  pattern: BindingPattern | BindingRestElement | FormalParameterRest | null,
  scope: Scope,
  kind: Declaration,
): void {
  if (!pattern) return
  switch (pattern.type) {
    case 'Identifier':
      scope.names.set(pattern.name, kind)
      return
    case 'ObjectPattern':
      for (const p of pattern.properties) declare(p.type === 'Property' ? p.value : p, scope, kind)
      return
    case 'ArrayPattern':
      for (const e of pattern.elements) declare(e, scope, kind)
      return
    case 'AssignmentPattern':
      declare(pattern.left, scope, kind)
      return
    case 'RestElement':
      declare(pattern.argument, scope, kind)
  }
}
