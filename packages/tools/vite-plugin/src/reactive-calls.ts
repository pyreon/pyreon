/**
 * The `signal` / `computed` / `effect` calls of a module, and the dev-only
 * edits made from them: the hot-reload rewrite of module-scope signals and the
 * debug name + source location devtools shows.
 *
 * Whether some text is a call, how many arguments it has, where they end and
 * whether its declaration is at module scope are questions about syntax. An
 * apostrophe in a comment, a bracket in a regex literal or a comma in JSX text
 * looks like code to a text scanner, and the edit then lands inside another
 * call. So the parser answers all of them, once per module. A module that does
 * not parse has no calls here and gets no edit: a debug name is never worth a
 * wrong one.
 */
import { type CallExpression, type Program, Visitor } from 'oxc-parser'
import { langOf } from './ast-rewrite'
import { parseOxc } from './oxc-parse'
import type { TextEdit } from './source-map-chain'
import { _computeLineStarts, _maskComments, _offsetToLineCol } from './source-scan'

/** The `const` / `let` declarator whose initializer starts with a call. */
interface Binding {
  readonly name: string
  /** Where the declaration (`const` / `let`) starts. */
  readonly start: number
  readonly moduleScope: boolean
  /** The initializer is the call itself, not `signal(0) as T` or `signal(0).peek()`. */
  readonly whole: boolean
  /** `const name = …`: the first declarator, a `\w` name, no type annotation. */
  readonly plain: boolean
}

export interface ReactiveCall {
  readonly callee: 'signal' | 'computed' | 'effect'
  readonly start: number
  /** Just after the opening paren. */
  readonly argsStart: number
  /** At the closing paren. */
  readonly argsEnd: number
  readonly hasTypeArguments: boolean
  /** Exactly one argument, and not a spread: an options argument may follow it. */
  readonly takesOptions: boolean
  readonly trailingComma: boolean
  readonly binding: Binding | undefined
}

/** A call that declares a signal at module scope. */
interface ModuleSignal extends ReactiveCall {
  readonly binding: Binding
}

export interface ReactiveCalls {
  readonly calls: readonly ReactiveCall[]
  /** `import { signal } from '@pyreon/…'`: the name `signal` is Pyreon's own. */
  readonly importsSignal: boolean
}

const NONE: ReactiveCalls = { calls: [], importsSignal: false }

/**
 * Can the module hold a call at all? Most modules cannot, and are never parsed.
 * What may follow the name: arguments, type arguments or a comment.
 */
const CALL_TEXT_RE = /(?<![\w$.])(?:signal|computed|effect)\s*[(</]/

/** Read the reactive calls of `code`, in source order. */
export function readReactiveCalls(code: string, moduleId: string): ReactiveCalls {
  if (!CALL_TEXT_RE.test(code)) return NONE
  const file = moduleId.split('?')[0]!
  // A `.pyreon` module is TSX to the compiler, and its types are still there.
  const lang = file.endsWith('.pyreon') ? 'tsx' : langOf(file)
  // oxc reports a syntax error in `errors` rather than throwing.
  const parsed = parseOxc(file, code, { sourceType: 'module', lang })
  if (parsed.errors.length > 0) return NONE
  const { program } = parsed

  const moduleScope = moduleScopeDeclarations(program)
  /** By the start of the initializer, which is the start of a call it begins with. */
  const bindings = new Map<number, Binding>()
  const calls: ReactiveCall[] = []

  new Visitor({
    VariableDeclaration(node) {
      if (node.kind !== 'const' && node.kind !== 'let') return
      for (const [index, { id, init }] of node.declarations.entries()) {
        if (id.type !== 'Identifier' || !init) continue
        bindings.set(init.start, {
          name: id.name,
          start: node.start,
          moduleScope: moduleScope.has(node.start),
          whole: init.type === 'CallExpression' && init.callee.type === 'Identifier',
          plain: index === 0 && !id.typeAnnotation && /^\w+$/.test(id.name),
        })
      }
    },
    CallExpression(node) {
      const callee = reactiveCallee(node)
      if (callee) calls.push(describeCall(code, node, callee, bindings.get(node.start)))
    },
  }).visit(program)

  return { calls, importsSignal: importsPyreonSignal(program) }
}

function reactiveCallee({ callee, optional }: CallExpression): ReactiveCall['callee'] | undefined {
  if (optional || callee.type !== 'Identifier') return undefined
  const { name } = callee
  return name === 'signal' || name === 'computed' || name === 'effect' ? name : undefined
}

function describeCall(
  code: string,
  node: CallExpression,
  callee: ReactiveCall['callee'],
  binding: Binding | undefined,
): ReactiveCall {
  const args = node.arguments
  const argsEnd = node.end - 1
  // Outside the arguments a call holds only punctuation and comments.
  const beforeArgs = (node.typeArguments ?? node.callee).end
  const paren = _maskComments(code.slice(beforeArgs, args[0]?.start ?? node.end)).indexOf('(')
  const last = args.at(-1)

  return {
    callee,
    start: node.start,
    argsStart: beforeArgs + paren + 1,
    argsEnd,
    hasTypeArguments: !!node.typeArguments,
    takesOptions: args.length === 1 && args[0]!.type !== 'SpreadElement',
    trailingComma: last !== undefined && _maskComments(code.slice(last.end, argsEnd)).includes(','),
    binding,
  }
}

/** The starts of the declarations that are statements of the module itself. */
function moduleScopeDeclarations(program: Program): Set<number> {
  const starts = new Set<number>()
  for (const statement of program.body) {
    const node = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement
    if (node?.type === 'VariableDeclaration') starts.add(node.start)
  }

  return starts
}

function importsPyreonSignal(program: Program): boolean {
  return program.body.some(
    (s) =>
      s.type === 'ImportDeclaration' &&
      s.importKind !== 'type' &&
      s.source.value.startsWith('@pyreon/') &&
      s.specifiers.some(
        (sp) =>
          sp.type === 'ImportSpecifier' &&
          sp.imported.type === 'Identifier' &&
          sp.imported.name === 'signal' &&
          sp.local.name === 'signal',
      ),
  )
}

/**
 * The module-scope signals of a store (a script module the JSX compile never
 * sees): every declaration that is a call of Pyreon's own `signal`, typed,
 * exported or one of several in a statement. The HMR runtime hands the
 * function an options argument and reads `.peek()`, so a `signal` from
 * anywhere else is left alone. So is a signal in an object, a function or a
 * block, which is no module state of its own.
 */
export function storeSignals({ calls, importsSignal }: ReactiveCalls): ModuleSignal[] {
  return importsSignal ? calls.filter(isModuleSignal).filter((c) => c.binding.whole) : []
}

/**
 * The module-scope signals of a component module: those of a store, and
 * `const name = signal(…)` also where `signal` is not a direct Pyreon import
 * (an app's own re-export, an auto-import).
 */
export function componentModuleSignals({ calls, importsSignal }: ReactiveCalls): ModuleSignal[] {
  return calls
    .filter(isModuleSignal)
    .filter(({ binding }) => binding.plain || (importsSignal && binding.whole))
}

function isModuleSignal(call: ReactiveCall): call is ModuleSignal {
  return call.callee === 'signal' && call.binding?.moduleScope === true
}

/**
 * Route module-scope signals through the HMR runtime, which keeps their value
 * across a hot reload: `signal<T>(` becomes `__hmr_signal(<id>, "<name>",
 * signal, `. The arguments and the closing paren keep their mapped positions.
 */
export function hotSignalEdits(signals: readonly ModuleSignal[], moduleId: string): TextEdit[] {
  const id = JSON.stringify(moduleId)

  return signals.map((c) => ({
    start: c.start,
    end: c.argsStart,
    text: `__hmr_signal(${id}, ${JSON.stringify(c.binding.name)}, signal, `,
  }))
}

/**
 * Give calls without an options argument one that names them for devtools:
 *
 *   `const count = signal(0)`  →  `signal(0, { name: "count", __sourceLocation: {…} })`
 *   `effect(() => log())`      →  `effect(() => log(), { __sourceLocation: {…} })`
 *
 * `const x = signal | computed | effect (…)` gets both, any other `effect(…)`
 * the location alone. `@pyreon/reactivity` reads `__sourceLocation` instead of
 * capturing `new Error().stack` per node, about 2.2 µs each while devtools is
 * open. `line` / `col` are positions in the source: `toSource` traces them back
 * through the compile, and a position it cannot map is reported as compiled.
 */
export function signalNameEdits(
  code: string,
  calls: readonly ReactiveCall[],
  moduleId: string,
  toSource: (line: number, col: number) => { line: number; col: number } | null,
): TextEdit[] {
  const file = JSON.stringify(moduleId)
  let lineStarts: number[] | undefined
  const edits: TextEdit[] = []
  for (const call of calls) {
    if (!call.takesOptions || call.hasTypeArguments) continue
    const binding = call.binding?.plain ? call.binding : undefined
    if (!binding && call.callee !== 'effect') continue
    lineStarts ??= _computeLineStarts(code)
    const here = _offsetToLineCol((binding ?? call).start, lineStarts)
    const { line, col } = toSource(here.line, here.col) ?? here
    const name = binding ? `name: ${JSON.stringify(binding.name)}, ` : ''
    const comma = call.trailingComma ? '' : ','
    edits.push({
      start: call.argsEnd,
      end: call.argsEnd,
      text: `${comma} { ${name}__sourceLocation: { file: ${file}, line: ${line}, col: ${col} } }`,
    })
  }

  return edits
}
