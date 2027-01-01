/**
 * `check-app-components` — a component of the app is mounted through `_appComponent`.
 *
 * In a compat app (`@pyreon/react-compat` and its siblings) a component of the
 * app only works inside the wrapper of its layer: that is where its hooks find
 * their state. JSX in the app gets the wrapper from the layer's own `jsx()`.
 * Our packages do not go through that `jsx()`, so a place that mounts a
 * component it was GIVEN (a route's page, `lazy()`, `styled(Own)`, a slot) has
 * to ask for it: `h(_appComponent(C), props)`. Without it the first hook of the
 * component throws "Hook called outside of a component render".
 *
 * The gate reads every source file of the published packages and reports each
 * `h(X, …)` and `<X …>` whose `X` is not known in its file: a parameter, a
 * property, a value from a call. A name that is imported, or declared at the
 * top of the file, is ours. A place that is right as it is says why:
 * `// door: <why>`; a whole folder of such places stands in `EXEMPT`.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSync } from 'oxc-parser'

type Node = { type: string; start: number; end: number; [key: string]: unknown }

export interface Place {
  file: string
  line: number
  code: string
}

const isNode = (v: unknown): v is Node => typeof v === 'object' && v !== null && typeof (v as Node).type === 'string'

function childrenOf(node: Node): Node[] {
  const out: Node[] = []
  for (const key in node) {
    if (key === 'typeAnnotation' || key === 'typeArguments' || key === 'returnType' || key === 'typeParameters') continue
    const v = node[key]
    if (Array.isArray(v)) out.push(...v.filter(isNode))
    else if (isNode(v)) out.push(v)
  }

  return out
}

/** `x as T`, `x!`, `(x)`, `x satisfies T`, `x<T>`: the value inside. */
function bare(node: Node): Node {
  let n = node
  while (/^(TSAsExpression|TSNonNullExpression|TSSatisfiesExpression|TSTypeAssertion|TSInstantiationExpression|ParenthesizedExpression)$/.test(n.type)) {
    n = n.expression as Node
  }

  return n
}

/** Names a pattern binds: `{ a, b: c = 1, ...rest }`, `[x]`, `y`. */
function names(pattern: Node | null, out: string[] = []): string[] {
  if (!pattern) return out
  if (pattern.type === 'Identifier') out.push(pattern.name as string)
  else if (pattern.type === 'AssignmentPattern') names(pattern.left as Node, out)
  else if (pattern.type === 'RestElement') names(pattern.argument as Node, out)
  else if (pattern.type === 'Property') names(pattern.value as Node, out)
  else if (pattern.type === 'ArrayPattern') for (const e of pattern.elements as (Node | null)[]) names(e, out)
  else if (pattern.type === 'ObjectPattern') for (const p of pattern.properties as Node[]) names(p, out)
  else if (pattern.type === 'TSParameterProperty') names(pattern.parameter as Node, out)

  return out
}

/** What a name stands for: `null` is a value the file cannot know. */
type Scope = Map<string, Node | 'ours' | null>

const isFunction = (n: Node): boolean => /^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(n.type)

/** The declarations directly in a block, hoisted to its start. */
function declare(body: Node[], scope: Scope, top: boolean): void {
  for (const statement of body) {
    const d = /^Export(Named|Default)Declaration$/.test(statement.type) ? (statement.declaration as Node | null) : statement
    if (statement.type === 'ImportDeclaration') {
      for (const s of statement.specifiers as Node[]) scope.set((s.local as Node).name as string, 'ours')
    }
    if (!d) continue
    if ((d.type === 'FunctionDeclaration' || d.type === 'ClassDeclaration') && d.id) scope.set((d.id as Node).name as string, 'ours')
    if (d.type === 'VariableDeclaration') {
      for (const v of d.declarations as Node[]) {
        const id = v.id as Node
        if (id.type === 'Identifier') scope.set(id.name as string, top ? 'ours' : ((v.init as Node | null) ?? null))
        else for (const name of names(id)) scope.set(name, null)
      }
    }
  }
}

const lookup = (scopes: Scope[], name: string): Node | 'ours' | null | undefined => {
  for (let i = scopes.length - 1; i >= 0; i--) if (scopes[i]!.has(name)) return scopes[i]!.get(name)

  return undefined
}

const KNOWN = /^(Literal|TemplateLiteral|JSXNamespacedName|ClassExpression|TaggedTemplateExpression)$/

/**
 * A component made by one of our factories, at the top of the file or not: what
 * the factory does with the component it gets is checked where it is written.
 */
const FACTORY = /^(_appComponent|nativeCompat|createContext|lazy|styled|attrs|rocketstyle|defineComponent|create[A-Z]\w*)$/

const nameOf = (node: Node): string => (node.type === 'Identifier' ? (node.name as string) : '')

/** Is this the type of an element the file itself knows? */
function known(node: Node, scopes: Scope[], seen = new Set<Node>()): boolean {
  const n = bare(node)
  if (seen.has(n)) return true
  seen.add(n)
  const both = (a: unknown, b: unknown): boolean => known(a as Node, scopes, seen) && known(b as Node, scopes, seen)
  if (KNOWN.test(n.type) || isFunction(n)) return true
  if (n.type === 'ConditionalExpression') return both(n.consequent, n.alternate)
  if (n.type === 'LogicalExpression') return both(n.operator === '&&' ? n.right : n.left, n.right)
  if (n.type === 'CallExpression') return FACTORY.test(nameOf(bare(n.callee as Node)))
  if (n.type !== 'Identifier' && n.type !== 'JSXIdentifier') return false
  const name = n.name as string
  if (n.type === 'JSXIdentifier' && /^[a-z]/.test(name)) return true
  const v = lookup(scopes, name)

  return v === 'ours' || (!!v && known(v, scopes, seen))
}

/** The names a node brings in for what is inside it. */
function opened(node: Node): Scope | undefined {
  const scope: Scope = new Map()
  const unknown = (pattern: Node): void => {
    for (const name of names(pattern)) scope.set(name, null)
  }
  if (/^(Program|BlockStatement|StaticBlock)$/.test(node.type)) {
    declare(node.body as Node[], scope, node.type === 'Program')
  } else if (isFunction(node)) {
    const params = node.params as Node[] | { items?: Node[] }
    for (const p of Array.isArray(params) ? params : (params.items ?? [])) unknown(p)
  } else if (/^For(In|Of)?Statement$/.test(node.type)) {
    const left = (node.left ?? node.init) as Node | null
    if (left?.type === 'VariableDeclaration') for (const v of left.declarations as Node[]) unknown(v.id as Node)
  } else return undefined

  return scope
}

/** What `h(X, …)` or `<X …>` mounts. */
function mounted(node: Node, scopes: Scope[]): Node | undefined {
  if (node.type === 'JSXOpeningElement') return node.name as Node
  if (node.type !== 'CallExpression') return undefined
  const callee = nameOf(bare(node.callee as Node))
  if (!/^(h|_h|pyreonH|jsx|jsxs)$/.test(callee) || lookup(scopes, callee) !== 'ours') return undefined
  const type = (node.arguments as Node[])[0]

  return type?.type === 'SpreadElement' ? undefined : type
}

export function judge(file: string, code: string): Place[] {
  const found: Place[] = []
  const { program } = parseSync(file, code)
  const lineOf = (at: number): number => code.slice(0, at).split('\n').length
  const lines = code.split('\n')
  /** `// door: <why>` on the line, or on the one above. */
  const said = (line: number): boolean => /(\/\/|\/\*) door: \S/.test(`${lines[line - 1]}\n${lines[line - 2] ?? ''}`)
  const visit = (node: Node, scopes: Scope[]): void => {
    const scope = opened(node)
    const inner = scope ? [...scopes, scope] : scopes
    const type = mounted(node, scopes)
    if (type && !known(type, inner) && !said(lineOf(node.start))) {
      found.push({ file, line: lineOf(node.start), code: code.slice(node.start, node.end).split('\n')[0]!.slice(0, 100) })
    }
    for (const child of childrenOf(node)) visit(child, inner)
  }
  visit(program as unknown as Node, [])

  return found
}

const SKIP = /(^|\/)(tests|__tests__|node_modules|lib|bench|scripts|templates|dist)(\/|$)|\.(test|bench|d)\.tsx?$/

function sources(root: string, dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (SKIP.test(relative(root, path))) continue
    if (statSync(path).isDirectory()) sources(root, path, out)
    else if (/\.tsx?$/.test(name)) out.push(path)
  }

  return out
}

/** Folders and files whose places all have the same reason. One that covers no place any more fails. */
export const EXEMPT: Record<string, string> = {
  'packages/core/core/src/jsx-runtime.ts': 'the JSX runtime itself',
  'packages/core/runtime-dom/src/transition-group.ts': 'takes a tag name',
  'packages/fundamentals/a11y/src/visually-hidden.tsx': 'takes a tag name',
  'packages/fundamentals/charts/src/engine/grammar.tsx': 'the chart components of its own registry',
  'packages/ui-system/elements/src/Overlay/component.tsx': 'the Provider of its own hook',
  'packages/ui-system/kinetic/src/kinetic/': 'takes tag names',
  'packages/ui-system/unistyle/src/cpse-styled.tsx': 'takes a tag name',
  'packages/tools/react-compat/': 'a layer: wraps itself',
  'packages/tools/preact-compat/': 'a layer: wraps itself',
  'packages/tools/vue-compat/': 'a layer: wraps itself',
  'packages/tools/solid-compat/': 'a layer: wraps itself',
  'packages/tools/svelte-compat/': 'a layer: wraps itself',
  'packages/tools/loom/': 'its own page, not the app',
  'packages/tools/atlas/':
    "its own page; the project's components go through `appComponent` (verify/harness.ts) and `_appComponent` (dev/catalog-module.ts)",
}

export interface Report {
  places: Place[]
  /** Exemptions no place needs. */
  idle: string[]
}

/** Every place in the packages, without the exempt ones. */
export function check(root: string): Report {
  const places: Place[] = []
  const used = new Set<string>()
  for (const kind of ['core', 'fundamentals', 'tools', 'ui-system', 'ui', 'zero']) {
    for (const pkg of readdirSync(join(root, 'packages', kind))) {
      const src = join(root, 'packages', kind, pkg, 'src')
      if (!existsSync(src)) continue
      for (const path of sources(root, src)) {
        const file = relative(root, path)
        const reason = Object.keys(EXEMPT).find((prefix) => file.startsWith(prefix))
        const found = judge(file, readFileSync(path, 'utf8'))
        if (reason && found.length) used.add(reason)
        else places.push(...found)
      }
    }
  }

  return { places, idle: Object.keys(EXEMPT).filter((prefix) => !used.has(prefix)) }
}

if (import.meta.main) {
  const { places, idle } = check(resolve(dirname(fileURLToPath(import.meta.url)), '..'))
  for (const p of places) console.error(`✗ ${p.file}:${p.line}  ${p.code}`)
  for (const prefix of idle) console.error(`✗ EXEMPT "${prefix}" covers no place any more: remove it`)
  if (places.length) {
    console.error(
      `\n${places.length} place(s) mount a component they were given without asking the compat layer for its wrapper. ` +
        "In a React app its hooks throw there. Write `h(_appComponent(C), props)` (from '@pyreon/core/internal'), " +
        'or `// door: <why>` when the component is ours or a tag name.',
    )
  }
  if (places.length || idle.length) process.exit(1)
  console.log('✓ check-app-components: every component of the app is mounted through `_appComponent`')
}
