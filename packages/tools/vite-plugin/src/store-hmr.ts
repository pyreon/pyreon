/**
 * Hot reload for the top-level signals of an app's script modules (stores):
 * `.ts` / `.mts` / `.js` / `.mjs` files the JSX compile never sees (#5097).
 *
 * The `.tsx` path rewrites module-scope signals with a line regex over the
 * compiled output. A store is written by hand and usually typed, so this pass
 * reads the module's top-level declarations from the AST instead: a type
 * annotation (`const user: Signal<User | null> = signal(null)`), type
 * arguments (`signal<User | null>(null)`), `export`, and several declarators
 * in one statement are all handled. Only a call of `signal` imported
 * unrenamed from a Pyreon package is rewritten, since the HMR runtime passes
 * it an options argument and reads `.peek()`. A signal inside an object
 * (`const cart = { items: signal([]) }`), a function or a block is not module
 * state of its own and is left as it is.
 */
import { realpathSync } from 'node:fs'
import { resolve as pathResolve } from 'node:path'
import { normalizePath } from 'vite'
import { parseOxc } from './oxc-parse'

/** A replacement of `code.slice(start, end)`, in the shape `SourceMapChain.edit` takes. */
export interface StoreSignalEdit {
  start: number
  end: number
  text: string
}

interface Span {
  readonly type: string
  readonly start: number
  readonly end: number
}

interface Ident extends Span {
  readonly name: string
}

interface CallNode extends Span {
  readonly callee: Span & { readonly name?: string }
  readonly typeArguments?: Span | null
}

interface Declarator extends Span {
  readonly id: Span & { readonly name?: string }
  readonly init?: (Span & Partial<CallNode>) | null
}

interface Declaration extends Span {
  readonly kind?: string
  readonly declarations?: readonly Declarator[]
}

interface Specifier extends Span {
  readonly imported?: Ident
  readonly local?: Ident
}

interface Statement extends Span {
  readonly declaration?: Declaration | null
  readonly source?: Span & { readonly value?: string }
  readonly specifiers?: readonly Specifier[]
  readonly importKind?: string
}

/** `import { signal } from '@pyreon/…'`: the local name `signal` is Pyreon's own. */
function importsPyreonSignal(body: readonly Statement[]): boolean {
  return body.some(
    (s) =>
      s.type === 'ImportDeclaration' &&
      s.importKind !== 'type' &&
      typeof s.source?.value === 'string' &&
      s.source.value.startsWith('@pyreon/') &&
      (s.specifiers ?? []).some(
        (sp) => sp.type === 'ImportSpecifier' && sp.imported?.name === 'signal' && sp.local?.name === 'signal',
      ),
  )
}

/** The top-level `const` / `let` declarations, exported or not. */
function topLevelDeclarations(body: readonly Statement[]): Declaration[] {
  const out: Declaration[] = []
  for (const s of body) {
    const decl: Declaration | null | undefined =
      s.type === 'VariableDeclaration' ? s : s.type === 'ExportNamedDeclaration' ? s.declaration : undefined
    if (decl?.type === 'VariableDeclaration' && (decl.kind === 'const' || decl.kind === 'let')) out.push(decl)
  }

  return out
}

/**
 * The edits that route each top-level `signal(…)` declaration of `code`
 * through the HMR runtime: `signal<T>(` becomes
 * `__hmr_signal(<id>, "<name>", signal, `, the arguments and the closing
 * paren keep their positions. Empty when the module has none, or when it does
 * not parse (the module is then served as written).
 */
export function storeSignalEdits(code: string, moduleId: string, filename: string): StoreSignalEdit[] {
  // oxc reports a syntax error in `errors` rather than throwing.
  const parsed = parseOxc(filename, code, { sourceType: 'module' })
  if (parsed.errors.length > 0) return []
  const body = parsed.program.body as unknown as readonly Statement[]
  if (!importsPyreonSignal(body)) return []

  const id = JSON.stringify(moduleId)
  const edits: StoreSignalEdit[] = []
  for (const decl of topLevelDeclarations(body)) {
    for (const d of decl.declarations ?? []) {
      const init = d.init
      if (d.id.type !== 'Identifier' || init?.type !== 'CallExpression') continue
      if (init.callee?.type !== 'Identifier' || init.callee.name !== 'signal') continue
      // A call's `(` follows its callee or its type arguments.
      const open = code.indexOf('(', (init.typeArguments ?? init.callee).end)
      edits.push({
        start: init.start,
        end: open + 1,
        text: `__hmr_signal(${id}, ${JSON.stringify(d.id.name)}, signal, `,
      })
    }
  }

  return edits
}

/**
 * Whether `id` is a script module of the app itself: inside the Vite root
 * (its spelling or its real path, since Vite ids are real paths), and, on the
 * path below the root, not in `node_modules`, `tests/` or `__tests__/`, and
 * not a test, config or declaration file (those run in Node or the test
 * runner, not in the module graph hot reload updates).
 */
export function createAppScriptFilter(root: () => string): (id: string) => boolean {
  let roots: string[] | undefined

  return (id) => {
    roots ??= rootSpellings(root())
    const file = id.split('?')[0]!
    const base = roots.find((r) => file.startsWith(r))
    if (base === undefined) return false
    const rel = file.slice(base.length)

    return (
      !/(?:^|\/)(?:node_modules|tests|__tests__)\//.test(rel) &&
      !/\.(?:test|spec|config|d)\.[cm]?[jt]s$/.test(rel)
    )
  }
}

function rootSpellings(root: string): string[] {
  const given = normalizePath(pathResolve(root))
  let real = given
  try {
    real = normalizePath(realpathSync(given))
  } catch {
    // A root that does not exist yet: its spelling is all there is.
  }

  return [...new Set([given, real])].map((r) => `${r}/`)
}
