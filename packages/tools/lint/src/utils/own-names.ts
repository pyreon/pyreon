/**
 * The names that a file declares itself, and where each of them counts.
 *
 * `const { window } = config` makes `window` a name of the file, but only in the block that declares it. A rule about a
 * browser global needs both halves: no report for the file's own name, and no silence for the global next to it.
 */
import { visitorKeys } from 'oxc-parser'

interface Place {
  start: number
  end: number
}

const FUNCTIONS: ReadonlySet<string> = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])

/** A declaration of its name in the block around it. `let`, `const`, `var` and imports hold patterns or lists instead. */
const NAMED_DECLARATIONS: ReadonlySet<string> = new Set([
  'FunctionDeclaration',
  'ClassDeclaration',
  'TSEnumDeclaration',
  'TSModuleDeclaration',
  'TSImportEqualsDeclaration',
])

/** What declares its own name inside itself only: `const f = function history() { … }`. */
const NAMED_EXPRESSIONS: ReadonlySet<string> = new Set(['FunctionExpression', 'ClassExpression'])

const ERASED: ReadonlySet<string> = new Set([
  'TSDeclareFunction',
  'TSEmptyBodyFunctionExpression',
  'TSInterfaceDeclaration',
  'TSTypeAliasDeclaration',
  'EmptyStatement',
])

/** What keeps a `var` inside, next to the body of a function. */
const VAR_BLOCKS: ReadonlySet<string> = new Set(['StaticBlock', 'TSModuleBlock'])

const BLOCKS: ReadonlySet<string> = new Set([
  'BlockStatement',
  ...VAR_BLOCKS,
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'CatchClause',
  ...FUNCTIONS,
  ...NAMED_EXPRESSIONS,
])

const contains = (place: Place, node: Place): boolean => node.start >= place.start && node.end <= place.end

/** Calls `found` with every name that a pattern declares: `{ a, b: [c], ...d }` → `a`, `c`, `d`. */
function eachName(pattern: any, found: (name: string) => void): void {
  switch (pattern?.type) {
    case 'Identifier':
      return found(pattern.name)
    case 'AssignmentPattern':
      return eachName(pattern.left, found)
    case 'RestElement':
      return eachName(pattern.argument, found)
    case 'TSParameterProperty':
      return eachName(pattern.parameter, found)
    case 'ArrayPattern':
      return pattern.elements.forEach((element: any) => eachName(element, found))
    case 'ObjectPattern':
      return pattern.properties.forEach((property: any) => eachName(property.value ?? property, found))
  }
}

/**
 * Gone when the code runs: `declare const window: …`, `declare global { … }`, a signature with no body, and a namespace
 * that holds only types.
 */
function isErased(node: any): boolean {
  if (node.declare === true || ERASED.has(node.type)) return true
  if (node.type !== 'TSModuleDeclaration') return false

  return (node.body?.body ?? []).every((statement: any) => isErased(statement.declaration ?? statement))
}

/** The block that a node opens, or null. The value of a `switch` is outside the block of its cases. */
function blockOf(node: any): Place | null {
  if (node.type === 'SwitchStatement') return { start: node.cases[0]?.start ?? node.end, end: node.end }

  return BLOCKS.has(node.type) ? node : null
}

const childrenOf = (node: any): any[] => (visitorKeys[node.type] ?? []).flatMap((key) => node[key] ?? []).filter(Boolean)

/**
 * Finds where a file declares one of `wanted` itself. The answer says of an identifier whether it is the file's own name.
 * A name counts in its whole block, also in a function above the declaration, as in the language.
 */
export function ownNames(program: any, wanted: ReadonlySet<string>): (identifier: any) => boolean {
  const places = new Map<string, Place[]>()
  const erased: Place[] = []

  const declare = (place: Place, patterns: any[]): void => {
    for (const pattern of patterns) {
      eachName(pattern, (name) => {
        if (!wanted.has(name)) return
        const known = places.get(name)
        if (known) known.push(place)
        else places.set(name, [place])
      })
    }
  }

  const visit = (node: any, around: Place, aroundVar: Place): void => {
    if (isErased(node)) {
      // `@property({ … }) declare width: number`: the field is gone, its decorators run.
      const decorators = node.decorators ?? []
      for (const decorator of decorators) visit(decorator, around, aroundVar)
      erased.push({ start: decorators.at(-1)?.end ?? node.start, end: node.end })

      return
    }

    if (node.type === 'ImportDeclaration') {
      declare(around, node.specifiers.map((specifier: any) => specifier.local))
    } else if (node.type === 'VariableDeclaration') {
      declare(node.kind === 'var' ? aroundVar : around, node.declarations.map((declarator: any) => declarator.id))
    } else if (NAMED_DECLARATIONS.has(node.type)) {
      declare(around, [node.id])
    } else if (NAMED_EXPRESSIONS.has(node.type)) {
      declare(node, [node.id])
    } else if (node.type === 'CatchClause') {
      declare(node, [node.param])
    }
    const isFunction = FUNCTIONS.has(node.type)
    if (isFunction) declare(node, node.params)

    const inside = blockOf(node) ?? around
    const forVar = VAR_BLOCKS.has(node.type) ? node : aroundVar
    for (const child of childrenOf(node)) {
      // A `var` belongs to the body: the default of a parameter does not see it.
      visit(child, inside, isFunction && child === node.body ? child : forVar)
    }
  }
  visit(program, program, program)

  return (identifier) =>
    (places.get(identifier.name)?.some((place) => contains(place, identifier)) ?? false) ||
    erased.some((place) => contains(place, identifier))
}
