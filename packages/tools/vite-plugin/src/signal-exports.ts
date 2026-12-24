/**
 * Which exports of the app's modules are signals, so that a module importing
 * one can read it like a local signal: `{count}` in JSX becomes a read of
 * `count()`.
 *
 * Being wrong here changes what the importing module does. A `count` that
 * only looks like a signal, in a commented-out line or a template literal, is
 * then called in every module that imports it. So both sides, the exports and
 * the imports, are read from the syntax tree; the text is only asked whether
 * there is anything to read.
 */
import { detectPlain } from '@pyreon/compiler'
import type {
  ExportDefaultDeclaration,
  ExportNamedDeclaration,
  Expression,
  ImportDeclaration,
  Program,
  VariableDeclaration,
} from 'oxc-parser'
import type { ModuleSyntax } from './module-syntax'

/** Module id → the names it exports a signal under (`default` included). */
export type SignalExports = ReadonlyMap<string, ReadonlySet<string>>

// Where a comment starts between two words, the answer is "maybe". Reading on
// to its end, for each word again, takes long in a file with many comments.
const COMMENT = '/[/*]'
const CALL = String.raw`[\s(]*(?:${COMMENT}|(?:signal|computed)\b)`
const DECLARED = String.raw`\bconst\s*(?:${COMMENT}|\w+\s*(?:${COMMENT}|=${CALL}))`
const DECLARED_CALL_RE = new RegExp(DECLARED)

const EXPORTED_CALL_RE = new RegExp(
  String.raw`\bexport\s*(?:${COMMENT}|${DECLARED}|default\b${CALL})`,
)

const EXPORT_LIST_RE = new RegExp(String.raw`\bexport\s*(?:${COMMENT}|\{)`)

/** Can the module export a signal at all? Most modules cannot, and are not parsed for it. */
function mayExportSignals(code: string): boolean {
  return EXPORTED_CALL_RE.test(code) || (EXPORT_LIST_RE.test(code) && DECLARED_CALL_RE.test(code))
}

/**
 * The names under which a module exports a signal:
 *
 *   1. `export const x = signal(…)` / `computed(…)`
 *   2. `const x = signal(…)` with `export { x }` or `export { x as y }`
 *   3. `export default signal(…)`
 *
 * and, in a Plain Mode module, the first two forms with `state(…)`,
 * `state.raw(…)` or `derived(…)` and any of `let`, `const` and `var`.
 *
 * Not recognised: a re-export (`export { x } from './signals'`), a binding
 * with a type annotation, a second declarator in one statement and a name with
 * a `$`.
 */
export function exportedSignals(module: ModuleSyntax): ReadonlySet<string> {
  const names = new Set<string>()
  const plain = detectPlain(module.code)
  if (!plain && !mayExportSignals(module.code)) return names
  const { program } = module
  if (!program) return names

  const markers = plain ? plainMarkers(program) : undefined
  const declared = new Set<string>()
  for (const s of program.body) {
    const exported = s.type === 'ExportNamedDeclaration'
    const declaration = exported ? s.declaration : s
    if (declaration?.type === 'VariableDeclaration') {
      const name = signalName(declaration, markers)
      if (name) (exported ? names : declared).add(name)
    } else if (s.type === 'ExportDefaultDeclaration' && isClassicCall(s.declaration)) {
      names.add('default')
    }
  }
  for (const s of program.body) {
    if (s.type === 'ExportNamedDeclaration' && !s.source) addListed(s, declared, names)
  }

  return names
}

/** Add the names an `export { x, y as z }` gives to the declared signals. */
function addListed(
  { specifiers }: ExportNamedDeclaration,
  declared: ReadonlySet<string>,
  names: Set<string>,
): void {
  for (const { local, exported, exportKind } of specifiers) {
    const isName = local.type === 'Identifier' && exported.type === 'Identifier'
    if (isName && exportKind !== 'type' && declared.has(local.name)) names.add(exported.name)
  }
}

interface PlainMarkers {
  readonly state: ReadonlySet<string>
  readonly derived: ReadonlySet<string>
}

/** The name a declaration gives a signal, or `undefined` when it declares something else. */
function signalName(
  { kind, declarations }: VariableDeclaration,
  markers: PlainMarkers | undefined,
): string | undefined {
  const first = declarations[0]
  if (first?.id.type !== 'Identifier' || first.id.typeAnnotation || !first.init) return undefined
  if (first.id.name.includes('$')) return undefined
  if (kind === 'const' && isClassicCall(first.init)) return first.id.name
  if (markers && isPlainCall(first.init, markers)) return first.id.name

  return undefined
}

function isClassicCall(value: ExportDefaultDeclaration['declaration']): boolean {
  const callee = calleeOf(value)

  return callee?.type === 'Identifier' && (callee.name === 'signal' || callee.name === 'computed')
}

function isPlainCall(value: Expression, { state, derived }: PlainMarkers): boolean {
  const callee = calleeOf(value)
  if (callee?.type === 'Identifier') return state.has(callee.name) || derived.has(callee.name)

  return (
    callee?.type === 'MemberExpression' &&
    callee.object.type === 'Identifier' &&
    state.has(callee.object.name) &&
    callee.property.type === 'Identifier' &&
    callee.property.name === 'raw'
  )
}

/** What a value calls when it is a call itself, with or without a type assertion around it. */
function calleeOf(value: ExportDefaultDeclaration['declaration']): Expression | undefined {
  let node = value
  while (
    node.type === 'TSAsExpression' ||
    node.type === 'TSSatisfiesExpression' ||
    node.type === 'TSNonNullExpression' ||
    node.type === 'ParenthesizedExpression'
  ) {
    node = node.expression
  }

  return node.type === 'CallExpression' ? node.callee : undefined
}

/**
 * The local names of the Plain Mode markers. The canonical ones always count:
 * a `'use plain'` module has no import. An alias counts when it comes from the
 * marker package (`import { state as s } from '@pyreon/core/plain'`).
 */
function plainMarkers(program: Program): PlainMarkers {
  const state = new Set(['state'])
  const derived = new Set(['derived'])
  for (const s of program.body) {
    if (s.type !== 'ImportDeclaration' || s.source.value !== '@pyreon/core/plain') continue
    for (const sp of s.specifiers) {
      if (sp.type !== 'ImportSpecifier' || sp.imported.type !== 'Identifier') continue
      if (sp.imported.name === 'state') state.add(sp.local.name)
      else if (sp.imported.name === 'derived') derived.add(sp.local.name)
    }
  }

  return { state, derived }
}

/**
 * The local names a module binds to signals of other modules, through
 * `import { x, y as z } from …` or `import x from …`.
 *
 * Not recognised: an import that mixes both forms and a default import under a
 * name with a `$`.
 */
export async function importedSignals(
  module: ModuleSyntax,
  exports: SignalExports,
  resolve: (source: string) => Promise<string | null>,
): Promise<string[]> {
  if (exports.size === 0 || !module.code.includes('import') || !module.program) return []
  const locals: string[] = []
  for (const s of module.program.body) {
    if (s.type !== 'ImportDeclaration' || !bindsValues(s)) continue
    const id = await resolve(s.source.value)
    const signals = id === null ? undefined : exports.get(id)
    if (signals) locals.push(...signalLocals(s, signals))
  }

  return locals
}

/**
 * Does the import bind values by name? No other source is resolved: a dev
 * server bundles each package it is asked for, and a package that gives only
 * types may not run in a browser at all.
 */
function bindsValues({ importKind, specifiers }: ImportDeclaration): boolean {
  if (importKind === 'type') return false

  return specifiers.some(
    (sp) =>
      sp.type === 'ImportDefaultSpecifier' ||
      (sp.type === 'ImportSpecifier' && sp.importKind !== 'type'),
  )
}

function signalLocals({ specifiers }: ImportDeclaration, signals: ReadonlySet<string>): string[] {
  const only = specifiers.length === 1 ? specifiers[0]! : undefined
  if (only?.type === 'ImportDefaultSpecifier') {
    const { name } = only.local

    return signals.has('default') && !name.includes('$') ? [name] : []
  }

  const locals: string[] = []
  for (const sp of specifiers) {
    if (sp.type !== 'ImportSpecifier') return []
    if (sp.importKind === 'type' || sp.imported.type !== 'Identifier') continue
    if (signals.has(sp.imported.name)) locals.push(sp.local.name)
  }

  return locals
}
