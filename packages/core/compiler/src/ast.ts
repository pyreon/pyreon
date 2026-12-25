/**
 * AST helpers that every pass of the compiler shares: the JSX transform, the
 * plain pre-pass, its migration and the route conventions.
 */

// oxlint-disable-next-line typescript/no-explicit-any
type N = any

/** Value-transparent wrappers: parentheses and TS type layers. */
export const TYPE_LAYERS: ReadonlySet<string> = new Set([
  'ParenthesizedExpression',
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
  'TSTypeAssertion',
])

/** Function nodes: their body runs only when called. */
export const FUNCTION_NODE_TYPES: ReadonlySet<string> = new Set(['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration'])

/** Statements that declare the one name in their `id`. */
export const NAMED_DECLARATIONS: ReadonlySet<string> = new Set([
  'FunctionDeclaration',
  'TSDeclareFunction',
  'ClassDeclaration',
  'TSEnumDeclaration',
])

/**
 * The value of an accessor `() => value`. A function with parameters or an `async`
 * one is no accessor: its body means nothing without the function around it.
 */
export function accessorValue(node: N): N | null {
  return node.type === 'ArrowFunctionExpression' && !node.async && !node.params?.length && node.body?.type !== 'BlockStatement'
    ? node.body
    : null
}

/** `node` without the parentheses and TS type layers around it. */
export function unwrapTypeLayers(node: N): N {
  let cur = node
  while (cur && TYPE_LAYERS.has(cur.type)) cur = cur.expression

  return cur
}

/**
 * Every identifier a PATTERN binds or an assignment target writes: nested object
 * and array patterns, defaults (`{ a = 1 }`), rest (`...r`), TS parameter
 * properties, and a target inside type layers (`n!++`, `(n as number) = 6`). A
 * member target (`a.b = 1`) writes no name.
 */
export function eachPatternIdentifier(p: N | null | undefined, cb: (id: N) => void): void {
  const node = unwrapTypeLayers(p)
  switch (node?.type) {
    case 'Identifier':
      cb(node)
      break
    case 'ObjectPattern':
      for (const prop of node.properties ?? []) eachPatternIdentifier(prop.type === 'RestElement' ? prop : (prop.value ?? prop.key), cb)
      break
    case 'ArrayPattern':
      for (const el of node.elements ?? []) eachPatternIdentifier(el, cb)
      break
    case 'AssignmentPattern':
      eachPatternIdentifier(node.left, cb)
      break
    case 'RestElement':
      eachPatternIdentifier(node.argument, cb)
      break
    case 'TSParameterProperty':
      eachPatternIdentifier(node.parameter, cb)
      break
  }
}

/**
 * Does the identifier `node` only NAME something? The property of `a.b`, the key
 * of an object or class member, a label, the own name of a declaration, `meta` in
 * `import.meta`. Every other identifier stands for a variable.
 */
export function isNamePosition(node: N, parent: N | null | undefined): boolean {
  if (!parent) return false
  if (parent.id === node || parent.label === node) return true

  return !parent.computed && (parent.property === node || parent.key === node)
}

/** The names of `eachPatternIdentifier`, added to `out`. */
export function collectPatternNames(p: N | null | undefined, out: string[] | Set<string>): void {
  eachPatternIdentifier(p, (id) => (Array.isArray(out) ? out.push(id.name) : out.add(id.name)))
}

/** The variables that `node` itself writes: an assignment, an update, the head of a `for…in` or `for…of`. */
export function eachWriteTarget(node: N, cb: (id: N) => void): void {
  switch (node.type) {
    case 'AssignmentExpression':
    case 'ForInStatement':
    case 'ForOfStatement':
      eachPatternIdentifier(node.left, cb)
      break
    case 'UpdateExpression':
      eachPatternIdentifier(node.argument, cb)
      break
  }
}

/** Children a value walk leaves out: they hold types only. */
const TYPE_KEYS: ReadonlySet<string> = new Set(['typeAnnotation', 'typeParameters', 'returnType'])

/**
 * Does `test` answer `true` for a node in the tree `root`? `false` keeps the walk
 * out of that node, `undefined` goes on with its children.
 */
export function someNode(root: N, test: (n: N) => boolean | undefined): boolean {
  if (!root || typeof root !== 'object') return false
  if (Array.isArray(root)) return root.some((c) => someNode(c, test))
  if (typeof root.type !== 'string') return false

  return test(root) ?? Object.keys(root).some((key) => !TYPE_KEYS.has(key) && someNode(root[key], test))
}

/**
 * The ONE tag rule, shared by every "is this a component?" decision (#4368).
 * An identifier tag names a DOM element when its first character is an ASCII
 * lowercase letter (`div`, `my-el`) — the rule the downstream JSX transforms
 * (TypeScript, esbuild, oxc, Babel) use to choose a string tag over a value —
 * and a component otherwise (`Comp`, `_Comp`, `$Comp`). Mirrors
 * `is_lower_case` / `is_component_tag` in `native/src/lib.rs`.
 */
export function isLowerCase(s: string): boolean {
  const c = s.charCodeAt(0)
  return c >= 97 && c <= 122
}

/** Identifier tag that names a component (see `isLowerCase`). */
export function isComponentTag(tag: string): boolean {
  return tag.length > 0 && !isLowerCase(tag)
}

/**
 * Is this JSX element a COMPONENT? A member tag (`<m.X>`, `<UI.Button>`,
 * `<Ctx.Provider>`, `<motion.div>`, `<this.X>`) always is — it names a value,
 * as in every JSX dialect — and an identifier tag is by `isComponentTag`. A
 * namespaced tag (`<svg:a>`) is not. Every component form compiles the same:
 * `_rp` / `_pp` / `_rpd` props, `_wrapSpread` spreads, accessor children.
 * Mirrors `is_component_element` (lib.rs).
 */
export function isComponentElement(node: N): boolean {
  const name = node?.openingElement?.name
  if (!name) return false
  if (name.type === 'JSXMemberExpression') return true

  return name.type === 'JSXIdentifier' && isComponentTag(name.name as string)
}
