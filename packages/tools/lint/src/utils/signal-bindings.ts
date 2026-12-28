import { walkSubtree } from './ast'

/**
 * The file's signal bindings, as the accessor detectors see them.
 *
 * Mirror of `collectAccessorBindings` in `@pyreon/compiler`
 * (`pyreon-intercept.ts`, the TypeScript-AST collector behind
 * `accessor-uncalled-in-template` and `signal-write-as-call`), over oxc's AST so
 * a lint rule does not load the TypeScript compiler. Keep the two in step.
 *
 * - `signals`: `const x = signal(…)` / `const x = computed(…)`, with the names of
 *   the functions that made it. The same declaration shape the JSX compiler
 *   tracks for signal auto-call (`const` only, identifier binding, a direct
 *   `signal`/`computed` call). Whose function it is, `utils/fix.ts` knows.
 * - `otherBound`: every name ALSO bound by something else in the file (another
 *   variable, a destructured name, a parameter, a function or class name, a
 *   catch or loop variable, an import). The collection is scope-blind, so such a
 *   name is AMBIGUOUS at a use site and the rules skip it: a missed case is
 *   acceptable, a wrong flag (or a wrong autofix) is not.
 */
export interface SignalBindings {
  signals: Map<string, Set<'signal' | 'computed'>>
  otherBound: Set<string>
}

/** The child pattern(s) a binding pattern binds through, by pattern type. */
const SUB_PATTERNS: Record<string, (pattern: any) => any[]> = {
  ObjectPattern: (p) =>
    (p.properties ?? []).map((q: any) => (q.type === 'RestElement' ? q.argument : q.value)),
  ArrayPattern: (p) => p.elements ?? [],
  RestElement: (p) => [p.argument],
  AssignmentPattern: (p) => [p.left],
  TSParameterProperty: (p) => [p.parameter],
}

function addPatternNames(pattern: any, out: Set<string>): void {
  if (!pattern) return
  if (pattern.type === 'Identifier') out.add(pattern.name)
  else for (const sub of SUB_PATTERNS[pattern.type]?.(pattern) ?? []) addPatternNames(sub, out)
}

function isSignalFactoryCall(init: any): boolean {
  return (
    init?.type === 'CallExpression' &&
    init.callee?.type === 'Identifier' &&
    (init.callee.name === 'signal' || init.callee.name === 'computed')
  )
}

/** What a node other than a variable binds: names of functions and classes, parameters, imports, a caught value, an enum. */
function patternsOf(node: any): any[] {
  switch (node.type) {
    case 'FunctionDeclaration':
    case 'FunctionExpression':
    case 'ArrowFunctionExpression':
      return [node.id, ...(node.params ?? [])]
    case 'ClassDeclaration':
    case 'ClassExpression':
    case 'TSEnumDeclaration':
    case 'TSModuleDeclaration':
    case 'TSImportEqualsDeclaration':
      return [node.id]
    case 'CatchClause':
      return [node.param]
    case 'ImportSpecifier':
    case 'ImportDefaultSpecifier':
    case 'ImportNamespaceSpecifier':
      return [node.local]
  }

  return []
}

export function collectSignalBindings(program: any): SignalBindings {
  const signals: SignalBindings['signals'] = new Map()
  const otherBound = new Set<string>()

  walkSubtree(program, (node) => {
    for (const pattern of patternsOf(node)) addPatternNames(pattern, otherBound)
    if (node.type !== 'VariableDeclaration') return
    for (const { id, init } of node.declarations) {
      if (node.kind === 'const' && id.type === 'Identifier' && isSignalFactoryCall(init)) {
        signals.set(id.name, (signals.get(id.name) ?? new Set()).add(init.callee.name))
      } else addPatternNames(id, otherBound)
    }
  })

  return { signals, otherBound }
}

/** A place that binds a name: a variable (its declarator), a parameter of `node`, or what else `node` declares. */
export interface Binding {
  node: any
  pattern: any
  /** A `let` or a `var`, which another value can go into. */
  canChange: boolean
}

/** Where the file binds `name`, in any scope. */
export function bindingsOf(program: any, name: string): Binding[] {
  const found: Binding[] = []
  const add = (node: any, pattern: any, canChange = false): void => {
    const names = new Set<string>()
    addPatternNames(pattern, names)
    if (names.has(name)) found.push({ node, pattern, canChange })
  }
  walkSubtree(program, (node) => {
    for (const pattern of patternsOf(node)) add(node, pattern)
    if (node.type !== 'VariableDeclaration') return
    for (const declarator of node.declarations) add(declarator, declarator.id, node.kind !== 'const')
  })

  return found
}

/** How many times the file binds `name`, in any scope. */
export const countBindings = (program: any, name: string): number => bindingsOf(program, name).length
