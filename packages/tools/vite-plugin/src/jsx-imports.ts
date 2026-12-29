/**
 * The imports of the canonical primitives (`<Stack>`, `<For>`) that a module
 * uses without importing them.
 */
import {
  type BindingPattern,
  type BindingRestElement,
  type FormalParameterRest,
  type ImportDeclaration,
  type ParamPattern,
  type Program,
  Visitor,
} from 'oxc-parser'
import type { ModuleSyntax } from './module-syntax'
import type { TextEdit } from './source-map-chain'

/**
 * The pass that imports the canonical primitives a module uses as bare JSX
 * tags. The same `.tsx` file then works on the web, where a tag needs its
 * import, and in the native compiler, which knows these tags by name.
 *
 * Only a tag that nothing in its scope declares is imported: a `Text` from
 * another package, a component of that name in the file or a parameter called
 * `Text` is what the author meant. An `import type` does not count: nothing of
 * it is left at runtime. The names join an existing
 * `import { … } from '<source>'`, or get a line of their own at the top.
 */
export function createPrimitiveImports(
  mappings: readonly { readonly source: string; readonly names: readonly string[] }[],
): (module: ModuleSyntax) => TextEdit[] {
  // The first mapping wins when two of them list a name.
  const sourceOf = new Map<string, string>()
  for (const { source, names } of mappings) {
    for (const name of names) if (!sourceOf.has(name)) sourceOf.set(name, source)
  }
  if (sourceOf.size === 0) return () => []
  const names = [...sourceOf.keys()].map(escapeRegex).join('|')
  // With a comment before the name the tree has to say which name it is.
  const mayUse = new RegExp(String.raw`<\s*(?:/[/*]|(?:${names})(?![\w$]))`)

  return (module) => {
    if (!mayUse.test(module.code) || !module.program) return []
    const tags = undeclaredTags(module.program, sourceOf)

    return tags.size > 0 ? importEdits(module.code, module.program, tags, sourceOf) : []
  }
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function importEdits(
  code: string,
  program: Program,
  tags: ReadonlySet<string>,
  sourceOf: ReadonlyMap<string, string>,
): TextEdit[] {
  const edits: TextEdit[] = []
  let newLines = ''
  for (const source of new Set(sourceOf.values())) {
    const names = [...tags].filter((name) => sourceOf.get(name) === source)
    if (names.length === 0) continue
    const existing = namedImportOf(program, source)
    const all = [...names, ...(existing?.specifiers.map((s) => code.slice(s.start, s.end)) ?? [])]
    const text = `import { ${all.sort().join(', ')} } from '${source}'`
    if (existing) edits.push({ start: existing.start, end: existing.source.end, text })
    // Each new line goes above the ones added before it.
    else newLines = `${text}\n${newLines}`
  }
  if (newLines) edits.push({ start: 0, end: 0, text: newLines })

  return edits
}

/** The first `import { … } from '<source>'` of values, with nothing but names in it. */
function namedImportOf(program: Program, source: string): ImportDeclaration | undefined {
  return program.body.find(
    (s): s is ImportDeclaration =>
      s.type === 'ImportDeclaration' &&
      s.importKind !== 'type' &&
      s.source.value === source &&
      s.specifiers.length > 0 &&
      s.specifiers.every((sp) => sp.type === 'ImportSpecifier'),
  )
}

interface Scope {
  readonly names: Set<string>
  readonly parent: Scope | undefined
  /** `var` lands in the nearest one of these. */
  readonly holdsVar: boolean
}

/** The JSX tags out of `wanted` that no scope around them declares. */
function undeclaredTags(program: Program, wanted: ReadonlyMap<string, string>): Set<string> {
  const module: Scope = { names: new Set(), parent: undefined, holdsVar: true }
  let scope = module
  const open = (holdsVar: boolean): void => {
    scope = { names: new Set(), parent: scope, holdsVar }
  }
  const close = (): void => {
    scope = scope.parent ?? module
  }
  const openBlock = (): void => open(false)
  const openFunction = (params: readonly ParamPattern[]): void => {
    open(true)
    for (const p of params) declare(p.type === 'TSParameterProperty' ? p.parameter : p, scope)
  }
  // A declaration counts in all of its scope, also above its own line, so the
  // tags are looked up when every scope is complete.
  const tags: { name: string; scope: Scope }[] = []

  new Visitor({
    ImportDeclaration(node) {
      if (node.importKind === 'type') return
      for (const sp of node.specifiers) {
        if (sp.type !== 'ImportSpecifier' || sp.importKind !== 'type') {
          scope.names.add(sp.local.name)
        }
      }
    },
    TSImportEqualsDeclaration(node) {
      if (node.importKind !== 'type') declare(node.id, scope)
    },
    VariableDeclaration(node) {
      let target = scope
      while (node.kind === 'var' && !target.holdsVar && target.parent) target = target.parent
      for (const { id } of node.declarations) declare(id, target)
    },
    FunctionDeclaration(node) {
      declare(node.id, scope)
      openFunction(node.params)
    },
    'FunctionDeclaration:exit': close,
    FunctionExpression(node) {
      openFunction(node.params)
      declare(node.id, scope)
    },
    'FunctionExpression:exit': close,
    ArrowFunctionExpression: (node) => openFunction(node.params),
    'ArrowFunctionExpression:exit': close,
    ClassDeclaration(node) {
      declare(node.id, scope)
    },
    ClassExpression(node) {
      openBlock()
      declare(node.id, scope)
    },
    'ClassExpression:exit': close,
    TSEnumDeclaration(node) {
      declare(node.id, scope)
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
      declare(node.param, scope)
    },
    'CatchClause:exit': close,
    TSModuleBlock: () => open(true),
    'TSModuleBlock:exit': close,
    JSXOpeningElement({ name }) {
      if (name.type === 'JSXIdentifier' && wanted.has(name.name)) {
        tags.push({ name: name.name, scope })
      }
    },
  }).visit(program)

  return new Set(tags.filter((t) => !isDeclared(t.name, t.scope)).map((t) => t.name))
}

function isDeclared(name: string, from: Scope): boolean {
  for (let s: Scope | undefined = from; s; s = s.parent) if (s.names.has(name)) return true

  return false
}

/** Add every name a pattern binds to `scope`. */
function declare(
  pattern: BindingPattern | BindingRestElement | FormalParameterRest | null,
  scope: Scope,
): void {
  if (!pattern) return
  switch (pattern.type) {
    case 'Identifier':
      scope.names.add(pattern.name)
      return
    case 'ObjectPattern':
      for (const p of pattern.properties) declare(p.type === 'Property' ? p.value : p, scope)
      return
    case 'ArrayPattern':
      for (const e of pattern.elements) declare(e, scope)
      return
    case 'AssignmentPattern':
      declare(pattern.left, scope)
      return
    case 'RestElement':
      declare(pattern.argument, scope)
  }
}
